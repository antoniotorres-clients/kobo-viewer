// Reads a KoboToolbox form definition (asset.content) into a flat list of questions.
// Pure functions: no DOM, no network.
import { mentions } from './analysis.js';
import { asData, tx } from './i18n.js';

const GROUP_OPEN = new Set(['begin_group', 'begin repeat', 'begin_repeat', 'begin group']);
const GROUP_CLOSE = new Set(['end_group', 'end repeat', 'end_repeat', 'end group']);
const META = new Set(['start', 'end', 'today', 'deviceid', 'username', 'simserial', 'subscriberid',
  'phonenumber', 'audit', 'calculate', 'note', 'hidden', 'start-geopoint', 'background-audio']);

export function labelOf(label, fallback, lang = 0) {
  if (Array.isArray(label)) return label[lang] ?? label.find(Boolean) ?? fallback;
  return label || fallback;
}

function splitType(row) {
  const raw = String(row.type || '').trim();
  const [type, list] = raw.split(/\s+/);
  return { type, list: row.select_from_list_name || list || null };
}

// "C. Membros do agregado" and "4. Água e saúde (5 min)": the numbering and the minutes guide the
// interviewer and say nothing to who reads the results.
export const sectionTitle = (label) => String(label).replace(/^([A-Z]|\d+(\.\d+)*)[.)]\s+/, '').replace(/\s*\(\d+\s*min\)$/i, '');

// Labels can quote a fixed text of the form, such as ${proj} for the project name.
function fixedTexts(survey) {
  const texts = new Map();
  for (const row of survey) {
    const text = row.type === 'calculate' && /^\s*(['"])([^'"]*)\1\s*$/.exec(row.calculation || '');
    if (text) texts.set(row.name ?? row.$autoname, text[2]);
  }
  return (label) => String(label).replace(/\$\{([^}]+)\}/g, (ref, name) => texts.get(name.trim()) ?? ref);
}

// The closest enclosing repeat group, or null. Repeats can be nested.
const innerRepeat = (stack) => stack.findLast((g) => g.repeat)?.node ?? null;

// Lists that depend on another answer can use one code for two options (1 = Kalunda, 1 = Mbwela). The
// answers cannot be told apart by code, so the option shows both labels instead of only the last.
function either(labels) {
  const some = labels.slice(0, 3).reduce((a, b) => asData`${a} ou ${b}`);
  return labels.length > 3 ? asData`${some} ou outra` : some;
}
function uniqueChoices(list) {
  const labels = new Map();
  for (const c of list) labels.set(c.name, (labels.get(c.name) ?? new Set()).add(c.label));
  return [...labels].map(([name, all]) => ({ name, label: either([...all]) }));
}

// A matrix asks the same columns about each item of a list. Kobo stores each item as a group:
// m1_car/m1_car_possess. Text columns are left out: they were never shown nor sent to an AI provider.
function matrixQuestions(matrix, columns, choices, prefix) {
  return (choices[matrix.list] || []).flatMap((item) => columns.filter((c) => c.type !== 'text').map((c) => {
    const group = `${matrix.name}_${item.name}`;
    const name = `${group}_${c.name}`;
    return { ...c, name, path: [...prefix, group, name].join('/'), label: `${item.label}: ${c.label}`, context: matrix.label };
  }));
}

// The question that opens the interview: about consent, with more than half of the form behind one same
// condition on it. The reason for a refusal has the opposite condition, so it is not among them. A yes or
// no about farming can also open many questions, so the wording counts too. `yes` is the answer that opens them.
const CONSENT = ['consent', 'consentimento', 'consente', 'consentiu', 'aceita', 'aceitou', 'aceitam', 'aceitaram', 'autoriza', 'autorizou', 'agree', 'agrees', 'agreed'];
function consentQuestion(questions, conditions) {
  const own = questions.filter((q) => !q.inRepeat);
  for (const q of own.filter((x) => x.type === 'select_one' && mentions(x, CONSENT))) {
    const behind = new Map();
    for (const x of own) {
      const condition = conditions.get(x.path).find((c) => c.includes(`\${${q.name}}`));
      if (condition) behind.set(condition, [...(behind.get(condition) ?? []), x.path]);
    }
    const [condition, opens] = [...behind].find(([, paths]) => paths.length > own.length / 2) ?? [];
    const yes = condition?.match(new RegExp(`\\$\\{${q.name}\\}\\s*(?:=|,)\\s*['"]([^'"]+)['"]`))?.[1];
    if (yes) return { path: q.path, yes, opens };
  }
  return null;
}

const isRequired = (v) => v === true || /^(true|yes|true\(\))$/i.test(String(v ?? '').trim());

export function parseForm(asset, lang = 0) {
  const content = asset?.content || {};
  const survey = Array.isArray(content.survey) ? content.survey : [];
  const choices = {};
  for (const c of Array.isArray(content.choices) ? content.choices : []) {
    const list = c.list_name;
    const name = c.name ?? c.$autovalue;
    if (!list || name === undefined) continue;
    (choices[list] ||= []).push({ name: String(name), label: labelOf(c.label, String(name), lang) });
  }
  for (const list of Object.keys(choices)) choices[list] = uniqueChoices(choices[list]);

  const fill = fixedTexts(survey);
  const stack = [];
  const questions = [];
  const repeats = [];
  const notes = []; // texts shown to the interviewer, such as the consent statement
  const meta = {};
  const paths = new Set(); // of everything that can hold a value, such as calculations (history.js)
  // By question path: is an answer required, when is it asked, and can it be skipped (a condition on
  // the question or on any group around it)?
  const logic = new Map();
  // By question path: the closest group with a title, or null.
  const sections = new Map();
  const conditions = new Map(); // by question path: the conditions on it and on every group around it
  let matrix = null;
  const add = (question, row, around = []) => {
    const repeat = innerRepeat(stack);
    const { path } = question;
    const all = [...stack.map((g) => g.relevant), ...around, row.relevant].filter(Boolean).map(String);
    question.inRepeat = !!repeat;
    questions.push(question);
    sections.set(path, stack.findLast((g) => g.section)?.section ?? null);
    logic.set(path, { required: isRequired(row.required), relevant: String(row.relevant || ''), conditional: all.length > 0 });
    conditions.set(path, all);
    repeat?.questions.push(question);
  };
  for (const row of survey) {
    const { type, list } = splitType(row);
    const name = row.name ?? row.$autoname;
    if (type === 'begin_kobomatrix') {
      matrix = { name, list: row['kobo--matrix_list'], label: fill(labelOf(row.label, name, lang)), relevant: row.relevant, columns: [] };
      continue;
    }
    if (type === 'end_kobomatrix' && matrix) {
      for (const item of choices[matrix.list] || []) {
        for (const c of matrix.columns) paths.add([...stack.map((g) => g.name), `${matrix.name}_${item.name}`, `${matrix.name}_${item.name}_${c.name}`].filter(Boolean).join('/'));
      }
      for (const { row: from, ...q } of matrixQuestions(matrix, matrix.columns, choices, stack.map((g) => g.name).filter(Boolean))) add(q, from, [matrix.relevant]);
      matrix = null;
      continue;
    }
    if (matrix) {
      if (name && !META.has(type)) matrix.columns.push({ name, type, list, label: fill(labelOf(row.label, name, lang)), row });
      continue;
    }
    if (GROUP_OPEN.has(type) || GROUP_OPEN.has(String(row.type))) {
      const group = { name, repeat: /repeat/.test(String(row.type)), relevant: row.relevant };
      const title = labelOf(row.label, null, lang);
      if (title && !group.repeat) group.section = { label: sectionTitle(fill(title)) };
      if (group.repeat) {
        group.node = {
          path: row.$xpath || [...stack.map((g) => g.name), name].filter(Boolean).join('/'),
          label: labelOf(row.label, name, lang),
          parent: innerRepeat(stack),
          questions: [],
        };
        repeats.push(group.node);
        paths.add(group.node.path);
      }
      stack.push(group);
      continue;
    }
    if (GROUP_CLOSE.has(type) || GROUP_CLOSE.has(String(row.type))) { stack.pop(); continue; }
    if (!name) continue;
    const path = row.$xpath || [...stack.map((g) => g.name), name].filter(Boolean).join('/');
    paths.add(path);
    if (row._or_other || /\sor_other$/.test(String(row.type))) paths.add(`${path}_other`);
    if (type === 'start' || type === 'end') { meta[type] = path; continue; }
    if (type === 'note' && row.label) notes.push(fill(labelOf(row.label, '', lang)));
    if (META.has(type)) continue;
    add({ path, name, type, list, label: fill(labelOf(row.label, name, lang)) }, row);
  }
  return {
    name: asset?.name || tx`Formulário sem nome`,
    languages: Array.isArray(content.translations) ? content.translations : [],
    questions, repeats, choices, meta, logic, sections, notes, paths, consent: consentQuestion(questions, conditions),
  };
}
