// Golden test: outputs that the pedestrian counter work (crosstabs inside a repeat group and later steps) must
// leave exactly as they were. Recorded on main at e9402ee, before any of that work, into fixtures/golden.json.
// Covers crossQuestions, crosstab (every pair the page offers), keyFindings and the requests sent to the AI,
// for every invented fixture and the demo study. All data is invented.
// Record again only on purpose, on unchanged code: GOLDEN=record node --test tests/golden.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseForm } from '../site/js/form.js';
import { analyse } from '../site/js/analysis.js';
import { crossQuestions, crosstab, placeQuestion } from '../site/js/crosstab.js';
import { keyFindings } from '../site/js/findings.js';
import { describeRequest, PROVIDERS } from '../site/js/ai.js';
import { projectContext, REPORT_CRITERIA, REPORT_SCHEMA, REPORT_TASK, surveyData } from '../site/js/report.js';
import { groupedAnswers, openQuestions, themesInput, THEMES_CRITERIA, THEMES_SCHEMA, THEMES_TASK } from '../site/js/themes.js';
import { requestParts } from '../site/js/sent.js';
import { demoSurveys } from '../site/js/demo-data.js';

const GOLDEN = new URL('./fixtures/golden.json', import.meta.url);
const RECORD = process.env.GOLDEN === 'record';
const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const FOCUS = 'Quem fica sem acesso e porquê?';
const NOW = Date.parse('2026-12-08T10:00:00Z');

const datasets = [
  ['fixture form', load('form.json'), load('submissions.json')],
  ['fixture quality', load('quality-form.json'), load('quality-submissions.json')],
  ['fixture roster', load('roster-form.json'), load('roster-submissions.json')],
  ['fixture count', load('count-form.json'), load('count-submissions.json')],
  ...demoSurveys(NOW).map(({ asset, subs }) => [`demo ${asset.uid}`, asset, subs]),
].map(([name, asset, subs]) => ({ name, form: parseForm(asset), subs }));

// Texts that every request repeats are kept once, under these names, and each request names them.
// The instructions sent are the task plus the rules common to every request, written by ai.js.
const instructions = (task) => PROVIDERS.anthropic.body({ task, input: '', schema: {} }).system;
const CONSTANTS = { REPORT_INSTRUCTIONS: instructions(REPORT_TASK), REPORT_CRITERIA, REPORT_SCHEMA,
  THEMES_INSTRUCTIONS: instructions(THEMES_TASK), THEMES_CRITERIA, THEMES_SCHEMA };
const constantOf = new Map(Object.entries(CONSTANTS).map(([name, v]) => [JSON.stringify(v), `constant ${name}`]));

// Plain JSON, with form objects named by their path, so a change shows where it is.
function plain(value, form) {
  const named = new Map([
    ...form.questions.map((q) => [q, `question ${q.path}`]),
    ...form.repeats.map((r) => [r, `repeat ${r.path}`]),
    ...[...form.sections.values()].filter(Boolean).map((s) => [s, `section ${s.path ?? s.label}`]),
  ]);
  return JSON.parse(JSON.stringify(value, (_, v) => {
    if (named.has(v)) return named.get(v);
    if (v && typeof v === 'object' || typeof v === 'string') {
      const constant = constantOf.get(JSON.stringify(v));
      if (constant) return constant;
    }
    if (v instanceof Map) return { map: [...v] };
    if (v instanceof Set) return { set: [...v] };
    if (typeof v === 'number' && !Number.isFinite(v)) return `number ${v}`;
    if (typeof v === 'function') return 'function';
    return v;
  }));
}

// The request as kept and shown, and the titles of the parts the page shows it in. The text of those parts is
// cut from the request itself (tests/open-answers.test.mjs), so the titles are all they add.
function request(provider, req) {
  const shown = describeRequest(provider, req);
  return { shown, parts: requestParts(JSON.parse(JSON.stringify(shown))).map((p) => p.title) };
}

function outputs({ form, subs }) {
  const cross = crossQuestions(subs, form);
  const place = placeQuestion(subs, form);
  const crosstabs = [];
  for (const group of cross.groups) {
    for (const answer of cross.answers) {
      if (group !== answer) crosstabs.push({ group: group.path, answer: answer.path, result: crosstab(subs, group, answer, form.choices, place) });
    }
  }
  const data = surveyData(subs, form);
  const context = projectContext(form, FOCUS);
  const general = { task: REPORT_TASK, criteria: REPORT_CRITERIA, schema: REPORT_SCHEMA, input: `${context}\n\n${data.text}` };
  const open = openQuestions(subs, form).map(({ question }) => ({ question: question.path,
    request: { task: THEMES_TASK, criteria: THEMES_CRITERIA, schema: THEMES_SCHEMA, input: themesInput(question, groupedAnswers(subs, question).answers, context) } }));
  return plain({
    crossQuestions: cross,
    place,
    crosstabs,
    keyFindings: keyFindings(subs, form, analyse(subs, form).items),
    surveyData: data,
    requests: Object.keys(PROVIDERS).map((provider) => ({
      provider,
      general: request(provider, general),
      open: open.map((o) => ({ question: o.question, ...request(provider, o.request) })),
    })),
  }, form);
}

if (RECORD) {
  writeFileSync(GOLDEN, `${JSON.stringify({ constants: CONSTANTS, datasets: Object.fromEntries(datasets.map((d) => [d.name, outputs(d)])) }, null, 1)}\n`);
}

const recorded = existsSync(GOLDEN) ? JSON.parse(readFileSync(GOLDEN, 'utf8')) : {};
const golden = recorded.datasets ?? {};

test('the texts every request repeats are unchanged', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(CONSTANTS)), recorded.constants);
});

test('the golden record covers every dataset and has something to compare in each part', () => {
  assert.deepEqual(Object.keys(golden), datasets.map((d) => d.name));
  const all = Object.values(golden);
  assert.ok(all.every((g) => g.requests.every((r) => r.general.shown.body && JSON.stringify(r.general.shown).includes('constant REPORT_INSTRUCTIONS'))), 'instructions named');
  assert.ok(all.some((g) => g.crosstabs.length), 'crosstabs');
  assert.ok(all.some((g) => g.crosstabs.some((c) => c.result.test.method)), 'a crosstab with a test');
  assert.ok(all.some((g) => g.keyFindings.differences.list.length), 'differences between groups');
  assert.ok(all.some((g) => g.requests[0].open.length), 'open answers request');
  assert.ok(all.every((g) => g.requests.length === Object.keys(PROVIDERS).length), 'both providers');
});

for (const dataset of datasets) {
  test(`unchanged outputs: ${dataset.name}`, () => {
    const now = outputs(dataset);
    const before = golden[dataset.name];
    for (const part of Object.keys(now)) assert.deepEqual(now[part], before?.[part], `${dataset.name}: ${part}`);
    assert.deepEqual(Object.keys(now), Object.keys(before ?? {}));
  });
}
