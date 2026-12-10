// The page in other languages: every text has a translation, and the language never changes the figures, the data sent
// to the AI or what makes a kept analysis say that the data changed. All data is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { EN } from '../site/js/en.js';
import { DEMO_EN } from '../site/js/demo-en.js';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ALL = { ...EN, ...DEMO_EN };

/* ---------- the texts ---------- */
// The same in every language.
const NAMES = new Set(['Kobo Viewer', 'Português', 'English', 'PT', 'EN', 'ISO 8601', 'WGS 84', 'RFC 7946', 'XLSForm', 'KoboToolbox', 'GeoJSON']);
const decode = (s) => s.replace(/&nbsp;/g, '\u00a0').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function pageTexts() {
  const body = read('index.html').replace(/<!--[\s\S]*?-->|<script[\s\S]*?<\/script>|^[\s\S]*?<body/g, '');
  const found = [...body.matchAll(/>([^<>]+)</g), ...body.matchAll(/\s(?:title|aria-label|placeholder)="([^"]+)"/g)].map((m) => decode(m[1]).replace(/[ \t\n]+/g, ' ').trim());
  return found.filter((t) => /\p{L}{2}/u.test(t) && !NAMES.has(t) && !/^https?:/.test(t));
}

// The template that starts at src[i], after its opening backtick: its key, and where it ends.
function template(src, i) {
  let key = '';
  for (let n = 0; src[i] !== '`'; i++) {
    if (src[i] === '\\') { key += src.slice(i, i + 2); i++; } else if (src[i] === '$' && src[i + 1] === '{') {
      key += `{${n++}}`;
      for (i += 2; src[i] !== '}'; i++) i = skip(src, i);
    } else key += src[i];
  }
  return { key: key.replace(/\\u([\da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\(.)/g, '$1'), end: i };
}
// The last position of what starts at src[i], inside a value of a template: a string, a template, braces or one character.
function skip(src, i) {
  if (src[i] === '`') return template(src, i + 1).end;
  if (src[i] === "'" || src[i] === '"') { const q = src[i]; for (i++; src[i] !== q; i++) if (src[i] === '\\') i++; return i; }
  if (src[i] === '{') { for (i++; src[i] !== '}'; i++) i = skip(src, i); }
  return i;
}
const codeTexts = (src) => [...src.matchAll(/\b(?:tx|asData)`/g)].map((m) => template(src, m.index + m[0].length).key.trim());
const files = readdirSync(new URL('../site/js/', import.meta.url)).filter((f) => !['i18n.js', 'en.js', 'demo-en.js'].includes(f));

test('every text of the page and of the code has an English translation, and no translation is left over', () => {
  const page = pageTexts();
  assert.ok(page.length > 200);
  assert.deepEqual(page.filter((t) => !Object.hasOwn(EN, t)), []);
  const used = new Set(page);
  for (const f of files) {
    const keys = codeTexts(read(`js/${f}`));
    keys.forEach((k) => used.add(k));
    assert.deepEqual(keys.filter((k) => !Object.hasOwn(f.startsWith('demo') ? ALL : EN, k)), [], f);
  }
  assert.deepEqual(Object.keys(ALL).filter((k) => !used.has(k)), []);
});

test('no Portuguese text in the code is outside tx``', () => {
  const rules = ['project.js', 'anonymise.js', 'findings.js', 'quality.js', 'crosstab.js', 'figures.js', 'analysis.js']; // words that the rules look for in the forms
  const names = /Ribeira Velha|Cabeço da Moura|Praça da Figueira|Rossio \(estação\)/; // places of the demos, as named in Kobo
  for (const f of files.filter((x) => !rules.includes(x))) {
    const code = read(`js/${f}`).replace(/^\s*\/\/.*$|\s\/\/ .*$|\/\*.*?\*\//gm, '');
    const loose = [...code.matchAll(/'(?:[^'\\\n]|\\.)*'|(?<!tx|asData)`[^`$\n]*`/g)].map((m) => m[0]).filter((t) => /^['`]/.test(t) && /^'[^`]*[ãõçáéíóúâêôà«»][^`]*'$/i.test(t) && !names.test(t));
    assert.deepEqual(loose, [], f);
  }
});

test('a translation has the values and the figures of its original', () => {
  const values = (t) => (t.match(/\{\d+\}/g) ?? []).sort();
  const figures = (t) => (t.replace(/\{\d+\}/g, '').match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(',', '.')).sort();
  // The English sentence needs no ending for the plural; "Uma" and "um" have no digit to compare.
  const fewer = new Set(['{0} no formulário atual nem nas versões guardadas neste navegador, por isso não aparece{1} aqui.']);
  for (const [pt, en] of Object.entries(ALL)) {
    if (!fewer.has(pt)) assert.deepEqual(values(en), values(pt), pt);
    assert.deepEqual(figures(en), figures(pt), pt);
  }
});

/* ---------- the page running in one language ---------- */
// The language is fixed when the modules load, so each one runs in a process of its own.
function run(lang, body) {
  const script = `
    const lang = ${JSON.stringify(lang)};
    Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k) => (k === 'kc.lang' ? lang : null) }, configurable: true });
    const from = (name) => import(${JSON.stringify(new URL('../site/js/', import.meta.url).href)} + name);
    const out = await (async () => { ${body} })();
    console.log(JSON.stringify(out));`;
  return JSON.parse(execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], { encoding: 'utf8' }));
}

test('changing the language changes neither the data sent to the AI nor its fingerprint', () => {
  const body = `
    const { readWithHistory } = await from('history.js');
    const { surveyData, fingerprint, share } = await from('report.js');
    const choices = [['area', 'u', 'Urbana'], ['area', 'r', 'Rural'], ['yn', 'y', 'Sim'], ['yn', 'n', 'Não'], ['place', '1', 'Norte'], ['place', '1', 'Sul'], ['place', '1', 'Oeste'], ['place', '1', 'Leste'], ['place', '2', 'Centro'], ['place', '2', 'Vale']]
      .map(([list_name, name, label]) => ({ list_name, name, label }));
    const pick = (list, name, label) => ({ type: 'select_one ' + list, name, label });
    const now = [pick('area', 'area', 'Tipo de área'), { type: 'begin_group', name: 'home', label: 'Casa' }, pick('yn', 'water', 'Tem água?'), { type: 'end_group' }, pick('place', 'place', 'Onde?'), { type: 'text', name: 'why', label: 'Porquê?' }];
    const old = [...now, pick('yn', 'light', 'Tem luz?')];
    const subs = Array.from({ length: 1200 }, (_, i) => ({ _id: i, area: i % 3 ? 'u' : 'r', 'home/water': i % 3 || i % 20 === 0 ? 'y' : 'n', place: i % 5 ? '1' : '2', ...(i < 9 ? { why: 'A água fica longe de casa' } : {}), ...(i < 12 ? { light: i % 4 ? 'y' : 'n' } : {}) }));
    const { form, subs: all } = readWithHistory([{ name: 'Teste', content: { survey: old, choices } }, { name: 'Teste', content: { survey: now, choices } }], subs);
    const { text, facts } = surveyData(all, form);
    return { text, print: fingerprint(text), shown: [share(123, 5000), share(1, 5000), share(4999, 5000)], difference: facts.get('D1').text };`;
  const [pt, en] = ['pt', 'en'].map((lang) => run(lang, body));
  assert.equal(en.print, pt.print);
  assert.match(pt.text, / ou outra/);
  assert.match(en.text, / or another/);
  assert.match(en.text, /Questions no longer in the form/);
  const same = (text) => text.split('\n').filter((l) => !/ ou | or |já não estão|no longer/.test(l));
  assert.deepEqual(same(en.text), same(pt.text));
  assert.match(en.text, /D1 .*, contra 5,0% em Rural/); // what is sent keeps its format
  assert.match(en.difference, /, against 5\.0% \(20\u00a0of\u00a0400\) in Rural/);
  const plain = (list) => list.map((t) => t.replace(/\s/g, ' '));
  assert.deepEqual(plain(pt.shown), ['123 de 5000 (2,5%)', '1 de 5000 (<0,1%)', '4999 de 5000 (>99,9%)']);
  assert.deepEqual(plain(en.shown), ['123 of 5,000 (2.5%)', '1 of 5,000 (<0.1%)', '4,999 of 5,000 (>99.9%)']);
});

test('the instructions to the AI ask for the language of the page, and keep their Portuguese wording', () => {
  const body = `
    const { describeRequest } = await from('ai.js');
    const { REPORT_TASK } = await from('report.js');
    const { THEMES_TASK } = await from('themes.js');
    return [REPORT_TASK, THEMES_TASK].map((task) => JSON.stringify(describeRequest('anthropic', { task, input: '', schema: {}, criteria: [] })));`;
  const [pt, en] = ['pt', 'en'].map((lang) => run(lang, body));
  for (const t of pt) assert.match(t, /Write in European Portuguese \(pt-PT\), in plain, direct language/);
  for (const t of en) {
    assert.match(t, /Write in British English, whatever the language of the survey, in plain, direct language/);
    assert.doesNotMatch(t, /[ãõçáéíóúâêôà]|Portuguese/i);
  }
  assert.match(pt[0], /is shown as \\"\.\.\. em 74% dos agregados\\"/);
});

test('a figure that the AI types in English is marked, as in Portuguese', async () => {
  const { knownTexts, withFigures } = await import('../site/js/figures.js');
  const marked = (text, known = []) => withFigures(text, new Map(), knownTexts(known)).filter((p) => p.unchecked).map((p) => p.text);
  for (const [text, figures] of [
    ['Twenty-five households have no water.', ['Twenty-five']],
    ['One hundred and twenty people came.', ['One hundred and twenty']],
    ['In three group sessions and two young women.', ['three', 'two']],
    ['Ten per cent, 12 percent and 8.5%.', ['Ten per cent', '12 percent', '8.5%']],
    ['One in three, two out of every five, 9 of 14.', ['One in three', 'two out of every five', '9 of 14']],
    ['Two-thirds agree, a quarter of them and half the village.', ['Two-thirds', 'a quarter', 'half']],
    ['There were 1,234,567 litres.', ['1,234,567']],
    ['It takes half an hour, a third party, one village, the women, in a quarter.', []],
    ['The two villages and the three-day visit on the 3rd, in 2024.', []],
  ]) assert.deepEqual(marked(text), figures, text);
  assert.deepEqual(marked('Over the last 12 months.', ['Nos últimos 12 meses, faltou água?']), []);
  assert.deepEqual(marked('In 12 villages.', ['Nos últimos 12 meses, faltou água?']), ['12']);
});

test('the demo in English has the same study, with replies that cite it and type no figure', () => {
  const body = `
    const { demoSurveys, OPEN } = await from('demo-data.js');
    const { demoReply } = await from('demo-replies.js');
    const { parseForm } = await from('form.js');
    const { projectOverview } = await from('project.js');
    const { qualityChecks } = await from('quality.js');
    const { projectContext, readReport, surveyData } = await from('report.js');
    const { groupedAnswers, openQuestions, readThemes, themesInput } = await from('themes.js');
    const surveys = demoSurveys(Date.parse('2026-12-08T10:00:00Z')).map(({ asset, subs }) => ({ uid: asset.uid, title: asset.name, form: parseForm(asset), subs }));
    const o = projectOverview(surveys);
    return {
      texts: JSON.stringify(surveys),
      study: o.study,
      overview: { surveys: o.surveys.map((s) => [s.kind, s.done, s.people, s.women]), topics: o.topics, places: o.places.list, team: o.team, comparisons: o.comparisons.map((c) => [c.key, c.parts.map((p) => [p.base, p.top.map((t) => t.n)])]) },
      surveys: surveys.map(({ subs, form }) => {
        const data = surveyData(subs, form);
        const report = readReport(demoReply(projectContext(form) + '\\n\\n' + data.text), data);
        const [{ question, answers: n }] = openQuestions(subs, form);
        const { answers } = groupedAnswers(subs, question);
        const themes = readThemes(demoReply(themesInput(question, answers, projectContext(form))), answers);
        return { unchecked: JSON.stringify(report).includes('"unchecked":true'), quotes: report.findings.map((f) => f.quotes.map((q) => q.n)), n, themes: themes.themes.map((t) => t.n).sort(),
          checks: qualityChecks(subs, form).checks.map((c) => [c.key, c.hits.length]) };
      }),
    };`;
  const [pt, en] = ['pt', 'en'].map((lang) => run(lang, body));
  assert.match(en.study, /small dam in Otter Valley/);
  assert.deepEqual(en.overview, pt.overview);
  assert.deepEqual(en.surveys, pt.surveys);
  assert.ok(en.surveys.every((s) => !s.unchecked));
  const left = en.texts.replace(/Foz da Lontra|Cabeço da Moura|Ribeira Velha|Moinho Novo|Penedo Alto|Fonte Seca/g, '').match(/"[^"]*[ãõçáéíóúâêôà][^"]*"/gi);
  assert.equal(left, null);
});
