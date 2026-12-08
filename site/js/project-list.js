// The list under "Projetos": one line per project, then the surveys without one. The search also lists the
// surveys that match, under their project.
// Grouping and search rules live in projects.js.
import { $, $$, el, NF } from './charts.js';
import { projectMembers, shownCount, surveyGroups } from './projects.js';

const STATES = { archived: 'Arquivados no Kobo', deleted: 'Apagados do Kobo, só nesta cópia', draft: 'Rascunhos' };
const MONTH = new Intl.DateTimeFormat('pt-PT', { month: 'short' });
const view = { surveys: { active: [], other: [] }, connected: false, open: null, openProject: null, onOpen: () => {}, onProject: () => {} };

function dayLabel(iso) {
  const t = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0 || days === 1) return days ? 'ontem' : 'hoje';
  return `${t.getDate()} ${MONTH.format(t)}${t.getFullYear() === today.getFullYear() ? '' : ` ${t.getFullYear()}`}`;
}

// What is marked as open: the survey and its project.
const isOpen = (b) => (b.dataset.project ? b.dataset.project === view.openProject : b.dataset.uid === view.open);
const setCurrent = (b, on) => { if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); };

// Under its project a survey needs only its title. Elsewhere it keeps the whole name.
function row(p, title) {
  const b = el('button', 'prow');
  b.type = 'button';
  b.dataset.uid = p.uid;
  b.title = p.name;
  setCurrent(b, isOpen(b));
  const { n, source } = shownCount(p);
  const count = el('span', 'n', NF.format(n));
  count.append(el('span', 'sr', `${n === 1 ? ' submissão' : ' submissões'}${source === 'local' ? ' à data da última sincronização' : ''}${p.hasLocal ? ', com cópia neste computador' : ''}`));
  const when = el('span', 'when', p.last ? dayLabel(p.last) : '');
  if (p.last) when.prepend(el('span', 'sr', 'última submissão: '));
  b.append(el('i', p.hasLocal ? 'saved' : null), el('b', null, title), when, count);
  b.addEventListener('click', () => view.onOpen(p.uid));
  return b;
}

const countOf = (n, one, many) => `${NF.format(n)} ${n === 1 ? one : many}`;

const newest = (surveys) => surveys.map((s) => s.last).filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];

// Counts the same surveys that become tabs when the project opens.
function projectRow({ project }) {
  const members = projectMembers(view.surveys, project.key);
  const last = newest(members.filter((s) => s.state !== 'archived')); // the order of the list
  const saved = members.every((s) => s.hasLocal);
  const b = el('button', 'prow proj');
  b.type = 'button';
  b.dataset.project = project.key;
  setCurrent(b, isOpen(b));
  const when = el('span', 'when', last ? dayLabel(last) : '');
  if (last) when.prepend(el('span', 'sr', 'última submissão: '));
  const count = el('span', 'n', countOf(members.length, 'inquérito', 'inquéritos'));
  if (saved) count.append(el('span', 'sr', ', com cópia neste computador'));
  b.append(el('i', saved ? 'saved' : null), el('b', null, project.name), when, count);
  b.addEventListener('click', () => view.onProject(project.key));
  return b;
}

// whole: nothing was searched, so a project is a single line.
function fill(host, groups, whole = true) {
  host.replaceChildren(...groups.flatMap((g) => {
    const head = g.project ? projectRow(g) : g.state ? el('h4', null, STATES[g.state]) : el('h4', null, 'Sem projeto');
    if (g.project && whole) return [head];
    const list = el('ul', g.project ? 'in' : null);
    for (const p of g.surveys) { const li = el('li'); li.append(row(p, g.project ? p.title : p.name)); list.append(li); }
    return [head, list];
  }));
}

// While searching, matches among archived, deleted and draft surveys join the main list.
function draw() {
  const { active, other } = view.surveys;
  const total = active.length + other.length;
  const typed = total ? $('#psearch').value.trim() : '';
  const groups = surveyGroups(view.surveys, typed);
  const shown = typed ? [...groups.active, ...groups.other] : groups.active;
  fill($('#activeList'), shown, !typed);
  fill($('#otherList'), typed ? [] : groups.other);
  if (!active.length && !typed) $('#activeList').append(el('p', 'muted', view.connected ? 'Não há inquéritos publicados nesta conta.' : 'Liga a tua conta para ver os teus projetos.'));
  $('#pconnect').hidden = view.connected;
  const found = shown.reduce((n, g) => n + g.surveys.length, 0);
  $('#pfound').textContent = !typed ? '' : found ? countOf(found, 'inquérito encontrado', 'inquéritos encontrados') : 'Nenhum projeto ou inquérito com esse nome.';
  $('#psearch').hidden = !total;
  const projects = new Set(active.map((s) => s.project?.key).filter(Boolean)).size;
  $('#activeCount').textContent = [projects && countOf(projects, 'projeto', 'projetos'), active.length && countOf(active.length, 'inquérito', 'inquéritos')].filter(Boolean).join(' · ');
  $('#pcode').hidden = !!typed || active.every((s) => s.project);
  $('#pkey').hidden = !view.connected || !shown.some((g) => g.surveys.some((p) => p.hasLocal));
  $('#moreCount').textContent = `(${NF.format(other.length)})`;
  $('#moreProjects').hidden = !other.length || !!typed;
}

export function initProjectList(onOpen, onProject) {
  Object.assign(view, { onOpen, onProject });
  $('#psearch').addEventListener('input', () => { draw(); $('#activeList').scrollTop = 0; });
}

export function showSurveys(surveys, { connected, open }) {
  Object.assign(view, { surveys, connected, open });
  draw();
}

export function showListLoading() {
  $('#pconnect').hidden = true;
  $('#activeList').replaceChildren(el('p', 'muted', 'A carregar projetos…'));
}

// project: the key of the open project.
export function markOpen(uid, project = null) {
  Object.assign(view, { open: uid, openProject: project });
  for (const b of $$('.prow')) setCurrent(b, isOpen(b));
}

// Ready to type. The last search stays, selected, so typing replaces it. Not with touch: the keyboard would cover the list.
export function readySearch() {
  if (!matchMedia('(pointer: fine)').matches) return;
  $('#psearch').focus({ preventScroll: true });
  $('#psearch').select();
}
