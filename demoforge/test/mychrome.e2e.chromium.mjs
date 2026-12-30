import http from 'http'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawn } from 'child_process'; import { chromium } from 'playwright';
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };
process.env.CHROME_DEBUG_PORT = '9333';
const { buildDemo } = await import('../snapshot.js'); const { isOpen, openMyChrome } = await import('../mychrome.js');
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end(`<html><body><article><p>${'hello '.repeat(200)}</p><p>two</p><p>three</p></article></body></html>`); }).listen(0);
const url = `http://127.0.0.1:${srv.address().port}/`, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-'));
// 1. not open -> clear message
try { await buildDemo({ url, mode: 'responsive', selector: 'article p[2]', position: 'after', snippet: '<div>X</div>', browser: 'mychrome' }, tmp); ok(false, 'should fail'); }
catch (e) { ok(e.code === 'BLOCKED' && /Open my Chrome/.test(e.message), 'not open: tells the user to click Open my Chrome'); }
// 2. start a chrome with a debug port (stand-in for the user's window) and capture through it
const exe = process.env.CHROME_EXE || chromium.executablePath();
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'prof-'));
const ch = spawn(exe, ['--headless=new', '--no-sandbox', '--remote-debugging-port=9333', `--user-data-dir=${prof}`, 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 250));
ok(await isOpen(), 'debug port answers');
const r = await buildDemo({ url, mode: 'separate', selector: 'article p[2]', position: 'after', snippet: '<div id="MINE">X</div>', browser: 'mychrome' }, tmp);
const d = fs.readFileSync(path.join(tmp, r.id, 'desktop.html'), 'utf8'), m = fs.readFileSync(path.join(tmp, r.id, 'mobile.html'), 'utf8');
ok(d.includes('MINE') && m.includes('MINE'), 'desktop + mobile captured through the attached Chrome');
ok(await isOpen(), 'the user\'s Chrome stays open afterwards');
ch.kill(); srv.close(); process.exit(process.exitCode || 0);
