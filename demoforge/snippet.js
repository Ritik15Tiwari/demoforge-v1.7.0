// "Tag name only" mode: when every embed has the same div + script and only a name changes,
// the person enters just the name (for example my-widget-123) and this template builds the rest.
// To use another structure, set SNIPPET_TEMPLATE in .env (it must contain {{TAG}}).
export const DEFAULT_TEMPLATE =
  `<div id="{{TAG}}"></div><script async src="https://cdn.example.com/{{TAG}}/widget.js"></script>`;

export const TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/;

export const templateFromEnv = (v) => (v && v.includes('{{TAG}}') ? v.replace(/\\n/g, '\n') : DEFAULT_TEMPLATE);

// Accepts the bare tag, or a whole pasted div/script, or the script URL, and returns just the tag name.
export function extractTag(input) {
  const s = String(input ?? '').trim();
  if (!s) return '';
  if (/[<>/]/.test(s)) {
    const m = s.match(/\bid\s*=\s*["']\s*([^"'\s]+)\s*["']/i) || s.match(/cdn\.example\.com\/([^/'"\s]+)\//i);
    return m ? m[1] : s;
  }
  return s;
}

export function buildSnippet(template, input) {
  const tag = extractTag(input);
  if (!TAG_RE.test(tag))
    throw new Error(`"${String(input).trim().slice(0, 40)}" is not a valid tag name. Use letters, numbers, dots, dashes or underscores, for example my-widget-123.`);
  return template.split('{{TAG}}').join(tag);
}
