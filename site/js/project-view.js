// Draws the overview of a project (project.js) and switches between the project and the survey.
// The texts also go in the PDF report, so they are impersonal.
import { $, $$, el, NF } from './charts.js';
import { projectOverview } from './project.js';
import { part, share } from './report.js';

const VIEW = 'kc.view';
const DAY = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dayText = (d, year) => DAY.format(new Date(`${d}T00:00:00Z`)) + (year ? ` de ${d.slice(0, 4)}` : '');
const plural = (n, one, many) => `${NF.format(n)} ${n === 1 ? one : many}`;
const listed = (items, and = ' e ') => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')}${and}${items.at(-1)}`);

const TOPICS = { // in a sentence, and as a title
  water: ['a água e o saneamento', 'Água e saneamento'], health: ['a saúde', 'Saúde'], education: ['a educação', 'Educação'], food: ['a alimentação', 'Alimentação'],
  livelihood: ['os meios de vida', 'Meios de vida'], land: ['a terra e os recursos naturais', 'Terra e recursos naturais'], housing: ['a habitação', 'Habitação'], energy: ['a energia', 'Energia'],
  nature: ['as espécies e os habitats', 'Espécies e habitats'], heritage: ['o património', 'Património'], safety: ['a segurança e os conflitos', 'Segurança e conflitos'],
  community: ['a participação e a informação', 'Participação e informação'], project: ['a opinião sobre o projeto', 'O projeto e as obras'],
};
const SUBJECTS = { // when the surveys agree, and when they do not
  benefits: ['Os inquéritos coincidem nos benefícios esperados.', 'Os benefícios esperados mudam de inquérito para inquérito.'],
  concerns: ['Os inquéritos coincidem na maior preocupação.', 'As preocupações mudam de inquérito para inquérito.'],
  complaints: ['Os inquéritos coincidem no canal preferido para queixas.', 'O canal preferido para queixas muda de inquérito para inquérito.'],
};
const PLACES = { 'bairro aldeia': ['bairro ou aldeia', 'bairros e aldeias'], bairro: ['bairro', 'bairros'], aldeia: ['aldeia', 'aldeias'], comunidade: ['comunidade', 'comunidades'] };
const placeNoun = (places) => PLACES[places.noun] ?? ['local', 'locais'];
const KINDS = { interview: ['entrevista', 'entrevistas'], institution: ['entrevista a instituições', 'entrevistas a instituições'], session: ['sessão de grupo', 'sessões de grupo'], record: ['registo', 'registos'] };
const ofKind = (o, kind) => o.surveys.filter((s) => s.kind === kind && s.done);
const kindCounts = (o) => Object.keys(KINDS).map((k) => [k, ofKind(o, k).reduce((n, s) => n + s.done, 0)]).filter(([, n]) => n);

/* ---------- building blocks: everything is inserted as text, never as markup ---------- */
function card(title, help, ...content) {
  const c = el('div', 'card findings');
  const head = el('div', 'chead');
  const text = el('div');
  text.append(el('h3', null, title));
  if (help) text.append(el('p', null, help));
  head.append(text);
  c.append(head, ...content);
  return c;
}

function bullet(strong, rest, small) {
  const li = el('li');
  const body = el('div');
  body.append(el('b', null, strong), rest);
  if (small) body.append(el('small', null, small));
  li.append(body);
  return li;
}

function table(head, rows, total) {
  const box = el('div', 'ptable');
  const t = el('table');
  const line = (cells, tag, cls) => { const r = el('tr', cls); r.append(...cells.map((c) => el(tag, null, typeof c === 'number' ? NF.format(c) : c))); return r; };
  t.append(line(head, 'th'), ...rows.map((r) => line(r, 'td')));
  if (total) t.append(line(total, 'td', 'total'));
  box.append(t);
  return box;
}

/* ---------- the parts ---------- */
function about(o, name) {
  const c = el('div', 'card about');
  c.append(el('h3', null, o.study ?? name));
  if (o.days) {
    const { first, last } = o.days;
    const when = first === last ? `a ${dayText(first, true)}` : `de ${dayText(first, first.slice(0, 4) !== last.slice(0, 4))} a ${dayText(last, true)}`;
    const { list, municipalities, provinces } = o.places;
    const region = municipalities.length && municipalities.length <= 3 ? `${municipalities.length > 1 ? 'dos municípios' : 'do município'} de ${listed(municipalities)}${provinces.length === 1 ? ` (${provinces[0]})` : ''}` : '';
    const where = list.length ? `, em ${plural(list.length, ...placeNoun(o.places))}${region && ` ${region}`}` : '';
    const groups = ofKind(o, 'session').map((s) => s.title);
    const what = listed(kindCounts(o).map(([k, n]) => plural(n, ...KINDS[k]) + (k === 'session' ? ` (${listed(groups)})` : '')));
    c.append(el('p', null, `O trabalho de campo decorreu ${when}${where}. ${what && `Inclui ${what}.`}`));
  }
  if (o.topics.length) c.append(el('p', null, `Estuda ${listed(o.topics.map((t) => TOPICS[t][0]), ', e ')}.`));
  return c;
}

function tiles(o) {
  const { total, places, days } = o;
  const inSessions = ofKind(o, 'session').reduce((n, s) => n + s.people, 0);
  const alone = total.people - inSessions;
  const sexed = total.women + total.men;
  const areas = new Map();
  for (const p of places.list) if (p.area) areas.set(p.area, (areas.get(p.area) ?? 0) + 1);
  const records = ofKind(o, 'record').reduce((n, s) => n + s.done, 0);
  const all = [
    total.people && ['Participações', NF.format(total.people), [alone && plural(alone, 'entrevista', 'entrevistas'), inSessions && plural(inSessions, 'pessoa em sessões', 'pessoas em sessões')].filter(Boolean).join(' e ')],
    !total.people && records && ['Registos', NF.format(records), 'feitos no terreno'],
    sexed && ['Mulheres', part(total.women, sexed), `${NF.format(total.women)} das ${NF.format(sexed)} participações${sexed < total.people ? ' com sexo registado' : ''}`],
    places.list.length && [placeNoun(places)[1].replace(/^./, (c) => c.toUpperCase()), NF.format(places.list.length), [...areas].map(([a, n]) => `${a}: ${n}`).join(' · ')],
    ['Dias de campo', NF.format(days.count), days.span > days.count ? `em ${NF.format(days.span)} dias de calendário` : 'seguidos'],
    o.hours >= 1 && ['Horas de conversa', NF.format(Math.round(o.hours)), 'estimadas pela duração mediana'],
  ].filter(Boolean);
  const host = el('div', 'kpis');
  for (const [l, v, d] of all) { const k = el('div', 'kpi'); k.append(el('div', 'l', l), el('div', 'v', v), el('div', 'd', d)); host.append(k); }
  return host;
}

function heardCard(o) {
  const { total } = o;
  const women = (s) => (s.women + s.men ? `${NF.format(s.women)} (${part(s.women, s.women + s.men)})` : '–');
  const rows = o.surveys.map((s) => [s.title, `${NF.format(s.done)} ${{ session: ['sessão', 'sessões'], record: KINDS.record }[s.kind]?.[s.done === 1 ? 0 : 1] ?? (s.done === 1 ? 'entrevista' : 'entrevistas')}`, s.people ?? '–', women(s)]);
  const notes = [total.members && `As entrevistas descrevem ${plural(total.members, 'pessoa registada', 'pessoas registadas')} nos agregados.`,
    total.unknown && `${plural(total.unknown, 'sessão não indica', 'sessões não indicam')} o número de participantes.`].filter(Boolean);
  const c = card('Quem foi ouvido', 'Quem participou em duas atividades conta duas vezes.', table(['Inquérito', 'Realizados', 'Pessoas', 'Mulheres'], rows, rows.length > 1 ? ['Total', total.done, total.people, women(total)] : null));
  if (notes.length) c.append(el('p', 'note', notes.join(' ')));
  return c;
}

function effortCard(o) {
  const { days, effort, refused } = o;
  const kinds = kindCounts(o).map(([k]) => k);
  const unit = kinds.includes('record') ? 'registos' : kinds.includes('session') ? (kinds.length > 1 ? 'entrevistas ou sessões' : 'sessões') : 'entrevistas';
  const base = ({ sessions }) => (sessions ? ['sessão', 'sessões'] : ['entrevista ou sessão', 'entrevistas ou sessões']);
  const list = el('ul', 'flist');
  const mean = days.mean < 10 ? NF.format(Math.round(days.mean * 10) / 10) : NF.format(Math.round(days.mean));
  list.append(bullet(`${mean} ${unit} por dia`, ` de campo, em média, e ${NF.format(days.busiest.n)} no dia mais intenso, ${dayText(days.busiest.day)}.`));
  if (effort.staff) list.append(bullet(plural(effort.staff, 'pessoa na equipa', 'pessoas na equipa'), ' de campo, pelos nomes ou códigos escritos nos formulários.'));
  const { languages, interpreted } = effort;
  if (languages.rows.length) {
    const top = languages.rows.slice(0, 3).map((r) => `${r.label} em ${NF.format(r.n)} (${part(r.n, languages.base)})`);
    list.append(bullet(plural(languages.rows.length, 'língua usada', 'línguas usadas'), ` em ${plural(languages.base, ...base(languages))}: ${listed(top)}${languages.rows.length > 3 ? ', entre outras' : ''}.`
      + (interpreted.n ? ` Houve interpretação em ${share(interpreted.n, interpreted.base)}.` : '')));
  }
  if (refused.n) list.append(bullet(`${NF.format(refused.n)} de ${NF.format(refused.of)} contactos`, ` não deram entrevista (${part(refused.n, refused.of)}).`));
  for (const l of effort.leaders) list.append(bullet('Líderes presentes', ` nas ${plural(l.base, 'sessão', 'sessões')} de «${l.title}»: ${listed(l.rows.slice(0, 4).map((r) => `${r.label} em ${NF.format(r.n)} (${part(r.n, l.base)})`))}.`));
  return card('O que implicou', 'O esforço de recolha, a partir dos registos de campo.', list);
}

function placesCard(o) {
  const { list, without, asked } = o.places;
  if (!list.length) return null;
  const used = o.surveys.map((s, i) => i).filter((i) => asked[i] && o.surveys[i].done);
  const missing = list.filter((p) => used.some((i) => !p.counts[i]));
  const area = list.some((p) => p.area);
  const row = (label, zone, counts) => [label, ...(area ? [zone] : []), ...used.map((i) => counts[i])];
  const rows = list.map((p) => row(p.label, p.area ?? '', p.counts));
  if (without) rows.push(row('Sem local indicado', '', without));
  const reach = used.length < 2 || list.length < 2 ? '' : missing.length ? ` ${missing.length === 1 ? 'Num deles falta' : `Em ${NF.format(missing.length)} deles falta`} pelo menos um dos inquéritos.` : ` Todos os inquéritos chegaram aos ${NF.format(list.length)} locais.`;
  return card('Onde se trabalhou', `Entrevistas, sessões ou registos em cada local.${reach}`,
    table(['Local', ...(area ? ['Zona'] : []), ...used.map((i) => o.surveys[i].title)], rows, rows.length > 1 ? row('Total', '', o.surveys.map((s) => s.done)) : null));
}

const answers = (rows) => (rows.length > 3 ? `empate entre ${rows.length} respostas` : listed(rows.map((r) => `«${r.label}»`)));
function comparison(c) {
  const [agree, differ] = SUBJECTS[c.key] ?? [`${c.question} Os inquéritos coincidem.`, `${c.question} A resposta muda de inquérito para inquérito.`];
  const apart = c.parts.filter((p) => p.apart).map((p) => `«${p.title}»`);
  const note = apart.length && apart.length < c.parts.length ? ` · ${listed(apart)} com outras opções de resposta` : '';
  if (c.shared.length) {
    return bullet(agree, ` ${listed(c.shared.map((l) => `«${l}»`))} ${c.shared.length > 1 ? 'são as respostas mais dadas' : 'é a resposta mais dada'} ${c.parts.length > 2 ? `nos ${c.parts.length}` : 'nos dois'} que o perguntam.`,
      c.parts.map((p) => `${p.title}: ${listed(p.counts.map((n) => share(n, p.base)))}`).join(' · ') + note);
  }
  return bullet(differ, ` ${c.parts.map((p) => `${p.title}: ${answers(p.top)}`).join('. ')}.`, c.parts.map((p) => `${p.title}: ${share(p.top[0].n, p.base)}${p.top.length > 1 ? ' cada' : ''}`).join(' · ') + note);
}

function resultsCard(o) {
  if (!o.total.done) return card('Principais resultados do projeto', null, el('p', 'muted', 'Os resultados aparecem aqui depois da primeira submissão.'));
  const themes = el('div', 'themes');
  for (const t of o.results) {
    const row = el('div', 'theme');
    const body = el('div');
    for (const { title, result: r } of t.rows) {
      const line = el('div', 'res of');
      const ask = el('span', null, r.question.label);
      ask.title = r.question.label;
      line.append(el('em', null, title), ask, el('strong', null, r.tied.length > 1 ? `Empate: ${answers(r.tied).replace('empate ', '')}` : r.top.label), el('b', null, share(r.top.n, r.base)));
      body.append(line);
    }
    row.append(el('h4', null, TOPICS[t.key]?.[1] ?? 'Respostas mais claras'), body);
    themes.append(row);
  }
  const c = card('Principais resultados do projeto', 'O que os inquéritos dizem sobre os mesmos assuntos, por regras fixas e sem IA. Os resultados de inquéritos diferentes comparam-se, mas nunca se somam.'
    + (ofKind(o, 'session').length ? ' Nas sessões de grupo, a percentagem é de sessões e não de pessoas.' : ''));
  if (o.comparisons.length) { const list = el('ul', 'flist'); list.append(...o.comparisons.map(comparison)); c.append(list); }
  if (o.results.length) c.append(themes, el('p', 'note', 'Em cada tema aparece, por inquérito, a pergunta de resposta mais clara, que não é necessariamente a mais importante para o estudo.'));
  if (!o.comparisons.length && !o.results.length) c.append(el('p', 'muted', 'Não há perguntas de escolha com respostas para resumir aqui. As respostas abertas analisam-se em cada inquérito, na secção de IA.'));
  return c;
}

/* ---------- drawing and switching ---------- */
// surveys: [{ title, form, subs }]. warning: what is missing from the totals, if anything. Returns the overview.
export function drawProject({ name, surveys, note, warning }) {
  const o = projectOverview(surveys);
  const pair = el('div', 'pair');
  if (o.days) pair.append(heardCard(o), effortCard(o));
  const parts = [about(o, name), ...(o.days ? [tiles(o), pair, placesCard(o)] : []), resultsCard(o)].filter(Boolean);
  if (warning) { const w = el('p', 'pwarn', warning); w.setAttribute('role', 'status'); parts.unshift(w); }
  $('#projectView').replaceChildren(...parts);
  $('#projectNote').textContent = note;
  return o;
}

export const OVERVIEW = { project: 'Visão geral do projeto', survey: 'Visão geral do inquérito' };

// The whole page shows the list of projects, the open project or the open survey. Kept only so that a reload stays there.
let view = null;
export function setView(next) {
  view = next;
  try { localStorage.setItem(VIEW, next); } catch { /* not remembered after a reload */ }
}
function wanted() {
  if (view) return view;
  try { return ['list', 'project'].find((v) => v === localStorage.getItem(VIEW)) ?? 'survey'; } catch { return 'survey'; }
}

let onSurvey = () => {};
let tabs = ''; // what the survey tabs show, so that a sync in the background does not draw them again
let pressed = null;

function drawTabs(surveys) {
  const now = JSON.stringify(surveys.map((s) => [s.uid, s.title]));
  if (now === tabs) return;
  tabs = now;
  pressed = null;
  $('#surveyTabs').replaceChildren(...surveys.map(({ uid, title }) => {
    const b = el('button');
    b.type = 'button';
    b.title = title;
    b.dataset.uid = uid;
    b.append(el('b', null, title));
    b.addEventListener('click', () => onSurvey(uid));
    return b;
  }));
}

// project: the name of the open one, if any. surveys: its tabs. open: the uid of the open survey. With nothing open
// there is only the list, and a survey without a project has no project to show. Returns the view.
export function showView({ project, surveys = [], open = null }) {
  const now = !open ? 'list' : !project && wanted() === 'project' ? 'survey' : wanted();
  document.body.dataset.view = now;
  drawTabs(surveys);
  const tab = $('#viewTabs [data-view=project]');
  tab.hidden = !project;
  tab.title = project ?? '';
  tab.querySelector('b').textContent = project ?? '';
  $('#tabsLabel').hidden = !surveys.length;
  $('#tabsLabel').textContent = project ? 'Inquéritos' : 'Inquérito';
  for (const b of $$('#viewTabs button')) b.setAttribute('aria-pressed', String(b.dataset.uid ? now === 'survey' && b.dataset.uid === open : b.dataset.view === now));
  const chosen = $('#viewTabs [aria-pressed=true]');
  if (chosen !== pressed && now !== 'list') { // when the tabs do not all fit
    const strip = $('#strip');
    strip.scrollTo({ left: chosen.offsetLeft - strip.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2 });
  }
  pressed = chosen;
  if (now !== 'list') $('#overview h2').textContent = OVERVIEW[now];
  for (const id of ['#projectView', '#projectNote', '#projectPdf']) $(id).hidden = now !== 'project';
  for (const id of ['#surveyView', '#analysisNote']) $(id).hidden = now !== 'survey';
  return now;
}

export function initProjectView(onChange, openSurvey) {
  onSurvey = openSurvey;
  for (const b of $$('#viewTabs [data-view]')) b.addEventListener('click', () => onChange(b.dataset.view));
}
