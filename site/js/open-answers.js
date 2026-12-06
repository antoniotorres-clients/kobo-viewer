// "Respostas abertas": choose a question, review the masked answers, send them, correct the themes.
// The only module that contacts an AI provider, and only from the send button, after the review.
import { $, el, NF, toast } from './charts.js';
import { countThemes, mergeThemes, moveAnswer, openQuestions, prepareAnswers, PROVIDERS, readThemes, renameTheme } from './themes.js';

const HIDDEN = '[tapado]';
const LOCKED = ['#openProvider', '#openKey', '#openConfirm']; // while a request is running
const view = { uid: null, form: null, subs: [], list: [], draft: null, sending: null };
const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };
const plural = (n, one, many) => `${NF.format(n)} ${n === 1 ? one : many}`;

/* ---------- kept in this browser: API keys and results ---------- */
const keyName = (provider) => `kc.ai.${provider}`;
const getKey = (provider) => safe(() => sessionStorage.getItem(keyName(provider))) || safe(() => localStorage.getItem(keyName(provider))) || '';
function saveKey(provider, key, remember) {
  safe(() => sessionStorage.setItem(keyName(provider), key));
  safe(() => (remember ? localStorage.setItem(keyName(provider), key) : localStorage.removeItem(keyName(provider))));
}
const resultName = (uid, path) => `kc.themes.${uid}.${path}`;
const getResult = (uid, path) => safe(() => JSON.parse(localStorage.getItem(resultName(uid, path))));
function saveResult(uid, path, result) {
  try { localStorage.setItem(resultName(uid, path), JSON.stringify(result)); return true; } catch { toast('O navegador não tem espaço para guardar os temas.'); return false; }
}

const question = () => view.list.find((o) => o.question.path === $('#openQuestion').value)?.question ?? null;

// Returns whether the section has anything to show.
export function renderOpenAnswers(uid, form, subs) {
  const { blocked, list } = openQuestions(subs, form);
  const before = view.uid === uid ? $('#openQuestion').value : '';
  if (view.uid !== uid) $('#openNotes').checked = false;
  // A sync keeps a review in progress: answers that changed meanwhile are left out when counting.
  if (view.uid !== uid) closeReview();
  Object.assign(view, { uid, form, subs, list });
  $('#openPanel').hidden = !!blocked;
  $('#openBlocked').hidden = !blocked;
  $('#openBlocked').textContent = blocked === 'group' ? 'As sessões de grupo ficam de fora da análise com IA: são poucos textos, sobre temas sensíveis, e é mais fácil reconhecer alguém.'
    : 'Ainda há poucas respostas abertas. São precisas pelo menos 20 à mesma pergunta, para não ser fácil reconhecer quem disse o quê.';
  fillQuestions(before);
  return blocked !== 'none';
}

function fillQuestions(before) {
  const select = $('#openQuestion');
  const withNotes = $('#openNotes').checked;
  const shown = view.list.filter((o) => withNotes || !o.notes);
  $('#openNotes').parentElement.hidden = !view.list.some((o) => o.notes);
  select.textContent = '';
  for (const o of shown) {
    const option = el('option', null, `${o.question.label} (${NF.format(o.answers)})`);
    option.value = o.question.path;
    select.append(option);
  }
  if (shown.some((o) => o.question.path === before)) select.value = before;
  $('#openPrepare').disabled = !shown.length;
  drawResult();
}

/* ---------- review: the person sees exactly what will be sent ---------- */
function closeReview() {
  view.sending?.abort();
  view.sending = null;
  view.draft = null;
  for (const id of LOCKED) $(id).disabled = false;
  $('#openReview').hidden = true;
  $('#openList').textContent = '';
  $('#openRequest').textContent = '';
}

const textOf = (a) => a.tokens.map((t) => (t.hidden ? HIDDEN : t.text)).join('');
const included = () => view.draft.answers.filter((a) => !a.out);
const provider = () => PROVIDERS[$('#openProvider').value];

function startReview() {
  const q = question();
  if (!q) return;
  closeReview();
  const prepared = prepareAnswers(view.subs, view.form, q);
  view.draft = { uid: view.uid, path: q.path, question: prepared.question, left: prepared.left,
    answers: prepared.answers.map((a) => ({ sources: a.sources, out: false,
      tokens: a.text.split(/(\[[^\]]*\]|\s+)/u).filter(Boolean).map((text) => ({ text, word: /[\p{L}\p{N}]/u.test(text) && !text.startsWith('['), hidden: false })) })) };
  $('#openList').append(...view.draft.answers.map(reviewRow));
  $('#openSentQuestion').textContent = `Pergunta: ${prepared.question}`;
  $('#openError').hidden = true;
  $('#openReview').hidden = false;
  $('#openList').scrollTop = 0;
  $('#openConfirm').disabled = true;
  showKey();
  changed();
  checkRead();
  $('#openReview').scrollIntoView({ block: 'start' });
}

function reviewRow(answer) {
  const row = el('div', 'ans');
  const text = el('div', 'text');
  for (const token of answer.tokens) {
    if (!token.word) { text.append(token.text.startsWith('[') ? el('mark', null, token.text) : token.text); continue; }
    const b = el('button', null, token.text);
    b.type = 'button';
    b.title = 'Tapar ou destapar esta palavra';
    b.addEventListener('click', () => {
      token.hidden = !token.hidden;
      b.textContent = token.hidden ? HIDDEN : token.text;
      b.classList.toggle('hid', token.hidden);
      changed();
    });
    text.append(b);
  }
  const drop = el('button', 'tvbtn', 'Tirar');
  drop.type = 'button';
  drop.addEventListener('click', () => {
    answer.out = !answer.out;
    row.classList.toggle('out', answer.out);
    drop.textContent = answer.out ? 'Repor' : 'Tirar';
    changed();
  });
  row.append(text, drop);
  return row;
}

// Any change asks for a new confirmation.
function changed() {
  const { draft } = view;
  if (!draft) return;
  const list = included();
  const people = list.reduce((t, a) => t + a.sources.length, 0);
  $('#openConfirm').checked = false;
  $('#openStatus').textContent = `${plural(list.length, 'texto', 'textos')} a enviar, de ${plural(people, 'submissão', 'submissões')} (respostas iguais seguem uma só vez).` +
    (draft.left ? ` Há mais ${NF.format(draft.left)} textos diferentes que ficam de fora desta análise.` : '');
  $('#openRequest').textContent = JSON.stringify(provider().body(draft.question, list.map(textOf)), null, 2);
  $('#openConfirmText').textContent = `Li a lista até ao fim, não reconheço ninguém nela e autorizo o envio para a ${provider().company}.`;
  updateSend();
}

// The confirmation opens only once the whole list has been on screen.
function checkRead() {
  const list = $('#openList');
  if (view.draft && list.clientHeight && list.scrollTop + list.clientHeight >= list.scrollHeight - 8) $('#openConfirm').disabled = false;
}

function updateSend() {
  const ready = !!view.draft && !view.sending && $('#openConfirm').checked && included().length > 0 && !!($('#openKey').value.trim() || getKey($('#openProvider').value));
  $('#openSend').disabled = !ready;
  $('#openSend').textContent = view.sending ? 'A analisar…' : `Enviar para a ${provider().company}`;
  $('#openList').inert = !!view.sending;
  if (view.sending) for (const id of LOCKED) $(id).disabled = true;
}

function showKey() {
  const name = $('#openProvider').value;
  $('#openKey').value = '';
  $('#openKey').placeholder = getKey(name) ? 'Chave guardada neste navegador' : '';
  $('#openRemember').checked = !!safe(() => localStorage.getItem(keyName(name)));
}

/* ---------- send ---------- */
const PROBLEM = {
  refused: 'O fornecedor recusou analisar estes textos. Tire as respostas mais sensíveis ou experimente o outro fornecedor.',
  cut: 'A resposta da IA veio incompleta. Tente de novo ou com menos respostas.',
  unreadable: 'A resposta da IA não trouxe temas utilizáveis. Tente de novo.',
};
function httpProblem(status, message) {
  if (status === 401 || status === 403) return 'O fornecedor não aceitou a chave da API.';
  if (status === 429) return 'O fornecedor recusou por limite de uso ou falta de saldo. Veja a sua conta ou tente mais tarde.';
  return `O fornecedor respondeu com um erro (${status}). ${String(message ?? '').slice(0, 200)}`;
}

async function send() {
  if ($('#openSend').disabled || !view.draft) return;
  const { draft } = view;
  const name = $('#openProvider').value;
  const p = PROVIDERS[name];
  const key = $('#openKey').value.trim() || getKey(name);
  saveKey(name, key, $('#openRemember').checked);
  const sent = included().map((a) => ({ text: textOf(a), sources: a.sources }));
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 5 * 60000);
  view.sending = control;
  $('#openError').hidden = true;
  updateSend();
  let problem = null;
  try {
    const res = await fetch(p.url, { method: 'POST', headers: p.headers(key), body: JSON.stringify(p.body(draft.question, sent.map((a) => a.text))),
      signal: control.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    const reply = await res.json().catch(() => null);
    if (!res.ok) problem = httpProblem(res.status, reply?.error?.message);
    else {
      const read = p.read(reply ?? {});
      const themes = read.problem ? null : readThemes(read.text, sent.length);
      if (!themes) problem = PROBLEM[read.problem || 'unreadable'];
      else if (view.draft === draft) saveResult(draft.uid, draft.path, { provider: p.label, at: new Date().toISOString(), answers: sent, themes });
    }
  } catch {
    problem = control.signal.aborted ? 'A análise demorou demasiado e foi interrompida.' : 'Não foi possível contactar o fornecedor. Verifique a ligação à internet.';
  } finally {
    clearTimeout(timer);
  }
  if (view.draft !== draft) return; // cancelled, or another project was opened
  view.sending = null;
  for (const id of LOCKED) $(id).disabled = false;
  if (problem) {
    $('#openError').textContent = problem;
    $('#openError').hidden = false;
    updateSend();
    return;
  }
  closeReview();
  drawResult();
  $('#openResult').scrollIntoView({ block: 'start' });
}

/* ---------- result: counted from the local data, corrected by the researcher ---------- */
function drawResult() {
  const q = question();
  const host = $('#openResult');
  const result = q && getResult(view.uid, q.path);
  // A correction redraws the themes: the lists that were open stay open.
  const open = new Set([...host.querySelectorAll('details[open]')].map((d) => d.dataset.theme));
  host.textContent = '';
  host.hidden = !result;
  $('#openPrepare').textContent = result ? 'Refazer a análise' : 'Preparar respostas';
  if (!result) return;
  const c = countThemes(result, view.subs, q);
  const edit = (next) => { if (saveResult(view.uid, q.path, next)) drawResult(); };
  host.append(el('h3', null, 'Temas encontrados'),
    el('p', 'muted', `${plural(c.base, 'resposta analisada', 'respostas analisadas')} a ${new Date(result.at).toLocaleDateString('pt-PT')} por ${result.provider}.` +
      (c.uncoded ? ` ${plural(c.uncoded, 'resposta não entrou', 'respostas não entraram')} na análise: tiradas na revisão, novas ou alteradas depois.` : '') +
      ' Uma resposta pode estar em mais de um tema. Refazer a análise substitui estes temas e as suas correções.'));
  for (const t of c.themes) host.append(themeBox(t, c, result, edit));
  if (c.rest.n) host.append(themeBox({ ...c.rest, index: null, name: 'Sem tema', description: '' }, c, result, edit));
  for (const d of host.querySelectorAll('details')) d.open = open.has(d.dataset.theme);
  host.append(el('p', 'note', 'Os temas são uma proposta da IA e podem ter erros: confirme-os nas respostas. Mude o nome clicando nele.'));
}

// A select that acts once and goes back to its title.
function actionSelect(title, options, act) {
  const select = el('select');
  select.setAttribute('aria-label', title);
  for (const [value, label] of [['', title], ...options]) {
    const o = el('option', null, label);
    o.value = value;
    select.append(o);
  }
  select.addEventListener('change', () => act(select.value === 'none' ? null : Number(select.value)));
  return select;
}

function themeBox(theme, c, result, edit) {
  const box = el('div', 'coded');
  const others = result.themes.map((t, i) => [String(i), t.name]).filter((_, i) => i !== theme.index);
  const share = c.base ? (100 * theme.n) / c.base : 0;
  const top = el('div', 'top');
  top.append(el('b', null, `${Math.round(share)}%`));
  if (theme.index === null) top.append(el('strong', null, theme.name));
  else {
    const name = el('input');
    name.value = theme.name;
    name.maxLength = 80;
    name.setAttribute('aria-label', 'Nome do tema');
    name.addEventListener('change', () => edit(renameTheme(result, theme.index, name.value.trim() || theme.name)));
    top.append(name);
    if (others.length) top.append(actionSelect('Juntar a…', others, (to) => edit(mergeThemes(result, theme.index, to))));
  }
  const track = el('div', 'track');
  const bar = el('i');
  bar.style.width = `${share}%`;
  track.append(bar);
  box.append(top, track, el('p', null, `${plural(theme.n, 'resposta', 'respostas')}${theme.description ? ` · ${theme.description}` : ''}`));
  const times = (i) => (c.weight[i] > 1 ? ` (${NF.format(c.weight[i])} vezes)` : '');
  // Most repeated first, then in the random order they were sent.
  const answers = theme.answers.slice().sort((a, b) => c.weight[b] - c.weight[a]);
  if (theme.index !== null) for (const i of answers.slice(0, 3)) {
    const quote = el('blockquote', null, `«${result.answers[i].text}»`);
    quote.append(el('small', null, times(i)));
    box.append(quote);
  }
  const all = el('details', 'more');
  all.dataset.theme = `${result.at} ${theme.name}`;
  all.append(el('summary', null, 'Ver e corrigir as respostas'));
  for (const i of answers) {
    const line = el('div', 'line');
    line.append(el('span', null, result.answers[i].text + times(i)),
      actionSelect('Mudar para…', theme.index === null ? others : [...others, ['none', 'Sem tema']], (to) => edit(moveAnswer(result, i, theme.index, to))));
    all.append(line);
  }
  box.append(all);
  return box;
}

export function initOpenAnswers() {
  for (const [value, p] of Object.entries(PROVIDERS)) {
    const o = el('option', null, p.label);
    o.value = value;
    $('#openProvider').append(o);
  }
  $('#openQuestion').addEventListener('change', () => { closeReview(); drawResult(); });
  $('#openNotes').addEventListener('change', () => { closeReview(); fillQuestions($('#openQuestion').value); });
  $('#openPrepare').addEventListener('click', startReview);
  $('#openList').addEventListener('scroll', checkRead, { passive: true });
  $('#openProvider').addEventListener('change', () => { showKey(); changed(); });
  $('#openKey').addEventListener('input', updateSend);
  $('#openRemember').addEventListener('change', (e) => { if (!e.target.checked) safe(() => localStorage.removeItem(keyName($('#openProvider').value))); });
  $('#openConfirm').addEventListener('change', updateSend);
  $('#openSend').addEventListener('click', send);
  $('#openCancel').addEventListener('click', closeReview);
}
