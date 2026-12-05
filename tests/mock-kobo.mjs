// Local stand-in for the relay + KoboToolbox, serving the invented fixtures.
// Lets the page be exercised end to end without any real account or data.
//
//   node tests/mock-kobo.mjs [port]      (default 8787)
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

createServer((req, res) => {
  const origin = req.headers.origin;
  if (req.method === 'OPTIONS') return send(res, 204, null, origin);
  if (req.method !== 'GET') return send(res, 405, { error: 'Only GET is allowed' }, origin);
  if (!/^Token [A-Za-z0-9]+$/.test(req.headers.authorization || '')) return send(res, 401, { detail: 'Invalid token.' }, origin);

  const url = new URL(req.url, `http://localhost:${port}`);
  const form = fixture('form.json');
  if (url.pathname === '/api/v2/assets/') {
    const { content, ...summary } = form;
    return send(res, 200, { count: 1, next: null, previous: null, results: [summary] }, origin);
  }
  if (url.pathname === `/api/v2/assets/${form.uid}/`) return send(res, 200, form, origin);
  if (url.pathname === `/api/v2/assets/${form.uid}/data/`) {
    const all = fixture('submissions.json');
    const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 1000);
    const start = Number(url.searchParams.get('start')) || 0;
    const results = all.slice(start, start + limit);
    const next = start + limit < all.length ? `http://localhost:${port}${url.pathname}?limit=${limit}&start=${start + limit}` : null;
    return send(res, 200, { count: all.length, next, previous: null, results }, origin);
  }
  return send(res, 404, { error: 'Endpoint not allowed' }, origin);
}).listen(port, () => console.log(`Mock Kobo relay on http://localhost:${port}`));
