// Small DOM chart kit shared by the page: horizontal bars, columns, tooltip, table views, toast.
// Every label is inserted with textContent: values from Kobo are data, never markup.
import { LOCALE, tx } from './i18n.js';

export const NF = new Intl.NumberFormat(LOCALE);
export const NF1 = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const COLOR = { bar: '#de791c', dim: '#e9e2da' };

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

/* tooltip: one element, delegated listeners */
let tip = null;
export function setTip(node, rows) {
  node._tip = rows;
  node.setAttribute('data-tip', '');
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0;
}
function showTip(node, x, y) {
  const rows = node._tip;
  if (!rows || !tip) return;
  tip.textContent = '';
  for (const r of rows) {
    const row = el('div', 'row');
    row.append(el('span', 'v', r.v));
    if (r.l) row.append(el('span', 'l', r.l));
    tip.append(row);
  }
  tip.classList.add('on');
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let left = x + 14, top = y - h - 12;
  if (left + w > innerWidth - 8) left = x - w - 14;
  if (top < 8) top = y + 18;
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}
export function initTooltip() {
  tip = el('div');
  tip.id = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  document.addEventListener('pointermove', (e) => {
    const n = e.target.closest?.('[data-tip]');
    if (n) showTip(n, e.clientX, e.clientY); else tip.classList.remove('on');
  });
  document.addEventListener('focusin', (e) => {
    const n = e.target.closest?.('[data-tip]');
    if (n) { const b = n.getBoundingClientRect(); showTip(n, b.left + b.width / 2, b.top); }
  });
  document.addEventListener('focusout', () => tip.classList.remove('on'));
  addEventListener('scroll', () => tip.classList.remove('on'), { passive: true });
}

/* horizontal bars: items [{label, value, display, tip}] */
export function hbars(host, items, max = Math.max(1, ...items.map((i) => i.value))) {
  host.textContent = '';
  for (const it of items) {
    const row = el('div', 'hb');
    const track = el('div', 'track');
    const bar = el('div', 'bar');
    track.append(bar);
    row.append(el('div', 'lab', it.label), track, el('div', 'val', it.display));
    setTip(row, it.tip);
    host.append(row);
    requestAnimationFrame(() => { bar.style.width = (it.value > 0 ? Math.max(0.6, (100 * it.value) / max) : 0) + '%'; });
  }
}

function niceMax(v) {
  const steps = [2, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40, 50, 60, 80, 100, 120, 160, 200, 300, 400, 500, 600, 800, 1000];
  return steps.find((s) => s >= v) || Math.ceil(v / 500) * 500;
}

/* columns: items [{label, value, tip}] */
export function columns(host, items, height = 190) {
  host.textContent = '';
  host.className = 'cols';
  host.style.height = height + 'px';
  const vmax = Math.max(0, ...items.map((i) => i.value));
  const max = niceMax(Math.max(1, vmax));
  for (const f of [1, 0.5, 0]) {
    const g = el('div', 'gl' + (f === 0 ? ' base' : ''));
    g.style.top = 19 + (1 - f) * (height - 19) + 'px';
    g.append(el('span', null, NF.format(max * f)));
    host.append(g);
  }
  const bars = el('div', 'bars');
  const peak = items.findIndex((i) => i.value === vmax && vmax > 0);
  const every = items.length > 24 ? Math.ceil(items.length / 12) : 1;
  items.forEach((it, i) => {
    const c = el('div', 'col');
    const bar = el('i');
    const xl = el('span', 'xl', it.label);
    if (i % every !== 0) xl.style.visibility = 'hidden';
    c.append(el('span', 'cap', i === peak ? NF.format(it.value) : ''), bar, xl);
    setTip(c, it.tip);
    bars.append(c);
    requestAnimationFrame(() => { bar.style.height = (it.value > 0 ? Math.max(1.5, ((height - 19) * it.value) / max) : 0) + 'px'; });
  });
  host.append(bars);
}

/* population pyramid: oldest band on top. bands [{label, female, male}], total = people counted */
export function pyramid(host, bands, total, tipFor) {
  host.textContent = '';
  const max = Math.max(1, ...bands.flatMap((b) => [b.female, b.male]));
  const head = el('div', 'pyr head');
  head.append(el('span', 'side f', tx`Feminino`), el('span', 'age', tx`Idade`), el('span', 'side m', tx`Masculino`));
  host.append(head);
  for (const b of bands.toReversed()) {
    const row = el('div', 'pyr');
    for (const side of ['female', 'male']) {
      const track = el('div', `side ${side[0]}`);
      const bar = el('i');
      bar.style.width = (100 * b[side]) / max + '%';
      track.append(bar);
      row.append(track);
    }
    row.insertBefore(el('span', 'age', b.label), row.lastChild);
    setTip(row, tipFor(b, total));
    host.append(row);
  }
}

/* table view twin for a chart */
export function tableToggle(button, host, getTable) {
  button.addEventListener('click', () => {
    const open = host.hidden;
    host.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? tx`Ocultar tabela` : tx`Tabela`;
    if (open) drawTable(host, getTable());
  });
}
export function drawTable(host, { head, rows }) {
  host.textContent = '';
  const table = el('table');
  const thead = el('thead');
  const tr = el('tr');
  head.forEach((h, i) => tr.append(el('th', i ? 'num' : null, h)));
  thead.append(tr);
  const body = el('tbody');
  for (const r of rows) {
    const row = el('tr');
    r.forEach((c, i) => row.append(el('td', i ? 'num' : null, c)));
    body.append(row);
  }
  table.append(thead, body);
  host.append(table);
}

export function toast(msg) {
  let t = $('#toast');
  if (!t) { t = el('div', 'toast'); t.id = 'toast'; t.setAttribute('role', 'status'); }
  // An open dialog covers the rest of the page, so the message goes inside it.
  const host = $('dialog[open]') ?? document.body;
  if (t.parentElement !== host) host.append(t);
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('on'), 3600);
}
