// Unit tests for the read-only relay. The upstream fetch is stubbed: no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handle, isAllowedPath, isAllowedOrigin, KOBO_ORIGIN } from '../worker/relay.js';

const PAGE = 'https://antoniotorres.eu';
const TOKEN = 'Token 0123456789abcdef0123456789abcdef01234567';
let calls;
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response('{"count":0,"results":[]}', {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'csrftoken=x' },
    });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

function req(path, { method = 'GET', origin = PAGE, auth = TOKEN } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (auth) headers.Authorization = auth;
  return new Request('https://relay.example.workers.dev' + path, { method, headers });
}

test('allowlist accepts only the three read endpoints', () => {
  assert.ok(isAllowedPath('/api/v2/assets/'));
  assert.ok(isAllowedPath('/api/v2/assets/aBc123/'));
  assert.ok(isAllowedPath('/api/v2/assets/aBc123/data/'));
  for (const p of ['/api/v2/assets', '/api/v2/assets/aBc123/data/5/', '/api/v2/assets/aBc123/data/bulk/',
    '/api/v2/assets/aBc123/data/5/edit/', '/api/v2/assets/aBc123/data/validation_statuses/',
    '/api/v2/assets/aBc123/data/5/validation_status/', '/token/', '/api/v2/assets/../users/', '/']) {
    assert.equal(isAllowedPath(p), false, p);
  }
});

test('origin allowlist: published page, localhost and configured extras', () => {
  assert.ok(isAllowedOrigin(PAGE));
  // GitHub Pages only publishes the files; the page itself moves on to antoniotorres.eu.
  assert.equal(isAllowedOrigin('https://antoniotorres-clients.github.io'), false);
  assert.equal(isAllowedOrigin('http://antoniotorres.eu'), false);
  assert.equal(isAllowedOrigin('https://www.antoniotorres.eu'), false);
  assert.ok(isAllowedOrigin('http://localhost:8000'));
  assert.ok(isAllowedOrigin('http://127.0.0.1'));
  assert.equal(isAllowedOrigin('https://evil.example'), false);
  assert.equal(isAllowedOrigin('http://localhost.evil.example'), false);
  assert.equal(isAllowedOrigin(null), false);
  assert.ok(isAllowedOrigin('https://other.example', { ALLOWED_ORIGINS: 'https://a.example, https://other.example' }));
});

test('forwards an allowed GET to the EU server with only the token header', async () => {
  const res = await handle(req('/api/v2/assets/aBc123/data/?format=json&limit=1000&start=0'));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, KOBO_ORIGIN + '/api/v2/assets/aBc123/data/?format=json&limit=1000&start=0');
  assert.deepEqual(Object.keys(calls[0].init.headers).sort(), ['Accept', 'Authorization']);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), PAGE);
  assert.equal(res.headers.get('Vary'), 'Origin');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('Set-Cookie'), null);
  assert.deepEqual(await res.json(), { count: 0, results: [] });
});

test('answers the CORS preflight without calling Kobo', async () => {
  const res = await handle(req('/api/v2/assets/', { method: 'OPTIONS', auth: null }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), PAGE);
  assert.match(res.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.equal(calls.length, 0);
});

test('refuses writes, unknown paths, other origins and missing tokens', async () => {
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
    const res = await handle(req('/api/v2/assets/aBc123/data/', { method }));
    assert.equal(res.status, 405, method);
  }
  assert.equal((await handle(req('/api/v2/assets/aBc123/data/bulk/'))).status, 404);
  assert.equal((await handle(req('/api/v2/assets/', { origin: 'https://evil.example' }))).status, 403);
  assert.equal((await handle(req('/api/v2/assets/', { origin: null }))).status, 403);
  assert.equal((await handle(req('/api/v2/assets/', { auth: null }))).status, 401);
  assert.equal((await handle(req('/api/v2/assets/', { auth: 'Basic dXNlcjpwYXNz' }))).status, 401);
  assert.equal(calls.length, 0);
});

test('passes Kobo error statuses through and reports an unreachable server', async () => {
  globalThis.fetch = async () => new Response('{"detail":"Invalid token."}', { status: 401 });
  assert.equal((await handle(req('/api/v2/assets/'))).status, 401);
  globalThis.fetch = async () => { throw new TypeError('network'); };
  assert.equal((await handle(req('/api/v2/assets/'))).status, 502);
});
