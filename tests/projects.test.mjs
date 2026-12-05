// Project list classification: active first, archived/deleted/draft collapsed, local copies kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyProjects, knownStates, koboState, shownCount } from '../site/js/projects.js';

const remote = [
  { uid: 'aB', name: 'Beta', deployment_status: 'deployed', deployment__submission_count: 12 },
  { uid: 'aA', name: 'Alfa', deployment_status: 'deployed', deployment__submission_count: 30 },
  { uid: 'aR', name: 'Arquivo', deployment_status: 'archived', deployment__submission_count: 8 },
  { uid: 'aD', name: 'Rascunho', deployment_status: 'draft', deployment__submission_count: 0 },
];
const local = [
  { uid: 'aA', name: 'Alfa', savedAt: 't1' },
  { uid: 'aR', name: 'Arquivo', savedAt: 't1' },
  { uid: 'aX', name: 'Apagado', savedAt: 't0' },
];

test('active projects come first, sorted by name; the rest is grouped by state', () => {
  const { active, other } = classifyProjects(remote, local);
  assert.deepEqual(active.map((p) => p.uid), ['aA', 'aB']);
  assert.deepEqual(other.map((p) => [p.uid, p.state]), [['aR', 'archived'], ['aX', 'deleted'], ['aD', 'draft']]);
  assert.equal(active[0].hasLocal, true);
  assert.equal(active[1].hasLocal, false);
});

test('a local copy missing from the Kobo list is deleted, and is still listed', () => {
  const { other } = classifyProjects(remote, local);
  const gone = other.find((p) => p.uid === 'aX');
  assert.equal(gone.state, 'deleted');
  assert.equal(gone.hasLocal, true);
});

test('offline (no Kobo list) uses the last known state, else unknown and shown as active', () => {
  const { active, other } = classifyProjects(null, local, { aR: 'archived', aX: 'deleted' });
  assert.deepEqual(active.map((p) => [p.uid, p.state]), [['aA', 'unknown']]);
  assert.deepEqual(other.map((p) => [p.uid, p.state]), [['aR', 'archived'], ['aX', 'deleted']]);
});

test('known states record deletions and keep earlier entries', () => {
  const k = knownStates(remote, local, { aOld: 'deleted' });
  assert.equal(k.aA, 'deployed');
  assert.equal(k.aR, 'archived');
  assert.equal(k.aX, 'deleted');
  assert.equal(k.aOld, 'deleted');
});

test('shown count: Kobo count while in Kobo, local count once deleted or offline', () => {
  const withCounts = local.map((l) => ({ ...l, count: { aA: 30, aR: 8, aX: 12 }[l.uid] }));
  const { active, other } = classifyProjects(remote, withCounts);
  assert.deepEqual(active.map(shownCount), [{ n: 30, source: 'kobo' }, { n: 12, source: 'kobo' }]);
  assert.deepEqual(other.map((p) => [p.uid, shownCount(p)]), [['aR', { n: 8, source: 'kobo' }], ['aX', { n: 12, source: 'local' }], ['aD', { n: 0, source: 'kobo' }]]);
  const offline = classifyProjects(null, withCounts);
  assert.deepEqual(shownCount(offline.active[0]), { n: 30, source: 'local' });
});

test('state falls back to has_deployment when deployment_status is absent', () => {
  assert.equal(koboState({ has_deployment: true }), 'deployed');
  assert.equal(koboState({ has_deployment: true, deployment__active: false }), 'archived');
  assert.equal(koboState({}), 'draft');
});
