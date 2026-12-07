// Project list classification: active first, archived/deleted/draft collapsed, local copies kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyProjects, isFirstSync, knownStates, koboState, lastArrival, projectGroups, shownCount } from '../site/js/projects.js';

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

test('offline, an active project shows the submissions of its local copy', () => {
  const { active } = classifyProjects(null, [{ uid: 'aA', name: 'Alfa', savedAt: 't1', count: 30 }], { aA: 'deployed' });
  assert.deepEqual(shownCount(active[0]), { n: 30, source: 'local' });
  assert.deepEqual(projectGroups({ active, other: [] }).active.map((g) => g.key), ['local']);
});

const now = Date.parse('2026-12-07T12:00:00Z');
const asset = (uid, name, last, count = 5, status = 'deployed') => ({ uid, name, deployment_status: status, deployment__submission_count: count, deployment__last_submission_time: last });
const many = classifyProjects([
  asset('old', 'Água em Menongue', '2026-03-06T15:00:00Z'),
  asset('week1', 'Aldeia 10', '2026-12-01T09:00:00Z'),
  asset('week2', 'Aldeia 2', '2026-12-07T09:00:00Z'),
  asset('month', 'Saúde', '2026-11-20T09:00:00Z'),
  asset('none', 'Novo', null, 0),
  asset('undated', 'Sem data', null, 3),
  asset('arch', 'Agua antiga', '2026-12-06T09:00:00Z', 5, 'archived'),
], []);
const shape = (groups) => groups.map((g) => [g.key, g.projects.map((p) => p.uid)]);

test('active projects are grouped by last submission, newest first', () => {
  const g = projectGroups(many, '', now);
  assert.deepEqual(shape(g.active), [['week', ['week2', 'week1']], ['month', ['month']], ['older', ['old', 'undated']], ['empty', ['none']]]);
  assert.deepEqual(shape(g.other), [['archived', ['arch']]]);
});

test('the search ignores accents and case, needs every word and covers the other projects', () => {
  const g = projectGroups(many, 'AGUA', now);
  assert.deepEqual([shape(g.active), shape(g.other)], [[['older', ['old']]], [['archived', ['arch']]]]);
  assert.deepEqual(shape(projectGroups(many, 'menongue água', now).active), [['older', ['old']]]);
  assert.deepEqual(projectGroups(many, 'xyz', now), { active: [], other: [] });
});

test('the last arrival is the newest _submission_time, read as UTC', () => {
  assert.equal(lastArrival([{ _submission_time: '2026-03-06T15:00:00' }, { _submission_time: '2026-03-07T08:00:00' }, {}]), '2026-03-07T08:00:00Z');
  assert.equal(lastArrival([{ _submission_time: '2026-03-06T15:00:00Z' }]), '2026-03-06T15:00:00Z');
  assert.equal(lastArrival([]), null);
});

test('the first sync runs only when this browser has no copy of any project of the account', () => {
  const account = [{ uid: 'a' }, { uid: 'b' }];
  assert.equal(isFirstSync(account, []), true);
  assert.equal(isFirstSync(account, [{ uid: 'other-account' }]), true);
  assert.equal(isFirstSync(account, [{ uid: 'b' }]), false);
  assert.equal(isFirstSync([], []), false);
});
