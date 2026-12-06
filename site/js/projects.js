// Classifies projects for the list on the Connect section. Pure: no DOM, no network.
//
// Sources: the project list from Kobo (null when it could not be read), the local copies in this
// browser, and the last state seen for each project. Active (deployed) projects are shown first;
// archived, deleted and draft projects go to a collapsed group. A local copy is never hidden
// because of its state: it only moves to the collapsed group.

export function koboState(asset) {
  if (asset.deployment_status === 'deployed' || asset.deployment_status === 'archived' || asset.deployment_status === 'draft') return asset.deployment_status;
  if (asset.has_deployment) return asset.deployment__active === false ? 'archived' : 'deployed';
  return 'draft';
}

const ORDER = { archived: 1, deleted: 2, draft: 3 };
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'pt');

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

// The number shown next to the name: Kobo's submission count while the project is in Kobo,
// otherwise the submissions kept in the local copy.
export function shownCount(p) {
  if (p.state === 'deployed' || p.state === 'archived' || p.state === 'draft') return { n: p.count ?? 0, source: 'kobo' };
  return { n: p.localCount ?? 0, source: 'local' };
}

// The states to remember after reading the Kobo list, so labels survive going offline.
export function knownStates(remote, local, previous = {}) {
  const out = { ...previous };
  const inKobo = new Set();
  for (const a of remote) { out[a.uid] = koboState(a); inKobo.add(a.uid); }
  for (const l of local) if (!inKobo.has(l.uid)) out[l.uid] = 'deleted';
  return out;
}
