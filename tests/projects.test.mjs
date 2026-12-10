// Survey list classification and projects: active first, archived/deleted/draft collapsed, local copies kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claim, classifySurveys, fingerprint, isCountProject, isFirstSync, knownStates, koboState, lastArrival, ownedBy, ownedLocal, projectMembers, shownCount, surveyGroups, surveyTitle } from '../site/js/projects.js';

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

test('active surveys come first, sorted by name; the rest is grouped by state', () => {
  const { active, other } = classifySurveys(remote, local);
  assert.deepEqual(active.map((p) => p.uid), ['aA', 'aB']);
  assert.deepEqual(other.map((p) => [p.uid, p.state]), [['aR', 'archived'], ['aX', 'deleted'], ['aD', 'draft']]);
  assert.equal(active[0].hasLocal, true);
  assert.equal(active[1].hasLocal, false);
});

test('a local copy missing from the Kobo list is deleted, and is still listed', () => {
  const { other } = classifySurveys(remote, local);
  const gone = other.find((p) => p.uid === 'aX');
  assert.equal(gone.state, 'deleted');
  assert.equal(gone.hasLocal, true);
});

test('offline (no Kobo list) uses the last known state, else unknown and shown as active', () => {
  const { active, other } = classifySurveys(null, local, { aR: 'archived', aX: 'deleted' });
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
  const { active, other } = classifySurveys(remote, withCounts);
  assert.deepEqual(active.map(shownCount), [{ n: 30, source: 'kobo' }, { n: 12, source: 'kobo' }]);
  assert.deepEqual(other.map((p) => [p.uid, shownCount(p)]), [['aR', { n: 8, source: 'kobo' }], ['aX', { n: 12, source: 'local' }], ['aD', { n: 0, source: 'kobo' }]]);
  const offline = classifySurveys(null, withCounts);
  assert.deepEqual(shownCount(offline.active[0]), { n: 30, source: 'local' });
});

test('state falls back to has_deployment when deployment_status is absent', () => {
  assert.equal(koboState({ has_deployment: true }), 'deployed');
  assert.equal(koboState({ has_deployment: true, deployment__active: false }), 'archived');
  assert.equal(koboState({}), 'draft');
});

test('offline, an active survey shows the submissions of its local copy', () => {
  const { active } = classifySurveys(null, [{ uid: 'aA', name: 'Alfa', savedAt: 't1', count: 30 }], { aA: 'deployed' });
  assert.deepEqual(shownCount(active[0]), { n: 30, source: 'local' });
});

const asset = (uid, name, last = null, status = 'deployed') => ({ uid, name, deployment_status: status, deployment__submission_count: last ? 5 : 0, deployment__last_submission_time: last });
const many = classifySurveys([
  asset('new1', 'T30001 Huambo - Escolas'),
  asset('home', 'T25012 Menongue - Agregado familiar', '2026-12-01T09:00:00Z'),
  asset('loose1', 'Água na aldeia', '2026-03-06T15:00:00Z'),
  asset('group', 'T25012 Menongue - Grupo de mulheres', '2026-12-03T09:00:00Z'),
  asset('loose2', 'Saúde T2', '2026-12-07T09:00:00Z'),
  asset('test', 'TEST - T25012 Menongue - Agregado familiar', '2026-12-05T09:00:00Z'),
  asset('arch', 'T25012 Menongue - Água antiga', '2026-12-06T09:00:00Z', 'archived'),
  asset('draft', 'T25012 ideias', null, 'draft'),
], []);
const shape = (groups) => groups.map((g) => [g.state ?? g.project?.name ?? null, g.surveys.map((s) => s.uid)]);

test('active surveys are grouped by project, the newest submission first and those without a project last', () => {
  const g = surveyGroups(many);
  assert.deepEqual(shape(g.active), [['TEST - T25012 Menongue', ['test']], ['T25012 Menongue', ['home', 'group']], ['T30001 Huambo', ['new1']], [null, ['loose2', 'loose1']]]);
  assert.deepEqual(shape(g.other), [['archived', ['arch']], ['draft', ['draft']]]);
  assert.deepEqual(g.active[1].surveys.map((s) => s.title), ['Agregado familiar', 'Grupo de mulheres']);
});

test('the search ignores accents and case, needs every word and covers the other surveys', () => {
  const g = surveyGroups(many, 'AGUA');
  assert.deepEqual([shape(g.active), shape(g.other)], [[[null, ['loose1']]], [['archived', ['arch']]]]);
  assert.deepEqual(shape(surveyGroups(many, 'mulheres t25012').active), [['T25012 Menongue', ['group']]]);
  assert.deepEqual(surveyGroups(many, 'xyz'), { active: [], other: [] });
});

test('the tabs of a project are its surveys with data in Kobo, by title, and never those of another project', () => {
  const tabs = (key, list = many) => projectMembers(list, key).map((s) => s.uid);
  assert.deepEqual(tabs('t25012'), ['home', 'arch', 'group']);
  assert.deepEqual(tabs('test t25012'), ['test']);
  assert.deepEqual([tabs(undefined), tabs('t99999')], [[], []]);
  const one = (uid, status) => ({ ...asset(uid, `T40001 Lobito - ${uid}`), deployment_status: status });
  const copy = { uid: 'gone', name: 'T40001 Lobito - gone', savedAt: 't0' };
  assert.deepEqual(tabs('t40001', classifySurveys([one('b', 'deployed'), one('a', 'archived'), one('c', 'draft')], [copy])), ['a', 'b']);
  assert.deepEqual(tabs('t40001', classifySurveys([], [copy])), ['gone']); // nothing else is left of it
});

test('a project is a T and its digits, and the rest of the name is the survey', () => {
  const read = (name) => { const { project, title } = surveyTitle(name); return [project?.key ?? null, project?.name ?? null, title]; };
  assert.deepEqual(read('T25012 Menongue - Agregado familiar'), ['t25012', 'T25012 Menongue', 'Agregado familiar']);
  assert.deepEqual(read('t25012 Menongue – Grupo A - manhã'), ['t25012', 't25012 Menongue', 'Grupo A - manhã']);
  assert.deepEqual(read('T25012 - Agregado familiar'), ['t25012', 'T25012', 'Agregado familiar']);
  assert.deepEqual(read('T25012_Agregado familiar'), ['t25012', 'T25012', 'Agregado familiar']);
  assert.deepEqual(read('TEST - T25012 Agregado'), ['test t25012', 'TEST - T25012', 'Agregado']);
  assert.deepEqual(read('T25012'), ['t25012', 'T25012', 'T25012']);
  for (const name of ['Escola T1 - alunos', 'AT25012 x', 'T25012b x', 'Saúde']) assert.deepEqual(read(name), [null, null, name]);
});

test('surveys of one project that name different places share the code', () => {
  const { active } = classifySurveys([asset('a', 'T25012 Menongue - Famílias'), asset('b', 'T25012 Cuito - Famílias'), asset('c', 'T25012 Escolas')], []);
  assert.deepEqual(Object.fromEntries(active.map((s) => [s.uid, [s.project.name, s.title]])),
    { a: ['T25012', 'Menongue - Famílias'], b: ['T25012', 'Cuito - Famílias'], c: ['T25012', 'Escolas'] });
});

test('the last arrival is the newest _submission_time, read as UTC', () => {
  assert.equal(lastArrival([{ _submission_time: '2026-03-06T15:00:00' }, { _submission_time: '2026-03-07T08:00:00' }, {}]), '2026-03-07T08:00:00Z');
  assert.equal(lastArrival([{ _submission_time: '2026-03-06T15:00:00Z' }]), '2026-03-06T15:00:00Z');
  assert.equal(lastArrival([]), null);
});

test('the first sync runs only when this browser has no copy of any survey of the account', () => {
  const account = [{ uid: 'a' }, { uid: 'b' }];
  assert.equal(isFirstSync(account, []), true);
  assert.equal(isFirstSync(account, [{ uid: 'other-account' }]), true);
  assert.equal(isFirstSync(account, [{ uid: 'b' }]), false);
  assert.equal(isFirstSync([], []), false);
});

test('a project is a count project only when every survey has a copy here and is a count form', () => {
  const kobo = [
    { uid: 'c1', name: 'T30001 Contagem - Ponto A', deployment_status: 'deployed' },
    { uid: 'c2', name: 'T30001 Contagem - Ponto B', deployment_status: 'deployed' },
    { uid: 'm1', name: 'T30002 Misto - Contagem', deployment_status: 'deployed' },
    { uid: 'm2', name: 'T30002 Misto - Agregados', deployment_status: 'deployed' },
  ];
  const copies = [
    { uid: 'c1', name: 'x', savedAt: 't1', countForm: true },
    { uid: 'c2', name: 'x', savedAt: 't1', countForm: true },
    { uid: 'm1', name: 'x', savedAt: 't1', countForm: true },
    { uid: 'm2', name: 'x', savedAt: 't1', countForm: false },
  ];
  const all = classifySurveys(kobo, copies);
  const key = (uid) => all.active.find((s) => s.uid === uid).project.key;
  assert.equal(isCountProject(all, key('c1')), true);
  assert.equal(isCountProject(all, key('m1')), false, 'mixed projects stay survey projects');
  const half = classifySurveys(kobo, copies.slice(1));
  assert.equal(isCountProject(half, key('c1')), false, 'one survey without a copy here: not known yet');
  assert.equal(isCountProject(all, null), false);
  assert.equal(classifySurveys(kobo, []).active[0].countForm, false);
});

test('a fingerprint is short, stable, never the token, and empty without a token', async () => {
  const a = await fingerprint('0123456789abcdef0123456789abcdef01234567');
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(await fingerprint(' 0123456789abcdef0123456789abcdef01234567 '), a);
  assert.notEqual(await fingerprint('another-token'), a);
  assert.ok(!a.includes('0123456789abcdef'));
  assert.equal(await fingerprint(''), '');
  assert.equal(await fingerprint(null), '');
});

test('local copies show only to a token that listed their survey', () => {
  let owners = claim({}, ['aA', 'aR'], 'fp1');
  owners = claim(owners, ['aR', 'aZ'], 'fp2'); // aR is shared between both accounts
  assert.deepEqual(owners, { aA: ['fp1'], aR: ['fp1', 'fp2'], aZ: ['fp2'] });
  assert.deepEqual(claim(owners, ['aA'], 'fp1'), owners, 'claiming twice changes nothing');
  assert.deepEqual(ownedLocal(local, owners, 'fp1').map((l) => l.uid), ['aA', 'aR']);
  assert.deepEqual(ownedLocal(local, owners, 'fp2').map((l) => l.uid), ['aR']);
  assert.deepEqual(ownedLocal(local, owners, ''), [], 'no token, nothing');
  assert.deepEqual(ownedLocal(local, {}, 'fp1'), [], 'copies from before this rule wait to be listed again');
  assert.equal(ownedBy(owners, 'aX', 'fp1'), false);
  assert.equal(ownedBy({ aA: 'fp1' }, 'aA', 'fp1'), false, 'a damaged entry is not trusted');
  assert.deepEqual(claim(owners, ['aX'], ''), owners, 'without a token nothing is claimed');
});

test('switching token: the other account\'s copies are not marked deleted', () => {
  const owners = claim({}, ['aA', 'aR', 'aX'], 'fp1');
  const other = [{ uid: 'bB', name: 'Outra conta', deployment_status: 'deployed' }];
  const mine = ownedLocal(local, claim(owners, ['bB'], 'fp2'), 'fp2');
  assert.deepEqual(knownStates(other, mine, { aA: 'deployed' }), { aA: 'deployed', bB: 'deployed' });
  const { active, other: rest } = classifySurveys(other, mine);
  assert.deepEqual([...active, ...rest].map((s) => s.uid), ['bB']);
});
