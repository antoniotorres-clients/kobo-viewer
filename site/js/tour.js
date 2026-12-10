// First-visit tour: the yellow dot of the logo leaves its place and stops at a few points of the page.
// The texts live in index.html (#tour). The dialog is modal, so the page behind it cannot be used meanwhile.
import { $, $$ } from './charts.js';
import { tx } from './i18n.js';

const SEEN = 'kc.tour';
// One stop per section of the card. A menu stop lights the tabs that its own rows describe.
const STOPS = ['gear', 'projects', 'menu', 'menu', 'gear'];
const LAST = STOPS.length - 1;
const MARGIN = 16; // space kept around the card
const GAP = 24; // between the lit area and the card, where the dot rests
const tour = { step: 0, steps: [], at: null, flight: null, connected: false, path: 'ready', onConnect: () => {} };

// A browser that blocks storage counts as seen: the tour must never come back on every visit.
export function tourSeen() { try { return localStorage.getItem(SEEN) !== null; } catch { return true; } }

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, min, max) => Math.max(min, Math.min(x, max));
const moveDot = ({ x, y }) => { $('#tourDot').style.transform = `translate(${x}px, ${y}px)`; };

const tabOf = (row) => $(`nav.areas a[href="${row.dataset.tab}"]`);
const tabs = () => $$('#tourCard section')[tour.step].querySelectorAll('[data-tab]:not([hidden])');

function litArea() {
  const stop = STOPS[tour.step];
  const pad = stop === 'gear' ? 6 : 0;
  let r = $(stop === 'gear' ? '#settingsBtn' : '#projects .card').getBoundingClientRect();
  if (stop === 'menu') {
    const [from, to] = [[...tabs()].at(0), [...tabs()].at(-1)].map((row) => tabOf(row).getBoundingClientRect());
    r = { left: from.left, right: to.right, top: from.top, height: from.height };
  }
  const left = Math.max(r.left - pad, 0);
  return { left, top: r.top - pad, width: Math.min(r.right + pad, innerWidth) - left, height: Math.min(r.height, 240) + 2 * pad };
}

// Lights the target and puts the card under it, or above it when there is no room. Returns where the dot rests.
function place() {
  const card = $('#tourCard');
  const { offsetWidth: w, offsetHeight: h } = card;
  let lit = litArea();
  const below = () => lit.top + lit.height + GAP + h + MARGIN <= innerHeight;
  const above = () => lit.top - GAP - h >= MARGIN && lit.top + Math.min(lit.height, 80) <= innerHeight;
  if (lit.top < 0 || (!below() && !above())) {
    window.scrollBy({ top: lit.top - MARGIN, behavior: 'instant' });
    lit = litArea();
  }
  const under = below() || !above();
  const gear = STOPS[tour.step] === 'gear';
  const left = clamp(gear ? lit.left + lit.width - w : lit.left, MARGIN, Math.max(MARGIN, innerWidth - w - MARGIN));
  const top = under ? Math.min(lit.top + lit.height + GAP, innerHeight - h - MARGIN) : lit.top - GAP - h;
  Object.assign(card.style, { left: `${left}px`, top: `${Math.max(top, MARGIN)}px` });
  Object.assign($('#tourLit').style, { left: `${lit.left}px`, top: `${lit.top}px`, width: `${lit.width}px`, height: `${lit.height}px` });
  return { x: gear ? lit.left + lit.width / 2 : Math.max(left, lit.left) + 32, y: under ? lit.top + lit.height : lit.top };
}

function fly(to) {
  tour.flight?.cancel();
  const from = tour.at;
  tour.at = to;
  moveDot(to);
  if (!still()) tour.flight = drawFlight($('#tourDot'), $('#tourLine'), from, to);
}

// The dot follows a curve and leaves a line behind, like a contour of the map being drawn. Also used by demo.js.
export function drawFlight(dot, line, from, to) {
  const bend = Math.min(140, Math.hypot(to.x - from.x, to.y - from.y) / 3);
  const third = (to.x - from.x) / 3;
  line.setAttribute('d', `M${from.x},${from.y}C${from.x + third},${from.y + bend} ${to.x - third},${to.y + bend} ${to.x},${to.y}`);
  const length = line.getTotalLength();
  const frames = Array.from({ length: 31 }, (_, i) => {
    const p = line.getPointAtLength((length * i) / 30);
    return { transform: `translate(${p.x}px, ${p.y}px)` };
  });
  const timing = { duration: 950, easing: 'cubic-bezier(.5, 0, .2, 1)' };
  const flight = dot.animate(frames, timing);
  line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], timing);
  line.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 1700 });
  $$('path', dot).forEach((ring, i) => ring.animate(
    [{ transform: 'scale(.2)', opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { transform: 'scale(1)', opacity: 0 }],
    { duration: 1300, delay: 800 + i * 160, easing: 'ease-out' },
  ));
  return flight;
}

// Two starting points: surveys ready to analyse (only the token is missing), or nothing yet.
function choosePath(path) {
  tour.path = path;
  $$('#tourCard [data-path]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.path === path)));
  $$('#tourCard [data-for]').forEach((d) => { d.hidden = d.dataset.for !== path; });
}
// Someone with nothing yet has no token to paste, so the tour ends without asking for it.
const asksToken = () => !tour.connected && tour.path === 'ready';

// With a survey open the card lists only the sections that show in the menu, survey or count. Without one, the
// menu shows every survey section. Needs body.touring first: without it the list and project views hide the tabs.
function fillMenu() {
  $('nav.areas').classList.toggle('preview', $('#overview').hidden);
  $$('#tourCard [data-tab]').forEach((row) => {
    row.hidden = !tabOf(row).getClientRects().length;
    row.querySelector('dd').textContent = tabOf(row).textContent;
  });
  $$('#tourCard [data-with]').forEach((p) => { p.hidden = !$(`#tourCard [data-tab="${p.dataset.with}"]:not([hidden])`); });
}
const emptyMenu = (i) => STOPS[i] === 'menu' && !$$('#tourCard section')[i].querySelector('[data-tab]:not([hidden])');

// On a narrow screen the menu slides to the tabs of this stop.
function slideMenu() {
  const bar = $('nav.areas .wrap');
  const left = STOPS[tour.step] === 'menu' ? tabOf(tabs()[0]).offsetLeft - bar.offsetLeft : 0;
  bar.scrollTo({ left, behavior: 'instant' });
}

// The stop before (-1) or after (1) this one, undefined at either end.
const beside = (by) => tour.steps[tour.steps.indexOf(tour.step) + by];

function show(step) {
  tour.step = step;
  const last = step === LAST;
  $$('#tourCard section').forEach((s, i) => { s.hidden = i !== step; });
  $('#tour').setAttribute('aria-labelledby', `tourTitle${step + 1}`);
  $('#tourCount').textContent = tx`${tour.steps.indexOf(step) + 1} de ${tour.steps.length}`;
  $('#tourBack').hidden = step === tour.steps[0];
  $('#tourSkip').hidden = last && !asksToken();
  $('#tourSkip').textContent = last ? tx`Fechar` : tx`Saltar`;
  $('#tourNext').textContent = !last ? tx`Seguinte` : asksToken() ? tx`Ligar ao KoboToolbox` : tx`Concluir`;
  slideMenu();
  fly(place());
  $('#tourNext').focus();
}

function next() {
  if (tour.step < LAST) { show(beside(1)); return; }
  $('#tour').close();
  if (asksToken()) tour.onConnect();
}

// Someone already connected skips the first stop, which is about getting the token. The stop that says
// to choose a project waits until there is one to choose, and a menu stop with no tab to light is left out.
export function startTour(connected) {
  if ($('dialog[open]')) return;
  try { localStorage.setItem(SEEN, '1'); } catch { /* storage blocked */ }
  tour.connected = connected;
  const listed = !!$('#activeList .prow'); // the list shows during the tour, whatever is open (app.css)
  document.body.classList.add('touring');
  fillMenu();
  tour.steps = [...STOPS.keys()].filter((i) => (i > 0 || !connected) && (STOPS[i] !== 'projects' || listed) && !emptyMenu(i));
  choosePath('ready');
  window.scrollTo({ top: 0, behavior: 'instant' });
  const home = $('.brand i').getBoundingClientRect();
  tour.at = { x: home.left + home.width / 2, y: home.top + home.height / 2 };
  $('#tour').showModal();
  show(tour.steps[0]);
}

export function initTour(onConnect) {
  tour.onConnect = onConnect;
  $$('#tourCard [data-path]').forEach((b) => b.addEventListener('click', () => { choosePath(b.dataset.path); follow(); }));
  $('#tourNext').addEventListener('click', next);
  $('#tourBack').addEventListener('click', () => show(beside(-1)));
  $('#tourToken').addEventListener('click', () => { $('#tour').close(); tour.onConnect(); });
  $('#tourSkip').addEventListener('click', () => $('#tour').close());
  $('#tour').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' && tour.step < LAST) show(beside(1));
    if (e.key === 'ArrowLeft' && tour.step > tour.steps[0]) show(beside(-1));
  });
  $('#tour').addEventListener('close', () => {
    document.body.classList.remove('touring');
    $('nav.areas').classList.remove('preview');
    $('nav.areas .wrap').scrollTo({ left: 0, behavior: 'instant' });
  });
  const follow = () => {
    if (!$('#tour').open) return;
    const to = place();
    if (to.x === tour.at.x && to.y === tour.at.y) return;
    tour.flight?.cancel();
    tour.at = to;
    moveDot(to);
  };
  addEventListener('resize', follow);
  addEventListener('scroll', follow, { passive: true });
}
