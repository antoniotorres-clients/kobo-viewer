// A form that changed during data collection. All data is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, analyseRepeats } from '../site/js/analysis.js';
import { readWithHistory, REMOVED } from '../site/js/history.js';
import { surveyData } from '../site/js/report.js';

const YN = [{ list_name: 'yn', name: 'y', label: 'Sim' }, { list_name: 'yn', name: 'n', label: 'Não' }];
const asset = (survey, choices = YN) => ({ content: { survey, choices } });
const group = (name, rows, label = name) => [{ type: 'begin_group', name, label }, ...rows, { type: 'end_group' }];
const repeat = (name, rows) => [{ type: 'begin_repeat', name, label: name }, ...rows, { type: 'end_repeat' }];
const water = { type: 'select_one yn', name: 'water', label: 'Tem água?' };
const size = { type: 'integer', name: 'size', label: 'Quantas pessoas?' };
const many = (n, sub) => Array.from({ length: n }, () => ({ ...sub }));
const counts = ({ form, subs }, name) => { const { result } = analyse(subs, form).items.find((i) => i.question.name === name); return [result.answered, ...result.rows.map((r) => [r.label, r.n])]; };
const freeze = (x) => { if (x && typeof x === 'object') Object.values(x).forEach(freeze); return Object.freeze(x); };

test('a question moved to a group keeps its earlier answers, with or without the old version', () => {
  const now = asset(group('home', [water, size]));
  const subs = freeze([...many(60, { water: 'n', size: '4' }), ...many(40, { 'home/water': 'y', 'home/size': '6' })]);
  for (const versions of [[asset([water, size]), now], [now]]) {
    const r = readWithHistory(versions, subs);
    assert.deepEqual(counts(r, 'water'), [100, ['Sim', 40], ['Não', 60]]);
    assert.equal(analyse(r.subs, r.form).items[1].result.n, 100);
    assert.equal(r.unknown, 0);
  }
});

test('a form that did not change returns the very same submissions', () => {
  const subs = [{ _id: 1, water: 'y', c: [{ 'c/size': '3' }] }];
  const r = readWithHistory([asset([water, ...repeat('c', [size])])], subs);
  assert.equal(r.subs[0], subs[0]);
});

test('a question that left the form stays visible, in a section of its own, if it has answers', () => {
  const gone = { type: 'select_one yn', name: 'light', label: 'Tem luz?', required: true };
  const never = { type: 'integer', name: 'never', label: 'Nunca respondida' };
  const r = readWithHistory([asset([water, gone, never]), asset([water])], many(5, { water: 'y', light: 'n' }));
  assert.deepEqual(r.form.questions.map((q) => q.name), ['water', 'light']);
  assert.deepEqual(counts(r, 'light'), [5, ['Sim', 0], ['Não', 5]]);
  assert.equal(r.form.sections.get('light'), REMOVED);
  assert.equal(r.form.logic.get('light').conditional, true); // so it is not a required answer that is missing
});

test('moved first and removed later: the answers of both places are together', () => {
  const r = readWithHistory([asset([water, size]), asset([...group('g', [water]), size]), asset([size])], [{ water: 'y' }, { 'g/water': 'n' }]);
  assert.deepEqual(counts(r, 'water'), [2, ['Sim', 1], ['Não', 1]]);
});

test('an option that left the list keeps its text', () => {
  const list = (name, label) => ({ list_name: 'yn', name, label });
  const r = readWithHistory([asset([water], [list('well', 'Poço'), list('tap', 'Torneira')]), asset([water], [list('poco', 'Poço')])], [...many(3, { water: 'well' }), { water: 'tap' }, { water: 'poco' }, { water: '?' }]);
  assert.deepEqual(counts(r, 'water'), [6, ['Poço', 1], ['Poço (opção antiga)', 3], ['Torneira', 1], ['?', 1]]);
});

test('an answer is never taken from a calculation, another kind of question or an unclear place', () => {
  const now = group('g', [water]);
  const answersTo = (old, sub, current = now) => { const r = readWithHistory([...(old ? [asset(old)] : []), asset(current)], [sub]); return r.subs[0]['g/water']; };
  const calculation = { type: 'calculate', name: 'water', calculation: '1' };
  assert.equal(answersTo(null, { 'h/water': 'y' }, [...now, ...group('h', [calculation])]), undefined); // in the form now
  assert.equal(answersTo([calculation], { water: 'y' }), undefined); // in an earlier version
  assert.equal(answersTo([{ type: 'text', name: 'water', label: 'Água' }], { water: 'y' }), undefined);
  assert.equal(answersTo(null, { water: 'do rio' }), undefined); // not an option of the question
  assert.equal(answersTo(null, { 'a/water': 'y', 'b/water': 'n' }), undefined);
  assert.equal(answersTo([...group('a', [water]), ...group('b', [water])], { 'a/water': 'y' }), undefined); // the name is not unique
  assert.equal(answersTo(null, { water: 'n', 'g/water': 'y' }), 'y');
});

test('repeat groups: moved as a whole, with a question moved and another removed inside', () => {
  const job = { type: 'select_one yn', name: 'job', label: 'Trabalha?' };
  const before = asset(repeat('c', [size, job, water]));
  const now = asset(group('main', repeat('c', [...group('who', [size]), water])));
  const subs = freeze([{ c: [{ 'c/size': '2', 'c/job': 'y', 'c/water': 'y' }, { 'c/size': '4', 'c/job': 'n' }] }, { 'main/c': [{ 'main/c/who/size': '6', 'main/c/water': 'n' }] }]);
  const r = readWithHistory([before, now], subs);
  const [g] = analyseRepeats(r.subs, r.form);
  const of = (name) => g.items.find((i) => i.question.name === name).result;
  assert.deepEqual([r.form.repeats.length, g.count, of('size').n, of('size').mean, of('water').answered, of('job').answered], [1, 3, 3, 4, 2, 2]);
  const gone = readWithHistory([before, asset([water])], subs.slice(0, 1));
  assert.deepEqual([analyseRepeats(gone.subs, gone.form)[0].count, gone.form.repeats[0].questions.length], [2, 3]);
});

test('fields that no saved version explains are counted, without the ones Kobo adds', () => {
  const r = readWithHistory([asset([water, { type: 'calculate', name: 'score', calculation: '1' }])],
    [{ _id: 1, __version__: 'v', 'meta/instanceID': 'x', 'formhub/uuid': 'x', rootUuid: 'x', 'g/__version__': 'v', score: '1', water: 'y', old: 'a', 'g/older': 'b' }]);
  assert.equal(r.unknown, 2);
});

test('a private question stays private to the AI after it leaves the form', () => {
  const text = (name, label) => ({ type: 'text', name, label });
  const before = asset([water, ...group('a', [text('who', 'Quem falou connosco hoje de manhã?')], 'A. Identificação'), ...group('b', [text('view', 'O que pensa do projeto novo?')], 'B. Opiniões')]);
  const r = readWithHistory([before, asset([water])], [{ water: 'y', 'a/who': 'a pessoa mais velha', 'b/view': 'traz água para todos' }]);
  const sent = surveyData(r.subs, r.form).text;
  assert.ok(!sent.includes('pessoa mais velha'));
  assert.ok(sent.includes('traz água para todos'));
});
