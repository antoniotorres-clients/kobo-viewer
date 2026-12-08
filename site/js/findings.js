// Key results of any form, picked by fixed rules and without AI: the two clearest answers of each section,
// who the people are, the differences between groups that chance hardly explains, and, when these are few,
// the clearest answers of the survey, so that there is always something to read.
// Pure functions: no DOM, no network.
import { analyse, isRefusal, mentions, peopleQuestions, repeatRows, words } from './analysis.js';
import { answerByPlace, association, crossQuestions, groupLabels, placeQuestion, placesP, CROSS, PLACE } from './crosstab.js';

export const FINDINGS = {
  minBase: 0.75,     // share of submissions that must answer a question for it to describe the survey
  smallBase: 20,     // below it "9 de 14" is shown, because a percentage would look too precise
  followUpWords: 4,  // a conditional question this short ("De quê?") cannot be read on its own
  perTheme: 2,       // choice questions per section
  minGroupBase: 0.8, // share of submissions that must answer the question that forms the groups
  minPerGroup: 10,   // answers; smaller groups are left out of a comparison
  differences: 3,
  sentences: 4,      // people, differences and answers together
};

// Sections about the interview itself, not about what people answered: not compared between groups.
const ADMIN = ['consentimento', 'consent', 'identificacao', 'identification', 'observacoes', 'observations', 'sessao', 'session'];
// Numbers that only identify something: their median means nothing.
const CODES = ['codigo', 'code', 'id', 'telefone', 'telemovel', 'phone', 'contacto', 'contact'];
// "E na época seca?" or "Destas, qual é a mais importante?" cannot be read without the question before.
const FOLLOW_UP = /^(e|and|d?ess[ea]s?|d?est[ea]s?|of these|se sim|if yes|porqu[eê]|why)(?=[\s,?:]|$)/i;
// The form's author says which questions matter most: "Qual é a principal fonte de água?"
const MAIN = ['principal', 'principais', 'main', 'primary'];
const SEX = ['sexo', 'sex', 'genero', 'gender'];

const wordCount = (text) => text.trim().split(/\s+/).length;
const readsAlone = (q, form) => !FOLLOW_UP.test(q.label.trim())
  && !(form.logic.get(q.path).relevant && wordCount(q.label) <= FINDINGS.followUpWords);
const isAdmin = (section) => !!section && words(section.label).some((w) => ADMIN.includes(w));

function choiceResult({ question, result }) {
  const rows = result.rows.filter((r) => r.n).sort((a, b) => b.n - a.n);
  // A clear answer among many options says more than the same share in a yes or no question.
  const score = (rows[0].pct / 100) * Math.log2(Math.max(2, result.rows.length));
  const tied = rows.filter((r) => r.n === rows[0].n);
  const next = rows.filter((r) => r.n === rows[tied.length]?.n);
  return { question, base: result.answered, multiple: result.multiple, top: rows[0], tied, next, score };
}

// Questions by form section, in form order. The Perguntas section of the page uses the same grouping.
export function bySection(items, form) {
  const sections = new Map();
  for (const item of items) {
    const section = form.sections.get(item.question.path);
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section).push(item);
  }
  return sections;
}

// Whether a question can stand alone as a result.
function isUsable({ kind, question, result }, form, count) {
  const base = kind === 'freq' ? result.answered : result.n;
  return base > 0 && base >= count * FINDINGS.minBase && readsAlone(question, form)
    && (kind === 'freq' ? result.rows.some((r) => r.n) : !mentions(question, CODES));
}

const choiceResults = (items) => items.filter((i) => i.kind === 'freq').map(choiceResult);

// Choice questions about what people answered that can be read on their own.
export function standaloneResults(subs, form) {
  return choiceResults(analyse(subs, form).items.filter((i) => i.question.path !== form.consent?.path
    && isUsable(i, form, subs.length) && !isAdmin(form.sections.get(i.question.path))));
}

function pickResults(results) {
  const main = results.find((r) => mentions(r.question, MAIN));
  const best = results.slice().sort((a, b) => (b === main) - (a === main) || b.score - a.score).slice(0, FINDINGS.perTheme);
  return results.filter((r) => best.includes(r));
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
// pass the usual threshold divided by the number of tests (Bonferroni). A group that belongs to the place,
// such as urban or rural, must also pass it when the places are compared instead of the interviews.
function groupDifferences(subs, form, results, limit) {
  const groups = groupQuestions(subs, form);
  const place = placeQuestion(subs, form);
  let tests = 0;
  const found = [];
  for (const group of groups) {
    const labels = groupLabels(subs, group, form.choices);
    const byPlace = answerByPlace(subs, group, place);
    for (const { question, top, multiple } of results) {
      if (groups.includes(question) || form.sections.get(question.path) === form.sections.get(group.path)) continue;
      const counts = new Map();
      const isTop = (s) => (multiple ? String(s[question.path]).split(/\s+/).includes(top.name) : String(s[question.path]) === top.name);
      subs.forEach((s, i) => {
        if (!s[question.path] || labels[i] === null) return;
        if (!counts.has(labels[i])) counts.set(labels[i], { label: labels[i], yes: 0, no: 0, n: 0 });
        const g = counts.get(labels[i]);
        g[isTop(s) ? 'yes' : 'no']++;
        g.n++;
      });
      const large = [...counts.values()].filter((g) => g.n >= FINDINGS.minPerGroup);
      if (large.length < 2 || !large.some((g) => g.yes) || !large.some((g) => g.no)) continue;
      const test = association(large.map((g) => [g.yes, g.no]), false);
      if (!test.method) continue;
      tests++;
      const shares = large.map((g) => ({ label: g.label, n: g.n, pct: (100 * g.yes) / g.n })).sort((a, b) => b.pct - a.pct);
      found.push({ group, question, answer: top.label, high: shares[0], low: shares[shares.length - 1], groups: shares.length, p: test.p,
        holds: () => !byPlace || placesP(subs.filter((_, i) => large.some((g) => g.label === labels[i])), place, byPlace, (s) => (s[question.path] ? isTop(s) : null)).p < CROSS.alpha / tests });
    }
  }
  const spread = (d) => d.high.pct - d.low.pct;
  const list = found.filter((d) => d.p < CROSS.alpha / tests && d.holds()).sort((a, b) => spread(b) - spread(a))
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

// The clearest answers, at most one per section, or a median where no answer of the section stands out. Small
// surveys, such as group sessions, have no groups to compare. Ties are shown only when there is nothing else.
function clearAnswers(items, usable, form, skip, limit) {
  if (limit <= 0) return [];
  const answered = items.filter((i) => isUsable(i, form, 0) && i.question.path !== form.consent?.path && !skip.includes(i.question));
  const about = answered.filter((i) => !isAdmin(form.sections.get(i.question.path)));
  const pool = [about.filter((i) => usable.includes(i)), about, answered].find((p) => p.length) ?? [];
  const sections = [...bySection(pool, form)].filter(([section]) => section).map(([, own]) => own);
  const groups = sections.length ? sections : pool.map((i) => [i]); // without sections, each question stands for itself
  const picked = groups.map((own) => pickResults(choiceResults(own)).sort((a, b) => b.score - a.score));
  const clear = picked.map((results) => results.find((r) => r.tied.length === 1));
  const medians = groups.filter((_, i) => !clear[i]).map((own) => own.find((i) => i.kind === 'num')).filter(Boolean)
    .map(({ question, result }) => ({ question, base: result.n, stats: result }));
  const found = [...clear.filter(Boolean).sort((a, b) => b.score - a.score), ...medians];
  return (found.length ? found : picked.flatMap((results) => results.slice(0, 1))).slice(0, limit);
}

export function keyFindings(all, form, items = analyse(all, form).items, limit = FINDINGS.differences) {
  const subs = all.filter((s) => !isRefusal(s, form)); // many refusals would leave no question answered by almost everyone
  const usable = items.filter((i) => isUsable(i, form, subs.length));
  const about = usable.filter((i) => !isAdmin(form.sections.get(i.question.path)));
  const compared = [...bySection(about.length ? about : usable, form).values()].flat();
  const people = peopleSummary(subs, form);
  const differences = groupDifferences(subs, form, choiceResults(compared), limit);
  return {
    people,
    differences,
    answers: clearAnswers(items, usable, form, differences.list.map((d) => d.question), FINDINGS.sentences - (people ? 1 : 0) - differences.list.length),
    themes: [...bySection(items, form)].map(([section, own]) => (
      { section, questions: own.length, results: pickResults(choiceResults(own.filter((i) => usable.includes(i)))) })),
  };
}
