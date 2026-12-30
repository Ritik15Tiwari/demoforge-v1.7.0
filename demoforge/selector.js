// Selector parser: normal CSS selectors plus an optional "[n]" index on any part.
//
//   .content p[2]            -> 2nd <p> inside .content          (counted from 1)
//   .post.entry > div[3]     -> 3rd div that is a direct child of .post.entry
//   .article p[last]         -> last matching <p>   (also [-1], [-2] = from the end)
//   #main                    -> id
//   class="post entry"       -> pasted class attribute  =>  .post.entry
//   document.querySelectorAll('.card')[2]  -> pasted JS (its index starts at 0)
//
// Returns { segments: [{ css, idx, combinator, raw }], base } or throws Error with a plain message.

const INDEX_RE = /\[\s*(-?\d+|last|first)\s*\]\s*$/i;

function splitTopLevel(str) {
  // Split on whitespace and ">" outside of (), [] and quotes.
  const parts = [];
  let cur = '', depth = 0, quote = null, pendingChild = false;
  const push = () => {
    if (cur) parts.push({ text: cur, combinator: pendingChild ? 'child' : 'desc' });
    cur = ''; pendingChild = false;
  };
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) { cur += ch; if (ch === quote && str[i - 1] !== '\\') quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '[' || ch === '(') depth++;
    if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && /\s/.test(ch)) { push(); continue; }
    if (depth === 0 && ch === '>') { push(); pendingChild = true; continue; }
    cur += ch;
  }
  push();
  return parts;
}

function splitCommas(str) {
  const out = []; let cur = '', depth = 0, quote = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) { cur += ch; if (ch === quote && str[i - 1] !== '\\') quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '[' || ch === '(') depth++;
    else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ',') { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

function hasTopLevel(str, chars) {
  let depth = 0, quote = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) { if (ch === quote && str[i - 1] !== '\\') quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '[' || ch === '(') depth++;
    else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && chars.includes(ch)) return true;
  }
  return false;
}

function toIndex(token, base, raw) {
  const t = token.toLowerCase();
  if (t === 'last') return -1;
  if (t === 'first') return 0;
  const n = parseInt(t, 10);
  if (n < 0) return n;                       // from the end
  if (n - base < 0)
    throw new Error(`Index [${n}] is not valid in "${raw}": counting starts at ${base}. Use [${base}] for the first match.`);
  return n - base;
}

function parseOne(raw, base) {
  // Sibling combinators (+ ~) cannot be chained: treat as one part with an optional trailing index.
  const simpleOnly = hasTopLevel(raw, '+~');
  const tokens = simpleOnly ? [{ text: raw, combinator: 'desc' }] : splitTopLevel(raw);
  if (!tokens.length) throw new Error('Selector is empty');

  const segments = tokens.map((t) => {
    let css = t.text, idx = null;
    const m = css.match(INDEX_RE);
    if (m) { css = css.slice(0, m.index); idx = toIndex(m[1], base, t.text); }
    css = css.trim();
    if (!css) css = '*';
    if (/(^|[^\\])[.#]$/.test(css))
      throw new Error(`Incomplete selector near "${t.text}" (a "." or "#" needs a name after it)`);
    return { css, idx, combinator: t.combinator, raw: t.text };
  });
  return segments;
}

export function parseSelector(input, { base = 1 } = {}) {
  let raw = String(input ?? '').trim().replace(/;$/, '');
  if (!raw) throw new Error('Selector is empty');

  // Pasted JS: document.querySelector('.x')  /  document.querySelectorAll('.x')[2]
  const js = raw.match(/^(?:document\s*\.\s*)?querySelector(All)?\(\s*(['"`])([\s\S]+?)\2\s*\)\s*(?:\[\s*(\d+)\s*\])?$/);
  if (js) {
    raw = js[3].trim();
    if (js[4] !== undefined) { base = 0; raw += `[${js[4]}]`; }
  }

  // Pasted attributes: class="a b c"  /  id="x"
  const attr = raw.match(/^(class|id)\s*=\s*(["'])([\s\S]*?)\2$/i);
  if (attr) {
    const vals = attr[3].trim().split(/\s+/).filter(Boolean);
    if (!vals.length) throw new Error(`Empty ${attr[1]} value`);
    raw = attr[1].toLowerCase() === 'id' ? '#' + vals[0] : '.' + vals.join('.');
  }

  // A comma means "try the first; if nothing is found, try the next"
  const alternatives = splitCommas(raw).map((part) => parseOne(part, base));
  if (!alternatives.length) throw new Error('Selector is empty');
  return { segments: alternatives[0], alternatives, base };
}

export const describeSelector = (parsed) =>
  (parsed.alternatives || [parsed.segments])
    .map((segs) => segs.map((s) => s.css + (s.idx === null ? '' : s.idx < 0 ? `[from end ${-s.idx}]` : `[#${s.idx + parsed.base}]`)).join(' '))
    .join(', or ');

/* ---------- "Remove these elements" list ----------
   One selector per line, same syntax as the player selector. A trailing [all] removes EVERY match
   (".promo[all]"); without it, a line removes the one element it points at (the first match, or the [n] one). */
export function parseRemovals(text, { base = 1, max = 80 } = {}) {
  const out = [];
  const lines = String(text ?? '').split(/\r?\n/);
  lines.forEach((line, i) => {
    let raw = line.trim().replace(/;$/, '');
    if (!raw) return;
    let all = false;
    const m = raw.match(/\s*\[\s*all\s*\]\s*$/i);
    if (m) { all = true; raw = raw.slice(0, m.index).trim(); }
    if (!raw) throw new Error(`Line ${i + 1}: nothing before [all]`);
    let parsed;
    try { parsed = parseSelector(raw, { base }); }
    catch (e) { throw new Error(`Line ${i + 1} ("${line.trim()}"): ${e.message}`); }
    out.push({ raw: line.trim(), all, alternatives: parsed.alternatives, base: parsed.base });
  });
  if (out.length > max) throw new Error(`Too many elements to remove (${out.length}). The limit is ${max}; use [all] to remove several at once.`);
  return out;
}
