// Classifies projects for the "Projetos ativos" list. Pure: no DOM, no network.
//
// Sources: the project list from Kobo (null when it could not be read), the local copies in this
// browser, and the last state seen for each project. Active (deployed) projects are shown first;
// archived, deleted and draft projects go to a collapsed group. A local copy is never hidden
// because of its state: it only moves to the collapsed group.
import { words } from './analysis.js';

export function koboState(asset) {
  if (asset.deployment_status === 'deployed' || asset.deployment_status === 'archived' || asset.deployment_status === 'draft') return asset.deployment_status;
  if (asset.has_deployment) return asset.deployment__active === false ? 'archived' : 'deployed';
  return 'draft';
}

const ORDER = { archived: 1, deleted: 2, draft: 3 };
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'pt', { numeric: true });

export function classifyProjects(remote, local, known = {}) {
  const items = new Map();
  for (const a of remote || []) {
    items.set(a.uid, {
      uid: a.uid, name: a.name || a.uid, state: koboState(a),
      count: a.deployment__submission_count ?? 0, last: a.deployment__last_submission_time || null,
      hasLocal: false, savedAt: null, localCount: null,
    });
  }
  for (const l of local) {
    const it = items.get(l.uid);
    if (it) { it.hasLocal = true; it.savedAt = l.savedAt; it.localCount = l.count ?? null; continue; }
    // Not in the Kobo list: deleted when that list was read, otherwise the last state seen.
    items.set(l.uid, { uid: l.uid, name: l.name || l.uid, state: remote ? 'deleted' : (known[l.uid] || 'unknown'), count: null, last: null, hasLocal: true, savedAt: l.savedAt, localCount: l.count ?? null });
  }
  const all = [...items.values()];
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

const DAY = 86400000;
function activityOf(p, now) {
  if (p.count === null) return 'local';
  if (!p.last) return p.count ? 'older' : 'empty';
  const age = now - Date.parse(p.last);
  return age <= 7 * DAY ? 'week' : age <= 30 * DAY ? 'month' : 'older';
}

// Dozens of projects stay readable in short groups: the active ones by last submission, newest first,
// the others by state. Every word typed must appear in the name, ignoring case and accents.
export function projectGroups({ active, other }, typed = '', now = Date.now()) {
  const wanted = words(typed).filter(Boolean);
  const matches = (p) => { const name = words(p.name).join(' '); return wanted.every((w) => name.includes(w)); };
  const split = (list, keys, keyOf) => keys.map((key) => ({ key, projects: list.filter((p) => matches(p) && keyOf(p) === key) })).filter((g) => g.projects.length);
  const recent = active.slice().sort((a, b) => (Date.parse(b.last) || 0) - (Date.parse(a.last) || 0));
  return {
    active: split(recent, ['local', 'week', 'month', 'older', 'empty'], (p) => activityOf(p, now)),
    other: split(other, ['archived', 'deleted', 'draft'], (p) => p.state),
  };
}

// A first connection: the account has projects to sync and this browser has no copy of any of them.
export function isFirstSync(targets, local) {
  const saved = new Set(local.map((l) => l.uid));
  return targets.length > 0 && !targets.some((a) => saved.has(a.uid));
}

// The states to remember after reading the Kobo list, so labels survive going offline.
export function knownStates(remote, local, previous = {}) {
  const out = { ...previous };
  const inKobo = new Set();
  for (const a of remote) { out[a.uid] = koboState(a); inKobo.add(a.uid); }
  for (const l of local) if (!inKobo.has(l.uid)) out[l.uid] = 'deleted';
  return out;
}
