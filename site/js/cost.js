// What the AI analyses cost. Pure: no DOM, no network, no storage.
// An estimate: the tokens the provider reports, at its list prices. The real bill is in the provider's account.

// USD per million tokens, standard tier, from the providers' pricing pages on 2026-12-07. Besides the two
// models the page asks for, the Claude models that may answer after a refusal (see `fallbacks` in ai.js).
const claude = (input, output, read) => ({ input, output, read, write: input * 1.25 });
const PRICES = {
  'claude-opus-5-5': claude(4, 20, 0.2),
  'claude-opus-5': claude(5, 25, 0.5),
  'claude-opus-4-8': claude(5, 25, 0.5),
  'claude-opus-4-7': claude(5, 25, 0.5),
  'claude-sonnet-5-5': claude(2, 10, 0.1),
  'claude-sonnet-5': claude(2, 10, 0.2),
  // Above 272 000 input tokens, the whole request costs more.
  'gpt-6.2-astra': { input: 8, output: 40, read: 0.4, write: 10, long: { over: 272000, input: 2, output: 1.5 } },
};

// A reply may name a dated version of the model. The longest name wins: claude-opus-5-5 is not claude-opus-5.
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

const USD = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const showCost = (usd) => (usd > 0 && usd < 0.01 ? 'menos de 0,01 $' : `${USD.format(usd)} $`);
