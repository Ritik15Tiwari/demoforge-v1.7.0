import assert from 'assert';
import { JSDOM } from 'jsdom';
import { processPage } from '../inpage.js';
import { parseSelector, parseRemovals } from '../selector.js';
import { AD_HOSTS } from '../snapshot.js';

/* ---- parser ---- */
let r = parseRemovals('.banner\n\n  #popup  \n.promo[all]\n.card[2]');
assert.equal(r.length, 4);
assert.deepEqual(r.map((x) => x.all), [false, false, true, false]);
assert.equal(r[3].alternatives[0][0].idx, 1);                       // [2] counts from 1 -> index 1
assert.equal(parseRemovals('.card[2]', { base: 0 })[0].alternatives[0][0].idx, 2);
assert.equal(parseRemovals('').length, 0);
assert.throws(() => parseRemovals('.ok\n.a #'), /Line 2/);
assert.throws(() => parseRemovals('.a\n.\n'), /Line 2/);
assert.throws(() => parseRemovals('[all]'), /Line 1/);
assert.throws(() => parseRemovals(Array(90).fill('.x').join('\n')), /Too many/);

/* ---- in the page ---- */
const PAGE = `<!DOCTYPE html><html><head><title>t</title></head><body>
<header id="top"><div class="sticky-banner">Subscribe now</div><h1>Headline</h1></header>
<main><article>
  <p>one</p><p>two</p><p>three</p>
  <div class="promo">promo A</div><div class="promo">promo B</div>
  <div class="box"><div class="cell">c1</div><div class="cell">c2</div><div class="cell">c3</div></div>
</article></main>
<aside class="side"><div class="widget"><span class="inner">x</span></div></aside>
</body></html>`;

function run(removals, { sel = 'article p[2]', pos = 'after', base = 1, html = PAGE } = {}) {
  const parsed = parseSelector(sel, { base });
  const rem = parseRemovals(removals, { base });
  const d = new JSDOM(html, { url: 'https://x.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const out = d.window.eval(`(${processPage.toString()})(${JSON.stringify({ segments: parsed.segments, alternatives: parsed.alternatives, fallbacks: ['article p', 'body'], position: pos, keepScripts: false, adHosts: AD_HOSTS, cssMap: {}, noindex: true, removals: rem })})`);
  out.warnings = out.warnings.filter((w) => !/very little text/.test(w));   // test pages are tiny on purpose
  return { out, doc: new JSDOM(out.html).window.document };
}
const t = (doc, css) => [...doc.querySelectorAll(css)].map((e) => e.textContent.trim());
let ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };

let x = run('.sticky-banner');
ok(t(x.doc, '.sticky-banner').length === 0 && x.out.removed === 1, 'removes one element by class');
ok(x.doc.querySelector('h1'), 'neighbours stay');

x = run('.promo');
ok(t(x.doc, '.promo').join() === 'promo B', 'without [all] only the first match is removed');
x = run('.promo[all]');
ok(t(x.doc, '.promo').length === 0 && x.out.removed === 2, '[all] removes every match');
x = run('.promo[2]');
ok(t(x.doc, '.promo').join() === 'promo A', '[2] removes the second one (counting from 1)');
x = run('.promo[1]', { base: 0, sel: 'article p[1]' });
ok(t(x.doc, '.promo').join() === 'promo A', 'base 0: [1] is the second one');

// the slot is a <div>: inserting it must not shift ".cell" / ".box div" indexes used for removal
x = run('.box div[2]', { sel: '.box', pos: 'prepend' });
ok(t(x.doc, '.cell').join() === 'c1,c3', '.box div[2] still means the page\'s own 2nd div, not the inserted slot');
x = run('article div[1]', { sel: 'article p[1]', pos: 'before' });
ok(t(x.doc, '.promo').join() === 'promo B', 'index is resolved before the player slot is inserted');

x = run('.sticky-banner\n.side .widget\n#top h1');
ok(x.out.removed === 3 && !x.doc.querySelector('.widget') && !x.doc.querySelector('h1'), 'several lines at once');

// removing the target itself: slot stays (this is how you replace an ad slot)
x = run('.promo[1]', { sel: '.promo[1]', pos: 'after' });
ok(!!x.doc.getElementById('__PLAYER_SLOT__') && t(x.doc, '.promo').join() === 'promo B', 'removing the target keeps the player slot');

// guards
x = run('.nothing');
ok(x.out.removed === 0 && x.out.warnings.some((w) => /nothing matches/.test(w)), 'no match -> warning, nothing breaks');
x = run('.promo[9]');
ok(x.out.warnings.some((w) => /only 2 match/.test(w)), 'index out of range -> warning');
x = run('article', { sel: 'article', pos: 'prepend' });
ok(!!x.doc.querySelector('article') && x.out.warnings.some((w) => /contains the place where your (player|embed) goes/.test(w)), 'an element that contains the player slot is not removed');
x = run('body');
ok(!!x.doc.body && x.out.warnings.some((w) => /whole page/.test(w)), 'body can never be removed');
x = run('.side\n.side .inner');
ok(!x.doc.querySelector('.side') && x.out.warnings.length === 0, 'child of an already-removed element is fine');
x = run('.promo, .cell');
ok(t(x.doc, '.promo').join() === 'promo B', 'alternatives: first one that matches is used');
x = run('');
ok(x.out.removed === 0, 'empty list does nothing');
console.log(process.exitCode ? 'FAILED' : 'removal tests passed');
