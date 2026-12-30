import fs from 'fs';
import path from 'path';

export const MIN_DAYS = 5;
export const MAX_DAYS = 60;
export const DAY = 86400000;
export const CF_PROJECT_LIMIT = 100;   // Cloudflare Pages, free plan: projects per account

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// "My Site Demo!" -> "my-site-demo"
export const slugify = (s, max = 58) =>
  String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');

const RESERVED = new Set(['www', 'api', 'admin', 'dashboard', 'pages', 'cloudflare', 'workers', 'mail', 'index']);

// The name the person types becomes the link: <slug>.pages.dev
export function titleToSlug(title, extraReserved = []) {
  const slug = slugify(title);
  if (slug.length < 3) throw new HttpError(400, 'Title needs at least 3 letters or digits (it becomes the link, for example acme-news-demo.pages.dev).');
  if (RESERVED.has(slug) || extraReserved.includes(slug)) throw new HttpError(400, `"${slug}" is reserved. Please choose a different title.`);
  return slug;
}

// Name used when the title is left empty: <site>-demo-<4 random chars>
export function defaultSlug(hostOrId) {
  const base = slugify(String(hostOrId || 'player').replace(/^www\./, ''), 40) || 'player';
  return `${base}-demo-${Math.random().toString(36).slice(2, 6)}`;
}

// null / "" / "none" / "never" -> no expiry ; otherwise whole days from MIN_DAYS to MAX_DAYS
export function parseExpiry(v) {
  if (v === null || v === undefined || v === '' || /^(none|never|no)$/i.test(String(v))) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < MIN_DAYS || n > MAX_DAYS)
    throw new HttpError(400, `Expiry must be a whole number of days from ${MIN_DAYS} to ${MAX_DAYS}, or "No expiry".`);
  return n;
}

export function statusOf(rec, now = Date.now()) {
  return rec.expiresAt && now >= Date.parse(rec.expiresAt) ? 'expired' : 'active';
}

export function decorate(rec, now = Date.now()) {
  const status = statusOf(rec, now);
  const msLeft = rec.expiresAt ? Date.parse(rec.expiresAt) - now : null;
  return {
    ...rec,
    status,
    daysLeft: msLeft === null ? null : Math.max(0, Math.ceil(msLeft / DAY)),
    cleanupPending: status === 'expired' && !rec.legacy && !rec.cleaned,
    canRenew: !rec.legacy && rec.hasCopy !== false,
    links: rec.url ? { main: rec.url, ...(rec.variants && rec.variants.length ? { desktop: rec.url + 'desktop.html', mobile: rec.url + 'mobile.html' } : {}) } : {},
  };
}

// ---- small JSON file store (written atomically) ----
export class Registry {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data = { version: 1, legacyImported: false, items: [] };
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (d && Array.isArray(d.items)) this.data = { version: 1, legacyImported: !!d.legacyImported, items: d.items };
    } catch {}
  }
  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  all() { return this.data.items; }
  get(slug) { return this.data.items.find((r) => r.slug === slug); }
  put(rec) {
    const i = this.data.items.findIndex((r) => r.slug === rec.slug);
    if (i >= 0) this.data.items[i] = rec; else this.data.items.push(rec);
    this.save();
    return rec;
  }
  remove(slug) {
    this.data.items = this.data.items.filter((r) => r.slug !== slug);
    this.save();
  }
}

// Links made before this version lived in ONE shared Pages project and were recorded in output/.deploys.json.
// Import them once, so they appear in the list (they keep working: that project is never touched again).
export function importLegacy(reg, outDir) {
  if (reg.data.legacyImported) return 0;
  const old = path.join(outDir, '.deploys.json');
  let n = 0;
  try {
    const db = JSON.parse(fs.readFileSync(old, 'utf8'));
    for (const [id, v] of Object.entries(db)) {
      if (!v || !v.cloudflare || reg.get(id)) continue;
      let when = fs.statSync(old).mtimeMs, source = null;
      try { when = fs.statSync(path.join(outDir, id)).birthtimeMs || fs.statSync(path.join(outDir, id)).mtimeMs; } catch {}
      try { source = JSON.parse(fs.readFileSync(path.join(outDir, id, '.meta.json'), 'utf8')).url; } catch {}
      reg.data.items.push({
        slug: id, id, title: id, url: v.cloudflare, source,
        deployedAt: new Date(when).toISOString(), expiryDays: null, expiresAt: null,
        cleaned: false, legacy: true,
      });
      n++;
    }
  } catch {}
  reg.data.legacyImported = true;
  reg.save();
  return n;
}
