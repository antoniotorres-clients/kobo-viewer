// The tour tells a new user what each section and setting is for: it must cover the whole menu and quote real names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const part = (pattern) => html.match(pattern)[0];
const all = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1]);
const tour = part(/<dialog id="tour"[\s\S]*?<\/dialog>/);

// The menu of the survey pages. The links of count projects (class count-data) never show there, and the tour has no count project.
test('the tour covers every section of the menu, in the same order', () => {
  const menu = all(part(/<nav class="areas"[\s\S]*?<\/nav>/).replace(/<a class="count-data"[^>]*>[^<]*<\/a>/g, ''), /href="(#\w+)"/g);
  assert.ok(menu.length > 0);
  assert.deepEqual(all(tour, /data-tab="(#\w+)"/g), menu);
});

test('every button and setting named in the tour exists', () => {
  const page = part(/<header class="top">[\s\S]*?<\/header>/) + part(/<dialog id="settings"[\s\S]*?<\/dialog>/);
  const names = all(page, /<(?:button|h3|b)\b[^>]*>([^<]+)</g);
  const quoted = all(tour, /<dd>([^<]+)<\/dd>/g);
  assert.ok(quoted.length > 0);
  for (const name of quoted) assert.ok(names.includes(name), name);
});
