// Project kind: only the Field Counter form is a count; every survey the page knows stays a survey. All data is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseForm } from '../site/js/form.js';
import { isCountForm, projectKind } from '../site/js/kind.js';
import { demoSurveys } from '../site/js/demo-data.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-08T10:00:00Z');
const countAsset = load('count-form.json');
const count = parseForm(countAsset);
const surveys = [
  ['fixture form', load('form.json')],
  ['fixture quality', load('quality-form.json')],
  ['fixture roster', load('roster-form.json')],
  ...demoSurveys(NOW).map(({ asset }) => [`demo ${asset.uid}`, asset]),
].map(([name, asset]) => [name, parseForm(asset)]);

test('the Field Counter form is a count', () => {
  assert.equal(isCountForm(count), true);
  assert.equal(projectKind([count]), 'count');
  assert.equal(projectKind([count, count]), 'count');
});

test('every survey the page knows is a survey', () => {
  assert.ok(surveys.length >= 4);
  for (const [name, form] of surveys) {
    assert.equal(isCountForm(form), false, name);
    assert.equal(projectKind([form]), 'survey', name);
  }
});

// Removes one field, by its path, from the count form as Kobo sends it.
function without(path) {
  const asset = structuredClone(countAsset);
  const stack = [];
  asset.content.survey = asset.content.survey.filter((row) => {
    const name = row.name ?? row.$autoname;
    if (/^begin_(group|repeat)$/.test(row.type)) { stack.push(name); return true; }
    if (/^end_(group|repeat)$/.test(row.type)) { stack.pop(); return true; }
    return [...stack, name].join('/') !== path;
  });
  return parseForm(asset);
}

test('a count form without one of its fields is a survey', () => {
  for (const path of ['session_id', 'app_version', 'total_inside', 'total_outside', 'events/zone', 'events/gender', 'events/age']) {
    const form = without(path);
    assert.equal(form.paths.has(path), false, path);
    assert.equal(isCountForm(form), false, path);
  }
});

test('the taps must be the repeat group events', () => {
  const asset = structuredClone(countAsset);
  for (const row of asset.content.survey) if (row.type === 'begin_repeat') row.type = 'begin_group';
  for (const row of asset.content.survey) if (row.type === 'end_repeat') row.type = 'end_group';
  assert.equal(isCountForm(parseForm(asset)), false);
});

test('mixed, incomplete and empty projects are surveys', () => {
  const [, survey] = surveys[0];
  assert.equal(projectKind([count, survey]), 'survey');
  assert.equal(projectKind([survey, count]), 'survey');
  assert.equal(projectKind([count, null]), 'survey');
  assert.equal(projectKind([]), 'survey');
  assert.equal(projectKind(null), 'survey');
  assert.equal(isCountForm(null), false);
  assert.equal(isCountForm({}), false);
});
