// Hides names, contacts, places and coordinates in free text before it can be sent to an AI provider.
// It prefers hiding too much. It cannot catch every name, so a person always reviews the result.
// Pure functions: no DOM, no network.
import { mentions, repeatRows, words } from './analysis.js';

const IDENTITY = ['nome', 'nomes', 'name', 'names', 'apelido', 'surname', 'alcunha', 'codigo', 'code', 'id', 'telefone', 'telemovel', 'phone', 'tel',
  'contacto', 'contactos', 'contact', 'email', 'mail', 'whatsapp', 'morada', 'endereco', 'address', 'gps', 'coordenadas', 'coordinates', 'localizacao', 'location'];
const PLACE = ['provincia', 'municipio', 'comuna', 'bairro', 'aldeia', 'localidade', 'zona', 'rua', 'local', 'distrito', 'freguesia', 'province', 'district',
  'village', 'locality', 'community', 'comunidade', 'town', 'city', 'cidade', 'street', 'region', 'regiao'];
const IDENTITY_SECTION = ['identificacao', 'identification', 'sessao', 'session'];

// Questions whose answers say who or where someone is. A long label that only mentions a place
// ("... sobre a vida no bairro?") asks for an opinion.
export function identifies(q, form) {
  const section = form.sections.get(q.path);
  return mentions(q, IDENTITY) || (q.label.trim().split(/\s+/).length <= 5 && mentions(q, PLACE))
    || (!!section && words(section.label).some((w) => IDENTITY_SECTION.includes(w)));
}

// Same length as the text, without accents or capitals, so positions found here hold in the original.
const fold = (text) => Array.from(text, (c) => { const f = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return f.length === c.length ? f : c; }).join('');
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const wholeWords = (list) => (list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.slice().sort((a, b) => b.length - a.length).map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null);

// Words that appear inside names of people and places but identify nobody.
const GENERIC = new Set(`bairro aldeia comuna municipio provincia cidade vila zona rua casa igreja escola mercado hospital posto centro central sede norte sul este oeste
  novo nova velho velha grande junto perto arvore reuniao local catolica para pela pelo com sem por que dos das uma nao sim outro outra
  soba regedor seculo coordenador comissao moradores administracao
  the and near old new north south east west village town church school market`.split(/\s+/));

// Every name, place and code typed in the project's identification fields, whole and word by word.
export function knownValues(subs, form) {
  const found = new Set();
  const add = (value) => {
    const text = fold(String(value ?? '').normalize('NFC')).trim().replace(/\s+/g, ' ');
    if (text.length < 3 || text.length > 60) return;
    if (!GENERIC.has(text) && !/^\d{1,5}$/.test(text)) found.add(text);
    for (const w of text.split(/[^\p{L}\p{N}]+/u)) if (w.length >= 3 && !/^\d+$/.test(w) && !GENERIC.has(w)) found.add(w);
  };
  const collect = (rows, questions) => {
    for (const q of questions.filter((x) => identifies(x, form))) {
      if (q.type === 'text') for (const r of rows) add(r[q.path]);
      // Options of a place question; in an identification section others are answers such as yes or no.
      else if (q.type === 'select_one' && (mentions(q, PLACE) || mentions(q, IDENTITY))) for (const c of form.choices[q.list] || []) add(c.label);
    }
  };
  collect(subs, form.questions.filter((q) => !q.inRepeat));
  for (const repeat of form.repeats) collect(repeatRows(subs, repeat), repeat.questions);
  for (const s of subs) { add(s._submitted_by); add(s.username); }
  return [...found];
}

// Common first names and surnames, also caught in lower case. Names that are everyday words (Rosa, Costa,
// Vitória) are left to the capital letter rule.
const NAMES = `abel adao adelaide adelino adriano afonso agostinho albertina alberto alexandre alfredo alice almeida alvaro amelia ana anabela andre angelina
  antonia antonio armando arnaldo artur augusto aurora beatriz bento bernardo bruno caetano candida carla carlos carolina catarina cecilia celeste celestino
  clara claudia cristina daniel david delfina diogo domingas eduardo elias elisa elsa emilia ermelinda ernesto esteves eugenio eva fatima feliciano
  felisberto fernanda fernandes fernando ferreira filipa filipe filomena florinda francisca francisco gabriel garcia gaspar goncalves guilherme helena
  henrique hermenegildo inacio ines isabel isaias ivone jacinto jaime jeronimo joana joao joaquim joaquina joel jorge jose josefa josefina juliana juliao
  justino laura laurinda leonor lidia lopes lourenco lucas lucia luis luisa luzia madalena manuel manuela marcelino marcos margarida maria mariana mario marta
  martins mateus matias mauricio miguel moises monica natalia nelson nuno olga oliveira osvaldo patricia paula paulina paulo pedro pereira rafael raquel
  raul ribeiro ricardo rita roberto rodrigues rodrigo rogerio rui samuel sandra sara sebastiao sergio silva silvia simao sofia sonia sousa souza susana
  tavares teixeira telma teresa tiago tomas valentim vasco vicente xavier ze zeferino
  john james robert michael william richard joseph thomas elizabeth jennifer linda susan sarah`.split(/\s+/);
const NAME_LIST = wholeWords(NAMES);

// Capitalised words that are not names of people or small places.
const KEEP = new Set(`janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro segunda terca quarta quinta sexta sabado domingo
  sr sra senhor senhora dona dom dr dra padre pastor soba regedor seculo chefe coordenador coordenadora
  deus natal pascoa estado governo administracao igreja escola hospital internet whatsapp facebook kwanza kwanzas covid angola portugal africa europa ong
  january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday i god`.split(/\s+/));

const PATTERNS = [
  ['contacto', /[^\s@]+@[^\s@]+\.[^\s@]+|(?:https?:\/\/|www\.)\S+|(?<!\S)@[\w.]+/giu],
  ['coordenadas', /[-+]?\d{1,3}[.,]\d{4,}|[-+]?\d{1,3}\.\d{3,}\s*[,; ]\s*[-+]?\d{1,3}\.\d{3,}|\d{1,3}\s*[°º]\s*\d{1,2}(?:[.,]\d+)?(?:\s*['’′]\s*\d{0,2}(?:[.,]\d+)?\s*["”″]?)?/gu],
  ['data', /(?<!\d)\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}(?!\d)/gu],
  ['número', /\+?\d(?:[\s().-]{0,2}\d){6,}|\d{6,}/gu],
  ['código', /(?<![\p{L}\p{N}])(?!COVID)(?=[A-Z\d-]*\d{2})(?=[A-Z\d-]*[A-Z])[A-Z\d-]{5,}(?![\p{L}\p{N}])/gu],
];

const TITLES = ['sr', 'sra', 'srª', 'senhor', 'senhora', 'dona', 'dom', 'dr', 'dra', 'drª', 'doutor', 'doutora', 'eng', 'engenheiro', 'prof', 'professor', 'professora', 'padre', 'pastor',
  'irmao', 'irmã', 'irmão', 'tio', 'tia', 'mano', 'mana', 'avo', 'avó', 'avô', 'papá', 'mamã', 'soba', 'regedor', 'seculo', 'século', 'chefe', 'coordenador', 'coordenadora', 'enfermeiro', 'enfermeira', 'mr', 'mrs', 'ms', 'miss', 'chief'];
const anyCase = TITLES.flatMap((t) => [t, t[0].toUpperCase() + t.slice(1), t.toUpperCase()]).join('|');
const NAME = "\\p{Lu}[\\p{L}'’-]*(?:\\s+(?:(?:d[aeo]s?|e)\\s+)?\\p{Lu}[\\p{L}'’-]*)*";
const TITLED = new RegExp(`(?<!\\p{L})(?:(?:${anyCase})\\.?|D\\.)\\s+(${NAME})`, 'dgu');
const CALLED = /(?<!\p{L})(?:chamo-me|chama-se|chamava-se|chamad[oa]|nome(?: dele| dela)? é|my name is|named)\s+(\p{L}[\p{L}'’-]*)/dgiu;
const WORD = /\p{L}[\p{L}'’-]*/gu;

function capitalised(text) {
  const letters = text.match(/\p{L}/gu) || [];
  // In a text typed all in capitals they say nothing. The other rules still apply.
  if (letters.length > 12 && letters.filter((c) => /\p{Lu}/u.test(c)).length > letters.length * 0.6) return [];
  const list = [...text.matchAll(WORD)].map((m) => {
    const before = text.slice(0, m.index).replace(/[\s"'«“‘(–—-]+$/u, (gap) => (gap.includes('\n') ? '\n' : ''));
    const acronym = m[0].length <= 5 && m[0].length > 1 && m[0] === m[0].toUpperCase();
    return { at: m.index, text: m[0], starts: before === '' || /[.!?…\n]$/u.test(before),
      proper: /^\p{Lu}/u.test(m[0]) && !acronym && !KEEP.has(fold(m[0])) };
  });
  // The first word of a sentence always has a capital: it counts only when another one follows ("Kalunga Neto disse").
  return list.filter((w, i) => w.proper && (!w.starts
    || (w.text.length > 3 && list[i + 1]?.proper && !list[i + 1].starts && /^\s+$/.test(text.slice(w.at + w.text.length, list[i + 1].at)))))
    .map((w) => [w.at, w.at + w.text.length]);
}

// Returns mask(text), with everything found replaced by [nome], [contacto] and so on.
export function createMask(known = []) {
  const knownList = wholeWords(known);
  return (raw) => {
    const text = String(raw ?? '').normalize('NFC').trim();
    const folded = fold(text);
    const spans = [];
    for (const [label, pattern] of PATTERNS) for (const m of text.matchAll(pattern)) spans.push([m.index, m.index + m[0].length, label]);
    if (knownList) for (const m of folded.matchAll(knownList)) spans.push([m.index, m.index + m[0].length, 'nome ou local']);
    for (const m of folded.matchAll(NAME_LIST)) spans.push([m.index, m.index + m[0].length, 'nome']);
    for (const pattern of [TITLED, CALLED]) for (const m of text.matchAll(pattern)) if (!GENERIC.has(fold(m[1]))) spans.push([...m.indices[1], 'nome']);
    for (const span of capitalised(text)) spans.push([...span, 'nome ou local']);
    spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let out = '';
    let at = 0;
    for (const [start, end, label] of spans) {
      if (start >= at) out += `${text.slice(at, start)}[${label}]`;
      at = Math.max(at, end);
    }
    // "[nome] da [nome]" and "[nome] [nome]" are one name.
    return (out + text.slice(at)).replace(/\[([^\]]+)\](?:\s+(?:d[aeo]s?\s+)?\[(?:nome|nome ou local)\])+/gu, '[$1]');
  };
}
