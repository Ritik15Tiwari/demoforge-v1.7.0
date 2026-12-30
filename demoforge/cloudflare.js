// Cloudflare Pages: ONE project per demo, so the title becomes the link (<title>.pages.dev)
// and an expired link can really be deleted without touching any other demo.
import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { injectGuard } from './guard.js';
import { limitProblems, formatBytes } from './assets.js';
import { HttpError, DAY, CF_PROJECT_LIMIT, titleToSlug, defaultSlug, parseExpiry, statusOf, decorate, slugify } from './registry.js';

const run = (cmd) =>
  new Promise((resolve) =>
    exec(cmd, { env: process.env, timeout: 300000, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ err, out: `${stdout}\n${stderr}`.replace(/\x1b\[[0-9;]*m/g, '') })
    )
  );
export const hooks = { run };   // tests replace this

export const configured = () => !!(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID);
export const legacyProject = () => slugify(process.env.CF_PAGES_PROJECT || 'player-demos', 58);

async function cf(method, p, body) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}${p}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await r.json(); } catch {}
  return {
    ok: r.ok && json?.success !== false, status: r.status, json,
    msg: ((json && json.errors) || []).map((e) => e.message).join('; ') || `HTTP ${r.status}`,
  };
}

function cfFail(r, what) {
  if (r.status === 401 || r.status === 403)
    return new HttpError(502, `Cloudflare refused the token while ${what}. The API token needs: Account → Cloudflare Pages → Edit. (${r.msg})`);
  if (/limit|maximum|quota/i.test(r.msg))
    return new HttpError(502, `Cloudflare says the project limit is reached (${CF_PROJECT_LIMIT} per account on the free plan). Delete expired links from the list, then try again. (${r.msg})`);
  return new HttpError(502, `Cloudflare error while ${what}: ${r.msg}`);
}

async function ensureProject(slug) {
  const c = await cf('POST', '/pages/projects', { name: slug, production_branch: 'main' });
  if (c.ok) return { subdomain: c.json?.result?.subdomain || `${slug}.pages.dev`, created: true, used: false };
  const g = await cf('GET', `/pages/projects/${slug}`);
  if (g.ok) {
    const p = g.json?.result || {};
    return { subdomain: p.subdomain || `${slug}.pages.dev`, created: false, used: !!(p.latest_deployment || p.canonical_deployment) };
  }
  throw cfFail(c, 'creating the project');
}

async function deleteProject(slug) {
  const r = await cf('DELETE', `/pages/projects/${slug}`);
  if (r.ok || r.status === 404) return;
  throw cfFail(r, 'deleting the project');
}

// Copy a demo (including assets/) into a stage folder; every html file gets the expiry guard
function copyTree(src, dest, expiresAtMs, top = true) {
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    const s = path.join(src, f);
    if (f.startsWith('.')) continue;
    const st = fs.statSync(s);
    if (st.isDirectory()) copyTree(s, path.join(dest, f), expiresAtMs, false);
    else if (/\.html?$/i.test(f)) fs.writeFileSync(path.join(dest, f), injectGuard(fs.readFileSync(s, 'utf8'), expiresAtMs));
    else fs.copyFileSync(s, path.join(dest, f));
  }
}
function writeSite(srcDir, destDir, expiresAtMs) {
  fs.rmSync(destDir, { recursive: true, force: true });
  copyTree(srcDir, destDir, expiresAtMs);
  fs.writeFileSync(path.join(destDir, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n');
}

// Refuse early (before touching Cloudflare) when a file is over the Pages limits
export function assertDeployable(dir) {
  const p = limitProblems(dir);
  if (p.tooBig.length) {
    const b = p.tooBig[0];
    throw new HttpError(413, `Cloudflare Pages accepts at most 25 MiB per file, but ${b.rel} is ${formatBytes(b.size)}. Generate again without "Keep publisher scripts" or remove heavy media, then deploy.`);
  }
  if (p.tooMany) throw new HttpError(413, `This demo has ${p.files} files; Cloudflare Pages allows 20,000 per site.`);
  return p;
}

async function wranglerDeploy(stage, slug) {
  const r = await hooks.run(`npx --yes wrangler@4 pages deploy "${stage}" --project-name ${slug} --branch main --commit-dirty=true`);
  if (r.err) throw new HttpError(502, 'Cloudflare deploy failed: ' + r.out.trim().split('\n').slice(-6).join(' ').slice(0, 300));
}

export function createService({ registry, outDir, dataDir }) {
  const sitesDir = path.join(dataDir, 'sites');       // clean copy of everything we deployed (needed to renew)
  const stageRoot = path.join(dataDir, '.stage');
  fs.mkdirSync(sitesDir, { recursive: true });

  // Cloudflare jobs run one after another (wrangler + registry file are not meant to be used in parallel)
  let chain = Promise.resolve();
  const queue = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  const need = () => { if (!configured()) throw new HttpError(400, 'Cloudflare credentials are not set in .env (CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID).'); };

  async function publish(slug, srcDir, days, allowUsed) {
    const expiresAtMs = days ? Date.now() + days * DAY : null;
    const stage = path.join(stageRoot, slug);
    writeSite(srcDir, stage, expiresAtMs);
    const proj = await ensureProject(slug);
    if (proj.used && !allowUsed) {
      throw new HttpError(409, `A Cloudflare project named "${slug}" already exists in your account and was not made by this tool. Choose a different title.`);
    }
    try {
      await wranglerDeploy(stage, slug);
    } catch (e) {
      if (proj.created) await deleteProject(slug).catch(() => {});   // do not leave an empty project behind
      throw e;
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
    return { url: `https://${proj.subdomain}/`, expiresAtMs };
  }

  const deploy = ({ id, title, expiryDays }) => queue(async () => {
    need();
    if (!/^[\w-]+$/.test(id || '')) throw new HttpError(400, 'Bad demo id');
    const src = path.join(outDir, id);
    if (!fs.existsSync(src)) throw new HttpError(404, 'Demo not found');
    const days = parseExpiry(expiryDays);

    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(src, '.meta.json'), 'utf8')); } catch {}
    const host = (() => { try { return new URL(meta.url).hostname; } catch { return id; } })();
    const typed = String(title || '').trim();
    const slug = typed ? titleToSlug(typed, [legacyProject()]) : defaultSlug(host);

    const ex = registry.get(slug);
    if (ex && !(ex.cleaned && statusOf(ex) === 'expired'))
      throw new HttpError(409, `The link name "${slug}" is already used in your list. Pick another title, or delete / renew the existing one.`);

    assertDeployable(src);
    // A saved copy is only needed to renew an expiring link; links with no expiry never need one.
    const siteDir = days ? path.join(sitesDir, slug) : src;
    if (days) {
      fs.rmSync(siteDir, { recursive: true, force: true });
      fs.cpSync(src, siteDir, { recursive: true, filter: (s) => !path.basename(s).startsWith('.') || s === src });
    }
    const variants = fs.existsSync(path.join(src, 'desktop.html')) && fs.existsSync(path.join(src, 'mobile.html')) ? ['desktop.html', 'mobile.html'] : [];

    let r;
    try { r = await publish(slug, siteDir, days, false); }
    catch (e) { if (days) fs.rmSync(siteDir, { recursive: true, force: true }); throw e; }

    const now = Date.now();
    const rec = {
      slug, id, title: typed || slug, url: r.url, source: meta.url || null,
      deployedAt: new Date(now).toISOString(), expiryDays: days,
      expiresAt: r.expiresAtMs ? new Date(r.expiresAtMs).toISOString() : null,
      cleaned: false, legacy: false, variants, hasCopy: !!days,
    };
    registry.put(rec);
    return { ...decorate(rec), slugChanged: !!typed && typed !== slug, nameDiffers: !r.url.startsWith(`https://${slug}.`) };
  });

  const renew = (slug, expiryDays) => queue(async () => {
    need();
    const rec = registry.get(slug);
    if (!rec) throw new HttpError(404, 'Link not found in the list');
    if (rec.legacy) throw new HttpError(400, 'This older link lives in the shared project and cannot be renewed. Generate it again with a new title.');
    const days = parseExpiry(expiryDays);
    let siteDir = path.join(sitesDir, slug);
    if (!fs.existsSync(siteDir)) siteDir = path.join(outDir, rec.id);
    if (!fs.existsSync(siteDir)) throw new HttpError(410, 'No saved copy of this demo is kept (links with no expiry, or cleaned-up output), so it cannot be redeployed. Generate it again and deploy with the new expiry.');
    assertDeployable(siteDir);
    const r = await publish(slug, siteDir, days, true);
    const next = {
      ...rec, url: r.url, expiryDays: days, cleaned: false, cleanedAt: undefined, cleanError: undefined,
      renewedAt: new Date().toISOString(), hasCopy: siteDir.startsWith(sitesDir),
      expiresAt: r.expiresAtMs ? new Date(r.expiresAtMs).toISOString() : null,
    };
    registry.put(next);
    return decorate(next);
  });

  const remove = (slug) => queue(async () => {
    const rec = registry.get(slug);
    if (!rec) throw new HttpError(404, 'Link not found in the list');
    if (!rec.legacy && !rec.cleaned) { need(); await deleteProject(slug); }
    registry.remove(slug);
    fs.rmSync(path.join(sitesDir, slug), { recursive: true, force: true });
    return { ok: true, legacy: !!rec.legacy };
  });

  // Take expired links down from Cloudflare (the project is deleted; the page also hides itself after expiry)
  const sweep = () => queue(async () => {
    if (!configured()) return { skipped: true, removed: 0, failed: 0 };
    let removed = 0, failed = 0;
    for (const rec of registry.all().slice()) {
      if (rec.legacy || rec.cleaned || statusOf(rec) !== 'expired') continue;
      try {
        await deleteProject(rec.slug);
        registry.put({ ...rec, cleaned: true, cleanedAt: new Date().toISOString(), cleanError: undefined });
        removed++;
      } catch (e) {
        registry.put({ ...rec, cleanError: String(e.message).slice(0, 200) });
        failed++;
      }
    }
    return { removed, failed };
  });

  const list = () => {
    const items = registry.all().map((r) => decorate(r)).sort((a, b) => Date.parse(b.deployedAt) - Date.parse(a.deployedAt));
    const used = items.filter((r) => !r.legacy && !r.cleaned).length;
    return { items, projectsUsed: used, projectLimit: CF_PROJECT_LIMIT, configured: configured() };
  };

  return { deploy, renew, remove, sweep, list };
}
