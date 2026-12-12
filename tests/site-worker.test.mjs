// Unit tests for the address proxy on antoniotorres.eu. The upstream fetch is stubbed: no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handle, upstreamUrl, publicLocation, PAGES_ORIGIN } from '../worker/site.js';

const PUBLIC = 'https://antoniotorres.eu';
let calls;
let answer;
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  answer = () => new Response('<!DOCTYPE html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'max-age=600', ETag: '"abc"' },
  });
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return answer();
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

function req(path, { method = 'GET', headers = {} } = {}) {
  return new Request(PUBLIC + path, { method, headers });
}

test('maps only the page path to GitHub Pages, query included', () => {
  assert.equal(upstreamUrl(PUBLIC + '/kobo-viewer/'), PAGES_ORIGIN + '/kobo-viewer/');
  assert.equal(upstreamUrl(PUBLIC + '/kobo-viewer'), PAGES_ORIGIN + '/kobo-viewer');
  assert.equal(upstreamUrl(PUBLIC + '/kobo-viewer/js-1a2b/main.js?v=3'), PAGES_ORIGIN + '/kobo-viewer/js-1a2b/main.js?v=3');
  for (const path of ['/', '/kobo-viewer-old/', '/other/kobo-viewer/', '/kobo-viewerx']) {
    assert.equal(upstreamUrl(PUBLIC + path), null, path);
  }
});

test('keeps GitHub Pages redirects on the public address', () => {
  assert.equal(publicLocation(PAGES_ORIGIN + '/kobo-viewer/', PUBLIC), PUBLIC + '/kobo-viewer/');
  assert.equal(publicLocation(PAGES_ORIGIN + '/kobo-viewer', PUBLIC), PUBLIC + '/kobo-viewer');
  assert.equal(publicLocation('/kobo-viewer/', PUBLIC), '/kobo-viewer/');
  assert.equal(publicLocation('https://example.org/x', PUBLIC), 'https://example.org/x');
  assert.equal(publicLocation(PAGES_ORIGIN + '/other/', PUBLIC), PAGES_ORIGIN + '/other/');
});

test('serves a file with its type and cache headers, sending only cache headers upstream', async () => {
  const res = await handle(req('/kobo-viewer/', {
    headers: { Accept: 'text/html', 'If-None-Match': '"old"', Cookie: 'a=b', Authorization: 'Token x' },
  }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('Cache-Control'), 'max-age=600');
  assert.equal(res.headers.get('ETag'), '"abc"');
  assert.equal(await res.text(), '<!DOCTYPE html>');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, PAGES_ORIGIN + '/kobo-viewer/');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.redirect, 'manual');
  assert.deepEqual(Object.keys(calls[0].init.headers).sort(), ['Accept', 'If-None-Match']);
});

test('rewrites the trailing-slash redirect and drops cookies', async () => {
  answer = () => new Response(null, {
    status: 301,
    headers: { Location: PAGES_ORIGIN + '/kobo-viewer/', 'Set-Cookie': 'x=y' },
  });
  const res = await handle(req('/kobo-viewer'));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('Location'), PUBLIC + '/kobo-viewer/');
  assert.equal(res.headers.get('Set-Cookie'), null);
});

test('passes 304 and 404 through, refuses other methods and paths, reports an unreachable origin', async () => {
  answer = () => new Response(null, { status: 304 });
  assert.equal((await handle(req('/kobo-viewer/'))).status, 304);
  answer = () => new Response('missing', { status: 404 });
  assert.equal((await handle(req('/kobo-viewer/nope.js'))).status, 404);
  answer = () => new Response(null, { status: 200 });
  assert.equal((await handle(req('/kobo-viewer/', { method: 'HEAD' }))).status, 200);
  assert.equal(calls.at(-1).init.method, 'HEAD');
  calls = [];
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const res = await handle(req('/kobo-viewer/', { method }));
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('Allow'), 'GET, HEAD');
  }
  assert.equal((await handle(req('/'))).status, 404);
  assert.equal(calls.length, 0);
  globalThis.fetch = async () => { throw new TypeError('network'); };
  assert.equal((await handle(req('/kobo-viewer/'))).status, 502);
});
