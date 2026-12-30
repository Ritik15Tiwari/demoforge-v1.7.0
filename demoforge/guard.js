// Expiry guard: a tiny script put at the top of every deployed page.
// After the expiry time the page replaces itself with a friendly "link expired" message,
// even if nobody has cleaned up the Cloudflare project yet (the tool may not be running on that day).

const EXPIRED_HEAD =
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">' +
  '<title>Demo link expired</title><style>' +
  'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f5f6f8;color:#1a1d21;text-align:center}' +
  'div{padding:24px;max-width:420px}h1{font-size:22px;margin:0 0 8px}p{margin:0;color:#6b7280}' +
  // safety net: if a browser keeps parsing the old page after window.stop(), anything it adds stays hidden
  'html[data-pd-expired] body:not([data-pd-exp]){display:none!important}' +
  '</style>';
const EXPIRED_BODY = '<div><h1>This demo link has expired</h1><p>Please ask the sender for a fresh link.</p></div>';

// Full page, used when a link is taken down on Cloudflare
export const expiredPageHtml = () =>
  `<!DOCTYPE html><html lang="en"><head>${EXPIRED_HEAD}</head><body>${EXPIRED_BODY}</body></html>`;

export function guardScript(expiresAtMs) {
  const t = Math.floor(Number(expiresAtMs));
  if (!Number.isFinite(t)) throw new Error('Bad expiry time');
  const page = JSON.stringify(`<head>${EXPIRED_HEAD}</head><body data-pd-exp>${EXPIRED_BODY}</body>`).replace(/</g, '\\u003c');
  return `<script data-pd-guard>(function(){if(Date.now()<${t})return;try{var d=document.documentElement;d.setAttribute('data-pd-expired','');d.innerHTML=${page};window.stop();}catch(e){}})();</script>`;
}

// Insert the guard as the first thing inside <head> (or right after the doctype when there is no <head>)
export function injectGuard(html, expiresAtMs) {
  if (!expiresAtMs) return html;
  const g = guardScript(expiresAtMs);
  const head = html.match(/<head(\s[^>]*)?>/i);
  if (head) return html.slice(0, head.index + head[0].length) + g + html.slice(head.index + head[0].length);
  const dt = html.match(/^\s*<!doctype[^>]*>/i);
  if (dt) return html.slice(0, dt[0].length) + g + html.slice(dt[0].length);
  return g + html;
}
