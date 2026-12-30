import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import AdmZip from 'adm-zip';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s, max) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');

// Only the demo's own html files are uploaded (no dotfiles)
const demoFiles = (dir, base = dir) =>
  fs.readdirSync(dir).flatMap((f) => {
    if (f.startsWith('.')) return [];
    const p = path.join(dir, f);
    return fs.statSync(p).isDirectory() ? demoFiles(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  });

export const available = () => ({
  netlify: !!process.env.NETLIFY_TOKEN,
  vercel: !!process.env.VERCEL_TOKEN,
  cloudflare: !!(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID),
});

/* ---------------- Netlify: one new site per demo, zip deploy ---------------- */
export async function deployNetlify(id, dir) {
  const H = { Authorization: `Bearer ${process.env.NETLIFY_TOKEN}` };
  const J = { ...H, 'Content-Type': 'application/json' };
  const api = 'https://api.netlify.com/api/v1';

  let r = await fetch(`${api}/sites`, { method: 'POST', headers: J, body: JSON.stringify({ name: slug('pd-' + id, 60) }) });
  if (r.status === 422) r = await fetch(`${api}/sites`, { method: 'POST', headers: J, body: '{}' }); // name taken -> random name
  if (!r.ok) throw new Error(`Netlify: could not create site (${r.status}) ${(await r.text()).slice(0, 150)}`);
  const site = await r.json();

  const zip = new AdmZip();
  demoFiles(dir).forEach((f) => zip.addFile(f, fs.readFileSync(path.join(dir, f))));
  // Force browsers to render the files as web pages, not plain text
  zip.addFile('_headers', Buffer.from('/*\n  X-Robots-Tag: noindex, nofollow\n/*.html\n  Content-Type: text/html; charset=UTF-8\n  X-Content-Type-Options: nosniff\n/\n  Content-Type: text/html; charset=UTF-8\n'));
  const d = await fetch(`${api}/sites/${site.id}/deploys`, {
    method: 'POST',
    headers: { ...H, 'Content-Type': 'application/zip' },
    body: zip.toBuffer(),
  });
  if (!d.ok) throw new Error(`Netlify: deploy failed (${d.status}) ${(await d.text()).slice(0, 150)}`);
  let dep = await d.json();

  for (let i = 0; i < 25 && dep.state !== 'ready'; i++) {
    if (dep.state === 'error') throw new Error('Netlify deploy error: ' + (dep.error_message || 'unknown'));
    await sleep(1500);
    dep = await (await fetch(`${api}/deploys/${dep.id}`, { headers: H })).json();
  }
  const url = site.ssl_url || site.url;
  // Verify the live link really serves HTML
  let warn = null;
  try {
    await sleep(1500);
    const t = await fetch(url, { method: 'HEAD', redirect: 'follow' });
    const ct = t.headers.get('content-type') || '';
    if (!ct.includes('text/html')) warn = `Site is serving content-type "${ct}" instead of HTML. Try deploying again or use Vercel.`;
  } catch (e) {}
  return { url, ready: dep.state === 'ready', warn };
}

/* ---------------- Vercel: upload files by sha1, then create deployment ---------------- */
export async function deployVercel(id, dir) {
  const H = { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` };
  const q = process.env.VERCEL_TEAM_ID ? `?teamId=${encodeURIComponent(process.env.VERCEL_TEAM_ID)}` : '';
  const api = 'https://api.vercel.com';

  const files = [];
  for (const f of demoFiles(dir)) {
    const buf = fs.readFileSync(path.join(dir, f));
    const sha = crypto.createHash('sha1').update(buf).digest('hex');
    const u = await fetch(`${api}/v2/files${q}`, {
      method: 'POST',
      headers: { ...H, 'Content-Type': 'application/octet-stream', 'x-vercel-digest': sha },
      body: buf,
    });
    if (!u.ok) throw new Error(`Vercel: file upload failed (${u.status}) ${(await u.text()).slice(0, 150)}`);
    files.push({ file: f, sha, size: buf.length });
  }

  const d = await fetch(`${api}/v13/deployments${q}`, {
    method: 'POST',
    headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: slug('pd-' + id, 52),
      files,
      target: 'production',
      projectSettings: { framework: null },
    }),
  });
  let dep = await d.json();
  if (!d.ok) throw new Error('Vercel: ' + (dep?.error?.message || d.status));

  for (let i = 0; i < 30 && dep.readyState !== 'READY'; i++) {
    if (['ERROR', 'CANCELED'].includes(dep.readyState)) throw new Error('Vercel deploy ' + dep.readyState);
    await sleep(1500);
    dep = await (await fetch(`${api}/v13/deployments/${dep.id}${q}`, { headers: H })).json();
  }
  const host = (dep.alias && dep.alias[0]) || dep.url;
  return { url: 'https://' + host, ready: dep.readyState === 'READY' };
}
