// Reads a KoboToolbox form definition (asset.content) into a flat list of questions.
// Pure functions: no DOM, no network.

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

// The closest enclosing repeat group, or null. Repeats can be nested.
const innerRepeat = (stack) => stack.findLast((g) => g.repeat)?.node ?? null;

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

  const stack = [];
  const questions = [];
  const repeats = [];
  const meta = {};
  // By question path: is an answer required, when is it asked, and can it be skipped (a condition on
  // the question or on any group around it)? Matrix answers have paths of their own, so the
  // questions inside one count as skippable.
  const logic = new Map();
  let inMatrix = false;
  for (const row of survey) {
    const { type, list } = splitType(row);
    if (/^(begin|end)_kobomatrix$/.test(type)) { inMatrix = type.startsWith('begin'); continue; }
    const name = row.name ?? row.$autoname;
    if (GROUP_OPEN.has(type) || GROUP_OPEN.has(String(row.type))) {
      const group = { name, repeat: /repeat/.test(String(row.type)), conditional: !!row.relevant };
      if (group.repeat) {
        group.node = {
          path: row.$xpath || [...stack.map((g) => g.name), name].filter(Boolean).join('/'),
          label: labelOf(row.label, name, lang),
          parent: innerRepeat(stack),
          questions: [],
        };
        repeats.push(group.node);
      }
      stack.push(group);
      continue;
    }
    if (GROUP_CLOSE.has(type) || GROUP_CLOSE.has(String(row.type))) { stack.pop(); continue; }
    if (!name) continue;
    const path = row.$xpath || [...stack.map((g) => g.name), name].filter(Boolean).join('/');
    if (type === 'start' || type === 'end') { meta[type] = path; continue; }
    if (META.has(type)) continue;
    const repeat = innerRepeat(stack);
    const question = { path, name, type, list, label: labelOf(row.label, name, lang), inRepeat: !!repeat };
    questions.push(question);
    logic.set(path, { required: isRequired(row.required), relevant: String(row.relevant || ''),
      conditional: inMatrix || !!row.relevant || stack.some((g) => g.conditional) });
    repeat?.questions.push(question);
  }
  return {
    name: asset?.name || 'Formulário sem nome',
    languages: Array.isArray(content.translations) ? content.translations : [],
    questions, repeats, choices, meta, logic,
  };
}
