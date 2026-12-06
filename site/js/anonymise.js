// What never goes to an AI provider: identification questions, interviewer notes, contacts and
// coordinates. Names inside answers are not searched for: interviewers do not write them (owner
// decision, 2026-12-06).
// Pure functions: no DOM, no network.
import { mentions, words } from './analysis.js';

const IDENTITY = ['nome', 'nomes', 'name', 'names', 'apelido', 'surname', 'alcunha', 'codigo', 'code', 'id', 'telefone', 'telemovel', 'phone', 'tel',
  'contacto', 'contactos', 'contact', 'email', 'mail', 'whatsapp', 'morada', 'endereco', 'address', 'gps', 'coordenadas', 'coordinates', 'localizacao', 'location'];
const PLACE = ['provincia', 'municipio', 'comuna', 'bairro', 'aldeia', 'localidade', 'zona', 'rua', 'local', 'distrito', 'freguesia', 'province', 'district',
  'village', 'locality', 'community', 'comunidade', 'town', 'city', 'cidade', 'street', 'region', 'regiao'];
const IDENTITY_SECTION = ['identificacao', 'identification', 'sessao', 'session'];
const NOTES = ['notas', 'notes', 'observacoes', 'observations', 'entrevistador', 'interviewer', 'facilitador', 'facilitator'];

export const namesSomeone = (q) => mentions(q, IDENTITY);
// Lists to choose from can hold names too: "Nome do inquiridor", "Código da equipa".
const WHO = ['nome', 'nomes', 'name', 'names', 'codigo', 'code', 'inquiridor', 'inquiridora', 'enumerator', 'supervisor', 'supervisora'];
export const listsPeople = (q) => mentions(q, WHO);

// Text questions that say who or where someone is, or that the interviewer answers. A long label that
// only mentions a place ("... sobre a vida no bairro?") asks for an opinion.
export function isPrivateText(q, form) {
  const section = words(form.sections.get(q.path)?.label);
  return namesSomeone(q) || (q.label.trim().split(/\s+/).length <= 5 && mentions(q, PLACE)) || mentions(q, NOTES)
    || section.some((w) => IDENTITY_SECTION.includes(w) || NOTES.includes(w));
}

const CONTACTS = /[^\s@]+@[^\s@]+\.[^\s@]+|(?:https?:\/\/|www\.)\S+|[-+]?\d{1,3}[.,]\d{4,}|\d{1,3}\s*[°º]\s*\d{1,2}\s*['’′][^\s,;]*|\+?\d(?:[\s().-]{0,2}\d){6,}/giu;
export const hideContacts = (text) => String(text ?? '').replace(CONTACTS, '[…]');
