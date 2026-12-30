import fs from 'fs'; import os from 'os'; import path from 'path'; import assert from 'assert';
import { externalizeAssets, limitProblems, CF_FILE_LIMIT } from '../assets.js';
import { assertDeployable, createService, hooks } from '../cloudflare.js';
import { Registry, decorate } from '../registry.js';
import { networkBlockReason } from '../snapshot.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'as-'));
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) process.exitCode = 1; };

/* ---- moving data: urls out of the page ---- */
const big = Buffer.alloc(60 * 1024, 7), small = Buffer.alloc(1024, 3);
const uri = (b, m = 'image/png') => `data:${m};base64,${b.toString('base64')}`;
const html = `<img src="${uri(big)}"><img src="${uri(big)}"><img src="${uri(small)}"><div style="background:url(${uri(big, 'image/webp')})"></div><style>@font-face{src:url("${uri(big, 'font/woff2')}")}</style>`;
const dir = path.join(tmp, 'd'); fs.mkdirSync(dir);
const r = externalizeAssets(html, dir);
ok(r.after < r.before / 20, `page shrinks (${r.before} -> ${r.after})`);
ok(fs.readdirSync(path.join(dir, 'assets')).length === 3, 'identical images are stored once (png, webp, woff2)');
ok((r.html.match(/assets\/[0-9a-f]{16}\.png/g) || []).length === 2, 'both <img> point at the same file');
ok(r.html.includes(uri(small)), 'tiny data urls stay inline');
ok(/url\("assets\/[0-9a-f]{16}\.webp"\)/.test(r.html) && /url\("assets\/[0-9a-f]{16}\.woff2"\)/.test(r.html), 'css urls rewritten');
ok(fs.readFileSync(path.join(dir, 'assets', fs.readdirSync(path.join(dir, 'assets')).find((f) => f.endsWith('.png')))).equals(big), 'file content is exact');

/* ---- limits ---- */
const lim = path.join(tmp, 'lim'); fs.mkdirSync(path.join(lim, 'assets'), { recursive: true });
fs.writeFileSync(path.join(lim, 'index.html'), 'x'); fs.writeFileSync(path.join(lim, '.meta.json'), '{}');
ok(limitProblems(lim).files === 2 || limitProblems(lim).files === 1, 'dotfiles ignored');
const fd = fs.openSync(path.join(lim, 'assets', 'huge.bin'), 'w'); fs.ftruncateSync(fd, CF_FILE_LIMIT + 10); fs.closeSync(fd);
ok(limitProblems(lim).tooBig.length === 1, 'file over 25 MiB found');
try { assertDeployable(lim); ok(false, 'should refuse'); } catch (e) { ok(e.status === 413 && /25 MiB/.test(e.message) && /assets\/huge\.bin/.test(e.message), 'deploy refused with a clear message'); }

/* ---- network errors count as a block ---- */
for (const m of ['net::ERR_HTTP2_PROTOCOL_ERROR at https://x', 'net::ERR_CONNECTION_RESET', 'page.goto: Timeout 45000ms exceeded.', 'net::ERR_EMPTY_RESPONSE'])
  ok(!!networkBlockReason(new Error(m)), 'block: ' + m);
ok(!networkBlockReason(new Error('net::ERR_NAME_NOT_RESOLVED')), 'DNS failure is not treated as a block');

/* ---- Cloudflare deploy with assets/, no saved copy for no-expiry, links ---- */
const out = path.join(tmp, 'output'), data = path.join(tmp, 'data');
fs.mkdirSync(path.join(out, 'sep', 'assets'), { recursive: true });
for (const f of ['index.html', 'desktop.html', 'mobile.html']) fs.writeFileSync(path.join(out, 'sep', f), '<!DOCTYPE html><html><head></head><body><img src="assets/a.png"></body></html>');
fs.writeFileSync(path.join(out, 'sep', 'assets', 'a.png'), big);
fs.writeFileSync(path.join(out, 'sep', '.meta.json'), JSON.stringify({ url: 'https://www.example.com/a' }));
process.env.CLOUDFLARE_API_TOKEN = 't'; process.env.CLOUDFLARE_ACCOUNT_ID = 'acc';
const projects = new Set();
global.fetch = async (url, o = {}) => {
  const method = o.method || 'GET'; const name = url.split('/projects/')[1];
  const send = (s, b) => ({ ok: s < 300, status: s, json: async () => b });
  if (method === 'POST') { projects.add(JSON.parse(o.body).name); return send(200, { success: true, result: { subdomain: JSON.parse(o.body).name + '.pages.dev' } }); }
  if (method === 'DELETE') { projects.delete(name); return send(200, { success: true }); }
  return send(404, { success: false, errors: [{ message: 'x' }] });
};
let staged;
hooks.run = async (cmd) => {
  const stage = cmd.match(/deploy "([^"]+)"/)[1];
  const walk = (d, b = d) => fs.readdirSync(d).flatMap((f) => fs.statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f), b) : [path.relative(b, path.join(d, f))]);
  staged = walk(stage).sort(); return { err: null, out: 'ok' };
};
const reg = new Registry(path.join(data, 'deployments.json'));
const svc = createService({ registry: reg, outDir: out, dataDir: data });

const a = await svc.deploy({ id: 'sep', title: 'sep demo', expiryDays: null });
ok(staged.includes('assets/a.png') && staged.includes('desktop.html') && staged.includes('mobile.html') && !staged.includes('.meta.json'), 'assets/ folder is uploaded');
ok(!fs.existsSync(path.join(data, 'sites', 'sep-demo')), 'no saved copy for a no-expiry link');
ok(a.links.main === 'https://sep-demo.pages.dev/' && a.links.desktop.endsWith('/desktop.html') && a.links.mobile.endsWith('/mobile.html'), 'three links returned');
ok(a.canRenew === false, 'no copy => cannot renew');
const b = await svc.deploy({ id: 'sep', title: 'sep two', expiryDays: 10 });
ok(fs.existsSync(path.join(data, 'sites', 'sep-two', 'assets', 'a.png')) && b.canRenew, 'expiring link keeps a copy including assets/');
const rn = await svc.renew('sep-two', 20); ok(rn.expiryDays === 20, 'renew works from the copy');
fs.renameSync(path.join(out, 'sep'), path.join(out, 'sep_'));
try { await svc.renew('sep-demo', 20); ok(false, 'should refuse'); } catch (e) { ok(e.status === 410, 'renew of a no-copy link says so'); }
fs.renameSync(path.join(out, 'sep_'), path.join(out, 'sep'));

fs.writeFileSync(path.join(out, 'sep', 'assets', 'big.bin'), ''); fs.truncateSync(path.join(out, 'sep', 'assets', 'big.bin'), CF_FILE_LIMIT + 1);
try { await svc.deploy({ id: 'sep', title: 'too big', expiryDays: 10 }); ok(false, 'should refuse'); } catch (e) { ok(e.status === 413 && !projects.has('too-big'), 'oversized demo refused before any Cloudflare project is made'); }
fs.rmSync(tmp, { recursive: true, force: true });
