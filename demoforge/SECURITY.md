# Security policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Use GitHub's private vulnerability reporting (Security tab → *Report a vulnerability*) or contact the maintainer directly. Include steps to reproduce and the impact. You will get an acknowledgement as soon as the maintainer can respond.

## Things to know when running this tool

- The generator fetches URLs you give it. It refuses private and loopback addresses, but you should still **set `ACCESS_KEY` and use HTTPS** if it is reachable from the internet.
- The snapshotted page and your embed run in a browser. Previews are isolated (separate origin / sandbox) so an embed cannot touch the tool's own page.
- API tokens live in `.env`. Never commit it (it is in `.gitignore`). Give Cloudflare tokens only the *Account → Cloudflare Pages → Edit* permission.
- Published demo pages are `noindex`, but links are public to anyone who has them. Use expiry for anything that should not stay online.
