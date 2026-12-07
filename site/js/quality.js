// Quality checks: which submissions deserve a second look, and why. Works with any form and never
// changes a submission. Pure functions: no DOM, no network.
import { durationOf, hasOddDate, median, numericStats } from './analysis.js';
import { coordinates } from './geo.js';

export const LIMITS = {
  duplicateMinutes: 10, // same coordinates, started less than this apart
  shortShare: 0.25,     // of the project's median duration
  minDurations: 3,
  iqrFactor: 1.5,
  minValues: 10,        // fewer answers than this say nothing about what is unusual
  minMedian: 5,         // below it (rooms, for example) one unit more already looks unusual
  partialShare: 0.5,    // of the median number of answers
};

const ANSWERED_TYPES = new Set(['text', 'integer', 'decimal', 'range', 'select_one', 'select_multiple',
  'date', 'time', 'datetime', 'dateTime', 'image', 'audio', 'video', 'file', 'barcode', 'acknowledge']);
const NUMERIC = new Set(['integer', 'decimal', 'range']);
const AGE = /(^|[^a-zà-ÿ])(idades?|ages?)([^a-zà-ÿ]|$)/i;

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';

// Interview start when both have one, otherwise the arrival time of both.
function minutesApart(a, b, form) {
  for (const key of [form.meta.start, '_submission_time']) {
    const gap = Math.abs(Date.parse(a[key]) - Date.parse(b[key])) / 60000;
    if (Number.isFinite(gap)) return gap;
  }
  return Infinity;
}

function duplicates(subs, form) {
  const places = new Map();
  for (const sub of subs) {
    const c = coordinates(sub, form);
    if (!c) continue;
    const key = `${c.lat},${c.lon}`;
    if (!places.has(key)) places.set(key, []);
    places.get(key).push(sub);
  }
  const twins = new Map();
  const link = (a, b) => twins.set(a, [...(twins.get(a) || []), b._id]);
  for (const group of places.values()) {
    group.forEach((a, i) => group.slice(i + 1).forEach((b) => {
      if (minutesApart(a, b, form) < LIMITS.duplicateMinutes) { link(a, b); link(b, a); }
    }));
  }
  return { ran: places.size > 0, hits: subs.filter((s) => twins.has(s)).map((s) => ({ id: s._id, twins: twins.get(s) })) };
}

// A refused interview is short because most questions were skipped. Submissions with far fewer
// answers than usual are left out, both of the median and of the alert.
function shortInterviews(subs, form) {
  const questions = form.questions.filter((q) => !q.inRepeat);
  const answers = new Map(subs.map((s) => [s, questions.filter((q) => !isBlank(s[q.path])).length]));
  const usual = median([...answers.values()]);
  const timed = subs.filter((s) => answers.get(s) >= usual * LIMITS.partialShare)
    .map((s) => ({ id: s._id, minutes: durationOf(s, form) })).filter((x) => x.minutes !== null);
  if (timed.length < LIMITS.minDurations) return { ran: false, hits: [] };
  const mid = median(timed.map((x) => x.minutes));
  return { ran: true, median: mid, hits: timed.filter((x) => x.minutes < mid * LIMITS.shortShare) };
}

function oddDates(subs, form) {
  const ran = !!form.meta.start && subs.some((s) => s[form.meta.start] && s._submission_time);
  return { ran, hits: ran ? subs.filter((s) => hasOddDate(s, form)).map((s) => ({ id: s._id, start: s[form.meta.start] })) : [] };
}

function withoutGps(subs, form) {
  const ran = form.questions.some((q) => q.type === 'geopoint' && !q.inRepeat && !form.logic.get(q.path).conditional);
  return { ran, hits: ran ? subs.filter((s) => !coordinates(s, form)).map((s) => ({ id: s._id })) : [] };
}

// Only questions that are always asked: a skipped question is blank on purpose. One that nobody
// answered is newer than the data, so it is not a gap in any submission.
function requiredBlank(subs, form) {
  const asked = form.questions.filter((q) => {
    const logic = form.logic.get(q.path);
    return ANSWERED_TYPES.has(q.type) && !q.inRepeat && logic.required && !logic.conditional && subs.some((s) => !isBlank(s[q.path]));
  });
  const hits = subs.map((s) => ({ id: s._id, questions: asked.filter((q) => isBlank(s[q.path])).map((q) => q.label) }));
  return { ran: asked.length > 0, hits: hits.filter((h) => h.questions.length) };
}

function outliers(subs, form) {
  const found = new Map();
  let ran = false;
  for (const q of form.questions) {
    if (!NUMERIC.has(q.type) || q.inRepeat || AGE.test(q.label) || AGE.test(q.name)) continue;
    const answers = subs.filter((s) => !isBlank(s[q.path])).map((s) => ({ id: s._id, value: Number(s[q.path]) })).filter((x) => Number.isFinite(x.value));
    const st = numericStats(answers.map((x) => x.value));
    const iqr = st.q3 - st.q1;
    if (st.n < LIMITS.minValues || st.median < LIMITS.minMedian || !(iqr > 0)) continue;
    ran = true;
    for (const { id, value } of answers) {
      if (value >= st.q1 - LIMITS.iqrFactor * iqr && value <= st.q3 + LIMITS.iqrFactor * iqr) continue;
      if (!found.has(id)) found.set(id, { id, values: [] });
      found.get(id).values.push({ label: q.label, value, median: st.median, decimals: st.decimals });
    }
  }
  return { ran, hits: [...found.values()] };
}

// "Other" follow-ups are read from the form logic: a text question shown only when one given
// choice, named or labelled "other", is selected.
function otherFollowUps(form) {
  const out = [];
  for (const q of form.questions) {
    if (q.type !== 'text' || q.inRepeat) continue;
    const m = /^\s*(?:selected\(\s*\$\{([^}]+)\}\s*,\s*['"]([^'"]+)['"]\s*\)|\$\{([^}]+)\}\s*=\s*['"]([^'"]+)['"])\s*$/.exec(form.logic.get(q.path).relevant);
    if (!m) continue;
    const source = form.questions.find((x) => x.name === (m[1] ?? m[3]) && !x.inRepeat);
    const value = m[2] ?? m[4];
    const choice = source && form.choices[source.list]?.find((c) => c.name === value);
    if (choice && (/^(oth|outr)/i.test(choice.name) || /^(other|outr[oa])/i.test(choice.label))) out.push({ q, source, value });
  }
  return out;
}

function otherBlank(subs, form) {
  const pairs = otherFollowUps(form);
  const hits = subs.map((s) => ({ id: s._id, questions: pairs.filter(({ q, source, value }) =>
    isBlank(s[q.path]) && String(s[source.path] ?? '').split(/\s+/).includes(value)).map(({ source }) => source.label) }));
  return { ran: pairs.length > 0, hits: hits.filter((h) => h.questions.length) };
}

// subs: what Kobo holds now. editedIds: submissions whose content changed in the last sync; they
// are a record, not a problem, so they do not count as flagged.
// ran is false when the form or the data cannot answer the check; it is then not a pass.
export function qualityChecks(subs, form, editedIds = []) {
  const checks = [
    { key: 'duplicates', severity: 'crit', ...duplicates(subs, form) },
    { key: 'dates', severity: 'warn', ...oddDates(subs, form) },
    { key: 'short', severity: 'warn', ...shortInterviews(subs, form) },
    { key: 'required', severity: 'warn', ...requiredBlank(subs, form) },
    { key: 'outliers', severity: 'warn', ...outliers(subs, form) },
    { key: 'gps', severity: 'warn', ...withoutGps(subs, form) },
    { key: 'other', severity: 'info', ...otherBlank(subs, form) },
    { key: 'edited', severity: 'log', ran: true, hits: editedIds.map((id) => ({ id })) },
  ];
  const flagged = new Set(checks.filter((c) => c.severity !== 'log').flatMap((c) => c.hits.map((h) => h.id)));
  return { checks, total: subs.length, flagged: flagged.size };
}
