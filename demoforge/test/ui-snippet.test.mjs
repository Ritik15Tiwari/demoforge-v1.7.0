import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'fs';
import { DEFAULT_TEMPLATE } from '../snippet.js';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const calls = [];
const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { console.log('JSDOM ERROR', e.message); process.exitCode = 1; });
const dom = new JSDOM(html, { url: 'http://localhost:3000/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false });
    w.fetch = async (u, o) => {
      calls.push([u, o && o.body ? JSON.parse(o.body) : null]);
      if (u === '/api/config') return { ok: true, json: async () => ({ minDays: 5, maxDays: 60, videoTemplate: DEFAULT_TEMPLATE }) };
      if (u === '/api/deployments') return { ok: true, json: async () => ({ items: [], projectsUsed: 0, projectLimit: 100 }) };
      return { ok: false, json: async () => ({ error: 'stop' }) };
    };
  } });
const w = dom.window, $ = (id) => w.document.getElementById(id);
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
const tick = () => new Promise((r) => setTimeout(r, 30));
await tick();
const type = (v) => { $('videoTag').value = v; $('videoTag').dispatchEvent(new w.Event('input')); };
const modeBtn = (m) => w.document.querySelector(`#snipMode button[data-m=${m}]`);

ok(!$('snipFull').classList.contains('hide') && $('snipTag').classList.contains('hide'), 'starts in "Full div + script" mode');
modeBtn('tag').click();
ok($('snipFull').classList.contains('hide') && !$('snipTag').classList.contains('hide'), 'switching shows the tag box and hides the textarea');
ok(modeBtn('tag').getAttribute('aria-pressed') === 'true' && modeBtn('full').getAttribute('aria-pressed') === 'false', 'toggle shows the active mode');

type('my-widget-123');
const pv = $('tagPreview').textContent;
ok(pv.includes('<div id="my-widget-123"></div>') && pv.includes('https://cdn.example.com/my-widget-123/widget.js'), 'live preview shows the generated div + script');
type('my-widget-124');
ok(pv !== $('tagPreview').textContent && $('tagPreview').textContent.includes('my-widget-124') && !$('tagPreview').textContent.includes('123'), 'preview follows a different tag name');
type('bad name!');
ok($('tagPreview').textContent === '' && /❌/.test($('tagHint').textContent), 'invalid name: no preview, clear message');

// pasting a whole snippet is reduced to the tag
$('videoTag').value = `<div id = "my-widget-150"></div><script src="https://cdn.example.com/my-widget-150/widget.js"></script>`;
$('videoTag').dispatchEvent(new w.Event('change'));
ok($('videoTag').value === 'my-widget-150', 'a pasted div + script is reduced to the tag name');

// request payloads
$('url').value = 'https://pub.example/a';
$('snippet').value = '<div id="full"></div>';
$('go').click(); await tick();
let g = calls.filter((c) => c[0] === '/api/generate').at(-1)[1];
ok(g.videoTag === 'my-widget-150' && g.snippet === '', 'tag mode sends the tag, not the full snippet');
modeBtn('full').click();
$('go').disabled = false; $('go').click(); await tick();
g = calls.filter((c) => c[0] === '/api/generate').at(-1)[1];
ok(g.snippet === '<div id="full"></div>' && g.videoTag === undefined, 'full mode sends the snippet only');
setTimeout(() => process.exit(process.exitCode || 0), 100);
