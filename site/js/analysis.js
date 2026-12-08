// Deterministic analysis of submissions. Every number shown on the page comes from here.
// Pure functions: no DOM, no network.
import { LOCALE, tx } from './i18n.js';

export const NO_ANSWER = tx`(sem resposta)`;

const isBlank = (v) => v === undefined || v === null || v === '';

export function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Decimal places in the data, so that 0.04 is never shown as 0.0.
const decimalsOf = (values) => Math.min(6, Math.max(...values.map((v) => (String(v).split('.')[1] ?? '').length)));

// A number for the reader: one decimal place more than the data.
export function figure(x, decimals = 0) {
  if (x === null || x === undefined) return '–';
  return new Intl.NumberFormat(LOCALE, Number.isInteger(x) ? {} : { minimumFractionDigits: 1, maximumFractionDigits: decimals + 1 }).format(x);
}

// 100% always means everyone and 0% no one: 199 of 200 is 99,5%.
export function percent(x, locale = LOCALE) {
  const shown = (n, digits) => `${new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)}%`;
  if (x > 0 && x < 0.05) return `<${shown(0.1, 1)}`;
  if (x >= 99.95 && x < 100) return `>${shown(99.9, 1)}`;
  return shown(x, x === 0 || x === 100 || (x >= 9.95 && x < 99.5) ? 0 : 1);
}

export function numericStats(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (!v.length) return { n: 0 };
  const s = v.slice().sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const sd = s.length > 1 ? Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length - 1)) : null; // one answer has no spread
  return { n: s.length, mean, median: median(s), sd, min: s[0], max: s[s.length - 1],
    q1: quantile(s, 0.25), q3: quantile(s, 0.75), decimals: decimalsOf(s) };
}

export function dayOf(iso) {
  return typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : null;
}

// Minutes between the form's start and end, or null when unknown or implausible.
export function durationOf(sub, form) {
  if (!form?.meta?.start || !form.meta.end) return null;
  const min = (Date.parse(sub[form.meta.end]) - Date.parse(sub[form.meta.start])) / 60000;
  return Number.isFinite(min) && min >= 0 && min <= 24 * 60 ? min : null;
}

// A start date long before the submission arrived, or after it, comes from a device with the wrong date.
// Kobo writes _submission_time in UTC without saying so.
export const DATES = { daysBefore: 90, daysAfter: 1 };
export function hasOddDate(sub, form) {
  const arrived = String(sub._submission_time ?? '');
  const days = (Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(arrived) ? arrived : `${arrived}Z`) - Date.parse(sub[form?.meta?.start])) / 86400000;
  return days > DATES.daysBefore || days < -DATES.daysAfter;
}

// Consent was answered, not with the answer that opens the interview, and the interview is blank (see form.js).
export function isRefusal(sub, form) {
  if (!form?.consent) return false;
  const answer = sub[form.consent.path];
  return !isBlank(answer) && String(answer) !== form.consent.yes && form.consent.opens.every((path) => isBlank(sub[path]));
}

export function summary(subs, form) {
  const days = new Map();
  const people = new Map();
  const durations = [];
  const byStart = !!form?.meta?.start;
  let oddDates = 0;
  let refusals = 0;
  for (const s of subs) {
    const done = !isRefusal(s, form);
    if (!done) refusals++;
    const odd = hasOddDate(s, form);
    if (odd && done) oddDates++; // a refusal is already counted as one
    // Fieldwork rhythm follows the interview date (form start) when the form records it:
    // a phone that was offline for days sends late, and _submission_time is the arrival date.
    const d = (byStart && dayOf(s[form.meta.start])) || dayOf(s._submission_time);
    if (d && !odd) days.set(d, (days.get(d) || 0) + (done ? 1 : 0)); // a day with only refusals is still fieldwork
    if (!isBlank(s._submitted_by)) people.set(s._submitted_by, (people.get(s._submitted_by) || 0) + 1);
    const min = durationOf(s, form);
    if (min !== null && done) durations.push(min);
  }
  const dayKeys = [...days.keys()].sort();
  return {
    count: subs.length, oddDates, refusals,
    dayBasis: byStart ? 'interview' : 'submission',
    first: dayKeys[0] || null,
    last: dayKeys[dayKeys.length - 1] || null,
    perDay: fillDays(dayKeys).map((d) => ({ day: d, n: days.get(d) || 0 })),
    perPerson: [...people.entries()].map(([who, n]) => ({ who, n })).sort((a, b) => b.n - a.n),
    medianDuration: durations.length ? median(durations) : null,
  };
}

function fillDays(sorted) {
  if (!sorted.length) return [];
  const out = [];
  const end = Date.parse(sorted[sorted.length - 1] + 'T00:00:00Z');
  for (let t = Date.parse(sorted[0] + 'T00:00:00Z'); t <= end; t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

// Frequencies for select_one and select_multiple. Percentages are of respondents who answered.
export function frequencies(subs, question, choices = []) {
  const multiple = question.type === 'select_multiple';
  const counts = new Map(choices.map((c) => [c.name, 0]));
  let answered = 0;
  let blank = 0;
  for (const s of subs) {
    const raw = s[question.path];
    if (isBlank(raw)) { blank++; continue; }
    answered++;
    const values = multiple ? String(raw).split(/\s+/).filter(Boolean) : [String(raw)];
    for (const v of new Set(values)) counts.set(v, (counts.get(v) || 0) + 1);
  }
  const labels = new Map(choices.map((c) => [c.name, c.label]));
  const rows = [...counts.entries()].map(([name, n]) => ({
    name, label: labels.get(name) ?? name, n, pct: answered ? (100 * n) / answered : 0,
  }));
  return { answered, blank, multiple, rows };
}

export function numericValues(subs, question) {
  return subs.map((s) => s[question.path]).filter((v) => !isBlank(v)).map(Number).filter(Number.isFinite);
}

function analyseQuestions(rows, questions, choices) {
  const items = [];
  for (const q of questions) {
    if (q.type === 'select_one' || q.type === 'select_multiple') {
      items.push({ kind: 'freq', question: q, result: frequencies(rows, q, choices[q.list] || []) });
    } else if (q.type === 'integer' || q.type === 'decimal' || q.type === 'range') {
      items.push({ kind: 'num', question: q, result: numericStats(numericValues(rows, q)) });
    }
  }
  return items;
}

export function analyse(subs, form) {
  return {
    summary: summary(subs, form),
    items: analyseQuestions(subs, form.questions.filter((q) => !q.inRepeat), form.choices),
    skippedRepeats: form.questions.filter((q) => q.inRepeat).length,
  };
}

/* ---------- repeat groups (for example, household members) ---------- */

// Kobo returns a repeat as an array under the group path; each entry keeps full paths as keys:
// { "c": [{ "c/c_age": "34" }] }. A nested repeat sits inside its parent's entries.
export function repeatRows(subs, repeat) {
  const parents = repeat.parent ? repeatRows(subs, repeat.parent) : subs;
  return parents.flatMap((p) => (Array.isArray(p[repeat.path]) ? p[repeat.path] : []));
}

export const words = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/);
// context: the title of the matrix around a question.
export const mentions = (q, list) => [...words(q.name), ...words(q.label), ...words(q.context)].some((w) => list.includes(w));
const FEMALE = ['f', 'female', 'feminino', 'mulher', 'woman'];
const MALE = ['m', 'male', 'masculino', 'homem', 'man'];

// Herds are listed with age and sex too. "Pessoas que cuidam do gado" still lists people.
const ANIMALS = ['animal', 'animais', 'animals', 'gado', 'livestock', 'cattle', 'bovino', 'bovinos', 'caprino', 'caprinos', 'suino', 'suinos', 'boi', 'bois', 'vaca', 'vacas',
  'cow', 'cows', 'cabra', 'cabras', 'goat', 'goats', 'ovelha', 'ovelhas', 'sheep', 'porco', 'porcos', 'pig', 'pigs', 'galinha', 'galinhas', 'chicken', 'chickens',
  'cao', 'caes', 'dog', 'dogs', 'ave', 'aves', 'bird', 'birds', 'peixe', 'peixes', 'fish'];
const PERSONS = ['pessoa', 'pessoas', 'person', 'persons', 'people', 'membro', 'membros', 'member', 'members'];
const listsAnimals = (repeat, asked) => !mentions(repeat, PERSONS) && ([repeat, ...asked].some((x) => mentions(x, ANIMALS))
  || repeat.questions.some((q) => mentions(q, ['especie', 'species']) && !/em esp[eé]cie/i.test(q.label))); // "pagamento em espécie" is money

// "Com que idade casou?" is the age at an event, "Idade no último aniversário" the age now.
const EVENT = ['at', 'ao', 'when', 'quando', 'first', 'primeiro', 'primeira', 'casou', 'casar', 'casamento', 'married', 'marriage', 'morreu', 'morte', 'death', 'died'];
const NOW = ['aniversario', 'birthday', 'entrevista', 'interview'];
const isPastAge = (q) => (mentions(q, EVENT) || / (com|a) que idade /.test(` ${words(q.label).join(' ')} `)) && !mentions(q, NOW);

// The codes of the two answers of a question about sex, or null when they cannot be told.
// The label decides before the code: in "m = Mulher, h = Homem" the code m does not mean male.
export function sexCodes(sex, choices) {
  const code = (list) => ['label', 'name'].map((key) => (choices[sex.list] || []).find((c) => list.includes(words(c[key]).join(' ').trim()))).find(Boolean)?.name;
  const female = code(FEMALE);
  const male = code(MALE);
  return female && male && female !== male ? { female, male } : null;
}

// A repeat lists people when it asks age in years and sex with recognisable answers.
export function peopleQuestions(repeat, choices) {
  const age = repeat.questions.find((q) => q.type === 'integer' && mentions(q, ['age', 'idade'])
    && !mentions(q, ['months', 'month', 'meses', 'mes']) && !isPastAge(q));
  const sex = repeat.questions.find((q) => q.type === 'select_one' && mentions(q, ['sex', 'sexo', 'gender', 'genero']));
  if (!age || !sex || listsAnimals(repeat, [age, sex])) return null;
  const codes = sexCodes(sex, choices);
  return codes && { age, sex, ...codes };
}

// Five-year age bands by sex, up to the oldest band present. 80 and over share one band.
export function agePyramid(rows, { age, sex, female, male }) {
  const bands = Array.from({ length: 17 }, (_, i) => ({ label: i === 16 ? '80+' : `${i * 5}-${i * 5 + 4}`, female: 0, male: 0 }));
  let counted = 0;
  for (const r of rows) {
    const years = isBlank(r[age.path]) ? NaN : Number(r[age.path]);
    const side = r[sex.path] === female ? 'female' : r[sex.path] === male ? 'male' : null;
    if (!side || !(years >= 0 && years <= 120)) continue;
    bands[Math.min(16, Math.floor(years / 5))][side]++;
    counted++;
  }
  const last = bands.findLastIndex((b) => b.female + b.male > 0);
  return { bands: bands.slice(0, last + 1), counted, excluded: rows.length - counted };
}

export function analyseRepeats(subs, form) {
  return form.repeats.filter((r) => r.questions.length).map((repeat) => {
    const rows = repeatRows(subs, repeat);
    const withRows = subs.filter((s) => repeatRows([s], repeat).length).length;
    const people = peopleQuestions(repeat, form.choices);
    return {
      repeat, count: rows.length, withRows,
      // Submissions without entries (a refused interview, for example) do not pull the mean down.
      mean: withRows ? rows.length / withRows : null,
      pyramid: people ? agePyramid(rows, people) : null,
      items: analyseQuestions(rows, repeat.questions, form.choices),
    };
  });
}
