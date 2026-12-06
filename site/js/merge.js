// Append-only merge of a full pull into the local copy.
//
// Rules (the bar of this project: field data is never lost or altered here):
// - a submission seen for the first time becomes a new record;
// - a submission whose content changed in Kobo gets a new version; earlier versions stay;
// - a submission missing from the pull is marked with missingSince, never removed;
// - a submission that comes back clears missingSince.
// Records are keyed by Kobo's _id, which stays stable when a submission is edited.

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function latest(record) {
  return record.versions[record.versions.length - 1].data;
}

export function mergePull(existing, pulled, assetUid, syncedAt) {
  const byId = new Map(existing.map((r) => [r.id, r]));
  const seen = new Set();
  const changed = [];
  const counts = { new: 0, edited: 0, unchanged: 0, missing: 0, returned: 0, total: 0 };

  for (const sub of pulled) {
    const id = sub._id;
    if (id === undefined || id === null || seen.has(id)) continue;
    seen.add(id);
    const prev = byId.get(id);
    if (!prev) {
      changed.push({ assetUid, id, firstSeen: syncedAt, lastSeen: syncedAt, missingSince: null,
        versions: [{ uuid: sub._uuid ?? null, syncedAt, data: sub }] });
      counts.new++;
      continue;
    }
    const record = { ...prev, versions: prev.versions.slice(), lastSeen: syncedAt };
    if (record.missingSince) { record.missingSince = null; counts.returned++; }
    if (stable(latest(prev)) !== stable(sub)) {
      record.versions.push({ uuid: sub._uuid ?? null, syncedAt, data: sub });
      counts.edited++;
    } else {
      counts.unchanged++;
    }
    changed.push(record);
  }

  for (const record of existing) {
    if (seen.has(record.id) || record.missingSince) continue;
    changed.push({ ...record, missingSince: syncedAt });
    counts.missing++;
  }

  counts.total = existing.length + counts.new;
  return { changed, counts };
}
