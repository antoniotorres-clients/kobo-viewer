// Unusual values, and percentages that round to everyone or no one. All data is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { percent } from '../site/js/analysis.js';
import { parseForm } from '../site/js/form.js';
import { qualityChecks } from '../site/js/quality.js';

const number = (name, label, type = 'integer') => ({ type, name, label });
const form = (...survey) => parseForm({ content: { survey } });
// The values flagged when each submission has one answer.
function flagged(question, values) {
  const f = form(question);
  const { checks } = qualityChecks(values.map((v, i) => ({ _id: i + 1, [question.name]: String(v) })), f);
  return checks.find((c) => c.key === 'outliers').hits.flatMap((h) => h.values.map((v) => v.value));
}
const times = (n, ...values) => Array.from({ length: n }, () => values).flat();

test('small numbers: 30 rooms are flagged, 6 rooms are not', () => {
  assert.deepEqual(flagged(number('rooms', 'Quantas divisões?'), [...times(10, 1, 2, 3), 6, 30]), [30]);
});

test('small numbers: zeros and a few large herds are not errors', () => {
  assert.deepEqual(flagged(number('goats', 'Quantas cabras?'), [...times(30, 0), ...times(10, 2, 3), 8]), []);
  assert.deepEqual(flagged(number('goats', 'Quantas cabras?'), [...times(30, 1, 2), ...times(5, 40)]), []);
});

test('ages: over 100 or negative, also with few answers, and not in months or for old trees', () => {
  const age = number('age', 'Idade');
  assert.deepEqual(flagged(age, [...times(10, 20, 45, 80), 100, 130]), [130]);
  assert.deepEqual(flagged(age, [30, 130, -1]), [130, -1]);
  assert.deepEqual(flagged(number('age_m', 'Idade em meses'), times(5, 20, 130)), []);
  assert.deepEqual(flagged(number('age_t', 'Idade da árvore'), times(5, 110, 130, 150)), []);
});

test('repeat groups: the submission with the wrong person is flagged', () => {
  const f = form({ type: 'begin_repeat', name: 'p', label: 'Pessoas' }, number('age', 'Idade'), number('kids', 'Quantos filhos?'), { type: 'end_repeat' });
  const subs = Array.from({ length: 12 }, (_, i) => ({ _id: i + 1, p: [{ 'p/age': '30', 'p/kids': '2' }, { 'p/age': '8', 'p/kids': '1' }] }));
  subs[3].p[1]['p/age'] = '180';
  subs[7].p[0]['p/kids'] = '44';
  const { hits } = qualityChecks(subs, f).checks.find((c) => c.key === 'outliers');
  assert.deepEqual(hits.map((h) => [h.id, h.values.map((v) => v.value)]).sort((a, b) => a[0] - b[0]), [[4, [180]], [8, [44]]]);
});

test('100% means everyone and 0% means no one', () => {
  const of = (n, base) => percent((100 * n) / base);
  assert.deepEqual([of(200, 200), of(199, 200), of(9999, 10000), of(198, 200), of(0, 200), of(1, 200), of(1, 10000), of(1, 3)],
    ['100%', '99,5%', '>99,9%', '99%', '0%', '0,5%', '<0,1%', '33%']);
});
