// Real Chromium + real server: the picker has a desktop and a mobile instance, and the page preview stays large
import http from 'http'; import path from 'path'; import { spawn } from 'child_process'; import { chromium } from 'playwright';
import { buildPick } from '../snapshot.js';
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const items = (cls, n) => Array.from({ length: n }, (_, i) => `<li class="${cls}${i}"><a href="/x${i}">${cls} item number ${i} with some words</a></li>`).join('');
const page = (m) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title><meta name="viewport" content="width=device-width"></head><body><header><h1>${m ? 'Mobile' : 'Desktop'} site</h1></header><main><article><p>${'lorem ipsum '.repeat(60)}</p><p id="second">second paragraph ${'dolor '.repeat(40)}</p></article><ul>${items(m ? 'mm' : 'dd', 16)}</ul><div class="${m ? 'mobile-only' : 'desktop-only'}">only here</div></main></body></html>`;
const origin = http.createServer((q, s) => { s.setHeader('content-type', 'text/html; charset=utf-8'); s.end(page(/iPhone|Mobile|Android/.test(q.headers['user-agent'] || ''))); }).listen(0);
const url = `http://127.0.0.1:${origin.address().port}/`;
const picks = {};
for (const dev of ['desktop', 'mobile']) picks[dev] = (await buildPick({ url, device: dev, browser: 'chromium' }, path.join(ROOT, 'pick'))).id;
const PORT = 3977;
const sv = spawn('node', ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2200));
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }); const pg = await ctx.newPage();
const reqs = [];
await pg.route('**/api/pick', async (route) => { const body = route.request().postDataJSON(); reqs.push(body.device); await route.fulfill({ json: { id: picks[body.device], url: `/pick/${picks[body.device]}/index.html` } }); });
await pg.goto(`http://localhost:${PORT}/`); await pg.waitForTimeout(500);
await pg.fill('#url', 'https://example.com/story');
ok(await pg.$eval('#mode', (e) => e.value) === 'separate', 'output is separate by default');
ok(await pg.isVisible('#mobSelWrap'), 'mobile fields are visible in separate mode');

// ---- remove mode, desktop instance
await pg.click('#rmBtn');
await pg.waitForSelector('#pickModal:not(.hide)');
ok(await pg.isVisible('#pkTabs'), 'Desktop / Mobile tabs are shown');
const fd = pg.frameLocator('#pickFrame');
await pg.waitForFunction(() => document.getElementById('pickOver').classList.contains('hide'), null, { timeout: 20000 });
for (let i = 0; i < 14; i++) {
  await fd.locator(`li.dd${i} a`).click();
  await pg.waitForFunction(() => !document.getElementById('pRemove').disabled);
  await pg.click('#pRemove');
}
const stageH = await pg.$eval('.mstage', (e) => e.getBoundingClientRect().height);
const frameH = await pg.$eval('#pickWrap', (e) => e.getBoundingClientRect().height);
const frameW = await pg.$eval('#pickWrap', (e) => e.getBoundingClientRect().width);
const barH = await pg.$eval('.mbar', (e) => e.getBoundingClientRect().height);
console.log('stage', Math.round(stageH), 'page view', Math.round(frameW) + 'x' + Math.round(frameH), 'bar', Math.round(barH));
ok(frameH > 570, 'page view stays large after 14 removals (' + Math.round(frameH) + 'px high)');
ok(barH < 125, 'controls bar is compact (' + Math.round(barH) + 'px)');
ok(await pg.isVisible('#rmSide') && await pg.$eval('#rmList', (e) => e.scrollHeight <= e.clientHeight + 1 || getComputedStyle(e).overflowY === 'auto'), 'removed list sits beside the page (scrolls if long)');
ok((await pg.$$('#rmList .chip button')).length === 14, '14 Undo buttons available');
ok((await pg.textContent('#rmCount')).includes('14'), 'count shown: ' + (await pg.textContent('#rmCount')));
ok((await pg.$eval('#removeSel', (e) => e.value.split('\n').filter(Boolean).length)) === 14, '14 lines in the desktop list');
ok((await pg.$eval('#removeSelMobile', (e) => e.value)) === '', 'mobile list untouched');

// ---- mobile instance (own page, own list)
await pg.click('#pkTabM'); setTimeout(()=>{},0);
ok(!(await pg.isVisible('#pickFrame')) && await pg.isVisible('#pickFrameM'), 'mobile frame shown, desktop frame hidden');
await pg.waitForFunction(() => document.getElementById('pickOverM').classList.contains('hide'), null, { timeout: 20000 });
ok((await pg.$$('#rmList .chip')).length === 0, 'mobile starts with its own empty removed list');
const mH = await pg.$eval('#pickWrapM', (e) => e.getBoundingClientRect().height); ok(mH > 520, 'mobile view is tall too (' + Math.round(mH) + 'px)');
const fm = pg.frameLocator('#pickFrameM');
ok(await fm.locator('.mobile-only').count() === 1, 'mobile frame holds the real mobile capture');
await fm.locator('li.mm3 a').click();
await pg.waitForFunction(() => !document.getElementById('pRemove').disabled);
await pg.click('#pRemove');
ok((await pg.$eval('#removeSelMobile', (e) => e.value)).includes('mm'), 'mobile removal goes to the mobile list: ' + (await pg.$eval('#removeSelMobile', (e) => e.value)));
ok(!(await pg.$eval('#removeSel', (e) => e.value)).includes('mm'), 'and not to the desktop list');
await pg.click('#pkTabD');
ok((await pg.$$('#rmList .chip')).length === 14, 'back on desktop: its 14 chips are still there');

// undo a wrong pick on desktop
await pg.click('#rmList .chip button >> nth=0');
ok((await pg.$$('#rmList .chip')).length === 13 && !(await pg.$eval('#removeSel', (e) => e.value)).includes('li.dd0 a'), 'Undo restores one element and drops its line');
ok(await fd.locator('li.dd0 a').isVisible(), 'the element is back in the desktop page');

// ---- place mode on both instances
await pg.check('input[name=pmode][value=place]', { force: true });
await fd.locator('#second').click();
await pg.waitForFunction(() => !document.getElementById('pUse').disabled);
await pg.click('#pUse');
ok((await pg.textContent('#pUse')).includes('desktop'), 'button says "Use for desktop"');
ok(await pg.isVisible('#pickModal'), 'modal stays open so the mobile page can be picked too');
await pg.click('#pkTabM'); setTimeout(()=>{},0);
await fm.locator('article p').first().click();
await pg.waitForFunction(() => !document.getElementById('pUse').disabled);
await pg.click('#pUse');
const sel = await pg.$eval('#selector', (e) => e.value), msel = await pg.$eval('#mobileSelector', (e) => e.value);
ok(/second/.test(sel), 'desktop selector: ' + sel); ok(msel.length > 0 && msel !== sel, 'mobile selector: ' + msel);
await pg.click('#pDone');
ok(!(await pg.isVisible('#pickModal')), 'Done closes the modal');
ok(reqs.includes('desktop') && reqs.includes('mobile'), 'both pages were captured: ' + reqs.join(','));
await b.close(); sv.kill(); origin.close(); process.exit(process.exitCode || 0);
