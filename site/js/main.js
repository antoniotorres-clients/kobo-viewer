// Page wiring: connect, list projects and surveys, sync into the local copy, render the analysis.
// Interface text is written in European Portuguese and translated by i18n.js; code and comments stay English.
import { RELAY_URL, KOBO_SERVER_LABEL } from './config.js';
import { KoboClient, KoboError } from './kobo.js';
import { answersChanged, formNames, latest, mergePull } from './merge.js';
import { parseForm, sectionTitle } from './form.js';
import { readWithHistory } from './history.js';
import { analyse, analyseRepeats, dayOf, figure, percent as pct, words, DATES, NO_ANSWER } from './analysis.js';
import { bySection, keyFindings, FINDINGS } from './findings.js';
import { mapPoints, colourQuestions, colourPoints, pointsGeoJSON } from './geo.js';
import { qualityChecks, LIMITS } from './quality.js';
import { crossQuestions, crosstab, placeQuestion, repeatCrossQuestions, repeatCrosstab, CROSS } from './crosstab.js';
import { createMap } from './map.js';
import { forgetKeys, initInsights, renderInsights } from './insights.js';
import { groupShare, ofBase, part, share } from './report.js';
import { openQuestions } from './themes.js';
import { closeSettings, initSettings, isOn, openSettings } from './settings.js';
import { initNav, readingPlace, returnTo } from './nav.js';
import { openReport, initReport } from './print.js';
import { completeTable, csv, dataSheets, reviewSheet } from './export.js';
import { workbook } from './xlsx.js';
import { enter, leave } from './gate.js';
import { initTour, startTour, tourSeen } from './tour.js';
import * as db from './store.js';
import { claim, classifySurveys, fingerprint, isFirstSync, knownStates, koboState, lastArrival, ownedBy, ownedLocal, projectMembers, surveyTitle } from './projects.js';
import { drawProject, initProjectView, setView, showView } from './project-view.js';
import { initProjectList, showSurveys, showListLoading, markOpen, readySearch } from './project-list.js';
import { $, $$, el, NF, NF1, hbars, columns, pyramid, tableToggle, toast, initTooltip } from './charts.js';
import { LOCALE, translatePage, tx } from './i18n.js';
import { isCountForm, projectKind } from './kind.js';
import { countHero, countScope, drawCounts } from './count-view.js';

const KEYS = { relay: 'kc.relay', token: 'kc.token', project: 'kc.project', known: 'kc.known', owner: 'kc.owner' };
const state = { uid: null, form: null, present: [], unknown: 0, records: [], syncs: [], names: new Set(), remote: null, people: [], busy: false, kind: 'survey' };

/* ---------- settings: token stays in this browser only ---------- */
function safe(fn, fallback = null) { try { return fn(); } catch { return fallback; } }
const getRelay = () => safe(() => localStorage.getItem(KEYS.relay)) || RELAY_URL;
const getToken = () => safe(() => sessionStorage.getItem(KEYS.token)) || safe(() => localStorage.getItem(KEYS.token)) || '';
function saveSettings(relay, token, remember) {
  safe(() => localStorage.setItem(KEYS.relay, relay));
  safe(() => sessionStorage.setItem(KEYS.token, token));
  if (remember) safe(() => localStorage.setItem(KEYS.token, token));
  else safe(() => localStorage.removeItem(KEYS.token));
}
function forgetToken() {
  safe(() => sessionStorage.removeItem(KEYS.token));
  safe(() => localStorage.removeItem(KEYS.token));
}
const client = () => new KoboClient(getRelay(), getToken());

/* ---------- whose local copies are shown: only the current token's (projects.js) ---------- */
let account = { token: null, fp: '' };
async function currentFp() {
  const token = getToken();
  if (account.token !== token) { const fp = await fingerprint(token); account = { token, fp }; }
  return account.fp;
}
const getOwners = () => safe(() => JSON.parse(localStorage.getItem(KEYS.owner) || '{}'), {}) || {};
async function claimSurveys(token, listed) {
  const fp = await fingerprint(token);
  safe(() => localStorage.setItem(KEYS.owner, JSON.stringify(claim(getOwners(), listed.map((a) => a.uid), fp))));
}
async function ownLocal() {
  const fp = await currentFp();
  return fp ? ownedLocal(await db.localSurveys(), getOwners(), fp) : [];
}
const isOwn = async (uid) => ownedBy(getOwners(), uid, await currentFp());
let listedFor = null; // the token whose Kobo list is in state.remote

// After the token is removed or replaced: the open survey closes if the new token does not see it. Nothing is deleted.
function closeSurvey() {
  Object.assign(state, { uid: null, form: null, present: [], unknown: 0, records: [], syncs: [], names: new Set(), people: [], kind: 'survey' });
  safe(() => localStorage.removeItem(KEYS.project));
  render();
}

/* ---------- formatting ---------- */
// pt-PT dates in Intl come out numeric ("6/03"); compose "6 mar." from the month name instead.
const MONTH_UTC = new Intl.DateTimeFormat(LOCALE, { month: 'short', timeZone: 'UTC' });
const MONTH_LOCAL = new Intl.DateTimeFormat(LOCALE, { month: 'short' });
const HHMM = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' });
const fmtShortDay = (d) => { const t = new Date(d + 'T00:00:00Z'); return `${t.getUTCDate()} ${MONTH_UTC.format(t)}`; };
const fmtDay = (d) => (d ? `${fmtShortDay(d)} ${d.slice(0, 4)}` : '–');
const fmtTime = (iso) => { const t = new Date(iso); return `${t.getDate()} ${MONTH_LOCAL.format(t)}, ${HHMM.format(t)}`; };
const plural = (n, one, many) => `${NF.format(n)} ${n === 1 ? one : many}`;

function setStatus(text) { $('#syncText').textContent = text; }
function showError(where, err) {
  const box = $(where);
  box.textContent = err instanceof KoboError || err instanceof Error ? err.message : String(err);
  box.hidden = false;
}
function setBusy(on) {
  state.busy = on;
  // Syncing needs an account, and "this survey" needs an open one: until then the header stays clean.
  const connected = !!(getRelay() && getToken());
  $('#syncBtns').hidden = !connected;
  $('#syncText').hidden = !connected && !state.uid;
  $('#syncBtn').hidden = !state.uid;
  $('#syncBtn').disabled = on;
  $('#syncAllBtn').disabled = on;
  showPending();
}

// The small card in the corner, from the click on "Ligar" until the first sync ends.
function showLoading(text, name = '', part = 0) {
  const box = $('#loading');
  box.querySelector('b').textContent = text;
  box.querySelector('span').textContent = name;
  box.style.setProperty('--part', part);
}

/* ---------- connect and list ---------- */
const getKnown = () => safe(() => JSON.parse(localStorage.getItem(KEYS.known) || '{}'), {}) || {};

async function renderList() {
  let local = [];
  if (state.uid && !(await isOwn(state.uid))) closeSurvey();
  try {
    local = await ownLocal();
    $('#connectBtn').textContent = local.length ? tx`Ligar` : tx`Ligar e sincronizar`; // see firstSync
    const counts = await Promise.all(local.map(async (l) => (await db.getSyncs(l.uid)).at(-1)?.kobo ?? db.countRecords(l.uid))); // as in the open survey
    local = local.map((l, i) => ({ ...l, count: counts[i], countForm: isCountForm(parseForm(l.asset)) }));
  } catch (e) { toast(e.message); }
  const before = getKnown()[state.uid];
  if (state.remote) safe(() => localStorage.setItem(KEYS.known, JSON.stringify(knownStates(state.remote, local, getKnown()))));
  if (state.form && getKnown()[state.uid] !== before) render(); // the open survey was archived or deleted in Kobo
  surveys = classifySurveys(state.remote, local, getKnown());
  showSurveys(surveys, { connected: !!state.remote, open: state.uid });
  renderScope();
  renderProject();
  await updateKind();
}

// The project and the survey. The name in the list is the current one in Kobo; the copy may hold an older name.
let surveys = { active: [], other: [] };
const listedSurvey = () => [...surveys.active, ...surveys.other].find((s) => s.uid === state.uid);
const openTitle = () => listedSurvey() ?? surveyTitle(state.form.name);

// Everything that tells whether the page is about the project or about the open survey.
function renderScope() {
  const open = state.form ? openTitle() : listedSurvey();
  const { project, title } = open ?? {};
  const members = projectSurveys(project?.key);
  if (open && !members.some((s) => s.uid === state.uid)) members.push({ uid: state.uid, title }); // without a project, a draft or deleted
  const counting = state.kind === 'count' && !!state.form;
  const view = showView({ project: project?.name, surveys: counting ? [] : members, open: open ? state.uid : null });
  const inProject = view === 'project';
  markOpen(state.uid, project?.key);
  showPending();
  $('#syncBtn').textContent = inProject ? tx`Sincronizar Projeto` : tx`Sincronizar Inquérito`;
  $('#syncBtn').title = inProject ? tx`Sincroniza todos os inquéritos deste projeto` : tx`Sincroniza o inquérito aberto`;
  if (counting && view !== 'list') {
    countScope();
    $('#syncBtn').textContent = tx`Sincronizar Projeto`;
    $('#syncBtn').title = tx`Sincroniza todos os inquéritos deste projeto`;
    hero(...countHero(project));
    return;
  }
  if (inProject) projectHero(project);
  else if (view === 'list') listHero();
  else if (state.form) surveyHero(project, title);
  else hero(project ? tx`Inquérito do projeto ${project.name}` : tx`Inquérito`, title, [tx`ID no KoboToolbox: ${state.uid}`], '–', tx`submissões`, '');
}

// In the place of the results, while the open survey has no copy in this browser.
function showPending() {
  const listed = state.form ? null : listedSurvey();
  $('#pending').hidden = !listed;
  if (!listed) return;
  $('#pending p').textContent = listed.state === 'draft' ? tx`Este inquérito é um rascunho no KoboToolbox e ainda não recebe respostas.`
    : state.busy || connecting ? tx`A descarregar as respostas. Os resultados aparecem aqui a seguir.`
      : tx`Ainda não há respostas deste inquérito neste computador. Sincroniza no topo da página.`;
}

function listHero() {
  const { active, other } = surveys;
  const projects = new Set(active.map((s) => s.project?.key).filter(Boolean)).size;
  const some = active.length + other.length > 0;
  hero(tx`Projetos e inquéritos`, !some && !state.remote ? tx`Liga a tua conta do KoboToolbox` : projects ? tx`Escolhe um projeto` : tx`Escolhe um inquérito`,
    [tx`Só leitura: esta página nunca altera nem apaga nada no KoboToolbox`, tx`O teu token fica neste navegador`],
    NF.format(projects || active.length), projects ? (projects === 1 ? tx`projeto` : tx`projetos`) : active.length === 1 ? tx`inquérito` : tx`inquéritos`,
    projects ? tx`e ${plural(active.length, tx`inquérito publicado`, tx`inquéritos publicados`)}` : some ? tx`publicados no KoboToolbox` : tx`Aparecem aqui depois de ligares a conta`);
}

function hero(eyebrow, title, meta, num, label, small) {
  $('#heroProject').textContent = eyebrow;
  $('#heroTitle').textContent = title;
  $('#heroMeta').replaceChildren(...meta.filter(Boolean).map((t) => el('span', null, t)));
  $('#heroNum').textContent = num;
  $('#heroLbl').textContent = label;
  $('#heroSub').textContent = small;
}

// Headline: what Kobo held at the last sync. Submissions kept only here are a side note.
function surveyHero(project, title) {
  const { present } = state;
  const missing = state.records.filter((r) => r.missingSince).length;
  const { first, last } = analyse(present, state.form).summary;
  const kstate = getKnown()[state.uid];
  const gone = kstate === 'deleted';
  const stateNote = gone ? tx`Apagado do KoboToolbox · só existe nesta cópia` : kstate === 'archived' ? tx`Arquivado no KoboToolbox` : KOBO_SERVER_LABEL;
  hero(project ? tx`Inquérito do projeto ${project.name}` : tx`Inquérito`, title,
    [tx`ID no KoboToolbox: ${state.uid}`, first ? tx`${fmtDay(first)} a ${fmtDay(last)}` : tx`Ainda sem submissões`, stateNote],
    NF.format(present.length), `${present.length === 1 ? tx`submissão` : tx`submissões`} ${gone ? tx`à data da última sincronização` : tx`no KoboToolbox`}`,
    gone ? tx`o inquérito já não existe no KoboToolbox${missing ? tx` · mais ${plural(missing, tx`guardada`, tx`guardadas`)}, fora da análise` : ''}`
      : tx`à data da última sincronização${missing ? tx` · mais ${plural(missing, tx`guardada`, tx`guardadas`)} só neste computador` : ''}`);
}

let totals = null; // of the project on the page: { key, surveys, submissions, days }
function projectHero({ key, name }) {
  const t = totals?.key === key ? totals : null;
  hero(tx`Projeto`, name, t ? [plural(t.surveys, tx`inquérito`, tx`inquéritos`), t.days ? tx`${fmtDay(t.days.first)} a ${fmtDay(t.days.last)}` : tx`Ainda sem submissões`] : [],
    t ? NF.format(t.submissions) : '–', t?.submissions === 1 ? tx`submissão no projeto` : tx`submissões no projeto`,
    t ? tx`${t.surveys === 1 ? tx`em 1 inquérito` : tx`nos ${NF.format(t.surveys)} inquéritos`}, à data da última sincronização` : '');
}

// The tabs "Projetos" and the project, and the tab of the survey that is already open.
function changeView(view) {
  const place = readingPlace();
  setView(view);
  renderScope();
  showMap();
  returnTo(place && '#overview');
  if (view === 'list') readySearch();
}

function chooseSurvey(uid) {
  if (uid === state.uid && state.form) { changeView('survey'); return refreshProject(); }
  setView('survey');
  return openSurvey(uid);
}

/* ---------- the project of the open survey ---------- */
const projectSurveys = (key = (state.form ? openTitle() : listedSurvey())?.project?.key) => projectMembers(surveys, key);

async function readSurvey(uid) {
  const [versions, records, syncs] = await Promise.all([db.formVersions(uid), db.getRecords(uid), db.getSyncs(uid)]);
  const present = records.filter((r) => !r.missingSince).map(latest);
  const read = versions.length ? readWithHistory(versions.map((v) => v.asset), present) : { form: null, subs: present, unknown: 0 };
  return { versions, records, syncs, ...read };
}

let drawing = 0; // only the last drawing asked for is shown
let drawn = null; // key of the project on the page
async function renderProject() {
  const turn = ++drawing;
  const { project } = state.form ? openTitle() : {};
  if (!project) return;
  if (state.kind === 'count') return renderCounts(turn, project);
  if (drawn !== project.key) { $('#projectView').replaceChildren(el('p', 'muted', tx`A juntar os inquéritos do projeto…`)); $('#projectNote').textContent = ''; drawn = project.key; }
  try {
    const members = projectSurveys();
    const read = await Promise.all(members.map(async (s) => ({ ...s, ...(await readSurvey(s.uid)) })));
    if (turn !== drawing) return;
    const ready = read.filter((s) => s.form);
    if (!ready.length) { $('#projectView').replaceChildren(el('p', 'muted', tx`Ainda não há dados dos inquéritos deste projeto neste computador.`)); return; }
    const absent = read.filter((s) => !s.form).map((s) => tx`«${s.title}»`);
    const old = ready.filter((s) => failures.has(s.uid)).map((s) => tx`«${s.title}»`);
    const oldest = ready.map((s) => s.syncs.at(-1)?.syncedAt).filter(Boolean).sort()[0];
    const { days } = drawProject({ name: project.name, surveys: ready,
      note: `${project.name}: ${plural(ready.length, tx`inquérito`, tx`inquéritos`)}${oldest ? tx`, com dados de ${fmtTime(oldest)}${ready.length > 1 ? tx` ou mais recentes` : ''}` : ''}.`,
      warning: [absent.length && tx`Totais incompletos. Ainda sem dados neste computador: ${absent.join(', ')}.`, old.length && tx`Não foi possível atualizar: ${old.join(', ')}. São usados os dados da última sincronização.`].filter(Boolean).join(' ') });
    totals = { key: project.key, surveys: ready.length, submissions: ready.reduce((n, s) => n + s.subs.length, 0), days };
    renderScope();
  } catch (err) {
    if (turn === drawing) $('#projectView').replaceChildren(el('p', 'pwarn', tx`Não foi possível mostrar a visão geral do projeto. ${err.message}`));
  }
}

/* ---------- count projects (Field Counter): one screen, see count-view.js ---------- */
// The kind of the open survey's project (kind.js). A survey whose form is not a count form decides at once, without
// reading anything else; a count form needs every survey of its project, so the kind stays survey until they are known.
async function kindOfOpen() {
  if (!state.form || !isCountForm(state.form)) return 'survey';
  const listed = listedSurvey();
  if (!listed?.project) return 'survey';
  const { uid, form } = state;
  const forms = await Promise.all(projectSurveys(listed.project.key).map(async (s) => (s.uid === uid ? form : (await readSurvey(s.uid)).form)));
  return projectKind(forms);
}

// After the list of surveys changes: the open project can become a count project, or stop being one.
async function updateKind() {
  if (!state.form) return;
  const { uid } = state;
  const kind = await kindOfOpen();
  if (state.uid !== uid || kind === state.kind) return;
  state.kind = kind;
  render();
}

// The project's count surveys, added up, in the place of the project overview.
async function renderCounts(turn, project) {
  try {
    const read = await Promise.all(projectSurveys().map(async (s) => (s.uid === state.uid ? { ...s, form: state.form, subs: state.present } : { ...s, ...(await readSurvey(s.uid)) })));
    if (turn !== drawing || state.kind !== 'count') return;
    drawCounts({ key: project.key, name: project.name, surveys: read.filter((s) => s.form).map(({ uid, title, form, subs }) => ({ uid, title, form, subs })) });
    renderScope();
  } catch (err) {
    if (turn === drawing) $('#countOverviewBody').replaceChildren(el('p', 'pwarn', tx`Não foi possível mostrar a contagem. ${err.message}`));
  }
}

const FRESH = 5 * 60000; // changing between surveys of one project does not read them all from Kobo each time
const pulledAt = new Map(); // by survey, when this page last synced it
const failures = new Set(); // surveys that the last try could not update
let connecting = false;

// Opening a survey updates every survey of its project, the open one first, so that the totals belong together.
// asked: by the button, so it also reads what is fresh and always says how it went.
async function refreshProject(asked = false) {
  const { uid } = state;
  if (!uid || state.busy || connecting || !getRelay() || !getToken()) return; // connect() calls it again
  const members = projectSurveys().filter((s) => s.state !== 'deleted').map((s) => s.uid);
  const targets = [uid, ...members.filter((m) => m !== uid)].filter((m) => !['deleted', 'draft'].includes(getKnown()[m]) && (asked || !(Date.now() - pulledAt.get(m) < FRESH)));
  if (!targets.length) return;
  setBusy(true);
  const total = { new: 0, edited: 0, missing: 0 };
  const errors = new Set();
  try {
    const kc = client();
    for (const [i, target] of targets.entries()) {
      try {
        const { counts } = await syncSurvey(kc, target, targets.length > 1 ? tx`${i + 1} de ${targets.length}: ` : '');
        for (const k of Object.keys(total)) total[k] += counts[k];
      } catch (err) {
        if (err.status !== 404) errors.add(err.message);
        else { markDeleted(target); if (target === uid) toast(GONE); }
      }
      if (target === state.uid) { await reloadCurrent(); render(); }
    }
    if (errors.size) toast(tx`Não foi possível atualizar tudo. ${[...errors].join(' ')}`);
    else if (asked || total.new || total.edited || total.missing) toast(syncedText(tx`Sincronizado`, total));
  } catch (err) {
    toast(err.message);
  } finally {
    setBusy(false);
  }
  render();
  await renderList();
  if (state.uid !== uid) await refreshProject(); // another survey was opened meanwhile
}

const GONE = tx`Este inquérito já não existe no KoboToolbox. A cópia local continua guardada e pode ser exportada.`;
const syncedText = (head, c) => tx`${head}: ${c.new} novas, ${c.edited} alteradas, ${c.missing} deixaram de estar no KoboToolbox. Nada foi apagado.`;

function markDeleted(uid) {
  const known = getKnown();
  known[uid] = 'deleted';
  if (state.remote) state.remote = state.remote.filter((a) => a.uid !== uid);
  safe(() => localStorage.setItem(KEYS.known, JSON.stringify(known)));
}

const syncable = (a) => a.has_deployment === true || a.deployment_status === 'deployed' || a.deployment_status === 'archived';

// Runs from the form in the settings, and by itself when the page opens with a saved token.
async function connect(e) {
  e?.preventDefault();
  $('#connectError').hidden = true;
  $('#projectsError').hidden = true;
  const relay = $('#relay').value.trim();
  const token = $('#token').value.trim() || getToken();
  saveSettings(relay, token, $('#remember').checked);
  if (token !== listedFor) { state.remote = null; listedFor = null; } // never one account's list under another token
  $('#token').value = '';
  $('#token').placeholder = token ? tx`Token guardado neste navegador` : '';
  setBusy(state.busy);
  showListLoading();
  if (e) {
    closeSettings();
    showLoading(tx`A ligar ao KoboToolbox…`, tx`A ler a lista de inquéritos`);
    $('#loading').hidden = false;
  }
  let connected = false;
  connecting = true;
  try {
    const listed = await client().listAssets();
    if (getToken() === token) await claimSurveys(token, listed);
    if (getToken() === token) { // unless it was removed or replaced meanwhile
      state.remote = listed;
      listedFor = token;
      connected = true;
    }
  } catch (err) {
    showError('#connectError', err);
    showError('#projectsError', err);
    if (e) openSettings('#token'); // the error shows under the form
    else if (document.body.dataset.view !== 'list') toast(err.message); // the other place is out of sight
  }
  await renderList();
  connecting = false;
  if (e && connected) await firstSync();
  if (!queue.length) $('#loading').hidden = true;
  await refreshProject();
}

// Connecting an account for the first time brings its answers too, and opens the survey when there is only one.
async function firstSync() {
  const local = await ownLocal().catch(() => null);
  if (!local || !state.remote || state.busy || !isFirstSync(state.remote.filter(syncable), local)) return;
  await syncAll();
  const active = (state.remote || []).filter((a) => koboState(a) === 'deployed');
  if (active.length === 1 && !state.uid) await chooseSurvey(active[0].uid);
}

function disconnect() {
  forgetToken();
  state.remote = null;
  listedFor = null;
  $('#token').value = '';
  $('#token').placeholder = '';
  $('#remember').checked = false;
  $('#connectError').hidden = true;
  $('#projectsError').hidden = true;
  setBusy(state.busy);
  renderList();
}

/* ---------- open, sync, render ---------- */

// Reads the local copy. `present` is what Kobo held at the last sync, read with the current form.
async function loadSurvey(uid) {
  const { versions, records, syncs, form, subs, unknown } = await readSurvey(uid);
  if (state.uid !== uid) return; // another survey was opened meanwhile
  Object.assign(state, { records, syncs, names: formNames(versions.map((v) => v.asset)), form, present: subs, unknown });
  const kind = await kindOfOpen();
  if (state.uid === uid) state.kind = kind;
}

async function openSurvey(uid, atStart = false) {
  const place = readingPlace(); // changing survey keeps the section: from one map to the other
  Object.assign(state, { uid, form: null, present: [], unknown: 0, records: [], syncs: [], kind: 'survey' }); // never one survey's data under another's name
  safe(() => localStorage.setItem(KEYS.project, uid));
  setBusy(state.busy);
  try {
    await loadSurvey(uid);
  } catch (err) { toast(err.message); }
  if (state.uid !== uid) return; // another survey was opened meanwhile
  render();
  if (atStart) window.scrollTo(0, 0);
  else returnTo(place);
  await refreshProject();
}

// The name of a project in the list. The page always has an open survey: the same one, if it is of this project.
async function openProject(key) {
  if (state.form && openTitle().project?.key === key) { changeView('project'); await refreshProject(); return; }
  const members = projectSurveys(key);
  const target = members.find((s) => s.hasLocal) ?? members[0];
  if (!target) { toast(tx`Este projeto ainda não tem inquéritos publicados.`); return; }
  setView('project');
  await openSurvey(target.uid);
}

// Pulls one survey into the local copy. Only adds and updates; never deletes.
async function pullSurvey(kc, uid, label = '', onPull = () => {}) {
  const syncedAt = new Date().toISOString();
  setStatus(tx`${label}A ler o formulário…`);
  const asset = await kc.getAsset(uid);
  await db.saveForm(asset, syncedAt);
  setStatus(tx`${label}A descarregar submissões…`);
  const pulled = await kc.pullAll(uid, (got, total) => {
    setStatus(tx`${label}A descarregar submissões… ${NF.format(got)} de ${NF.format(total)}`);
    onPull(total ? got / total : 1);
  });
  // Keep the survey list in step with what was just read, without another request.
  const listed = state.remote?.find((a) => a.uid === uid);
  if (listed) Object.assign(listed, { deployment__submission_count: pulled.length, deployment__last_submission_time: lastArrival(pulled) });
  const existing = await db.getRecords(uid);
  const names = formNames([asset, ...(await db.formVersions(uid)).map((v) => v.asset)]);
  const { changed, counts } = mergePull(existing, pulled, uid, syncedAt, names);
  await db.putRecords(changed);
  await db.addSync({ assetUid: uid, syncedAt, counts, kobo: pulled.length });
  return { asset, counts };
}

// Remembers how it went, for the overview of the project.
async function syncSurvey(kc, uid, ...rest) {
  try {
    const result = await pullSurvey(kc, uid, ...rest);
    failures.delete(uid);
    pulledAt.set(uid, Date.now());
    return result;
  } catch (err) {
    failures.add(uid);
    throw err;
  }
}

async function reloadCurrent() {
  if (!state.uid) return;
  await loadSurvey(state.uid);
}

async function sync() {
  if (!state.uid || state.busy) return;
  if (getKnown()[state.uid] === 'draft') { toast(tx`Este inquérito é um rascunho no KoboToolbox e ainda não recebe respostas.`); return; } // Kobo answers 404, as if it were deleted
  const { uid } = state; // another survey can be opened while this one syncs
  setBusy(true);
  try {
    const { counts } = await syncSurvey(client(), uid);
    await reloadCurrent();
    render();
    renderList();
    toast(syncedText(tx`Sincronizado`, counts));
  } catch (err) {
    setStatus(tx`A sincronização falhou. A cópia local ficou como estava.`);
    if (err.status === 404) {
      markDeleted(uid);
      toast(GONE);
      render();
      renderList();
    } else toast(err.message);
  } finally {
    setBusy(false);
  }
  if (state.uid !== uid) await refreshProject();
}

// Still to sync in syncAll. A survey opened meanwhile goes next, then the others of its project, and each shows as
// soon as it arrives: with hundreds of surveys, the chosen project does not wait for the rest.
let queue = [];
async function syncAll() {
  if (state.busy) return;
  setBusy(true);
  const kc = client();
  const failed = [];
  const total = { new: 0, edited: 0, missing: 0 };
  let done = 0;
  try {
    const listed = await kc.listAssets();
    if (getToken() !== kc.token) return; // the token was removed or replaced meanwhile
    await claimSurveys(kc.token, listed);
    state.remote = listed;
    listedFor = kc.token;
    const targets = state.remote.filter(syncable);
    if (!targets.length) { toast(tx`Não há inquéritos publicados para sincronizar.`); return; }
    queue = targets;
    for (let i = 1; queue.length; i++) {
      const members = new Set(projectSurveys().map((s) => s.uid));
      const a = queue.find((t) => t.uid === state.uid) || queue.find((t) => members.has(t.uid)) || queue[0];
      const tell = (part) => showLoading(tx`A sincronizar ${i} de ${targets.length}`, a.name, (i - 1 + part) / targets.length);
      tell(0);
      try {
        const { counts } = await syncSurvey(kc, a.uid, tx`${i} de ${targets.length} · ${a.name}: `, tell);
        total.new += counts.new; total.edited += counts.edited; total.missing += counts.missing;
        done++;
        if (a.uid === state.uid && !state.form) { await reloadCurrent(); render(); } else if (projectSurveys().some((s) => s.uid === a.uid)) renderProject();
      } catch (err) {
        failed.push(`${a.name} (${err.message})`);
      }
      queue = queue.filter((t) => t !== a);
    }
    await reloadCurrent();
    render();
    if (!state.uid) setStatus(tx`Tudo sincronizado ${fmtTime(new Date().toISOString())}`);
    renderList();
    const head = syncedText(plural(done, tx`inquérito sincronizado`, tx`inquéritos sincronizados`), total);
    toast(failed.length ? tx`${head} Falharam: ${failed.join('; ')}` : head);
  } catch (err) {
    setStatus(tx`A sincronização falhou. As cópias locais ficaram como estavam.`);
    toast(err.message);
  } finally {
    queue = [];
    $('#loading').hidden = true;
    setBusy(false);
  }
}

function render() {
  const has = !!(state.uid && state.form);
  document.body.dataset.kind = has ? state.kind : 'survey';
  $$('.count-data').forEach((s) => { s.hidden = !has || state.kind !== 'count'; });
  $$('.needs-data').forEach((s) => { s.hidden = !has; });
  $$('nav.areas a.needs-data').forEach((a) => { a.hidden = !has; });
  const last = state.syncs[state.syncs.length - 1];
  if (!queue.length) setStatus(last ? tx`Última sincronização ${fmtTime(last.syncedAt)}` : tx`Ainda não sincronizado`);
  if (!has) { renderScope(); closeMap(); return; }

  const { present } = state;
  const missing = state.records.filter((r) => r.missingSince).length;
  const a = analyse(present, state.form);
  const s = a.summary;
  state.people = s.perPerson.map((p) => p.who);
  if (state.kind === 'count') { // a Field Counter project: its own screen, then the sections both kinds share
    renderScope();
    renderProject();
    closeMap();
    renderQuality(present, checkQuality(present));
    renderCopy(missing);
    return;
  }

  renderScope();
  renderProject();

  const quality = checkQuality(present);
  renderKpis(s, a);
  renderFindings(keyFindings(present, state.form, a.items), quality.flagged, present.length);
  renderCollection(s);
  renderQuestions(a, present.length);
  renderRepeats(analyseRepeats(present, state.form));
  renderCross(present);
  showSection('ai', renderInsights(state.uid, state.form, present));
  renderMap(mapPoints(present, state.form));
  renderQuality(present, quality);
  renderCopy(missing);
}

function renderKpis(s, a) {
  const host = $('#kpis');
  host.textContent = '';
  const tiles = [
    [tx`Submissões`, NF.format(s.count), getKnown()[state.uid] === 'deleted' ? tx`à última sincronização` : tx`no KoboToolbox, à última sincronização`],
    [tx`Período de recolha`, s.first ? NF.format(s.perDay.length) : '–', s.first ? tx`dias, de ${fmtShortDay(s.first)} a ${fmtShortDay(s.last)}` : ''],
    [tx`Dia com mais recolha`, s.perDay.length ? NF.format(s.perDay.reduce((m, d) => Math.max(m, d.n), 0)) : '–', tx`submissões num só dia${s.refusals ? tx`, sem recusas` : ''}`],
    [tx`Contas de envio`, s.perPerson.length ? NF.format(s.perPerson.length) : '–', s.perPerson.length ? tx`contas do KoboToolbox que enviaram dados` : tx`submissões anónimas`],
    [tx`Duração mediana`, s.medianDuration !== null ? NF.format(Math.round(s.medianDuration)) : '–', s.medianDuration !== null ? tx`minutos, do início ao fim do formulário${s.refusals ? tx`, sem recusas` : ''}` : tx`o formulário não regista início e fim`],
  ];
  for (const [l, v, d] of tiles) {
    const k = el('div', 'kpi');
    k.append(el('div', 'l', l), el('div', 'v', v), el('div', 'd', d));
    host.append(k);
  }
  const note = $('#analysisNote');
  note.textContent = tx`${plural(a.items.length, tx`pergunta analisada`, tx`perguntas analisadas`)} automaticamente.` +
    (a.skippedRepeats ? tx` As perguntas em grupos repetidos (${NF.format(a.skippedRepeats)}) têm secção própria.` : '');
}

/* ---------- key results: sentences first, then a short summary of each section ---------- */
// A part wrapped in an array is shown in bold. Everything is inserted as text, never as markup.
function sentence(parts, small) {
  const li = el('li');
  const body = el('div');
  for (const p of parts) body.append(Array.isArray(p) ? el('b', null, p[0]) : p);
  if (small) body.append(el('small', null, small));
  li.append(body);
  return li;
}

function renderFindings(f, flagged, total) {
  const host = $('#findings');
  host.textContent = '';
  if (!total) { host.append(el('p', 'muted', tx`Os resultados aparecem aqui depois da primeira submissão.`)); return; }
  const list = el('ul', 'flist');
  if (f.people) {
    const p = f.people;
    const parts = [[plural(p.count, tx`pessoa registada`, tx`pessoas registadas`)], tx` em ${plural(p.withRows, tx`submissão`, tx`submissões`)}, em média `, [NF1.format(p.count / p.withRows)], tx` por submissão.`];
    if (p.sexed) parts.push(' ', [share(p.female, p.sexed)], tx` são do sexo feminino.`);
    if (p.aged) parts.push(' ', [share(p.minors, p.aged)], tx` têm menos de 18 anos.`);
    list.append(sentence(parts));
  }
  for (const d of f.differences.list) {
    list.append(sentence([`${d.question.label.replace(/:$/, '')} `, [tx`«${d.answer}»`], ': ', [groupShare(d.high)], tx`, contra `, [groupShare(d.low)], '.'],
      tx`Comparação por «${d.group.label}»${d.groups > 2 ? tx`, grupos com a maior e a menor percentagem` : ''}`));
  }
  for (const r of f.answers) list.append(answerSentence(r, total));
  if (!f.people && !f.differences.list.length && !f.answers.length) list.append(nothingToSum());
  const alerts = sentence(flagged ? [[`${ofBase(flagged, total)} ${total === 1 ? tx`submissão` : tx`submissões`} (${part(flagged, total)})`], tx` ${flagged === 1 ? tx`tem` : tx`têm`} alertas de qualidade para rever antes da análise final. `] : [tx`Nenhuma submissão tem alertas de qualidade. `]);
  const link = el('a', 'noprint', tx`Ver qualidade dos dados`);
  link.href = '#quality';
  alerts.firstChild.append(link);
  list.append(alerts);
  host.append(list);

  const themes = el('div', 'themes');
  for (const t of f.themes) themes.append(themeRow(t, f.themes.length));
  host.append(themes);
  const notes = [];
  if (f.themes.some((t) => t.results.length)) notes.push(tx`Em cada tema aparecem até ${FINDINGS.perTheme} perguntas, com a resposta mais dada. São as de resposta mais clara entre as feitas a quase toda a gente, e não necessariamente as mais importantes para o estudo.`);
  if (f.differences.list.length) notes.push(tx`As diferenças entre grupos dificilmente se devem só ao acaso (qui-quadrado, com correção por se testarem muitas).`);
  if (notes.length) host.append(el('p', 'note', notes.join(' ')));
}

// "Como conseguem a água que usam? «Pagam a alguém»: 9 de 12 submissões (75%)." The base is named when some left it blank.
function answerSentence(r, total) {
  const label = r.question.label.replace(/:$/, '');
  const who = `${r.base === 1 ? tx`submissão` : tx`submissões`}${r.base < total ? tx` com resposta` : ''}`;
  if (r.stats) {
    const { n, median, q1, q3, decimals } = r.stats;
    return sentence([`${label} `, [figure(median, decimals)], n > 1 ? tx` é o valor do meio (mediana).` : '.'],
      `${n > 3 ? tx`Metade das respostas está entre ${figure(q1, decimals)} e ${figure(q3, decimals)} · ` : ''}${NF.format(n)} ${who}`);
  }
  const tie = r.tied.length > 1;
  const details = [];
  if (r.next.length === 1 || r.next.length === 2) details.push(tx`A seguir: ${r.next.map((x) => tx`«${x.label}»`).join(tx` e `)}, ${share(r.next[0].n, r.base)}${r.next.length > 1 ? tx` cada` : ''}`);
  if (r.multiple) details.push(tx`resposta múltipla`);
  const small = details.join(' · ');
  return sentence([`${label} `, [tie ? topAnswers(r) : tx`«${r.top.label}»`], ': ', [ofBase(r.top.n, r.base)], ` ${who} `, [`(${part(r.top.n, r.base)})`], `${tie ? tx`, cada resposta` : ''}.`],
    small && small[0].toUpperCase() + small.slice(1));
}

function nothingToSum() {
  const li = sentence([tx`Não há perguntas de escolha ou numéricas com respostas para resumir aqui. `]);
  if (!openQuestions(state.present, state.form).length) return li;
  const link = el('a', 'noprint', tx`Resumir as respostas abertas com IA`);
  link.href = '#ai';
  li.firstChild.append(link);
  return li;
}

// Answers given equally often are all named, so that none looks like the winner.
function topAnswers({ top, tied }) {
  if (tied.length === 1) return top.label;
  return tx`Empate: ${tied.slice(0, 3).map((r) => tx`«${r.label}»`).join(', ')}${tied.length > 3 ? tx` e mais ${tied.length - 3}` : ''}`;
}

function themeRow(t, themes) {
  const row = el('div', 'theme');
  const head = el('h4');
  const name = el('button', null, themeTitle(t.section, themes));
  name.type = 'button';
  name.addEventListener('click', () => showTheme(t.section));
  head.append(name);
  const body = el('div');
  for (const r of t.results) {
    const line = el('div', 'res');
    const ask = el('span', null, r.question.label);
    ask.title = r.question.label;
    line.append(ask, el('strong', null, topAnswers(r)), el('b', null, share(r.top.n, r.base)));
    body.append(line);
  }
  if (!t.results.length) body.append(el('p', 'muted', plural(t.questions, tx`pergunta`, tx`perguntas`)));
  row.append(head, body);
  return row;
}

// The account that sent a submission, or a number in its place in presentation mode.
const person = (who) => (isOn('presentation') ? tx`Conta ${state.people.indexOf(who) + 1}` : who);

// A longer study is drawn by month: one column per day would not fit.
const MAX_DAYS = 400;
function byMonth(perDay) {
  const months = new Map();
  for (const { day, n } of perDay) months.set(day.slice(0, 7), (months.get(day.slice(0, 7)) || 0) + n);
  return [...months].map(([m, n]) => { const label = `${MONTH_UTC.format(new Date(`${m}-01T00:00:00Z`))} ${m.slice(0, 4)}`; return { label, full: label, n }; });
}

function dailyChart(s) {
  const monthly = s.perDay.length > MAX_DAYS;
  const bars = monthly ? byMonth(s.perDay) : s.perDay.map((d) => ({ label: fmtShortDay(d.day), full: fmtDay(d.day), n: d.n }));
  const basis = s.dayBasis === 'interview' ? tx`pela data de recolha` : tx`pela data de receção`;
  const left = [s.refusals && plural(s.refusals, tx`recusa`, tx`recusas`), s.oddDates && tx`${NF.format(s.oddDates)} com data improvável`].filter(Boolean);
  return { bars, head: monthly ? tx`Mês` : tx`Dia`, title: monthly ? tx`Submissões por mês` : tx`Submissões por dia`,
    note: !s.count ? tx`Ainda sem submissões` : (s.first ? tx`${fmtDay(s.first)} a ${fmtDay(s.last)}, ${basis}` : tx`Sem datas`) + (left.length ? tx` · não contam ${left.join(tx` e `)}` : '') };
}

function renderCollection(s) {
  const { bars, head, title, note } = dailyChart(s);
  columns($('#daily'), bars.map((b) => ({ label: b.label, value: b.n, tip: [{ v: plural(b.n, tx`submissão`, tx`submissões`), l: b.full }] })), 200);
  $('#dailyTitle').textContent = title;
  $('#dailySub').textContent = note;
  tables.daily = () => ({ head: [head, tx`Submissões`], rows: bars.map((b) => [b.full, NF.format(b.n)]) });
  const people = $('#people');
  if (!s.perPerson.length) { people.textContent = ''; people.append(el('p', 'muted', tx`As submissões foram enviadas sem nome de conta do KoboToolbox.`)); return; }
  hbars(people, s.perPerson.map((p) => ({ label: person(p.who), value: p.n, display: share(p.n, s.count), tip: [{ v: plural(p.n, tx`submissão`, tx`submissões`), l: person(p.who) }] })));
}

/* ---------- questions: closed by section, because a form can have a hundred ---------- */
const questionList = { uid: null, groups: [], searching: false };
const themeTitle = (section, themes) => section?.label ?? (themes > 1 ? tx`Outras perguntas` : tx`Todas as perguntas`);

function renderQuestions(a, n) {
  const host = $('#qgroups');
  const same = questionList.uid === state.uid;
  const open = new Set(same ? questionList.groups.filter((g) => (questionList.searching ? g.wasOpen : g.box.open)).map((g) => g.title) : []);
  if (!same) $('#qsearch').value = '';
  host.textContent = '';
  const sections = bySection(a.items, state.form);
  questionList.uid = state.uid;
  questionList.searching = false;
  questionList.groups = [...sections].map(([section, items]) => {
    const title = themeTitle(section, sections.size);
    const box = el('details', 'qgroup');
    box.open = open.has(title);
    const count = el('span');
    const head = el('summary');
    head.append(el('b', null, title), count);
    const grid = el('div', 'qgrid');
    questionCards(grid, items, n, SUBMISSIONS);
    box.append(head, grid);
    box.addEventListener('toggle', labelToggle);
    host.append(box);
    return { section, title, box, count, wasOpen: box.open, cards: items.map((item, i) => ({ question: item.question, node: grid.children[i] })) };
  });
  $('#qbar').hidden = !a.items.length;
  $('#questionsNote').textContent = a.items.length
    ? tx`${plural(a.items.length, tx`pergunta`, tx`perguntas`)} de escolha ou numéricas${sections.size > 1 ? tx`, em ${NF.format(sections.size)} temas` : ''}. Estão fechadas para poupar espaço: abre um tema, mostra todas ou pesquisa.`
    : tx`Este formulário não tem perguntas de escolha ou numéricas para analisar.`;
  if (state.unknown) $('#questionsNote').textContent += tx` ${plural(state.unknown, tx`campo com respostas não está`, tx`campos com respostas não estão`)} no formulário atual nem nas versões guardadas neste navegador, por isso não aparece${state.unknown > 1 ? 'm' : ''} aqui.`;
  searchQuestions();
}

function labelToggle() {
  const shown = questionList.groups.filter((g) => !g.box.hidden);
  const total = shown.reduce((t, g) => t + g.cards.filter((c) => !c.node.hidden).length, 0);
  const allOpen = shown.length > 0 && shown.every((g) => g.box.open);
  $('#qtoggle').textContent = allOpen ? tx`Fechar todas` : tx`Mostrar todas (${NF.format(total)})`;
  $('#qtoggle').disabled = !shown.length;
}

function toggleQuestions() {
  const shown = questionList.groups.filter((g) => !g.box.hidden);
  const open = !shown.every((g) => g.box.open);
  for (const g of shown) g.box.open = open;
  labelToggle();
}

// Every word typed must appear in the question, ignoring case and accents.
function searchQuestions() {
  const typed = words($('#qsearch').value).filter(Boolean);
  const matches = (q) => { const text = words(q.label).join(' '); return typed.every((w) => text.includes(w)); };
  const searching = typed.length > 0;
  let found = 0;
  for (const g of questionList.groups) {
    if (searching && !questionList.searching) g.wasOpen = g.box.open;
    let hits = 0;
    for (const c of g.cards) { c.node.hidden = !matches(c.question); if (!c.node.hidden) hits++; }
    found += hits;
    g.box.hidden = !hits;
    if (searching) g.box.open = hits > 0;
    else if (questionList.searching) g.box.open = g.wasOpen;
    g.count.textContent = searching ? tx`${NF.format(hits)} de ${plural(g.cards.length, tx`pergunta`, tx`perguntas`)}` : plural(g.cards.length, tx`pergunta`, tx`perguntas`);
  }
  questionList.searching = searching;
  const status = $('#qfound');
  status.textContent = !searching ? '' : found ? plural(found, tx`pergunta encontrada.`, tx`perguntas encontradas.`) : tx`Nenhuma pergunta encontrada nesta secção.`;
  // Questions asked about each person live in their own section.
  const elsewhere = searching ? state.form.repeats.flatMap((r) => r.questions).filter((q) => /^(select_|integer|decimal|range)/.test(q.type) && matches(q)).length : 0;
  if (elsewhere) {
    const link = el('a', null, tx`Mais ${NF.format(elsewhere)} na secção ${$('#membersNav').textContent}`);
    link.href = '#members';
    status.append(' ', link);
  }
  labelToggle();
}

// Opens one section from the key results and closes the others.
function showTheme(section) {
  $('#qsearch').value = '';
  searchQuestions();
  for (const g of questionList.groups) g.box.open = g.section === section;
  const head = questionList.groups.find((g) => g.section === section).box.firstChild;
  head.focus({ preventScroll: true });
  head.scrollIntoView({ block: 'start' });
}

// Who the percentages are about. In a repeat group a blank is often a skipped question (an age limit,
// for example), so it is not reported as a missing answer.
// One submission can be an interview, a household or a group session, so it is never called a person.
const SUBMISSIONS = { one: tx`submissão`, many: tx`submissões`, base: tx`% das submissões com resposta` };
const PEOPLE = { one: tx`pessoa`, many: tx`pessoas`, base: tx`% das pessoas com resposta`, blank: tx`não abrangidas ou sem resposta`, blankRow: tx`(não abrangidas ou sem resposta)` };
const ENTRIES = { one: tx`registo`, many: tx`registos`, base: tx`% dos registos com resposta`, blank: tx`não abrangidos ou sem resposta`, blankRow: tx`(não abrangidos ou sem resposta)` };

// A required question is blank only when it was not asked: skipped by the form, or newer than the submission.
function blankText(unit, q, n) {
  if (unit !== SUBMISSIONS) return { text: `${NF.format(n)} ${unit.blank}`, row: unit.blankRow };
  const { conditional, required } = state.form.logic.get(q.path);
  if (!conditional && !required) return { text: tx`${NF.format(n)} sem resposta`, row: NO_ANSWER };
  const why = required ? tx`não foi feita` : tx`não foi feita ou ficou sem resposta`;
  return { text: tx`${why} em ${NF.format(n)}`, row: `(${why})` };
}

function questionCards(host, items, n, unit) {
  for (const item of items) {
    const q = item.question;
    const card = el('div', 'card');
    const head = el('div', 'chead');
    const titles = el('div');
    titles.append(el('h3', null, q.label));
    const btn = el('button', 'tvbtn', tx`Tabela`);
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    head.append(titles, btn);
    const body = el('div');
    const tv = el('div', 'tv');
    tv.hidden = true;
    card.append(head, body, tv);
    if (item.kind === 'freq') {
      const r = item.result;
      const missing = blankText(unit, q, r.blank);
      titles.append(el('p', null, tx`${r.multiple ? tx`Resposta múltipla · ` : ''}${unit.base} · ${NF.format(r.answered)} com resposta${r.blank ? `, ${missing.text}` : ''}`));
      const rows = r.rows.slice().sort((x, y) => y.n - x.n);
      hbars(body, rows.map((x) => ({ label: x.label, value: x.n, display: share(x.n, r.answered), tip: [{ v: plural(x.n, unit.one, unit.many), l: `${x.label} · ${share(x.n, r.answered)}` }] })));
      tableToggle(btn, tv, () => ({ head: [tx`Resposta`, tx`N.º`, '%'], rows: rows.map((x) => [x.label, NF.format(x.n), part(x.n, r.answered)]).concat(r.blank ? [[missing.row, NF.format(r.blank), '']] : []) }));
    } else {
      const r = item.result;
      titles.append(el('p', null, tx`Número · ${share(r.n, n)} com resposta`));
      const grid = el('dl', 'stats');
      for (const [k, v] of [[tx`Média`, r.mean], [tx`Mediana`, r.median], [tx`Desvio-padrão`, r.sd], [tx`Mínimo`, r.min], [tx`1.º quartil`, r.q1], [tx`3.º quartil`, r.q3], [tx`Máximo`, r.max]]) {
        const cell = el('div');
        cell.append(el('dt', null, k), el('dd', null, r.n ? figure(v, r.decimals) : '–'));
        grid.append(cell);
      }
      body.append(grid);
      btn.remove();
    }
    host.append(card);
  }
}

function cardHead(card, title, sub) {
  const head = el('div', 'chead');
  const titles = el('div');
  titles.append(el('h3', null, title), el('p', null, sub));
  const btn = el('button', 'tvbtn', tx`Tabela`);
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  head.append(titles, btn);
  card.append(head);
  return btn;
}

/* ---------- repeat groups: household members and the like ---------- */
function showSection(id, on) {
  $(`#${id}`).hidden = !on;
  $(`nav.areas a[href="#${id}"]`).hidden = !on;
}

// "C. Membros do agregado" is the form's own heading and says little outside it.
const isHousehold = (g) => !!g.pyramid && words(g.repeat.label).some((w) => ['agregado', 'agregados', 'household', 'familia', 'family'].includes(w));
const membersTitle = (g) => (isHousehold(g) ? tx`Pessoas que vivem nos agregados familiares` : sectionTitle(g.repeat.label));

function describeMembers(groups) {
  const names = groups.map((g) => tx`«${g.repeat.label}»`).join(', ');
  const household = groups.some(isHousehold) ? tx`Um agregado familiar é o conjunto das pessoas que vivem e comem habitualmente na mesma casa. ` : '';
  const unit = groups.every((g) => g.pyramid) ? tx`pessoas` : tx`registos`;
  $('#membersNote').textContent = tx`${household}Em cada submissão podem ser registadas várias ${unit === tx`pessoas` ? tx`pessoas` : tx`entradas`}, uma a uma (no formulário: ${names}). Por isso, aqui contam-se ${unit} e não submissões. As percentagens contam só quem tem resposta à pergunta.`;
}

function renderRepeats(groups) {
  showSection('members', groups.length > 0);
  const host = $('#repeats');
  host.textContent = '';
  if (!groups.length) return;
  const anyPeople = groups.some((g) => g.pyramid);
  $('#membersNav').textContent = anyPeople ? tx`Pessoas` : tx`Grupos`;
  describeMembers(groups);
  $('#membersTitle').textContent = groups.length === 1 ? membersTitle(groups[0]) : anyPeople ? tx`Pessoas e grupos repetidos` : tx`Grupos repetidos`;
  for (const g of groups) {
    const unit = g.pyramid ? PEOPLE : ENTRIES;
    if (groups.length > 1) host.append(el('h3', 'rtitle', membersTitle(g)));
    const kpis = el('div', 'kpis');
    for (const [l, v, d] of [
      [g.pyramid ? tx`Pessoas` : tx`Registos`, NF.format(g.count), tx`em ${plural(g.withRows, tx`submissão`, tx`submissões`)}`],
      [tx`Média por submissão`, g.mean === null ? '–' : NF1.format(g.mean), tx`${unit.many}, nas submissões com ${unit.many}`],
    ]) {
      const k = el('div', 'kpi');
      k.append(el('div', 'l', l), el('div', 'v', v), el('div', 'd', d));
      kpis.append(k);
    }
    host.append(kpis);
    if (!g.count) continue;
    if (g.pyramid?.counted) host.append(pyramidCard(g.pyramid));
    const grid = el('div', 'qgrid');
    questionCards(grid, g.items, g.count, unit);
    host.append(grid);
  }
}

function pyramidCard({ bands, counted, excluded }) {
  const card = el('div', 'card');
  const btn = cardHead(card, tx`Pirâmide etária`, tx`${plural(counted, tx`pessoa`, tx`pessoas`)} com idade e sexo${excluded ? tx`, ${NF.format(excluded)} sem um dos dois` : ''}`);
  const body = el('div');
  const tv = el('div', 'tv');
  tv.hidden = true;
  card.append(body, tv);
  pyramid(body, bands, counted, (b) => [
    { v: plural(b.female, tx`pessoa`, tx`pessoas`), l: tx`Feminino, ${b.label} anos · ${share(b.female, counted)}` },
    { v: plural(b.male, tx`pessoa`, tx`pessoas`), l: tx`Masculino, ${b.label} anos · ${share(b.male, counted)}` },
  ]);
  tableToggle(btn, tv, () => ({ head: [tx`Idade`, tx`Feminino`, '%', tx`Masculino`, '%'],
    rows: bands.map((b) => [b.label, NF.format(b.female), part(b.female, counted), NF.format(b.male), part(b.male, counted)]) }));
  return card;
}

/* ---------- crosstabs: nothing is crossed until two questions are chosen ---------- */
const cross = { uid: null, subs: [] };
const STRENGTH = { strong: tx`forte`, moderate: tx`moderada`, weak: tx`fraca`, negligible: tx`muito fraca` };
const NFP = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 3, maximumFractionDigits: 4 });
const NF2 = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function renderCross(present) {
  const { answers, groups } = crossQuestions(present, state.form);
  const main = answers.length > 0 && groups.length > 1;
  $('#crossMain').hidden = !main;
  renderGroupCross(present);
  showSection('crosstabs', main || groupCross.list.length > 0);
  for (const [id, list] of [['#crossAnswer', answers], ['#crossGroup', groups]]) {
    const select = $(id);
    const before = cross.uid === state.uid ? select.value : '';
    select.textContent = '';
    for (const q of [{ path: '', label: tx`Escolher pergunta` }, ...list]) {
      const o = el('option', null, q.label);
      o.value = q.path;
      select.append(o);
    }
    select.value = list.some((q) => q.path === before) ? before : '';
  }
  cross.uid = state.uid;
  cross.subs = present;
  drawCross();
}

function drawCross() {
  const [answer, group] = ['#crossAnswer', '#crossGroup'].map((id) => state.form.questions.find((q) => q.path === $(id).value));
  const ready = answer && group && answer !== group;
  $('#crossResult').hidden = !ready;
  $('#crossHint').hidden = !!ready;
  $('#crossHint').textContent = answer && answer === group ? tx`Escolhe duas perguntas diferentes.` : tx`Escolhe as duas perguntas a cruzar.`;
  if (!ready) return;
  const r = crosstab(cross.subs, group, answer, state.form.choices, placeQuestion(cross.subs, state.form));
  $('#crossBase').textContent = tx`${plural(r.n, tx`submissão`, tx`submissões`)} com resposta às duas perguntas` +
    (r.excluded ? tx` · ${NF.format(r.excluded)} de fora, porque uma delas não foi feita ou ficou sem resposta` : '') + tx` · percentagens por linha`;
  crossTable($('#crossTable'), r, group.label);
  crossTest($('#crossTest'), r);
}

/* ---------- crosstabs inside one repeat group: a table only, never a test ---------- */
const groupCross = { uid: null, subs: [], list: [] };

function renderGroupCross(present) {
  groupCross.list = repeatCrossQuestions(present, state.form);
  $('#groupCross').hidden = !groupCross.list.length;
  for (const id of ['#groupCrossAnswer', '#groupCrossGroup']) {
    const select = $(id);
    const before = groupCross.uid === state.uid ? select.value : '';
    select.textContent = '';
    const empty = el('option', null, tx`Escolher pergunta`);
    empty.value = '';
    select.append(empty);
    for (const { repeat, questions } of groupCross.list) {
      // With more than one group, the questions go under the name of their group.
      const host = groupCross.list.length > 1 ? el('optgroup') : select;
      if (host !== select) { host.label = repeat.label; select.append(host); }
      for (const q of questions) {
        const o = el('option', null, q.label);
        o.value = q.path;
        host.append(o);
      }
    }
    select.value = groupCross.list.some((g) => g.questions.some((q) => q.path === before)) ? before : '';
  }
  groupCross.uid = state.uid;
  groupCross.subs = present;
  drawGroupCross();
}

function drawGroupCross() {
  const find = (path) => groupCross.list.find((g) => g.questions.some((q) => q.path === path));
  const [answer, group] = ['#groupCrossAnswer', '#groupCrossGroup'].map((id) => $(id).value);
  const [inAnswer, inGroup] = [find(answer), find(group)];
  const ready = inAnswer && inGroup && inAnswer === inGroup && answer !== group;
  $('#groupCrossResult').hidden = !ready;
  $('#groupCrossHint').hidden = !!ready;
  $('#groupCrossHint').textContent = inAnswer && inGroup && inAnswer !== inGroup ? tx`Escolhe duas perguntas do mesmo grupo.`
    : answer && answer === group ? tx`Escolhe duas perguntas diferentes.` : tx`Escolhe as duas perguntas a cruzar.`;
  if (!ready) return;
  const [a, g] = [answer, group].map((path) => inAnswer.questions.find((q) => q.path === path));
  const r = repeatCrosstab(groupCross.subs, inAnswer.repeat, g, a, state.form.choices);
  $('#groupCrossBase').textContent = tx`${plural(r.n, tx`registo`, tx`registos`)} de ${plural(r.submissions, tx`submissão`, tx`submissões`)} com resposta às duas perguntas` +
    (r.excluded ? tx` · ${NF.format(r.excluded)} de fora, sem resposta a uma delas` : '') + tx` · percentagens por linha`;
  crossTable($('#groupCrossTable'), r, g.label);
}

function crossTable(host, r, corner) {
  host.textContent = '';
  if (!r.n) return;
  const table = el('table', 'cross');
  const head = el('tr');
  for (const h of [corner, ...r.cols, 'Total']) {
    const th = el('th', null, h);
    th.scope = 'col';
    head.append(th);
  }
  const line = (label, counts, cls) => {
    const tr = el('tr', cls);
    const th = el('th', null, label);
    th.scope = 'row';
    tr.append(th);
    const total = counts.reduce((a, b) => a + b, 0);
    for (const n of counts) {
      const td = el('td');
      td.append(el('b', null, pct((100 * n) / total)), el('span', null, NF.format(n)));
      if (!cls) td.style.backgroundColor = `rgba(222, 121, 28, ${(0.6 * n) / total})`;
      tr.append(td);
    }
    tr.append(el('td', null, NF.format(total)));
    return tr;
  };
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  body.append(...r.rows.map((label, i) => line(label, r.counts[i])), line('Total', r.cols.map((_, j) => r.counts.reduce((t, row) => t + row[j], 0)), 'total'));
  table.append(thead, body);
  host.append(table);
}

function crossTest(host, r) {
  const t = r.test;
  host.textContent = '';
  if (!t.method) {
    host.append(el('p', 'verdict', tx`Sem teste estatístico`), el('p', null, t.reason === 'few'
      ? tx`São precisas pelo menos ${CROSS.minTest} submissões com resposta às duas perguntas. O quadro serve só como descrição.`
      : tx`Entre quem respondeu às duas perguntas, uma delas tem sempre a mesma resposta.`));
    return;
  }
  host.append(el('p', 'verdict', t.significant ? tx`A diferença dificilmente se deve só ao acaso.` : tx`A diferença pode ser só acaso.`),
    el('p', null, t.significant ? tx`As respostas variam de grupo para grupo. A associação é ${STRENGTH[t.strength]}.`
      : tx`O teste não encontrou uma diferença clara entre os grupos. Isso não prova que sejam iguais.`));
  const list = el('dl');
  for (const [k, v] of [
    [tx`Teste`, t.method === 'chi2' ? tx`Qui-quadrado` : tx`Permutação${t.method === 'places' ? tx` por local` : ''}, ${CROSS.shuffles} vezes`],
    [tx`Valor p`, t.p < 0.001 ? tx`< 0,001` : NFP.format(t.p)],
    [tx`V de Cramér (corrigido)`, NF2.format(t.v)],
    [tx`Qui-quadrado`, NF2.format(t.chi2)],
    [tx`Graus de liberdade`, NF.format(t.df)],
  ]) list.append(el('dt', null, k), el('dd', null, v));
  host.append(list);
  if (t.method === 'places') host.append(el('p', 'note', tx`Cada local («${t.place}») tem quase sempre uma só resposta a «${t.fixed}». Por isso, o teste compara os ${NF.format(t.places)} locais e não as submissões uma a uma: com poucos locais, só uma diferença muito clara passa.`));
  if (t.method === 'shuffle') host.append(el('p', 'note', tx`Há poucas respostas em algumas células para o qui-quadrado habitual. A página baralha as respostas e conta quantas vezes o acaso dá uma diferença igual ou maior.`));
}

/* ---------- map: opens by itself when the survey has points; backgrounds never go beyond zoom 14 ---------- */
const mapState = { uid: null, view: null, data: null, opening: 0 };

function closeMap() {
  mapState.opening++;
  mapState.view?.remove();
  mapState.view = null;
  mapState.uid = null;
  $('#mapPanel').hidden = true;
  $('#mapNotice').textContent = '';
}

function renderMap(data) {
  showSection('map', data.relevant);
  $('#exportMapCard').hidden = !data.points.length;
  if (mapState.uid !== state.uid || !data.points.length) closeMap();
  mapState.data = data;
  $('#mapCount').textContent = tx`${plural(data.points.length, tx`submissão`, tx`submissões`)} com coordenadas` +
    (data.without ? tx` (${part(data.points.length, data.points.length + data.without)}) · ${NF.format(data.without)} sem coordenadas, fora do mapa` : '');
  const select = $('#mapColour');
  const before = mapState.uid ? select.value : null;
  select.textContent = '';
  for (const q of colourQuestions(data.points, state.form)) {
    const o = el('option', null, q.label);
    o.value = q.path;
    select.append(o);
  }
  const none = el('option', null, tx`Sem cores`);
  none.value = '';
  select.append(none);
  select.value = [...select.options].some((o) => o.value === before) ? before : select.options[0].value;
  mapState.view?.setPoints(colouredPoints());
  showMap();
}

// Not in the project view, where the map has no size to fit the points in.
function showMap() {
  if (document.body.dataset.view === 'survey' && state.form && mapState.data?.points.length && mapState.uid !== state.uid) openMap();
}

function colouredPoints() {
  const q = state.form.questions.find((x) => x.path === $('#mapColour').value);
  const { legend, points } = colourPoints(mapState.data.points, q, q ? state.form.choices[q.list] : []);
  const host = $('#mapLegend');
  host.textContent = '';
  for (const g of legend) {
    const item = el('span');
    const dot = el('i');
    dot.style.background = g.color;
    item.append(dot, `${g.label} (${NF.format(g.n)}${q ? `, ${part(g.n, points.length)}` : ''})`);
    host.append(item);
  }
  return points;
}

async function openMap() {
  const mine = ++mapState.opening;
  mapState.uid = state.uid;
  $('#mapPanel').hidden = false;
  try {
    const view = await createMap($('#mapCanvas'), {
      points: colouredPoints(),
      base: $('#mapBase').value,
      describe: (p) => [p.day ? tx`Recolha de ${fmtDay(p.day)}` : tx`Sem data`, p.answer].filter(Boolean),
      onNotice: (text) => { if (mine === mapState.opening) $('#mapNotice').textContent = text; },
    });
    if (mine !== mapState.opening) { view.remove(); return; }
    mapState.view = view;
    view.setPoints(colouredPoints());
  } catch {
    if (mine !== mapState.opening) return;
    closeMap();
    $('#mapNotice').textContent = tx`Não foi possível abrir o mapa neste navegador.`;
  }
}

/* ---------- quality checks: the page points, corrections are made in KoboToolbox ---------- */
const SEVERITY = { crit: ['✕', tx`Crítico`], warn: ['!', tx`Atenção`], info: ['i', tx`Informação`], log: ['✓', tx`Registo`] };
// title and text of an alert, the reason for each submission, and the line shown when nothing was found.
const CHECKS = {
  duplicates: { title: tx`Possíveis duplicados`, passed: tx`Sem duplicados aparentes`,
    text: () => tx`Mesma localização GPS e menos de ${LIMITS.duplicateMinutes} minutos entre uma e outra.`,
    why: (h) => tx`Parecida com ${h.twins.join(', ')}` },
  dates: { title: tx`Data de recolha improvável`, passed: tx`Datas de recolha plausíveis`,
    text: () => tx`Recolha mais de ${DATES.daysBefore} dias antes de chegar ao KoboToolbox, ou depois de lá chegar. Confirmar a data do tablet. Não contam no período nem no gráfico diário.`,
    why: (h) => tx`Data no tablet: ${fmtDay(dayOf(h.start))}` },
  short: { title: tx`Entrevistas muito curtas`, passed: tx`Durações normais`,
    text: (c) => tx`Menos de um quarto da duração mediana, que é de ${figure(c.median)} minutos. As entrevistas recusadas ou quase vazias não contam.`,
    why: (h) => tx`${NF1.format(h.minutes)} minutos` },
  required: { title: tx`Perguntas obrigatórias sem resposta`, passed: tx`Perguntas obrigatórias respondidas`,
    text: () => tx`Só conta as perguntas feitas a toda a gente. Também pode ser uma resposta recolhida antes de a pergunta existir.`,
    why: (h) => h.questions.join('; ') },
  outliers: { title: tx`Valores fora do habitual`, passed: tx`Números dentro do habitual`,
    text: () => tx`Muito acima ou abaixo das outras respostas, ou idade acima de ${LIMITS.maxAge} anos. Pode estar certo: confirmar se não houve erro de digitação.`,
    why: (h) => h.values.map((v) => tx`${v.label}: ${figure(v.value, v.decimals)} (mediana ${figure(v.median, v.decimals)})`).join('; ') },
  gps: { title: tx`Sem coordenadas GPS`, passed: tx`Todas com coordenadas`, text: () => tx`Não aparecem no mapa.`, why: () => tx`Sem coordenadas` },
  other: { title: tx`«Outro» sem especificação`, passed: tx`«Outro» sempre especificado`,
    text: () => tx`Foi escolhida a opção «Outro», mas falta dizer qual.`, why: (h) => h.questions.join('; ') },
  edited: { title: tx`Alteradas no KoboToolbox desde a cópia anterior`, passed: null,
    text: () => tx`A nova versão foi guardada ao lado da anterior.`, why: () => tx`Alterada` },
};

// Whether version i of a record brought other answers, and not only a field of Kobo's own.
const isEdit = (r, i) => i > 0 && answersChanged(r.versions[i - 1].data, r.versions[i].data, state.names);

function checkQuality(present) {
  const last = state.syncs[state.syncs.length - 1]?.syncedAt;
  const edited = state.records.filter((r) => !r.missingSince && r.versions.at(-1).syncedAt === last && isEdit(r, r.versions.length - 1));
  return qualityChecks(present, state.form, edited.map((r) => r.id));
}

function renderQuality(present, { checks, total, flagged }) {
  const clean = total - flagged;
  // Rounded down, so that 100% always means no alerts at all.
  const share = total ? Math.floor((100 * clean) / total) : 0;
  $('#qualityRing').setAttribute('stroke-dasharray', `${share} 100`);
  $('#qualityPct').textContent = total ? `${share}%` : '–';
  $('#qualityText').textContent = total ? tx`${NF.format(clean)} de ${plural(total, tx`submissão`, tx`submissões`)}` : tx`Ainda sem submissões`;

  const host = $('#qualityChecks');
  host.textContent = '';
  const found = checks.filter((c) => c.hits.length);
  if (!found.length) host.append(el('p', 'muted', total ? tx`Nenhum alerta.` : tx`Ainda sem submissões para verificar.`));
  const byId = new Map(present.map((s) => [s._id, s]));
  for (const c of found) host.append(alertRow(c, byId, total));

  const passed = $('#qualityPassed');
  passed.textContent = '';
  const skipped = [];
  for (const c of checks) {
    if (!total || c.hits.length || !CHECKS[c.key].passed) continue;
    if (c.ran) passed.append(el('span', null, CHECKS[c.key].passed));
    else skipped.push(CHECKS[c.key].title.toLowerCase().replace('gps', 'GPS'));
  }
  $('#qualitySkipped').textContent = skipped.length ? tx`Não verificado, por o formulário ou os dados não o permitirem: ${skipped.join(', ')}.` : '';
}

function alertRow(c, byId, total) {
  const { title, text, why } = CHECKS[c.key];
  const [icon, name] = SEVERITY[c.severity];
  const row = el('div', 'alert');
  const ico = el('span', `ico ${c.severity}`, icon);
  ico.setAttribute('role', 'img');
  ico.setAttribute('aria-label', name);
  const ids = el('div', 'ids');
  for (const h of c.hits.slice(0, 8)) ids.append(el('span', null, String(h.id)));
  if (c.hits.length > 8) ids.append(el('span', null, `+${NF.format(c.hits.length - 8)}`));
  const mid = el('div');
  mid.append(el('h4', null, title), el('p', null, text(c)), ids);
  const btn = el('button', 'tvbtn', tx`Tabela`);
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  const side = el('div', 'side');
  side.append(el('div', 'cnt', NF.format(c.hits.length)), el('div', 'muted', part(c.hits.length, total)), btn);
  const tv = el('div', 'tv');
  tv.hidden = true;
  row.append(ico, mid, side, tv);
  tableToggle(btn, tv, () => ({ head: [tx`Código`, tx`Dia`, tx`Conta`, tx`Motivo`], rows: c.hits.map((h) => {
    const s = byId.get(h.id);
    return [String(h.id), fmtDay(dayOf(s[state.form.meta.start]) || dayOf(s._submission_time)), s._submitted_by ? person(s._submitted_by) : '–', why(h)];
  }) }));
  return row;
}

function renderCopy(missing) {
  const versions = state.records.reduce((t, r) => t + r.versions.length, 0);
  const edited = state.records.filter((r) => r.versions.some((_, i) => isEdit(r, i))).length;
  const facts = $('#copyFacts');
  facts.textContent = '';
  for (const [l, v] of [[tx`Submissões guardadas`, state.records.length], [tx`Versões guardadas`, versions], [tx`Editadas no KoboToolbox`, edited], [tx`Já não estão no KoboToolbox`, missing], [tx`Sincronizações`, state.syncs.length]]) {
    const d = el('div');
    d.append(el('b', null, NF.format(v)), el('span', null, l));
    facts.append(d);
  }
  const tl = $('#timeline');
  tl.textContent = '';
  for (const s of state.syncs.slice(-5)) {
    const d = el('div', 'tl');
    const c = s.counts;
    d.append(el('b', null, fmtTime(s.syncedAt)), el('span', null, tx`${NF.format(s.kobo)} no KoboToolbox`),
      el('em', null, tx`+${c.new} novas · ${c.edited} alteradas · ${c.missing} em falta`));
    tl.append(d);
  }
  tl.lastElementChild?.classList.add('now');
}

/* ---------- export: every file is built and downloaded in the browser ---------- */
function download(name, content, type = 'application/json') {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const [, part, ext] = /^(.*)\.(\w+)$/.exec(name);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = `kobo-viewer_${state.uid}_${part ? `${part}_` : ''}${stamp}.${ext}`;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

// One entry per alert of each submission. Accounts keep their names in the files, even in presentation
// mode: they are needed to correct the data.
function alertList({ checks }) {
  return checks.filter((c) => c.severity !== 'log').flatMap((c) => c.hits.map((h) => ({ id: h.id, severity: c.severity, title: CHECKS[c.key].title, detail: CHECKS[c.key].why(h) })));
}

function exportCsv() {
  const { present, form, names } = state;
  download(tx`dados.csv`, csv(completeTable(present, form, names, alertList(checkQuality(present)))), 'text/csv;charset=utf-8');
  toast(tx`CSV descarregado: ${plural(present.length, tx`submissão`, tx`submissões`)}.`);
}

async function exportExcel() {
  const { uid, present, form, names } = state;
  const quality = checkQuality(present);
  const { bars, head, title, note } = dailyChart(analyse(present, form).summary);
  const sheets = dataSheets({ subs: present, form, names, alerts: alertList(quality), flagged: quality.flagged, daily: { title, note, head, rows: bars.map((b) => [b.full, b.n]) } });
  const file = await workbook(sheets);
  if (state.uid !== uid) return; // another survey was opened meanwhile
  download(tx`graficos.xlsx`, file, file.type);
  toast(tx`Excel descarregado: ${plural(present.length, tx`submissão`, tx`submissões`)} e ${plural(sheets[0].charts.length, tx`gráfico`, tx`gráficos`)}.`);
}

async function exportReview() {
  const { uid, present, form } = state;
  const quality = checkQuality(present);
  if (!quality.flagged) { toast(tx`Nenhuma submissão tem alertas de qualidade.`); return; }
  const file = await workbook([reviewSheet(present, form, alertList(quality))]);
  if (state.uid !== uid) return;
  download(tx`revisao.xlsx`, file, file.type);
  toast(tx`Lista de revisão descarregada: ${plural(quality.flagged, tx`submissão`, tx`submissões`)} com alertas.`);
}

async function exportCopy() {
  const { uid, syncs, records } = state;
  const form = await db.latestForm(uid);
  if (state.uid !== uid) return;
  download('.json', JSON.stringify({
    exportedAt: new Date().toISOString(), project: uid, form: form?.asset ?? null,
    syncs, submissions: records,
  }, null, 2));
  toast(tx`Cópia completa descarregada, com todas as versões de cada submissão.`);
}

function exportPoints() {
  if (!mapState.data?.points.length) return;
  download(tx`pontos.geojson`, JSON.stringify(pointsGeoJSON(mapState.data.points, state.form), null, 2), 'application/geo+json');
  toast(tx`${plural(mapState.data.points.length, tx`ponto exportado`, tx`pontos exportados`)} em GeoJSON, para abrir no ArcGIS.`);
}

const exporting = (run) => async () => {
  if (!state.uid || !state.form) return;
  try { await run(); } catch { toast(tx`Não foi possível criar o ficheiro neste navegador.`); }
};

/* ---------- start ---------- */
// The tour opens by itself only in a new browser: never seen, no token and no local copies. It waits for the splash to go.
async function welcome(splashGone) {
  await splashGone;
  if (tourSeen() || getToken()) return;
  const local = await db.localSurveys().catch(() => null);
  if (local?.length === 0 && !getToken()) startTour(false);
}

const tables = {};
function start(splashGone) {
  initTooltip();
  initNav();
  initSettings({ presentationChanged: render });
  initInsights();
  initProjectList(chooseSurvey, openProject);
  initProjectView(changeView, chooseSurvey);
  $('#relay').value = getRelay();
  if (getToken()) $('#token').placeholder = tx`Token guardado neste navegador`;
  $('#remember').checked = !!safe(() => localStorage.getItem(KEYS.token));
  $('#connectForm').addEventListener('submit', connect);
  $('#forget').addEventListener('click', () => { disconnect(); toast(tx`Token removido deste navegador.`); });
  $('#forgetAll').addEventListener('click', () => { disconnect(); forgetKeys(); toast(tx`Token e chaves removidos deste navegador.`); });
  $('#leaveBtn').addEventListener('click', leave);
  $('#pconnect').addEventListener('click', () => openSettings('#token'));
  initTour(() => openSettings('#token'));
  $('#tourBtn').addEventListener('click', () => { closeSettings(); startTour(!!state.remote || !!(getToken() && state.form)); }); // offline, a saved token and an open survey are enough
  $('#syncBtn').addEventListener('click', () => (['project', 'count'].includes(document.body.dataset.view) ? refreshProject(true) : sync()));
  $('#syncAllBtn').addEventListener('click', syncAll);
  for (const [id, run] of [['#exportCsv', exportCsv], ['#exportExcel', exportExcel], ['#exportBtn', exportCopy], ['#exportReview', exportReview], ['#exportMap', exportPoints], ['#mapExport', exportPoints]]) {
    $(id).addEventListener('click', exporting(run));
  }
  initReport();
  const report = (title) => () => openReport({ uid: state.uid, title: title(openTitle()), mapImage: () => mapState.view.image() });
  $('#exportPdf').addEventListener('click', report((survey) => survey.name));
  $('#projectPdf').addEventListener('click', report((survey) => survey.project.name));
  $('#qsearch').addEventListener('input', searchQuestions);
  $('#qtoggle').addEventListener('click', toggleQuestions);
  $('#methodsBtn').addEventListener('click', () => $('#methods').showModal());
  // The dialogs have no padding of their own, so a click that lands on one is a click outside the sheet.
  for (const id of ['#methods', '#settings', '#sent', '#print']) $(id).addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  for (const id of ['#crossAnswer', '#crossGroup']) $(id).addEventListener('change', drawCross);
  for (const id of ['#groupCrossAnswer', '#groupCrossGroup']) $(id).addEventListener('change', drawGroupCross);
  $('#mapColour').addEventListener('change', () => mapState.view?.setPoints(colouredPoints()));
  $('#mapBase').addEventListener('change', () => mapState.view?.setBase($('#mapBase').value));
  tableToggle($('#dailyTv'), $('#dailyTable'), () => tables.daily());
  setBusy(false);
  render();
  renderList();
  const last = safe(() => localStorage.getItem(KEYS.project));
  if (getRelay() && getToken()) connect();
  openLast(last, splashGone);
}

// The survey open at the last visit comes back only for the token that sees it.
async function openLast(last, splashGone) {
  if (last && (await isOwn(last))) return openSurvey(last, true);
  if (last) safe(() => localStorage.removeItem(KEYS.project));
  welcome(splashGone);
}
translatePage();
enter(start);
