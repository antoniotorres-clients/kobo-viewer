// What is masked, what leaves the browser, and how the themes are counted. All people are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseForm } from '../site/js/form.js';
import { createMask, knownValues } from '../site/js/anonymise.js';
import { countThemes, mergeThemes, moveAnswer, openQuestions, prepareAnswers, PROVIDERS, readThemes, renameTheme, OPEN } from '../site/js/themes.js';

const survey = [
  { type: 'begin_group', name: 'a', label: 'A. Identificação' },
  { type: 'text', name: 'who', label: 'Nome do inquirido' },
  { type: 'text', name: 'loc', label: 'Bairro / aldeia' },
  { type: 'geopoint', name: 'gps', label: 'Localização da casa' },
  { type: 'end_group' },
  { type: 'begin_repeat', name: 'm', label: 'Membros' }, { type: 'text', name: 'member', label: 'Nome' }, { type: 'end_repeat' },
  { type: 'text', name: 'why', label: 'O que pensa do projecto em Vale Encoberto e da vida no bairro?' },
  { type: 'text', name: 'other', label: "Especifique 'outro':" },
  { type: 'text', name: 'notes', label: 'Observações do entrevistador' },
];
const form = parseForm({ name: 'Inquérito', content: { survey } });
const subs = Array.from({ length: 24 }, (_, i) => ({
  _id: 7000 + i, _uuid: `uuid-${i}`, _submitted_by: 'conta_campo', _submission_time: '2026-03-02T10:00:00', start: '2026-03-02T09:00:00',
  'a/who': 'Quitumba Zua', 'a/loc': 'Aldeia Mbwela', 'a/gps': '-14.6585 17.6910 0 0', m: [{ 'm/member': 'Kieza' }],
  why: i < 20 ? 'A água fica longe de casa.' : `O quitumba e a kieza de mbwela pedem o furo número ${i}`,
  other: 'Uma coisa qualquer escrita aqui', notes: 'A casa fica ao lado da escola',
}));
const why = form.questions.find((q) => q.name === 'why');

test('masks contacts, numbers, coordinates, dates and codes, and keeps amounts', () => {
  const mask = createMask();
  for (const [raw, masked] of [
    ['ligar 923 456 789 ou +244 923-456-789', 'ligar [número] ou [número]'],
    ['escrever para x.y@exemplo.org ou www.exemplo.org/eu', 'escrever para [contacto] ou [contacto]'],
    ['estou em -14.6585, 17.6910', 'estou em [coordenadas], [coordenadas]'],
    ['nasci a 12/03/1980', 'nasci a [data]'],
    ['o bilhete 004512LA041', 'o bilhete [código]'],
    ['pago 10.000 kwanzas por mês, antes 1500', 'pago 10.000 kwanzas por mês, antes 1500'],
  ]) assert.equal(mask(raw), masked);
});

test('masks likely names and leaves ordinary sentences alone', () => {
  const mask = createMask();
  for (const [raw, masked] of [
    ['João disse que falta água', '[nome] disse que falta água'],
    ['a maria e o joao foram', 'a [nome] e o [nome] foram'],
    ['Falar com o Sr. Kalunga Neto', 'Falar com o Sr. [nome]'],
    ['A dona Rosa da Conceição ajuda', 'A dona [nome] ajuda'],
    ['Chamo-me kalei e vivo aqui', 'Chamo-me [nome] e vivo aqui'],
    ['foi o Tchipa', 'foi o [nome ou local]'],
    ['Kalunga Zua tirou a terra', '[nome ou local] tirou a terra'],
    ['O FURO DO JOÃO AVARIOU DE NOVO', 'O FURO DO [nome] AVARIOU DE NOVO'],
    ['Não são chamados para as reuniões. Pedir ao soba em Novembro.', 'Não são chamados para as reuniões. Pedir ao soba em Novembro.'],
  ]) assert.equal(mask(raw), masked);
  // Known limit, and the reason for the review: an unusual name that opens a sentence looks like any other word.
  assert.equal(mask('Tchipa roubou o gado'), 'Tchipa roubou o gado');
});

test('names and places typed in other fields are masked in any case, repeat groups included', () => {
  const known = knownValues(subs, form);
  for (const value of ['quitumba', 'zua', 'mbwela', 'kieza', 'conta_campo']) assert.ok(known.includes(value), value);
  assert.ok(!known.includes('aldeia'));
});

test('offers open questions only: no identification, no "specify", interviewer notes apart', () => {
  const { blocked, list } = openQuestions(subs, form);
  assert.equal(blocked, null);
  assert.deepEqual(list.map((o) => [o.question.name, o.answers, o.notes]), [['why', 24, false], ['notes', 24, true]]);
});

test('few answers and focus groups are left out', () => {
  assert.deepEqual(openQuestions(subs.slice(0, OPEN.minAnswers - 1), form), { blocked: 'few', list: [] });
  const group = parseForm({ name: 'Sessões', content: { survey: [{ type: 'begin_group', name: 'p', label: 'Participantes' }, { type: 'integer', name: 'n', label: 'Quantos?' }, { type: 'end_group' }, ...survey] } });
  assert.deepEqual(openQuestions(subs, group), { blocked: 'group', list: [] });
});

test('the request holds the masked question and answers, and nothing else from the submission', () => {
  const prepared = prepareAnswers(subs, form, why);
  assert.equal(prepared.question, 'O que pensa do projecto em [nome ou local] e da vida no bairro?');
  assert.equal(prepared.answers.length, 5); // 20 equal answers travel once
  for (const [name, p] of Object.entries(PROVIDERS)) {
    const body = p.body(prepared.question, prepared.answers.map((a) => a.text));
    const payload = JSON.parse(name === 'anthropic' ? body.messages[0].content : body.input);
    assert.deepEqual(Object.keys(payload), ['question', 'answers']);
    for (const a of payload.answers) assert.deepEqual(Object.keys(a), ['number', 'text']);
    assert.deepEqual(payload.answers.map((a) => a.number), [1, 2, 3, 4, 5]);
    assert.doesNotMatch(JSON.stringify(body), /quitumba|zua|kieza|mbwela|encoberto|conta_campo|uuid|700\d|14\.65|17\.69|2026-03|escola|coisa qualquer/i, name);
  }
  assert.equal(PROVIDERS.openai.body('q', []).store, false);
});

test('only open-answers.js contacts a provider', () => {
  const dir = new URL('../site/js/', import.meta.url);
  const using = readdirSync(dir).filter((f) => /\bPROVIDERS\b/.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(using.sort(), ['open-answers.js', 'themes.js']);
  assert.equal(readFileSync(new URL('open-answers.js', dir), 'utf8').match(/\bfetch\(/g).length, 1);
  assert.doesNotMatch(readFileSync(new URL('themes.js', dir), 'utf8'), /\bfetch\(/);
});

test('reads both kinds of reply, refusals and cut replies included', () => {
  assert.deepEqual(PROVIDERS.anthropic.read({ stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: 'x' }] }), { text: 'x' });
  assert.deepEqual(PROVIDERS.anthropic.read({ stop_reason: 'refusal', content: [] }), { problem: 'refused' });
  assert.deepEqual(PROVIDERS.anthropic.read({ stop_reason: 'max_tokens', content: [] }), { problem: 'cut' });
  assert.deepEqual(PROVIDERS.openai.read({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'x' }] }] }), { text: 'x' });
  assert.deepEqual(PROVIDERS.openai.read({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] }), { problem: 'refused' });
  assert.deepEqual(PROVIDERS.openai.read({ status: 'incomplete' }), { problem: 'cut' });
});

test('answer numbers that were never sent are dropped', () => {
  assert.deepEqual(readThemes('{"themes":[{"name":" Água ","description":"d","answers":[1,1,3,9,0,"2"]},{"name":"Vazio","description":"","answers":[8]}]}', 3),
    [{ name: 'Água', description: 'd', answers: [0, 2] }]);
  for (const bad of ['', undefined, 'null', '{"themes":[]}', '{"themes":[null]}']) assert.equal(readThemes(bad, 3), null);
});

test('themes count submissions, follow changes in Kobo, and can be corrected', () => {
  const rows = [{ _id: 1, why: 'a' }, { _id: 2, why: 'a' }, { _id: 3, why: 'b' }, { _id: 4, why: 'edited' }, { _id: 5, why: 'new' }];
  const source = (id, raw) => ({ id, raw });
  const result = { answers: [{ text: 'a', sources: [source(1, 'a'), source(2, 'a')] }, { text: 'b', sources: [source(3, 'b')] }, { text: 'c', sources: [source(4, 'c')] }],
    themes: [{ name: 'X', answers: [1, 2] }, { name: 'Y', answers: [0, 1] }] };
  const count = (r) => { const c = countThemes(r, rows, why); return [c.base, c.uncoded, c.rest.n, ...c.themes.map((t) => [t.name, t.n])]; };
  assert.deepEqual(count(result), [3, 2, 0, ['Y', 3], ['X', 1]]);
  assert.deepEqual(count(moveAnswer(result, 0, 1, null)), [3, 2, 2, ['X', 1], ['Y', 1]]);
  assert.deepEqual(count(moveAnswer(result, 0, 1, 0)), [3, 2, 0, ['X', 3], ['Y', 1]]);
  assert.deepEqual(count(mergeThemes(result, 0, 1)), [3, 2, 0, ['Y', 3]]);
  assert.equal(renameTheme(result, 0, 'Z').themes[0].name, 'Z');
});
