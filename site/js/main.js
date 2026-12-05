// Page wiring: connect, list projects, sync into the local copy, render the analysis.
import { RELAY_URL, KOBO_SERVER_LABEL } from './config.js';
import { KoboClient, KoboError } from './kobo.js';
import { mergePull, latest } from './merge.js';
import { parseForm } from './form.js';
import { analyse, NO_ANSWER } from './analysis.js';
import * as db from './store.js';
import { $, $$, el, NF, NF1, hbars, columns, tableToggle, toast, initTooltip } from './charts.js';

const KEYS = { relay: 'kc.relay', token: 'kc.token', project: 'kc.project' };
const state = { uid: null, form: null, records: [], syncs: [] };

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

/* ---------- formatting ---------- */
const fmtDay = (d) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '–');
const fmtShortDay = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtTime = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const pct = (x) => (x >= 10 || x === 0 ? Math.round(x) : NF1.format(x)) + '%';
const plural = (n, one, many) => `${NF.format(n)} ${n === 1 ? one : many}`;
const num = (x) => (x === null || x === undefined ? '–' : Number.isInteger(x) ? NF.format(x) : NF1.format(x));

function setStatus(text) { $('#syncText').textContent = text; }
function showError(where, err) {
  const box = $(where);
  box.textContent = err instanceof KoboError || err instanceof Error ? err.message : String(err);
  box.hidden = false;
}

/* ---------- connect and projects ---------- */
async function renderLocalProjects() {
  const host = $('#localList');
  host.textContent = '';
  let rows = [];
  try { rows = await db.localProjects(); } catch (e) { host.append(el('p', 'muted', e.message)); return; }
  if (!rows.length) { host.append(el('p', 'muted', 'No local copies yet. Connect and sync a project to create one.')); return; }
  for (const r of rows) host.append(projectButton(r.uid, r.name, `Saved copy · last form saved ${fmtTime(r.savedAt)}`));
}

function projectButton(uid, name, sub) {
  const b = el('button', 'pcard');
  b.type = 'button';
  b.append(el('b', null, name || uid), el('span', null, sub));
  b.addEventListener('click', () => openProject(uid));
  return b;
}

async function connect(e) {
  e?.preventDefault();
  $('#connectError').hidden = true;
  const relay = $('#relay').value.trim();
  const token = $('#token').value.trim() || getToken();
  saveSettings(relay, token, $('#remember').checked);
  $('#token').value = '';
  $('#token').placeholder = token ? 'Token saved in this browser' : '';
  const host = $('#remoteList');
  host.textContent = '';
  host.append(el('p', 'muted', 'Loading projects…'));
  try {
    const assets = await client().listAssets();
    host.textContent = '';
    if (!assets.length) host.append(el('p', 'muted', 'This account has no survey projects yet.'));
    for (const a of assets) {
      const n = a.deployment__submission_count ?? 0;
      const last = a.deployment__last_submission_time ? ` · last ${fmtTime(a.deployment__last_submission_time)}` : '';
      host.append(projectButton(a.uid, a.name, `${NF.format(n)} submissions · ${a.deployment_status || 'draft'}${last}`));
    }
  } catch (err) {
    host.textContent = '';
    showError('#connectError', err);
  }
}

/* ---------- open, sync, render ---------- */
async function openProject(uid) {
  state.uid = uid;
  safe(() => localStorage.setItem(KEYS.project, uid));
  $('#syncBtn').disabled = false;
  try {
    const saved = await db.latestForm(uid);
    state.form = saved ? parseForm(saved.asset) : null;
    state.records = await db.getRecords(uid);
    state.syncs = await db.getSyncs(uid);
  } catch (err) { toast(err.message); }
  render();
  if (!state.records.length) await sync();
  else document.getElementById('overview').scrollIntoView();
}

async function sync() {
  if (!state.uid) return;
  const btn = $('#syncBtn');
  btn.disabled = true;
  const syncedAt = new Date().toISOString();
  try {
    setStatus('Reading the form…');
    const kc = client();
    const asset = await kc.getAsset(state.uid);
    await db.saveForm(asset, syncedAt);
    state.form = parseForm(asset);
    setStatus('Downloading submissions…');
    const pulled = await kc.pullAll(state.uid, (got, total) => setStatus(`Downloading submissions… ${NF.format(got)} of ${NF.format(total)}`));
    const existing = await db.getRecords(state.uid);
    const { changed, counts } = mergePull(existing, pulled, state.uid, syncedAt);
    await db.putRecords(changed);
    await db.addSync({ assetUid: state.uid, syncedAt, counts, kobo: pulled.length });
    state.records = await db.getRecords(state.uid);
    state.syncs = await db.getSyncs(state.uid);
    render();
    renderLocalProjects();
    toast(`Synced: ${counts.new} new, ${counts.edited} changed, ${counts.missing} newly missing. Nothing was deleted.`);
  } catch (err) {
    setStatus('Sync failed. The local copy is unchanged.');
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

function render() {
  const has = !!(state.uid && state.form);
  $$('.needs-data').forEach((s) => { s.hidden = !has; });
  $$('nav.areas a.needs-data').forEach((a) => { a.hidden = !has; });
  const last = state.syncs[state.syncs.length - 1];
  setStatus(last ? `Last sync ${fmtTime(last.syncedAt)} · ${KOBO_SERVER_LABEL}` : 'Not synced yet');
  if (!has) return;

  const present = state.records.filter((r) => !r.missingSince).map(latest);
  const missing = state.records.filter((r) => r.missingSince).length;
  const a = analyse(present, state.form);
  const s = a.summary;

  $('#heroTitle').textContent = state.form.name;
  const meta = $('#heroMeta');
  meta.textContent = '';
  for (const t of [`Project ${state.uid}`, s.first ? `${fmtDay(s.first)} to ${fmtDay(s.last)}` : 'No submissions yet', KOBO_SERVER_LABEL]) meta.append(el('span', null, t));
  $('#heroNum').textContent = NF.format(state.records.length);
  $('#heroSub').textContent = missing ? `${NF.format(missing)} no longer in KoboToolbox, kept here` : 'all also present in KoboToolbox';

  renderKpis(s, a);
  renderCollection(s);
  renderQuestions(a, present.length);
  renderCopy(missing);
}

function renderKpis(s, a) {
  const host = $('#kpis');
  host.textContent = '';
  const tiles = [
    ['Submissions', NF.format(s.count), 'currently in KoboToolbox'],
    ['Collection period', s.first ? NF.format(s.perDay.length) : '–', s.first ? `days, ${fmtShortDay(s.first)} to ${fmtShortDay(s.last)}` : ''],
    ['Busiest day', s.perDay.length ? NF.format(Math.max(...s.perDay.map((d) => d.n))) : '–', 'submissions in one day'],
    ['Enumerators', s.perPerson.length ? NF.format(s.perPerson.length) : '–', s.perPerson.length ? 'accounts that submitted' : 'submissions are anonymous'],
    ['Median duration', s.medianDuration !== null ? NF.format(Math.round(s.medianDuration)) : '–', s.medianDuration !== null ? 'minutes per interview' : 'form has no start and end'],
  ];
  for (const [l, v, d] of tiles) {
    const k = el('div', 'kpi');
    k.append(el('div', 'l', l), el('div', 'v', v), el('div', 'd', d));
    host.append(k);
  }
  const note = $('#analysisNote');
  note.textContent = `${plural(a.items.length, 'question', 'questions')} analysed automatically.` +
    (a.skippedRepeats ? ` ${plural(a.skippedRepeats, 'question', 'questions')} inside repeat groups will be added in a later version.` : '');
}

function renderCollection(s) {
  const days = s.perDay.map((d) => ({ label: fmtShortDay(d.day), value: d.n, tip: [{ v: `${NF.format(d.n)} submissions`, l: fmtDay(d.day) }] }));
  columns($('#daily'), days, 200);
  const basis = s.dayBasis === 'interview' ? 'by interview date' : 'by date received';
  $('#dailySub').textContent = s.first ? `${fmtDay(s.first)} to ${fmtDay(s.last)}, ${basis}` : 'No submissions yet';
  tables.daily = () => ({ head: ['Day', 'Submissions'], rows: s.perDay.map((d) => [fmtDay(d.day), NF.format(d.n)]) });
  const people = $('#people');
  if (!s.perPerson.length) { people.textContent = ''; people.append(el('p', 'muted', 'Submissions were sent without a KoboToolbox account name.')); return; }
  hbars(people, s.perPerson.map((p) => ({ label: p.who, value: p.n, display: NF.format(p.n), tip: [{ v: `${NF.format(p.n)} submissions`, l: p.who }] })));
}

function renderQuestions(a, n) {
  const host = $('#qgrid');
  host.textContent = '';
  if (!a.items.length) { host.append(el('p', 'muted', 'No choice or number questions to analyse in this form.')); return; }
  for (const item of a.items) {
    const q = item.question;
    const card = el('div', 'card');
    const head = el('div', 'chead');
    const titles = el('div');
    titles.append(el('h3', null, q.label));
    const btn = el('button', 'tvbtn', 'Table');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    head.append(titles, btn);
    const body = el('div');
    const tv = el('div', 'tv');
    tv.hidden = true;
    card.append(head, body, tv);
    if (item.kind === 'freq') {
      const r = item.result;
      titles.append(el('p', null, `${r.multiple ? 'Several answers allowed · % of respondents' : '% of respondents'} · ${NF.format(r.answered)} answered${r.blank ? `, ${NF.format(r.blank)} blank` : ''}`));
      const rows = r.rows.slice().sort((x, y) => y.n - x.n);
      hbars(body, rows.map((x) => ({ label: x.label, value: x.n, display: pct(x.pct), tip: [{ v: `${NF.format(x.n)} respondents`, l: `${x.label} · ${pct(x.pct)}` }] })));
      tableToggle(btn, tv, () => ({ head: ['Answer', 'Count', '%'], rows: rows.map((x) => [x.label, NF.format(x.n), pct(x.pct)]).concat(r.blank ? [[NO_ANSWER, NF.format(r.blank), '']] : []) }));
    } else {
      const r = item.result;
      titles.append(el('p', null, `Number · ${NF.format(r.n)} of ${NF.format(n)} answered`));
      const grid = el('dl', 'stats');
      for (const [k, v] of [['Mean', r.mean], ['Median', r.median], ['Std. deviation', r.sd], ['Minimum', r.min], ['Lower quartile', r.q1], ['Upper quartile', r.q3], ['Maximum', r.max]]) {
        const cell = el('div');
        cell.append(el('dt', null, k), el('dd', null, r.n ? num(v) : '–'));
        grid.append(cell);
      }
      body.append(grid);
      btn.remove();
    }
    host.append(card);
  }
}

function renderCopy(missing) {
  const versions = state.records.reduce((t, r) => t + r.versions.length, 0);
  const edited = state.records.filter((r) => r.versions.length > 1).length;
  const facts = $('#copyFacts');
  facts.textContent = '';
  for (const [l, v] of [['Submissions kept', state.records.length], ['Versions kept', versions], ['Edited in KoboToolbox', edited], ['No longer in KoboToolbox', missing], ['Syncs', state.syncs.length]]) {
    const d = el('div');
    d.append(el('b', null, NF.format(v)), el('span', null, l));
    facts.append(d);
  }
  const tl = $('#timeline');
  tl.textContent = '';
  for (const s of state.syncs.slice(-5)) {
    const d = el('div', 'tl');
    const c = s.counts;
    d.append(el('b', null, fmtTime(s.syncedAt)), el('span', null, `${NF.format(s.kobo)} in KoboToolbox`),
      el('em', null, `+${c.new} new · ${c.edited} changed · ${c.missing} missing`));
    tl.append(d);
  }
  tl.lastElementChild?.classList.add('now');
}

/* ---------- export ---------- */
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
async function exportCopy() {
  if (!state.uid) return;
  const form = await db.latestForm(state.uid);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  download(`kobo-companion_${state.uid}_${stamp}.json`, JSON.stringify({
    exportedAt: new Date().toISOString(), project: state.uid, form: form?.asset ?? null,
    syncs: state.syncs, submissions: state.records,
  }, null, 2));
  toast('Local copy exported, with every version of every submission.');
}

/* ---------- start ---------- */
const tables = {};
function start() {
  initTooltip();
  $('#relay').value = getRelay();
  if (getToken()) $('#token').placeholder = 'Token saved in this browser';
  $('#remember').checked = !!safe(() => localStorage.getItem(KEYS.token));
  $('#connectForm').addEventListener('submit', connect);
  $('#forget').addEventListener('click', () => { forgetToken(); $('#token').placeholder = ''; toast('Token removed from this browser.'); });
  $('#syncBtn').addEventListener('click', sync);
  $('#exportBtn').addEventListener('click', exportCopy);
  tableToggle($('#dailyTv'), $('#dailyTable'), () => tables.daily());
  render();
  renderLocalProjects();
  const last = safe(() => localStorage.getItem(KEYS.project));
  if (getRelay() && getToken()) connect();
  if (last) openProject(last).then(() => window.scrollTo(0, 0));
}
start();
