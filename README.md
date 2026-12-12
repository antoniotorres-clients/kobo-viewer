# kobo-viewer

Kobo Viewer, a web app for KoboToolbox: it pulls field survey submissions from a KoboToolbox account,
keeps a redundant local copy, runs quality checks and presents ready-made analysis (tables, charts,
maps), with an optional AI interpretation layer. Personal proof of concept.

## How it works

- KoboToolbox (EU server) and the KoboCollect app handle form design and offline field collection.
- `site/` is a static page published on GitHub Pages. It runs entirely in the browser.
- A small stateless Cloudflare Worker relays read-only requests from the page to the KoboToolbox
  API, because the KoboToolbox API does not allow cross-origin browser requests.
- The map opens by itself when a survey has points, and its points can be exported as GeoJSON for
  ArcGIS. Its library (MapLibre GL JS, BSD-3-Clause) is served from `site/vendor/`; the background comes from OpenFreeMap (OpenStreetMap data) or the
  EOX Sentinel-2 cloudless 2016 mosaic (CC BY 4.0). Both allow commercial use with attribution.
- A project holds any number of surveys; Kobo calls each survey a project. The list
  (`site/js/project-list.js`, rules in `projects.js`) groups the active surveys by the project code that
  their Kobo names share, a T and digits, as in "T25012 Menongue - Agregado familiar". Text before the code
  makes another project ("TEST - T25012"). The list shows one line per project; an open project has its surveys in
  tabs at the top. The search finds projects and surveys, also archived, deleted and draft ones.
- The project overview (`site/js/project.js`, limits in `PROJECT`, drawn by `project-view.js`) reads every survey
  of the project: what it studies, who was heard, where, the effort, and what the surveys answer on the same
  subjects. It uses fixed rules on the form texts, without AI. Opening a survey syncs its whole project; a survey
  that could not be updated is named.
- The technical sheet, opened from the footer, says how the numbers are calculated and which standards
  and methods they follow. `tests/methods.test.mjs` checks the limits it quotes against the code.
- The quality checks (`site/js/quality.js`, thresholds in `LIMITS`) point at submissions to review and
  work with any form. They never change a submission.
- The crosstabs (`site/js/crosstab.js`, limits in `CROSS`) compare a single-choice question between
  groups: another one, or a short text that repeats, such as a locality. The test is chi-square when
  the expected counts allow it, otherwise a permutation test with a fixed seed. "Dentro de um grupo"
  crosses two single-choice questions of the records of one repeat group, such as the people of a
  household or the pedestrians of a count, as a table only: records of one submission are not
  independent, so no test is run. It is never sent to the AI and is not in the Excel file.
- The key results (`site/js/findings.js`, limits in `FINDINGS`) are picked by fixed rules, without AI:
  up to two clear answers for each form section, whose name opens it in the questions list, and the
  differences between groups that pass a corrected chi-square test.
- The AI analysis (`site/js/insights.js`) runs on request, with the user's own Anthropic or OpenAI key.
  The general analysis (`report.js`) sends the computed results, the open answers and the form's own
  texts, and returns a summary, findings, actions and limits. The AI cites results by reference and the page puts
  the figures in. The open answers (`open-answers.js`, `themes.js`) are grouped into themes, which the
  page counts and quotes.
- "Exportar e guardar" builds every file in the browser (`site/js/export.js`): a CSV with one row per
  submission, an Excel file with the data and the charts of the page as native charts (`xlsx.js`, no
  library), the list of submissions to review, the map points and the complete local copy. The PDF
  report (`print.js`) prints the sections ticked in a dialog.
- A short splash shows on every load while the page starts behind it. The login screen (`site/js/gate.js`)
  is part of it and asks for a shared user and password once per browser. It is a
  deterrent, not security: the code is public and the check runs in the browser.
- The page is in Portuguese or English, chosen under the login or in the settings (`site/js/i18n.js`). Texts are written in
  Portuguese, as tx`...` in the code, and `site/js/en.js` has their translations; a test fails when one is missing.
- Under the login, two demos for visitors without an account, surveys or counts (`site/js/demo.js`): the real page with
  two invented studies, a survey study (`demo-data.js`, with hand-written replies in the place of the AI in
  `demo-replies.js`) and a pedestrian count (`demo-count.js`). The button chooses which one opens and its guided visit;
  each study is a scenario, so a new kind is one more file and one more button. The demo keeps everything in memory and
  reaches only the map backgrounds. A reload leaves it.
- API tokens and keys are pasted into the page by the user and stay in that browser. They are never
  committed. This repository is public and holds code only: no survey data, no secrets.

## Build and test

Requires Node 22.

```sh
npm test
```

Runs `tests/smoke.mjs` (the page exists, has a title, every JavaScript file parses) and the unit
tests in `tests/*.test.mjs` (relay allowlist, append-only merge, form parsing, analysis, repeat
groups, map data, crosstabs, key results, exported files and AI analysis). Tests use invented data only.

### Try the page locally without a Kobo account

```sh
node tests/mock-kobo.mjs                          # fake relay + Kobo on http://localhost:8787
python -m http.server 8000 --directory site       # the page on http://localhost:8000
```

In the page settings (gear icon), enter `http://localhost:8787` as the relay address
("Endereço da ponte") and any token made of letters and digits. The mock serves seven invented
surveys: five deployed (one with household members and coordinates, one with a case for each quality
check, one pedestrian count with one record per tap), one archived and one draft (skipped by "Sincronizar tudo", sync all).
Start it with `MOCK_DELETED=aTestForm02` to see how a survey deleted in Kobo is shown: its local
copy stays, in the collapsed group of archived, deleted and draft surveys. Editing
`tests/fixtures/submissions.json` and syncing again shows how edited and missing submissions are
kept.

The login screen also shows locally, with the same credentials.

### Change the login

Open the page locally, run this in its console with the new user and password, and put the result
in `LOGIN` in `site/js/config.js`. Never commit the credentials themselves. Every browser is asked again.

```js
const salt = crypto.randomUUID();
({ salt, hash: await (await import('/js/gate.js')).digest('user', 'password', salt) })
```

## Deploy

Every push to `main` publishes `site/` to GitHub Pages through `.github/workflows/deploy.yml`. The page is used at
`https://antoniotorres.eu/kobo-viewer/` (see "Address proxy Worker" below).
The workflow adds the commit to the names of the `js` and `css` folders, so a browser never mixes two
versions. After a publish, the previous page may still show for up to 10 minutes.

### Relay Worker (once, by hand)

The relay is `worker/relay.js`, a single file with no dependencies. It accepts only GET requests to
three read endpoints of `https://eu.kobotoolbox.org/api/v2/` (project list, one project, its
submissions), only from the published page and localhost, and only with a KoboToolbox token.

1. In the Cloudflare dashboard: Workers & Pages, Create, Create Worker. Name it, for example,
   `kobo-relay`, and deploy the starter.
2. Edit code, replace everything with the contents of `worker/relay.js`, Deploy.
3. In the Worker's settings, leave Workers Logs and Logpush off: the relay must not record requests.
4. Optional: add a variable `ALLOWED_ORIGINS` (comma separated) to allow another page origin.
5. Copy the Worker URL (`https://kobo-relay.<account>.workers.dev`) into `RELAY_URL` in
   `site/js/config.js`, or paste it in the relay address field of the page settings ("Endereço da ponte").

The relay URL is not a secret. The KoboToolbox token is: it is pasted in the page and stays in that
browser.

### Address proxy Worker (once, by hand)

The page's public address is `https://antoniotorres.eu/kobo-viewer/`. GitHub Pages publishes it at
`https://antoniotorres-clients.github.io/kobo-viewer/`, because the repository belongs to the organisation and the
domain to a personal site. `worker/site.js` bridges the two: on the routes of that address it fetches the same path
from GitHub Pages and returns it, so the browser keeps showing antoniotorres.eu. It accepts only GET and HEAD, serves
only paths under `/kobo-viewer`, sends no cookies and stores nothing. Kobo and the AI providers are called by the
browser directly, never through it. It needs the `antoniotorres.eu` zone on Cloudflare, with the site's records proxied.

1. In the Cloudflare dashboard: Workers & Pages, Create, Create Worker. Name it, for example,
   `kobo-viewer-site`, and deploy the starter.
2. Edit code, replace everything with the contents of `worker/site.js`, Deploy.
3. In the Worker's settings, leave Workers Logs and Logpush off.
4. In the `antoniotorres.eu` zone: Workers Routes, Add route, twice, with this Worker:
   `antoniotorres.eu/kobo-viewer` and `antoniotorres.eu/kobo-viewer/*`.

A visit to the GitHub Pages address moves on to antoniotorres.eu (a small script at the top of `site/index.html`,
once per tab, so the two addresses can never bounce), and the relay allows only `https://antoniotorres.eu` and
localhost. Paste `worker/relay.js` into the relay Worker again after changing it.
