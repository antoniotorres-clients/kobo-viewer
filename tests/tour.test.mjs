// The tour tells a new user which section holds what: those names must exist in the menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');

test('every section named in the tour is in the menu', () => {
  const menu = [...html.match(/<nav class="areas"[\s\S]*?<\/nav>/)[0].matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
  const named = [...html.match(/<dialog id="tour"[\s\S]*?<\/dialog>/)[0].matchAll(/<dd>([^<]*)<\/dd>/g)].map((m) => m[1]);
  assert.ok(named.length > 0);
  for (const name of named) assert.ok(menu.includes(name), name);
});
