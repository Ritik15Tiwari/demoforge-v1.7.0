# Troubleshooting and FAQ

| Problem | What to do |
|---|---|
| **Access Denied** or an empty page | The site blocks automated browsers. Try *My own Chrome* under **More options → Browser**, or save the page in your browser and use **Upload saved page**. |
| **ERR_HTTP2_PROTOCOL_ERROR** or a dropped connection | DemoForge retries with HTTP/1.1 automatically. If it still fails, use *My own Chrome*. |
| The page is blank or will not scroll | A consent wall or scroll lock is in the way. Use **Pick elements to remove** and click the overlay, or add its selector under *Remove elements*. |
| The embed does not appear | Check the selector in the picker. Try **Bigger (parent)**, or use *Inside it, at the start*. Also make sure your embed code is complete (div + script). |
| Mobile looks like a small desktop | Set **Output** to *Separate desktop + mobile pages*, then check **Mobile preview**. |
| **Deploy to Cloudflare** is missing | Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to `.env` and restart. |
| Cloudflare project limit reached | The free plan allows 100 Pages projects. Delete expired links from the **Deployed links** tab. |
| A file is over 25 MiB | Cloudflare rejects files above 25 MiB. Large images and fonts are moved to `assets/` automatically; if one file is still too large, remove it or choose a lighter page. |
| `npm` is blocked in PowerShell | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, or use Command Prompt. |
| Footer links go to the wrong repository | Set `REPO_URL` in `.env`, or fix `repository` in `package.json`. |

## FAQ

**Does it change the real site?** No. It saves a static copy and edits only that copy.

**Where are my files?** In `output/` (deleted after 24 hours) and, for expiring links, `data/sites/`.

**Can I host it for a team?** Yes. See [self-hosting.md](self-hosting.md) and always set `ACCESS_KEY`.

**Is it free?** Yes, MIT licensed. Cloudflare Pages has its own free-plan limits.
