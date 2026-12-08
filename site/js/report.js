// General analysis of a survey by an AI provider. The AI gets the results already computed here, each
// with a reference such as Q12.3, and writes the reference instead of the figure. The page puts the
// figure in, so every number in the report comes from the data.
// Pure functions: no DOM, no network.
import { analyse, analyseRepeats, figure, percent } from './analysis.js';
import { hideContacts, listsPeople, namesSomeone } from './anonymise.js';
import { knownTexts, withFigures } from './figures.js';
import { keyFindings, FINDINGS } from './findings.js';
import { groupedAnswers, openQuestions } from './themes.js';
import { LOCALE, inPortuguese, tx } from './i18n.js';

const DIFFERENCES = 20;
const CONTEXT_LENGTH = 6000;
const NF = new Intl.NumberFormat(LOCALE);
// With few answers a decimal says nothing: one in 12 is 8%, not 8,3%.
export const part = (n, base) => (!base ? '–' : base < FINDINGS.smallBase ? `${Math.round((100 * n) / base)}%` : percent((100 * n) / base));
export const ofBase = (n, base) => tx`${NF.format(n)}\u00a0de\u00a0${NF.format(base)}`; // never broken between lines
// Every result is shown as "9 de 14 (64%)".
export const share = (n, base) => (base ? `${ofBase(n, base)} (${part(n, base)})` : ofBase(n, base));
// In a sentence by the AI the unit comes next: "em 64% (9 de 14) das sessões".
const inSentence = (n, base) => `${part(n, base)} (${ofBase(n, base)})`;
// A group of a difference, as { label, n, pct }.
const groupCount = (g) => [Math.round((g.n * g.pct) / 100), g.n];
export const groupShare = (g, as = share) => tx`${as(...groupCount(g))} em ${g.label}`;
// What the AI gets, the same in every language of the page. A change here makes every kept analysis say that the data changed.
const sentShare = (n, base) => (base < FINDINGS.smallBase ? `${n} de ${base}` : percent((100 * n) / base, 'pt-PT'));
const sentGroup = (g) => `${sentShare(...groupCount(g))} em ${g.label}`;

// Tells whether what an analysis was made from has changed, without keeping it (cyrb53, not for security).
export function fingerprint(data) {
  const text = inPortuguese(data);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

// What the project is about: the form's own texts (the consent statement describes the study) and what
// the researcher wrote.
export function projectContext(form, focus = '') {
  return `<project>\nSurvey: ${form.name}\nTexts in the form:\n${hideContacts(form.notes.join('\n')).slice(0, CONTEXT_LENGTH)}\n</project>` +
    (focus.trim() ? `\n\n<what_the_researcher_wants_to_know>\n${focus.trim()}\n</what_the_researcher_wants_to_know>` : '');
}

// The text sent, and what each reference stands for: { text, tip }.
export function surveyData(subs, form) {
  const facts = new Map();
  const quotes = new Map();
  const out = [];
  let q = 0;
  const table = (items, total, unit) => {
    for (const { kind, question, result } of items) {
      const base = kind === 'freq' ? result.answered : result.n;
      if (!base || (kind === 'num' ? namesSomeone(question) : listsPeople(question))) continue;
      const id = `Q${++q}`;
      out.push(`${id}. ${question.label} [${form.sections.get(question.path)?.label ?? 'no section'}; ${kind === 'num' ? 'number' : result.multiple ? 'several answers allowed' : 'one answer'}; answered by ${base} of ${total} ${unit}]`);
      if (kind === 'num') {
        facts.set(id, { text: figure(result.median, result.decimals), tip: tx`${question.label} Mediana de ${base} respostas` });
        out.push(`  ${id} median ${result.median}, middle half ${result.q1} to ${result.q3}, range ${result.min} to ${result.max}`);
        continue;
      }
      result.rows.filter((r) => r.n).sort((a, b) => b.n - a.n).forEach((r, i) => {
        const ref = `${id}.${i + 1}`;
        facts.set(ref, { text: inSentence(r.n, base), tip: tx`${question.label} ${r.label}: ${r.n} de ${base}` });
        out.push(`  ${ref} ${r.label}: ${sentShare(r.n, base)} (${r.n})`);
      });
    }
  };
  const a = analyse(subs, form);
  out.push(`<results submissions="${subs.length}">`);
  facts.set('N', { text: String(subs.length), tip: tx`Número de submissões` });
  out.push(`  N submissions: ${subs.length}`);
  table(a.items, subs.length, 'submissions');
  out.push('</results>');
  let groups = 0;
  for (const g of analyseRepeats(subs, form)) {
    if (!g.count) continue;
    const ref = `N${++groups}`;
    facts.set(ref, { text: String(g.count), tip: tx`Número de registos em «${g.repeat.label}»` });
    out.push(`<results about="${g.repeat.label}" records="${g.count}" submissions="${g.withRows}">`);
    out.push(`  ${ref} records: ${g.count}`);
    table(g.items, g.count, 'records');
    out.push('</results>');
  }
  const { differences } = keyFindings(subs, form, a.items.filter((i) => !listsPeople(i.question)), DIFFERENCES);
  out.push('<differences_between_groups note="chi-square, corrected for many tests; highest and lowest group">');
  differences.list.forEach((d, i) => {
    facts.set(`D${i + 1}`, { text: tx`${groupShare(d.high, inSentence)}, contra ${groupShare(d.low, inSentence)}`, tip: tx`${d.question.label} ${d.answer}. Por ${d.group.label}` });
    out.push(`  D${i + 1} ${d.question.label} "${d.answer}", by ${d.group.label}: ${sentGroup(d.high)}, contra ${sentGroup(d.low)}`);
  });
  out.push('</differences_between_groups>');
  openQuestions(subs, form).forEach(({ question, answers }, i) => {
    const { answers: texts, left } = groupedAnswers(subs, question);
    out.push(`<open_answers question="${question.label}" answers="${answers}"${left ? ` not_shown="${left}"` : ''}>`);
    texts.forEach((t, k) => {
      const ref = `T${i + 1}.${k + 1}`;
      quotes.set(ref, { text: t.text, n: t.n });
      out.push(`  ${ref} ${t.text}${t.n > 1 ? ` (${t.n} answers)` : ''}`);
    });
    out.push('</open_answers>');
  });
  const labels = [...form.questions, ...form.repeats, ...form.sections.values(), ...Object.values(form.choices).flat()].map((x) => x?.label);
  return { text: out.join('\n'), facts, quotes, known: knownTexts([form.name, ...form.notes, ...labels, ...[...quotes.values()].map((t) => t.text)]) };
}

export const REPORT_TASK = `You are a senior researcher with experience of surveys in the social sciences, anthropology, biology and the environment. You write the analysis of a field survey for the team that has to decide on the project. Work out from the project texts what the project is, what the survey is for and which discipline it belongs to, and follow the good practice of that discipline. Judge every result by one question: does this change what the project should do, for whom, or how?

Basis
- Work out what one submission is: an interview, a household, a group session, a field observation. Use that unit in every sentence. A group session is one record of what several people said: never turn a count of sessions into a count or share of people.
- sample: 2 or 3 sentences on what was collected, who or what it covers, and how far the results can stand for others. Do not assume a random sample unless the texts say so.

Findings
- Give the 5 to 8 findings that matter most to the project, the most important first. Give fewer when there is little data. Leave out results that are merely true.
- Connect evidence from different parts of the survey: who is affected, why, and what it leads to. A finding that restates one table is not enough.
- title: the conclusion itself, as a full statement. text: 2 to 4 sentences of evidence and reasoning. meaning: 1 or 2 sentences on the consequence for this project.
- Look for who is worse off or could be left out, for what could cause conflict or harm, and for results that contradict each other or common assumptions.
- Combine the closed questions with the open answers, and say where they agree and where they do not. Keep minority views that matter, and people's own terms when they carry meaning.
- A difference has to be large enough to matter, not only statistically significant. With few submissions, describe and do not generalise.
- Say what the data show and, separately, what you infer from it. Do not claim causes that the data cannot show.
- quotes: up to 2 references of open answers (such as T1.4) that truly support the finding, or none.

Actions
- 3 to 6 concrete actions that follow from the findings, in order of priority, each with its reason. Specific to this project: no generic advice.

Limits
- 2 to 4 limits of this data that should change how far it is trusted, such as few answers, unclear questions, or suspicious patterns.

Then headline (the single most important message, one sentence) and summary (one paragraph of 3 to 5 sentences that a busy director could read alone).

Figures
- Never write a figure from the results yourself, in digits or in words ("half", "three out of four"). Write its reference in square brackets and the page shows the figure: "${tx`A água é carregada por mulheres adultas em [Q45.1] dos agregados`}" is shown as "${tx`... em 74% dos agregados`}". [Q12.3] becomes a share, [Q14] a median, [N] the number of submissions, [N1] the records of the first group of records, and [D2] a phrase such as "${tx`89% em Urbana, contra 29% em Rural`}".
- Use one reference per pair of brackets, only references that exist, and no more than 4 per finding. Use none in titles.
- Mind the base: a question answered by part of the submissions describes only those.`;

// REPORT_TASK in short, for the user. Never sent.
export const REPORT_CRITERIA = [
  tx`Seguir as boas práticas da disciplina do inquérito: ciências sociais, antropologia, biologia, ambiente ou outra.`,
  tx`Perceber o que é cada submissão (entrevista, agregado, sessão de grupo, observação de campo), descrever a base dos dados e não generalizar para além dela.`,
  tx`Escolher as 5 a 8 conclusões que mais importam para o projeto, ou menos se houver poucos dados, da mais para a menos importante.`,
  tx`Ligar as perguntas fechadas às respostas abertas, e dados de várias partes do inquérito: quem é afetado, porquê e com que consequências.`,
  tx`Procurar quem está pior ou pode ficar de fora, o que pode causar conflito ou dano, e resultados que se contradizem.`,
  tx`Separar o que os dados mostram do que é interpretação, sem afirmar causas que os dados não provam.`,
  tx`Propor 3 a 6 ações concretas, por prioridade, e indicar 2 a 4 limites dos dados.`,
  tx`Não escrever números dos resultados, nem por extenso: a IA indica a referência e a página põe o número.`,
];

const text = { type: 'string' };
const list = (properties) => ({ type: 'array', items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } });
const REPORT = { sample: text, findings: list({ title: text, text, meaning: text, quotes: { type: 'array', items: text } }), actions: list({ action: text, reason: text }),
  limits: { type: 'array', items: text }, headline: text, summary: text };
export const REPORT_SCHEMA = { type: 'object', additionalProperties: false, required: Object.keys(REPORT), properties: REPORT };

// What the AI is writing, from the part of its JSON reply that has arrived. Null before the first field.
export function reportStep(partial) {
  const keys = [...partial.matchAll(/[{,]\s*"(sample|title|actions|limits|headline|summary)"\s*:/g)].map((m) => m[1]);
  const last = keys.at(-1);
  if (last === 'title') return tx`A escrever a conclusão ${keys.filter((k) => k === 'title').length}`;
  return { sample: tx`A escrever a base da análise`, actions: tx`A escrever o que fazer`, limits: tx`A escrever os cuidados na leitura`, headline: tx`A escrever o resumo`, summary: tx`A escrever o resumo` }[last] ?? null;
}

// The report with figures and quotes in place, ready to keep and show. Null when it has no findings.
export function readReport(reply, { facts, quotes, known }) {
  const rich = (x) => withFigures(x, facts, known);
  const items = (x) => (Array.isArray(x) ? x.filter(Boolean) : []);
  const findings = items(reply?.findings).map((f) => ({ title: rich(f.title), text: rich(f.text), meaning: rich(f.meaning),
    quotes: items(f.quotes).map((r) => quotes.get(String(r).replace(/[[\]\s]/g, ''))).filter(Boolean).slice(0, 2) })).filter((f) => f.title.length && f.text.length);
  if (!findings.length) return null;
  return { headline: rich(reply.headline), summary: rich(reply.summary), sample: rich(reply.sample), findings,
    actions: items(reply.actions).map((a) => ({ action: rich(a.action), reason: rich(a.reason) })), limits: items(reply.limits).map(rich) };
}
