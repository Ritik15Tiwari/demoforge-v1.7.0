// Real Chromium end-to-end: consent click, scroll-lock repair, relative urls, big inline image, separate pages
import crypto from 'crypto'; import http from 'http'; import fs from 'fs'; import os from 'os'; import path from 'path'; import zlib from 'zlib';
import { buildDemo } from '../snapshot.js';
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
// a real, valid PNG of random noise (~700 KB)
function png(w, h) {
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const raw = crypto.randomBytes((w * 3 + 1) * h); for (let i = 0; i < h; i++) raw[i * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const noise = png(500, 500);
const words = Array.from({ length: 400 }, (_, i) => 'word' + i).join(' ');
const PAGE = (mobile) => `<!DOCTYPE html><html class="no-scroll"><head><title>News</title><link rel="stylesheet" href="/s.css"></head>
<body style="overflow:hidden;height:100vh"><header><a href="/about" id="rel">About</a> <a href="#top" id="hash">top</a></header>
<main><article><h1>${mobile ? 'M' : 'D'} headline</h1><p>${words}</p><p>second para</p><p>third para</p><img id="big" src="data:image/png;base64,${noise.toString('base64')}"></article></main>
<div id="cmp" style="position:fixed;inset:0;background:#000c;z-index:99999"><button onclick="document.getElementById('cmp').remove();document.body.style.overflow='auto';document.documentElement.className=''">Reject all</button></div>
<script>window.addEventListener('load',function(){})</script></body></html>`;
const srv = http.createServer((q, s) => { if (q.url === '/s.css') { s.setHeader('content-type', 'text/css'); return s.end('body{background:url(/bg.png)}'); } s.setHeader('content-type', 'text/html'); s.end(PAGE(/iPhone|Mobile/.test(q.headers['user-agent'] || ''))); }).listen(0);
const port = srv.address().port; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
const r = await buildDemo({ url: `http://127.0.0.1:${port}/`, mode: 'separate', selector: 'article p[2]', position: 'after', snippet: '<div id="PLAYER">PLAYER</div>', browser: 'chromium', mobileSelector: '' }, tmp);
console.log(r.log.join('\n'));
const dir = path.join(tmp, r.id); const files = fs.readdirSync(dir);
ok(['index.html', 'desktop.html', 'mobile.html'].every((f) => files.includes(f)), 'three html files: ' + files.join(','));
const d = fs.readFileSync(path.join(dir, 'desktop.html'), 'utf8'), m = fs.readFileSync(path.join(dir, 'mobile.html'), 'utf8');
ok(d.includes('D headline') && m.includes('M headline'), 'desktop and mobile are separate real captures (different server answers)');
ok(d.includes('PLAYER') && m.includes('PLAYER'), 'player inserted in both');
ok(!/<base /i.test(d), 'no <base> tag');
ok(d.includes(`http://127.0.0.1:${port}/about`) && d.includes('href="#top"'), 'relative links absolutized, hash links untouched');
ok(!/no-scroll/.test(d) , 'scroll-lock class removed');
ok(!d.includes('id="cmp"'), 'consent layer gone');
ok(/assets\//.test(d) && fs.existsSync(path.join(dir, 'assets')), 'big inline image moved to assets/');
ok(Buffer.byteLength(d) < 100000, 'html is small now: ' + Buffer.byteLength(d));
srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
process.exit(process.exitCode || 0);
