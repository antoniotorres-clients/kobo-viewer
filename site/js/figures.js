// Figures inside a text written by the AI. A reference such as [Q12.3] becomes the figure computed by the
// page; a figure the AI typed, in digits or in words, is marked for the reader to check.
// Pure functions: no DOM, no network.
import { words } from './analysis.js';
import { tx } from './i18n.js';

// The AI writes in the language of the page, but a kept analysis can be in another: both are looked for.
const NUM = '\\d+(?:[.,\\u00a0\\u202f ]\\d{3}(?!\\d))*(?:[.,]\\d+)?';
const WORD = '(?:dois|duas|três|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quinze|dezasseis|dezassete|dezoito|dezanove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|(?:duz|trez)ent[ao]s|(?:quatro|seis|sete|oito|nove)cent[ao]s|quinhent[ao]s|mil)';
const WORDS = `${WORD}(?: e (?:uma?|${WORD}))*`;
const WORD_EN = '(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)';
const WORDS_EN = `(?:one (?=hundred|thousand))?${WORD_EN}(?:(?: and |[- ])(?:one|${WORD_EN})(?!\\p{L}))*`;
const ANY = `(?:${NUM}|uma?|${WORDS}|${WORDS_EN}|one)`;
const UNIT = '(?:agregados|famílias|pessoas|submissões|entrevistas|sessões|respostas|inquirid[oa]s|participantes|mulheres|homens|crianças|jovens)';
const UNIT_EN = '(?:(?:group|young|older|adult) )?(?:households|families|people|submissions|interviews|sessions|answers|responses|respondents|participants|women|men|children|records)';
// "a quarter" can be three months, and "half an hour" is not a share.
const SHARE_EN = '(?:one|two)[- ]thirds?|(?:one|two|three|four)[- ]fifths?|(?:one|three)[- ]quarters?|a (?:third|quarter|fifth)(?= of )|half(?!-| an? )';
// "três quartos" can also be bedrooms: it is a share only when "das", "dos" or "de" follows.
const SHARE = '(?:um|dois) terços?|(?:um|dois|três|quatro) quintos?|(?:um|três) quartos?(?= d(?:[ao]s|e) )|metade';
const REFS = '\\[([QDN]\\d*(?:\\.\\d+)?(?:\\s*[,;]\\s*[QDN]\\d*(?:\\.\\d+)?)*)\\]';
const FIGURE = new RegExp(`${REFS}|(?<![\\p{L}\\d]|\\p{L}-)(?:${ANY}\\s?(?:%|por cento|per ?cent)|${ANY} (?:em|de) cada ${ANY}|${ANY} (?:(?:in|out of)(?: every| each)?|of (?:every|each)) ${ANY}|${NUM} (?:em|de|of) ${NUM}|${SHARE}|${SHARE_EN}|${WORDS}(?= ${UNIT})|${WORDS_EN}(?= ${UNIT_EN}(?!\\p{L}))|${NUM}(?:\\s?[-–]\\s?${NUM})?)(?![\\p{L}\\d]|\\.?[ºª°])`, 'giu');

const flat = (text) => ` ${words(text).filter(Boolean).join(' ')} `;

// The form and the answers have figures of their own ("nos últimos 12 meses"). Each sentence counts apart.
export const knownTexts = (texts) => [...new Set(texts.flatMap((t) => String(t ?? '').split(/[;?!\n]|\.(?!\d)/)).filter((t) => /\d|metade|terço|quarto|quinto|cada|half|third|quarter|fifth|every|each/i.test(t)).map(flat))];

// The form can be in Portuguese and the analysis in English.
const SAME = { months: 'meses', years: 'anos', weeks: 'semanas', days: 'dias', hours: 'horas', minutes: 'minutos' };

// "12 meses" is known when one sentence has both the 12 and the word after it. A year is not a result.
function isKnown(figure, after, known) {
  if (/%|por cento|per ?cent/i.test(figure)) return false;
  if (/^(19|20)\d\d(\s?[-–]\s?(19|20)\d\d)?$/.test(figure)) return true;
  const next = /^\s+(\p{L}+)/u.exec(after)?.[1];
  return known.some((text) => text.includes(flat(figure)) && (!next || text.includes(flat(next)) || (Object.hasOwn(SAME, next) && text.includes(flat(SAME[next])))));
}

// Splits a text into plain strings and figures. known: from knownTexts.
export function withFigures(raw, facts, known = []) {
  const parts = [];
  let at = 0;
  const source = String(raw ?? '').replace(/\s*\[T\d+\.\d+(?:\s*[,;]\s*T\d+\.\d+)*\]/g, ''); // quotes have their own place
  for (const m of source.matchAll(FIGURE)) {
    const end = m.index + m[0].length;
    if (!m[1] && isKnown(m[0], source.slice(end), known)) continue;
    parts.push(source.slice(at, m.index));
    at = end;
    if (!m[1]) { parts.push({ text: m[0], tip: tx`Número escrito pela IA: confirma-o nos quadros`, unchecked: true }); continue; }
    m[1].split(/\s*[,;]\s*/).forEach((ref, i) => {
      if (i) parts.push('; ');
      parts.push(facts.get(ref) ?? { text: tx`(sem dados)`, tip: tx`A IA citou um resultado que não existe: ${ref}`, unchecked: true });
    });
  }
  parts.push(source.slice(at));
  return parts.filter((p) => p !== '');
}
