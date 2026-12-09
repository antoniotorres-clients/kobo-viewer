// "Análise com IA": the provider, key and cost (in the settings), the general analysis, and the open answers (open-answers.js).
// Nothing is sent until one of the two analysis buttons is pressed.
import { $, el, NF, toast } from './charts.js';
import { ask, describeRequest, PROVIDERS } from './ai.js';
import { addCost, BUDGET, CHECKED, costExamples, costOf, showCost, showEuros, totalCost } from './cost.js';
import { closeSettings, openSettings } from './settings.js';
import { fingerprint, projectContext, readReport, reportStep, REPORT_CRITERIA, REPORT_SCHEMA, REPORT_TASK, surveyData } from './report.js';
import { nextShown, sentLink, showNext } from './sent.js';
import { initOpenAnswers, openRequest, renderOpenAnswers } from './open-answers.js';
import { LOCALE, tx } from './i18n.js';

const view = { uid: null, form: null, subs: [], busy: false };
const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };

/* ---------- kept in this browser: provider, API keys, cost, the researcher's question and results ---------- */
const PROVIDER = 'kc.provider';
const SPENT = 'kc.spent';
const keyName = (provider) => `kc.ai.${provider}`;
const getKey = (provider) => safe(() => sessionStorage.getItem(keyName(provider))) || safe(() => localStorage.getItem(keyName(provider))) || '';
const getSaved = (name) => safe(() => JSON.parse(localStorage.getItem(name)));
function save(name, value) {
  try { localStorage.setItem(name, JSON.stringify(value)); return true; } catch { return false; }
}
const results = new Map(); // shown even when the browser has no space to keep them
const getResult = (name) => results.get(name) ?? getSaved(name);
const reportName = (uid) => `kc.report.${uid}`;
const focusName = (uid) => `kc.focus.${uid}`;
const timeName = (provider, button) => `kc.time.${provider}.${button.id}`; // how long the last analysis took, in ms

function showKey() {
  const name = $('#aiProvider').value;
  $('#aiKey').value = '';
  $('#aiKey').placeholder = getKey(name) ? tx`Chave guardada neste navegador` : '';
  $('#aiRemember').checked = !!safe(() => localStorage.getItem(keyName(name)));
  $('#aiUsing').textContent = tx`Fornecedor: ${PROVIDERS[name].label}`;
  for (const steps of document.querySelectorAll('#aiHow [data-provider]')) steps.hidden = steps.dataset.provider !== name;
  showPrices(name);
}

// "Quanto custa": fixed examples at the prices of the chosen provider's model (the same for both today).
function showPrices(name) {
  const { examples, analyses } = costExamples(PROVIDERS[name].model);
  const day = new Date(`${CHECKED}T12:00:00`).toLocaleDateString(LOCALE);
  $('#costIntro').textContent = tx`Por análise, mais ou menos, aos preços de ${day}:`;
  $('#costExamples').replaceChildren(...examples.map(({ text, usd }) => el('li', null, tx`${text}: cerca de ${showCost(usd)}`)));
  $('#costBudget').textContent = tx`Com ${showEuros(BUDGET)} fazes cerca de ${NF.format(analyses)} análises de um inquérito grande.`;
}

// Keeps the key typed in the settings, or the one already there, as "Lembrar" says. Returns whether there is one.
function saveKey() {
  const name = $('#aiProvider').value;
  const key = $('#aiKey').value.trim() || getKey(name);
  if (!key) return false;
  const remember = $('#aiRemember').checked;
  safe(() => sessionStorage.setItem(keyName(name), key));
  safe(() => (remember ? localStorage.setItem(keyName(name), key) : localStorage.removeItem(keyName(name))));
  showKey();
  return true;
}

export function forgetKeys() {
  for (const name of Object.keys(PROVIDERS)) {
    safe(() => sessionStorage.removeItem(keyName(name)));
    safe(() => localStorage.removeItem(keyName(name)));
  }
  showKey();
}

function showSpent() {
  const spent = getSaved(SPENT);
  $('#costProject').textContent = view.uid ? showCost(spent?.projects?.[view.uid] ?? 0) : '–';
  $('#costTotal').textContent = showCost(totalCost(spent));
  const from = spent ? tx`desde ${new Date(spent.since).toLocaleDateString(LOCALE)}` : tx`a contar da próxima análise`;
  $('#costNote').textContent = tx`Estimativa em euros, ${from}, neste navegador. O valor certo está na tua conta do fornecedor.`;
}

const duration = (ms) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
};

// Under the button while an analysis runs: what the AI is doing and for how long. There is no percentage,
// because nobody knows the length of the reply beforehand; the time of the last analysis is the only guide.
function showProgress(button, reading, last) {
  const started = Date.now();
  const box = el('div', 'progress');
  const step = el('b', null, reading);
  const time = el('span');
  step.setAttribute('role', 'status'); // read aloud when the step changes, unlike the clock
  box.append(step, time);
  button.parentElement.after(box);
  const tick = () => { time.textContent = `${duration(Date.now() - started)} · ${last ? tx`a última demorou ${duration(last)}` : tx`pode demorar alguns minutos`}`; };
  tick();
  const clock = setInterval(tick, 1000);
  return {
    say: (text) => { if (step.textContent !== text) step.textContent = text; },
    elapsed: () => Date.now() - started,
    end: () => { clearInterval(clock); box.remove(); },
  };
}

// Asks the provider and keeps the result under `name`, in the survey it was asked for.
async function run({ name, button, error, request, reading, step, read, draw }) {
  if (view.busy) return;
  const provider = $('#aiProvider').value;
  const key = getKey(provider);
  if (!key) {
    openSettings('#aiKey');
    toast(tx`Cola primeiro a chave da API.`);
    return;
  }
  const { uid } = view;
  let cost = null;
  let model = null; // the one that answered, which after a fallback is not the one asked
  const charge = (attempts) => {
    if (!attempts.length) return;
    model = attempts.at(-1).model;
    cost = costOf(attempts, PROVIDERS[provider].model);
    save(SPENT, addCost(getSaved(SPENT), uid, cost, new Date().toISOString()));
    showSpent();
  };
  const label = button.textContent;
  const buttons = [$('#aiRun'), $('#openRun')];
  view.busy = true;
  for (const b of buttons) b.disabled = true;
  button.textContent = tx`A analisar…`;
  error.hidden = true;
  const progress = showProgress(button, reading, getSaved(timeName(provider, button)));
  try {
    const result = read(await ask(provider, key, request, (text) => progress.say(step(text) ?? reading), charge));
    if (!result) throw new Error(tx`A resposta da IA não trouxe uma análise utilizável. Tenta de novo.`);
    const kept = { ...result, provider: PROVIDERS[provider].label, at: new Date().toISOString(), cost, model, sent: describeRequest(provider, request) };
    results.set(name, kept);
    save(timeName(provider, button), progress.elapsed());
    // The request can be long. Without space for it, the analysis is kept alone.
    if (!save(name, kept) && !save(name, { ...kept, sent: undefined })) toast(tx`O navegador não tem espaço para guardar a análise. Fica visível até fechares a página.`);
  } catch (err) {
    if (view.uid === uid) {
      error.textContent = err.message;
      error.hidden = false;
    }
  } finally {
    progress.end();
    view.busy = false;
    for (const b of buttons) b.disabled = false;
    button.textContent = label;
    draw();
  }
}

/* ---------- general analysis ---------- */
const generalRequest = (data) => ({ task: REPORT_TASK, criteria: REPORT_CRITERIA, schema: REPORT_SCHEMA,
  input: `${projectContext(view.form, $('#aiFocus').value)}\n\n${data.text}` });

function runGeneral() {
  const data = surveyData(view.subs, view.form);
  const count = view.subs.length;
  run({ name: reportName(view.uid), button: $('#aiRun'), error: $('#aiError'), draw: drawReport,
    request: generalRequest(data), reading: tx`A IA está a ler os resultados`, step: reportStep,
    read: (reply) => { const r = readReport(reply, data); return r && { ...r, count, data: fingerprint(data.text) }; } });
}

export function rich(tag, cls, parts) {
  const node = el(tag, cls);
  for (const p of parts) {
    if (typeof p === 'string') { node.append(p); continue; }
    const fig = el('span', p.unchecked ? 'fig unchecked' : 'fig', p.text);
    fig.title = p.tip;
    node.append(fig);
  }
  return node;
}

export function quote({ text, n }) {
  const node = el('blockquote', null, tx`«${text}»`);
  if (n > 1) node.append(el('small', null, tx` (${NF.format(n)} respostas)`));
  return node;
}

// now, data: the count and the fingerprint of today's data. Older analyses have no fingerprint.
// Returns the parts of a note. What it cost is not for who reads the PDF report (print.js).
export const madeBy = (r, now, data, unit) => [
  tx`Feita a ${new Date(r.at).toLocaleDateString(LOCALE)} por ${r.provider}, com ${NF.format(r.count)} ${unit}.`,
  el('span', 'noprint', typeof r.cost === 'number' ? tx` Custo estimado: ${showCost(r.cost)}.` : ''),
  now !== r.count ? tx` Há agora ${NF.format(now)}: convém repetir a análise.`
    : r.data && r.data !== data ? tx` Os dados mudaram desde então: convém repetir a análise.` : '',
];

function drawReport() {
  const host = $('#aiReport');
  const r = getResult(reportName(view.uid));
  host.textContent = '';
  host.className = r ? 'report' : '';
  if (!r) return;
  const main = el('div', 'main-message');
  main.append(rich('p', 'headline', r.headline), rich('p', null, r.summary));
  host.append(main);
  if (r.sample?.length) host.append(el('h4', null, tx`Base da análise`), rich('p', null, r.sample)); // not in analyses before 2026-12-07
  host.append(el('h4', null, tx`Principais conclusões`));
  for (const f of r.findings) {
    const box = el('div', 'finding');
    const meaning = rich('p', 'meaning', f.meaning);
    meaning.prepend(el('b', null, tx`Para o projeto: `));
    box.append(rich('h5', null, f.title), rich('p', null, f.text), ...f.quotes.map(quote), meaning);
    host.append(box);
  }
  if (r.actions.length) {
    const list = el('ol');
    for (const a of r.actions) {
      const item = el('li');
      item.append(rich('b', null, a.action), el('br'), rich('span', null, a.reason));
      list.append(item);
    }
    host.append(el('h4', null, tx`O que fazer`), list);
  }
  if (r.limits.length) {
    const list = el('ul');
    list.append(...r.limits.map((l) => rich('li', null, l)));
    host.append(el('h4', null, tx`Cuidados na leitura`), list);
  }
  const note = el('p', 'note');
  note.append(...madeBy(r, view.subs.length, r.data && fingerprint(surveyData(view.subs, view.form).text), tx`submissões`), el('span', 'noprint', tx` Passa o rato num número para ver de onde vem.`),
    tx` Os números a vermelho foram escritos pela IA. A interpretação é da IA e convém confirmá-la antes de decidir.`);
  host.append(note, sentLink('general', r));
}

/* ---------- section ---------- */
// Built when opened, by the code that sends it.
function openNext(kind) {
  const request = kind === 'general' ? generalRequest(surveyData(view.subs, view.form)) : openRequest();
  if (request) showNext(kind, describeRequest($('#aiProvider').value, request));
  else $('#sent').close(); // a sync left no open answers
}

// Returns whether the section has anything to show.
export function renderInsights(uid, form, subs) {
  if (view.uid !== uid) {
    $('#aiFocus').value = getSaved(focusName(uid)) ?? '';
    $('#aiError').hidden = true;
    $('#openError').hidden = true;
  }
  Object.assign(view, { uid, form, subs });
  showSpent();
  if (!subs.length) return false;
  drawReport();
  renderOpenAnswers(view);
  if (nextShown()) openNext(nextShown()); // a sync ended with the request open
  return true;
}

export function initInsights() {
  for (const [value, p] of Object.entries(PROVIDERS)) {
    const o = el('option', null, p.label);
    o.value = value;
    $('#aiProvider').append(o);
  }
  const names = Object.keys(PROVIDERS);
  const used = names.find((name) => name === getSaved(PROVIDER)) ?? names.find(getKey);
  if (used) $('#aiProvider').value = used;
  showKey();
  showSpent();
  $('#aiProvider').addEventListener('change', () => { save(PROVIDER, $('#aiProvider').value); showKey(); });
  $('#aiRemember').addEventListener('change', saveKey);
  $('#aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!saveKey()) { $('#aiKey').focus(); toast(tx`Cola primeiro a chave da API.`); return; }
    closeSettings();
    toast(tx`Chave guardada neste navegador.`);
  });
  $('#settings').addEventListener('close', saveKey); // also keeps a key typed without pressing the button
  $('#aiChange').addEventListener('click', () => openSettings('#aiProvider'));
  $('#aiFocus').addEventListener('change', () => { save(focusName(view.uid), $('#aiFocus').value); });
  $('#aiSent').addEventListener('click', () => openNext('general'));
  $('#openSent').addEventListener('click', () => openNext('answers'));
  $('#aiRun').addEventListener('click', runGeneral);
  initOpenAnswers({ run, getResult });
}
