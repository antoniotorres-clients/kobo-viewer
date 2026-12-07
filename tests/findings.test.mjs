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

/* ---------- answers as sentences, when there are few people or differences to tell ---------- */
const names = (answers) => answers.map((r) => r.question.name);

test('a small survey gets the clearest answer of each section, without the administrative ones', () => {
  // 12 submissions cannot be compared by group. Projecto is tied (6 and 6), so it is left out.
  const few = keyFindings(subs.slice(0, 12), form);
  assert.equal(few.differences.list.length, 0);
  assert.deepEqual(names(few.answers), ['treat']);
  assert.deepEqual([few.answers[0].top.n, few.answers[0].base, few.answers[0].next], [12, 12, []]);
  assert.deepEqual(names(keyFindings(subs.slice(0, 1), form).answers), ['treat', 'aware']);
});

test('answers only complete the other sentences, and never repeat a question already compared', () => {
  const many = parseForm({ content: { survey: 'abcdef'.split('').flatMap((g) => group(g, `Tema ${g}`, [one('q', 'yn', `Pergunta ${g}?`)])), choices: options('yn', 'y', 'n') } });
  assert.equal(keyFindings([Object.fromEntries('abcdef'.split('').map((g) => [`${g}/q`, 'y']))], many).answers.length, 4);
  assert.ok(!names(found.answers).includes('pay'));
});

test('the next answer is named, a median stands in for a section with no clear answer, and a tie comes last', () => {
  const mixed = (rows) => parseForm({ content: { survey: rows, choices: options('four', 'a', 'b', 'c', 'd') } });
  const q = one('q', 'four', 'Fonte?');
  const cans = { type: 'integer', name: 'cans', label: 'Bidões?' };
  const data = ['a', 'a', 'a', 'b', 'b', 'c'].map((v, i) => ({ q: v, cans: String(i) }));
  const [first, second] = keyFindings(data, mixed([q, cans])).answers;
  assert.deepEqual([first.top.n, first.next.map((r) => [r.label, r.n])], [3, [['B', 2]]]);
  assert.deepEqual([second.question.name, second.base, second.stats.median], ['cans', 6, 2.5]);
  const tie = [{ q: 'a', cans: '4' }, { q: 'b', cans: '6' }];
  assert.deepEqual(names(keyFindings(tie, mixed([q, cans])).answers), ['cans']);
  assert.deepEqual(keyFindings(tie, mixed([q])).answers[0].tied.map((r) => r.label), ['A', 'B']);
});

test('a question that few answered is used only when there is no other, and open answers give none', () => {
  const sparse = subs.slice(0, 12).map((s, i) => ({ _id: i, 'a/ok': 'y', ...(i < 3 ? { 'g/rare': 'a' } : {}) }));
  assert.deepEqual(keyFindings(sparse, form).answers.map((r) => [r.question.name, r.base]), [['rare', 3]]);
  assert.deepEqual(keyFindings([{ why: 'porque sim' }], parseForm({ content: { survey: [{ type: 'text', name: 'why', label: 'Porquê?' }] } })).answers, []);
});
