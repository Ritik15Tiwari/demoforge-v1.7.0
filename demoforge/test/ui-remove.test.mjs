import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'fs';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const calls = [];
const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { console.log('JSDOM ERROR', e.message); process.exitCode = 1; });
const dom = new JSDOM(html, { url: 'http://localhost:3000/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false });
    w.fetch = async (u, o) => {
      calls.push([u, o && o.body ? JSON.parse(o.body) : null]);
      if (u === '/api/config') return { ok: true, json: async () => ({ netlify: false, vercel: false, cloudflare: false, minDays: 5, maxDays: 60 }) };
      if (u === '/api/pick') return { ok: true, json: async () => ({ id: 'abc', url: '/pick/abc/index.html' }) };
      if (u === '/api/deployments') return { ok: true, json: async () => ({ items: [], projectsUsed: 0, projectLimit: 100, configured: false }) };
      if (u === '/api/generate') return { ok: false, json: async () => ({ error: 'stop here' }) };
      return { ok: false, json: async () => ({ error: 'x' }) };
    };
    w.HTMLElement.prototype.scrollIntoView = function () {};
  } });
const w = dom.window, $ = (id) => w.document.getElementById(id);
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
const tick = () => new Promise((r) => setTimeout(r, 25));
const fromFrame = (data) => w.dispatchEvent(new w.MessageEvent('message', { data, source: w }));
const sent = [];
const fakeWin = w; w.postMessage = (m) => sent.push(m);   // stand-in for the iframe window
Object.defineProperty($('pickFrame'), 'contentWindow', { get: () => fakeWin });
const cmds = (c) => sent.filter((m) => m.type === 'pd-cmd' && m.cmd === c);

const sentM = []; const fakeM = { postMessage: (m) => sentM.push(m) };
Object.defineProperty($('pickFrameM'), 'contentWindow', { get: () => fakeM });
const fromMobile = (data) => w.dispatchEvent(new w.MessageEvent('message', { data, source: fakeM }));
$('mode').value = 'responsive'; $('mode').dispatchEvent(new w.Event('change'));   // sections 1-6: one page
$('url').value = 'https://pub.example/story';

// 1. opening from the "Pick elements to remove" button starts in remove mode
$('rmBtn').click(); await tick(); await tick();
ok(!$('pickModal').classList.contains('hide'), 'modal opens from the remove button');
ok(w.document.querySelector('input[name=pmode][value=remove]').checked, 'starts in Remove mode');
ok($('placeRadios').classList.contains('hide') && $('pUse').classList.contains('hide'), 'player-only controls are hidden in remove mode');
ok(!$('pRemove').classList.contains('hide') && !$('pDone').classList.contains('hide'), 'Remove and Done buttons are shown');
fromFrame({ type: 'pd-ready' });
ok(cmds('mode').at(-1)?.mode === 'remove', 'picker is told to switch to remove mode');
ok($('pRemove').disabled, 'Remove is disabled until something is selected');

// 2. select + remove
fromFrame({ type: 'pd-pick', segs: [['aside.side', 0, 1], ['div.widget', 2, 3]], label: 'div.widget   "x"', hasParent: true, hasChild: false });
ok($('pickSel').textContent === 'aside.side div.widget[2]', 'shows the selector: ' + $('pickSel').textContent);
ok(!$('pRemove').disabled, 'Remove enabled after a click');
$('pRemove').click();
ok($('removeSel').value === 'aside.side div.widget[2]', 'selector is written into the form list');
const rm1 = cmds('remove').at(-1);
ok(rm1 && rm1.id, 'picker is told to hide the element');
fromFrame({ type: 'pd-removed', id: rm1.id });
ok($('pickSel').textContent === 'Nothing selected yet' && $('pRemove').disabled, 'selection resets after removing');
ok($('rmList').querySelectorAll('.chip').length === 1, 'removed list shows one chip');

// 3. a second removal, then undo the first
fromFrame({ type: 'pd-pick', segs: [['#popup', 0, 1]], label: '#popup', hasParent: false, hasChild: false });
$('pRemove').click();
ok($('removeSel').value === 'aside.side div.widget[2]\n#popup', 'second line appended');
$('rmList').querySelector('.chip button').click();
ok($('removeSel').value === '#popup', 'Undo drops only that line');
ok(cmds('restore').at(-1)?.id === rm1.id, 'picker is told to restore it');
ok($('rmList').querySelectorAll('.chip').length === 1, 'list updated');

// 4. hand-typed lines are kept
$('removeSel').value = '#popup\n.my-own[all]';
$('pDone').click();
ok($('pickModal').classList.contains('hide'), 'Done closes the modal');
ok($('removeSel').value === '#popup\n.my-own[all]', 'hand-typed lines untouched');

// 5. reopening replays what is still in the list
sent.length = 0;
$('rmBtn').click(); await tick(); await tick();
fromFrame({ type: 'pd-ready' });
const hs = cmds('hideSegs');
ok(hs.length === 1 && JSON.stringify(hs[0].segs) === '[["#popup",0,1]]', 'reopened picker re-hides the still-listed element');
// a line the person deleted by hand is not replayed
$('pClose')?.click?.(); $('pickClose').click();
$('removeSel').value = '';
sent.length = 0;
$('rmBtn').click(); await tick(); await tick(); fromFrame({ type: 'pd-ready' });
ok(cmds('hideSegs').length === 0, 'a line deleted by hand is not replayed');

// 6. switching modes inside the modal
w.document.querySelector('input[name=pmode][value=place]').click();
w.document.querySelector('input[name=pmode][value=place]').dispatchEvent(new w.Event('change'));
ok(!$('placeRadios').classList.contains('hide') && !$('pUse').classList.contains('hide') && $('pRemove').classList.contains('hide'), 'switching back to Place player restores its controls');
ok(cmds('mode').at(-1)?.mode === 'place', 'picker told to switch back');
$('pickClose').click();

// 7. mobile list is separate and only shown in separate mode
ok($('mobSelWrap').classList.contains('hide'), 'mobile removal box hidden in single-page mode');
ok(/Remove elements from the page/.test($('rmLabelD').textContent), 'single page: generic label');
$('mode').value = 'separate'; $('mode').dispatchEvent(new w.Event('change'));
ok(!$('mobSelWrap').classList.contains('hide'), 'shown in separate mode');
$('rmBtnM').click(); await tick(); await tick(); await tick();
fromMobile({ type: 'pd-ready' }); fromFrame({ type: 'pd-ready' });
ok(!$('pkTabs').classList.contains('hide') && !$('pickWrapM').classList.contains('hide'), 'desktop/mobile tabs shown, mobile instance in view');
fromMobile({ type: 'pd-pick', segs: [['.m-banner', 0, 1]], label: '.m-banner', hasParent: false, hasChild: false });
$('pRemove').click();
ok($('removeSelMobile').value === '.m-banner' && $('removeSel').value === '', 'mobile pick goes to the mobile list only');
ok(sentM.some((m) => m.cmd === 'remove') && !sent.some((m) => m.cmd === 'remove' && m.id === 'r' + 3), 'the remove command went to the mobile frame');
$('pkTabD').click();
ok($('rmList').querySelectorAll('.chip').length === 0, 'desktop tab has its own removed list');
fromFrame({ type: 'pd-pick', segs: [['.d-banner', 0, 1]], label: '.d-banner', hasParent: false, hasChild: false });
$('pRemove').click();
ok($('removeSel').value === '.d-banner' && $('removeSelMobile').value === '.m-banner', 'each page keeps its own list');
$('pDone').click();

// 8. generate sends both lists
$('removeSel').value = '.sticky\n.promo[all]';
$('snippet').value = '<div id="p"></div>';
$('go').click(); await tick(); await tick();
const gen = calls.find((c) => c[0] === '/api/generate');
ok(gen && gen[1].remove === '.sticky\n.promo[all]' && gen[1].removeMobile === '.m-banner', 'generate request carries both removal lists');
setTimeout(() => process.exit(process.exitCode || 0), 100);
