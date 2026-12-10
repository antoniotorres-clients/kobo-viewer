// The count screen: one page for a Field Counter project, its surveys added up (count.js). Shown only when every survey of
// the project is a count form (kind.js); the survey pages never call this file. Every value from Kobo is inserted as text.
import { $, $$, el, NF, columns, drawTable, hbars } from './charts.js';
import { countFigures, hhmm } from './count.js';
import { share } from './report.js';
import { isOn } from './settings.js';
import { openReport } from './print.js';
import { createMap } from './map.js';
import { LOCALE, tx } from './i18n.js';

// The form's fields never change, so their answers have the page's own names, in the language of the page.
const NAMES = {
  zone: { inside: tx`Dentro`, outside: tx`Fora` },
  gender: { female: tx`Mulheres`, male: tx`Homens`, na: tx`Entregas (sem género)` },
  age: { child: tx`Crianças`, teen: tx`Adolescentes`, adult: tx`Adultos`, senior: tx`Idosos`, wheelchair: tx`Cadeira de rodas`, delivery: tx`Entregas` },
  weather: { sunny: tx`Sol`, cloudy: tx`Nublado`, rain: tx`Chuva`, wind: tx`Vento` },
};
let choices = {}; // the form's own labels, for an answer the page does not know
const LISTS = { zone: 'events/zone', gender: 'events/gender', age: 'events/age', weather: 'weather' };
const name = (field, code) => NAMES[field][code] ?? choices[field]?.get(code) ?? code;
function readChoices(form) {
  choices = {};
  for (const [field, path] of Object.entries(LISTS)) {
    const q = [...(form?.questions ?? []), ...(form?.repeats ?? []).flatMap((r) => r.questions)].find((x) => x.path === path);
    choices[field] = new Map((form?.choices?.[q?.list] ?? []).map((c) => [c.name, c.label]));
  }
}

const WEEKDAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat(LOCALE, { month: 'short', timeZone: 'UTC' });
const at = (day) => new Date(`${day}T00:00:00Z`);
const shortDay = (day) => (day ? `${at(day).getUTCDate()} ${MONTH.format(at(day))}` : '–'); // "9 dez.", as on the survey pages
const dayName = (day) => (day ? `${WEEKDAY.format(at(day))}, ${shortDay(day)}` : '–');
const capital = (text) => text.charAt(0).toLocaleUpperCase(LOCALE) + text.slice(1);
const plural = (n, one, many) => `${NF.format(n)} ${n === 1 ? one : many}`;
const perHour = (r) => (r === null || r === undefined ? '–' : NF.format(Math.round(r)));
const hoursOf = (minutes) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(minutes / 60);
const hourSpan = (h) => tx`${h}h-${(h + 1) % 24}h`;

// In presentation mode the counters' names give way to numbers.
let counters = [];
const counter = (who) => (!who ? '–' : isOn('presentation') ? tx`Contador ${counters.indexOf(who) + 1}` : who);

function table(cls, head, rows, total) {
  const host = el('div', `ptable ${cls ?? ''}`.trim());
  drawTable(host, { head, rows });
  if (total) {
    const tr = el('tr', 'total');
    total.forEach((c, i) => tr.append(el('td', i ? 'num' : null, c)));
    host.querySelector('tbody').append(tr);
  }
  return host;
}
function card(title, sub, ...body) {
  const c = el('div', 'card');
  const head = el('div', 'chead');
  const words = el('div');
  words.append(el('h3', null, title));
  if (sub) words.append(el('p', null, sub));
  head.append(words);
  c.append(head, ...body);
  return c;
}
function sentence(parts, small) {
  const li = el('li');
  const body = el('div');
  for (const p of parts) body.append(Array.isArray(p) ? el('b', null, p[0]) : p);
  if (small) body.append(el('small', null, small));
  li.append(body);
  return li;
}

/* ---------- the sections ---------- */
function overview(f) {
  const tiles = el('div', 'kpis');
  for (const [l, v, d] of [
    [tx`Peões contados`, NF.format(f.taps), tx`um toque na app por peão`],
    [tx`Sessões`, NF.format(f.sessions), tx`em ${plural(f.points.length, tx`ponto`, tx`pontos`)}, ${plural(f.days.length, tx`dia`, tx`dias`)}`],
    [tx`Horas de contagem`, hoursOf(f.minutes), tx`somando todas as sessões`],
    [tx`Média por hora`, perHour(f.rate), tx`peões por hora de contagem`],
    [tx`Hora com mais movimento`, f.peak ? hourSpan(f.peak.hour) : '–', f.peak ? tx`${perHour(f.peak.rate)} peões por hora` : ''],
  ]) {
    const k = el('div', 'kpi');
    k.append(el('div', 'l', l), el('div', 'v', v), el('div', 'd', d));
    tiles.append(k);
  }

  const list = el('ul', 'flist');
  if (!f.taps) list.append(sentence([tx`As sessões ainda não têm peões contados.`]));
  else {
    list.append(sentence([[plural(f.taps, tx`peão contado`, tx`peões contados`)], tx` em ${plural(f.sessions, tx`sessão`, tx`sessões`)}, ao longo de ${hoursOf(f.minutes)} horas: em média `, [perHour(f.rate)], tx` por hora.`]));
    const zoneBase = f.zone.reduce((t, z) => t + z.n, 0);
    const inside = f.zone.find((z) => z.code === 'inside');
    if (inside) list.append(sentence([tx`Dentro da zona: `, [share(inside.n, zoneBase)], '.']));
    const ages = f.age.slice(0, 2);
    const ageBase = f.age.reduce((t, a) => t + a.n, 0);
    if (ages.length) list.append(sentence([tx`Grupo mais contado: `, [name('age', ages[0].code)], `, ${share(ages[0].n, ageBase)}.`], ages[1] ? tx`A seguir: ${name('age', ages[1].code)}, ${share(ages[1].n, ageBase)}.` : null));
    const women = f.genderPeople.find((g) => g.code === 'female');
    if (women && f.people) list.append(sentence([tx`Mulheres: `, [share(women.n, f.people)], tx`, sem contar as entregas.`]));
    const byRate = f.points.filter((p) => p.rate !== null).sort((a, b) => b.rate - a.rate);
    if (byRate.length > 1) list.append(sentence([tx`Ponto com mais movimento: `, [byRate[0].name], tx`, com ${perHour(byRate[0].rate)} peões por hora.`], tx`O de menos movimento: ${byRate.at(-1).name}, com ${perHour(byRate.at(-1).rate)} por hora.`));
    if (f.days.length > 1) {
      const busiest = [...f.days].filter((d) => d.rate !== null).sort((a, b) => b.rate - a.rate);
      if (busiest.length > 1) list.append(sentence([tx`Dia com mais movimento: `, [dayName(busiest[0].day)], tx`, com ${perHour(busiest[0].rate)} peões por hora.`],
        busiest.slice(1).map((d) => tx`${capital(dayName(d.day))}: ${perHour(d.rate)} por hora.`).join(' ')));
    }
    if (f.peak) list.append(sentence([tx`Hora com mais movimento: `, [hourSpan(f.peak.hour)], tx`, com ${perHour(f.peak.rate)} peões por hora.`]));
    const look = [f.short && plural(f.short, tx`sessão curta`, tx`sessões curtas`), f.continued && plural(f.continued, tx`contagem feita em várias partes`, tx`contagens feitas em várias partes`),
      f.differs && plural(f.differs, tx`sessão com um total diferente dos toques recebidos`, tx`sessões com um total diferente dos toques recebidos`)].filter(Boolean);
    if (look.length) list.append(sentence([tx`A ver nas sessões: `, look.join('; '), '.']));
  }
  const results = card(tx`Principais resultados`, tx`Escolhidos por regras fixas a partir dos peões contados, sem IA. As médias por hora tornam comparáveis sessões de durações diferentes.`, list);
  results.classList.add('findings');
  return [tiles, results];
}

function points(f) {
  const days = f.days.map((d) => d.day);
  const cell = (g) => (g ? tx`${NF.format(g.taps)} · ${perHour(g.rate)}/h` : '–');
  const byDay = table('', [tx`Ponto`, ...days.map(shortDay), tx`Total`],
    f.points.map((p) => [p.name, ...days.map((d) => cell(f.pointDay(p.key, d))), cell(p)]),
    [tx`Total`, ...f.days.map((d) => cell(d)), cell({ taps: f.taps, rate: f.rate })]);
  const bySlot = table('', [tx`Ponto`, ...f.slots],
    f.points.map((p) => [p.name, ...f.slots.map((s) => perHour(f.pointSlot(p.key, s)?.rate))]));
  return [
    card(tx`Por ponto e dia`, tx`Peões contados · peões por hora de contagem`, byDay),
    card(tx`Por ponto e horário`, tx`Peões por hora, em cada horário de início das sessões, somando os dias`, bySlot),
  ];
}

function through(f) {
  const cards = [];
  const bars = (profile) => profile.filter((h) => h.minutes > 0).map((h) => ({ label: `${h.hour}h`, value: Math.round(h.rate ?? 0),
    tip: [{ v: tx`${perHour(h.rate)} peões por hora`, l: tx`${hourSpan(h.hour)} · ${NF.format(h.taps)} em ${NF.format(Math.round(h.minutes))} minutos` }] }));
  const each = f.days.length > 1 && f.days.length <= 4 ? f.days.map((d) => [capital(dayName(d.day)), f.dayProfile(d.day)]) : [];
  for (const [title, profile] of [[tx`Todos os dias`, f.profile], ...each]) {
    const host = el('div');
    columns(host, bars(profile), 180);
    cards.push(card(title, tx`Peões por hora, só nas horas com contagem`, host));
  }
  const days = f.days.map((d) => d.day);
  cards.push(card(tx`Tabela`, tx`Peões por hora em cada hora do relógio do telemóvel`,
    table('', [tx`Hora`, ...days.map(shortDay), tx`Todos os dias`], f.hours.map((h) => [hourSpan(h), ...days.map((d) => perHour(f.dayProfile(d).find((x) => x.hour === h)?.rate)), perHour(f.profile.find((x) => x.hour === h)?.rate)]))));
  return cards;
}

function who(f) {
  const bars = (field, list) => {
    const base = list.reduce((t, x) => t + x.n, 0);
    const host = el('div');
    hbars(host, list.map((x) => ({ label: name(field, x.code), value: x.n, display: share(x.n, base), tip: [{ v: share(x.n, base), l: name(field, x.code) }] })));
    return host;
  };
  const cross = ({ rows, cols, n }, rowField, colField, corner) => {
    const sum = (r) => cols.reduce((t, c) => t + n(r, c), 0);
    const colSum = (c) => rows.reduce((t, r) => t + n(r, c), 0);
    const all = rows.reduce((t, r) => t + sum(r), 0);
    return table('', [corner, ...cols.map((c) => name(colField, c)), tx`Total`],
      rows.map((r) => [name(rowField, r), ...cols.map((c) => share(n(r, c), sum(r))), NF.format(sum(r))]),
      [tx`Total`, ...cols.map((c) => share(colSum(c), all)), NF.format(all)]);
  };
  const without = f.taps - f.people; // deliveries, and any tap without a gender
  const pair = el('div', 'pair');
  pair.append(card(tx`Dentro ou fora da zona`, tx`Percentagem dos peões contados`, bars('zone', f.zone)),
    card(tx`Género`, without ? tx`Sem as entregas (${NF.format(without)}), que não têm género` : tx`Percentagem dos peões contados`, bars('gender', f.genderPeople)));
  const note = el('p', 'help', tx`Sem teste estatístico: os peões de uma sessão não são independentes uns dos outros. Os quadros só descrevem o que foi contado.`);
  return [pair, card(tx`Grupo de idade`, tx`Percentagem dos peões contados`, bars('age', f.age)),
    card(tx`Zona por grupo de idade`, tx`Percentagens por linha`, cross(f.zoneByAge, 'age', 'zone', tx`Grupo de idade`)),
    card(tx`Género por grupo de idade`, tx`Percentagens por linha`, cross(f.genderByAge, 'age', 'gender', tx`Grupo de idade`)),
    card(tx`Zona por género`, tx`Percentagens por linha`, cross(f.zoneByGender, 'gender', 'zone', tx`Género`)), note];
}

function sessions(f) {
  const flags = (p) => [p.parts > 1 && tx`em ${p.parts} partes`, p.short && tx`curta`,
    ...p.differs.map((s) => tx`a app indica ${NF.format(s.appTotal)}, chegaram ${NF.format(s.taps.length)}`)].filter(Boolean).join('; ');
  const list = table('sessions', [tx`Ponto`, tx`Dia`, tx`Início`, tx`Minutos`, tx`Contador`, tx`Tempo`, tx`Peões`, tx`Dentro`, tx`Fora`, tx`A ver`],
    f.periods.map((p) => {
      const inside = p.sessions.reduce((t, s) => t + s.taps.filter((x) => x.zone === 'inside').length, 0);
      const outside = p.sessions.reduce((t, s) => t + s.taps.filter((x) => x.zone === 'outside').length, 0);
      return [p.point || '–', shortDay(p.day), p.clock === null ? '–' : hhmm(p.clock), p.minutes === null ? '–' : NF.format(Math.round(p.minutes)),
        counter(p.enumerator), p.weather ? name('weather', p.weather) : '–', NF.format(p.taps), NF.format(inside), NF.format(outside), flags(p) || ''];
    }));
  const weather = table('', [tx`Tempo`, tx`Sessões`, tx`Peões`, tx`Por hora`],
    f.weather.map((w) => [name('weather', w.code), NF.format(w.sessions), NF.format(w.taps), perHour(w.rate)]));
  const notes = el('ul', 'flist');
  for (const n of f.notes) notes.append(sentence([n.text], `${n.point || '–'} · ${dayName(n.day)}${n.clock === null ? '' : ` · ${hhmm(n.clock)}`} · ${counter(n.enumerator)}`));
  if (!f.notes.length) notes.append(el('p', 'muted', tx`Nenhuma sessão tem notas.`));
  return [
    card(tx`Contagens`, tx`Uma linha por contagem. Uma sessão continuada na app junta-se à anterior. Curta: menos de três quartos da duração habitual.`, list),
    card(tx`Por tempo`, tx`Aqui o tempo acompanha o dia e a hora, por isso não explica sozinho as diferenças.`, weather),
    card(tx`Notas dos contadores`, null, notes),
  ];
}

/* ---------- the map: one point per place, where its sessions were ---------- */
// Coordinates come from the app (one per session, at the first pedestrian counted) and never leave the browser; the
// background keeps the zoom limit of every map of the page (map.js).
const SPREAD = 150; // metres: sessions of one place further apart than this are pointed out
const map = { key: null, view: null, opening: 0, places: [] };
const radius = (rate, max) => Math.round(6 + 12 * Math.sqrt((rate ?? 0) / (max || 1))); // the area follows the rate

function closeMap() {
  map.opening++;
  map.view?.remove();
  Object.assign(map, { key: null, view: null });
  $('#countMapPanel').hidden = true;
}

async function drawMap(f, key) {
  const max = Math.max(0, ...f.places.map((p) => p.rate ?? 0));
  map.places = f.places.map((p) => ({ ...p, color: '#2a9d8f', radius: radius(p.rate, max) }));
  const far = f.places.filter((p) => p.located > 1 && p.spread > SPREAD);
  $('#countMapNote').textContent = f.places.length
    ? tx`${NF.format(f.located)} de ${plural(f.sessions, tx`sessão`, tx`sessões`)} com coordenadas, em ${plural(f.places.length, tx`local`, tx`locais`)}.`
    : tx`As sessões ainda não têm coordenadas. O mapa aparece quando a app enviar a localização de cada contagem.`;
  $('#countMapSpread').textContent = far.map((p) => tx`«${p.name || tx`Sem nome`}»: as sessões estão até ${NF.format(Math.round(p.spread))} m umas das outras.`).join(' ');
  if (!map.places.length) { closeMap(); return; }
  if (map.key === key && map.view) { map.view.setPoints(map.places); return; }
  closeMap();
  const mine = map.opening;
  map.key = key;
  $('#countMapPanel').hidden = false;
  $('#countMapNotice').textContent = '';
  try {
    const view = await createMap($('#countMapCanvas'), {
      points: map.places, base: $('#countMapBase').value,
      describe: (p) => [p.name || tx`Sessão sem local`, tx`${NF.format(p.taps)} peões · ${perHour(p.rate)} por hora`, plural(p.sessions, tx`sessão`, tx`sessões`)],
      onNotice: (text) => { if (mine === map.opening) $('#countMapNotice').textContent = text; },
    });
    if (mine !== map.opening) { view.remove(); return; }
    map.view = view;
  } catch {
    if (mine !== map.opening) return;
    closeMap();
    $('#countMapNotice').textContent = tx`Não foi possível abrir o mapa neste navegador.`;
  }
}

/* ---------- drawing ---------- */
let shown = null; // { key, name, figures } of the project on the screen

// surveys: [{ uid, title, form, subs }], every one a count form. Returns the figures.
export function drawCounts({ key, name: projectName, surveys, uid }) {
  readChoices(surveys[0]?.form);
  const f = countFigures(surveys);
  counters = f.enumerators;
  shown = { key, name: projectName, figures: f, uid };
  $('#countNote').textContent = tx`${projectName}: ${plural(surveys.length, tx`inquérito de contagem`, tx`inquéritos de contagem`)}, somados.`;
  $('#countOverviewBody').replaceChildren(...overview(f));
  $('#countPointsBody').replaceChildren(...points(f));
  drawMap(f, key);
  $('#countDayBody').replaceChildren(...through(f));
  $('#countWhoBody').replaceChildren(...who(f));
  $('#countSessionsBody').replaceChildren(...sessions(f));
  readyPdf();
  return f;
}

// The hero over the menu, while a count project is open: [eyebrow, title, meta, number, label, small].
export function countHero({ key, name: projectName }) {
  const f = shown?.key === key ? shown.figures : null;
  return [tx`Contagem do projeto`, projectName,
    f ? [plural(f.points.length, tx`ponto`, tx`pontos`), plural(f.sessions, tx`sessão`, tx`sessões`), f.first ? tx`${shortDay(f.first)} a ${shortDay(f.last)} ${f.last.slice(0, 4)}` : tx`Ainda sem sessões`] : [],
    f ? NF.format(f.taps) : '–', f?.taps === 1 ? tx`peão contado` : tx`peões contados`, f ? tx`à data da última sincronização` : ''];
}

// The tabs show the project only: its count surveys are added up on one screen.
export function countScope() {
  document.body.dataset.view = 'count';
  for (const b of $$('#viewTabs button')) b.setAttribute('aria-pressed', String(b.dataset.view === 'project'));
}

let pdfReady = false;
function readyPdf() {
  if (pdfReady) return;
  pdfReady = true;
  $('#countPdf').addEventListener('click', () => shown && openReport({ uid: `count ${shown.key}`, title: shown.name, mapImage: () => map.view?.image() }));
  $('#countMapBase').addEventListener('change', () => map.view?.setBase($('#countMapBase').value));
}
