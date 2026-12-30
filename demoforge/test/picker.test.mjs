import { JSDOM } from 'jsdom';
import { processPage } from '../inpage.js';
import { PICKER_SCRIPT } from '../picker.js';
import { AD_HOSTS } from '../snapshot.js';

const src = `<!DOCTYPE html><html><head><title>t</title></head><body><main><article class="post"><h1 id="h">Title</h1><p>one</p><p>two <a href="/x">link</a></p><div class="box"><p>inner</p></div></article></main></body></html>`;
const d0 = new JSDOM(src,{url:'https://pub.example/x',runScripts:'outside-only',pretendToBeVisual:true});
const picked = d0.window.eval(`(${processPage.toString()})(${JSON.stringify({segments:[],fallbacks:['body'],position:'after',keepScripts:false,adHosts:AD_HOSTS,cssMap:{},noindex:true,pick:true,noSizeCheck:true})})`);

const posted = [];
const dom = new JSDOM(picked.html, { url: 'https://pub.example/x', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
w.__fp = { postMessage: (m) => posted.push(m) };
w.eval(`(function(parent){${PICKER_SCRIPT}})(window.__fp)`);
const doc = w.document;
const cmd = (c) => { const ev = new w.Event('message'); ev.data = { type: 'pd-cmd', ...c }; ev.source = w.__fp; w.dispatchEvent(ev); };
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const ok = (c, m) => { console.log((c ? '✓' : '✗'), m); if (!c) process.exitCode = 1; };

ok(posted[0]?.type === 'pd-ready', 'sends pd-ready on start');
const p2 = doc.querySelectorAll('article p')[1];
const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true });
p2.querySelector('a').dispatchEvent(ev);
ok(ev.defaultPrevented, 'click on a link does not navigate (default prevented)');
let last = posted.at(-1);
ok(last.type === 'pd-pick', 'click on a link inside <p> reports a pick');
ok(JSON.stringify(last.segs) === JSON.stringify(JSON.parse(doc.querySelector('a').getAttribute('data-pd-s'))), 'pick is the link itself with its own selector');
console.log('   segs:', JSON.stringify(last.segs), '| label:', last.label, '| hasParent:', last.hasParent, '| hasChild:', last.hasChild);
let marker = doc.querySelector('[data-pd-ui][style*="dashed"]');
ok(!!marker && marker.previousElementSibling === doc.querySelector('a'), 'default: marker placed AFTER the picked element');
cmd({ cmd: 'pos', pos: 'before' });
marker = doc.querySelector('[data-pd-ui][style*="dashed"]');
ok(marker.nextElementSibling === doc.querySelector('a'), 'switching to Before moves the marker before the element');
ok(doc.querySelectorAll('[data-pd-ui][style*="dashed"]').length === 1, 'only one marker exists at a time');
cmd({ cmd: 'parent' });
last = posted.at(-1);
ok(last.label.startsWith('p') && last.hasChild === true, 'Parent selects the <p> and enables Smaller');
cmd({ cmd: 'child' });
last = posted.at(-1);
ok(last.label.startsWith('a') && last.hasChild === false, 'Smaller returns to the link');
// clicking on our own marker must be ignored
const before = posted.length;
click(doc.querySelector('[data-pd-ui][style*="dashed"]'));
ok(posted.length === before, 'clicking the dashed marker is ignored');
// messages from anything but the parent are ignored
const ev2 = new w.Event('message'); ev2.data = { type: 'pd-cmd', cmd: 'pos', pos: 'after' }; ev2.source = {};
w.dispatchEvent(ev2);
ok(doc.querySelector('[data-pd-ui][style*="dashed"]').nextElementSibling === doc.querySelector('a'), 'commands from other senders are ignored');
// walking up to the top stops before <body>
cmd({ cmd: 'parent' }); cmd({ cmd: 'parent' }); cmd({ cmd: 'parent' }); cmd({ cmd: 'parent' }); cmd({ cmd: 'parent' });
last = posted.at(-1);
ok(last.hasParent === false, 'Parent button is disabled at the top (never selects <body>)');
console.log('   top-most pick:', last.label);
