# Contributing

Thanks for helping improve DemoForge.

## Getting set up

```bash
git clone https://github.com/Ritik15Tiwari/demoforge.git
cd demoforge
npm install
npm run setup     # Chromium, only needed to run the app
npm test          # unit tests, no browser or credentials needed
npm start
```

Node.js 20 or newer is required.

## Guidelines

- Keep it dependency-light and build-step-free. Plain ES modules and a single `public/index.html`.
- Add or update a test in `test/` when you change selector parsing, in-page logic or Cloudflare handling.
- The UI must work on desktop and mobile and in light and dark themes.
- Never put real tokens, personal data or third-party page content in commits, tests or screenshots. Use `example.com` style addresses.
- Match the existing style: small functions, early returns, comments that explain *why*.

## Pull requests

1. Open an issue first for larger changes.
2. Branch from `main`, keep the change focused.
3. Run `npm run check && npm test`.
4. Describe what changed and how you tested it. Screenshots help for UI changes.

## Reporting bugs

Use the bug template. Include the page URL if it is public, the selector you used, the log lines shown under the result, and your Node version and OS. Remove any tokens.

By contributing you agree that your work is released under the [MIT License](LICENSE).
