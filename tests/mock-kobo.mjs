// Local stand-in for the relay + KoboToolbox, serving the invented fixtures.
// Lets the page be exercised end to end without any real account or data.
//
//   node tests/mock-kobo.mjs [port]      (default 8787)
//
//   MOCK_DELETED=aTestForm02 node tests/mock-kobo.mjs   (simulates a project deleted in Kobo)
//
// Then serve site/ (for example: python -m http.server 8000 --directory site) and enter
// http://localhost:8787 as the relay address and any token made of letters and digits.
// Edits to tests/fixtures/submissions.json are picked up on the next sync, which is how
// the append-only behaviour (edited, missing, returned) can be checked by hand.

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const port = Number(process.argv[2]) || 8787;
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

function send(res, status, body, origin) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Headers': 'Authorization, Accept',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    Vary: 'Origin',
  });
  res.end(body === null ? '' : JSON.stringify(body));
}

// The count as the app will send it with a location: a gps per session, taken at the first pedestrian counted.
// Invented places a few hundred metres apart, with a few metres of noise. The fixtures themselves stay without it.
const PLACES = { 'Sample square': [38.7139, -9.1394], 'Test street': [38.7108, -9.1365] };
function withGps(given) {
  if (Array.isArray(given)) {
    return given.map((s, i) => { // Kobo copies the first geopoint into _geolocation
      if (!PLACES[s.location]) return s;
      const [lat, lon] = [PLACES[s.location][0] + ((i % 3) - 1) * 0.00004, PLACES[s.location][1]];
      return { ...s, gps: `${lat.toFixed(6)} ${lon.toFixed(6)} 0 5`, _geolocation: [Number(lat.toFixed(6)), Number(lon.toFixed(6))] };
    });
  }
  const survey = given.content.survey.flatMap((row) => (row.name === 'location' ? [row, { type: 'geopoint', name: 'gps', label: 'Location (GPS)' }] : [row]));
  return { ...given, content: { ...given.content, survey }, uid: 'aTestCount06', asset_type: 'survey', has_deployment: true, deployment_status: 'deployed', deployment__submission_count: 6 };
}

createServer((req, res) => {
  const origin = req.headers.origin;
  if (req.method === 'OPTIONS') return send(res, 204, null, origin);
  if (req.method !== 'GET') return send(res, 405, { error: 'Only GET is allowed' }, origin);
  if (!/^Token [A-Za-z0-9]+$/.test(req.headers.authorization || '')) return send(res, 401, { detail: 'Invalid token.' }, origin);

  const url = new URL(req.url, `http://localhost:${port}`);
  // Invented projects: the fixture, a second deployed one with the first 12 submissions, an
  // archived one, a roster with household members and coordinates, one with a case for each quality
  // check, a pedestrian count with one record per tap, and a draft (no data) that "sync all" must skip. MOCK_DELETED=<uid> makes a
  // project vanish (absent from the list, 404 on read), as if deleted in Kobo.
  const form = fixture('form.json');
  const subs = fixture('submissions.json');
  const assets = [
    { asset: { ...form, has_deployment: true }, data: subs },
    { asset: { ...form, uid: 'aTestForm02', name: 'Second test project (invented)', has_deployment: true, deployment__submission_count: 12 }, data: subs.slice(0, 12) },
    { asset: { ...form, uid: 'aTestArch04', name: 'Archived test project (invented)', has_deployment: true, deployment_status: 'archived', deployment__submission_count: 8 }, data: subs.slice(0, 8) },
    { asset: fixture('roster-form.json'), data: fixture('roster-submissions.json') },
    { asset: fixture('quality-form.json'), data: fixture('quality-submissions.json') },
    { asset: withGps(fixture('count-form.json')), data: withGps(fixture('count-submissions.json')) },
    { asset: { ...form, uid: 'aTestDraft03', name: 'Draft project (invented)', has_deployment: false, deployment_status: 'draft', deployment__submission_count: 0 }, data: null },
  ];
  const deleted = new Set(String(process.env.MOCK_DELETED || '').split(',').filter(Boolean));
  for (let i = assets.length - 1; i >= 0; i--) if (deleted.has(assets[i].asset.uid)) assets.splice(i, 1);
  if (url.pathname === '/api/v2/assets/') {
    const results = assets.map(({ asset: { content, ...summary } }) => summary);
    return send(res, 200, { count: results.length, next: null, previous: null, results }, origin);
  }
  const hit = assets.find((a) => url.pathname.startsWith(`/api/v2/assets/${a.asset.uid}/`));
  if (hit && url.pathname === `/api/v2/assets/${hit.asset.uid}/`) return send(res, 200, hit.asset, origin);
  if (hit && url.pathname === `/api/v2/assets/${hit.asset.uid}/data/`) {
    if (!hit.data) return send(res, 404, { detail: 'Not found.' }, origin);
    const all = hit.data;
    const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 1000);
    const start = Number(url.searchParams.get('start')) || 0;
    const results = all.slice(start, start + limit);
    const next = start + limit < all.length ? `http://localhost:${port}${url.pathname}?limit=${limit}&start=${start + limit}` : null;
    return send(res, 200, { count: all.length, next, previous: null, results }, origin);
  }
  return send(res, 404, { error: 'Endpoint not allowed' }, origin);
}).listen(port, () => console.log(`Mock Kobo relay on http://localhost:${port}`));
