// The project list ("Projetos ativos"): one line per project, in short groups, with search.
// Grouping and search rules live in projects.js.
import { $, $$, el, NF } from './charts.js';
import { projectGroups, shownCount } from './projects.js';

const TITLES = {
  local: 'Cópias neste computador', week: 'Últimos 7 dias', month: 'Últimos 30 dias', older: 'Há mais de 30 dias', empty: 'Ainda sem submissões',
  archived: 'Arquivados no Kobo', deleted: 'Apagados do Kobo, só nesta cópia', draft: 'Rascunhos',
};
const MONTH = new Intl.DateTimeFormat('pt-PT', { month: 'short' });
const view = { projects: { active: [], other: [] }, connected: false, open: null, onOpen: () => {} };

function dayLabel(iso) {
  const t = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0 || days === 1) return days ? 'ontem' : 'hoje';
  return `${t.getDate()} ${MONTH.format(t)}${t.getFullYear() === today.getFullYear() ? '' : ` ${t.getFullYear()}`}`;
}

function row(p) {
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
  b.append(el('i', p.hasLocal ? 'saved' : null), el('b', null, p.name), when, count);
  b.addEventListener('click', () => view.onOpen(p.uid));
  return b;
}

function fill(host, groups) {
  const nodes = groups.flatMap((g) => {
    const list = el('ul');
    for (const p of g.projects) { const li = el('li'); li.append(row(p)); list.append(li); }
    return [el('h4', null, TITLES[g.key]), list];
  });
  host.replaceChildren(...nodes);
}

// While searching, matches among archived, deleted and draft projects join the main list.
function draw() {
  const { active, other } = view.projects;
  const total = active.length + other.length;
  const typed = total ? $('#psearch').value.trim() : '';
  const groups = projectGroups(view.projects, typed);
  const shown = typed ? [...groups.active, ...groups.other] : groups.active;
  fill($('#activeList'), shown);
  fill($('#otherList'), typed ? [] : groups.other);
  if (!active.length && !typed) $('#activeList').append(el('p', 'muted', view.connected ? 'Não há projetos publicados nesta conta.' : 'Liga a tua conta para ver os teus projetos.'));
  $('#pconnect').hidden = view.connected;
  const found = shown.reduce((n, g) => n + g.projects.length, 0);
  $('#pfound').textContent = !typed ? '' : found ? `${NF.format(found)} ${found === 1 ? 'projeto encontrado' : 'projetos encontrados'}` : 'Nenhum projeto com esse nome.';
  $('#psearch').hidden = !total;
  $('#activeCount').textContent = active.length ? `${NF.format(active.length)} ${active.length === 1 ? 'projeto' : 'projetos'}` : '';
  $('#pkey').hidden = !view.connected || !shown.some((g) => g.projects.some((p) => p.hasLocal));
  $('#moreCount').textContent = `(${NF.format(other.length)})`;
  $('#moreProjects').hidden = !other.length || !!typed;
}

export function initProjectList(onOpen) {
  view.onOpen = onOpen;
  $('#psearch').addEventListener('input', () => { draw(); $('#activeList').scrollTop = 0; });
}

export function showProjects(projects, { connected, open }) {
  Object.assign(view, { projects, connected, open });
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
