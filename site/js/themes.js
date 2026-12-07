// Open-ended answers: which questions have them, and how the themes found by the AI are counted. The AI
// returns theme names and answer numbers; counts and quotes come from the local data.
// Pure functions: no DOM, no network.
import { words } from './analysis.js';
import { hideContacts, isPrivateText } from './anonymise.js';

export const OPEN = {
  minAnswers: 20,  // fewer make it easier to recognise who said what
  minWords: 3,     // on average; shorter answers are labels, not opinions
  maxTexts: 1000,  // different answers per question
};

const GROUP_SESSION = ['participantes', 'participants', 'focal', 'focais', 'focus', 'fgd'];
const textOf = (sub, q) => String(sub[q.path] ?? '').trim();

// Focus groups are left out of every AI analysis (owner decision, 2026-12-06).
export const isGroupSession = (form) => [form.name, ...[...form.sections.values()].filter(Boolean).map((s) => s.label)]
  .some((label) => words(label).some((w) => GROUP_SESSION.includes(w)));

export function openQuestions(subs, form) {
  return form.questions.filter((q) => q.type === 'text' && !q.inRepeat && !isPrivateText(q, form) && !/^\s*(especifi|specif)/i.test(q.label))
    .map((question) => ({ question, texts: subs.map((s) => textOf(s, question)).filter(Boolean) }))
    .filter(({ texts }) => texts.length >= OPEN.minAnswers && texts.reduce((t, x) => t + x.split(/\s+/).length, 0) / texts.length >= OPEN.minWords)
    .map(({ question, texts }) => ({ question, answers: texts.length }));
}

// Equal answers together, the most frequent first. Nothing here says which submission an answer came from.
export function groupedAnswers(subs, question) {
  const counts = new Map();
  for (const s of subs) {
    const text = hideContacts(textOf(s, question)).replace(/\s+/g, ' ');
    if (text) counts.set(text, (counts.get(text) || 0) + 1);
  }
  const all = [...counts].map(([text, n]) => ({ text, n })).sort((a, b) => b.n - a.n || (a.text < b.text ? -1 : 1));
  return { answers: all.slice(0, OPEN.maxTexts), left: Math.max(0, all.length - OPEN.maxTexts) };
}

export const THEMES_TASK = `You are a senior social researcher. You read the answers to one open-ended survey question and tell the project team what people are saying.

- Find the themes people actually raise, usually 3 to 7. A theme is a specific message ("Receio de que o preço da água suba"), not a topic label ("Água").
- Put each answer number in every theme it clearly supports, normally one. Leave out answers that say nothing.
- description: one sentence that adds the detail or nuance the theme name leaves out.
- meaning: two or three sentences on what this implies for the project, concrete enough to act on.
- summary: two or three sentences with the main message, including any disagreement between people.
- Write no figures: the page counts the answers itself.`;

// THEMES_TASK in short, for the user. Never sent.
export const THEMES_CRITERIA = [
  'Encontrar os temas que as pessoas levantam, normalmente 3 a 7, escritos como mensagens concretas.',
  'Pôr cada resposta nos temas que apoia claramente, normalmente um, e deixar de fora as que não dizem nada.',
  'Resumir a mensagem principal, incluindo desacordos, e dizer o que implica para o projeto.',
  'Não escrever números: é a página que conta as pessoas.',
];

export const THEMES_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['themes', 'summary', 'meaning'],
  properties: {
    themes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'description', 'answers'],
      properties: { name: { type: 'string' }, description: { type: 'string' }, answers: { type: 'array', items: { type: 'integer' } } } } },
    summary: { type: 'string' }, meaning: { type: 'string' },
  },
};

export function themesInput(question, answers, context) {
  return `${context}\n\n<question>${question.label}</question>\n\n<answers>\n${answers.map((a, i) => `${i + 1}. ${a.text}${a.n > 1 ? ` (${a.n} people)` : ''}`).join('\n')}\n</answers>`;
}

// What the AI is writing, from the part of its JSON reply that has arrived. Null before the first theme.
export function themesStep(partial) {
  const keys = [...partial.matchAll(/[{,]\s*"(name|summary|meaning)"\s*:/g)].map((m) => m[1]);
  if (!keys.length) return null;
  return keys.at(-1) === 'name' ? `A escrever o tema ${keys.filter((k) => k === 'name').length}` : 'A escrever o resumo';
}

// Keeps only answer numbers that were sent, and counts people. Returns null when there is no usable theme.
export function readThemes(reply, answers) {
  const total = answers.reduce((t, a) => t + a.n, 0);
  const themes = (Array.isArray(reply?.themes) ? reply.themes : []).map((t) => {
    const own = [...new Set(Array.isArray(t?.answers) ? t.answers : [])].map((n) => answers[n - 1]).filter(Boolean).sort((a, b) => b.n - a.n);
    return { name: String(t?.name ?? '').trim(), description: String(t?.description ?? '').trim(), answers: own, n: own.reduce((s, a) => s + a.n, 0) };
  }).filter((t) => t.name && t.n).sort((a, b) => b.n - a.n);
  return themes.length ? { summary: String(reply.summary ?? ''), meaning: String(reply.meaning ?? ''), total, themes } : null;
}
