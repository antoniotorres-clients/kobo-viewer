// Key results of any form, picked by fixed rules and without AI: the clearest answers of each section,
// who the people are, and the differences between groups that chance hardly explains.
// Pure functions: no DOM, no network.
import { analyse, mentions, peopleQuestions, repeatRows, words } from './analysis.js';
import { association, crossQuestions, groupLabels, CROSS } from './crosstab.js';

export const FINDINGS = {
  minBase: 0.75,     // share of submissions that must answer a question for it to describe the survey
  smallBase: 20,     // below it "9 de 14" is shown, because a percentage would look too precise
  followUpWords: 4,  // a conditional question this short ("De quê?") cannot be read on its own
  perTheme: 2,       // choice questions per section, plus one number
  total: 12,         // a form with few sections shows more of each, up to about this many
  maxThemes: 12,
  minGroupBase: 0.8, // share of submissions that must answer the question that forms the groups
  minPerGroup: 10,   // answers; smaller groups are left out of a comparison
  differences: 3,
};

// Sections about the interview itself, not about what people answered.
const ADMIN = ['consentimento', 'consent', 'identificacao', 'identification', 'observacoes', 'observations', 'sessao', 'session'];
// Numbers that only identify something: their median means nothing.
const CODES = ['codigo', 'code', 'id', 'telefone', 'telemovel', 'phone', 'contacto', 'contact'];
// "E na época seca?" or "Destas, qual é a mais importante?" cannot be read without the question before.
const FOLLOW_UP = /^(e|and|d?ess[ea]s?|d?est[ea]s?|of these|se sim|if yes|porqu[eê]|why)(?=[\s,?:]|$)/i;
// The form's author says which questions matter most: "Qual é a principal fonte de água?"
const MAIN = ['principal', 'principais', 'main', 'primary'];
const PLACE = ['bairro', 'aldeia', 'localidade', 'comuna', 'municipio', 'village', 'locality', 'community', 'comunidade', 'district', 'distrito'];
const SEX = ['sexo', 'sex', 'genero', 'gender'];

const wordCount = (text) => text.trim().split(/\s+/).length;
const readsAlone = (q, form) => !FOLLOW_UP.test(q.label.trim())
  && !(form.logic.get(q.path).relevant && wordCount(q.label) <= FINDINGS.followUpWords);
const isAdmin = (section) => !!section && words(section.label).some((w) => ADMIN.includes(w));

function choiceResult({ question, result }) {
  const rows = result.rows.filter((r) => r.n).sort((a, b) => b.n - a.n);
  // A clear answer among many options says more than the same share in a yes or no question.
  const score = (rows[0].pct / 100) * Math.log2(Math.max(2, result.rows.length));
  return { kind: 'choice', question, base: result.answered, multiple: result.multiple, top: rows[0], next: rows[1] ?? null, score };
}

// The questions that can stand alone as a result, by section and in form order.
function themesOf(items, form, count) {
  const usable = items.filter(({ kind, question, result }) => {
    const base = kind === 'freq' ? result.answered : result.n;
    return base > 0 && base >= count * FINDINGS.minBase && readsAlone(question, form)
      && (kind === 'freq' ? result.rows.some((r) => r.n) : !mentions(question, CODES));
  });
  const about = usable.filter((i) => !isAdmin(form.sections.get(i.question.path)));
  const themes = new Map();
  for (const item of about.length ? about : usable) {
    const section = form.sections.get(item.question.path);
    if (!themes.has(section)) themes.set(section, []);
    themes.get(section).push(item.kind === 'freq' ? choiceResult(item) : { kind: 'number', question: item.question, base: item.result.n, stats: item.result });
  }
  return [...themes].map(([section, results]) => ({ section, results }));
}

function pickResults(results, size) {
  const choice = results.filter((r) => r.kind === 'choice');
  const main = choice.find((r) => mentions(r.question, MAIN));
  const best = choice.sort((a, b) => (b === main) - (a === main) || b.score - a.score).slice(0, size);
  const number = results.find((r) => r.kind === 'number');
  return results.filter((r) => best.includes(r) || r === number);
}

// Questions that split the submissions into meaningful groups: place, urban or rural, sex.
function groupQuestions(subs, form) {
  return crossQuestions(subs, form).groups.filter((q) => {
    if (subs.filter((s) => s[q.path]).length < subs.length * FINDINGS.minGroupBase) return false;
    const short = wordCount(q.label) <= 5;
    return (short && mentions(q, PLACE)) || (q.type === 'select_one' && ((short && mentions(q, SEX))
      || (form.choices[q.list] || []).some((c) => words(c.label).includes('rural'))));
  });
}

// Compares the share of the most common answer between groups. Many pairs are tried, so each one must
// pass the usual threshold divided by the number of tests (Bonferroni).
function groupDifferences(subs, form, results, limit) {
  const groups = groupQuestions(subs, form);
  let tests = 0;
  const found = [];
  for (const group of groups) {
    const labels = groupLabels(subs, group, form.choices);
    for (const { question, top, multiple } of results) {
      if (groups.includes(question) || form.sections.get(question.path) === form.sections.get(group.path)) continue;
      const counts = new Map();
      subs.forEach((s, i) => {
        const answer = s[question.path];
        if (!answer || labels[i] === null) return;
        if (!counts.has(labels[i])) counts.set(labels[i], { label: labels[i], yes: 0, no: 0, n: 0 });
        const g = counts.get(labels[i]);
        g[(multiple ? String(answer).split(/\s+/).includes(top.name) : String(answer) === top.name) ? 'yes' : 'no']++;
        g.n++;
      });
      const large = [...counts.values()].filter((g) => g.n >= FINDINGS.minPerGroup);
      if (large.length < 2 || !large.some((g) => g.yes) || !large.some((g) => g.no)) continue;
      const test = association(large.map((g) => [g.yes, g.no]), false);
      if (!test.method) continue;
      tests++;
      const shares = large.map((g) => ({ label: g.label, n: g.n, pct: (100 * g.yes) / g.n })).sort((a, b) => b.pct - a.pct);
      found.push({ group, question, answer: top.label, high: shares[0], low: shares[shares.length - 1], groups: shares.length, p: test.p });
    }
  }
  const spread = (d) => d.high.pct - d.low.pct;
  const list = found.filter((d) => d.p < CROSS.alpha / tests).sort((a, b) => spread(b) - spread(a))
    .filter((d, i, all) => all.findIndex((x) => x.question === d.question) === i);
  return { tests, list: list.slice(0, limit) };
}

function peopleSummary(subs, form) {
  for (const repeat of form.repeats) {
    const people = peopleQuestions(repeat, form.choices);
    const rows = people ? repeatRows(subs, repeat) : [];
    if (!rows.length) continue;
    const ages = rows.filter((r) => r[people.age.path]).map((r) => Number(r[people.age.path])).filter((a) => a >= 0 && a <= 120);
    const female = rows.filter((r) => r[people.sex.path] === people.female).length;
    const male = rows.filter((r) => r[people.sex.path] === people.male).length;
    const withRows = subs.filter((s) => repeatRows([s], repeat).length).length;
    return { count: rows.length, withRows, female, sexed: female + male, minors: ages.filter((a) => a < 18).length, aged: ages.length };
  }
  return null;
}

export function keyFindings(subs, form, items = analyse(subs, form).items, limit = FINDINGS.differences) {
  const all = themesOf(items, form, subs.length);
  const size = Math.max(FINDINGS.perTheme, Math.ceil(FINDINGS.total / Math.max(1, all.length)) - 1);
  return {
    people: peopleSummary(subs, form),
    differences: groupDifferences(subs, form, all.flatMap((t) => t.results).filter((r) => r.kind === 'choice'), limit),
    themes: all.slice(0, FINDINGS.maxThemes).map((t) => ({ section: t.section, results: pickResults(t.results, size) })),
    moreThemes: Math.max(0, all.length - FINDINGS.maxThemes),
  };
}
