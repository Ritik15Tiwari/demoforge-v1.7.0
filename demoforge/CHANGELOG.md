# Changelog

## [Unreleased]

- Refreshed UI: new header with underline tabs, intro strip, calmer cards, accent-blue primary action, tuned light and dark themes.
- Footer links (GitHub, Docs, Issues, License) follow `REPO_URL` or `package.json`.
- New docs: user guide, troubleshooting and FAQ; README gains a docs index and roadmap.

## 1.7.0
- **Renamed to DemoForge.**
- **Desktop and mobile picker instances.** With separate pages, *Pick on page* and *Pick elements to remove* open one window with a Desktop tab and a Mobile tab, each a real capture of that device with its own selection, placement and removed list.
- Much larger picker window; removed elements are listed in a side panel with *Undo*, so the page view never shrinks.
- With separate pages, the desktop removal list applies only to the desktop page and the mobile list only to the mobile page.
- Mobile fields are visible on first load when separate pages are selected (the default).

## 1.6.0
- **Real phone capture is the default.** Separate desktop and mobile pages, each captured by a matching browser; three links (main router, `/desktop.html`, `/mobile.html`). Preview-only phone identity and an *Open in phone window* button.
- Link name and expiry moved into a panel that opens from *Deploy to Cloudflare* (name pre-filled from the site).
- `output/` cleanup after `OUTPUT_KEEP_HOURS` (default 24), no saved copy for no-expiry links, *Clean up now* and *Delete this demo*.
- Big pages: inline images/fonts moved to `assets/`, size shown, 25 MiB per-file check before deploying.
- Network errors (HTTP/2, resets, timeouts) count as blocks; HTTP/1.1 fallback strategies; friendlier messages.
- **My own Chrome** browser option: attaches to a real Chrome window on your computer (own profile, remembers sign-ins), with an *Open my Chrome* button.
- Consent auto-dismiss at capture, page repair (scroll locks, hidden content), empty-page warning.

## 1.5.0
- **Tag name only** mode: when every embed shares the same div + script and only a name changes, enter just the name and the code is built from a template (`SNIPPET_TEMPLATE` in `.env`). Pasting a whole snippet extracts the name. Live preview of the generated code.

## 1.4.0
- **Remove elements from the page.** In *Pick on page* switch to *Remove element* (or use *Pick elements to remove*), click anything in the way, and it is taken out of the demo. Live preview while picking, Undo, parent/child adjustment.
- The removal list is plain text in the form (one selector per line, `[all]` removes every match), editable by hand, with a separate list for the mobile page.
- Indexes are counted on the original page, so removing things never shifts where the embed goes.

## 1.3.0
- Named Cloudflare links (`<name>.pages.dev`), one Pages project per link.
- Optional expiry (5–60 days or none) with an on-page guard and automatic project deletion.
- *Deployed links* tab: deploy date, expiry, days left, Active / Expired status, Renew, Change expiry, Delete.
- Redesigned interface with light and dark themes.
- Project renamed to Embed Demo Studio with neutral wording; unit tests and CI added.

## 1.2.0
- *Pick on page*: hover and click to choose the element, then Before / After, Bigger / Smaller.

## 1.1.0
- JS-style selectors (`.class`, `#id`, `p[2]`, `[last]`, pasted class attributes and `querySelectorAll`).
- Desktop and mobile previews, block detection with browser strategies, saved-page upload.
- More robust cleaning for broken layouts.

## 1.0.0
- Headless snapshot, ad and clutter removal, embed insertion, local demo pages.
- One-click Netlify, Vercel and Cloudflare Pages deploys.
