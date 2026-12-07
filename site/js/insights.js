// "Análise com IA": the provider and key, the general analysis, and the open answers (open-answers.js).
// Nothing is sent until one of the two analysis buttons is pressed.
import { $, el, NF, toast } from './charts.js';
import { ask, PROVIDERS } from './ai.js';
import { projectContext, readReport, REPORT_SCHEMA, REPORT_TASK, surveyData } from './report.js';
import { isGroupSession, OPEN } from './themes.js';
import { drawAnswers, initOpenAnswers, openInput, renderOpenAnswers } from './open-answers.js';

const view = { uid: null, form: null, subs: [], busy: false };
const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };

/* ---------- kept in this browser: API keys, the researcher's question and results ---------- */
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

function showKey() {
  const name = $('#aiProvider').value;
  $('#aiKey').value = '';
  $('#aiKey').placeholder = getKey(name) ? 'Chave guardada neste navegador' : '';
  $('#aiRemember').checked = !!safe(() => localStorage.getItem(keyName(name)));
}

// Asks the provider and keeps the result under `name`, in the project it was asked for.
async function run({ name, button, error, request, read, draw }) {
  if (view.busy) return;
  const provider = $('#aiProvider').value;
  const key = $('#aiKey').value.trim() || getKey(provider);
  if (!key) {
    $('#aiSettings').open = true;
    $('#aiKey').focus();
    toast('Cole primeiro a chave da API.');
    return;
  }
  safe(() => sessionStorage.setItem(keyName(provider), key));
  safe(() => ($('#aiRemember').checked ? localStorage.setItem(keyName(provider), key) : localStorage.removeItem(keyName(provider))));
  const { uid } = view;
  const label = button.textContent;
  const buttons = [$('#aiRun'), $('#openRun')];
  view.busy = true;
  for (const b of buttons) b.disabled = true;
  button.textContent = 'A analisar… pode demorar alguns minutos';
  error.hidden = true;
  try {
    const result = read(await ask(provider, key, request));
    if (!result) throw new Error('A resposta da IA não trouxe uma análise utilizável. Tente de novo.');
    const kept = { ...result, provider: PROVIDERS[provider].label, at: new Date().toISOString() };
    results.set(name, kept);
    $('#aiKey').value = '';
    $('#aiKey').placeholder = getKey($('#aiProvider').value) ? 'Chave guardada neste navegador' : '';
    $('#aiSettings').open = false;
    if (!save(name, kept)) toast('O navegador não tem espaço para guardar a análise. Fica visível até fechar a página.');
  } catch (err) {
    if (view.uid === uid) {
      error.textContent = err.message;
      error.hidden = false;
    }
  } finally {
    view.busy = false;
    for (const b of buttons) b.disabled = false;
    button.textContent = label;
    draw();
  }
}

/* ---------- general analysis ---------- */
const generalInput = (data) => `${projectContext(view.form, $('#aiFocus').value)}\n\n${data.text}`;

function runGeneral() {
  const data = surveyData(view.subs, view.form);
  const count = view.subs.length;
  run({ name: reportName(view.uid), button: $('#aiRun'), error: $('#aiError'), draw: drawReport,
    request: { task: REPORT_TASK, schema: REPORT_SCHEMA, input: generalInput(data) },
    read: (reply) => { const r = readReport(reply, data); return r && { ...r, count }; } });
}

function rich(tag, cls, parts) {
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
  const node = el('blockquote', null, `«${text}»`);
  if (n > 1) node.append(el('small', null, ` (${NF.format(n)} pessoas)`));
  return node;
}

export const madeBy = (r, now, unit) => `Feita a ${new Date(r.at).toLocaleDateString('pt-PT')} por ${r.provider}, com ${NF.format(r.count)} ${unit}.` +
  (now !== r.count ? ` Há agora ${NF.format(now)}: repita a análise para a atualizar.` : '');

function drawReport() {
  const host = $('#aiReport');
  const r = getResult(reportName(view.uid));
  host.textContent = '';
  host.className = r ? 'report' : '';
  if (!r) return;
  const headline = el('p', 'headline');
  headline.append(rich('mark', null, r.headline));
  host.append(headline, rich('p', null, r.summary), el('h4', null, 'Conclusões'));
  for (const f of r.findings) {
    const box = el('div', 'finding');
    const meaning = rich('p', 'meaning', f.meaning);
    meaning.prepend(el('b', null, 'Para o projeto: '));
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
    host.append(el('h4', null, 'O que fazer'), list);
  }
  if (r.limits.length) {
    const list = el('ul');
    list.append(...r.limits.map((l) => rich('li', null, l)));
    host.append(el('h4', null, 'Cuidados na leitura'), list);
  }
  host.append(el('p', 'note', `${madeBy(r, view.subs.length, 'entrevistas')} Passe o rato num número para ver de onde vem; os que estão a vermelho foram escritos pela IA. A interpretação é da IA: confirme-a antes de decidir.`));
}

/* ---------- section ---------- */
function drawSent() {
  if (!$('#aiSent').open || !view.form) return;
  const answers = openInput();
  $('#aiSentText').textContent = `ANALISAR INQUÉRITO\n\n${generalInput(surveyData(view.subs, view.form))}` + (answers ? `\n\n\nANALISAR RESPOSTAS\n\n${answers}` : '');
}

// Returns whether the section has anything to show.
export function renderInsights(uid, form, subs) {
  if (view.uid !== uid) {
    $('#aiFocus').value = getSaved(focusName(uid)) ?? '';
    $('#aiError').hidden = true;
    $('#openError').hidden = true;
  }
  Object.assign(view, { uid, form, subs });
  const group = isGroupSession(form);
  const blocked = group || subs.length < OPEN.minAnswers;
  $('#aiPanel').hidden = blocked;
  $('#aiBlocked').hidden = !blocked;
  $('#aiBlocked').textContent = group ? 'As sessões de grupo ficam de fora da análise com IA.' : `A análise com IA precisa de pelo menos ${OPEN.minAnswers} entrevistas.`;
  if (blocked) return subs.length > 0;
  drawReport();
  renderOpenAnswers(view);
  drawSent();
  return true;
}

export function initInsights() {
  for (const [value, p] of Object.entries(PROVIDERS)) {
    const o = el('option', null, p.label);
    o.value = value;
    $('#aiProvider').append(o);
  }
  const used = Object.keys(PROVIDERS).find(getKey);
  if (used) $('#aiProvider').value = used;
  showKey();
  $('#aiSettings').open = !used;
  $('#aiProvider').addEventListener('change', showKey);
  $('#aiRemember').addEventListener('change', (e) => { if (!e.target.checked) safe(() => localStorage.removeItem(keyName($('#aiProvider').value))); });
  $('#aiFocus').addEventListener('change', () => { save(focusName(view.uid), $('#aiFocus').value); drawSent(); });
  $('#aiSent').addEventListener('toggle', drawSent);
  $('#aiRun').addEventListener('click', runGeneral);
  initOpenAnswers({ run, getResult, changed: () => { drawAnswers(); drawSent(); } });
}
