// Real Chromium: with separate pages, the desktop list only affects the desktop page and the mobile list only the mobile page
import http from 'http'; import fs from 'fs'; import os from 'os'; import path from 'path';
import { buildDemo } from '../snapshot.js';
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
const page = () => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title></head><body><main><article><p>${'alpha '.repeat(150)}</p><p>second ${'beta '.repeat(60)}</p></article><div class="banner">BANNER-TEXT shared</div><div class="only-d">ONLY-DESKTOP</div><div class="only-m">ONLY-MOBILE</div></main></body></html>`;
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html; charset=utf-8'); s.end(page()); }).listen(0);
const url = `http://127.0.0.1:${srv.address().port}/`, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-'));
const r = await buildDemo({ url, mode: 'separate', selector: 'article p[2]', position: 'after', snippet: '<div id="PLAYER">PLAYER</div>', browser: 'chromium', remove: '.only-d', removeMobile: '.only-m\n.banner' }, tmp);
const d = fs.readFileSync(path.join(tmp, r.id, 'desktop.html'), 'utf8'), m = fs.readFileSync(path.join(tmp, r.id, 'mobile.html'), 'utf8');
ok(!d.includes('ONLY-DESKTOP') && d.includes('ONLY-MOBILE') && d.includes('BANNER-TEXT'), 'desktop page: only its own list applied');
ok(!m.includes('ONLY-MOBILE') && !m.includes('BANNER-TEXT') && m.includes('ONLY-DESKTOP'), 'mobile page: only its own list applied (the desktop list is not used)');
ok(d.includes('PLAYER') && m.includes('PLAYER'), 'player placed on both');
srv.close(); process.exit(process.exitCode || 0);
