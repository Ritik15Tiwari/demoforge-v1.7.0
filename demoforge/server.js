import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { chromium, devices } from 'playwright';
import { openMyChrome, isOpen as chromeOpen, findChrome, hasScreen } from './mychrome.js';
import { buildDemo, buildPick } from './snapshot.js';
import { parseSelector, parseRemovals } from './selector.js';
import { templateFromEnv, buildSnippet } from './snippet.js';
import { available, deployNetlify, deployVercel } from './deploy.js';
import { createService } from './cloudflare.js';
import { Registry, importLegacy, MIN_DAYS, MAX_DAYS } from './registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (no extra dependency)
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) {
      let v = m[2];
      if (v.startsWith('#')) v = '';            // "KEY=   # comment" -> empty
      v = v.replace(/\s+#.*$/, '');             // "KEY=abc  # comment" -> abc
      process.env[m[1]] = v.replace(/^["']|["']$/g, '').trim();
    }
  }
}

const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));   // list of deployed links + copies of what was deployed
fs.mkdirSync(DATA, { recursive: true });
const PICKS = path.join(__dirname, 'pick');   // temporary "pick on page" copies (deleted after 3 hours)
fs.mkdirSync(PICKS, { recursive: true });

const PORT = process.env.PORT || 3000;
const ACCESS_KEY = process.env.ACCESS_KEY || '';
const PUBLIC_URL = process.env.PUBLIC_URL || '';

const SNIPPET_TEMPLATE = templateFromEnv(process.env.SNIPPET_TEMPLATE);

const REPO_URL = (() => {
  if (process.env.REPO_URL) return String(process.env.REPO_URL).replace(/\/+$/, '');
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    return String((pkg.repository && pkg.repository.url) || '').replace(/^git\+/, '').replace(/\.git$/, '');
  } catch (e) { return ''; }
})();
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '80mb' }));  // large because a saved page can be uploaded
app.use(express.static(path.join(__dirname, 'public')));
// The picker copy is served sandboxed (opaque origin) even if opened directly, so it can never touch this tool
app.use('/pick', express.static(PICKS, { setHeaders: (res) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Security-Policy', 'sandbox allow-scripts'); } }));
// Preview-only: when the mobile preview asks for ?_pd=phone the page is served with a phone identity
// (user agent, touch, platform) so a player that checks them runs its phone code. Deployed files never get this.
const PHONE_SHIM = `<script>(function(){try{var ua='Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
var d=function(o,k,v){try{Object.defineProperty(o,k,{get:function(){return v},configurable:true})}catch(e){}};
var P=Object.getPrototypeOf(navigator);d(P,'userAgent',ua);d(P,'platform','iPhone');d(P,'vendor','Apple Computer, Inc.');d(P,'maxTouchPoints',5);d(P,'appVersion',ua.replace('Mozilla/',''));
d(window,'ontouchstart',null);try{document.documentElement.ontouchstart=null}catch(e){}
var mm=window.matchMedia;window.matchMedia=function(q){return mm.call(window,String(q).replace(/\(\s*(hover\s*:\s*hover|pointer\s*:\s*fine)\s*\)/g,'(min-width:99999px)'))};
}catch(e){}})();</script>`;
app.use('/demo', (req, res, next) => {
  if (req.query._pd !== 'phone' || !/(\/|\.html?)$/i.test(req.path)) return next();
  let f = path.join(OUT, decodeURIComponent(req.path));
  if (f.endsWith(path.sep) || f.endsWith('/')) f = path.join(f, 'index.html');
  if (!path.resolve(f).startsWith(OUT + path.sep) || !fs.existsSync(f)) return next();
  let h = fs.readFileSync(f, 'utf8');
  h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + PHONE_SHIM) : PHONE_SHIM + h;
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).send(h);
});
app.use('/demo', express.static(OUT, { setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') }));

const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1)/;
const authOk = (req) => !ACCESS_KEY || req.get('x-access-key') === ACCESS_KEY;

// Remember which demos are already deployed (avoids duplicate sites on double-click)
const DB = path.join(OUT, '.deploys.json');
const registry = new Registry(path.join(DATA, 'deployments.json'));
const imported = importLegacy(registry, OUT);
if (imported) console.log(`Imported ${imported} earlier Cloudflare link(s) into the deployed-links list.`);
const cloud = createService({ registry, outDir: OUT, dataDir: DATA });
const readDb = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch { return {}; } };

const guardedEarly = (fn) => async (req, res) => {
  try {
    if (ACCESS_KEY && req.get('x-access-key') !== ACCESS_KEY) return res.status(401).json({ error: 'Wrong or missing access key' });
    res.json(await fn(req));
  } catch (e) { if (!e.status) console.error(e); res.status(e.status || 500).json({ error: String(e.message || e).split('\n')[0] }); }
};
app.get('/api/config', (req, res) => res.json({ repoUrl: REPO_URL, ...available(), needsKey: !!ACCESS_KEY, minDays: MIN_DAYS, maxDays: MAX_DAYS, videoTemplate: SNIPPET_TEMPLATE, keepHours: Number(process.env.OUTPUT_KEEP_HOURS) || 24 }));

// The preview iframe must NOT share an origin with this tool, otherwise a player that looks at
// window.parent (floating / sticky players do) would inject itself into the tool's own page.
function previewOrigin(req) {
  const host = req.get('host') || '';
  const [h, port] = host.split(':');
  const other = h === 'localhost' ? '127.0.0.1' : h === '127.0.0.1' ? 'localhost' : null;
  return other ? `${req.protocol}://${other}${port ? ':' + port : ''}` : null; // null => UI falls back to a sandboxed iframe
}

app.post('/api/generate', async (req, res) => {
  try {
    if (!authOk(req)) return res.status(401).json({ error: 'Wrong or missing access key' });

    const b = req.body || {};
    let u;
    try { u = new URL(b.url); } catch { return res.status(400).json({ error: 'Enter a valid URL (with https://)' }); }
    if (!/^https?:$/.test(u.protocol) || PRIVATE.test(u.hostname))
      return res.status(400).json({ error: 'URL not allowed' });
    let snippet = typeof b.snippet === 'string' ? b.snippet : '';
    if (typeof b.videoTag === 'string' && b.videoTag.trim()) {
      try { snippet = buildSnippet(SNIPPET_TEMPLATE, b.videoTag); }
      catch (e) { return res.status(400).json({ error: 'Video tag: ' + e.message }); }
    }
    if (!snippet.trim())
      return res.status(400).json({ error: b.videoTag !== undefined && !b.snippet ? 'Enter the tag name (for example my-widget-123)' : 'Paste your embed code (HTML + script)' });

    const indexBase = b.indexBase === 0 || b.indexBase === '0' ? 0 : 1;
    const selector = (b.selector || 'h1').trim();
    const mobileSelector = (b.mobileSelector || '').trim();
    try {
      parseSelector(selector, { base: indexBase });
      if (mobileSelector) parseSelector(mobileSelector, { base: indexBase });
    } catch (e) { return res.status(400).json({ error: 'Selector problem: ' + e.message }); }
    const remove = typeof b.remove === 'string' ? b.remove.slice(0, 20000) : '';
    const removeMobile = typeof b.removeMobile === 'string' ? b.removeMobile.slice(0, 20000) : '';
    try {
      parseRemovals(remove, { base: indexBase });
      parseRemovals(removeMobile, { base: indexBase });
    } catch (e) { return res.status(400).json({ error: 'Elements to remove: ' + e.message }); }

    const r = await buildDemo(
      {
        url: u.href,
        mode: b.mode === 'responsive' ? 'responsive' : 'separate',
        selector,
        mobileSelector,
        indexBase,
        remove,
        removeMobile,
        position: ['before', 'after', 'prepend', 'append'].includes(b.position) ? b.position : 'after',
        snippet,
        keepScripts: !!b.keepScripts,
        embed: !!b.embedImages,
        html: typeof b.html === 'string' && b.html.trim().length > 200 ? b.html : null,
        browser: ['auto', 'chromium', 'chrome', 'headed', 'mychrome'].includes(b.browser) ? b.browser : 'auto',
      },
      OUT
    );

    try { fs.writeFileSync(path.join(OUT, r.id, '.meta.json'), JSON.stringify({ url: u.href, createdAt: new Date().toISOString(), mode: b.mode === 'responsive' ? 'responsive' : 'separate' })); } catch {}
    const origin = PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    const link = (f, o = origin) => `${o}/demo/${r.id}/${f === 'index.html' ? '' : f}`;
    const po = previewOrigin(req);
    res.json({
      id: r.id,
      log: r.log,
      url: link('index.html'),
      desktopUrl: r.files.desktop ? link(r.files.desktop) : null,
      mobileUrl: r.files.mobile ? link(r.files.mobile) : null,
      separate: !!r.files.mobile,
      size: r.size,
      preview: {
        isolated: !!po,
        desktop: link(r.files.desktop || 'index.html', po || ''),
        mobile: link(r.files.mobile || 'index.html', po || '') + '?_pd=phone',
        phoneWindow: link(r.files.mobile || 'index.html', ''),
      },
    });
  } catch (e) {
    console.error(e);
    const blocked = e && e.code === 'BLOCKED';
    res.status(blocked ? 422 : 500).json({ error: String(e.message || e).split('\n')[0], code: blocked ? 'BLOCKED' : undefined });
  }
});

function sweepPicks() {
  const cutoff = Date.now() - 3 * 3600 * 1000;
  for (const n of fs.readdirSync(PICKS)) {
    const d = path.join(PICKS, n);
    try { if (fs.statSync(d).mtimeMs < cutoff) fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
}

app.post('/api/pick', async (req, res) => {
  try {
    if (!authOk(req)) return res.status(401).json({ error: 'Wrong or missing access key' });
    const b = req.body || {};
    let u;
    try { u = new URL(b.url); } catch { return res.status(400).json({ error: 'Enter a valid URL (with https://)' }); }
    if (!/^https?:$/.test(u.protocol) || PRIVATE.test(u.hostname)) return res.status(400).json({ error: 'URL not allowed' });
    sweepPicks();
    const r = await buildPick(
      {
        url: u.href,
        device: b.device === 'mobile' ? 'mobile' : 'desktop',
        html: typeof b.html === 'string' && b.html.trim().length > 200 ? b.html : null,
        keepScripts: false,
        browser: ['auto', 'chromium', 'chrome', 'headed', 'mychrome'].includes(b.browser) ? b.browser : 'auto',
      },
      PICKS
    );
    res.json({ id: r.id, url: `/pick/${r.id}/index.html`, notes: r.notes, strategy: r.strategy });
  } catch (e) {
    console.error(e);
    const blocked = e && e.code === 'BLOCKED';
    res.status(blocked ? 422 : 500).json({ error: String(e.message || e).split('\n')[0], code: blocked ? 'BLOCKED' : undefined });
  }
});

const fail = (res, e) => {
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: String(e.message || e).split('\n')[0] });
};

app.post('/api/deploy', async (req, res) => {
  try {
    if (!authOk(req)) return res.status(401).json({ error: 'Wrong or missing access key' });
    const { id, provider, title, expiryDays } = req.body || {};
    if (!/^[\w-]+$/.test(id || '')) return res.status(400).json({ error: 'Bad demo id' });
    const dir = path.join(OUT, id);
    if (!fs.existsSync(dir)) return res.status(404).json({ error: 'Demo not found' });
    if (!['netlify', 'vercel', 'cloudflare'].includes(provider)) return res.status(400).json({ error: 'Unknown provider' });
    if (!available()[provider])
      return res.status(400).json({ error: `${provider} credentials are not set in .env on the server` });

    if (provider === 'cloudflare') return res.json(await cloud.deploy({ id, title, expiryDays }));

    const db = readDb();
    if (db[id]?.[provider]) return res.json({ url: db[id][provider], reused: true });
    const r = await ({ netlify: deployNetlify, vercel: deployVercel }[provider])(id, dir);
    db[id] = { ...db[id], [provider]: r.url };
    fs.writeFileSync(DB, JSON.stringify(db, null, 2));
    res.json(r);
  } catch (e) { fail(res, e); }
});


/* ---- output folder clean-up: demos are temporary (deployed links keep their own copy) ---- */
const KEEP_HOURS = Math.max(1, Number(process.env.OUTPUT_KEEP_HOURS) || 24);
function sweepOutput(maxAgeMs = KEEP_HOURS * 3600 * 1000) {
  let removed = 0;
  for (const n of fs.readdirSync(OUT)) {
    const d = path.join(OUT, n);
    try {
      if (!fs.statSync(d).isDirectory()) continue;
      if (maxAgeMs === 0 || Date.now() - fs.statSync(d).mtimeMs > maxAgeMs) { fs.rmSync(d, { recursive: true, force: true }); removed++; }
    } catch {}
  }
  return removed;
}
const dirSize = (d) => { let n = 0; try { for (const f of fs.readdirSync(d)) { const p = path.join(d, f), st = fs.statSync(p); n += st.isDirectory() ? dirSize(p) : st.size; } } catch {} return n; };
setTimeout(() => sweepOutput(), 3000).unref();
setInterval(() => sweepOutput(), 30 * 60 * 1000).unref();

app.get('/api/output', guardedEarly((req) => {
  const items = fs.readdirSync(OUT).filter((n) => { try { return fs.statSync(path.join(OUT, n)).isDirectory(); } catch { return false; } });
  return { count: items.length, bytes: items.reduce((a, n) => a + dirSize(path.join(OUT, n)), 0), keepHours: KEEP_HOURS };
}));
app.post('/api/output/cleanup', guardedEarly(() => ({ removed: sweepOutput(0) })));
app.delete('/api/demo/:id', guardedEarly((req) => {
  if (!/^[\w-]+$/.test(req.params.id)) throw Object.assign(new Error('Bad demo id'), { status: 400 });
  fs.rmSync(path.join(OUT, req.params.id), { recursive: true, force: true });
  return { ok: true };
}));

/* ---- "Use my own Chrome" ---- */
app.get('/api/my-chrome', guardedEarly(async () => ({ open: await chromeOpen(), installed: !!findChrome(), screen: hasScreen() })));
app.post('/api/my-chrome/open', guardedEarly(async () => ({ ok: true, ...(await openMyChrome(DATA)) })));

/* ---- open the demo in a real emulated phone window (needs a screen: works when run on your own computer) ---- */
let phone = null;
app.post('/api/phone-window', guardedEarly(async (req) => {
  const u = String((req.body || {}).url || '');
  let t; try { t = new URL(u, 'http://localhost'); } catch { throw Object.assign(new Error('Bad url'), { status: 400 }); }
  if (!/^\/demo\/[\w-]+\//.test(t.pathname)) throw Object.assign(new Error('Only demos from this tool can be opened'), { status: 400 });
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
    throw Object.assign(new Error('This computer has no screen to open a window on (the tool is running on a server). Use the mobile preview, or open the mobile link on a real phone.'), { status: 400 });
  try { if (phone) await phone.close(); } catch {}
  const dev = devices['iPhone 13'];
  const launch = async (opts) => chromium.launch({ headless: false, ...opts });
  let br;
  try { br = await launch({}); } catch { try { br = await launch({ channel: 'chrome' }); } catch (e) { throw Object.assign(new Error('Could not open a browser window: ' + String(e.message).split('\n')[0]), { status: 500 }); } }
  phone = br;
  br.on('disconnected', () => { if (phone === br) phone = null; });
  const ctx = await br.newContext({ ...dev });
  const pg = await ctx.newPage();
  await pg.goto(`http://127.0.0.1:${PORT}${t.pathname}`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  return { ok: true };
}));

/* ---- list of Cloudflare links ---- */
const guarded = (fn) => async (req, res) => {
  try {
    if (!authOk(req)) return res.status(401).json({ error: 'Wrong or missing access key' });
    res.json(await fn(req));
  } catch (e) { fail(res, e); }
};
app.get('/api/deployments', guarded(async () => cloud.list()));
app.post('/api/deployments/sweep', guarded(async () => { const r = await cloud.sweep(); return { ...r, ...cloud.list() }; }));
app.post('/api/deployments/:slug/renew', guarded((req) => cloud.renew(req.params.slug, (req.body || {}).expiryDays)));
app.delete('/api/deployments/:slug', guarded((req) => cloud.remove(req.params.slug)));

// Expired links are taken down from Cloudflare: shortly after start, then every 30 minutes while the tool runs.
// (Pages also hide themselves in the visitor's browser the moment they expire.)
const sweepLater = () => cloud.sweep().then((r) => { if (r.removed || r.failed) console.log(`Expired links: removed ${r.removed}, failed ${r.failed}`); }).catch((e) => console.error('Sweep failed:', e.message));
setTimeout(sweepLater, 5000).unref();
setInterval(sweepLater, 30 * 60 * 1000).unref();

app.listen(PORT, () => console.log(`DemoForge running on http://localhost:${PORT}`));
