# Architecture

DemoForge is a small Node.js (ES modules) app: an Express server, a headless-browser pipeline, and a single-page UI with no build step.

## Request flow

```mermaid
sequenceDiagram
  participant UI as Browser UI
  participant S as server.js
  participant SN as snapshot.js
  participant P as Chromium page (inpage.js)
  participant CF as cloudflare.js
  UI->>S: POST /api/generate (url, selector, embed)
  S->>SN: buildDemo()
  SN->>P: open page, try strategies until not blocked
  SN->>SN: download + inline CSS (Node side, with Referer)
  SN->>P: processPage(): resolve target, clean, insert embed
  P-->>SN: cleaned HTML + notes
  SN-->>S: output/<id>/index.html (+ desktop/mobile files)
  S-->>UI: preview URLs (isolated origin)
  UI->>S: POST /api/deploy (id, title, expiryDays)
  S->>CF: deploy()
  CF->>CF: copy to data/sites/<slug>, inject expiry guard
  CF->>CF: create Pages project + wrangler deploy
  CF-->>UI: https://<slug>.pages.dev
```

## Modules

| File | Responsibility |
|---|---|
| `server.js` | Routes, `.env` loading, access key, private-address blocking, preview origin, periodic expiry sweep. |
| `snapshot.js` | Playwright contexts (device emulation, locale, timezone), block detection and strategy fallback, request blocking for ad hosts, CSS download/rewrite/inlining, optional image embedding. |
| `inpage.js` | One function serialized into the page. Resolves the target **before** cleaning (so indexes match DevTools), removes ads/trackers/overlays/consent banners, freezes images, inserts the embed. |
| `selector.js` | Parses the friendly selector syntax into segments, with `[n]` indexes, base 0 or 1, `[last]`, `[-n]`, pasted class attributes and `querySelectorAll` calls. |
| `picker.js` | Script injected into the *picker copy* of a page: hover highlight, click to select, Parent / Child adjustment, a dashed marker for Before / After. |
| `cloudflare.js` | One Pages project per link: deploy, renew, delete, sweep, list. Jobs are queued so only one runs at a time. |
| `registry.js` | JSON file store for deployed links (atomic writes), slug and expiry validation, status calculation. |
| `guard.js` | Builds the small script placed at the top of every deployed HTML file that hides the page after the expiry time. |
| `deploy.js` | Netlify (zip deploy) and Vercel (file upload) providers. |

## Design decisions

**Resolve the target first, clean second.** Cleaning removes elements, which shifts indexes. Resolving first means `p[2]` matches what you see in DevTools, and an ad slot can be the target itself.

**Static, self-contained output.** The result is plain HTML with inlined CSS (optionally inlined images). It can be hosted anywhere, never calls back to the tool, and keeps working after the original page changes.

**Isolated previews.** Floating or sticky embeds often look at `window.parent`. The preview iframe is served from a different origin (`localhost` vs `127.0.0.1`) or sandboxed, and the picker copy is served with `Content-Security-Policy: sandbox allow-scripts`, so an embed can never attach itself to the tool's own page.

**One Cloudflare project per link.** This gives each link its own address and lets an expired link be deleted without touching any other. The trade-off is Cloudflare's limit of 100 Pages projects per account.

**Two-layer expiry.** The page hides itself in the visitor's browser after the expiry time (works even if the tool is off), and the tool deletes the project when it next runs a sweep.

**No build step, few dependencies.** `express`, `playwright` and `adm-zip` only. Tests use `jsdom` and a fake `fetch`, so they need neither a browser nor credentials.

## Data on disk

| Path | Contents |
|---|---|
| `output/<id>/` | Generated demo (`index.html`, optional `desktop.html` / `mobile.html`, `.meta.json`). |
| `pick/<id>/` | Temporary picker copies, deleted after 3 hours. |
| `data/deployments.json` | The deployed-links list. |
| `data/sites/<slug>/` | The exact files that were deployed, used for Renew. |
