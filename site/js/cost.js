// What the AI analyses cost. Pure: no DOM, no network, no storage.
// An estimate: the tokens the provider reports, at its list prices. The real bill is in the provider's account.
import { LOCALE, tx } from './i18n.js';

// USD per million tokens, standard tier, from the providers' pricing pages on 2026-12-08. Besides the two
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

/* ---------- totals, as kept in the browser: { since, projects: { uid: usd } } ---------- */
export function addCost(spent, uid, usd, now) {
  const projects = { ...spent?.projects };
  projects[uid] = (projects[uid] ?? 0) + usd;
  return { since: spent?.since ?? now, projects };
}
export const totalCost = (spent) => Object.values(spent?.projects ?? {}).reduce((a, b) => a + b, 0);

const USD = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const showCost = (usd) => (usd > 0 && usd < 0.01 ? tx`menos de 0,01 $` : tx`${USD.format(usd)} $`);
