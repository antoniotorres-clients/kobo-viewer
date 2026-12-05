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
  const meta = {};
  for (const row of survey) {
    const { type, list } = splitType(row);
    const name = row.name ?? row.$autoname;
    if (GROUP_OPEN.has(type) || GROUP_OPEN.has(String(row.type))) {
      stack.push({ name, repeat: /repeat/.test(String(row.type)) });
      continue;
    }
    if (GROUP_CLOSE.has(type) || GROUP_CLOSE.has(String(row.type))) { stack.pop(); continue; }
    if (!name) continue;
    const path = row.$xpath || [...stack.map((g) => g.name), name].filter(Boolean).join('/');
    if (type === 'start' || type === 'end') { meta[type] = path; continue; }
    if (META.has(type)) continue;
    questions.push({
      path, name, type, list,
      label: labelOf(row.label, name, lang),
      inRepeat: stack.some((g) => g.repeat),
    });
  }
  return {
    name: asset?.name || 'Formulário sem nome',
    languages: Array.isArray(content.translations) ? content.translations : [],
    questions, choices, meta,
  };
}
