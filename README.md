
# DemoForge

**Preview any embed, widget, ad unit or script on a real web page, then share it as a clean link that can expire on its own.**

Paste a page URL, paste your embed code, pick where it goes, and get a ready-to-share demo.
No more "Save Page As → open in VS Code → delete ads → paste snippet" routine.

[![CI](https://github.com/Ritik15Tiwari/demoforge/actions/workflows/ci.yml/badge.svg)](https://github.com/Ritik15Tiwari/demoforge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![Playwright](https://img.shields.io/badge/built%20with-Playwright-45ba4b)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)

<img src="docs/img/create-light.png" alt="DemoForge, create screen" width="860">

[Features](#features) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [Publishing links](#publishing-links-cloudflare-pages) · [Docs](#documentation) · [Contributing](#contributing)

</div>

---

## What it does

DemoForge opens a live page in a headless browser, removes the clutter (ads, trackers, consent banners, popups, scroll locks), inserts **your** HTML or script exactly where you choose, and saves the result as a self-contained page. It can then publish that page to Cloudflare Pages under a link name you choose, with an optional expiry date.

It is built for people who need to show how something *looks on a real site* before it exists there:

- **Ad tech and monetization:** video players, native ad units, sticky/floating formats, header-bidding mockups for publisher pitches.
- **Widgets and SaaS embeds:** chat bubbles, newsletter pop-ups, consent tools, recommendation carousels, comment systems.
- **Product, design and sales teams:** "here is our feature on your homepage" mockups, concept reviews, client previews.
- **QA and support:** reproduce how a script behaves on a given page, with a link to hand to a colleague.

## Features

| | |
|---|---|
| **Headless snapshot** | Playwright + Chromium loads the page like a real visitor (desktop 1366×900 or phone), waits for it to settle, then cleans and freezes it. |
| **Three ways to place the embed** | Quick **dropdown** presets, a **JS-style custom selector**, or **Pick on page**: hover any element, click it, choose Before / After. |
| **Remove what's in the way** | In the picker, switch to *Remove element*, click banners, pop-ups or leftover ads and they disappear from the demo. A side panel lists them with *Undo*; the list is plain text you can edit. Desktop and mobile each have their own tab and list. |
| **Selector syntax you already know** | `.class`, `#id`, `.post.entry`, `.content p[2]`, `.row > div[3]`, `.card[last]`, `[-2]`, pasted `class="..."` or `document.querySelectorAll(...)[n]`, and `a, b` fallbacks. |
| **Tag name only** | If all your embeds share one div + script and only a name changes, type just the name and the code is built from a template. |
| **Real phone capture** | Separate desktop and mobile pages are the default: each is captured by a real desktop browser and a real phone. Share one link that routes by device, or the `/desktop.html` and `/mobile.html` links. |
| **Ad and clutter removal** | Ad networks, trackers, overlays, consent banners and scroll locks are stripped; video embeds are kept. |
| **My own Chrome** | Optional mode that drives a real Chrome window on your computer with its own profile: sign in or pass a captcha once and it is remembered. |
| **Block-aware** | Tries several browser strategies (including HTTP/1.1) when a site blocks or drops the connection, with an *Upload saved page* fallback. |
| **Consent and paywall repair** | Consent banners are rejected at capture time, scroll locks and hidden content are repaired, and an empty-page warning is shown. |
| **Big pages** | Large inline images and fonts move to `assets/`; deploys over Cloudflare's 25 MiB per-file limit are stopped early. |
| **Automatic cleanup** | Demo files are deleted after 24 hours (`OUTPUT_KEEP_HOURS`); published links keep working. |
| **Named, expiring links** | Deploy to Cloudflare Pages as `your-name.pages.dev`, expire after **5–60 days** or never. |
| **Link manager** | A *Deployed links* tab shows deploy date, expiry, days left and Active / Expired status, with Copy, Renew, Change expiry and Delete. |
| **Automatic clean-up** | Expired projects are deleted from Cloudflare; the page also hides itself in the visitor's browser the moment it expires. |
| **Light and dark UI** | Responsive interface that works on desktop and mobile, with a theme toggle. |
| **Other hosts** | One-click Netlify and Vercel deploys, or just share the local or hosted `/demo/...` link. |
| **Isolated previews** | Previews run in a separate origin with a sandbox, so a floating embed cannot attach itself to the tool's own page. |

## Screenshots

<table>
<tr>
<td><img src="docs/img/preview.png" alt="Preview with the embed placed in the page"><br><sub>Preview of the cleaned page with your embed in place, plus one-click publish.</sub></td>
<td><img src="docs/img/create-dark.png" alt="Dark theme"><br><sub>Link name, expiry and dark theme.</sub></td>
</tr>
<tr>
<td><img src="docs/img/deployed-links-light.png" alt="Deployed links"><br><sub>Every published link with deploy date, expiry, status and actions.</sub></td>
<td><img src="docs/img/picker-light.png" alt="Element picker"><br><sub>Pick the embed position and remove clutter, with separate Desktop and Mobile tabs.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/img/preview-mobile-light.png" alt="Mobile preview"><br><sub>Real phone capture with a mobile preview.</sub></td>
</tr>
</table>

## Quick start

Requirements: **Node.js 20+** and about 500 MB of disk for Chromium.

```bash
git clone https://github.com/Ritik15Tiwari/demoforge.git
cd demoforge
npm install
npm run setup         # downloads Chromium once
cp .env.example .env  # optional: only needed for publishing
npm start
```

Open <http://localhost:3000>, then:

1. Paste the **page URL**.
2. Choose **where the embed goes** (dropdown, selector, or **Pick on page**).
3. Paste your **embed code** (HTML + `<script>`).
4. Click **Generate demo** and check the desktop and mobile preview (or **Open in phone window**).
5. Click **Deploy to Cloudflare**, set the **link name** and **expiry** in the panel, and share the link.

Generated pages are also served locally at `http://localhost:3000/demo/<id>/`.

> Windows tip: if PowerShell blocks `npm`, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, or use Command Prompt.

## Publishing links (Cloudflare Pages)

1. In Cloudflare create an **API token** with **Account → Cloudflare Pages → Edit**, and note your **Account ID**.
2. Put both in `.env`:
   ```ini
   CLOUDFLARE_API_TOKEN=...
   CLOUDFLARE_ACCOUNT_ID=...
   ```
3. Restart the tool. A **Deploy to Cloudflare** button appears after each demo is generated.

Each link is its own Pages project, so the name you type becomes the address (`Acme News Demo` → `https://acme-news-demo.pages.dev`). Cloudflare Pages allows **100 projects per account**; expired links are deleted automatically, which frees their slot. Details, caveats and the expiry model are in [docs/cloudflare-links.md](docs/cloudflare-links.md).

## Placing the embed

```text
.class  #id  tag               standard CSS
.post.entry                    two classes on one element
.content p[2]                  2nd <p> inside .content (counting starts at 1; switchable to 0)
.row > div[3]                  3rd div that is a direct child of .row
.card[last]   .card[-2]        last / second from the end
class="post entry"             pasted class attribute
document.querySelectorAll('.x')[2]   pasted JS also works
h2, h3[2]                      comma = alternatives, first one that matches wins
```

### Removing elements

Click **Pick elements to remove**, hover (the highlight turns red), click, then **Remove this element**. Selectors are collected one per line in *Remove elements from the page* and can be typed by hand too. Add `[all]` to remove every match (`.promo[all]`). In separate desktop and mobile mode the picker window has a **Desktop page** and a **Mobile page** tab (each a real capture of that device) and each page has its own list: the desktop list only affects the desktop page, the mobile list only the mobile page. Picked the wrong element? Use **↩ Undo** in the side panel.

Placement can be **Before it**, **After it**, **Inside it, at the start** or **Inside it, at the end**. Full reference: [docs/selectors.md](docs/selectors.md).

### Tag name only

Under **Your embed**, choose **Tag name only** and enter just the name (`my-widget-123`). The div and script are generated from a template, which you set with `SNIPPET_TEMPLATE` in `.env` (it must contain `{{TAG}}`; the built-in default is an example in `snippet.js`). Pasting a whole div + script, or the script URL, also works: the name is picked out of it. Names are validated (letters, numbers, `.`, `-`, `_`), so nothing can be injected through the name.

## How it works

```mermaid
flowchart LR
  A[Page URL + embed code] --> B[Headless Chromium<br/>desktop or mobile]
  B --> C[Clean page<br/>ads, trackers, overlays]
  C --> D[Resolve target<br/>selector or picked element]
  D --> E[Insert embed + inline CSS<br/>self-contained HTML]
  E --> F[output/ID/]
  F --> G[Preview]
  F --> H[Deploy to Cloudflare Pages<br/>name + expiry]
  H --> I[Deployed links list<br/>status and clean-up]
```

Architecture notes, file map and design decisions: [docs/architecture.md](docs/architecture.md).

## Configuration

All settings live in `.env` (see [.env.example](.env.example)).

| Variable | Purpose |
|---|---|
| `PORT` | Port to listen on (default `3000`). |
| `ACCESS_KEY` | Password for the generator. **Set this when hosting publicly.** |
| `PUBLIC_URL` | Base URL used for share links when hosted behind a domain. |
| `OUTPUT_KEEP_HOURS` | Hours before generated demos in `output/` are deleted (default `24`). |
| `CHROME_PATH`, `CHROME_DEBUG_PORT` | Optional: Chrome location and debugging port (default `9222`) for *My own Chrome*. |
| `REPO_URL` | Repository URL for the footer links (defaults to `package.json`). |
| `DATA_DIR` | Where the deployed-links list and saved site copies live (default `./data`). |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Enables Cloudflare Pages publishing. |
| `NETLIFY_TOKEN`, `VERCEL_TOKEN`, `VERCEL_TEAM_ID` | Optional one-click hosts. |
| `DEMO_LOCALE`, `DEMO_TIMEZONE` | Browser identity used for snapshots (default `en-IN`, `Asia/Kolkata`). |

## Hosting it for a team

Running it on your own machine is the simplest and safest setup. To run it for a team on a VPS, use the included Docker setup: see [docs/self-hosting.md](docs/self-hosting.md). Always set `ACCESS_KEY` and keep `output/` and `data/` on a persistent disk. Hosts that sleep or wipe their disk are a poor fit, because the link list lives on disk.

## Project layout

```text
server.js        Express app and API (generate, pick, deploy, deployments)
assets.js        Moves big inline images/fonts to files, Cloudflare size limits
snapshot.js      Browser session, CSS inlining, strategies and fallbacks
inpage.js        Runs inside the page: target resolution and cleaning
selector.js      Selector parser (JS-style syntax, [n] indexes)
picker.js        Hover-to-pick script injected into the picker copy
cloudflare.js    Cloudflare Pages deploy, renew, delete, expiry sweep
registry.js      Deployed-links store and status logic
guard.js         Expiry script added to every deployed page
deploy.js        Netlify and Vercel deploys
public/          Single-page UI (light / dark)
test/            Unit tests (no browser needed)
docs/            Architecture, selectors, Cloudflare notes, self-hosting
```

## Testing

```bash
npm test
```

The tests cover the selector parser and resolver, the pick-on-page script, and the Cloudflare deploy, expiry, renew and delete logic against a fake Cloudflare API. They run in jsdom, so no browser or credentials are needed. Snapshotting real sites with Chromium is not covered by automated tests.

## Limitations

- Sites behind strong bot protection may refuse automated browsers. The tool tries several strategies and offers *Upload saved page* as a fallback, but cannot guarantee access.
- Pages that require a login or depend heavily on client-side state may not snapshot cleanly.
- The snapshot is a static copy: interactive parts of the original page (menus, carousels) may not work unless you enable *Keep publisher scripts* under More options.
- Embeds that check their own domain or load only from approved origins may behave differently on a `pages.dev` address.

## Responsible use

This tool copies the appearance of third-party web pages. Use it for **honest previews and mock-ups** (pitches, internal reviews, QA), not to impersonate a site or mislead people.

- Respect the terms of the sites you capture and the rights of their owners.
- Do not use demos to collect credentials, payments or personal data, or to pass off a mock-up as the real site.
- Published demo pages are marked `noindex` so search engines skip them, and the expiry option exists so mock-ups do not stay online forever. Prefer short expiries.

## Documentation

| Guide | What is in it |
|---|---|
| [User guide](docs/user-guide.md) | Step by step: create, pick, preview, deploy and manage links |
| [Selectors](docs/selectors.md) | Full selector syntax with examples |
| [Cloudflare links](docs/cloudflare-links.md) | How naming, expiry, renewal and clean-up work |
| [Self-hosting](docs/self-hosting.md) | Docker and VPS setup for a team |
| [Architecture](docs/architecture.md) | File map and design decisions |
| [Troubleshooting and FAQ](docs/troubleshooting.md) | Blocked sites, empty pages, limits and fixes |

## Roadmap

- Saved presets for common publisher layouts
- Bulk deploy of several demos at once
- Export a demo as a single zip
- Optional login for team use

Ideas are welcome: open a [feature request](https://github.com/Ritik15Tiwari/demoforge/issues/new/choose).

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. For security problems see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
