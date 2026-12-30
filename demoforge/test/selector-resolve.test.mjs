import { JSDOM } from 'jsdom';
import { processPage } from '../inpage.js';
import { parseSelector, describeSelector } from '../selector.js';
import { AD_HOSTS } from '../snapshot.js';
const page = (inner) => `<!DOCTYPE html><html><body>${inner}</body></html>`;
const A = page(`<article><p>one</p><p>two</p><p>three</p></article>`);
const B = page(`<main><p>m1</p><p>m2</p></main>`);
const C = page(`<div class="entry-content"><p>e1</p><p>e2</p><p>e3</p></div>`);
const D = page(`<section><h2>a</h2><h3>b</h3><h3>c</h3></section>`);
const PRESET2 = 'article p[2], main p[2], .entry-content p[2], .post-content p[2]';
const PRESET1 = 'article p[1], main p[1], .entry-content p[1], .post-content p[1]';
let bad = 0;
function check(label, html, sel, want, pos='after', base=1) {
  const parsed = parseSelector(sel, { base });
  const d = new JSDOM(html,{url:'https://x.example/',runScripts:'outside-only',pretendToBeVisual:true});
  const r = d.window.eval(`(${processPage.toString()})(${JSON.stringify({segments:parsed.segments,alternatives:parsed.alternatives,fallbacks:['article p','body'],position:pos,keepScripts:false,adHosts:AD_HOSTS,cssMap:{},noindex:true})})`);
  const s = new JSDOM(r.html).window.document.getElementById('__PLAYER_SLOT__');
  const got = pos==='after' ? s.previousElementSibling?.textContent : s.nextElementSibling?.textContent;
  const ok = got === want && r.used === 'selector';
  if (!ok) bad++;
  console.log(ok ? '✓' : '✗', label.padEnd(44), '->', got, '|', r.used, '|', r.detail);
}
check('preset "2nd paragraph" on <article>', A, PRESET2, 'two');
check('preset "2nd paragraph" on <main>', B, PRESET2, 'm2');
check('preset "2nd paragraph" on .entry-content', C, PRESET2, 'e2');
check('preset "1st paragraph" on <article>', A, PRESET1, 'one');
check('preset "1st paragraph" on .entry-content', C, PRESET1, 'e1');
check('alt 1 index out of range -> alt 2', B, 'article p[9], main p[1]', 'm1');
check('first alternative wins when both match', A, 'article p[3], article p[1]', 'three');
check('h2, h3[2]  (h2 exists -> h2)', D, 'h2, h3[2]', 'a');
check('h4, h3[2]  (no h4 -> 2nd h3)', D, 'h4, h3[2]', 'c');
check(':is(h2, h3)[2] keeps its inner comma', D, ':is(h2, h3)[2]', 'b');
check('JS paste still works', A, "document.querySelectorAll('article p')[1]", 'two');
check('before position with alternatives', A, 'main p, article p[3]', 'three', 'before');
for (const s of [PRESET2, 'h2, h3[2]', 'a, , b']) { try { console.log('describe:', describeSelector(parseSelector(s))); } catch (e) { console.log('describe err:', e.message); } }
try { parseSelector('p[0], h1'); console.log('✗ p[0] not rejected'); bad++; } catch (e) { console.log('✓ bad index inside an alternative is rejected:', e.message); }
process.exit(bad ? 1 : 0);
