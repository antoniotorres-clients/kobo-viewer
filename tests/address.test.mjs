// The page's public address is antoniotorres.eu/kobo-viewer/; GitHub Pages only publishes its files.
// The small script at the top of index.html moves a visit on GitHub Pages there, once per tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const script = page.match(/<script id="address">([\s\S]*?)<\/script>/)[1];

function visit(href, store = new Map(), { broken = false } = {}) {
  const url = new URL(href);
  const moves = [];
  const location = {
    hostname: url.hostname, pathname: url.pathname, search: url.search, hash: url.hash,
    replace: (to) => moves.push(to),
  };
  const sessionStorage = {
    getItem: (k) => { if (broken) throw new Error('blocked'); return store.has(k) ? store.get(k) : null; },
    setItem: (k, v) => { if (broken) throw new Error('blocked'); store.set(k, String(v)); },
  };
  vm.runInNewContext(script, { location, sessionStorage });
  return { moves, store };
}

test('the address script comes before any stylesheet or module', () => {
  assert.ok(page.indexOf('<script id="address">') < page.indexOf('<link rel="stylesheet"'));
  assert.ok(page.indexOf('<script id="address">') < page.indexOf('js/main.js'));
});

test('GitHub Pages moves on to antoniotorres.eu, keeping the path, query and hash', () => {
  assert.deepEqual(visit('https://antoniotorres-clients.github.io/kobo-viewer/').moves,
    ['https://antoniotorres.eu/kobo-viewer/']);
  assert.deepEqual(visit('https://antoniotorres-clients.github.io/kobo-viewer/?lang=en#tour').moves,
    ['https://antoniotorres.eu/kobo-viewer/?lang=en#tour']);
});

test('the public address, the Worker address and localhost stay where they are', () => {
  for (const href of ['https://antoniotorres.eu/kobo-viewer/', 'http://localhost:8000/', 'http://127.0.0.1:5500/site/',
    'https://kobo-viewer-site.example.workers.dev/kobo-viewer/']) {
    assert.deepEqual(visit(href).moves, [], href);
  }
});

test('a second visit in the same tab stays, so the two addresses can never bounce', () => {
  const first = visit('https://antoniotorres-clients.github.io/kobo-viewer/');
  assert.equal(first.moves.length, 1);
  assert.deepEqual(visit('https://antoniotorres-clients.github.io/kobo-viewer/', first.store).moves, []);
});

test('without session storage the page stays rather than risk a loop', () => {
  assert.deepEqual(visit('https://antoniotorres-clients.github.io/kobo-viewer/', new Map(), { broken: true }).moves, []);
});

test('the share preview names the public address', () => {
  assert.match(page, /<meta property="og:url" content="https:\/\/antoniotorres\.eu\/kobo-viewer\/">/);
});
