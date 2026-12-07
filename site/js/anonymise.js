// What never goes to an AI provider: identification questions, interviewer observations, contacts and
// coordinates. Names inside answers are not searched for: interviewers do not write them (owner
// decision, 2026-12-06).
// Pure functions: no DOM, no network.
import { mentions, words } from './analysis.js';

const IDENTITY = ['nome', 'nomes', 'name', 'names', 'apelido', 'surname', 'alcunha', 'codigo', 'code', 'id', 'telefone', 'telemovel', 'phone', 'tel',
  'contacto', 'contactos', 'contact', 'email', 'mail', 'whatsapp', 'morada', 'endereco', 'address', 'gps', 'coordenadas', 'coordinates', 'localizacao', 'location'];
const PLACE = ['provincia', 'municipio', 'comuna', 'bairro', 'aldeia', 'localidade', 'zona', 'rua', 'local', 'distrito', 'freguesia', 'province', 'district',
  'village', 'locality', 'community', 'comunidade', 'town', 'city', 'cidade', 'street', 'region', 'regiao'];
const IDENTITY_SECTION = ['identificacao', 'identification', 'sessao', 'session'];
const OBSERVER = ['observacoes', 'observations', 'entrevistador', 'entrevistadora', 'inquiridor', 'inquiridora', 'enumerator', 'interviewer', 'facilitador', 'facilitadora', 'facilitator'];
const NOTES = ['notas', 'notes'];

export const namesSomeone = (q) => mentions(q, IDENTITY);
// Lists to choose from can hold names too: "Nome do inquiridor", "Código da equipa".
const WHO = ['nome', 'nomes', 'name', 'names', 'codigo', 'code', 'inquiridor', 'inquiridora', 'enumerator', 'supervisor', 'supervisora'];
export const listsPeople = (q) => mentions(q, WHO);

// "Notas sobre saúde" in a group session is where the discussion is written down, so it is an answer. So
// is a question to the group in a field called k3_land_notes. Plain "Notas" belongs to the interviewer.
const isAnswer = (q) => /^\s*(notas? sobre|notes? (on|about))\s/i.test(q.label) || (/\?\s*$/.test(q.label) && !words(q.label).some((w) => NOTES.includes(w)));

// Text questions that say who or where someone is, or that the interviewer answers. A long label that
// only mentions a place ("... sobre a vida no bairro?") asks for an opinion.
export function isPrivateText(q, form) {
  const section = [...words(form.sections.get(q.path)?.label), ...words(q.section)]; // q.section: before it left the form
  return namesSomeone(q) || (q.label.trim().split(/\s+/).length <= 5 && mentions(q, PLACE)) || mentions(q, OBSERVER) || (mentions(q, NOTES) && !isAnswer(q))
    || section.some((w) => IDENTITY_SECTION.includes(w) || OBSERVER.includes(w) || NOTES.includes(w));
}

const CONTACTS = /[^\s@]+@[^\s@]+\.[^\s@]+|(?:https?:\/\/|www\.)\S+|[-+]?\d{1,3}[.,]\d{4,}|\d{1,3}\s*[°º]\s*\d{1,2}\s*['’′][^\s,;]*|\+?\d(?:[\s().-]{0,2}\d){6,}/giu;
// Two things look like a phone number and are not: "2019-2020", and an amount followed by its currency. An
// amount has at most 8 digits, because a mobile number has 9. When in doubt the number stays hidden: after
// words such as "ligar", or when another number follows the currency ("9234567 kz 500").
const YEARS = /^((?:19|20)\d\d)-((?:19|20)\d\d)$/;
const AMOUNT = /^(?:\d{7,8}|\d{1,2}([. ])\d{3}\1\d{3})$/;
const CURRENCY = /^(?:,\d{1,2})?\s?(?:de\s)?(?:a?kzs?|aoa|[kc]uan?zas?|kwanzas?|eur(?:os?)?|€|usd|d[óo]lar(?:es)?|\$)(?![\p{L}\d])(?!\s*\d)/iu;
const CALL = /(?:tel|fone|whats\s?app|contact|n[úu]mero|lig|cham)\D{0,20}$/iu;

function isHarmless(found, before, after) {
  if (CALL.test(before)) return false;
  const years = YEARS.exec(found);
  return years ? years[1] <= years[2] : AMOUNT.test(found) && CURRENCY.test(after);
}

export const hideContacts = (raw) => String(raw ?? '').replace(CONTACTS, (found, at, text) => (
  isHarmless(found, text.slice(Math.max(0, at - 40), at), text.slice(at + found.length)) ? found : '[…]'));
