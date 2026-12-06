// The deploy workflow renames site/js and site/css for each commit and updates two addresses in
// index.html. These tests fail when the page gains a path that the renaming would break.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const site = new URL('../site/', import.meta.url);
const read = (path) => readFileSync(new URL(path, site), 'utf8');

test('index.html loads only the two local files that the deploy step renames', () => {
  const addresses = [...read('index.html').matchAll(/\b(?:href|src)\s*=\s*["']([^"']*)["']/g)].map((m) => m[1]);
  const local = addresses.filter((a) => !/^(#|https?:)/.test(a));
  assert.deepEqual(local.sort(), ['css/app.css', 'js/main.js']);
});

test('modules reach each other with ./ and the map library with ../vendor/', () => {
  for (const name of readdirSync(new URL('js/', site))) {
    const paths = [...read(`js/${name}`).matchAll(/['"`]((?:\.{1,2}|js|css|vendor)\/[^'"`]*)['"`]/g)].map((m) => m[1]);
    for (const path of paths) {
      assert.match(path, /^(\.\/[\w-]+\.js|\.\.\/vendor\/.+)$/, `js/${name} uses ${path}`);
      assert.ok(existsSync(new URL(path, new URL('js/', site))), `js/${name} uses ${path}, which does not exist`);
    }
  }
});

test('stylesheets load no other file', () => {
  for (const name of readdirSync(new URL('css/', site))) assert.doesNotMatch(read(`css/${name}`), /url\(|@import/, `css/${name}`);
});
