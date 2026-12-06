// Crosstabs and their test, against published or hand-computed values. All survey answers are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseForm } from '../site/js/form.js';
import { association, chiSquareP, cramersV, crossQuestions, crosstab, shuffleP } from '../site/js/crosstab.js';

const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const transpose = (t) => t[0].map((_, j) => t.map((r) => r[j]));

test('chi-square tail matches the printed tables', () => {
  for (const [x, df, p] of [[3.841, 1, 0.05], [6.635, 1, 0.01], [5.991, 2, 0.05], [18.307, 10, 0.05], [124.342, 100, 0.05], [29.588, 10, 0.001]]) near(chiSquareP(x, df), p, p / 500);
  assert.equal(chiSquareP(0, 4), 1);
  assert.equal(chiSquareP(5000, 3), 0);
  near(chiSquareP(2000, 2000), 0.4958, 0.001);
});

test('a table with enough answers uses chi-square: the party and gender example of R (Agresti 2007)', () => {
  const t = association([[762, 327, 468], [484, 239, 477]]);
  assert.equal(t.method, 'chi2');
  near(t.chi2, 30.07, 0.005);
  assert.equal(t.df, 2);
  near(t.p, 2.954e-7, 1e-10);
  assert.equal(t.significant, true);
  near(t.v, Math.sqrt((30.0701 / 2757 - 2 / 2756) / (1 - 1 / 2756)), 1e-5); // 0.101: real, but weak
  assert.equal(t.strength, 'weak');
});

test('shuffling agrees with the exact probability of small 2x2 tables', () => {
  // Lady tasting tea, 3 of 4 right: exact p = 34/70. Chi-square of the table: 2.
  near(shuffleP([4, 4], [4, 4], 2), 34 / 70, 0.02);
  // All 4 right: exact p = 2/70. Chi-square: 8.
  near(shuffleP([4, 4], [4, 4], 8), 2 / 70, 0.006);
});

test('small expected counts switch to shuffling, with a repeatable result', () => {
  const table = [[9, 1, 0], [2, 6, 1], [1, 2, 5]];
  const t = association(table);
  assert.equal(t.method, 'shuffle');
  assert.equal(t.significant, true);
  assert.equal(association(table).p, t.p);
  assert.equal(association(transpose(table)).p, t.p);
  assert.equal(association(table.toReversed()).p, t.p);
});

test('no test under 20 submissions or with a single group', () => {
  assert.deepEqual(association([[10, 0], [0, 9]]), { method: null, reason: 'few' });
  assert.deepEqual(association([[15, 15]]), { method: null, reason: 'single' });
  assert.deepEqual(association([]), { method: null, reason: 'few' });
  assert.equal(association([[10, 0], [0, 10]]).method, 'chi2');
});

test('strength: 1 for a perfect match, 0 when the table is what chance gives', () => {
  near(cramersV(40, 40, 2, 2), 1, 1e-9);
  assert.equal(cramersV(91, 150, 8, 14), 0); // chi-square equal to its degrees of freedom; plain V is 0.29
});

test('counts, order, labels and left-out submissions', () => {
  const form = parseForm(load('form.json'));
  const subs = load('submissions.json');
  const q = (path) => form.questions.find((x) => x.path === path);
  const water = q('household/water_source');
  const sex = q('household/head_sex');
  const r = crosstab(subs, sex, water, form.choices);
  // the two submissions without a water source stay out
  assert.equal(r.n, 28);
  assert.equal(r.excluded, 2);
  assert.equal(r.cols[0], 'Hand-dug well');
  assert.deepEqual(transpose(r.counts).map((c) => c.reduce((a, b) => a + b)), [11, 9, 5, 3]);
  const women = subs.filter((s) => s[sex.path] === 'female' && s[water.path]).length;
  assert.equal(r.counts[form.choices[sex.list].findIndex((c) => c.name === 'female')].reduce((a, b) => a + b), women);
});

const typed = { path: 'loc', type: 'text', label: 'Bairro' };
const yesNo = { path: 'ok', type: 'select_one', list: 'yn', label: 'OK?' };
const choices = { yn: [{ name: 'y', label: 'Sim' }, { name: 'dk', label: 'Não sabe' }, { name: 'n', label: 'Não' }] };

test('typed answers are grouped without case, accents or extra spaces, under the usual spelling', () => {
  const subs = ['São João', 'São João', 'sao joao ', 'SÃO  JOÃO', 'Azul', '  '].map((loc, i) => ({ loc, ok: i % 2 ? 'dk' : 'y' }));
  const r = crosstab(subs, typed, yesNo, choices);
  assert.deepEqual(r.rows, ['Azul', 'São João']);
  assert.deepEqual(r.cols, ['Sim', 'Não sabe']); // "don't know" counts; an answer nobody gave has no column
  assert.deepEqual(r.counts, [[1, 0], [2, 2]]);
  assert.equal(r.excluded, 1);
});

test('only short, repeated texts can form groups, and never be the answer compared', () => {
  const text = (path) => ({ path, type: 'text', label: path });
  const form = { questions: [typed, text('id'), text('comment'), yesNo, { ...yesNo, path: 'same' }, { ...yesNo, path: 'm', inRepeat: true }] };
  const subs = Array.from({ length: 12 }, (_, i) => ({ loc: i % 2 ? 'A' : 'b', id: `H${i}`, ok: i % 3 ? 'y' : 'n', same: 'y', m: i % 2 ? 'y' : 'n',
    comment: i % 2 ? 'A long remark that the interviewer typed more than once' : 'None' }));
  const r = crossQuestions(subs, form);
  assert.deepEqual(r.answers.map((q) => q.path), ['ok']);
  assert.deepEqual(r.groups.map((q) => q.path), ['loc', 'ok']);
});
