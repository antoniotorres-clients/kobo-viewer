// Two questions crossed, with a test of association. Pure functions: no DOM, no network.
import { mentions, repeatRows } from './analysis.js';

export const CROSS = {
  minTest: 20,      // submissions with both answers; below it only the table is shown
  alpha: 0.05,
  shuffles: 9999,
  // A text question can form the groups when its answers are short and repeat (a locality typed by hand).
  maxGroups: 20,
  maxText: 40,
  minPerGroup: 5,   // on average
  perPlace: 3,      // answers per place, on average, for a question to say where an interview was made
  fixed: 0.9,       // how well the place must predict an answer for it to belong to the place
};
export const PLACE = ['bairro', 'aldeia', 'localidade', 'comuna', 'municipio', 'village', 'locality', 'community', 'comunidade', 'district', 'distrito'];

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';
const tidy = (v) => String(v).trim().replace(/\s+/g, ' ');
// Typed answers that differ only in case, accents or spaces are the same answer.
const textKey = (v) => tidy(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const keyOf = (sub, q) => (isBlank(sub[q.path]) ? null : q.type === 'text' ? textKey(sub[q.path]) : String(sub[q.path]));

function groupsWell(subs, q) {
  const answers = subs.filter((s) => !isBlank(s[q.path])).map((s) => tidy(s[q.path]));
  const groups = new Set(answers.map(textKey)).size;
  return groups <= CROSS.maxGroups && answers.length >= groups * CROSS.minPerGroup && answers.every((a) => a.length <= CROSS.maxText);
}

// answers: questions that can be compared. groups: questions that can split the submissions.
export function crossQuestions(subs, form) {
  const varied = form.questions.filter((q) => !q.inRepeat && (q.type === 'select_one' || q.type === 'text')
    && new Set(subs.map((s) => keyOf(s, q)).filter((k) => k !== null)).size > 1);
  return {
    answers: varied.filter((q) => q.type === 'select_one'),
    groups: varied.filter((q) => q.type === 'select_one' || groupsWell(subs, q)),
  };
}

// The answers present, in form order. Typed answers go alphabetically, under their most common spelling.
function categories(subs, q, choices) {
  if (q.type !== 'text') {
    const present = new Set(subs.map((s) => keyOf(s, q)));
    const labels = new Map(choices.map((c) => [c.name, c.label]));
    return [...new Set([...labels.keys(), ...[...present].sort()])].filter((k) => present.has(k)).map((k) => ({ key: k, label: labels.get(k) ?? k }));
  }
  const spellings = new Map();
  for (const s of subs) {
    const k = keyOf(s, q);
    if (!spellings.has(k)) spellings.set(k, new Map());
    const seen = spellings.get(k);
    seen.set(tidy(s[q.path]), (seen.get(tidy(s[q.path])) || 0) + 1);
  }
  return [...spellings].map(([key, seen]) => ({ key, label: [...seen].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0] }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt', { numeric: true }));
}

// For each submission, the label of the group it falls in, or null without an answer.
export function groupLabels(subs, q, choices = {}) {
  const labels = new Map(categories(subs.filter((s) => keyOf(s, q) !== null), q, choices[q.list] || []).map((c) => [c.key, c.label]));
  return subs.map((s) => labels.get(keyOf(s, q)) ?? null);
}

/* ---------- answers that belong to the place, such as urban or rural ---------- */
// Forty interviews in two villages say little about rural areas in general: people in one village are
// alike. When a question has the same answer all over each place, the places are compared, not the interviews.

const tally = (keys) => keys.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
const mostCommon = (counts) => [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));

// The question that tells places apart best, or null.
export function placeQuestion(subs, form) {
  let best = null;
  for (const q of form.questions) {
    if (q.inRepeat || (q.type !== 'select_one' && q.type !== 'text') || q.label.trim().split(/\s+/).length > 5 || !mentions(q, PLACE)) continue;
    const keys = subs.map((s) => keyOf(s, q)).filter((k) => k !== null);
    const places = new Set(keys).size;
    if (places > 1 && keys.length >= subs.length * 0.8 && keys.length >= places * CROSS.perPlace && places > (best?.places ?? 0)) best = { q, places };
  }
  return best?.q ?? null;
}

// The answer of each place to q, or null when q varies inside the places. A question with one very common
// answer does not count: the place has to add something to the overall share (Goodman and Kruskal's lambda).
export function answerByPlace(subs, q, place) {
  if (!place || q === place) return null;
  const both = subs.filter((s) => keyOf(s, q) !== null && keyOf(s, place) !== null);
  if (!both.length) return null;
  const inPlace = new Map();
  for (const s of both) inPlace.set(keyOf(s, place), [...(inPlace.get(keyOf(s, place)) ?? []), keyOf(s, q)]);
  const top = new Map([...inPlace].map(([k, answers]) => [k, mostCommon(tally(answers))]));
  const overall = mostCommon(tally(both.map((s) => keyOf(s, q))))[1];
  const right = sum([...top.values()].map(([, n]) => n));
  if (both.length === overall || (right - overall) / (both.length - overall) < CROSS.fixed) return null;
  const answers = new Map([...top].map(([k, [answer]]) => [k, answer]));
  const groups = new Set(answers.values()).size;
  // One place in each group: comparing communes is then comparing their villages, which is fine.
  return groups > 1 && (answers.size > groups || !mentions(q, PLACE)) ? answers : null;
}

// Permutation test that shuffles whole places. valueOf gives the other answer of a submission, or null.
export function placesP(subs, place, answers, valueOf) {
  const cols = new Map();
  const rows = new Map();
  for (const s of subs) {
    const at = keyOf(s, place);
    const value = valueOf(s);
    if (value === null || !answers.has(at)) continue;
    if (!cols.has(value)) cols.set(value, cols.size);
    if (!rows.has(at)) rows.set(at, []);
    rows.get(at)[cols.get(value)] = (rows.get(at)[cols.get(value)] || 0) + 1;
  }
  const table = [...rows.values()].map((r) => Array.from({ length: cols.size }, (_, j) => r[j] || 0));
  const codes = [...new Set([...rows.keys()].map((k) => answers.get(k)))];
  const labels = [...rows.keys()].map((k) => codes.indexOf(answers.get(k)));
  const colSums = [...cols.values()].map((j) => sum(table.map((r) => r[j])));
  const n = sum(colSums);
  const statistic = () => {
    const cells = codes.map(() => colSums.map(() => 0));
    table.forEach((r, i) => r.forEach((c, j) => { cells[labels[i]][j] += c; }));
    return n * (sum(cells.map((r) => { const total = sum(r); return sum(r.map((c, j) => (c * c) / (total * colSums[j]))); })) - 1);
  };
  const real = statistic();
  const random = generator(20261206);
  let hits = 0;
  for (let round = 0; round < CROSS.shuffles; round++) {
    for (let i = labels.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [labels[i], labels[j]] = [labels[j], labels[i]];
    }
    if (statistic() >= real - 1e-7 * Math.max(1, real)) hits++;
  }
  return { p: (hits + 1) / (CROSS.shuffles + 1), places: rows.size };
}

// The test of a crosstab, by places when one of the two questions belongs to them.
function testOf(subs, group, answer, counts, place) {
  const test = association(counts);
  if (!test.method || group === place || answer === place) return test;
  for (const [q, other] of [[group, answer], [answer, group]]) {
    const answers = answerByPlace(subs, q, place);
    if (!answers) continue;
    const { p, places } = placesP(subs, place, answers, (s) => keyOf(s, other));
    return { ...test, method: 'places', p, places, fixed: q.label, place: place.label, significant: p < CROSS.alpha };
  }
  return test;
}

// Rows are the groups, columns the answers compared. Only submissions that answered both count.
export function crosstab(subs, group, answer, choices = {}, place = null) {
  const both = subs.filter((s) => keyOf(s, group) !== null && keyOf(s, answer) !== null);
  const rows = categories(both, group, choices[group.list] || []);
  const cols = categories(both, answer, choices[answer.list] || []);
  const rowAt = new Map(rows.map((r, i) => [r.key, i]));
  const colAt = new Map(cols.map((c, i) => [c.key, i]));
  const counts = rows.map(() => cols.map(() => 0));
  for (const s of both) counts[rowAt.get(keyOf(s, group))][colAt.get(keyOf(s, answer))]++;
  return {
    n: both.length, excluded: subs.length - both.length,
    rows: rows.map((r) => r.label), cols: cols.map((c) => c.label), counts, test: testOf(both, group, answer, counts, place),
  };
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

// counts must have no empty row or column. The result says which test ran, or why none did.
// shuffle = false skips the slow permutation test, for callers that try many pairs.
export function association(counts, shuffle = true) {
  const rowSums = counts.map(sum);
  const n = sum(rowSums);
  if (n < CROSS.minTest) return { method: null, reason: 'few' };
  const R = counts.length;
  const C = counts[0].length;
  if (R < 2 || C < 2) return { method: null, reason: 'single' };
  const colSums = counts[0].map((_, j) => sum(counts.map((r) => r[j])));
  const expected = rowSums.flatMap((r) => colSums.map((c) => (r * c) / n));
  const chi2 = sum(counts.flat().map((o, i) => (o - expected[i]) ** 2 / expected[i]));
  const df = (R - 1) * (C - 1);
  // Cochran's conditions: no expected count under 1, and at most a fifth of them under 5.
  const sound = expected.every((e) => e >= 1) && expected.filter((e) => e < 5).length <= expected.length / 5;
  if (!sound && !shuffle) return { method: null, reason: 'sparse' };
  const p = sound ? chiSquareP(chi2, df) : shuffleP(rowSums, colSums, chi2);
  const v = cramersV(chi2, n, R, C);
  return { method: sound ? 'chi2' : 'shuffle', chi2, df, p, v, significant: p < CROSS.alpha, strength: strengthOf(v, Math.min(R, C) - 1) };
}

// Bias-corrected Cramér's V (Bergsma 2013). The plain one is well above zero by chance alone in a
// large table with few answers, and would call every such table a strong association.
export function cramersV(chi2, n, R, C) {
  const fix = (k) => k - 1 - (k - 1) ** 2 / (n - 1);
  const size = Math.min(fix(R), fix(C));
  return size > 0 ? Math.min(1, Math.sqrt(Math.max(0, chi2 / n - ((R - 1) * (C - 1)) / (n - 1)) / size)) : 0;
}

// Cohen's thresholds (0.1, 0.3, 0.5), adjusted to the size of the table.
function strengthOf(v, dfMin) {
  const w = v * Math.sqrt(dfMin);
  return w >= 0.5 ? 'strong' : w >= 0.3 ? 'moderate' : w >= 0.1 ? 'weak' : 'negligible';
}

// Upper tail of the chi-square distribution, from the series of the lower incomplete gamma function.
export function chiSquareP(chi2, df) {
  const a = df / 2;
  const x = chi2 / 2;
  if (x <= 0) return 1;
  // Chernoff bound: the tail is below e^-50, where the series would lose all precision.
  if (x > a && x - a - a * Math.log(x / a) > 50) return 0;
  let logGamma = df % 2 ? Math.log(Math.PI) / 2 : 0; // of a + 1, built up from 1/2 or 1
  for (let k = df % 2 ? 0.5 : 1; k <= a; k++) logGamma += Math.log(k);
  let term = Math.exp(a * Math.log(x) - x - logGamma);
  let lower = term;
  for (let k = a + 1; term > lower * 1e-16; k++) { term *= x / k; lower += term; }
  return Math.min(1, Math.max(0, 1 - lower));
}

// Small seeded generator (mulberry32): the same table always gives the same p.
function generator(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Permutation test: how often shuffled answers give a chi-square at least as large as the real one.
// It depends only on the totals, put in a fixed order, so swapping the two questions changes nothing.
export function shuffleP(rowSums, colSums, chi2) {
  const [a, b] = [rowSums, colSums].map((s) => s.slice().sort((x, y) => y - x))
    .sort((x, y) => x.length - y.length || (x.join() < y.join() ? -1 : 1));
  const n = sum(a);
  const random = generator(20261206);
  const answers = b.flatMap((count, j) => Array(count).fill(j));
  const cells = new Int32Array(a.length * b.length);
  let hits = 0;
  for (let round = 0; round < CROSS.shuffles; round++) {
    cells.fill(0);
    let left = n;
    for (let i = 0; i < a.length; i++) {
      for (let k = 0; k < a[i]; k++) {
        const pick = Math.floor(random() * left--);
        const j = answers[pick];
        answers[pick] = answers[left];
        answers[left] = j;
        cells[i * b.length + j]++;
      }
    }
    let total = 0;
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) total += cells[i * b.length + j] ** 2 / (a[i] * b[j]);
    if (n * (total - 1) >= chi2 - 1e-7 * Math.max(1, chi2)) hits++;
  }
  return (hits + 1) / (CROSS.shuffles + 1);
}

/* ---------- records of one repeat group, such as the people of a household or the pedestrians of a count ---------- */
// Kept apart from crossQuestions and crosstab, which the key findings and the AI request rely on.

// Repeat groups whose records can be crossed: select_one questions of that group only, each with more than one
// answer among its records. [{ repeat, questions }]; a group with fewer than two such questions is left out.
export function repeatCrossQuestions(subs, form) {
  return form.repeats.map((repeat) => {
    const rows = repeatRows(subs, repeat);
    const questions = repeat.questions.filter((q) => q.type === 'select_one'
      && new Set(rows.map((r) => keyOf(r, q)).filter((k) => k !== null)).size > 1);
    return { repeat, questions };
  }).filter((g) => g.questions.length > 1);
}

// Records of one repeat group crossed, rows by group and columns by answer. A table only, never a test: the records
// of one submission (the people of a household, the pedestrians of a session) are not independent of each other.
// submissions: how many submissions have a record with both answers. Null when a question is not of that group.
export function repeatCrosstab(subs, repeat, group, answer, choices = {}) {
  if (group === answer || ![group, answer].every((q) => q.type === 'select_one' && repeat.questions.includes(q))) return null;
  const answered = (r) => keyOf(r, group) !== null && keyOf(r, answer) !== null;
  const records = repeatRows(subs, repeat);
  const both = records.filter(answered);
  const rows = categories(both, group, choices[group.list] || []);
  const cols = categories(both, answer, choices[answer.list] || []);
  const rowAt = new Map(rows.map((r, i) => [r.key, i]));
  const colAt = new Map(cols.map((c, i) => [c.key, i]));
  const counts = rows.map(() => cols.map(() => 0));
  for (const r of both) counts[rowAt.get(keyOf(r, group))][colAt.get(keyOf(r, answer))]++;
  return {
    n: both.length, excluded: records.length - both.length,
    submissions: subs.filter((s) => repeatRows([s], repeat).some(answered)).length,
    rows: rows.map((r) => r.label), cols: cols.map((c) => c.label), counts,
  };
}
