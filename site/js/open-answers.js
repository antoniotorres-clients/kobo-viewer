// The open answers part of "Análise com IA": choose a question, see what the answers say and what it means.
import { $, el, NF } from './charts.js';
import { knownTexts, withFigures } from './figures.js';
import { madeBy, quote, rich } from './insights.js';
import { fingerprint, projectContext, share } from './report.js';
import { sentLink } from './sent.js';
import { groupedAnswers, openQuestions, readThemes, themesInput, themesStep, THEMES_CRITERIA, THEMES_SCHEMA, THEMES_TASK } from './themes.js';
import { tx } from './i18n.js';

const QUOTES = 3;
let tools = null;
let current = { uid: null, form: null, subs: [], list: [] };

const chosen = () => current.list.find((o) => o.question.path === $('#openQuestion').value) ?? null;
const resultName = (question) => `kc.answers.${current.uid}.${question.path}`;
const requestFor = (question, answers) => ({ task: THEMES_TASK, criteria: THEMES_CRITERIA, schema: THEMES_SCHEMA,
  input: themesInput(question, answers, projectContext(current.form, $('#aiFocus').value)) });

const dataOf = (question, answers) => fingerprint(themesInput(question, answers, ''));

export function openRequest() {
  const o = chosen();
  return o && requestFor(o.question, groupedAnswers(current.subs, o.question).answers);
}

export function renderOpenAnswers({ uid, form, subs }) {
  const select = $('#openQuestion');
  const before = current.uid === uid ? select.value : '';
  current = { uid, form, subs, list: openQuestions(subs, form) };
  select.textContent = '';
  for (const { question, answers } of current.list) {
    const option = el('option', null, `${question.label} (${NF.format(answers)})`);
    option.value = question.path;
    select.append(option);
  }
  if (current.list.some((o) => o.question.path === before)) select.value = before;
  $('#openPart').hidden = !current.list.length;
  drawAnswers();
}

function runAnswers() {
  const o = chosen();
  if (!o) return;
  const { answers, left } = groupedAnswers(current.subs, o.question);
  tools.run({ name: resultName(o.question), button: $('#openRun'), error: $('#openError'), draw: drawAnswers,
    request: requestFor(o.question, answers), reading: tx`A IA está a ler as respostas`, step: themesStep,
    read: (reply) => { const r = readThemes(reply, answers); return r && { ...r, count: o.answers, left, data: dataOf(o.question, answers) }; } });
}

export function drawAnswers() {
  const host = $('#openResult');
  const o = chosen();
  const r = o && tools.getResult(resultName(o.question));
  host.textContent = '';
  host.className = r ? 'report' : '';
  if (!r) return;
  const { answers } = groupedAnswers(current.subs, o.question);
  // The page counts the answers; a figure in these texts was typed by the AI.
  const known = knownTexts([current.form.name, ...current.form.notes, o.question.label, ...answers.map((a) => a.text)]);
  const checked = (tag, cls, text) => rich(tag, cls, withFigures(text, new Map(), known));
  const meaning = checked('p', 'meaning', r.meaning);
  meaning.prepend(el('b', null, tx`Para o projeto: `));
  const main = el('div', 'main-message');
  main.append(checked('p', 'lead', r.summary));
  host.append(main, meaning, el('h4', null, tx`O que dizem as respostas`));
  for (const t of r.themes) {
    const box = el('div', 'finding');
    const track = el('div', 'track');
    const bar = el('i');
    bar.style.width = `${(100 * t.n) / r.total}%`;
    track.append(bar);
    const title = checked('h5', null, t.name);
    title.prepend(`${share(t.n, r.total)} · `);
    box.append(title, track, checked('p', null, t.description), ...t.answers.slice(0, QUOTES).map(quote));
    if (t.answers.length > QUOTES) {
      const more = el('details', 'more');
      more.append(el('summary', null, tx`Ver mais ${NF.format(t.answers.length - QUOTES)}`), ...t.answers.slice(QUOTES).map(quote));
      box.append(more);
    }
    host.append(box);
  }
  const note = el('p', 'note');
  note.append(...madeBy(r, o.answers, dataOf(o.question, answers), tx`respostas`), tx` É a IA que escolhe as respostas de cada tema; a página só as conta. Uma resposta pode estar em mais de um tema. Os números a vermelho foram escritos pela IA.` +
    (r.left ? tx` ${NF.format(r.left)} textos diferentes ficaram de fora, por limite de tamanho.` : ''));
  host.append(note, sentLink('answers', r));
}

export function initOpenAnswers(given) {
  tools = given;
  $('#openQuestion').addEventListener('change', () => { $('#openError').hidden = true; drawAnswers(); });
  $('#openRun').addEventListener('click', runAnswers);
}
