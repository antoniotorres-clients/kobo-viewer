// Surveys ("inquéritos") and the projects they belong to. Pure: no DOM, no network.
// Kobo calls each survey a project. Here a project is the whole piece of work, with any number of surveys.
//
// Sources: the survey list from Kobo (null when it could not be read), the local copies in this
// browser, and the last state seen for each survey. Active (deployed) surveys are shown first;
// archived, deleted and draft surveys go to a collapsed group. A local copy is never hidden
// because of its state: it only moves to the collapsed group.
import { words } from './analysis.js';

/* ---------- the project, read from the survey's name in Kobo ---------- */
// "T25012 Menongue - Agregado familiar": the code is a T and at least three digits, because T0, T1 and T2 are
// often the rounds of a study. Text before the code makes another project, so "TEST - T25012" never mixes
// with "T25012".
const CODE = /^(.*?)(?<![\p{L}\p{N}])(T\d{3,})(?![\p{L}\p{N}])/iu;
const SEPARATOR = /\s+[-–—]\s+|\s*[:|]\s+/;
const trimmed = (text) => text.replace(/^[\s\-–—:|_,.]+|[\s\-–—:|_,]+$/g, '');

function readName(name) {
  const [start, before, code] = CODE.exec(name) ?? [];
  if (!start) return null;
  const rest = name.slice(start.length);
  const place = SEPARATOR.test(rest) ? rest.split(SEPARATOR)[0] : ''; // "T25012 Agregado familiar" names no place
  return { key: [...words(before), code.toLowerCase()].filter(Boolean).join(' '), head: trimmed(start + place), rest };
}

// The words that every name starts with.
function commonStart(names) {
  const all = names.map((n) => n.split(/\s+/));
  const differs = all[0].findIndex((w, i) => all.some((n) => n[i]?.toLowerCase() !== w.toLowerCase()));
  return trimmed(all[0].slice(0, differs < 0 ? undefined : differs).join(' '));
}

// Adds to each survey its project, { key, name } or null, and its title without the project's name.
// Drafts and deleted surveys do not change the name of a project that has others.
function addProjects(surveys) {
  const read = new Map(surveys.map((s) => [s, readName(s.name)]));
  for (const s of surveys) {
    const own = read.get(s);
    if (!own) { Object.assign(s, { project: null, title: s.name }); continue; }
    const all = surveys.filter((x) => read.get(x)?.key === own.key);
    const inUse = all.filter((x) => x.state !== 'draft' && x.state !== 'deleted');
    const name = commonStart((inUse.length ? inUse : all).map((x) => read.get(x).head));
    const title = trimmed(s.name.toLowerCase().startsWith(name.toLowerCase()) ? s.name.slice(name.length) : own.rest);
    Object.assign(s, { project: { key: own.key, name }, title: title || s.name });
  }
  return surveys;
}
export const surveyTitle = (name) => addProjects([{ name }])[0];

/* ---------- state in Kobo ---------- */
export function koboState(asset) {
  if (asset.deployment_status === 'deployed' || asset.deployment_status === 'archived' || asset.deployment_status === 'draft') return asset.deployment_status;
  if (asset.has_deployment) return asset.deployment__active === false ? 'archived' : 'deployed';
  return 'draft';
}

const ORDER = { archived: 1, deleted: 2, draft: 3 };
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'pt', { numeric: true });

export function classifySurveys(remote, local, known = {}) {
  const items = new Map();
  for (const a of remote || []) {
    items.set(a.uid, {
      uid: a.uid, name: a.name || a.uid, state: koboState(a),
      count: a.deployment__submission_count ?? 0, last: a.deployment__last_submission_time || null,
      hasLocal: false, savedAt: null, localCount: null, countForm: false,
    });
  }
  for (const l of local) {
    const it = items.get(l.uid);
    if (it) { Object.assign(it, { hasLocal: true, savedAt: l.savedAt, localCount: l.count ?? null, countForm: !!l.countForm }); continue; }
    // Not in the Kobo list: deleted when that list was read, otherwise the last state seen.
    items.set(l.uid, { uid: l.uid, name: l.name || l.uid, state: remote ? 'deleted' : (known[l.uid] || 'unknown'), count: null, last: null, hasLocal: true, savedAt: l.savedAt, localCount: l.count ?? null, countForm: !!l.countForm });
  }
  const all = addProjects([...items.values()]);
  const active = all.filter((i) => i.state === 'deployed' || i.state === 'unknown').sort(byName);
  const other = all.filter((i) => !(i.state === 'deployed' || i.state === 'unknown'))
    .sort((a, b) => (ORDER[a.state] - ORDER[b.state]) || byName(a, b));
  return { active, other };
}

// The number shown next to the name: Kobo's submission count when its list was read, otherwise the
// submissions it had at the last sync.
export function shownCount(p) {
  return p.count === null ? { n: p.localCount ?? 0, source: 'local' } : { n: p.count, source: 'kobo' };
}

// When the newest submission reached Kobo. Kobo writes _submission_time in UTC without saying so.
export function lastArrival(subs) {
  const last = subs.map((s) => s._submission_time).filter(Boolean).sort().pop();
  return !last ? null : /(Z|[+-]\d\d:?\d\d)$/.test(last) ? last : `${last}Z`;
}

// Active surveys by project, the project with the newest submission first. Surveys without a project come
// last, newest first. The others go by state. Every word typed must appear in the name, ignoring case and accents.
export function surveyGroups({ active, other }, typed = '') {
  const wanted = words(typed).filter(Boolean);
  const matches = (s) => { const name = words(s.name).join(' '); return wanted.every((w) => name.includes(w)); };
  const newest = (a, b) => (Date.parse(b.last) || 0) - (Date.parse(a.last) || 0);
  const byProject = new Map();
  for (const s of active.slice().sort(newest)) {
    const key = s.project?.key ?? null;
    if (!byProject.has(key)) byProject.set(key, { project: s.project, surveys: [] });
    byProject.get(key).surveys.push(s);
  }
  const groups = [...byProject.values()].sort((a, b) => !a.project - !b.project);
  for (const g of groups) if (g.project) g.surveys.sort((a, b) => a.title.localeCompare(b.title, 'pt', { numeric: true }));
  const found = (list) => list.map((g) => ({ ...g, surveys: g.surveys.filter(matches) })).filter((g) => g.surveys.length);
  return { active: found(groups), other: found(['archived', 'deleted', 'draft'].map((state) => ({ state, surveys: other.filter((s) => s.state === state) }))) };
}

// The surveys of a project that hold data in Kobo, by title: its tabs and what its overview reads. Those deleted
// in Kobo count only when nothing else is left of the project.
export function projectMembers({ active, other }, key) {
  const all = key ? [...active, ...other].filter((s) => s.project?.key === key && s.state !== 'draft') : [];
  const inKobo = all.filter((s) => s.state !== 'deleted');
  return (inKobo.length ? inKobo : all).sort((a, b) => a.title.localeCompare(b.title, 'pt', { numeric: true }));
}

// A count project in the list (kind.js): every survey that becomes a tab has a copy here and is a count form. Before
// its first sync a project is not known to be one, as on its own screen.
export function isCountProject(surveys, key) {
  const members = projectMembers(surveys, key);
  return members.length > 0 && members.every((s) => s.countForm);
}

// A first connection: the account has surveys to sync and this browser has no copy of any of them.
export function isFirstSync(targets, local) {
  const saved = new Set(local.map((l) => l.uid));
  return targets.length > 0 && !targets.some((a) => saved.has(a.uid));
}

/* ---------- whose local copies these are ---------- */
// Local copies are kept for good, but each one is shown only to a token that has listed its survey: without a token
// the list is empty, and another token sees only its own account. The token itself is never stored for this, only a
// short fingerprint of it. owners: { uid: [fingerprint, ...] }; a survey shared between accounts has several.
export async function fingerprint(token) {
  const text = String(token || '').trim();
  if (!text) return '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`kobo-viewer\n${text}`));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function claim(owners, uids, fp) {
  const out = { ...owners };
  if (!fp) return out;
  for (const uid of uids) {
    const had = Array.isArray(out[uid]) ? out[uid] : [];
    if (!had.includes(fp)) out[uid] = [...had, fp];
  }
  return out;
}

export const ownedBy = (owners, uid, fp) => !!fp && Array.isArray(owners?.[uid]) && owners[uid].includes(fp);
export const ownedLocal = (local, owners, fp) => local.filter((l) => ownedBy(owners, l.uid, fp));

// The states to remember after reading the Kobo list, so labels survive going offline.
export function knownStates(remote, local, previous = {}) {
  const out = { ...previous };
  const inKobo = new Set();
  for (const a of remote) { out[a.uid] = koboState(a); inKobo.add(a.uid); }
  for (const l of local) if (!inKobo.has(l.uid)) out[l.uid] = 'deleted';
  return out;
}
