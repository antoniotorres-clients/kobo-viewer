// The PDF report: a dialog to choose the sections, and a printed copy of what the page shows. The browser's
// print window saves it as PDF. Only clones are changed, and nothing is requested from any server or AI.
import { $, $$, el } from './charts.js';
import { OVERVIEW } from './project-view.js';
import { LOCALE, tx } from './i18n.js';

const chosen = new Map(); // ticks by section, kept while the same survey is open
let source = null;        // { uid, title, mapImage }; title: the whole name, for the file

/* ---------- what can go in the report ---------- */
const shown = (id) => !$(id).hidden;
const heading = (id) => $(`${id} h2`).textContent;
const clone = (selector) => [$(selector).cloneNode(true)];

// The project view prints only the project, under its own title.
// off: not ticked at first. The map shows where the houses are, and a PDF tends to be passed on.
function parts() {
  if (document.body.dataset.kind === 'count') return countParts();
  const themes = $$('#qgroups > .qgroup').map((group, i) => ({ key: `theme ${i} ${group.querySelector('b').textContent}`, label: group.querySelector('b').textContent,
    note: `${group.querySelectorAll('.qgrid > .card').length}`, build: () => [themeCopy(group)] }));
  if (document.body.dataset.view === 'project') return [{ key: 'only project', label: OVERVIEW.project, build: () => overviewCopy('project') }];
  return [
    !$('#viewTabs [data-view=project]').hidden && $('#projectView').hasChildNodes() && { key: 'project', label: OVERVIEW.project, build: () => overviewCopy('project') },
    { key: 'overview', label: OVERVIEW.survey, build: () => overviewCopy('survey') },
    { key: 'collection', label: heading('#collection'), build: () => clone('#collection') },
    themes.length && { key: 'questions', label: heading('#questions'), children: themes, build: () => [el('h2', 'ptitle', heading('#questions'))] },
    shown('#members') && { key: 'members', label: heading('#members'), build: () => clone('#members') },
    shown('#crosstabs') && shown('#crossMain') && shown('#crossResult') && { key: 'crosstabs', label: heading('#crosstabs'), note: tx`o que está escolhido na página`, build: crossCopy },
    shown('#crosstabs') && shown('#groupCross') && shown('#groupCrossResult') && { key: 'group crosstabs', label: tx`Cruzamentos dentro de um grupo`, note: tx`o que está escolhido na página`, build: groupCrossCopy },
    shown('#map') && shown('#mapPanel') && { key: 'map', label: heading('#map'), note: tx`mostra a localização das entrevistas`, off: true, build: mapCopy },
    shown('#ai') && $('#aiReport').hasChildNodes() && { key: 'report', label: tx`Análise com IA: análise geral`, build: () => aiCopy(tx`Análise com IA`, '#aiReport') },
    shown('#ai') && shown('#openPart') && $('#openResult').hasChildNodes() && { key: 'answers', label: tx`Análise com IA: respostas abertas`, note: tx`a pergunta escolhida na página`,
      build: () => aiCopy(tx`Respostas abertas: ${optionText('#openQuestion').replace(/ \([^()]*\)$/, '')}`, '#openResult') },
    { key: 'quality', label: heading('#quality'), build: () => clone('#quality') },
    { key: 'copy', label: heading('#copy'), off: true, build: () => clone('#copy') },
  ].filter(Boolean);
}

// A count project (count-view.js): its own sections, then the quality and the local copy, as the page shows them.
function countParts() {
  const part = (id) => ({ key: id, label: heading(id), build: () => clone(id) });
  return [part('#countOverview'), part('#countPoints'),
    shown('#countMapPanel') && { key: 'count map', label: heading('#countMap'), note: tx`mostra os locais de contagem`, off: true, build: countMapCopy },
    ...['#countDay', '#countWho', '#countSessions'].map(part),
    { key: 'quality', label: heading('#quality'), build: () => clone('#quality') },
    { key: 'copy', label: heading('#copy'), off: true, build: () => clone('#copy') }].filter(Boolean);
}

async function countMapCopy() {
  const copy = $('#countMap').cloneNode(true);
  const image = el('img');
  image.alt = '';
  image.src = await source.mapImage();
  await image.decode();
  copy.querySelector('#countMapCanvas').replaceWith(image, ...[...copy.querySelectorAll('.mapcredits')].map((c) => el('p', 'pcredits', c.textContent)));
  copy.querySelector('.mapbar')?.remove();
  return [copy];
}

// The page shows the project or the survey. Either can be printed, whichever is on the screen.
function overviewCopy(view) {
  const copy = $('#overview').cloneNode(true);
  for (const id of ['#projectView', '#projectNote']) copy.querySelector(id).hidden = view !== 'project';
  for (const id of ['#surveyView', '#analysisNote']) copy.querySelector(id).hidden = view !== 'survey';
  copy.querySelector('h2').textContent = OVERVIEW[view];
  return [copy];
}

const optionText = (select) => $(select).selectedOptions[0]?.textContent ?? '';

// Closed themes are printed open, and a search on the page leaves nothing out.
function themeCopy(group) {
  const box = el('div', 'ptheme');
  const grid = group.querySelector('.qgrid').cloneNode(true);
  for (const card of grid.children) card.hidden = false;
  box.append(el('h3', null, group.querySelector('b').textContent), grid);
  return box;
}

// The lists used to choose the two questions are not printed, so their names go in the text.
function crossCopy() {
  const copy = $('#crosstabs').cloneNode(true);
  copy.querySelector('#groupCross').remove(); // printed in a part of its own
  copy.querySelector('.shead p').textContent = tx`«${optionText('#crossAnswer')}» por «${optionText('#crossGroup')}»`;
  return [copy];
}

// The crosstab inside one repeat group, under the heading of the section, with the group named when there are several.
function groupCrossCopy() {
  const copy = $('#crosstabs').cloneNode(true);
  copy.querySelector('#crossMain').remove();
  const group = $('#groupCrossAnswer').selectedOptions[0]?.parentElement;
  copy.querySelector('.shead p').textContent = group?.tagName === 'OPTGROUP'
    ? tx`«${optionText('#groupCrossAnswer')}» por «${optionText('#groupCrossGroup')}», em «${group.label}»`
    : tx`«${optionText('#groupCrossAnswer')}» por «${optionText('#groupCrossGroup')}»`;
  return [copy];
}

async function mapCopy() {
  const copy = $('#map').cloneNode(true);
  const image = el('img');
  image.alt = '';
  image.src = await source.mapImage();
  await image.decode();
  const colour = $('#mapColour').value;
  copy.querySelector('#mapCanvas').replaceWith(image, ...[...copy.querySelectorAll('.mapcredits')].map((c) => el('p', 'pcredits', c.textContent)),
    ...(colour ? [el('p', 'note', tx`Cor dos pontos: ${optionText('#mapColour')}`)] : []));
  return [copy];
}

function aiCopy(title, host) {
  const card = el('div', 'card');
  card.append($(host).cloneNode(true));
  return [el('h2', 'ptitle', title), card];
}

/* ---------- printing ---------- */
// Controls and tables opened on the page stay out; the crosstab is a table by nature.
function tidy(node) {
  for (const n of node.querySelectorAll('[hidden], .noprint, button:not(.theme button), .mapbar, .tv:not(#crossTable):not(#groupCrossTable), .auto')) n.remove();
  for (const b of node.querySelectorAll('.theme button')) b.replaceWith(b.textContent);
  for (const d of node.querySelectorAll('details')) d.open = true;
  for (const n of node.querySelectorAll('[tabindex]')) n.removeAttribute('tabindex');
}

let pageTitle = null;
function clear() {
  $('.printout')?.remove();
  document.body.classList.remove('reporting');
  if (pageTitle !== null) document.title = pageTitle;
  pageTitle = null;
}

async function printReport(list) {
  clear();
  const { uid, title } = source;
  const out = el('div', 'printout');
  const head = el('header');
  head.append($('#heroProject').cloneNode(true), el('h1', null, $('#heroTitle').textContent), $('#heroMeta').cloneNode(true),
    el('p', null, tx`${$('#heroNum').textContent} ${$('#heroLbl').textContent}, ${$('#heroSub').textContent}. Relatório de ${new Date().toLocaleDateString(LOCALE)}.`));
  out.append(head);
  for (const part of list) out.append(...await part.build());
  if (source.uid !== uid) return; // another survey was opened while the map was drawn
  tidy(out);
  document.body.append(out);
  document.body.classList.add('reporting');
  pageTitle = document.title;
  document.title = tx`${title} - relatório`; // the name suggested for the file
  window.print();
}

/* ---------- dialog ---------- */
function tick(part, isChild) {
  const label = el('label', isChild ? 'check sub' : 'check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = chosen.get(part.key) ?? !part.off;
  const text = el('span', null, part.label);
  if (part.note) text.append(el('small', null, isChild ? ` (${part.note})` : ` · ${part.note}`));
  label.append(box, text);
  part.box = box;
  return label;
}

let offered = [];
// A section with themes follows them: ticked when all are, half ticked when only some are.
function update() {
  for (const part of offered.filter((p) => p.children)) {
    const on = part.children.filter((c) => c.box.checked).length;
    part.box.checked = on === part.children.length;
    part.box.indeterminate = on > 0 && on < part.children.length;
  }
  for (const part of offered.flatMap((p) => p.children ?? [p])) chosen.set(part.key, part.box.checked);
  $('#printRun').disabled = !offered.some((p) => p.box.checked || p.box.indeterminate);
}

const setAll = (on) => { for (const p of offered.flatMap((x) => x.children ?? [x])) p.box.checked = on; update(); };

// given: { uid, title, mapImage }. mapImage returns the map on the screen as an image address.
export function openReport(given) {
  if (source?.uid !== given.uid) chosen.clear();
  source = given;
  offered = parts();
  const host = $('#printParts');
  host.textContent = '';
  for (const part of offered) {
    host.append(tick(part));
    if (!part.children) continue;
    part.box.addEventListener('change', () => { for (const c of part.children) c.box.checked = part.box.checked; });
    const group = el('div', 'subs');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', part.label);
    group.append(...part.children.map((c) => tick(c, true)));
    host.append(group);
  }
  $('#printError').hidden = true;
  update();
  $('#print').showModal();
}

export function initReport() {
  $('#printParts').addEventListener('change', update); // after the listener of a section with themes
  $('#printAll').addEventListener('click', () => setAll(true));
  $('#printNone').addEventListener('click', () => setAll(false));
  $('#printRun').addEventListener('click', async () => {
    const list = offered.filter((p) => p.box.checked || p.box.indeterminate).flatMap((p) => [p, ...(p.children ?? []).filter((c) => c.box.checked)]);
    $('#printRun').disabled = true;
    try {
      await printReport(list);
      $('#print').close();
    } catch {
      clear();
      $('#printError').textContent = tx`Não foi possível preparar o relatório. Se escolheste o mapa, espera que acabe de carregar ou tira-o da lista.`;
      $('#printError').hidden = false;
    } finally {
      $('#printRun').disabled = false;
    }
  });
  addEventListener('afterprint', clear);
}
