// The local copy only grows: these tests pin the append-only rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formNames, mergePull, latest } from '../site/js/merge.js';

const A = 'aTestForm01';
const sub = (id, uuid, extra = {}) => ({ _id: id, _uuid: uuid, village: 'A', ...extra });
const apply = (records, changed) => {
  const map = new Map(records.map((r) => [r.id, r]));
  for (const r of changed) map.set(r.id, r);
  return [...map.values()];
};

test('first pull creates one record per submission', () => {
  const { changed, counts } = mergePull([], [sub(1, 'u1'), sub(2, 'u2')], A, 't1');
  assert.equal(changed.length, 2);
  assert.deepEqual(counts, { new: 2, edited: 0, unchanged: 0, missing: 0, returned: 0, total: 2 });
  assert.equal(changed[0].versions.length, 1);
  assert.equal(changed[0].assetUid, A);
});

test('an edited submission gets a new version and keeps the old one', () => {
  let local = mergePull([], [sub(1, 'u1')], A, 't1').changed;
  const { changed, counts } = mergePull(local, [sub(1, 'u1b', { village: 'B' })], A, 't2');
  local = apply(local, changed);
  assert.equal(counts.edited, 1);
  assert.equal(local[0].versions.length, 2);
  assert.equal(local[0].versions[0].data.village, 'A');
  assert.equal(latest(local[0]).village, 'B');
});

test("a change in Kobo's own fields is kept as a version, but is not an edit", () => {
  const local = mergePull([], [sub(1, 'u1')], A, 't1').changed;
  const { counts, changed } = mergePull(local, [sub(1, 'u1', { _validation_status: { uid: 'validation_status_approved' }, 'meta/rootUuid': 'x' })], A, 't2');
  assert.deepEqual([counts.edited, counts.unchanged], [0, 1]);
  assert.equal(changed[0].versions.length, 2);
});

test('a submission missing from Kobo is marked, never removed, and can come back', () => {
  let local = mergePull([], [sub(1, 'u1'), sub(2, 'u2')], A, 't1').changed;
  let r = mergePull(local, [sub(1, 'u1')], A, 't2');
  local = apply(local, r.changed);
  assert.equal(r.counts.missing, 1);
  assert.equal(local.length, 2);
  assert.equal(local.find((x) => x.id === 2).missingSince, 't2');
  r = mergePull(local, [sub(1, 'u1')], A, 't3');
  assert.equal(r.counts.missing, 0, 'already marked, not counted again');
  r = mergePull(apply(local, r.changed), [sub(1, 'u1'), sub(2, 'u2')], A, 't4');
  assert.equal(r.counts.returned, 1);
  assert.equal(r.changed.find((x) => x.id === 2).missingSince, null);
});

test('re-syncing the same data changes no content and is idempotent', () => {
  const pull = [sub(1, 'u1'), sub(2, 'u2')];
  const local = mergePull([], pull, A, 't1').changed;
  const { counts, changed } = mergePull(local, pull, A, 't2');
  assert.equal(counts.unchanged, 2);
  assert.ok(changed.every((r) => r.versions.length === 1 && r.lastSeen === 't2'));
});

test('duplicated or id-less rows in a pull are ignored', () => {
  const { counts } = mergePull([], [sub(1, 'u1'), sub(1, 'u1'), { _uuid: 'x' }], A, 't1');
  assert.equal(counts.new, 1);
});

test('questions whose name starts with an underscore count as answers', () => {
  const names = formNames([{ content: { survey: [{ type: 'integer', $autoname: '_1_Idade' }, { type: 'begin_group', name: '_g' }, { type: 'begin_kobomatrix', name: '_2_m' }] } }, {}]);
  const edited = (key, before, after) => mergePull(mergePull([], [sub(1, 'u1', { [key]: before })], A, 't1').changed, [sub(1, 'u2', { [key]: after })], A, 't2', names).counts.edited;
  for (const key of ['_1_Idade', '_g/x', '_2_m_car/_2_m_car_n']) assert.equal(edited(key, '3', '4'), 1, key);
  for (const key of ['_status', '__version__', '_attachments', 'formhub/uuid', 'meta/instanceID']) assert.equal(edited(key, 'a', 'b'), 0, key);
  assert.equal(edited('r', [{ 'r/x': '1' }], [{ 'r/x': '2' }]), 1);
});
