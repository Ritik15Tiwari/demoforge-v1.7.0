// Moves big inline data (images, fonts, media stored as data: urls) out of a page into files next to it.
// Why: a "saved page" can be 50 MB because everything sits inside one html file, and Cloudflare Pages accepts
// at most 25 MiB per FILE (20,000 files per site). Many small files are fine; one giant file is not.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export const CF_FILE_LIMIT = 25 * 1024 * 1024;   // Cloudflare Pages: 25 MiB per file
export const CF_FILE_COUNT = 20000;
const MIN_BYTES = 20 * 1024;                       // smaller data urls stay in the page

const EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
  'image/avif': 'avif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/bmp': 'bmp',
  'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf',
  'application/font-woff2': 'woff2', 'application/font-woff': 'woff', 'application/x-font-woff': 'woff',
  'application/x-font-ttf': 'ttf', 'application/x-font-opentype': 'otf', 'application/vnd.ms-fontobject': 'eot',
  'application/octet-stream': 'bin', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
};

const decode = (meta, payload) => {
  try { return /;base64/i.test(meta) ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'binary'); }
  catch { return null; }
};

export function formatBytes(n) {
  return n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
}

// html: the page text. dir: the demo folder. Returns the new html and what was moved.
export function externalizeAssets(html, dir, state = { byHash: new Map(), files: 0, bytes: 0 }) {
  const before = Buffer.byteLength(html);
  const assetsDir = path.join(dir, 'assets');
  const store = (mime, buf) => {
    const ext = EXT[mime.toLowerCase()];
    if (!ext || !buf || buf.length < MIN_BYTES) return null;
    const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
    const key = hash + '.' + ext;
    let rel = state.byHash.get(key);
    if (!rel) {
      fs.mkdirSync(assetsDir, { recursive: true });
      rel = `assets/${hash}.${ext}`;
      fs.writeFileSync(path.join(dir, rel), buf);
      state.byHash.set(key, rel);
      state.files++; state.bytes += buf.length;
    }
    return rel;
  };
  const approx = (meta, payload) => (/;base64/i.test(meta) ? payload.length * 0.75 : payload.length / 2);

  // src="data:..." / poster / href / data-src ...
  html = html.replace(/(\s(?:src|href|poster|data-src|data-original|data-lazy-src)\s*=\s*)(["'])data:([\w.+/-]+)((?:;[^,"']*)?),([^"']*)\2/gi,
    (m, pre, q, mime, meta, payload) => {
      if (approx(meta, payload) < MIN_BYTES) return m;
      const rel = store(mime, decode(meta, payload));
      return rel ? `${pre}${q}${rel}${q}` : m;
    });
  // url(data:...) in <style> blocks and style="" attributes
  html = html.replace(/url\(\s*(['"]?)data:([\w.+/-]+)((?:;[^,)"']*)?),([^)"']*)\1\s*\)/gi,
    (m, q, mime, meta, payload) => {
      if (approx(meta, payload) < MIN_BYTES) return m;
      const rel = store(mime, decode(meta, payload));
      return rel ? `url("${rel}")` : m;
    });
  return { html, before, after: Buffer.byteLength(html), state };
}

// Every file under dir with its size (dotfiles skipped)
export function listFiles(dir, base = dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('.')) continue;
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) listFiles(p, base, out);
    else out.push({ rel: path.relative(base, p).split(path.sep).join('/'), size: st.size });
  }
  return out;
}

// Files that Cloudflare Pages would refuse
export function limitProblems(dir) {
  const files = listFiles(dir);
  const big = files.filter((f) => f.size >= CF_FILE_LIMIT).sort((a, b) => b.size - a.size);
  return { files: files.length, tooBig: big, tooMany: files.length > CF_FILE_COUNT, total: files.reduce((n, f) => n + f.size, 0) };
}
