// The demo for visitors without an account, opened from the login screen (gate.js): the real page with an invented
// study (demo-data.js) and a guided visit. Its markup is built here, so it exists only inside the demo.
//
// "Sair" leaves the token, the keys and the local copies in the browser, so a visitor may be sitting at a
// researcher's computer. isolate() therefore runs before the page starts: from then on every storage is in memory
// and nothing can reach Kobo or an AI provider. Leaving the demo is a reload, which brings everything back.
import { $, $$, el } from './charts.js';
import { PROVIDERS } from './ai.js';
import { demoHistory, demoSurveys, HOUSEHOLDS, SHORTAGE, VILLAGE } from './demo-data.js';
import { demoReply } from './demo-replies.js';
import { formNames, mergePull } from './merge.js';
import { setView } from './project-view.js';
import { claim, fingerprint } from './projects.js';
import * as db from './store.js';
import { drawFlight } from './tour.js';
import { tx } from './i18n.js';

const CONTACT = ['hello', 'antoniotorres.eu'].join('@'); // joined here, so that simple address collectors miss it
const RELAY = 'https://demo.invalid'; // a name that can never exist
const MAPS = ['https://tiles.openfreemap.org', 'https://tiles.maps.eox.at']; // the backgrounds of map.js
const WALK = 3200; // ms, the dot along the transect of the splash
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- isolation ---------- */
function memoryStorage() {
  const kept = new Map();
  return { getItem: (k) => kept.get(String(k)) ?? null, setItem: (k, v) => { kept.set(String(k), String(v)); }, removeItem: (k) => { kept.delete(String(k)); } };
}

// The part of IndexedDB that store.js uses.
function memoryDb() {
  const request = (result) => ({ result, set onsuccess(run) { queueMicrotask(run); } });
  const keys = { forms: (r) => [r.uid, r.versionId], submissions: (r) => [r.assetUid, r.id], syncs: (r) => r.seq };
  const stores = Object.fromEntries(Object.entries(keys).map(([name, keyOf]) => {
    const rows = new Map();
    const put = (row) => {
      const full = name === 'syncs' ? { ...row, seq: rows.size + 1 } : row;
      rows.set(JSON.stringify(keyOf(full)), full);
      return request();
    };
    const of = (uid) => [...rows.values()].filter((r) => (r.assetUid ?? r.uid) === uid);
    return [name, { get: (key) => request(rows.get(JSON.stringify(key))), add: put, put, getAll: () => request([...rows.values()]),
      index: () => ({ getAll: (uid) => request(of(uid)), count: (uid) => request(of(uid).length) }) }];
  }));
  return { transaction: (name) => ({ objectStore: () => stores[name], set oncomplete(run) { queueMicrotask(run); } }) };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

async function fromKobo(path, surveys) {
  await wait(250);
  const [, uid, data] = /^\/api\/v2\/assets\/(?:(\w+)\/(data\/)?)?$/.exec(path) ?? [];
  if (!uid) return json({ results: surveys.map((s) => s.asset) });
  const found = surveys.find((s) => s.asset.uid === uid);
  if (!found) return json({}, 404);
  return json(data ? { count: found.subs.length, results: found.subs } : found.asset);
}

// Written little by little, like a real analysis, in the format of the provider that ai.js reads.
function fromAi(options) {
  const text = JSON.stringify(demoReply(JSON.parse(options.body).messages[0].content));
  const size = Math.ceil(text.length / 50);
  const event = (e) => new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`);
  let at = -1;
  return new Response(new ReadableStream({ async pull(stream) {
    await wait(at < 0 ? 900 : 70);
    if (at < 0) { at = 0; stream.enqueue(event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })); return; }
    if (at < text.length) { stream.enqueue(event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(at, at += size) } })); return; }
    stream.enqueue(event({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }));
    stream.close();
  } }));
}

// Only the map backgrounds and the files of this site still go to the network.
export function isolate(surveys) {
  const network = globalThis.fetch;
  const replace = (name, value) => {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    if (globalThis[name] !== value) throw new Error(`${name} cannot be replaced`);
  };
  replace('localStorage', memoryStorage());
  replace('sessionStorage', memoryStorage());
  db.useDb(memoryDb());
  replace('fetch', async (input, options) => {
    const url = new URL(input.url ?? input, location.href);
    if (url.origin === RELAY) return fromKobo(url.pathname, surveys);
    if (url.href === PROVIDERS.anthropic.url) return fromAi(options);
    if (url.origin === location.origin || MAPS.includes(url.origin)) return network.call(globalThis, input, options);
    throw new TypeError(`The demo does not contact ${url.origin}`);
  });
}

/* ---------- opening ---------- */
export async function prepareDemo() {
  const surveys = demoSurveys();
  isolate(surveys);
  for (const { asset, syncedAt, pulled } of demoHistory(surveys)) {
    await db.saveForm(asset, syncedAt);
    const { changed, counts } = mergePull(await db.getRecords(asset.uid), pulled, asset.uid, syncedAt, formNames([asset]));
    await db.putRecords(changed);
    await db.addSync({ assetUid: asset.uid, syncedAt, counts, kobo: pulled.length });
  }
  // As a researcher who comes back to the page: connected, with the project open. The newest answers arrive now.
  localStorage.setItem('kc.relay', RELAY);
  localStorage.setItem('kc.token', 'demo');
  localStorage.setItem('kc.owner', JSON.stringify(claim({}, surveys.map(({ asset }) => asset.uid), await fingerprint('demo')))); // the copies are this token's
  localStorage.setItem('kc.ai.anthropic', 'demo');
  localStorage.setItem('kc.project', HOUSEHOLDS);
  setView('project');
  PROVIDERS.anthropic.label = tx`um exemplo já escrito, sem IA`; // "Feita a ... por"
  document.body.classList.add('demo');
  document.body.prepend(bar());
  $('footer .wrap').append(contact(tx`Queres usar isto no teu trabalho?`));
}

function contact(text) {
  const line = el('p', 'democontact', `${text} `);
  const link = el('a', null, CONTACT);
  link.href = `mailto:${CONTACT}?subject=${encodeURIComponent('Kobo Viewer')}`;
  line.append(link);
  return line;
}

function button(cls, text, run) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
}

function bar() {
  const inside = el('div', 'wrap');
  inside.append(el('span', null, tx`Demonstração com dados fictícios`), button('textbtn', tx`Repetir visita`, startVisit), button('textbtn', tx`Sair`, () => location.reload()));
  const box = el('aside', 'demobar');
  box.setAttribute('aria-label', tx`Demonstração`);
  box.append(inside);
  return box;
}

// The yellow dot walks the transect of the splash and names each sampling point as it passes. HTML elements and
// transforms only, so it stays smooth while the page starts behind. Returns how long the splash stays.
export function walk() {
  const gate = $('#gate');
  gate.classList.remove('ask');
  if (still()) return 0;
  gate.classList.add('walking');
  const path = $('.land .transect', gate);
  const toScreen = path.getScreenCTM();
  const length = path.getTotalLength();
  const points = Array.from({ length: 121 }, (_, i) => path.getPointAtLength((length * i) / 120).matrixTransform(toScreen)).filter((p) => p.x > -30 && p.x < innerWidth + 30);
  const dot = el('i', 'walker');
  gate.append(dot);
  dot.animate(points.map((p) => ({ transform: `translate(${p.x}px, ${p.y}px)` })), { duration: WALK - 200, fill: 'both' });
  $$('.land g', gate).forEach((station, i) => {
    const p = new DOMPoint(0, 0).matrixTransform(station.getScreenCTM());
    const name = el('span', 'station', [tx`Agregados`, tx`Grupos`, tx`Flora`, tx`Fauna`][i]);
    Object.assign(name.style, { left: `${p.x}px`, top: `${p.y}px`, animationDelay: `${((WALK - 200) * points.filter((x) => x.x < p.x).length) / points.length}ms` });
    gate.append(name);
  });
  const note = el('p', 'walknote', tx`A trazer os dados do campo…`);
  note.setAttribute('role', 'status');
  $('.gatebox', gate).append(note);
  return WALK;
}

/* ---------- guided visit ---------- */
const choose = (select, value) => () => {
  if ($(select).value === value) return;
  $(select).value = value;
  $(select).dispatchEvent(new Event('change'));
};
// at: what is lit. view: the tab it is in. before: what to set up on the page. act: something to try before going on.
// The first stop has no at: it tells the story behind the study, over the whole page dimmed.
const STOPS = [
  { view: 'project', title: tx`O contexto: uma barragem e o seu estudo de impacte`,
    text: tx`Está prevista uma pequena barragem no Vale da Lontra, com seis aldeias na sua área de influência. O Estudo de Impacte Ambiental e Social tem de caracterizar a situação de referência, ou seja, o vale antes da obra: população, usos da água e do solo, fauna e flora. Parte desses dados vem de inquéritos de campo, recolhidos com o KoboToolbox. A recolha terminou. Segue-se a análise.` },
  { view: 'project', at: '#projectView', title: tx`Um estudo inteiro, numa página`,
    text: tx`Três instrumentos de recolha: inquérito aos agregados familiares, sessões de grupo e registos de fauna e flora. As equipas preencheram-nos no telemóvel, mesmo sem rede. Aqui, os resultados juntam-se numa só página.` },
  { view: 'survey', at: '#surveyView .findings', title: tx`As conclusões aparecem sozinhas`,
    text: tx`Sem fórmulas nem configuração. A página lê o formulário, faz as contas e destaca o que sobressai. Cada resultado mostra quantas respostas tem por trás.` },
  { view: 'survey', at: '#crosstabs .card', title: tx`Diferença real ou acaso?`, before: () => { choose('#crossAnswer', SHORTAGE)(); choose('#crossGroup', VILLAGE)(); },
    text: tx`Onde falta a água no verão? Cruzas duas perguntas e o teste estatístico vem feito e explicado. Aqui, a resposta muda de aldeia para aldeia.` },
  { view: 'survey', at: '#mapCanvas', title: tx`E no mapa, salta à vista`, before: choose('#mapColour', SHORTAGE),
    text: tx`A mesma pergunta, casa a casa. A azul, a água nunca falta: é junto ao rio. A laranja, falta várias semanas: é na serra. Os pontos podem seguir para o ArcGIS.` },
  { view: 'survey', at: '#ai .card', title: tx`Pede uma leitura à IA`, act: { label: tx`Analisar inquérito`, press: '#aiRun', shows: '#aiReport.report' },
    text: tx`A IA interpreta, mas os números são sempre os da página. Só trabalha quando pedes, e podes ver tudo o que lhe é enviado. Nesta demonstração a resposta já está escrita e nada sai daqui.`,
    after: tx`Conclusões, citações e o que fazer a seguir. Cada número vem dos dados, e podes ver de onde. Percorre a página para leres o resto.` },
  { view: 'survey', at: '#quality .g', title: tx`Os erros veem-se a tempo`,
    text: tx`Entrevistas repetidas ou demasiado curtas, valores estranhos, casas sem GPS: a página avisa enquanto a equipa ainda está no terreno. Nunca altera nem apaga uma resposta.` },
  { view: 'survey', at: '#export .exp', title: tx`Leva tudo contigo`, last: true,
    text: tx`Relatório em PDF, Excel com gráficos editáveis, mapa e cópia de segurança, com um clique. Agora é contigo: mexe em tudo, aqui não estragas nada.` },
];
const GAP = 22; // between the lit area and the card, where the dot rests
const visit = { step: 0, at: null, acted: false, turn: 0 };

async function until(ready, ms = 8000) {
  for (const end = performance.now() + ms; !ready() && performance.now() < end;) await wait(60);
}

// The card is a strip at the bottom, like a subtitle, and the rest of the window shows the page.
function place(scroll) {
  const stop = STOPS[visit.step];
  const card = $('#visitCard').getBoundingClientRect();
  if (!stop.at) {
    if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
    const rest = { x: card.left + 34, y: card.top - GAP };
    Object.assign($('#visit .lit').style, { left: `${rest.x}px`, top: `${rest.y}px`, width: '0px', height: '0px' });
    return rest;
  }
  const target = $(visit.acted && stop.act ? stop.act.shows : stop.at) ?? $(stop.at);
  if (scroll) window.scrollTo({ top: target.getBoundingClientRect().top + scrollY - $('.menu').offsetHeight - 14, behavior: 'instant' });
  const r = target.getBoundingClientRect();
  const menu = Math.max(0, $('.menu').getBoundingClientRect().bottom);
  const top = Math.min(Math.max(r.top, menu), card.top - GAP - 20);
  const bottom = Math.max(top + 20, Math.min(r.bottom, card.top - GAP));
  Object.assign($('#visit .lit').style, { left: `${Math.max(0, r.left)}px`, top: `${top}px`, width: `${Math.min(r.right, innerWidth) - Math.max(0, r.left)}px`, height: `${bottom - top}px` });
  return { x: Math.max(card.left, r.left) + 34, y: bottom };
}

function moveTo(to, fly) {
  const from = visit.at ?? to;
  visit.at = to;
  visit.flight?.cancel();
  $('#visit .dot').style.transform = `translate(${to.x}px, ${to.y}px)`;
  if (fly && !still()) visit.flight = drawFlight($('#visit .dot'), $('#visit .trail path'), from, to);
}

function write() {
  const { title, text, after, act, last } = STOPS[visit.step];
  $('#visitTitle').textContent = title;
  $('#visitText').textContent = (visit.acted && after) || text;
  $('#visitCount').textContent = tx`${visit.step + 1} de ${STOPS.length}`;
  $('#visit .democontact').hidden = !last;
  $('#visitBack').hidden = !visit.step;
  $('#visitSkip').hidden = !!last;
  $('#visitNext').textContent = last ? tx`Explorar` : act && !visit.acted ? act.label : tx`Seguinte`;
}

async function show(step) {
  const turn = ++visit.turn;
  const { view, before, act } = STOPS[step];
  Object.assign(visit, { step, acted: !!act && !!$(act.shows) });
  $('#visitNext').disabled = false;
  const tab = () => $(view === 'project' ? '#viewTabs [data-view=project]' : `#surveyTabs [data-uid=${HOUSEHOLDS}]`);
  const open = () => document.body.dataset.view === view && tab()?.getAttribute('aria-pressed') === 'true' && !$('#overview').hidden;
  if (!open()) { tab()?.click(); await until(open); }
  if (turn !== visit.turn || !$('#visit').open) return;
  before?.();
  write();
  moveTo(place(true), true);
  $('#visitNext').focus({ preventScroll: true });
}

async function next() {
  const { act, last } = STOPS[visit.step];
  if (last) { $('#visit').close(); return; }
  if (!act || visit.acted) { show(visit.step + 1); return; }
  const turn = visit.turn;
  $('#visitNext').disabled = true;
  $('#visitNext').textContent = tx`A analisar…`;
  $(act.press).click();
  $(act.press).scrollIntoView({ block: 'center', behavior: 'instant' });
  await until(() => $(act.shows) || turn !== visit.turn, 20000);
  if (turn === visit.turn && $('#visit').open) show(visit.step);
}

function build() {
  const dialog = el('dialog', 'tour visit');
  dialog.id = 'visit';
  dialog.setAttribute('aria-labelledby', 'visitTitle');
  const rings = $('#tourDot').cloneNode(true);
  rings.removeAttribute('id');
  const trail = $('#tour .trail').cloneNode(true);
  $('path', trail).removeAttribute('id');
  const card = el('div', 'tourcard');
  card.id = 'visitCard';
  const named = (node, id) => Object.assign(node, { id });
  const words = el('div');
  words.setAttribute('aria-live', 'polite');
  words.append(named(el('h2'), 'visitTitle'), named(el('p'), 'visitText'), contact(tx`Gostavas de experimentar?`));
  const foot = el('div', 'tourfoot');
  foot.append(named(el('span'), 'visitCount'), named(button('textbtn', tx`Saltar`, () => dialog.close()), 'visitSkip'),
    named(button('textbtn', tx`Anterior`, () => show(visit.step - 1)), 'visitBack'), named(button('btn primary', tx`Seguinte`, next), 'visitNext'));
  card.append(words, foot);
  dialog.append(el('div', 'lit'), trail, rings, card);
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' && visit.step < STOPS.length - 1) show(visit.step + 1);
    if (e.key === 'ArrowLeft' && visit.step) show(visit.step - 1);
  });
  dialog.addEventListener('close', () => { visit.turn++; document.body.classList.remove('touring-demo'); });
  const follow = () => { if (dialog.open) moveTo(place(false), false); };
  addEventListener('resize', follow);
  addEventListener('scroll', follow, { passive: true });
  document.body.append(dialog);
}

function startVisit() {
  if ($('dialog[open]')) return;
  if (!$('#visit')) build();
  window.scrollTo({ top: 0, behavior: 'instant' });
  const home = $('.brand i').getBoundingClientRect();
  visit.at = { x: home.left + home.width / 2, y: home.top + home.height / 2 };
  document.body.classList.add('touring-demo');
  $('#visit').showModal();
  show(0);
}

// Starts the visit once the splash is gone and the newest answers have arrived.
export async function guide(splashGone) {
  await splashGone;
  await until(() => !$('#syncBtn').disabled && $('#projectView').children.length > 1);
  startVisit();
}
