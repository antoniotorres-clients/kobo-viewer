// The list under "Projetos": the surveys of each project, one line each, with search.
// Grouping and search rules live in projects.js.
import { $, $$, el, NF } from './charts.js';
import { shownCount, surveyGroups } from './projects.js';

const STATES = { archived: 'Arquivados no Kobo', deleted: 'Apagados do Kobo, só nesta cópia', draft: 'Rascunhos' };
const MONTH = new Intl.DateTimeFormat('pt-PT', { month: 'short' });
const view = { surveys: { active: [], other: [] }, connected: false, open: null, onOpen: () => {} };

function dayLabel(iso) {
  const t = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0 || days === 1) return days ? 'ontem' : 'hoje';
  return `${t.getDate()} ${MONTH.format(t)}${t.getFullYear() === today.getFullYear() ? '' : ` ${t.getFullYear()}`}`;
}

// Under its project a survey needs only its title. Elsewhere it keeps the whole name.
function row(p, title) {
  const b = el('button', 'prow');
  b.type = 'button';
  b.dataset.uid = p.uid;
  b.title = p.name;
  if (p.uid === view.open) b.setAttribute('aria-current', 'true');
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

function heading(g, whole) {
  if (g.state) return el('h4', null, STATES[g.state]);
  if (!g.project) return el('h4', null, 'Sem projeto');
  const h = el('h4', 'proj', g.project.name);
  if (whole) h.append(el('span', null, countOf(g.surveys.length, 'inquérito', 'inquéritos')));
  return h;
}

// whole: every survey of each project is listed, so their number can be shown.
function fill(host, groups, whole = true) {
  const nodes = groups.flatMap((g) => {
    const list = el('ul');
    for (const p of g.surveys) { const li = el('li'); li.append(row(p, g.project ? p.title : p.name)); list.append(li); }
    return [heading(g, whole), list];
  });
  host.replaceChildren(...nodes);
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

export function initProjectList(onOpen) {
  view.onOpen = onOpen;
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

export function markOpen(uid) {
  view.open = uid;
  for (const b of $$('.prow')) { if (b.dataset.uid === uid) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
}
