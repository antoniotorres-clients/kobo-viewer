# CLAUDE.md - Kobo Viewer

Kobo Viewer, a companion web app for KoboToolbox, built as a personal proof of concept for one field researcher
(anthropology). KoboToolbox does form design and offline collection; this repository adds what it
lacks: a redundant copy, automatic quality checks, ready-made analysis and an optional AI layer.

**The bar: field data is never lost and never altered by this app.** KoboToolbox is the source of
truth. Local copies only grow; nothing here deletes or rewrites a submission.

This repository is **public**. It holds code only.

## Product

- The researcher designs forms on KoboToolbox (EU server) and collects offline with KoboCollect.
- The page (`site/`) pulls her submissions, stores a dated copy in the browser, flags quality issues,
  and shows tables, charts and maps without any configuration.
- On request, an AI provider (OpenAI or Anthropic, with her own API key) writes a general analysis of
  the survey for the project, from results that the page has already computed, and groups open-ended
  answers into themes, with supporting quotes.
- The user-facing flow and its rationale were agreed on 2026-12-05 in a flow document kept outside
  this repository.

## Stack

| Part | Choice | Where pins come from |
|---|---|---|
| Page | Static HTML, CSS and JavaScript, no build step | |
| Hosting | GitHub Pages from `site/` via Actions | `atorresferreira/allroutes` (action versions) |
| Runtime and tests | Node 22 | `atorresferreira/allroutes` |
| Kobo relay | Cloudflare Worker `worker/relay.js`, pasted in the dashboard (steps in README) | |
| Public address | Cloudflare Worker `worker/site.js` on the `antoniotorres.eu` zone, routes `/kobo-viewer` and `/kobo-viewer/*`, pasted in the dashboard (steps in README) | |
| Map | MapLibre GL JS 6.21.0, unmodified npm files in `site/vendor/maplibre-gl/` | npm registry |
| Font | Lato v25, unmodified Google Fonts files in `site/vendor/lato/`, so the page never contacts Google | Google Fonts |
| E2E tests | `@playwright/test` (first feature, not installed yet) | `atorresferreira/allroutes` |

## Commands

| Command | What it does |
|---|---|
| `npm test` | `tests/smoke.mjs` (page exists, has a title, every JS file in `site/` and `worker/` parses), then the unit tests `tests/*.test.mjs` |
| `node tests/mock-kobo.mjs` | Fake relay and Kobo API on port 8787, serving the invented fixtures, for local end-to-end checks |

## Architecture

```
KoboCollect (tablet) --submits--> KoboToolbox EU API <--GET-- Worker relay <--GET-- page in browser --on request--> AI API
                                                                                     |
                                                     GitHub Pages serves the code    +--> IndexedDB copy, JSON/Excel exports
```

- The page runs entirely in the browser. GitHub Pages only serves its files.
- The page's address is `https://antoniotorres.eu/kobo-viewer/`: the Worker `worker/site.js` fetches each file from
  GitHub Pages and returns it there. It only serves public files; Kobo and the AI providers are never called through it.
- The relay forwards read-only requests to `https://eu.kobotoolbox.org/api/v2/` and adds CORS headers
  for the published origin and localhost. It stores and logs nothing.
- The AI APIs are called directly from the browser.
- Kobo API facts the code relies on (checked against the EU server schema on 2026-12-05): token
  header `Authorization: Token <key>`; `data/` returns at most 1000 submissions per request; on an
  edit `_uuid` changes while `_id` stays, so `_id` keys the local copy and each change is kept as a
  new version.
- The relay allows exactly `/api/v2/assets/`, `/api/v2/assets/{uid}/` and
  `/api/v2/assets/{uid}/data/`. Write endpoints share that tree, and some GETs return edit links, so
  the list is an allowlist, never a denylist.

## Decisions, argued

- **Projects hold surveys.** Owner decision of 2026-12-08: a project ("Projeto") is the whole piece of work and
  a survey ("Inquérito") is one part of it, which Kobo calls a project. The project is the code in the Kobo name,
  a T and digits ("T25012"). Text before the code makes another project, so test data ("TEST - T25012") never
  mixes with real data. Nothing is stored: `site/js/projects.js` reads the names each time.
- **One scope at a time, in tabs.** Owner decisions of 2026-12-08: the bar over the menu switches the whole page (title,
  large number, menu, sections, sync button, PDF) between "Projetos", the open project and each of its surveys. Survey
  tabs exist only once something is open. The list has one line per project, made for 50 projects of 5 surveys, and
  its search also opens a survey directly. A project opens on its overview; changing survey keeps the section, if the
  other survey has it. Only a reload keeps the last view.
- **Project overview by fixed rules.** Owner decisions of 2026-12-08: what a project is and studies comes only from
  the content of its surveys, and its results from fixed rules; AI text may come later. Opening a survey always
  syncs every survey of its project, so the "Sincronizar ao abrir" option is gone. Counts of different surveys are
  compared, never added, because a share of households and a number of group sessions measure different things.
- **Relay instead of direct calls.** Tested on 2026-12-05: the KoboToolbox API returns no
  `Access-Control-Allow-Origin` header, so a browser page on another origin cannot read it. The OpenAI
  and Anthropic APIs both allow browser origins (the Anthropic API needs the
  `anthropic-dangerous-direct-browser-access` header). Fallback without the relay: import a Kobo
  Excel export by hand.
- **Pull, not webhooks.** Kobo REST services fire only on new submissions, never on edits or
  deletions. A full pull per sync catches edits; proof-of-concept volumes make that cheap.
- **Earlier answers are read with the current form.** Kobo's `content` is the draft, published or not
  (checked in its source on 2026-12-07), so moving a question hid its answers. `site/js/history.js`
  matches by question name, only when that name is unique, and keeps removed questions from the form
  versions stored in the browser. It never guesses and never changes the stored copy.
- **Public address on antoniotorres.eu.** Owner decision of 2026-12-12, before anyone used the page: the browser
  shows `antoniotorres.eu/kobo-viewer/` while the repository stays in the client organisation. The domain's DNS moved
  from INWX to Cloudflare, so a Worker route can serve the GitHub Pages files there (moving the repository to the
  personal account was refused). The GitHub Pages address moves on to it once per tab (script `address` in
  `site/index.html`), and the relay allows only this origin, because the browser keeps tokens and copies per origin.
- **Public repository on GitHub Pages.** The client organisation is on the Free plan, where Pages
  publishes only from public repositories, and no essential feature may depend on a paid plan. The
  owner accepted public visibility (an exception to the private default in the kit) because the
  repository never holds data or secrets.
- **Open map backgrounds, no Esri.** The owner may use this commercially later (2026-12-06).
  OpenFreeMap allows it; of the EOX Sentinel-2 cloudless mosaics only 2016 is CC BY 4.0, the 2018 and
  later ones are non-commercial. Neither has an SLA: without a background the points still show.
- **Login screen as a deterrent.** Owner decision of 2026-12-07: a shared user and password, asked once
  per browser (`site/js/gate.js`), to be improved later. It is not security: the code is public and the
  check runs in the browser. Only a salted hash is committed (`LOGIN` in `site/js/config.js`). Real
  protection would be hosting behind Cloudflare Access; a new address starts without the local copies.
- **Demo behind the login screen.** Owner decision of 2026-12-08: visitors without an account can open the real page with an
  invented study and a guided visit that exists only there, with the owner's email as a discreet contact. "Sair" leaves the
  token and the copies in the browser, so `isolate` in `site/js/demo.js` puts every storage in memory and blocks Kobo and the
  AI providers before the page starts; only a reload undoes it. A new kind of storage or request must be covered there too.
- **Languages.** Owner decisions of 2026-12-08: Portuguese and English (en-GB), chosen discreetly under the login or in
  the settings. A first visit follows the browser; a browser that already used the page stays in Portuguese. The demo is
  translated too, and a new AI analysis is written in the language of the page. Portuguese texts are the keys of
  `site/js/en.js` and `demo-en.js` (see `site/js/i18n.js`): change both together. The results sent to the AI keep one format
  in every language, and labels of the page inside them use `asData`, or kept analyses would say that the data changed.
- **Local copies show only to their token.** Owner decision of 2026-12-10: a token is one user, and the page shows only
  what the current Kobo token sees. Each copy keeps the short fingerprints of the tokens that listed its survey (`kc.owner`, `claim` in
  `site/js/projects.js`); without a token the list is empty, and removing or replacing the token closes a survey the new
  one does not see. Copies are hidden, never deleted, and come back with their token. "Sair" keeps the token.
- **EU server.** Data stays in the EU (Ireland, Germany). Accounts cannot move between Kobo servers
  later.
- **Kobo Community plan.** The researcher qualifies as a volunteer of a nonprofit association. Any use
  for for-profit work requires a paid Kobo plan.
- **AI analysis: one click, no name masking.** Owner decisions of 2026-12-06, replacing the masking and
  the word-by-word review: interviewers do not write names in answers, only institutional or anonymised
  information, so the page does not look for them. Real data may go to Anthropic or OpenAI. Since
  2026-12-07 every survey with data can be analysed, group sessions included and with no minimum, so
  counts are of submissions and answers, never of people. Notes on a topic ("Notas sobre saúde") are
  open answers. Results and API keys stay in that browser's storage.
- **Numbers are deterministic.** All counts and statistics are computed by page code. The AI receives
  computed tables and open answers, and only interprets. In the general analysis it cites results by
  reference, the page puts the figures in, and a figure typed by the AI, in digits or in words, is
  shown in red unless the form or the answers have it (`site/js/figures.js`).
- **Counts with percentages.** Owner decision of 2026-12-08, replacing counts alone below 20 answers: every result shows
  both, "9 de 14 (64%)", in the project, the survey, the PDF and Excel. The results sent to the AI keep their old format
  (`sentShare` in `site/js/report.js`), or every kept analysis would say that the data changed.
- **Exports without a library.** Owner decisions of 2026-12-07: the PDF comes from the browser's print
  window, with the map unticked at first because it shows where the houses are; the GeoJSON for ArcGIS
  carries closed and numeric answers, never names, codes or contacts. `site/js/xlsx.js` writes the Excel
  files by hand, native charts included, so there is nothing to install. CSV, Excel and JSON are complete,
  names included, and keep the accounts even in presentation mode.
- **Sonnet-tier models.** Owner decision of 2026-12-08: every analysis runs on Claude Sonnet 5.5 or on GPT-6.2 Sol, its
  equivalent by price and purpose.
- **AI cost is an estimate.** The page multiplies the tokens each reply reports by the list prices in
  `site/js/cost.js` (checked on 2026-12-09; update them when a model or price changes). Costs are kept in
  dollars and shown in euros at a fixed ECB rate in the same file, updated with the prices (owner decision of
  2026-12-09). The settings show fixed examples of what an analysis costs, computed from those prices. The real
  balance needs an admin key, which the page never asks for.

## Hard rules

- No survey data in the repository, ever: no real submissions, exports, screenshots of real data,
  names or coordinates. Tests and examples use invented data only.
- No tokens, keys or plain login credentials in the repository, the page source or the Worker source. They are pasted by the
  user at runtime and stay in that browser.
- The page and the relay never call a Kobo endpoint that writes or deletes, unless a later feature is
  explicitly approved for one (validation status is the only candidate).
- Local copies are append-only: a submission missing from Kobo is marked, never removed.
- Coordinates never leave the browser. The map opens by itself when a project has points (owner
  decision of 2026-12-06, replacing the "Mostrar mapa" click and its notice), and no source may
  request tiles beyond zoom 14 (about 2 km wide): the household form promises that the exact location
  is not sent to third parties.
- An AI call happens only when the user presses an analysis button. It never carries GPS points,
  submission ids, accounts, interviewer or facilitator observations or the answers to name, code and contact questions, and
  contacts and coordinates typed inside answers are hidden. Only year ranges ("2019-2020") and amounts of
  up to 8 digits followed by a currency are let through (owner decision of 2026-12-07); when in doubt, hide.
  "O que vai ser enviado à IA?" shows the whole next request, and "O que foi enviado à IA?" the one behind each analysis, kept in that
  browser without the API key. `tests/open-answers.test.mjs` checks the content and that the request shown is the one sent.
- Global rules apply by ID: COM-01 (the page's interface text is written in European Portuguese, pt-PT, by
  owner decision of 2026-12-05, with an English translation since 2026-12-08, and addresses the user as "tu" since 2026-12-07, except in texts that
  reach the PDF report, which are impersonal; code, comments, docs, commits and PRs stay English), SEC-03 to
  SEC-08, GIT-01 to GIT-11, OUT-01. CLOSE-01 is the only closing block.

## What a green build does not prove

- `npm test` only proves that the files exist and parse.
- It does not prove that the relay works once deployed, that a real Kobo account syncs, that
  KoboCollect keeps data on the device, or that the page behaves on the researcher's laptop. Those
  need the deployed Worker, her account and a field-style test (airplane mode, then send).

## Open items

- KoboCollect server URL for the EU server (`https://kc-eu.kobotoolbox.org`) comes from the community
  forum; confirm on the project's form page.
- Validation status: the Kobo API allows it (`PATCH .../data/{id}/validation_status/`). Not used; it
  would need explicit approval and a change to the relay allowlist.
