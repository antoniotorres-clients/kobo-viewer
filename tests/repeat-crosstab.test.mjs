// Crosstabs of the records of one repeat group: the people of a household, the pedestrians of a count session.
// Expected values are counted by hand or straight from the invented fixtures. All data is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseForm } from '../site/js/form.js';
import { repeatCrossQuestions, repeatCrosstab } from '../site/js/crosstab.js';
import { demoSurveys } from '../site/js/demo-data.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const names = (groups) => groups.map((g) => [g.repeat.path, g.questions.map((q) => q.name)]);
const question = (form, name) => form.questions.find((q) => q.name === name);

const roster = { form: parseForm(load('roster-form.json')), subs: load('roster-submissions.json') };
const count = { form: parseForm(load('count-form.json')), subs: load('count-submissions.json') };

test('household members: sex by school attendance, counted by hand', () => {
  const { form, subs } = roster;
  const [g] = repeatCrossQuestions(subs, form);
  assert.deepEqual(names([g]), [['people/m', ['m_sex', 'm_school']]]);
  const r = repeatCrosstab(subs, g.repeat, question(form, 'm_sex'), question(form, 'm_school'), form.choices);
  assert.deepEqual(r, { n: 8, excluded: 11, submissions: 6, rows: ['Feminino', 'Masculino'], cols: ['Yes', 'No'], counts: [[3, 1], [2, 2]] });
  assert.equal('test' in r, false);
});

test('pedestrian count: zone, gender and age of the taps, and zone by gender against the taps themselves', () => {
  const { form, subs } = count;
  const groups = repeatCrossQuestions(subs, form);
  assert.deepEqual(names(groups), [['events', ['zone', 'gender', 'age']]]);
  const r = repeatCrosstab(subs, groups[0].repeat, question(form, 'zone'), question(form, 'gender'), form.choices);
  const taps = subs.flatMap((s) => s.events);
  const tally = (zone, gender) => taps.filter((e) => e['events/zone'] === zone && e['events/gender'] === gender).length;
  assert.deepEqual(r.counts, [[tally('inside', 'female'), tally('inside', 'male')], [tally('outside', 'female'), tally('outside', 'male')]]);
  assert.deepEqual(r, { n: 445, excluded: 53, submissions: 6, rows: ['Inside', 'Outside'], cols: ['Female', 'Male'], counts: [[139, 125], [80, 101]] });
  assert.equal(r.n + r.excluded, taps.length);
  // Swapped, the table is the same one turned over.
  const t = repeatCrosstab(subs, groups[0].repeat, question(form, 'gender'), question(form, 'zone'), form.choices);
  assert.deepEqual(t.counts, [[139, 80], [125, 101]]);
});

test('deliveries sent with gender "na", as the counter app will send them, are a column of their own', () => {
  const { form } = count;
  const subs = count.subs.map((s) => ({ ...s, events: s.events.map((e) => ({ ...e, 'events/gender': e['events/gender'] || 'na' })) }));
  const repeat = form.repeats[0];
  const r = repeatCrosstab(subs, repeat, question(form, 'zone'), question(form, 'gender'), form.choices);
  assert.deepEqual([r.n, r.excluded, r.cols, r.counts], [498, 0, ['Female', 'Male', 'Not applicable (delivery)'], [[139, 125, 33], [80, 101, 20]]]);
});

test('only select_one questions of the same group with more than one answer, never others', () => {
  const choose = (name, list) => ({ type: 'select_one', select_from_list_name: list, name, label: name });
  const form = parseForm({ name: 'Inventado', content: {
    survey: [
      choose('region', 'yn'),
      { type: 'begin_repeat', name: 'p', label: 'Pessoas' },
      choose('p_a', 'yn'), choose('p_b', 'yn'), choose('p_same', 'yn'),
      { type: 'select_multiple', select_from_list_name: 'yn', name: 'p_many', label: 'many' },
      { type: 'text', name: 'p_text', label: 'text' }, { type: 'integer', name: 'p_n', label: 'n' },
      { type: 'begin_repeat', name: 'q', label: 'Visitas' }, choose('q_a', 'yn'), choose('q_b', 'yn'), { type: 'end_repeat' },
      { type: 'end_repeat' },
      { type: 'begin_repeat', name: 'lone', label: 'Só uma' }, choose('lone_a', 'yn'), { type: 'end_repeat' },
    ],
    choices: [['yn', 'yes', 'Sim'], ['yn', 'no', 'Não']].map(([list_name, name, label]) => ({ list_name, name, label })),
  } });
  const person = (a, b, visits = []) => ({ 'p/p_a': a, 'p/p_b': b, 'p/p_same': 'yes', 'p/p_many': 'yes no', 'p/p_text': a, 'p/p_n': '3', 'p/q': visits });
  const visit = (a, b) => ({ 'p/q/q_a': a, 'p/q/q_b': b });
  const subs = [
    { region: 'yes', p: [person('yes', 'no', [visit('yes', 'yes'), visit('no', 'yes')]), person('no', 'no', [visit('no', 'no')])], lone: [{ 'lone/lone_a': 'yes' }, { 'lone/lone_a': 'no' }] },
    { region: 'no', p: [person('yes', 'yes', [visit('yes', '')]), person('', 'yes')] },
    { region: 'no' },
  ];
  assert.deepEqual(names(repeatCrossQuestions(subs, form)), [['p', ['p_a', 'p_b']], ['p/q', ['q_a', 'q_b']]]);
  const [p, inner] = form.repeats;
  // The visits are the records of the inner group, across all people.
  assert.deepEqual(repeatCrosstab(subs, inner, question(form, 'q_a'), question(form, 'q_b'), form.choices),
    { n: 3, excluded: 1, submissions: 1, rows: ['Sim', 'Não'], cols: ['Sim', 'Não'], counts: [[1, 0], [1, 1]] });
  assert.deepEqual(repeatCrosstab(subs, p, question(form, 'p_a'), question(form, 'p_b'), form.choices).counts, [[1, 1], [0, 1]]);
  for (const [a, b] of [['p_a', 'p_a'], ['p_a', 'q_a'], ['p_a', 'region'], ['p_a', 'p_many'], ['p_a', 'p_text']]) {
    assert.equal(repeatCrosstab(subs, p, question(form, a), question(form, b), form.choices), null, `${a} x ${b}`);
  }
  assert.deepEqual(repeatCrossQuestions([], form), []);
});

test('the demo has nothing to cross inside a group, so the demo is unchanged', () => {
  for (const { asset, subs } of demoSurveys(Date.parse('2026-12-08T10:00:00Z'))) assert.deepEqual(repeatCrossQuestions(subs, parseForm(asset)), [], asset.uid);
});
