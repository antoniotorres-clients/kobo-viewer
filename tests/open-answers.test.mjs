// What leaves the browser for an AI provider, and how its reply is turned into figures and quotes.
// All people are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseForm } from '../site/js/form.js';
import { hideContacts } from '../site/js/anonymise.js';
import { ask, describeRequest, PROVIDERS, readStream } from '../site/js/ai.js';
import { projectContext, readReport, reportStep, REPORT_CRITERIA, REPORT_SCHEMA, REPORT_TASK, surveyData } from '../site/js/report.js';
import { knownTexts, withFigures } from '../site/js/figures.js';
import { groupedAnswers, openQuestions, readThemes, themesInput, themesStep, THEMES_CRITERIA, THEMES_SCHEMA, THEMES_TASK } from '../site/js/themes.js';
import { requestParts } from '../site/js/sent.js';

const survey = [
  { type: 'note', name: 'intro', label: 'Estudo do projecto de água. Dúvidas: 923 456 789.' },
  { type: 'begin_group', name: 'a', label: 'A. Identificação' },
  { type: 'select_one', select_from_list_name: 'staff', name: 'staff', label: 'Nome do inquiridor' },
  { type: 'integer', name: 'code', label: 'Código do agregado' },
  { type: 'text', name: 'who', label: 'Nome do inquirido' },
  { type: 'text', name: 'loc', label: 'Rua' },
  { type: 'geopoint', name: 'gps', label: 'Localização da casa' },
  { type: 'end_group' },
  { type: 'begin_repeat', name: 'm', label: 'Membros' }, { type: 'text', name: 'member', label: 'Nome' }, { type: 'integer', name: 'age', label: 'Idade' }, { type: 'end_repeat' },
  { type: 'select_one', select_from_list_name: 'src', name: 'src', label: 'Qual é a principal fonte de água?' },
  { type: 'integer', name: 'cans', label: 'Quantos bidões por dia?' },
  { type: 'text', name: 'why', label: 'O que pensa do projecto e da vida no bairro?' },
  { type: 'text', name: 'other', label: "Especifique 'outro':" },
  { type: 'text', name: 'notes', label: 'Observações do entrevistador' },
];
const choices = [['staff', 's1', 'Kieza Zua'], ['src', 'river', 'Rio'], ['src', 'tap', 'Torneira']].map(([list_name, name, label]) => ({ list_name, name, label }));
const form = parseForm({ name: 'Inquérito', content: { survey, choices } });
const subs = Array.from({ length: 24 }, (_, i) => ({
  _id: 7000 + i, _uuid: `uuid-${i}`, _submitted_by: 'conta_campo', _submission_time: '2026-03-02T10:00:00', start: '2026-03-02T09:00:00',
  'a/staff': 's1', 'a/code': '88123', 'a/who': 'Quitumba', 'a/loc': 'Rua Mbwela', 'a/gps': '-14.6585 17.6910 0 0', m: [{ 'm/member': 'Tchipa', 'm/age': '30' }],
  src: i < 18 ? 'river' : 'tap', cans: '4',
  why: i < 20 ? 'A água fica longe de casa.' : `Pedimos o furo ${i}, ligar 923 456 789`,
  other: 'Uma coisa qualquer escrita aqui', notes: 'A casa fica ao lado da escola',
}));
const why = form.questions.find((q) => q.name === 'why');
const PRIVATE = /kieza|quitumba|tchipa|mbwela|conta_campo|uuid|700\d|88123|14\.65|17\.69|2026-03|escola|coisa qualquer|923/i;

test('hides contacts and coordinates, and keeps amounts', () => {
  for (const [raw, shown] of [
    ['ligar 923 456 789 ou +244 923-456-789', 'ligar […] ou […]'],
    ['x.y@exemplo.org', '[…]'],
    ['estou em -14.6585, 17.6910', 'estou em […], […]'],
    ['pago 10.000 kwanzas, antes 1500', 'pago 10.000 kwanzas, antes 1500'],
    ['seca de 2019-2020', 'seca de 2019-2020'],
    ['perdi 1.500.000 kwanzas e 12 000 000,50 Kz', 'perdi 1.500.000 kwanzas e 12 000 000,50 Kz'],
    ['923456789 - 1500000 de kwanzas', '[…] - 1500000 de kwanzas'],
    // in doubt, hidden
    ['1.500.000', '[…]'], ['2020-2019', '[…]'], ['tel. 2019-2020', 'tel. […]'], ['o número é 9234567 euros', 'o número é […] euros'],
    ['923456789 kz', '[…] kz'], ['923.456.789 kz', '[…] kz'], ['ao 923456789 500 kz', 'ao […] kz'], ['dei 9234567 kz 500', 'dei […] kz 500'],
  ]) assert.equal(hideContacts(raw), shown);
});

test('both requests leave out identification, GPS, accounts, dates and interviewer observations', () => {
  const general = `${projectContext(form, 'quem fica sem água')}\n${surveyData(subs, form).text}`;
  const open = themesInput(why, groupedAnswers(subs, why).answers, projectContext(form));
  for (const text of [general, open]) {
    assert.doesNotMatch(text, PRIVATE);
    assert.match(text, /A água fica longe de casa\. \(20 answers\)/);
    assert.match(text, /Estudo do projecto de água/);
  }
  assert.match(general, /quem fica sem água/);
  assert.match(general, /Rio: 75% \(18\)/);
});

test('the request shown is the request sent, whole and without the key', async (t) => {
  const context = projectContext(form, 'quem fica sem água');
  const requests = [
    [{ task: REPORT_TASK, criteria: REPORT_CRITERIA, schema: REPORT_SCHEMA, input: `${context}\n\n${surveyData(subs, form).text}` },
      ['O projeto', 'O que queres saber', 'Resultados calculados pela página', 'Diferenças entre grupos, calculadas pela página', 'Respostas dos inquiridos (não são da IA)']],
    [{ task: THEMES_TASK, criteria: THEMES_CRITERIA, schema: THEMES_SCHEMA, input: themesInput(why, groupedAnswers(subs, why).answers, context) },
      ['O projeto', 'O que queres saber', 'A pergunta do formulário', 'Respostas dos inquiridos (não são da IA)']],
  ];
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => { calls.push({ url, ...options }); throw new Error('offline'); });
  for (const provider of Object.keys(PROVIDERS)) {
    for (const [request, titles] of requests) {
      await assert.rejects(ask(provider, 'sk-secret', request));
      const call = calls.pop();
      const sent = JSON.parse(call.body);
      // As kept in the browser and read back.
      const shown = JSON.parse(JSON.stringify(describeRequest(provider, request)));
      assert.deepEqual([shown.url, shown.body], [call.url, sent]);
      assert.deepEqual(Object.keys(shown.headers), Object.keys(call.headers));
      assert.doesNotMatch(JSON.stringify(shown), /sk-secret/);
      const parts = requestParts(shown);
      const data = parts.slice(1, -2);
      assert.equal(parts[0].text, sent.system ?? sent.instructions);
      assert.deepEqual(data.map((p) => p.title), titles);
      assert.equal(data.map((p) => p.text).join(''), request.input);
      assert.deepEqual(JSON.parse(parts.at(-2).text), request.schema);
      for (const name of Object.keys(sent)) assert.ok(parts.at(-1).text.includes(`"${name}"`), name);
      assert.ok(!call.body.includes(request.criteria[0]));
    }
  }
});

test('every opinion question is offered, with any number of answers', () => {
  assert.deepEqual(openQuestions(subs, form).map((o) => [o.question.name, o.answers]), [['why', 24]]);
  assert.deepEqual(openQuestions(subs.slice(0, 1), form).map((o) => o.answers), [1]);
  assert.deepEqual(openQuestions([], form), []);
});

test('in group sessions, notes on a topic are answers and the observations of the team are not', () => {
  const fields = [
    ['k2_notes', 'Notas sobre saúde'], ['k3_land_notes', 'Como funciona o acesso à terra?'], ['k4', 'Notes on income'],
    ['notes', 'Notas'], ['z_notes', 'Comentários gerais'], ['n1', 'Notas do facilitador'], ['n2', 'Notas sobre o/a entrevistador/a'], ['n3', 'Mais notas?'], ['n4', 'Nome do soba?'],
  ];
  const text = ([name, label]) => ({ type: 'text', name, label });
  const group = parseForm({ name: 'Grupo focal', content: { survey: [
    { type: 'begin_group', name: 's', label: 'Sessão' }, text(['s_venue', 'Onde foi a reunião do grupo?']), { type: 'end_group' },
    { type: 'begin_group', name: 'p', label: 'Participantes' }, ...fields.map(text), { type: 'end_group' },
    { type: 'begin_group', name: 'x', label: 'Fecho e observações do/a facilitador/a' }, text(['x_next', 'Que temas faltou aprofundar?']), { type: 'end_group' },
  ] } });
  const session = Object.fromEntries(group.questions.map((q) => [q.path, 'Uma frase inventada do grupo']));
  assert.deepEqual(openQuestions([session], group).map((o) => o.question.name), ['k2_notes', 'k3_land_notes', 'k4']);
});

test('figures come from the data, and the ones that do not are marked', () => {
  const { facts } = surveyData(subs, form);
  const ref = [...facts].find(([, f]) => f.tip.endsWith('Rio: 18 de 24'))[0];
  assert.deepEqual(withFigures(`Em [${ref}] dos casos [T1.1].`, facts), ['Em ', facts.get(ref), ' dos casos.']);
  assert.equal(facts.get(ref).text, '75% (18\u00a0de\u00a024)');
  assert.deepEqual(withFigures('[Q99.1] e 80%', facts).map((p) => p.unchecked ?? p), [true, ' e ', true]);
});

test('figures typed by the AI are marked, in digits or in words, unless the form or the answers have them', () => {
  const known = knownTexts(['Nos últimos 12 meses faltou água?', 'Quantos quartos tem a casa?']);
  const marked = (text) => withFigures(text, new Map(), known).filter((p) => p.unchecked).map((p) => p.text);
  for (const [text, ...figures] of [
    ['Três quartos dos agregados e metade das mulheres.', 'Três quartos', 'metade'],
    ['Cerca de 120 agregados, 18 de 24.', '120', '18 de 24'],
    ['Sete em cada dez, vinte e cinco por cento, 80%.', 'Sete em cada dez', 'vinte e cinco por cento', '80%'],
    ['Duas famílias, mil pessoas e quinhentas crianças.', 'Duas', 'mil', 'quinhentas'],
    ['Faltou água durante 12 dias.', '12'],
    ['Nos últimos 12 meses faltou água.'],
    ['A casa tem três quartos e há duas prioridades.'],
    ['Em 2026, na 2.ª fase, a COVID-19 e o 1.º furo.'],
  ]) assert.deepEqual(marked(text), figures, text);
});

test('the AI can cite the number of submissions', () => {
  const { text, facts } = surveyData(subs, form);
  assert.equal(facts.get('N').text, String(subs.length));
  assert.ok(text.includes(`N submissions: ${subs.length}`));
});

test('the report keeps only quotes that exist, and needs findings', () => {
  const data = surveyData(subs, form);
  const r = readReport({ headline: 'h', summary: 's', sample: 'b', findings: [{ title: 't', text: 'x', meaning: 'm', quotes: ['T1.1', '[T9.9]'] }], actions: [{ action: 'a', reason: 'b' }], limits: ['l'] }, data);
  assert.deepEqual(r.findings[0].quotes, [{ text: 'A água fica longe de casa.', n: 20 }]);
  assert.deepEqual(r.actions, [{ action: ['a'], reason: ['b'] }]);
  assert.deepEqual(r.sample, ['b']);
  for (const bad of [null, {}, { findings: [] }, { findings: [null] }]) assert.equal(readReport(bad, data), null);
});

test('themes count answers and drop answer numbers that were never sent', () => {
  const answers = [{ text: 'a', n: 5 }, { text: 'b', n: 2 }];
  const r = readThemes({ summary: 's', meaning: 'm', themes: [{ name: 'X', description: '', answers: [2, 2, 9, 0] }, { name: 'Y', description: 'd', answers: [2, 1] }, { name: 'Z', answers: [7] }] }, answers);
  assert.deepEqual([r.total, ...r.themes.map((t) => [t.name, t.n, t.answers.length])], [7, ['Y', 7, 2], ['X', 2, 1]]);
  for (const bad of [null, {}, { themes: [null] }]) assert.equal(readThemes(bad, answers), null);
});

test('reads both kinds of streamed reply, refusals and cut replies included', () => {
  const sse = (...events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  const end = (stop_reason) => ({ type: 'message_delta', delta: { stop_reason } });
  const delta = (text) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } });
  const a = PROVIDERS.anthropic.read;
  assert.deepEqual(a(sse({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } }, { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, delta('{"a"'), delta(':1}'), end('end_turn'))), { text: '{"a":1}' });
  assert.deepEqual(a(sse(end('refusal'))), { problem: 'refused' });
  assert.deepEqual(a(sse(delta('{'))), { problem: 'cut' });
  assert.deepEqual(a(sse({ type: 'error' })), { problem: 'failed' });
  const o = (type, response) => PROVIDERS.openai.read(sse({ type: 'response.created', response: {} }, { type, response }));
  assert.deepEqual(o('response.completed', { status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'x' }] }] }), { text: 'x' });
  assert.deepEqual(o('response.completed', { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] }), { problem: 'refused' });
  assert.deepEqual(o('response.incomplete', { status: 'incomplete' }), { problem: 'cut' });
});

test('the progress follows the reply as it arrives, from both providers', async () => {
  const steps = async (provider, events, step) => {
    const bytes = new TextEncoder().encode(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
    const seen = [];
    // 7 bytes at a time, so that lines and accented letters arrive in pieces.
    const stream = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
    const body = await readStream(stream, PROVIDERS[provider].written, (text) => { const s = step(text); if (s !== seen.at(-1)) seen.push(s); });
    assert.equal(body, new TextDecoder().decode(bytes));
    return seen;
  };
  const report = JSON.stringify({ sample: 'b', findings: [{ title: 'Água, "title": longe', text: 'x' }, { title: 'b' }], actions: [{ action: 'a' }], limits: ['l'], headline: 'h', summary: 's' }).match(/.{1,5}/g);
  const written = [null, 'A escrever a base da análise', 'A escrever a conclusão 1', 'A escrever a conclusão 2', 'A escrever o que fazer', 'A escrever os cuidados na leitura', 'A escrever o resumo'];
  const block = (index, type) => ({ type: 'content_block_start', index, content_block: { type, text: '' } });
  const claude = (index, parts) => [block(index, 'text'), ...parts.map((text) => ({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } }))];
  const thinking = [block(0, 'thinking'), { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '{"title":' } }];
  assert.deepEqual(await steps('anthropic', [...thinking, ...claude(1, report)], reportStep), written);
  // A fallback model starts the answer again, and so does the count.
  assert.deepEqual(await steps('anthropic', [...claude(0, ['{"findings":[{"title":"a"},{"title":']), ...claude(1, report)], reportStep), ['A escrever a conclusão 2', ...written]);
  assert.deepEqual(await steps('openai', report.map((delta) => ({ type: 'response.output_text.delta', delta })), reportStep), written);
  const themes = JSON.stringify({ themes: [{ name: 'a', answers: [1] }, { name: 'b', answers: [2] }], summary: 's', meaning: 'm' }).match(/.{1,5}/g);
  assert.deepEqual(await steps('openai', themes.map((delta) => ({ type: 'response.output_text.delta', delta })), themesStep), [null, 'A escrever o tema 1', 'A escrever o tema 2', 'A escrever o resumo']);
});

test('only ai.js contacts a provider, OpenAI keeps no copy, and the schemas suit both', () => {
  const dir = new URL('../site/js/', import.meta.url);
  const source = (f) => readFileSync(new URL(f, dir), 'utf8');
  assert.deepEqual(readdirSync(dir).filter((f) => /\bask\(/.test(source(f))).sort(), ['ai.js', 'insights.js']);
  for (const f of ['insights.js', 'open-answers.js', 'report.js', 'sent.js', 'themes.js', 'anonymise.js']) assert.doesNotMatch(source(f), /\bfetch\(/);
  assert.equal(PROVIDERS.openai.body({ task: '', input: '', schema: {} }).store, false);
  const strict = (s) => {
    if (s.type === 'array') strict(s.items);
    if (s.type !== 'object') return;
    assert.equal(s.additionalProperties, false);
    assert.deepEqual(s.required, Object.keys(s.properties));
    Object.values(s.properties).forEach(strict);
  };
  strict(REPORT_SCHEMA);
  strict(THEMES_SCHEMA);
});
