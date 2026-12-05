// Deterministic analysis of submissions. Every number shown on the page comes from here.
// Pure functions: no DOM, no network.

export const NO_ANSWER = '(sem resposta)';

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

export function numericStats(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (!v.length) return { n: 0 };
  const s = v.slice().sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const sd = s.length > 1 ? Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length - 1)) : 0;
  return { n: s.length, mean, median: median(s), sd, min: s[0], max: s[s.length - 1],
    q1: quantile(s, 0.25), q3: quantile(s, 0.75) };
}

export function dayOf(iso) {
  return typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : null;
}

export function summary(subs, form) {
  const days = new Map();
  const people = new Map();
  const durations = [];
  const byStart = !!form?.meta?.start;
  for (const s of subs) {
    // Fieldwork rhythm follows the interview date (form start) when the form records it:
    // a phone that was offline for days sends late, and _submission_time is the arrival date.
    const d = (byStart && dayOf(s[form.meta.start])) || dayOf(s._submission_time);
    if (d) days.set(d, (days.get(d) || 0) + 1);
    if (!isBlank(s._submitted_by)) people.set(s._submitted_by, (people.get(s._submitted_by) || 0) + 1);
    if (form?.meta?.start && form?.meta?.end) {
      const a = Date.parse(s[form.meta.start]);
      const b = Date.parse(s[form.meta.end]);
      const min = (b - a) / 60000;
      if (Number.isFinite(min) && min >= 0 && min <= 24 * 60) durations.push(min);
    }
  }
  const dayKeys = [...days.keys()].sort();
  return {
    count: subs.length,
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
  for (let t = Date.parse(sorted[0] + 'T00:00:00Z'); t <= end && out.length < 400; t += 86400000) {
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

export function analyse(subs, form) {
  const items = [];
  for (const q of form.questions) {
    if (q.inRepeat) continue;
    if (q.type === 'select_one' || q.type === 'select_multiple') {
      items.push({ kind: 'freq', question: q, result: frequencies(subs, q, form.choices[q.list] || []) });
    } else if (q.type === 'integer' || q.type === 'decimal' || q.type === 'range') {
      items.push({ kind: 'num', question: q, result: numericStats(numericValues(subs, q)) });
    }
  }
  return { summary: summary(subs, form), items, skippedRepeats: form.questions.filter((q) => q.inRepeat).length };
}
