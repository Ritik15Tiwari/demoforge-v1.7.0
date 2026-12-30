import { chromium, devices } from 'playwright';
import fs from 'fs';
import path from 'path';
import { parseSelector, describeSelector, parseRemovals } from './selector.js';
import { processPage } from './inpage.js';
import { PICKER_SCRIPT } from './picker.js';
import { debugUrl, isOpen } from './mychrome.js';
import { externalizeAssets, formatBytes, limitProblems } from './assets.js';

// Hosts of ad / tracking systems. Requests to them are blocked while the page loads.
export const AD_HOSTS =
  'doubleclick|googlesyndication|googletagservices|googletagmanager|google-analytics|adsystem|adservice|amazon-adsystem|taboola|outbrain|criteo|pubmatic|rubiconproject|openx\\.(net|com)|adnxs|moatads|scorecardresearch|quantserve|onetrust|cookielaw|hotjar|connect\\.facebook|facebook\\.net|smartadserver|casalemedia|indexww|media\\.net|teads\\.tv|adsrvr|2mdn|zedo|ads-twitter|clarity\\.ms|chartbeat|comscore|permutive|id5-sync|bidswitch|lijit|sharethrough|33across|yieldmo|vdo\\.ai';

const FALLBACKS = ['article p', 'main p', '.entry-content p', '.post-content p', 'h1', 'main', 'body'];
const LOCALE = process.env.DEMO_LOCALE || 'en-IN';
const TZ = process.env.DEMO_TIMEZONE || 'Asia/Kolkata';

// Sites with bot protection often just drop the connection instead of showing an "Access denied" page.
// Those failures are treated like a block, so the next browser / protocol is tried.
const NET_BLOCK_RE = /ERR_HTTP2_PROTOCOL_ERROR|ERR_HTTP2_[A-Z_]+|ERR_CONNECTION_(RESET|CLOSED|REFUSED|FAILED|TIMED_OUT)|ERR_EMPTY_RESPONSE|ERR_TIMED_OUT|ERR_SSL_[A-Z_]+|ERR_ABORTED|ERR_TUNNEL_CONNECTION_FAILED|ERR_TOO_MANY_REDIRECTS|Timeout \d+ms exceeded/i;
export function networkBlockReason(err) {
  const m = String((err && err.message) || err || '');
  const hit = m.match(NET_BLOCK_RE);
  return hit ? (hit[0].startsWith('net::') ? hit[0] : hit[0].replace(/^Timeout.*/i, 'timed out')) : null;
}

export class BlockedError extends Error {
  constructor(msg) { super(msg); this.name = 'BlockedError'; }
}

/* ---------- block / error-page detection ---------- */
const BLOCK_RE = /access denied|errors\.edgesuite\.net|attention required|just a moment|verify you are (a )?human|are you a robot|unusual traffic|request blocked|pardon our interruption|captcha|403 forbidden|enable javascript and cookies|checking your browser|bot detected/i;
export function looksBlocked(status, title, text) {
  const head = `${title}\n${text.slice(0, 700)}`;
  if (status === 403 || status === 429 || status === 503) return `HTTP ${status}`;
  if (BLOCK_RE.test(head) && text.length < 2500) return 'bot-protection page';
  if (text.trim().length < 80) return 'empty page';
  return null;
}

/* ---------- CSS handling (done in Node, so CORS / hotlink rules cannot interfere) ---------- */
export function rewriteCss(css, baseUrl) {
  const abs = (u) => {
    u = u.trim();
    if (!u || u.startsWith('data:') || u.startsWith('#') || /^(https?:)?\/\//.test(u) && /^https?:/.test(u)) return u;
    try { return new URL(u, baseUrl).href; } catch { return u; }
  };
  return css
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => `url("${abs(u)}")`)
    .replace(/@import\s+(['"])([^'"]+)\1/g, (m, q, u) => `@import "${abs(u)}"`)
    .replace(/<\/style/gi, '<\\/style');
}

async function inlineStylesheets(page, ctx, pageUrl) {
  const links = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('link[rel~="stylesheet"], link[rel="preload"][as="style"]').forEach((l, i) => {
      l.setAttribute('data-pd-i', String(i));
      if (l.href) out.push({ i, href: l.href });
    });
    return out;
  });
  const cssMap = {};
  let total = 0;
  const queue = [...links];
  const worker = async () => {
    while (queue.length) {
      const { i, href } = queue.shift();
      if (!/^https?:/.test(href) || total > 12e6) continue;
      try {
        const r = await ctx.request.get(href, { headers: { Referer: pageUrl }, timeout: 15000 });
        if (!r.ok()) continue;
        const text = await r.text();
        if (text.length > 4e6 || /^\s*</.test(text)) continue; // too big, or an HTML error page
        total += text.length;
        cssMap[i] = rewriteCss(text, href);
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  return cssMap;
}

/* ---------- optional: embed images so the demo no longer depends on the publisher's servers ---------- */
export async function embedImages(html, ctx, pageUrl, limits = {}) {
  const maxEach = limits.maxEach || 1.5e6, maxTotal = limits.maxTotal || 14e6;
  const urls = new Set();
  html.replace(/<img\b[^>]*?\ssrc="(https?:[^"]+)"/gi, (m, u) => { urls.add(u.replace(/&amp;/g, '&')); return m; });
  let total = 0, done = 0;
  const queue = [...urls];
  const map = new Map();
  const worker = async () => {
    while (queue.length) {
      const u = queue.shift();
      if (total > maxTotal) return;
      try {
        const r = await ctx.request.get(u, { headers: { Referer: pageUrl }, timeout: 15000 });
        if (!r.ok()) continue;
        const type = (r.headers()['content-type'] || '').split(';')[0];
        if (!/^image\//.test(type)) continue;
        const buf = await r.body();
        if (buf.length > maxEach || total + buf.length > maxTotal) continue;
        total += buf.length; done++;
        map.set(u, `data:${type};base64,${buf.toString('base64')}`);
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  for (const [u, data] of map) html = html.split(`src="${u.replace(/&/g, '&amp;')}"`).join(`src="${data}"`);
  return { html, embedded: done, total: urls.size, bytes: total };
}

/* ---------- browser strategies ---------- */
const canShowWindow = () => process.platform !== 'linux' || !!process.env.DISPLAY;
const ARGS = ['--disable-blink-features=AutomationControlled'];
const ARGS_H1 = [...ARGS, '--disable-http2'];   // some sites drop HTTP/2 connections from automated browsers; HTTP/1.1 often works

function strategyList(mode) {
  const all = {
    chromium: { name: 'built-in Chromium', opts: { args: ARGS } },
    chromiumH1: { name: 'built-in Chromium (HTTP/1.1)', opts: { args: ARGS_H1 } },
    chrome: { name: 'installed Google Chrome', opts: { channel: 'chrome', args: ARGS } },
    chromeH1: { name: 'installed Google Chrome (HTTP/1.1)', opts: { channel: 'chrome', args: ARGS_H1 } },
    edge: { name: 'installed Microsoft Edge', opts: { channel: 'msedge', args: ARGS } },
    headed: { name: 'visible Google Chrome window', opts: { channel: 'chrome', headless: false, args: ARGS } },
    headedEdge: { name: 'visible Microsoft Edge window', opts: { channel: 'msedge', headless: false, args: ARGS } },
  };
  if (mode === 'mychrome') return [{ name: 'your own Chrome', connect: true }];
  if (mode === 'chromium') return [all.chromium, all.chromiumH1];
  if (mode === 'chrome') return [all.chrome, all.chromeH1, all.edge];
  if (mode === 'headed') return [all.headed, all.headedEdge];
  const list = [all.chromium, all.chromiumH1, all.chrome, all.chromeH1, all.edge];
  if (canShowWindow()) list.push(all.headed);
  return list;
}

// Opens a strategy: launches a browser, or attaches to the user's own Chrome
async function openBrowser(s) {
  if (!s.connect) return chromium.launch(s.opts);
  if (!(await isOpen())) throw new Error('Your Chrome is not open for the tool. Click "Open my Chrome" in More options first.');
  return chromium.connectOverCDP(debugUrl());
}

async function newContext(browser, device) {
  const major = (browser.version().split('.')[0]) || '124';
  const base = { locale: LOCALE, timezoneId: TZ, bypassCSP: true, ignoreHTTPSErrors: true };
  const ctx = await browser.newContext(
    device === 'mobile'
      ? { ...devices['Pixel 7'], ...base }
      : {
          ...base,
          viewport: { width: 1366, height: 900 },
          userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
        }
  );
  await ctx.addInitScript(() => {
    try { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); } catch (e) {}
  });
  const adRe = new RegExp(AD_HOSTS, 'i');
  await ctx.route('**/*', (route) => {
    const req = route.request();
    const t = req.resourceType();
    let host = '';
    try { host = new URL(req.url()).hostname; } catch (e) {}
    if (['script', 'xhr', 'fetch', 'iframe', 'image', 'media', 'ping', 'other'].includes(t) && adRe.test(host)) return route.abort();
    return route.continue();
  });
  return ctx;
}

/* ---------- consent walls: click the site's own "Reject all" / "Accept all" so its scripts reveal the article ---------- */
const CONSENT_SELECTORS = [
  // known consent tools: reject first, accept as the fallback
  '#onetrust-reject-all-handler', '#onetrust-accept-btn-handler',
  '#didomi-notice-disagree-button', '#didomi-notice-agree-button',
  '#CybotCookiebotDialogBodyButtonDecline', '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll', '#CybotCookiebotDialogBodyLevelButtonAccept',
  '.qc-cmp2-summary-buttons button[mode="secondary"]', '.qc-cmp2-summary-buttons button[mode="primary"]',
  'button[data-testid="reject-all"]', 'button[data-testid="accept-all"]', 'button[data-testid="GDPR-reject-all"]', 'button[data-testid="GDPR-accept"]',
  '#truste-consent-required', '#truste-consent-button', '.osano-cm-denyAll', '.osano-cm-accept-all',
  'button.sp_choice_type_REJECT_ALL', 'button.sp_choice_type_11', 'button[title="Reject All"]', 'button[title="Accept All"]', 'button[title="Accept all"]', 'button[title="Reject all"]',
  '#usercentrics-root >> button[data-testid="uc-deny-all-button"]', '#usercentrics-root >> button[data-testid="uc-accept-all-button"]',
  '[aria-label="Reject all"]', '[aria-label="Accept all"]',
];
const REJECT_RE = /^\s*(reject all|reject|decline all|decline|deny all|deny|disagree|refuse all|refuse|only (strictly )?necessary( cookies)?|necessary( cookies)? only|use necessary cookies only|continue without accepting|no,? thanks)\s*$/i;
const ACCEPT_RE = /^\s*(accept all( cookies)?|accept( cookies)?|allow all( cookies)?|agree( and (continue|close))?|i agree|i accept|yes,? i agree|got it|okay|ok)\s*$/i;

export async function dismissConsent(page, budgetMs = 9000) {
  const end = Date.now() + budgetMs;
  const clicked = [];
  const tryFrame = async (frame, re) => {
    for (const role of ['button', 'link']) {
      try {
        const loc = frame.getByRole(role, { name: re }).first();   // pierces open shadow roots
        if (await loc.isVisible({ timeout: 300 }).catch(() => false)) {
          const label = ((await loc.innerText({ timeout: 800 }).catch(() => '')) || 'button').trim().slice(0, 30);
          await loc.click({ timeout: 2500 });
          return label || 'button';
        }
      } catch (e) {}
    }
    return null;
  };
  for (let round = 0; round < 2 && Date.now() < end; round++) {
    let did = null;
    for (const f of page.frames()) {
      for (const sel of CONSENT_SELECTORS) {
        if (Date.now() > end) break;
        try {
          const loc = f.locator(sel).first();
          if (await loc.isVisible({ timeout: 120 }).catch(() => false)) {
            did = ((await loc.innerText({ timeout: 500 }).catch(() => '')) || sel).trim().slice(0, 30) || sel;
            await loc.click({ timeout: 2500 });
            break;
          }
        } catch (e) {}
      }
      if (did) break;
    }
    // reject in every frame first, accept only if there is no reject button anywhere
    for (const re of [REJECT_RE, ACCEPT_RE]) {
      if (did) break;
      for (const f of page.frames()) { did = await tryFrame(f, re); if (did) break; }
    }
    if (!did) break;
    clicked.push(did);
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(1200);
  }
  return clicked;
}

// Saved pages (SingleFile etc.) often carry huge images and videos inside the html. Shrink what we can, drop what we cannot.
async function shrinkSavedPage(page) {
  return page.evaluate(async () => {
    let shrunk = 0, savedBytes = 0, dropped = 0;
    for (const el of [...document.querySelectorAll('video, audio')]) {
      const srcs = [el.getAttribute('src') || '', ...[...el.querySelectorAll('source')].map((x) => x.getAttribute('src') || '')];
      if (srcs.some((u) => u.startsWith('data:') && u.length > 1e6)) { el.remove(); dropped++; }
    }
    const imgs = [...document.querySelectorAll('img')].filter((i) => /^data:image\/(png|jpe?g|webp)/i.test(i.getAttribute('src') || '') && (i.getAttribute('src') || '').length > 400000);
    for (const img of imgs) {
      try {
        const blob = await (await fetch(img.getAttribute('src'))).blob();
        const bmp = await createImageBitmap(blob);
        const k = Math.min(1, 1600 / bmp.width);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        const out = await new Promise((r) => c.toBlob(r, 'image/webp', 0.82));
        if (out && out.size < blob.size * 0.85) {
          img.setAttribute('src', await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(out); }));
          shrunk++; savedBytes += blob.size - out.size;
        }
        if (bmp.close) bmp.close();
      } catch (e) {}
    }
    return { shrunk, savedBytes, dropped };
  }).catch(() => ({ shrunk: 0, savedBytes: 0, dropped: 0 }));
}

async function capture(browser, o) {
  const ctx = await newContext(browser, o.device);
  try {
    const page = await ctx.newPage();
    let status = 200;
    const pre = [];   // notes made before the page is processed

    if (o.html) {
      // Saved page uploaded by the user (fallback for sites that block automated browsers)
      let h = o.html;
      if (!o.keepScripts) h = h.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
      const baseTag = `<base href="${o.url.replace(/"/g, '&quot;')}">`;
      h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + baseTag) : baseTag + h;
      await page.setContent(h, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(1500);
    } else {
      let resp;
      try { resp = await page.goto(o.url, { waitUntil: 'domcontentloaded', timeout: 60000 }); }
      catch (e) {
        const why = networkBlockReason(e);
        if (why) throw new BlockedError(`connection dropped (${why})`);
        const dead = String((e && e.message) || '').match(/net::(ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_CHANGED)/);
        if (dead) throw new Error(`Could not reach ${o.url} (${dead[1]}). Check the address and your internet connection.`);
        throw e;
      }
      status = resp ? resp.status() : 200;
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(2500);
      const probe = await page.evaluate(() => ({ t: document.title, x: document.body ? document.body.innerText : '' })).catch(() => ({ t: '', x: '' }));
      const why = looksBlocked(status, probe.t, probe.x);
      if (why) throw new BlockedError(`blocked (${why})`);
      const consent = await dismissConsent(page);
      if (consent.length) pre.push(`${o.device}: closed the consent screen ("${consent.join('", "')}") so the page could load`);
    }
    if (o.html) {
      const sh = await shrinkSavedPage(page);
      if (sh.shrunk) pre.push(`${o.device}: compressed ${sh.shrunk} large embedded image${sh.shrunk === 1 ? '' : 's'} (saved ${(sh.savedBytes / 1e6).toFixed(1)} MB)`);
      if (sh.dropped) pre.push(`${o.device}: removed ${sh.dropped} embedded video/audio file${sh.dropped === 1 ? '' : 's'} (too large for a demo)`);
    }

    // Scroll so lazy-loaded images and sections render
    await page.evaluate(async () => {
      const step = Math.max(400, innerHeight * 0.7);
      for (let y = 0; y < Math.min(document.body.scrollHeight, 30000); y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 140));
      }
      window.scrollTo(0, 0);
    }).catch(() => {});
    await page.waitForTimeout(900);

    const cssMap = await inlineStylesheets(page, ctx, o.url);

    const args = {
      segments: o.parsed.segments,
      alternatives: o.parsed.alternatives,
      fallbacks: FALLBACKS,
      position: o.position,
      keepScripts: o.keepScripts,
      adHosts: AD_HOSTS,
      cssMap,
      noindex: true,
      pick: !!o.pick,
      removals: o.pick ? [] : (o.removals || []),
    };
    // Passed as a source string: not affected by the page's CSP, and no eval inside the page
    const result = await page.evaluate(`(${processPage.toString()})(${JSON.stringify(args)})`);

    if (o.pick) {
      // Picker copy: the cleaned page + the hover/click script. No player, no demo files.
      const tag = `<script>${PICKER_SCRIPT}</script>`;
      const at = result.html.lastIndexOf('</body>');
      const html = at >= 0 ? result.html.slice(0, at) + tag + result.html.slice(at) : result.html + tag;
      return { html, notes: [...pre, ...result.warnings.map((w) => `${o.device}: ⚠ ${w}`)] };
    }

    let html = result.html;
    const warnings = [...result.warnings];
    if (o.embed) {
      const e = await embedImages(html, ctx, o.url);
      html = e.html;
      if (e.embedded < e.total) warnings.push(`${o.device}: ${e.total - e.embedded} of ${e.total} images were too large or blocked, so they still load from the publisher.`);
    }
    html = html.replace('<div id="__PLAYER_SLOT__"></div>', () => o.snippet);

    const where = describeSelector(o.parsed);
    const notes = [...pre];
    if (result.used === 'selector') notes.push(`${o.device}: embed placed at "${where}" (${result.detail})`);
    else notes.push(`${o.device}: ⚠ could not place at "${where}" (${result.detail}); used fallback ${result.used.replace('fallback:', '"')}"`);
    if (result.removed) notes.push(`${o.device}: removed ${result.removed} element${result.removed === 1 ? '' : 's'} from the page`);
    warnings.forEach((w) => notes.push(`${o.device}: ⚠ ${w}`));
    return { html, notes, selectorOk: result.used === 'selector' };
  } finally {
    await ctx.close();
  }
}

export async function buildDemo(opts, outRoot) {
  const { url, mode, selector, mobileSelector, position, snippet, keepScripts, html, embed, indexBase = 1, browser: browserMode = 'auto', remove = '', removeMobile = '' } = opts;
  const parsed = parseSelector(selector, { base: indexBase });
  const parsedMobile = mobileSelector ? parseSelector(mobileSelector, { base: indexBase }) : parsed;
  const removals = parseRemovals(remove, { base: indexBase });
  // separate pages: each device has its own list. Single responsive page: the one list is used (phone capture is not made then)
  const removalsMobile = parseRemovals(removeMobile, { base: indexBase });

  const id =
    new Date().toISOString().replace(/[-:T]/g, '').slice(2, 12) +
    '-' + new URL(url).hostname.replace(/^www\./, '').replace(/\W+/g, '-') +
    '-' + Math.random().toString(36).slice(2, 6);
  const dir = path.join(outRoot, id);

  const strategies = html ? strategyList('chromium').concat(strategyList('chrome')) : strategyList(browserMode);
  const log = [];
  const tried = [];
  let browser = null, first = null, usedStrategy = null;

  const base = { url, position, snippet, keepScripts, html, embed };
  const want = mode === 'responsive' ? 'single' : 'separate';

  for (const s of strategies) {
    try {
      browser = await openBrowser(s);
    } catch (e) {
      tried.push(`${s.name}: ${s.connect ? e.message : 'not available'}`);
      continue;
    }
    try {
      first = await capture(browser, { ...base, parsed, removals, device: 'desktop' });
      usedStrategy = s;
      break;
    } catch (e) {
      await browser.close().catch(() => {});
      browser = null;
      if (e instanceof BlockedError) { tried.push(`${s.name}: ${e.message}`); continue; }
      throw e; // network error, timeout, etc.
    }
  }

  if (!first) {
    const err = new BlockedError(
      'The site blocked or dropped the connection from every automated browser we tried (' + tried.join('; ') + '). ' +
      'Open the page in your own Chrome, save it with your Save Page extension, then use "Upload saved page" below instead.'
    );
    err.code = 'BLOCKED';
    throw err;
  }
  if (tried.length && !html) log.push(`Site blocked earlier attempts, worked with: ${usedStrategy.name}`);

  fs.mkdirSync(dir, { recursive: true });
  const files = {};
  try {
    if (want === 'separate') {
      const m = await capture(browser, { ...base, parsed: parsedMobile, removals: removalsMobile, device: 'mobile' });
      const st = { byHash: new Map(), files: 0, bytes: 0 };
      const d1 = externalizeAssets(first.html, dir, st), m1 = externalizeAssets(m.html, dir, st);
      fs.writeFileSync(path.join(dir, 'desktop.html'), d1.html);
      fs.writeFileSync(path.join(dir, 'mobile.html'), m1.html);
      if (st.files) log.push(`Moved ${st.files} large image/font file(s) (${formatBytes(st.bytes)}) out of the pages into assets/ so each file stays small.`);
      log.push(`Page size: desktop ${formatBytes(Buffer.byteLength(first.html))} to ${formatBytes(Buffer.byteLength(d1.html))}, mobile ${formatBytes(Buffer.byteLength(m.html))} to ${formatBytes(Buffer.byteLength(m1.html))} (HTML only).`);
      // Router: phones get mobile.html, everything else desktop.html
      fs.writeFileSync(
        path.join(dir, 'index.html'),
        `<!DOCTYPE html><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><script>
var m=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||Math.min(screen.width,innerWidth)<=768;
location.replace((m?'mobile.html':'desktop.html')+location.search+location.hash);
</script><a href="desktop.html">Desktop</a> | <a href="mobile.html">Mobile</a>`
      );
      files.desktop = 'desktop.html';
      files.mobile = 'mobile.html';
      log.push(...first.notes, ...m.notes);
    } else {
      const st = { byHash: new Map(), files: 0, bytes: 0 };
      const d1 = externalizeAssets(first.html, dir, st);
      fs.writeFileSync(path.join(dir, 'index.html'), d1.html);
      if (st.files) log.push(`Moved ${st.files} large image/font file(s) (${formatBytes(st.bytes)}) out of the page into assets/.`);
      log.push(...first.notes);
    }
  } finally {
    await browser.close().catch(() => {});
  }
  files.main = 'index.html';
  const lim = limitProblems(dir);
  if (lim.tooBig.length) log.push(`Warning: ${lim.tooBig.length} file(s) are over Cloudflare's 25 MiB per-file limit (largest ${formatBytes(lim.tooBig[0].size)}: ${lim.tooBig[0].rel}). Deploy will be blocked; try without "Keep publisher scripts" or remove heavy media.`);
  return { id, files, log, size: lim.total, fileCount: lim.files };
}


/* ---------- "Pick on page": a cleaned copy of the page with a hover/click picker, no player ---------- */
export async function buildPick(opts, pickRoot) {
  const { url, device = 'desktop', html, keepScripts = false, browser: browserMode = 'auto' } = opts;
  const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const strategies = html ? strategyList('chromium').concat(strategyList('chrome')) : strategyList(browserMode);
  const tried = [];
  let out = null, usedStrategy = null;

  for (const s of strategies) {
    let browser;
    try { browser = await openBrowser(s); } catch (e) { tried.push(`${s.name}: ${s.connect ? e.message : 'not available'}`); continue; }
    try {
      out = await capture(browser, {
        url, html, keepScripts, device: device === 'mobile' ? 'mobile' : 'desktop',
        pick: true, parsed: { segments: [] }, position: 'after', snippet: '', embed: false,
      });
      usedStrategy = s;
      break;
    } catch (e) {
      if (e instanceof BlockedError) { tried.push(`${s.name}: ${e.message}`); continue; }
      throw e;
    } finally {
      await browser.close().catch(() => {});
    }
  }
  if (!out) {
    const err = new BlockedError(
      'The site blocked or dropped the connection from every automated browser we tried (' + tried.join('; ') + '). ' +
      'Open the page in your own Chrome, save it with your Save Page extension, then use "Upload saved page" in More options.'
    );
    err.code = 'BLOCKED';
    throw err;
  }
  const dir = path.join(pickRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), out.html);
  return { id, notes: out.notes, strategy: usedStrategy.name };
}
