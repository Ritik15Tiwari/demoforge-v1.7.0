import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'fs';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const calls = [];
const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { console.log('JSDOM ERROR', e.message); process.exitCode = 1; });
const GEN = { id: 'abc', log: ['ok'], url: 'http://localhost:3000/demo/abc/', desktopUrl: 'http://localhost:3000/demo/abc/desktop.html', mobileUrl: 'http://localhost:3000/demo/abc/mobile.html', separate: true, size: 2400000,
  preview: { isolated: true, desktop: 'http://127.0.0.1:3000/demo/abc/desktop.html', mobile: 'http://127.0.0.1:3000/demo/abc/mobile.html?_pd=phone', phoneWindow: 'http://127.0.0.1:3000/demo/abc/mobile.html' } };
const dom = new JSDOM(html, { url: 'http://localhost:3000/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false }); w.confirm = () => true;
    w.fetch = async (u, o) => {
      const body = o && o.body ? JSON.parse(o.body) : null; calls.push([u, o && o.method, body]);
      const j = (x, ok = true) => ({ ok, json: async () => x });
      if (u === '/api/config') return j({ minDays: 5, maxDays: 60, cloudflare: true, keepHours: 24 });
      if (u === '/api/deployments') return j({ items: [], projectsUsed: 0, projectLimit: 100 });
      if (u === '/api/generate') return j(GEN);
      if (u === '/api/deploy') return j({ slug: 'x', url: 'https://acme-player-demo.pages.dev/', expiresAt: null, links: { main: 'https://acme-player-demo.pages.dev/', desktop: 'https://acme-player-demo.pages.dev/desktop.html', mobile: 'https://acme-player-demo.pages.dev/mobile.html' } });
      if (u === '/api/my-chrome') return j({ open: false, installed: true, screen: true });
      if (u === '/api/my-chrome/open') return j({ ok: true });
      if (u === '/api/phone-window') return j({ ok: true });
      if (u === '/api/demo/abc') return j({ ok: true });
      return j({ error: 'stop' }, false);
    };
  } });
const w = dom.window, $ = (id) => w.document.getElementById(id);
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
const tick = (n = 40) => new Promise((r) => setTimeout(r, n));
await tick();

ok($('mode').value === 'separate', 'Output defaults to separate desktop + mobile');
ok(!$('shareTitle').closest('.step'), 'link name is no longer part of the form steps');
ok($('dPanel').classList.contains('hide'), 'deploy panel starts closed');

$('url').value = 'https://www.acmenews.com/story'; $('snippet').value = '<div id="p"></div>';
$('go').click(); await tick();
const gen = calls.find((c) => c[0] === '/api/generate');
ok(gen && gen[2].mode === 'separate', 'generate request is separate');
ok(/2\.4 MB/.test($('sizeInfo').textContent), 'size shown: ' + $('sizeInfo').textContent);
ok($('links').textContent.includes('mobile.html') && $('links').textContent.includes('desktop.html'), 'local links: share + desktop + mobile');

$('dC').click(); await tick();
ok(!$('dPanel').classList.contains('hide'), 'clicking Deploy to Cloudflare opens the panel');
ok($('shareTitle').value === 'acmenews-demo', 'name pre-filled from the site: ' + $('shareTitle').value);
$('shareTitle').value = 'ab'; $('shareTitle').dispatchEvent(new w.Event('input'));
$('dGo').click(); await tick();
ok(/3 letters/.test($('dHint').textContent) && !calls.some((c) => c[0] === '/api/deploy'), 'short name is refused before any request');
$('shareTitle').value = 'Acme Player Demo'; $('shareTitle').dispatchEvent(new w.Event('input'));
$('dGo').click(); await tick();
const dep = calls.find((c) => c[0] === '/api/deploy');
ok(dep && dep[2].title === 'Acme Player Demo' && dep[2].expiryDays === 30, 'deploy sends name + default expiry 30');
const txt = $('deployed').textContent;
ok(txt.includes('acme-player-demo.pages.dev/desktop.html') || [...w.document.querySelectorAll('#deployed [data-url],#deployed input,#deployed a')].some((e) => /desktop\.html/.test(e.value || e.href || e.textContent)), 'result shows desktop link');
ok(/mobile\.html/.test($('deployed').innerHTML) && /desktop\.html/.test($('deployed').innerHTML), 'three links shown after deploy (main, desktop, mobile)');
ok($('dPanel').classList.contains('hide'), 'panel closes after deploy');

$('tP').click(); await tick();
const pw = calls.find((c) => c[0] === '/api/phone-window');
ok(pw && /mobile\.html/.test(pw[2].url), 'phone window asks the server for the mobile page');
$('tM').click(); await tick();
ok($('pv').src.includes('_pd=phone'), 'mobile preview uses the phone-identity url');
$('delDemo').click(); await tick();
ok(calls.some((c) => c[0] === '/api/demo/abc' && c[1] === 'DELETE') && $('result').classList.contains('hide'), 'Delete this demo works and hides the result');
$('browser').value = 'mychrome'; $('browser').dispatchEvent(new w.Event('change')); await tick();
ok(!$('myChromeBox').classList.contains('hide') && /Not open/.test($('myChromeState').textContent), 'My own Chrome shows its box with status');
$('myChromeOpen').click(); await tick();
ok(calls.some((c) => c[0] === '/api/my-chrome/open' && c[1] === 'POST'), 'Open my Chrome calls the server');
$('browser').value = 'auto'; $('browser').dispatchEvent(new w.Event('change'));
ok($('myChromeBox').classList.contains('hide'), 'box hides for other browsers');
process.exit(process.exitCode || 0);
