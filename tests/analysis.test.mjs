// Form parsing and analysis against invented fixtures. Expected values are worked out by hand
// from the rules used to build tests/fixtures (see the comments next to each expectation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseForm, labelOf } from '../site/js/form.js';
import { analyse, frequencies, numericStats, summary, median } from '../site/js/analysis.js';

const asset = JSON.parse(readFileSync(new URL('./fixtures/form.json', import.meta.url)));
const subs = JSON.parse(readFileSync(new URL('./fixtures/submissions.json', import.meta.url)));
const form = parseForm(asset);
const q = (path) => form.questions.find((x) => x.path === path);

test('parses questions with group paths, skips notes and metadata, flags repeats', () => {
  assert.deepEqual(form.questions.map((x) => x.path), [
    'village', 'household/head_sex', 'household/water_source', 'household/assets', 'household/hh_size',
    'members/member_age']);
  assert.equal(q('household/water_source').list, 'water');
  assert.equal(q('household/water_source').label, 'Main source of water');
  assert.equal(q('members/member_age').inRepeat, true);
  assert.deepEqual(form.meta, { start: 'start', end: 'end' });
  assert.equal(form.choices.water.length, 4);
});

test('reads the older "select_one list" type form and plain labels', () => {
  const f = parseForm({ content: { survey: [{ type: 'select_one yn', name: 'ok', label: 'OK?' }],
    choices: [{ list_name: 'yn', name: 'y', label: 'Yes' }] } });
  assert.deepEqual(f.questions[0], { path: 'ok', name: 'ok', type: 'select_one', list: 'yn', label: 'OK?', inRepeat: false });
  assert.equal(labelOf([null, 'Sim'], 'x'), 'Sim');
  assert.equal(labelOf(undefined, 'fallback'), 'fallback');
});

test('select_one frequencies count blanks apart and use answered as the base', () => {
  // water: well i=0..10 (11), network 11..19 (9), river 20..24 (5), other 25..27 (3), blank 28..29
  const r = frequencies(subs, q('household/water_source'), form.choices.water);
  assert.equal(r.answered, 28);
  assert.equal(r.blank, 2);
  assert.deepEqual(r.rows.map((x) => [x.name, x.n]), [['well', 11], ['network', 9], ['river', 5], ['other', 3]]);
  assert.equal(r.rows[0].label, 'Hand-dug well');
  assert.equal(Math.round(r.rows[0].pct * 10) / 10, 39.3);
});

test('select_multiple counts each option once per respondent', () => {
  // phone if i%2==0 (15), radio if i%3==0 (10), bike if i%5==0 (6); none for 8 submissions
  const r = frequencies(subs, q('household/assets'), form.choices.assets);
  assert.equal(r.multiple, true);
  assert.equal(r.answered, 22);
  assert.deepEqual(r.rows.map((x) => x.n), [15, 10, 6]);
});

test('numeric stats on string values as Kobo returns them', () => {
  // hh_size = 1 + i%9 for i=0..29: sum 141, n 30, median 4.5
  const r = analyse(subs, form).items.find((x) => x.question.path === 'household/hh_size').result;
  assert.equal(r.n, 30);
  assert.equal(r.mean, 4.7);
  assert.equal(r.median, 4.5);
  assert.equal(r.min, 1);
  assert.equal(r.max, 9);
  assert.equal(numericStats([]).n, 0);
  assert.equal(median([3, 1, 2]), 2);
});

test('summary: period, gap days filled, people and median duration', () => {
  const s = summary(subs, form);
  assert.equal(s.count, 30);
  assert.equal(s.first, '2026-03-02');
  assert.equal(s.last, '2026-03-06');
  assert.deepEqual(s.perDay.map((d) => d.n), [7, 8, 0, 9, 6]);
  assert.deepEqual(s.perPerson, [{ who: 'enum_a', n: 16 }, { who: 'enum_b', n: 14 }]);
  assert.equal(s.medianDuration, 30); // 20,25,30,35,40 minutes, six times each
});

test('per-day counts follow the interview start date, not the arrival date', () => {
  // two interviews done offline on 1 and 2 March, both sent on 9 March
  const late = [
    { _id: 1, _submission_time: '2026-03-09T08:00:00', start: '2026-03-01T10:00:00.000+01:00' },
    { _id: 2, _submission_time: '2026-03-09T08:00:00', start: '2026-03-02T23:30:00.000+01:00' },
  ];
  const s = summary(late, form);
  assert.equal(s.dayBasis, 'interview');
  assert.deepEqual(s.perDay, [{ day: '2026-03-01', n: 1 }, { day: '2026-03-02', n: 1 }]);
  const noStart = summary(late, { meta: {} });
  assert.equal(noStart.dayBasis, 'submission');
  assert.deepEqual(noStart.perDay, [{ day: '2026-03-09', n: 2 }]);
});

test('analyse skips repeat-group questions and reports how many', () => {
  const a = analyse(subs, form);
  assert.equal(a.skippedRepeats, 1);
  assert.equal(a.items.length, 5);
});
