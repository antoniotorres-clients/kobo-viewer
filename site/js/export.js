// The tables behind the exported files: one row per submission with every answer, repeat groups, the
// charts of the page and the list of submissions to review.
// Pure functions: no DOM, no network. They read the submissions and never change them.
import { analyse, analyseRepeats, dayOf } from './analysis.js';
import { bySection } from './findings.js';
import { sectionTitle } from './form.js';
import { isOwnField } from './merge.js';
import { CSV, LOCALE, tx } from './i18n.js';

const isBlank = (v) => v === undefined || v === null || v === '';
const last = (path) => path.slice(path.lastIndexOf('/') + 1);
const SEPARATOR = ' | '; // between the options of a multiple choice: labels can have commas and semicolons
const NUMERIC = new Set(['integer', 'decimal', 'range']);
const GPS = ['latitude', 'longitude', 'altitude', tx`precisão`];

/* ---------- one answer ---------- */
// "2026-04-01T10:00:00.000+01:00" is shown with the time on the device.
const moment = (iso) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(iso ?? '') ? { date: `${iso.slice(0, 10)} ${/^\d\d:\d\d:\d\d/.test(iso.slice(11)) ? iso.slice(11, 19) : `${iso.slice(11, 16)}:00`}` } : iso ?? null);
const day = (iso) => (/^\d{4}-\d\d-\d\d$/.test(iso ?? '') ? { date: iso } : iso ?? null);
// Excel keeps 15 digits: a longer number stays as text.
const number = (raw) => (Number.isFinite(Number(raw)) && String(raw).replace(/\D/g, '').length <= 15 ? Number(raw) : String(raw));

// An answer as the reader sees it on the page: with the text of the options, not their codes.
export function answerOf(raw, question, choices) {
  if (isBlank(raw)) return null;
  const { type } = question;
  const label = (code) => choices[question.list]?.find((c) => c.name === code)?.label ?? code;
  if (type === 'select_one') return label(String(raw));
  if (type === 'select_multiple') return String(raw).split(/\s+/).filter(Boolean).map(label).join(SEPARATOR);
  if (NUMERIC.has(type)) return number(raw);
  if (type === 'date') return day(String(raw));
  if (/^datetime$/i.test(type)) return moment(String(raw));
  return typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
}

/* ---------- columns ---------- */
// Columns are { label, path, cells }, one cell per row. A row can be undefined: the fourth member of a
// household with three.
function questionColumns(rows, questions, choices) {
  return questions.flatMap((q) => (q.type === 'geopoint'
    ? GPS.map((part, i) => ({ label: `${q.label} (${part})`, path: `${q.path} ${part}`, cells: rows.map((r) => { const v = String(r?.[q.path] ?? '').trim().split(/\s+/)[i]; return isBlank(v) ? null : number(v); }) }))
    : [{ label: q.label, path: q.path, cells: rows.map((r) => answerOf(r?.[q.path], q, choices)) }]));
}

// Answers outside the list of questions: calculations, "other" texts, fields that no version of the form explains.
function otherColumns(rows, form, names, questions) {
  const known = new Set([...questions.map((q) => q.path), ...form.repeats.map((r) => r.path), form.meta.start, form.meta.end, 'rootUuid']);
  const extra = new Set(rows.flatMap((r) => Object.keys(r ?? {}).filter((k) => !known.has(k) && !isBlank(r[k]) && !isOwnField(k, names))));
  return [...extra].map((path) => {
    const of = path.endsWith('_other') && questions.find((q) => q.path === path.slice(0, -6));
    return { label: of ? tx`${of.label} (outro)` : last(path), path, cells: rows.map((r) => answerOf(r?.[path], { type: 'text' }, {})) };
  });
}

const ownColumns = (rows, questions, form, names) => [...questionColumns(rows, questions, form.choices), ...otherColumns(rows, form, names, questions)];

// Repeat groups side by side, for a file with a single table: "Membros 1: Idade", "Membros 2: Idade".
function flatRepeats(rows, parent, form, names) {
  return form.repeats.filter((r) => (r.parent ?? null) === parent).flatMap((repeat) => {
    const lists = rows.map((r) => (Array.isArray(r?.[repeat.path]) ? r[repeat.path] : []));
    const most = lists.reduce((m, l) => Math.max(m, l.length), 0);
    return Array.from({ length: most }, (_, i) => {
      const entries = lists.map((l) => l[i]);
      const title = `${sectionTitle(repeat.label)} ${i + 1}`;
      return [...ownColumns(entries, repeat.questions, form, names), ...flatRepeats(entries, repeat, form, names)]
        .map((c) => ({ ...c, label: `${title}: ${c.label}`, path: `${repeat.path}[${i + 1}] ${c.path}` }));
    }).flat();
  });
}

// Two questions can have the same text ("Porquê?"): those headers also get the name of the question.
function headers(columns) {
  const repeated = (list) => new Set(list.filter((x, i) => list.indexOf(x) !== i));
  const same = repeated(columns.map((c) => c.label));
  const named = columns.map((c) => (same.has(c.label) ? `${c.label} (${last(c.path)})` : c.label));
  const still = repeated(named);
  return named.map((h, i) => (still.has(h) ? `${columns[i].label} (${columns[i].path})` : h));
}

const toRows = (columns) => [headers(columns), ...(columns[0]?.cells ?? []).map((_, i) => columns.map((c) => c.cells[i]))];

// alerts: [{ id, severity, title, detail }]. names: the field names of the form (formNames in merge.js).
function submissionColumns(subs, form, names, alerts) {
  const titles = new Map();
  for (const a of alerts) titles.set(a.id, [...(titles.get(a.id) ?? []), a.title]);
  const column = (label, value) => ({ label, path: label, cells: subs.map(value) });
  return [
    column(tx`Código`, (s) => s._id ?? null),
    ...(form.meta.start ? [column(tx`Início`, (s) => moment(s[form.meta.start]))] : []),
    ...(form.meta.end ? [column(tx`Fim`, (s) => moment(s[form.meta.end]))] : []),
    column(tx`Recebida no KoboToolbox (UTC)`, (s) => moment(s._submission_time)),
    column(tx`Conta`, (s) => s._submitted_by ?? null),
    column(tx`Alertas de qualidade`, (s) => titles.get(s._id)?.join(SEPARATOR) ?? null),
    ...ownColumns(subs, form.questions.filter((q) => !q.inRepeat), form, names),
  ];
}

export const completeTable = (subs, form, names, alerts) => toRows([...submissionColumns(subs, form, names, alerts), ...flatRepeats(subs, null, form, names)]);

/* ---------- CSV ---------- */
// For Excel in the language of the page (in Portuguese: semicolons and decimal commas), with a byte order mark, so
// that accents are read well.
// A text that Excel would take for a formula gets an apostrophe; "+244 923 000 000" is not one.
function csvCell(cell) {
  if (isBlank(cell)) return '';
  if (typeof cell === 'number') return String(cell).replace('.', CSV[1]);
  const text = cell.date ?? String(cell);
  const safe = /^[=+\-@\t\r]/.test(text) && !/^[+-][\d\s.,]+$/.test(text) ? `'${text}` : text;
  return /["\r\n]/.test(safe) || safe.includes(CSV[0]) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export const csv = (rows) => `\ufeff${rows.map((r) => r.map(csvCell).join(CSV[0])).join('\r\n')}\r\n`;

/* ---------- Excel: data sheets ---------- */
const asTable = (name, rows, widths) => ({ name, table: true, widths, rows: [rows[0].map((v) => ({ v, s: 'head' })), ...rows.slice(1)] });

// Every entry of a repeat group, with the submission and the positions that lead to it.
function entriesOf(subs, repeat) {
  const parents = repeat.parent ? entriesOf(subs, repeat.parent) : subs.map((s) => ({ id: s._id, trail: [], row: s }));
  return parents.flatMap((p) => (Array.isArray(p.row[repeat.path]) ? p.row[repeat.path] : []).map((row, i) => ({ id: p.id, trail: [...p.trail, i + 1], row })));
}

function repeatSheet(subs, repeat, form, names) {
  const entries = entriesOf(subs, repeat);
  const line = [];
  for (let r = repeat; r; r = r.parent) line.unshift(r);
  return asTable(sectionTitle(repeat.label), toRows([
    { label: tx`Código`, path: tx`Código`, cells: entries.map((e) => e.id) },
    ...line.map((r, i) => ({ label: tx`N.º em ${sectionTitle(r.label)}`, path: r.path, cells: entries.map((e) => e.trail[i]) })),
    ...ownColumns(entries.map((e) => e.row), repeat.questions, form, names),
  ]), [12]);
}

/* ---------- Excel: the charts of the page ---------- */
const ORANGE = 'DE791C';
const BLUE = '2A6FB0';
const ROW = 20; // pixels
const CHART = { column: 6, width: 620 };
const NF = new Intl.NumberFormat(LOCALE);

function chartSheet({ subs, form, daily, flagged }) {
  const rows = [];
  const charts = [];
  const section = (title) => rows.push([{ v: title, s: 'section' }], []);
  // One table, with its chart on the right. chart: { kind, series: [{ column, name, color }], format }.
  const block = (title, note, head, body, chart) => {
    const top = rows.length;
    rows.push([{ v: title, s: 'title' }], [{ v: note, s: 'note' }], head.map((v) => ({ v, s: 'head' })), ...body);
    let height = 0;
    if (chart && body.length) {
      const first = top + 3;
      const value = (cell) => (typeof cell === 'object' ? cell.v : cell);
      height = chart.kind === 'column' ? 14 : Math.max(8, Math.ceil(body.length * 1.3) + 4);
      charts.push({ ...chart, title, row: top, column: CHART.column, width: chart.kind === 'column' ? CHART.width * 1.5 : CHART.width, height: height * ROW,
        first, last: first + body.length - 1, labels: body.map((r) => value(r[0])), series: chart.series.map((s) => ({ ...s, values: body.map((r) => value(r[s.column])) })) });
    }
    while (rows.length < top + height) rows.push([]);
    rows.push([], []);
  };
  const label = (v) => ({ v, s: 'wrap' });
  // total: what the percentages are of. Without it there is no such column.
  const counts = (title, note, head, list, { kind = 'bar', total } = {}) => block(title, note, [head, tx`N.º`, ...(total ? ['%'] : [])],
    list.map(([l, n]) => [label(l), n, ...(total ? [{ v: n / total, s: 'percent' }] : [])]), { kind, series: [{ column: 1, name: tx`N.º`, color: ORANGE }] });

  const questions = (items, unit) => {
    for (const { kind, question, result: r } of items) {
      if (kind === 'num') {
        const round = (x) => (x === null || x === undefined ? null : Number(x.toFixed(r.decimals + 1)));
        block(question.label, tx`Número · ${NF.format(r.n)} com resposta`, [tx`Medida`, tx`Valor`], r.n ? [[tx`Média`, r.mean], [tx`Mediana`, r.median], [tx`Desvio-padrão`, r.sd],
          [tx`Mínimo`, r.min], [tx`1.º quartil`, r.q1], [tx`3.º quartil`, r.q3], [tx`Máximo`, r.max]].map(([l, v]) => [l, round(v)]) : []);
        continue;
      }
      const note = tx`${r.multiple ? tx`Resposta múltipla · ` : ''}% ${unit} com resposta · ${NF.format(r.answered)} com resposta${r.blank ? tx`, ${NF.format(r.blank)} sem resposta ou a quem não foi feita` : ''}`;
      const body = r.rows.toSorted((a, b) => b.n - a.n).map((x) => [label(x.label), x.n, r.answered ? { v: x.n / r.answered, s: 'percent' } : null]);
      block(question.label, note, [tx`Resposta`, tx`N.º`, '%'], body,
        r.answered ? { kind: 'bar', format: '0.0%', series: [{ column: 2, name: '%', color: ORANGE }] } : null);
    }
  };

  const a = analyse(subs, form);
  section(tx`Acompanhamento da recolha`);
  counts(daily.title, daily.note, daily.head, daily.rows, { kind: 'column' });
  if (a.summary.perPerson.length) counts(tx`Submissões por conta`, tx`Contas do KoboToolbox`, tx`Conta`, a.summary.perPerson.map((p) => [p.who, p.n]), { total: subs.length });
  counts(tx`Qualidade dos dados`, tx`Os alertas estão na lista de revisão`, tx`Submissões`, [[tx`Sem alertas`, subs.length - flagged], [tx`Com alertas`, flagged]], { total: subs.length });
  const themes = bySection(a.items, form);
  for (const [theme, items] of themes) {
    section(theme?.label ?? (themes.size > 1 ? tx`Outras perguntas` : tx`Todas as perguntas`));
    questions(items, tx`das submissões`);
  }
  for (const g of analyseRepeats(subs, form).filter((x) => x.count)) {
    section(sectionTitle(g.repeat.label));
    if (g.pyramid?.counted) {
      const { bands, counted, excluded } = g.pyramid;
      block(tx`Pirâmide etária`, tx`${NF.format(counted)} com idade e sexo${excluded ? tx`, ${NF.format(excluded)} sem um dos dois` : ''}`, [tx`Idade`, tx`Feminino`, tx`Masculino`, tx`Feminino (para o gráfico)`],
        // The bars on the left need negative values, which are shown without the sign.
        bands.map((b) => [b.label, b.female, b.male, { v: -b.female, s: 'mirror' }]),
        { kind: 'pyramid', format: '#,##0;#,##0;', series: [{ column: 3, name: tx`Feminino`, color: ORANGE }, { column: 2, name: tx`Masculino`, color: BLUE }] });
    }
    questions(g.items, g.pyramid ? tx`das pessoas` : tx`dos registos`);
  }
  return { name: tx`Gráficos`, widths: [52, 12, 12, 12, 3, 3], rows, charts };
}

// daily: { title, note, head, rows: [[label, count]] }, as drawn on the page. flagged: submissions with alerts.
export function dataSheets({ subs, form, names, alerts, daily, flagged }) {
  return [
    chartSheet({ subs, form, daily, flagged }),
    asTable(tx`Dados`, toRows(submissionColumns(subs, form, names, alerts)), [12]),
    ...form.repeats.map((r) => repeatSheet(subs, r, form, names)),
  ];
}

/* ---------- review list ---------- */
const SEVERITIES = { crit: tx`Crítico`, warn: tx`Atenção`, info: tx`Informação` };

// One row per alert, the most serious first (the order of the quality checks).
export function reviewSheet(subs, form, alerts) {
  const byId = new Map(subs.map((s) => [s._id, s]));
  return asTable(tx`Lista de revisão`, [[tx`Código`, tx`Gravidade`, tx`Alerta`, tx`Motivo`, tx`Dia`, tx`Conta`], ...alerts.map((a) => {
    const s = byId.get(a.id);
    return [a.id, SEVERITIES[a.severity], a.title, { v: a.detail, s: 'wrap' }, day(dayOf(s[form.meta.start]) || dayOf(s._submission_time)), s._submitted_by ?? null];
  })], [12, 13, 34, 70, 13, 22]);
}
