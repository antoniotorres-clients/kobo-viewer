// The AI cost estimate: tokens read from both kinds of streamed reply, prices and totals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS } from '../site/js/ai.js';
import { addCost, costExamples, costOf, showCost, totalCost } from '../site/js/cost.js';

const sse = (...events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const attempt = (model, input, output, read = 0, write = 0) => ({ model, input, read, write, output });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('Anthropic: the last totals count once, and a fallback counts each model that ran', () => {
  const start = { type: 'message_start', message: { model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 1 } } };
  const { usage } = PROVIDERS.anthropic;
  assert.deepEqual(usage(sse(start, { type: 'message_delta', delta: {}, usage: { output_tokens: 500 } })), [attempt('claude-sonnet-5-5', 1000, 500)]);
  const iterations = [{ type: 'message', model: 'claude-sonnet-5-5', input_tokens: 1000, output_tokens: 20 }, { type: 'fallback_message', model: 'claude-sonnet-5', input_tokens: 1000, output_tokens: 500 }];
  assert.deepEqual(usage(sse(start, { type: 'message_delta', delta: {}, usage: { output_tokens: 500, iterations } })),
    [attempt('claude-sonnet-5-5', 1000, 20), attempt('claude-sonnet-5', 1000, 500)]);
  assert.deepEqual(usage(sse(start)), [attempt('claude-sonnet-5-5', 1000, 1)]);
  assert.deepEqual(usage(''), []);
});

test('OpenAI: cached tokens are taken out of the input', () => {
  const { usage } = PROVIDERS.openai;
  const reply = (details) => sse({ type: 'response.completed', response: { model: 'gpt-6.2-sol', usage: { input_tokens: 3000, input_tokens_details: details, output_tokens: 700 } } });
  assert.deepEqual(usage(reply({ cached_tokens: 1000, cache_write_tokens: 500 })), [attempt('gpt-6.2-sol', 1500, 700, 1000, 500)]);
  assert.deepEqual(usage(reply(undefined)), [attempt('gpt-6.2-sol', 3000, 700)]);
  assert.deepEqual(usage(sse({ type: 'response.failed', response: { status: 'failed' } })), []);
});

test('each model has its own price, and an unknown one counts as the model asked for', () => {
  const M = 1e6;
  near(costOf([attempt('claude-sonnet-5-5', M, M)], 'claude-sonnet-5-5'), 12);
  near(costOf([attempt('claude-sonnet-5', 0, 0, M)], 'claude-sonnet-5-5'), 0.2);
  near(costOf([attempt('claude-sonnet-5-5-20261001', 0, 0, M, M)], 'claude-sonnet-5-5'), 2.6);
  near(costOf([attempt('claude-new', M, 0), attempt(undefined, 0, M)], 'claude-sonnet-5-5'), 12);
  near(costOf([attempt('gpt-6.2-sol', 100000, 10000)], 'gpt-6.2-sol'), 0.3);
  near(costOf([attempt('gpt-6.2-sol', 300000, 10000)], 'gpt-6.2-sol'), 1.35);
  for (const p of Object.values(PROVIDERS)) assert.ok(costOf([attempt(null, M, 0)], p.model) > 0, `${p.model} has no price`);
});

test('totals add up by project and keep the first date', () => {
  let spent = addCost(null, 'a', 0.5, '2026-12-07');
  spent = addCost(spent, 'b', 0.25, '2026-12-08');
  spent = addCost(spent, 'a', 0.5, '2026-12-09');
  assert.deepEqual(spent, { since: '2026-12-07', projects: { a: 1, b: 0.25 } });
  assert.equal(totalCost(spent), 1.25);
  assert.equal(totalCost(null), 0);
  // Kept in dollars, shown in euros at the fixed rate (1.0846 dollars per euro).
  assert.deepEqual([0, 0.01, 1.3638].map(showCost), ['0,00 €', 'menos de 0,01 €', '1,26 €']);
});

test('the examples in the settings come from the prices, for every provider', () => {
  const { examples, analyses } = costExamples('claude-sonnet-5-5');
  assert.deepEqual(examples.map((e) => showCost(e.usd)), ['0,06 €', '0,15 €', '0,06 €']);
  assert.equal(analyses, 30);
  for (const p of Object.values(PROVIDERS)) assert.ok(costExamples(p.model).examples.every((e) => e.usd > 0 && e.text), `${p.model} has no example`);
});
