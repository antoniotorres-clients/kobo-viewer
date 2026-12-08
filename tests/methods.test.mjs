// The technical sheet in index.html quotes limits that live in the code. These tests fail when one changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DATES } from '../site/js/analysis.js';
import { CROSS } from '../site/js/crosstab.js';
import { FINDINGS } from '../site/js/findings.js';
import { LIMITS } from '../site/js/quality.js';

const sheet = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8').match(/<dialog id="methods"[\s\S]*?<\/dialog>/)[0];
const pt = (n) => String(n).replace('.', ',');

test('the technical sheet quotes the limits used by the code', () => {
  for (const text of [
    `a partir de ${CROSS.minTest} submissões`,
    `permutação com ${CROSS.shuffles} repetições`,
    `p &lt; ${pt(CROSS.alpha)}`,
    `Com menos de ${FINDINGS.smallBase} respostas`,
    `grupos com ${FINDINGS.minPerGroup} ou mais respostas`,
    `mais de ${DATES.daysBefore} dias antes`,
    `menos de ${LIMITS.duplicateMinutes} minutos`,
    `menos de ${LIMITS.shortShare * 100}% da duração mediana`,
    `${pt(LIMITS.iqrFactor)} amplitudes interquartis`,
    `ou ${LIMITS.farFactor} nos números pequenos`,
    `mais de ${LIMITS.maxAge} anos`,
  ]) assert.ok(sheet.includes(text), text);
});
