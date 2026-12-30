import fs from 'fs'; import os from 'os'; import path from 'path'; import assert from 'assert';
import { JSDOM } from 'jsdom';
import { createService, hooks } from '../cloudflare.js';
import { Registry, importLegacy, parseExpiry, titleToSlug, slugify, statusOf, DAY } from '../registry.js';
import { injectGuard } from '../guard.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-'));
const out = path.join(tmp, 'output'), data = path.join(tmp, 'data');
fs.mkdirSync(path.join(out, 'demo1'), { recursive: true });
fs.writeFileSync(path.join(out, 'demo1', 'index.html'), '<!DOCTYPE html><html><head><title>x</title></head><body><p id="a">hi</p><script>window.PLAYER=1</script></body></html>');
fs.writeFileSync(path.join(out, 'demo1', '.meta.json'), JSON.stringify({ url: 'https://www.example.com/a' }));
fs.writeFileSync(path.join(out, '.deploys.json'), JSON.stringify({ oldone: { cloudflare: 'https://player-demos.pages.dev/oldone/' }, other: { netlify: 'https://x.netlify.app' } }));
fs.mkdirSync(path.join(out, 'oldone'));

process.env.CLOUDFLARE_API_TOKEN = 't'; process.env.CLOUDFLARE_ACCOUNT_ID = 'acc';

// ---- fake Cloudflare ----
const projects = new Map(); const calls = [];
global.fetch = async (url, o = {}) => {
  const m = url.match(/accounts\/acc\/pages\/projects(?:\/([^/]+))?$/); const method = o.method || 'GET';
  calls.push(method + ' ' + url.split('/accounts/acc')[1]);
  const send = (status, body) => ({ ok: status < 300, status, json: async () => body });
  if (!m) return send(404, { success: false, errors: [{ message: 'nope' }] });
  const name = m[1];
  if (method === 'POST' && !name) {
    const b = JSON.parse(o.body);
    if (b.name === 'limit-hit') return send(400, { success: false, errors: [{ message: 'You have reached the maximum number of projects' }] });
    if (projects.has(b.name)) return send(400, { success: false, errors: [{ message: 'A project with this name already exists.' }] });
    projects.set(b.name, { subdomain: b.name + '.pages.dev', deployed: false });
    return send(200, { success: true, result: { name: b.name, subdomain: b.name + '.pages.dev' } });
  }
  if (method === 'GET') { const p = projects.get(name); return p ? send(200, { success: true, result: { name, subdomain: p.subdomain, latest_deployment: p.deployed ? { id: 1 } : null } }) : send(404, { success: false, errors: [{ message: 'Project not found' }] }); }
  if (method === 'DELETE') { if (!projects.has(name)) return send(404, { success: false, errors: [{ message: 'Project not found' }] }); projects.delete(name); return send(200, { success: true }); }
};
let stages = [], failDeploy = false;
hooks.run = async (cmd) => {
  const stage = cmd.match(/deploy "([^"]+)"/)[1], slug = cmd.match(/--project-name (\S+)/)[1];
  stages.push({ slug, files: fs.readdirSync(stage), html: fs.readFileSync(path.join(stage, 'index.html'), 'utf8'), headers: fs.readFileSync(path.join(stage, '_headers'), 'utf8') });
  if (failDeploy) return { err: new Error('x'), out: 'boom' };
  projects.get(slug).deployed = true; return { err: null, out: 'ok' };
};
const rej = async (p, status, re) => { try { await p; } catch (e) { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return; } assert.fail('should have thrown'); };

// ---- naming + expiry rules ----
assert.equal(slugify('  My Site: Demo #1! '), 'my-site-demo-1');
assert.equal(titleToSlug('Acme News Demo'), 'acme-news-demo');
assert.throws(() => titleToSlug('a!'), /at least 3/); assert.throws(() => titleToSlug('www'), /reserved/); assert.throws(() => titleToSlug('player-demos', ['player-demos']), /reserved/);
assert.equal(parseExpiry(null), null); assert.equal(parseExpiry('none'), null); assert.equal(parseExpiry(5), 5); assert.equal(parseExpiry('60'), 60);
for (const bad of [4, 61, 0, -1, 7.5, 'abc']) assert.throws(() => parseExpiry(bad), /5 to 60/, String(bad));

const reg = new Registry(path.join(data, 'deployments.json'));
assert.equal(importLegacy(reg, out), 1);
assert.equal(importLegacy(reg, out), 0);                       // only once
assert.equal(reg.get('oldone').legacy, true);
const svc = createService({ registry: reg, outDir: out, dataDir: data });

// ---- deploy ----
const a = await svc.deploy({ id: 'demo1', title: 'My Test Demo!', expiryDays: 10 });
assert.equal(a.slug, 'my-test-demo'); assert.equal(a.url, 'https://my-test-demo.pages.dev/'); assert.equal(a.status, 'active');
assert.equal(a.expiryDays, 10); assert.ok(Math.abs(Date.parse(a.expiresAt) - Date.now() - 10 * DAY) < 5000); assert.equal(a.daysLeft, 10);
assert.equal(a.source, 'https://www.example.com/a');
assert.ok(stages[0].html.includes('data-pd-guard')); assert.ok(stages[0].headers.includes('noindex')); assert.ok(!stages[0].files.includes('.meta.json'));
assert.ok(fs.existsSync(path.join(data, 'sites/my-test-demo/index.html')));
assert.ok(!fs.readFileSync(path.join(data, 'sites/my-test-demo/index.html'), 'utf8').includes('data-pd-guard')); // clean copy kept
assert.ok(!fs.existsSync(path.join(data, '.stage/my-test-demo')));

// no expiry => no guard
const b = await svc.deploy({ id: 'demo1', title: 'forever demo', expiryDays: null });
assert.equal(b.expiresAt, null); assert.equal(b.daysLeft, null); assert.equal(b.status, 'active'); assert.ok(!stages[1].html.includes('data-pd-guard'));

// blank title => auto name
const c = await svc.deploy({ id: 'demo1', title: '', expiryDays: 5 });
assert.match(c.slug, /^example-com-demo-[a-z0-9]{1,4}$/);

// rules
await rej(svc.deploy({ id: 'demo1', title: 'my test demo', expiryDays: 5 }), 409, /already used/);
await rej(svc.deploy({ id: 'demo1', title: 'x', expiryDays: 5 }), 400, /3 letters/);
await rej(svc.deploy({ id: 'demo1', title: 'okname', expiryDays: 3 }), 400, /5 to 60/);
await rej(svc.deploy({ id: 'nope', title: 'okname', expiryDays: 5 }), 404);
await rej(svc.deploy({ id: 'demo1', title: 'Player Demos', expiryDays: 5 }), 400, /reserved/);
await rej(svc.deploy({ id: 'demo1', title: 'limit hit', expiryDays: 5 }), 502, /limit/);
projects.set('foreign', { subdomain: 'foreign.pages.dev', deployed: true });
await rej(svc.deploy({ id: 'demo1', title: 'foreign', expiryDays: 5 }), 409, /not made by this tool/);
projects.set('halfmade', { subdomain: 'halfmade.pages.dev', deployed: false });          // an earlier failed attempt: reusable
assert.equal((await svc.deploy({ id: 'demo1', title: 'halfmade', expiryDays: 5 })).slug, 'halfmade');

// failed wrangler => project not left behind, nothing recorded
failDeploy = true;
await rej(svc.deploy({ id: 'demo1', title: 'will fail', expiryDays: 5 }), 502, /deploy failed/);
failDeploy = false;
assert.ok(!projects.has('will-fail')); assert.ok(!reg.get('will-fail')); assert.ok(!fs.existsSync(path.join(data, 'sites/will-fail')));

// ---- list / status ----
let L = svc.list();
assert.equal(L.items.length, 5); assert.equal(L.projectsUsed, 4); assert.equal(L.projectLimit, 100);

// ---- expiry: make "my-test-demo" and "auto" expired in the past ----
const past = new Date(Date.now() - 1000).toISOString();
reg.put({ ...reg.get('my-test-demo'), expiresAt: past });
let e1 = svc.list().items.find((r) => r.slug === 'my-test-demo');
assert.equal(e1.status, 'expired'); assert.equal(e1.daysLeft, 0); assert.equal(e1.cleanupPending, true);
assert.equal(svc.list().items.find((r) => r.slug === 'forever-demo').status, 'active');
assert.equal(svc.list().items.find((r) => r.slug === 'oldone').status, 'active');

const sw = await svc.sweep();
assert.deepEqual([sw.removed, sw.failed], [1, 0]);
assert.ok(!projects.has('my-test-demo')); assert.ok(projects.has('forever-demo'));
e1 = svc.list().items.find((r) => r.slug === 'my-test-demo');
assert.equal(e1.cleaned, true); assert.equal(e1.cleanupPending, false); assert.equal(e1.status, 'expired');
assert.equal(svc.list().projectsUsed, 3);
assert.deepEqual((await svc.sweep()).removed, 0);               // nothing left to do

// a cleaned+expired name can be used again; the old row is replaced
const again = await svc.deploy({ id: 'demo1', title: 'my test demo', expiryDays: 20 });
assert.equal(again.status, 'active'); assert.equal(svc.list().items.filter((r) => r.slug === 'my-test-demo').length, 1);

// sweep failure keeps the row for a retry
reg.put({ ...reg.get('forever-demo'), expiresAt: past });
const realFetch = global.fetch; global.fetch = async (u, o) => (o?.method === 'DELETE' ? { ok: false, status: 500, json: async () => ({ success: false, errors: [{ message: 'oops' }] }) } : realFetch(u, o));
const sw2 = await svc.sweep(); assert.equal(sw2.failed, 1); assert.equal(reg.get('forever-demo').cleaned, false); assert.match(reg.get('forever-demo').cleanError, /oops/);
global.fetch = realFetch;
assert.equal((await svc.sweep()).removed, 1);

// ---- renew ----
const r1 = await svc.renew('forever-demo', 30);                  // was deleted from Cloudflare, comes back
assert.equal(r1.status, 'active'); assert.equal(r1.cleaned, false); assert.equal(r1.expiryDays, 30); assert.ok(projects.has('forever-demo'));
assert.ok(stages.at(-1).html.includes('data-pd-guard'));
const r2 = await svc.renew('forever-demo', null); assert.equal(r2.expiresAt, null);
assert.ok(!stages.at(-1).html.includes('data-pd-guard'));
await rej(svc.renew('oldone', 10), 400, /shared project/); await rej(svc.renew('ghost', 10), 404); await rej(svc.renew('forever-demo', 2), 400);

// ---- remove ----
await svc.remove('forever-demo');
assert.ok(!projects.has('forever-demo')); assert.ok(!reg.get('forever-demo')); assert.ok(!fs.existsSync(path.join(data, 'sites/forever-demo')));
const lr = await svc.remove('oldone'); assert.equal(lr.legacy, true); assert.ok(!reg.get('oldone'));
await rej(svc.remove('ghost'), 404);

// ---- registry survives a restart ----
const reg2 = new Registry(path.join(data, 'deployments.json'));
assert.equal(reg2.all().length, reg.all().length); assert.equal(reg2.data.legacyImported, true);

// ---- jobs queue up (two deploys at once must not collide) ----
const [p1, p2] = await Promise.all([svc.deploy({ id: 'demo1', title: 'par one', expiryDays: 5 }), svc.deploy({ id: 'demo1', title: 'par two', expiryDays: 5 })]);
assert.ok(p1.url && p2.url);

// ---- the in-page guard, run in a DOM ----
const run = (html) => new Promise((res) => {
  let stopped = 0;
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, beforeParse(w) { w.stop = () => { stopped++; }; } });
  setTimeout(() => res({ w: dom.window, stopped }), 50);
});
const page = fs.readFileSync(path.join(out, 'demo1/index.html'), 'utf8');
const exp = Date.now() + 1000 * DAY;
let r = await run(injectGuard(page, exp));
assert.equal(r.w.PLAYER, 1); assert.ok(r.w.document.getElementById('a')); assert.equal(r.stopped, 0);   // still active: nothing changes
assert.ok(!r.w.document.documentElement.hasAttribute('data-pd-expired'));
r = await run(injectGuard(page, Date.now() - 1000));
const d = r.w.document;
assert.equal(r.stopped, 1);                                                                            // page load is halted
assert.ok(d.documentElement.hasAttribute('data-pd-expired'));
assert.match(d.querySelector('body[data-pd-exp]').textContent, /expired/); assert.match(d.title, /expired/i);
assert.match(d.head.querySelector('style').textContent, /body:not\(\[data-pd-exp\]\)\{display:none/);
// pages without <head> (the desktop/mobile router) keep their doctype
const router = '<!DOCTYPE html><meta name="robots" content="noindex"><script>window.R=1</script>';
const inj = injectGuard(router, exp); assert.ok(inj.startsWith('<!DOCTYPE html><script data-pd-guard>')); assert.equal(injectGuard(page, null), page);
assert.equal((await run(inj)).w.R, 1);

console.log('ALL CLOUDFLARE BACKEND TESTS PASSED');
fs.rmSync(tmp, { recursive: true, force: true });
