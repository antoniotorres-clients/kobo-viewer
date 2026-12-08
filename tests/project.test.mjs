// The project overview: facts read from the texts of invented forms, and answers compared between surveys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseForm } from '../site/js/form.js';
import { projectOverview, studyOf, topicOf } from '../site/js/project.js';

const list = (name, labels) => labels.map((label, i) => ({ list_name: name, name: `${name}${i + 1}`, label }));
const FEARS = ['Poeira', 'Ruído', 'Preços', 'Outro'];
const choices = [...list('yn', ['Sim', 'Não']), ...list('sex', ['Feminino', 'Masculino']), ...list('area', ['Urbana', 'Rural']), ...list('fear', FEARS),
  ...list('fear2', ['Barulho', 'Valas', 'Cortes', 'Lama']), ...list('lang', ['Português', 'Umbundu', 'Outra']), ...list('lead', ['Soba', 'Nenhum']), ...list('src', ['Rio', 'Poço', 'Furo', 'Chafariz'])];
const q = (type, name, label, more = {}) => ({ type, name, label, ...more });
const group = (name, label, rows, more = {}) => [{ type: 'begin_group', name, label, ...more }, ...rows, { type: 'end_group' }];
const START = [q('start', 'start'), q('end', 'end')];
const form = (name, survey) => parseForm({ name, content: { survey: [...START, ...survey], choices } });

const homes = form('Famílias', [
  ...group('a', 'Identificação', [q('text', 'enum', 'Nome ou código do/a entrevistador/a'), q('text', 'mun', 'Município'), q('text', 'loc', 'Bairro / aldeia'), q('select_one area', 'area', 'Tipo de área'),
    q('note', 'n', 'Trabalho para a Equipa X, que está a fazer o estudo de impacte social do projecto Rio Claro, promovido por Exemplo, S.A. A conversa é voluntária.'), q('select_one yn', 'ok', 'Aceitou participar?')]),
  ...group('m', 'Água e saneamento', [q('select_one sex', 'sex', 'Sexo do/a inquirido/a'), q('select_one src', 'src', 'De onde vem a água?'), q('select_one fear', 'fear', 'Que preocupações tem?'), q('text', 'why', 'Porquê?'),
    q('integer', 'liters', 'Litros de água por dia'), q('text', 'more', 'Algo mais?')], { relevant: "${ok} = 'yn1'" }),
]);
const session = (name, counts, fears) => form(name, [
  ...group('s', 'Sessão', [q('text', 'fac', 'Nome do facilitador'), q('text', 'loc', 'Aldeia ou bairro'), q('select_multiple lang', 'lang', 'Língua(s) usada(s) na sessão'), q('select_one yn', 'int', 'Houve interpretação?')]),
  ...group('p', 'Participantes', [...counts, q('select_multiple lead', 'lead', 'Líderes presentes')]),
  ...group('k', 'O projecto', [q(`select_multiple ${fears}`, 'fear', 'Que preocupações têm?')]),
]);
const mixed = session('Comunidade', [q('integer', 'w', 'Número de mulheres'), q('integer', 'm', 'Número de homens'), q('integer', 'y', 'Dos quais, jovens')], 'fear');
const women = session('Grupo de mulheres', [q('integer', 'n', 'Número de participantes')], 'fear2');

const at = (day, from, to) => ({ start: `2026-03-${day}T${from}:00Z`, end: `2026-03-${day}T${to}:00Z`, _submission_time: `2026-03-${day}T20:00:00` });
const home = (day, loc, sex, fear, staff = 'E1') => ({ ...at(day, '09:00', '09:30'), 'a/enum': staff, 'a/mun': 'Menongue', 'a/loc': loc, 'a/area': 'area2', 'a/ok': 'yn1', 'm/sex': sex, 'm/src': 'src1', 'm/fear': fear });
const homeSubs = [home('02', 'Aldeia Nova', 'sex1', 'fear1'), home('02', 'aldeia  nova', 'sex1', 'fear1', 'e1'), home('05', 'Bairro Sul', 'sex2', 'fear2', 'E2'),
  { ...at('06', '09:00', '09:01'), 'a/enum': 'E2', 'a/mun': 'Menongue', 'a/loc': 'Bairro Sul', 'a/ok': 'yn2' }];
const talk = (day, loc, counts, fear) => ({ ...at(day, '10:00', '12:00'), 's/fac': 'F1', 's/loc': loc, 's/lang': 'lang1 lang2', 's/int': 'yn1', 'p/lead': 'lead1', 'k/fear': fear, ...counts });
const mixedSubs = [talk('03', 'Aldeia Nova', { 'p/w': '6', 'p/m': '4', 'p/y': '5' }, 'fear1 fear3'), talk('05', 'Aldeia Nova', {}, 'fear1')];
const womenSubs = [talk('05', 'Bairro Sul', { 'p/n': '8' }, 'fear21')];
const all = [{ title: 'Famílias', form: homes, subs: homeSubs }, { title: 'Comunidade', form: mixed, subs: mixedSubs }, { title: 'Grupo de mulheres', form: women, subs: womenSubs }];

test('people heard: one per interview done, plus those written down in each session', () => {
  const { surveys, total, refused } = projectOverview(all);
  assert.deepEqual(surveys.map((s) => [s.kind, s.done, s.people, s.women, s.men, s.unknown]), [['interview', 3, 3, 2, 1, 0], ['session', 2, 10, 6, 4, 1], ['session', 1, 8, 8, 0, 0]]);
  assert.deepEqual([total.done, total.people, total.women, total.men, total.unknown], [6, 21, 16, 5, 1]);
  assert.deepEqual(refused, { n: 1, of: 4 });
});

test('days, hours, team and languages', () => {
  const { days, hours, effort } = projectOverview(all);
  assert.deepEqual([days.count, days.span, days.first, days.last, days.busiest], [4, 5, '2026-03-02', '2026-03-06', { day: '2026-03-05', n: 3 }]);
  assert.equal(hours, 1.5 + 4 + 2);
  assert.equal(effort.staff, 3); // E1 typed in two ways, E2 and F1
  assert.deepEqual([effort.languages.base, effort.languages.rows], [3, [{ label: 'Português', n: 3 }, { label: 'Umbundu', n: 3 }]]);
  assert.deepEqual([effort.interpreted.n, effort.leaders.map((l) => [l.title, l.rows])], [3, [['Comunidade', [{ label: 'Soba', n: 2 }]], ['Grupo de mulheres', [{ label: 'Soba', n: 1 }]]]]);
});

test('places are matched between surveys, ignoring case and spaces', () => {
  const { places } = projectOverview(all);
  assert.deepEqual(places.list, [{ label: 'Aldeia Nova', counts: [2, 2, 0], area: 'Rural' }, { label: 'Bairro Sul', counts: [1, 0, 1], area: 'Rural' }]);
  assert.deepEqual([places.noun, places.municipalities, places.without], ['bairro aldeia', ['Menongue'], null]);
});

test('the study comes from the consent text, and a text without one gives nothing', () => {
  assert.equal(studyOf(homes), 'Estudo de impacte social do projecto Rio Claro, promovido por Exemplo, S.A.');
  assert.equal(projectOverview(all).study, studyOf(homes));
  const notes = (...texts) => studyOf({ notes: texts });
  assert.equal(notes('Explicar os próximos passos do estudo.', 'O estudo é confidencial.'), null);
  assert.equal(notes('Estamos a fazer um estudo sobre ${tema}.'), null);
  assert.equal(notes('We are doing a study of river fish.'), 'Study of river fish');
});

test('a subject is compared between surveys, and different options are pointed out', () => {
  const two = projectOverview(all.slice(0, 2)).comparisons;
  assert.deepEqual(two.map((c) => [c.key, c.shared, c.parts.map((p) => [p.counts, p.base, p.apart])]), [['concerns', ['Poeira'], [[[2], 3, false], [[2], 2, false]]]]);
  const [three] = projectOverview(all).comparisons;
  assert.deepEqual([three.shared, three.parts.map((p) => p.apart)], [[], [false, false, true]]);
});

test('each topic shows the clearest answer of each survey, and one survey alone still has results', () => {
  const alone = projectOverview(all.slice(0, 1));
  assert.deepEqual(alone.comparisons, []);
  assert.deepEqual(alone.results.map((t) => [t.key, t.rows.map((r) => r.result.top.label)]), [['water', ['Rio']], ['project', ['Poeira']]]);
  assert.equal(topicOf(homes.questions.find((x) => x.name === 'liters'), homes), 'water');
});

test('the same question in two surveys is compared even without a known subject', () => {
  const [c] = projectOverview([{ title: 'A', form: homes, subs: homeSubs }, { title: 'B', form: homes, subs: homeSubs.slice(2) }]).comparisons.filter((x) => !x.key);
  assert.deepEqual([c.question, c.shared], ['De onde vem a água?', ['Rio']]);
});

test('surveys without submissions, and forms that are not conversations', () => {
  const empty = projectOverview(all.map((s) => ({ ...s, subs: [] })));
  assert.deepEqual([empty.days, empty.total.done, empty.results], [null, 0, []]);
  assert.ok(empty.study && empty.topics.includes('water'));
  const birds = form('Aves', [q('text', 'spot', 'Local de observação'), q('select_one src', 'near', 'Espécie mais próxima de')]);
  const seen = projectOverview([{ title: 'Aves', form: birds, subs: [{ ...at('02', '06:00', '07:00'), near: 'src1' }] }]);
  assert.deepEqual([seen.surveys[0].kind, seen.surveys[0].people, seen.total.people, seen.hours], ['record', null, 0, 0]);
});
