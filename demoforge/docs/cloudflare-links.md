# Cloudflare links: names, expiry and clean-up

## Setup

1. Cloudflare dashboard → **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Permission: **Account → Cloudflare Pages → Edit** (select your account).
3. Copy the token and your **Account ID** into `.env` as `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Restart the tool.

## Link names

The name you type is converted to a slug: `Acme News Demo` → `acme-news-demo` → `https://acme-news-demo.pages.dev`. Leave it empty for an automatic `site-demo-xxxx` name. Names must be at least 3 characters, cannot be reserved words, and cannot already be in your list. If a project of that name exists in your Cloudflare account but was not created by this tool, the deploy stops instead of overwriting it.

## Expiry

Choose **Expires after** 5–60 days, or **No expiry**.

1. **Page guard.** Every deployed HTML file starts with a tiny script. After the expiry time it replaces the page with "This demo link has expired". It runs in the visitor's browser, so it works even when this tool is not running. It relies on the visitor's clock and is a soft lock, not security.
2. **Project deletion.** While the tool runs it checks shortly after start and every 30 minutes, and deletes expired projects through the Cloudflare API. The record is kept and marked *Removed from Cloudflare*. If a delete fails, the error is stored and retried on the next sweep.

A link with **No expiry** has no guard and is never deleted automatically.

## Renew, change expiry, delete

- **Renew / Change expiry** redeploys the saved copy in `data/sites/<slug>` into the same project with a new expiry counted from now. An expired project that was already deleted is recreated with the same name.
- **Delete** removes the Cloudflare project and the record.
- Links from the earlier shared-project version are imported once as *older* and can only be removed from the list.

## Limits

- Cloudflare Pages allows **100 projects per account** and Cloudflare states this limit is not routinely increased. The list shows `N/100 used`. When the limit is hit, delete expired links or use a second account.
- New Cloudflare accounts cannot create projects during their first 48 hours.
- Other Pages limits (file count and size per site, builds) are listed at <https://developers.cloudflare.com/pages/platform/limits/>.

## Files involved

`data/deployments.json` (the list), `data/sites/<slug>/` (what was deployed). Back up `data/`. If it is lost, links already on Cloudflare keep working and still hide themselves at expiry, but the tool no longer knows about them.

## Files, size limits and saved copies (1.6)

- Cloudflare Pages accepts **25 MiB per file** and 20,000 files per site. Large inline images and fonts are moved to `assets/` while the demo is built, and a deploy that would still exceed the limit is stopped before any project is created.
- Separate desktop and mobile demos publish three addresses: the main link (phones are sent to the mobile page), `/desktop.html` and `/mobile.html`.
- A copy of the demo is kept in `data/sites/<name>` only for links that **expire**, because it is what *Renew* redeploys from. Links with no expiry keep no copy, and cannot be renewed after `output/` is cleaned up (they never need to be).
- Generated demos in `output/` are deleted after `OUTPUT_KEEP_HOURS` (default 24).
