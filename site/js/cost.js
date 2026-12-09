// What the AI analyses cost. Pure: no DOM, no network, no storage.
// An estimate: the tokens the provider reports, at its list prices. The real bill is in the provider's account.
import { LOCALE, tx } from './i18n.js';

// The day PRICES were last checked on the providers' pricing pages; the settings show it next to the examples.
export const CHECKED = '2026-12-09';
// Costs are kept in dollars, as the providers bill them, and shown in euros at this fixed rate: the ECB reference
// rate of 2026-12-08, in dollars per euro. Update it with PRICES.
const USD_PER_EUR = 1.0846;

// USD per million tokens, standard tier, from the providers' pricing pages on CHECKED. Besides the two
// models the page asks for, the Claude model that may answer after a refusal (see `fallbacks` in ai.js).
const claude = (input, output, read) => ({ input, output, read, write: input * 1.25 });
const PRICES = {
  'claude-sonnet-5-5': claude(2, 10, 0.1),
  'claude-sonnet-5': claude(2, 10, 0.2),
  // Above 272 000 input tokens, the whole request costs more.
  'gpt-6.2-sol': { input: 2, output: 10, read: 0.1, write: 2.5, long: { over: 272000, input: 2, output: 1.5 } },
};

// A reply may name a dated version of the model. The longest name wins: claude-sonnet-5-5 is not claude-sonnet-5.
const priceOf = (model) => PRICES[Object.keys(PRICES).filter((name) => String(model).startsWith(name)).sort((a, b) => b.length - a.length)[0]];

// attempts: [{ model, input, read, write, output }], in tokens, where `input` leaves out the cached ones.
// A model without a known price counts as the one that was asked for.
export function costOf(attempts, asked) {
  let usd = 0;
  for (const { model, input, read, write, output } of attempts) {
    const p = priceOf(model) ?? priceOf(asked);
    const times = p.long && input + read + write > p.long.over ? p.long : { input: 1, output: 1 };
    usd += ((input * p.input + read * p.read + write * p.write) * times.input + output * p.output * times.output) / 1e6;
  }
  return usd;
}

/* ---------- what an analysis costs, by fixed examples (settings, "Quanto custa") ---------- */
// Typical sizes in tokens, a guess: the requests of the demo study are 1 000 to 3 000 tokens, real surveys are larger,
// and the reply is the longer part. The prices are those of PRICES, so the examples follow any change there.
const EXAMPLES = [
  { text: () => tx`Análise geral de um inquérito pequeno (30 perguntas)`, input: 10000, output: 4000 },
  { text: () => tx`Análise geral de um inquérito grande (150 perguntas, 500 respostas)`, input: 40000, output: 8000 },
  { text: () => tx`Temas de uma pergunta aberta com 300 respostas`, input: 15000, output: 3000 },
];
export const BUDGET = 5; // euros, about the smallest purchase of Anthropic credits (5 dollars)

// [{ text, usd }] for the model asked for, and how many of the dearest example BUDGET pays for, in tens past 20.
export function costExamples(model) {
  const examples = EXAMPLES.map(({ text, input, output }) => ({ text: text(), usd: costOf([{ model, input, read: 0, write: 0, output }], model) }));
  const most = Math.floor((BUDGET * USD_PER_EUR) / Math.max(...examples.map((e) => e.usd)));
  return { examples, analyses: most > 20 ? Math.floor(most / 10) * 10 : most };
}

/* ---------- totals, as kept in the browser: { since, projects: { uid: usd } } ---------- */
export function addCost(spent, uid, usd, now) {
  const projects = { ...spent?.projects };
  projects[uid] = (projects[uid] ?? 0) + usd;
  return { since: spent?.since ?? now, projects };
}
export const totalCost = (spent) => Object.values(spent?.projects ?? {}).reduce((a, b) => a + b, 0);

const EUR = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const showCost = (usd) => {
  const eur = usd / USD_PER_EUR;
  return eur > 0 && eur < 0.01 ? tx`menos de 0,01 €` : tx`${EUR.format(eur)} €`;
};
export const showEuros = (eur) => showCost(eur * USD_PER_EUR);
