# nemus-kobotoolbox

Companion web app for KoboToolbox: it pulls field survey submissions from a KoboToolbox account,
keeps a redundant local copy, runs quality checks and presents ready-made analysis (tables, charts,
maps), with an optional AI interpretation layer. Personal proof of concept.

## How it works

- KoboToolbox (EU server) and the KoboCollect app handle form design and offline field collection.
- `site/` is a static page published on GitHub Pages. It runs entirely in the browser.
- A small stateless Cloudflare Worker relays read-only requests from the page to the KoboToolbox
  API, because the KoboToolbox API does not allow cross-origin browser requests.
- API tokens and keys are pasted into the page by the user and stay in that browser. They are never
  committed. This repository is public and holds code only: no survey data, no secrets.

## Build and test

Requires Node 22.

```sh
npm test
```

Runs `tests/smoke.mjs`: the page exists, has a title, and every JavaScript file parses.

## Deploy

Every push to `main` publishes `site/` to GitHub Pages through `.github/workflows/deploy.yml`.
