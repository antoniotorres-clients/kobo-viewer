// The deploy workflow renames site/js and site/css for each commit and updates two addresses in
// index.html. These tests fail when the page gains a path that the renaming would break.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const site = new URL('../site/', import.meta.url);
const read = (path) => readFileSync(new URL(path, site), 'utf8');

test('index.html loads only the two local files that the deploy step renames, the icons and vendor files', () => {
  // Links that open another site load nothing into the page, so they are left out.
  const page = read('index.html').replace(/<a href="https:[/]{2}[^"]*" target="_blank" rel="noopener noreferrer">/g, '');
  const addresses = [...page.matchAll(/\b(?:href|src)\s*=\s*["']([^"']*)["']/g)].map((m) => m[1]).filter((a) => !a.startsWith('#'));
  const vendor = addresses.filter((a) => a.startsWith('vendor/'));
  // The icons sit next to index.html, outside the renamed folders.
  const icons = ['apple-touch-icon.png', 'favicon.png', 'favicon.svg'];
  for (const path of [...vendor, ...icons]) assert.ok(existsSync(new URL(path, site)), `${path} does not exist`);
  assert.deepEqual(addresses.filter((a) => !vendor.includes(a)).sort(), [...icons, 'css/app.css', 'js/main.js'].sort());
});

test('the image shown when the link is shared exists at its public address', () => {
  const image = read('index.html').match(/<meta property="og:image" content="https:[/]{2}antoniotorres-clients\.github\.io\/kobo-viewer\/([^"]+)">/);
  assert.ok(image && existsSync(new URL(image[1], site)));
});

test('the font comes from this site', () => {
  const files = [...read('vendor/lato/lato.css').matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]);
  assert.equal(files.length, 8);
  for (const file of files) assert.ok(/^[\w-]+\.woff2$/.test(file) && existsSync(new URL(`vendor/lato/${file}`, site)), file);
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
