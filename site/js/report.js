// General analysis of a survey by an AI provider. The AI gets the results already computed here, each
// with a reference such as Q12.3, and writes the reference instead of the figure. The page puts the
// figure in, so every number in the report comes from the data.
// Pure functions: no DOM, no network.
import { analyse, analyseRepeats } from './analysis.js';
import { hideContacts, listsPeople, namesSomeone } from './anonymise.js';
import { keyFindings, FINDINGS } from './findings.js';
import { groupedAnswers, openQuestions } from './themes.js';

const DIFFERENCES = 20;
const CONTEXT_LENGTH = 6000;
const NF1 = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });
const share = (n, base) => (base < FINDINGS.smallBase ? `${n} de ${base}` : `${100 * n >= 10 * base || !n ? Math.round((100 * n) / base) : NF1.format((100 * n) / base)}%`);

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
        facts.set(id, { text: NF1.format(result.median), tip: `${question.label} Mediana de ${base} respostas` });
        out.push(`  ${id} median ${result.median}, middle half ${result.q1} to ${result.q3}, range ${result.min} to ${result.max}`);
        continue;
      }
      result.rows.filter((r) => r.n).sort((a, b) => b.n - a.n).forEach((r, i) => {
        const ref = `${id}.${i + 1}`;
        facts.set(ref, { text: share(r.n, base), tip: `${question.label} ${r.label}: ${r.n} de ${base}` });
        out.push(`  ${ref} ${r.label}: ${share(r.n, base)} (${r.n})`);
      });
    }
  };
  const a = analyse(subs, form);
  out.push(`<results interviews="${subs.length}">`);
  table(a.items, subs.length, 'interviews');
  out.push('</results>');
  for (const g of analyseRepeats(subs, form)) {
    if (!g.count) continue;
    out.push(`<results about="${g.repeat.label}" records="${g.count}" interviews="${g.withRows}">`);
    table(g.items, g.count, 'records');
    out.push('</results>');
  }
  const { differences } = keyFindings(subs, form, a.items.filter((i) => !listsPeople(i.question)), DIFFERENCES);
  out.push('<differences_between_groups note="chi-square, corrected for many tests; highest and lowest group">');
  differences.list.forEach((d, i) => {
    const part = (g) => `${share(Math.round((g.n * g.pct) / 100), g.n)} em ${g.label}`;
    const text = `${part(d.high)}, contra ${part(d.low)}`;
    facts.set(`D${i + 1}`, { text, tip: `${d.question.label} ${d.answer}. Por ${d.group.label}` });
    out.push(`  D${i + 1} ${d.question.label} "${d.answer}", by ${d.group.label}: ${text}`);
  });
  out.push('</differences_between_groups>');
  openQuestions(subs, form).forEach(({ question, answers }, i) => {
    const { answers: texts, left } = groupedAnswers(subs, question);
    out.push(`<open_answers question="${question.label}" people="${answers}"${left ? ` not_shown="${left}"` : ''}>`);
    texts.forEach((t, k) => {
      const ref = `T${i + 1}.${k + 1}`;
      quotes.set(ref, { text: t.text, n: t.n });
      out.push(`  ${ref} ${t.text}${t.n > 1 ? ` (${t.n} people)` : ''}`);
    });
    out.push('</open_answers>');
  });
  return { text: out.join('\n'), facts, quotes };
}

export const REPORT_TASK = `You are a senior social researcher writing the analysis of a field survey for the team that has to decide on the project. Work out from the project texts what the project is and what the survey is for, and judge every result by one question: does this change what the project should do, for whom, or how?

Findings
- Give the 5 to 8 findings that matter most to the project, the most important first. Leave out results that are merely true.
- Connect evidence from different parts of the survey: who is affected, why, and what it leads to. A finding that restates one table is not enough.
- title: the conclusion itself, as a full statement. text: 2 to 4 sentences of evidence and reasoning. meaning: 1 or 2 sentences on the consequence for this project.
- Look for who is worse off or could be left out, for what could cause conflict or harm, and for results that contradict each other or common assumptions.
- Say what the data show and, separately, what you infer from it. Do not claim causes that the data cannot show.
- quotes: up to 2 references of open answers (such as T1.4) that truly support the finding, or none.

Actions
- 3 to 6 concrete actions that follow from the findings, in order of priority, each with its reason. Specific to this project: no generic advice.

Limits
- 2 to 4 limits of this data that should change how far it is trusted, such as few answers, unclear questions, or suspicious patterns.

Then headline (the single most important message, one sentence) and summary (one paragraph of 3 to 5 sentences that a busy director could read alone).

Figures
- Never write a figure from the results yourself. Write its reference in square brackets and the page shows the figure: "A água é carregada por mulheres adultas em [Q45.1] dos agregados" is shown as "... em 74% dos agregados". [Q12.3] becomes a share, [Q14] a median, and [D2] a phrase such as "89% em Urbana, contra 29% em Rural".
- Use one reference per pair of brackets, only references that exist, and no more than 4 per finding. Use none in titles.
- Mind the base: a question answered by part of the interviews describes only those people.`;

// REPORT_TASK in short, for the user. Never sent.
export const REPORT_CRITERIA = [
  'Escolher as 5 a 8 conclusões que mais importam para o projeto, da mais para a menos importante.',
  'Ligar dados de várias partes do inquérito: quem é afetado, porquê e com que consequências.',
  'Procurar quem está pior ou pode ficar de fora, o que pode causar conflito ou dano, e resultados que se contradizem.',
  'Separar o que os dados mostram do que é interpretação, sem afirmar causas que os dados não provam.',
  'Propor 3 a 6 ações concretas, por prioridade, e indicar 2 a 4 limites dos dados.',
  'Não escrever números dos resultados: a IA indica a referência e a página põe o número.',
];

const text = { type: 'string' };
const list = (properties) => ({ type: 'array', items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } });
const REPORT = { findings: list({ title: text, text, meaning: text, quotes: { type: 'array', items: text } }), actions: list({ action: text, reason: text }),
  limits: { type: 'array', items: text }, headline: text, summary: text };
export const REPORT_SCHEMA = { type: 'object', additionalProperties: false, required: Object.keys(REPORT), properties: REPORT };

// What the AI is writing, from the part of its JSON reply that has arrived. Null before the first finding.
export function reportStep(partial) {
  const keys = [...partial.matchAll(/[{,]\s*"(title|actions|limits|headline|summary)"\s*:/g)].map((m) => m[1]);
  const last = keys.at(-1);
  if (last === 'title') return `A escrever a conclusão ${keys.filter((k) => k === 'title').length}`;
  return { actions: 'A escrever o que fazer', limits: 'A escrever os cuidados na leitura', headline: 'A escrever o resumo', summary: 'A escrever o resumo' }[last] ?? null;
}

// Splits a text into plain strings and figures. A percentage typed by the AI is marked as unchecked.
export function withFigures(raw, facts) {
  const parts = [];
  let at = 0;
  const source = String(raw ?? '').replace(/\s*\[T\d+\.\d+(?:\s*[,;]\s*T\d+\.\d+)*\]/g, ''); // quotes have their own place
  for (const m of source.matchAll(/\[([QD]\d+(?:\.\d+)?(?:\s*[,;]\s*[QD]\d+(?:\.\d+)?)*)\]|\d+(?:[.,]\d+)?\s?%/g)) {
    parts.push(source.slice(at, m.index));
    at = m.index + m[0].length;
    if (!m[1]) { parts.push({ text: m[0], tip: 'Número escrito pela IA: confirme-o nos quadros', unchecked: true }); continue; }
    m[1].split(/\s*[,;]\s*/).forEach((ref, i) => {
      if (i) parts.push('; ');
      parts.push(facts.get(ref) ?? { text: '(sem dados)', tip: `A IA citou um resultado que não existe: ${ref}`, unchecked: true });
    });
  }
  parts.push(source.slice(at));
  return parts.filter((p) => p !== '');
}

// The report with figures and quotes in place, ready to keep and show. Null when it has no findings.
export function readReport(reply, { facts, quotes }) {
  const rich = (x) => withFigures(x, facts);
  const items = (x) => (Array.isArray(x) ? x.filter(Boolean) : []);
  const findings = items(reply?.findings).map((f) => ({ title: rich(f.title), text: rich(f.text), meaning: rich(f.meaning),
    quotes: items(f.quotes).map((r) => quotes.get(String(r).replace(/[[\]\s]/g, ''))).filter(Boolean).slice(0, 2) })).filter((f) => f.title.length && f.text.length);
  if (!findings.length) return null;
  return { headline: rich(reply.headline), summary: rich(reply.summary), findings,
    actions: items(reply.actions).map((a) => ({ action: rich(a.action), reason: rich(a.reason) })), limits: items(reply.limits).map(rich) };
}
