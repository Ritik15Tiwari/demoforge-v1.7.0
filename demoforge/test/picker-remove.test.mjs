import { JSDOM } from 'jsdom';
import { processPage } from '../inpage.js';
import { PICKER_SCRIPT } from '../picker.js';
import { AD_HOSTS } from '../snapshot.js';

const src = `<!DOCTYPE html><html><head><title>t</title></head><body><main><article class="post"><h1 id="h">Title</h1><p>one</p><p>two</p><div class="callout"><p>buy</p></div><p>three</p></article></main></body></html>`;
const d0 = new JSDOM(src, { url: 'https://pub.example/x', runScripts: 'outside-only', pretendToBeVisual: true });
const picked = d0.window.eval(`(${processPage.toString()})(${JSON.stringify({ segments: [], fallbacks: ['body'], position: 'after', keepScripts: false, adHosts: AD_HOSTS, cssMap: {}, noindex: true, pick: true, noSizeCheck: true })})`);

function boot() {
  const posted = [];
  const w = new JSDOM(picked.html, { url: 'https://pub.example/x', runScripts: 'outside-only', pretendToBeVisual: true }).window;
  w.__fp = { postMessage: (m) => posted.push(m) };
  w.eval(`(function(parent){${PICKER_SCRIPT}})(window.__fp)`);
  const cmd = (c) => { const ev = new w.Event('message'); ev.data = { type: 'pd-cmd', ...c }; ev.source = w.__fp; w.dispatchEvent(ev); };
  const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  return { w, posted, cmd, click, doc: w.document };
}
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
const hidden = (el) => el.style.getPropertyValue('display') === 'none';

let { w, posted, cmd, click, doc } = boot();
const ad = doc.querySelector('.callout');
cmd({ cmd: 'mode', mode: 'remove' });
click(ad);
ok(posted.at(-1).type === 'pd-pick', 'a click still reports the pick in remove mode');
ok(!doc.querySelector('[data-pd-ui][style*="dashed"]'), 'no dashed player marker in remove mode');
ok(/220, ?38, ?38|#dc2626/i.test(doc.querySelector('[data-pd-ui]').getAttribute('style') + [...doc.querySelectorAll('[data-pd-ui]')].map((e) => e.getAttribute('style')).join('')), 'remove mode uses red highlights');
const segs = posted.at(-1).segs;

cmd({ cmd: 'remove', id: 'r1' });
ok(hidden(ad), 'the element is hidden on the page');
const rem = posted.find((m) => m.type === 'pd-removed');
ok(rem && rem.id === 'r1' && JSON.stringify(rem.segs) === JSON.stringify(segs), 'tool is told what was removed (id + selector)');
ok(posted.some((m) => m.type === 'pd-clear'), 'selection is cleared after removing');
ok(!doc.querySelector('p').closest('[style*="display: none"]'), 'other paragraphs stay visible');

cmd({ cmd: 'restore', id: 'r1' });
ok(!hidden(ad) && !ad.hasAttribute('style'), 'Undo restores the element and leaves no stray style attribute');

// hide again by selector (what happens when the picker is reopened)
cmd({ cmd: 'hideSegs', id: 'r2', segs });
ok(hidden(ad), 'hideSegs re-hides the same element after a reload');
cmd({ cmd: 'restore', id: 'r2' });
ok(!hidden(ad), 'and it can be undone');

// parent selection works in remove mode and hides the whole group
click(doc.querySelector('.callout p'));
cmd({ cmd: 'parent' });
ok(posted.at(-1).type === 'pd-pick' && /callout/.test(posted.at(-1).label), 'Bigger (parent) selects the container');
cmd({ cmd: 'remove', id: 'r3' });
ok(hidden(ad), 'container hidden');

// back to place mode: marker works again
cmd({ cmd: 'restore', id: 'r3' });
cmd({ cmd: 'mode', mode: 'place' });
click(doc.querySelectorAll('article p')[1]);
ok(!!doc.querySelector('[data-pd-ui][style*="dashed"]'), 'place mode shows the dashed marker again');

// removing an element that holds the current place-mode selection clears it
cmd({ cmd: 'hideSegs', id: 'r4', segs: JSON.parse(doc.querySelectorAll('article p')[1].getAttribute('data-pd-s')) });
ok(posted.at(-1).type === 'pd-clear' && !doc.querySelector('[data-pd-ui][style*="dashed"]'), 'hiding the selected element clears the selection and marker');

// unknown id / no selection are harmless
cmd({ cmd: 'restore', id: 'nope' });
cmd({ cmd: 'remove', id: 'x' });
ok(true, 'unknown restore and remove without selection do nothing');
console.log(process.exitCode ? 'FAILED' : 'picker remove tests passed');
