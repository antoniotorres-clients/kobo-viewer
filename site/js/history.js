// A form changes while data is being collected, and Kobo returns the current draft, published or not. Here
// earlier answers are read with the current form: a question moved to another group keeps its answers, and
// one that left the form stays visible. Nothing stored is changed: the submissions returned are copies.
// Pure functions: no DOM, no network.
import { parseForm } from './form.js';
import { asData } from './i18n.js';

export const REMOVED = { label: asData`Perguntas que já não estão no formulário` };

const isBlank = (v) => v === undefined || v === null || v === '';
const last = (path) => path.slice(path.lastIndexOf('/') + 1);
const FAMILY = { select_one: 'choice', select_multiple: 'choice', integer: 'number', decimal: 'number', range: 'number' };
const familyOf = (q) => FAMILY[q.type] ?? q.type;

// Questions and repeats are compared inside the same repeat group ('' is the submission itself). Repeats
// come first, so that one that left the form is back before its questions.
const scopeOf = (node) => (node ? last(node.path) : '');
function index(form) {
  const owner = new Map(form.repeats.flatMap((r) => r.questions.map((q) => [q, r])));
  const names = new Map();
  const items = [...form.repeats.map((r) => ({ repeat: r, node: r.parent })), ...form.questions.map((q) => ({ q, node: owner.get(q) ?? null }))]
    .map((x) => ({ ...x, path: (x.q ?? x.repeat).path, id: `${x.repeat ? 'r' : 'q'}|${scopeOf(x.node)}|${last((x.q ?? x.repeat).path)}` }));
  for (const x of items) names.set(x.id, (names.get(x.id) || 0) + 1);
  return { form, items, names, paths: new Map(items.map((x) => [x.path, x])) };
}

// Adds to the form what earlier versions had, newest first. A name used twice in a form does not identify
// a question, so it is never matched by name.
function addEarlier(now, earlier, ambiguous) {
  const added = new Set();
  const { form } = now;
  for (const old of earlier) {
    for (const x of old.items) {
      if (now.paths.has(x.path) || form.paths.has(x.path) || (!ambiguous.has(x.id) && now.names.has(x.id))) continue;
      const node = x.node && form.repeats.find((r) => r.path === x.node.path || last(r.path) === last(x.node.path));
      if (x.node && !node) continue;
      const path = node ? `${node.path}${x.path.slice(x.node.path.length)}` : x.path; // the repeat around it may have moved
      if (now.paths.has(path)) continue;
      const item = { ...x, node: node ?? null, path };
      if (x.repeat) {
        item.repeat = { ...x.repeat, path, parent: node ?? null, questions: [] };
        form.repeats.push(item.repeat);
      } else {
        // The old section still says whether an answer is private (anonymise.js).
        item.q = { ...x.q, path, section: old.form.sections.get(x.path)?.label };
        form.questions.push(item.q);
        form.sections.set(path, REMOVED);
        form.logic.set(path, { ...old.form.logic.get(x.path), conditional: true }); // no longer asked
        node?.questions.push(item.q);
        const list = old.form.choices[x.q.list];
        if (list) form.choices[(item.q.list = `${x.q.list} (${path})`)] = list;
      }
      now.paths.set(path, item);
      now.names.set(item.id, 1);
      now.items.push(item);
      added.add(item);
    }
  }
  return added;
}

// Could this answer, found under a path that no saved version explains, belong to the question?
function fits(value, q, choices) {
  if (familyOf(q) === 'number') return Number.isFinite(Number(value));
  if (familyOf(q) === 'choice') return String(value).split(/\s+/).every((v) => (choices[q.list] || []).some((c) => c.name === v));
  return true;
}

function reader(now, earlier, ambiguous) {
  const target = new Map(now.items.filter((x) => !ambiguous.has(x.id)).map((x) => [x.id, x]));
  const before = new Map(earlier.toReversed().flatMap((f) => [...f.paths]));
  const read = (row, scope = '', from = '', to = '') => {
    let out = row;
    const moved = new Map();
    for (const [raw, value] of Object.entries(row)) {
      if (raw.startsWith('_') || isBlank(value)) continue;
      // Inside a repeat group that moved, every path starts with the old place.
      const key = from !== to && raw.startsWith(`${from}/`) ? to + raw.slice(from.length) : raw;
      const isRepeat = Array.isArray(value) && value.every((v) => v && typeof v === 'object');
      const hit = now.form.paths.has(key) || now.paths.has(key) ? null : target.get(`${isRepeat ? 'r' : 'q'}|${scope}|${last(key)}`);
      const origin = before.get(raw);
      const same = hit && (isRepeat || (origin?.q ? familyOf(origin.q) === familyOf(hit.q) : !now.known.has(raw) && fits(value, hit.q, now.form.choices)));
      const path = same ? hit.path : key;
      const content = isRepeat ? value.map((v) => read(v, last(path), raw, path)) : value;
      if (path === raw && (!isRepeat || content.every((v, i) => v === value[i]))) continue;
      // Two old places for one question: neither is taken for the answer.
      if (path !== key) moved.set(path, moved.has(path) ? null : content);
      else { if (out === row) out = { ...row }; delete out[raw]; out[path] = content; }
    }
    for (const [path, content] of moved) {
      if (content === null || !isBlank(row[path])) continue;
      if (out === row) out = { ...row };
      out[path] = content;
    }
    return out;
  };
  return read;
}

// Every row of answers with the repeat group it belongs to: what was answered, wherever it is.
function answered(subs) {
  const values = new Map();
  const visit = (row) => {
    for (const [key, value] of Object.entries(row)) {
      if (key.startsWith('_') || isBlank(value)) continue;
      if (!values.has(key)) values.set(key, new Set());
      if (Array.isArray(value)) value.forEach((v) => v && typeof v === 'object' && visit(v));
      else values.get(key).add(String(value));
    }
  };
  subs.forEach(visit);
  return values;
}

// Options that left a list keep their text. One that shares its text with a current option is told apart.
function addOldOptions(now, earlier, values) {
  const { choices } = now.form;
  for (const x of now.items.filter((i) => i.q && FAMILY[i.q.type] === 'choice' && choices[i.q.list])) {
    const list = choices[x.q.list];
    const given = new Set([...(values.get(x.path) ?? [])].flatMap((v) => (x.q.type === 'select_multiple' ? v.split(/\s+/) : [v])));
    for (const code of given) {
      if (list.some((c) => c.name === code)) continue;
      const option = earlier.flatMap((f) => f.items.filter((o) => o.id === x.id && o.q)
        .flatMap((o) => (f.form.choices[o.q.list] || []).filter((c) => c.name === code)))[0];
      if (option) list.push({ name: code, label: list.some((c) => c.label === option.label) ? asData`${option.label} (opção antiga)` : option.label });
    }
  }
}

// Fields that Kobo adds by itself are not answers.
const isSystem = (key) => last(key).startsWith('_') || /^(meta|formhub)\//.test(key) || key === 'rootUuid';

// assets: the versions of the form kept in this browser, oldest first; the last one is the current form.
// unknown: how many fields with answers no version explains.
export function readWithHistory(assets, subs) {
  const forms = assets.map((a) => index(parseForm(a)));
  const now = forms.at(-1);
  const earlier = forms.slice(0, -1).reverse();
  now.known = new Set(forms.flatMap((f) => [...f.form.paths]));
  const ambiguous = new Set(forms.flatMap((f) => [...f.names].filter(([, n]) => n > 1).map(([id]) => id)));
  const added = addEarlier(now, earlier, ambiguous);
  const read = reader(now, earlier, ambiguous);
  const aligned = subs.map((s) => read(s));
  const values = answered(aligned);

  const empty = new Set([...added].filter((x) => !values.has(x.path)).map((x) => x.q ?? x.repeat));
  const { form } = now;
  form.questions = form.questions.filter((q) => !empty.has(q));
  form.repeats = form.repeats.filter((r) => !empty.has(r));
  for (const r of form.repeats) r.questions = r.questions.filter((q) => !empty.has(q));
  addOldOptions(now, earlier, values);

  const names = new Set([...now.known].map(last));
  return { form, subs: aligned, unknown: [...values.keys()].filter((key) => !isSystem(key) && !names.has(last(key))).length };
}
