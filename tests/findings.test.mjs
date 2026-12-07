// Key results on an invented form. Expected values are worked out by hand from the rules below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseForm, sectionTitle } from '../site/js/form.js';
import { keyFindings } from '../site/js/findings.js';

const group = (name, label, rows, extra = {}) => [{ type: 'begin_group', name, label, ...extra }, ...rows, { type: 'end_group' }];
const one = (name, list, label, extra = {}) => ({ type: `select_one ${list}`, name, label, ...extra });
const options = (list, ...names) => names.map((n) => ({ list_name: list, name: n, label: n.toUpperCase() }));
const form = parseForm({ content: {
  survey: [
    { type: 'calculate', name: 'proj', calculation: "'Poço Novo'" },
    ...group('a', 'A. Identificação', [one('area', 'area', 'Tipo de área'), one('ok', 'yn', 'Aceitou participar?')]),
    ...group('g', 'G. Água (5 min)', [
      { type: 'integer', name: 'code', label: 'Código da casa' },
      { type: 'integer', name: 'cans', label: 'Quantos bidões por dia?' },
      one('treat', 'four', 'O que fazem à água?'),
      one('pay', 'yn', 'Pagam pela água?'),
      one('src', 'four', 'Qual é a principal fonte de água?'),
      one('dry', 'four', 'E na época seca?'),
      one('what', 'four', 'De quê?', { relevant: "${pay} = 'y'" }),
      one('rare', 'four', 'Quem arranja a bomba de água da aldeia?'),
    ]),
    ...group('j', 'J. Projecto', [one('aware', 'yn', 'Já tinha ouvido falar do projecto ${proj} ou de ${other}?')]),
  ],
  choices: [...options('yn', 'y', 'n'), ...options('four', 'a', 'b', 'c', 'd'), ...options('area', 'urban', 'rural')],
} });

// 60 submissions, half urban. Urban: 27 of 30 pay; rural: 3 of 30. Awareness alternates, so it is even.
const subs = Array.from({ length: 60 }, (_, i) => {
  const urban = i < 30;
  return { _id: i, 'a/area': urban ? 'urban' : 'rural', 'a/ok': 'y', 'g/code': String(i), 'g/cans': String(1 + (i % 5)), 'g/treat': 'a',
    'g/pay': urban === (i % 10 !== 0) ? 'y' : 'n', 'g/src': 'abcd'[i % 4], 'g/dry': 'a', 'g/what': 'a',
    ...(i < 40 ? { 'g/rare': 'a' } : {}), 'j/aware': i % 2 ? 'y' : 'n' };
});
const found = keyFindings(subs, form);

test('section titles lose the numbering and the minutes, and labels show fixed texts', () => {
  assert.equal(sectionTitle('C. Membros do agregado'), 'Membros do agregado');
  assert.equal(sectionTitle('4. Água, higiene e saúde (5 min)'), 'Água, higiene e saúde');
  assert.equal(sectionTitle('A comunidade'), 'A comunidade');
  assert.equal(form.sections.get('g/src').label, 'Água');
  assert.equal(form.questions.at(-1).label, 'Já tinha ouvido falar do projecto Poço Novo ou de ${other}?');
});

test('every section shows its main question and its clearest answer, in form order', () => {
  // Left out of Água: two numbers, two follow-ups, a question only 40 of 60 answered, and the less clear "pay".
  assert.deepEqual(found.themes.map((t) => [t.section.label, t.questions, t.results.map((r) => r.question.name)]),
    [['Identificação', 2, ['area', 'ok']], ['Água', 8, ['treat', 'src']], ['Projecto', 1, ['aware']]]);
  const treat = found.themes[1].results[0];
  assert.deepEqual([treat.base, treat.top.label, treat.top.pct], [60, 'A', 100]);
});

test('a section with no question that stands alone is still listed', () => {
  const few = keyFindings(subs.map(({ 'j/aware': _, ...s }) => s), form);
  assert.deepEqual([few.themes[2].section.label, few.themes[2].questions, few.themes[2].results], ['Projecto', 1, []]);
});

test('a difference between groups is reported with both shares, and an even one is not', () => {
  assert.equal(found.differences.list.length, 1);
  const d = found.differences.list[0];
  assert.deepEqual([d.group.name, d.question.name, d.answer], ['area', 'pay', 'Y']);
  assert.deepEqual([d.high, d.low], [{ label: 'URBAN', n: 30, pct: 90 }, { label: 'RURAL', n: 30, pct: 10 }]);
});

test('groups under 10 answers are not compared', () => {
  assert.deepEqual(keyFindings([...subs.slice(0, 30), ...subs.slice(30, 39)], form).differences, { tests: 0, list: [] });
});

test('no submissions and no sections are both fine', () => {
  assert.ok(keyFindings([], form).themes.every((t) => !t.results.length));
  const flat = parseForm({ content: { survey: [one('ok', 'yn', 'OK?')], choices: options('yn', 'y', 'n') } });
  assert.equal(keyFindings([{ ok: 'y' }], flat).themes[0].results.length, 1);
  assert.equal(keyFindings([{ ok: 'y' }], flat).themes[0].section, null);
});
