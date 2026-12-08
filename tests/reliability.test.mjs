// Cases that once gave wrong results or a wrong reading of right ones. All data is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseForm } from '../site/js/form.js';
import { analyse, analyseRepeats, figure, isRefusal, numericStats, peopleQuestions, summary } from '../site/js/analysis.js';
import { answerByPlace, crosstab, placeQuestion } from '../site/js/crosstab.js';
import { keyFindings } from '../site/js/findings.js';
import { qualityChecks } from '../site/js/quality.js';
import { fingerprint, share, surveyData } from '../site/js/report.js';

const build = (survey, choices = []) => parseForm({ content: { survey, choices } });
const option = (list_name, name, label) => ({ list_name, name, label });
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const YN = [option('yn', 'y', 'Sim'), option('yn', 'n', 'Não')];

const dated = build([{ type: 'start', name: 'start' }, { type: 'end', name: 'end' }, { type: 'text', name: 't', label: 'T' }]);
const visit = (i, start = `2026-11-${10 + (i % 5)}T09:00:00+01:00`) => ({ _id: i, t: 'x', start, _submission_time: '2026-11-20T10:00:00' });

test('one tablet with the wrong date does not empty the daily chart, and is flagged', () => {
  for (const wrong of ['1970-01-01T01:00:00+01:00', '2020-01-01T09:00:00+01:00', '2030-01-01T09:00:00+01:00']) {
    const subs = [visit(0, wrong), ...times(50, (i) => visit(i + 1))];
    const s = summary(subs, dated);
    assert.deepEqual([s.count, s.oddDates, s.first, s.last, s.perDay.map((d) => d.n)], [51, 1, '2026-11-10', '2026-11-14', [10, 10, 10, 10, 10]]);
    assert.deepEqual(qualityChecks(subs, dated).checks.find((c) => c.key === 'dates').hits.map((h) => h.id), [0]);
  }
});

test('interviews sent weeks later, or minutes "before" they start, keep their date', () => {
  const s = summary([visit(1, '2026-09-15T09:00:00+01:00'), visit(2, '2026-11-20T11:20:00+01:00')], dated);
  assert.deepEqual([s.oddDates, s.first, s.last], [0, '2026-09-15', '2026-11-20']);
});

test('a study longer than 400 days keeps every submission', () => {
  const s = summary(times(600, (i) => { const d = new Date(Date.UTC(2025, 0, 1 + i)).toISOString(); return { start: d, _submission_time: d }; }), dated);
  assert.deepEqual([s.perDay.length, s.perDay.reduce((t, d) => t + d.n, 0)], [600, 600]);
});

const roster = (...sexes) => build([{ type: 'begin_repeat', name: 'p', label: 'Agregado' }, { type: 'integer', name: 'idade', label: 'Idade' },
  { type: 'select_one s', name: 'sexo', label: 'Sexo' }, { type: 'end_repeat' }], sexes.map(([name, label]) => option('s', name, label)));

test('the code m is a woman when its label is Mulher, whatever the order', () => {
  const subs = [{ p: [{ 'p/idade': '30', 'p/sexo': 'm' }, ...times(3, () => ({ 'p/idade': '8', 'p/sexo': 'h' }))] }];
  for (const form of [roster(['m', 'Mulher'], ['h', 'Homem']), roster(['h', 'Homem'], ['m', 'Mulher'])]) {
    const { people } = keyFindings(subs, form);
    assert.deepEqual([people.female, people.sexed], [1, 4]);
    const { counted, bands } = analyseRepeats(subs, form)[0].pyramid;
    assert.deepEqual([counted, bands[1].male, bands[6].female], [4, 3, 1]);
  }
  assert.equal(analyseRepeats(subs, roster(['m', 'Mulher'], ['h', 'Rapaz']))[0].pyramid, null); // unknown is better than wrong
});

test('matrix answers are read under the paths Kobo gives them', () => {
  const form = build([{ type: 'begin_group', name: 'g' }, { type: 'begin_kobomatrix', name: 'm1', label: 'Contactos', 'kobo--matrix_list': 'things' },
    { type: 'select_one yn', name: 'own', label: 'Possui?', required: true }, { type: 'integer', name: 'qty', label: 'Quantos?' }, { type: 'text', name: 'note', label: 'Notas' },
    { type: 'end_kobomatrix' }, { type: 'end_group' }, { type: 'integer', name: 'after', label: 'Depois' }],
  [...YN, option('things', 'car', 'Carro'), option('things', 'tv', 'TV')]);
  assert.deepEqual(form.questions.map((q) => q.path), ['g/m1_car/m1_car_own', 'g/m1_car/m1_car_qty', 'g/m1_tv/m1_tv_own', 'g/m1_tv/m1_tv_qty', 'after']);
  const subs = times(30, (i) => ({ 'g/m1_car/m1_car_own': i < 10 ? 'y' : 'n', 'g/m1_car/m1_car_qty': '2' }));
  const [own, qty] = analyse(subs, form).items;
  assert.deepEqual([own.question.label, own.result.answered, own.result.rows.map((r) => r.n)], ['Carro: Possui?', 30, [10, 20]]);
  assert.equal(qty.result.n, 30);
  // The title of the matrix says what the numbers are: contacts never go to an AI provider.
  assert.ok(!surveyData(subs, form).text.includes('Quantos?'));
  assert.deepEqual(build([{ type: 'begin_kobomatrix', name: 'm' }, { type: 'integer', name: 'x' }, { type: 'end_kobomatrix' }]).questions, []);
});

test('decimals are shown with the precision of the data', () => {
  const s = numericStats([0.04, 0.12, 0.25, 0.31]);
  assert.deepEqual([s.min, s.median, s.mean, s.max].map((x) => figure(x, s.decimals)), ['0,04', '0,185', '0,18', '0,31']);
  assert.deepEqual([figure(5.8123, numericStats([5, 6]).decimals), figure(6), figure(null)], ['5,8', '6', '–']);
  const ph = build([{ type: 'decimal', name: 'ph', label: 'pH' }]);
  assert.equal(surveyData(['0.02', '0.03', '0.04'].map((v) => ({ ph: v })), ph).facts.get('Q1').text, '0,03');
});

const gated = build([{ type: 'select_one yn', name: 'consent', label: 'Aceitou participar?' }, { type: 'select_one yn', name: 'why', label: 'Volta noutro dia?', relevant: "${consent} = 'n'" },
  { type: 'begin_group', name: 'main', label: 'Entrevista', relevant: "${consent} = 'y'" },
  ...['a', 'b', 'c', 'd'].map((name) => ({ type: 'select_one yn', name, label: `O agregado tem ${name}?` })), { type: 'end_group' }], YN);
const interview = { consent: 'y', 'main/a': 'y', 'main/b': 'y', 'main/c': 'n', 'main/d': 'n', _submission_time: '2026-11-20T10:00:00' };
const refusal = { consent: 'n', why: 'y', _submission_time: '2026-11-20T10:00:00' };

test('refusals are not counted as interviews and do not hide the key results', () => {
  const subs = [...times(60, () => interview), ...times(40, () => refusal)];
  const s = summary(subs, gated);
  assert.deepEqual([s.count, s.refusals, s.perDay], [100, 40, [{ day: '2026-11-20', n: 60 }]]);
  assert.equal(keyFindings(subs, gated).themes.find((t) => t.section).results.length, 2);
});

test('only a consent question that opens most of the form can mark a refusal', () => {
  assert.equal(isRefusal({ consent: 'y' }, gated), false); // accepted, but the groups were renamed in Kobo since
  assert.equal(isRefusal({}, gated), false);
  const farming = { type: 'select_one yn', name: 'farm', label: 'Cultiva terra?' };
  const rest = ['a', 'b', 'c'].map((name) => ({ type: 'integer', name, label: name, relevant: "${farm} = 'y'" }));
  assert.equal(build([farming, ...rest], YN).consent, null);
  const photo = { type: 'select_one yn', name: 'photo', label: 'Aceitaram fotografias?' };
  assert.equal(build([photo, { type: 'image', name: 'p', label: 'Foto', relevant: "${photo} = 'y'" }, { type: 'integer', name: 'n', label: 'N' }], YN).consent, null);
});

test('two options with one code are named together, not merged into the last one', () => {
  const form = build([{ type: 'select_one v', name: 'v', label: 'Aldeia' }], [option('v', '1', 'Kalunda'), option('v', '1', 'Mbwela'), option('v', '9', 'Outra'), option('v', '9', 'Outra')]);
  assert.deepEqual(form.choices.v, [{ name: '1', label: 'Kalunda ou Mbwela' }, { name: '9', label: 'Outra' }]);
});

test('answers given equally often are all kept as the top ones', () => {
  const form = build([{ type: 'select_one yn', name: 'q', label: 'Participam nas reuniões?' }], YN);
  const top = (subs) => keyFindings(subs, form).themes[0].results[0].tied.map((r) => r.label);
  assert.deepEqual(top([{ q: 'y' }, { q: 'n' }]), ['Sim', 'Não']);
  assert.deepEqual(top([{ q: 'y' }, { q: 'y' }, { q: 'n' }]), ['Sim']);
});

/* ---------- places ---------- */
const placed = build([{ type: 'text', name: 'aldeia', label: 'Aldeia' }, { type: 'select_one area', name: 'area', label: 'Tipo de área' },
  { type: 'select_one yn', name: 'sexo', label: 'Sexo' }, { type: 'begin_group', name: 'g', label: 'Casa' }, { type: 'select_one yn', name: 'roof', label: 'Tem telhado de zinco?' }, { type: 'end_group' }],
[...YN, option('area', 'u', 'Urbana'), option('area', 'r', 'Rural')]);
const q = (name) => placed.questions.find((x) => x.name === name);
// `share(v)` out of 10 have the roof in village v; the first half of the villages is urban.
const village = (villages, share) => times(villages * 10, (i) => { const v = Math.floor(i / 10); return { aldeia: `V${v}`, area: v < villages / 2 ? 'u' : 'r', sexo: i % 2 ? 'y' : 'n', 'g/roof': i % 10 < share(v) ? 'y' : 'n' }; });
const cross = (subs, group, answer) => crosstab(subs, q(group), q(answer), placed.choices, placeQuestion(subs, placed)).test;

test('urban against rural is tested by village, in both directions', () => {
  // Four villages: 40 interviews look conclusive, but 2 of the 6 ways to pick the urban villages do as well.
  const few = village(4, (v) => (v < 2 ? 9 : 1));
  assert.equal(placeQuestion(few, placed).name, 'aldeia');
  for (const t of [cross(few, 'area', 'roof'), cross(few, 'roof', 'area')]) {
    assert.deepEqual([t.method, t.places, t.significant, t.fixed], ['places', 4, false, 'Tipo de área']);
    assert.ok(Math.abs(t.p - 2 / 6) < 0.02, String(t.p));
  }
  assert.equal(cross(village(12, (v) => (v < 6 ? 9 : 1)), 'area', 'roof').significant, true);
});

test('villages themselves, and answers that vary inside them, keep the usual test', () => {
  const subs = village(4, (v) => (v < 2 ? 9 : 1));
  assert.equal(cross(subs, 'aldeia', 'roof').method, 'chi2');
  assert.equal(cross(subs, 'sexo', 'roof').method, 'chi2');
  const common = subs.map((s, i) => ({ ...s, sexo: i % 20 ? 'y' : 'n' })); // almost always the same answer, everywhere
  assert.equal(answerByPlace(common, q('sexo'), q('aldeia')), null);
});

test('key results show an urban and rural difference only when enough villages support it', () => {
  const groups = (subs) => keyFindings(subs, placed, undefined, 9).differences.list.map((d) => d.group.name);
  assert.ok(!groups(village(4, (v) => (v < 2 ? 9 : 1))).includes('area'));
  assert.deepEqual(groups(village(24, (v) => (v < 12 ? 9 : 1))), ['area']); // too many villages to be groups themselves
});

test('one answer has no standard deviation', () => {
  assert.deepEqual([numericStats([7]).sd, figure(numericStats([7]).sd), numericStats([7, 7]).sd], [null, '–', 0]);
});

test('a result shows the count and the percentage, without decimals below 20 answers', () => {
  assert.deepEqual([share(1, 16), share(19, 19), share(5, 20), share(199, 200)], ['1 de 16 (6%)', '19 de 19 (100%)', '5 de 20 (25%)', '199 de 200 (99,5%)'].map((t) => t.replace(' de ', '\u00a0de\u00a0')));
  assert.equal(share(0, 0), '0\u00a0de\u00a00');
});

const SEXES = { s: [{ name: 'female', label: 'Female' }, { name: 'male', label: 'Male' }] };
const asks = (label, ...ages) => peopleQuestions({ label, name: 'r', questions: [...ages.map((age, i) => ({ type: 'integer', name: `q${i}`, label: age })),
  { type: 'select_one', list: 's', name: 'sex', label: 'Sexo' }] }, SEXES);

test('animals with age and sex are not people', () => {
  for (const label of ['Animais', 'Gado do agregado', 'Livestock']) assert.equal(asks(label, 'Idade'), null);
  assert.equal(asks('Registo', 'Idade do animal'), null);
  assert.equal(asks('Registo', 'Idade', 'Número de animais da espécie'), null);
  for (const label of ['Membros do agregado', 'Pessoas que cuidam do gado', 'Agregado']) assert.ok(asks(label, 'Idade'));
  assert.ok(asks('Trabalhadores', 'Idade', 'Quanto recebe em espécie?'));
});

test('the age at an event is not the age now', () => {
  for (const label of ['Com que idade casou?', 'Idade do primeiro casamento', 'Age at first marriage']) {
    assert.equal(asks('Membros', label), null);
    assert.equal(asks('Membros', label, 'Idade').age.name, 'q1');
  }
  for (const label of ['Idade', 'Que idade tem?', 'Idade (anos completos)', 'Age at last birthday', 'Idade no último aniversário']) assert.equal(asks('Membros', label).age.name, 'q0');
});

test('an edited answer changes the fingerprint of an analysis, a technical field does not', () => {
  const form = build([{ type: 'select_one yn', name: 'a', label: 'A?' }], YN);
  const of = (subs) => fingerprint(surveyData(subs, form).text);
  const subs = [{ _id: 1, a: 'y' }, { _id: 2, a: 'n' }];
  assert.equal(of(subs), of(subs.map((s) => ({ ...s, _validation_status: { uid: 'x' } }))));
  assert.notEqual(of(subs), of([subs[0], { _id: 2, a: 'y' }]));
});
