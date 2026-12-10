// Figures of a Field Counter count project (count.js): taps, not submissions; rates per hour of counting; the phone's
// own clock; continued and short sessions; several count surveys added up. All data is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countFigures } from '../site/js/count.js';

const subs = JSON.parse(readFileSync(new URL('./fixtures/count-submissions.json', import.meta.url), 'utf8'));
const asMap = (list) => Object.fromEntries(list.map((x) => [x.code, x.n]));

// One session of invented taps: n taps from `start`, one every 10 seconds, alternating as given.
function session(id, { start, minutes, location = 'Praça Teste', enumerator = 'Ana Exemplo', weather = 'sunny', n = 6, total = n, zones = ['inside', 'outside'], genders = ['female', 'male'], ages = ['adult'], notes } = {}) {
  const at = Date.parse(start);
  const offset = start.slice(-6);
  const iso = (ms) => `${new Date(ms).toISOString().slice(0, 19)}.000${offset}`;
  const local = (ms) => iso(ms + (offset.startsWith('+') ? 1 : -1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4))) * 60000);
  return { _id: id, start: local(at), end: local(at + minutes * 60000), location, enumerator, weather, total: String(total), ...(notes ? { notes } : {}),
    events: Array.from({ length: n }, (_, i) => ({ 'events/time': local(at + i * 10000), 'events/zone': zones[i % zones.length], 'events/gender': genders[i % genders.length], 'events/age': ages[i % ages.length] })) };
}

test('the fixture: taps are the unit, and sessions are counted apart', () => {
  const f = countFigures([{ uid: 'aTest', subs }]);
  const taps = subs.reduce((t, s) => t + s.events.length, 0);
  assert.equal(f.taps, taps);
  assert.equal(f.sessions, 6);
  assert.equal(f.minutes, 360);
  assert.equal(Math.round(f.rate), Math.round(taps / 6));
  assert.equal(f.points.length, 2);
  assert.equal(f.days.length, 3);
  assert.deepEqual(f.hours, [8, 17]);
  assert.equal(f.notes.length, 6);
  assert.equal(f.differs, 0);
  assert.equal(f.zone.reduce((t, z) => t + z.n, 0), taps);
  assert.equal(f.people, f.genderPeople.reduce((t, g) => t + g.n, 0)); // taps with a gender, deliveries left out
  assert.equal(f.zoneByAge.total, taps);
});

test('hours come from the phone clock, not from the browser zone', () => {
  const f = countFigures([{ uid: 'a', subs: [session(1, { start: '2026-07-01T17:30:00+01:00', minutes: 60 })] }]);
  assert.deepEqual(f.hours, [17, 18]);
  assert.deepEqual(f.profile.map((h) => h.minutes), [30, 30]);
  assert.equal(f.periods[0].clock, 17 * 60 + 30);
  assert.equal(f.days[0].day, '2026-07-01');
});

test('a short session weighs less: rates are per hour of counting', () => {
  const f = countFigures([{ uid: 'a', subs: [
    session(1, { start: '2026-12-01T08:00:00+00:00', minutes: 60, n: 120, location: 'A' }),
    session(2, { start: '2026-12-01T08:00:00+00:00', minutes: 20, n: 60, location: 'B' }),
    session(3, { start: '2026-12-02T08:00:00+00:00', minutes: 60, n: 90, location: 'A' }),
    session(4, { start: '2026-12-02T08:00:00+00:00', minutes: 60, n: 90, location: 'B' }),
  ] }]);
  assert.equal(f.short, 1);
  assert.equal(f.periods.find((p) => p.short).point, 'B');
  const b = f.points.find((p) => p.name === 'B');
  assert.equal(b.taps, 150);
  assert.equal(b.rate, (60 * 150) / 80);
  assert.equal(f.pointDay('b', '2026-12-01').rate, 180);
});

test('a session continued in the app joins the one before it; another counter or point does not', () => {
  const f = countFigures([{ uid: 'a', subs: [
    session(1, { start: '2026-12-01T12:30:00+00:00', minutes: 35, n: 30 }),
    session(2, { start: '2026-12-01T13:05:40+00:00', minutes: 24, n: 20 }),
    session(3, { start: '2026-12-01T13:06:00+00:00', minutes: 20, n: 10, enumerator: 'Rui Teste' }),
    session(4, { start: '2026-12-01T13:40:00+00:00', minutes: 20, n: 10 }),
  ] }]);
  assert.equal(f.sessions, 4);
  assert.equal(f.periods.length, 3);
  assert.equal(f.continued, 1);
  const joined = f.periods.find((p) => p.parts === 2);
  assert.equal(joined.taps, 50);
  assert.equal(joined.minutes, 59);
  assert.equal(joined.clock, 12 * 60 + 30);
  assert.deepEqual(f.slots, ['12:30', '13:06', '13:40']);
});

test('a point is one place whatever its capitals and spaces; the first spelling is shown', () => {
  const f = countFigures([{ uid: 'a', subs: [
    session(1, { start: '2026-12-01T08:00:00+00:00', minutes: 60, location: 'Rossio (estação)' }),
    session(2, { start: '2026-12-01T10:00:00+00:00', minutes: 60, location: '  rossio  (Estação) ' }),
  ] }]);
  assert.equal(f.points.length, 1);
  assert.equal(f.points[0].name, 'Rossio (estação)');
  assert.equal(f.points[0].taps, 12);
});

test('two count surveys of one project are added up, and their sessions never mix', () => {
  const one = session(7, { start: '2026-12-01T08:00:00+00:00', minutes: 30, n: 10 });
  const two = session(7, { start: '2026-12-01T08:35:00+00:00', minutes: 30, n: 20 });
  const f = countFigures([{ uid: 'aOne', subs: [one] }, { uid: 'aTwo', subs: [two] }]);
  assert.equal(f.taps, 30);
  assert.equal(f.sessions, 2);
  assert.equal(f.periods.length, 2); // same counter and point, but another survey
});

test('delivery has no gender; an app total that differs from the taps received is shown', () => {
  const f = countFigures([{ uid: 'a', subs: [session(1, { start: '2026-12-01T08:00:00+00:00', minutes: 60, n: 8, total: 9, genders: ['female', 'male', 'female', 'na'], ages: ['adult', 'senior', 'child', 'delivery'] })] }]);
  assert.deepEqual(asMap(f.gender), { female: 4, male: 2, na: 2 });
  assert.deepEqual(asMap(f.genderPeople), { female: 4, male: 2 });
  assert.equal(f.people, 6);
  assert.equal(f.genderByAge.n('delivery', 'na'), 2);
  assert.equal(f.differs, 1);
  assert.equal(f.periods[0].differs[0].appTotal, 9);
});

test('an empty project has no figures, and nothing breaks', () => {
  const f = countFigures([{ uid: 'a', subs: [] }]);
  assert.equal(f.taps, 0);
  assert.equal(f.rate, null);
  assert.equal(f.peak, null);
  assert.deepEqual(f.points, []);
  const none = countFigures([{ uid: 'a', subs: [{ _id: 1 }] }]);
  assert.equal(none.taps, 0);
  assert.equal(none.sessions, 1);
});

test('the map has one point per place, where its sessions were, and points out sessions far apart', () => {
  const form = { questions: [{ type: 'geopoint', path: 'gps', inRepeat: false }] };
  const at = (sub, gps) => ({ ...sub, gps });
  const f = countFigures([{ uid: 'a', form, subs: [
    at(session(1, { start: '2026-12-01T08:00:00+00:00', minutes: 60, n: 60, location: 'A' }), '38.7100 -9.1400 0 5'),
    at(session(2, { start: '2026-12-01T10:00:00+00:00', minutes: 60, n: 120, location: 'A' }), '38.7102 -9.1400 0 5'),
    at(session(3, { start: '2026-12-01T08:00:00+00:00', minutes: 30, n: 30, location: 'B' }), '38.7200 -9.1400 0 5'),
    at(session(4, { start: '2026-12-01T10:00:00+00:00', minutes: 30, n: 30, location: 'B' }), '38.7230 -9.1400 0 5'),
    session(5, { start: '2026-12-01T12:00:00+00:00', minutes: 60, n: 6, location: 'C' }),
    at(session(6, { start: '2026-12-01T12:00:00+00:00', minutes: 60, n: 6, location: '' }), '38.7000 -9.1500 0 5'),
  ] }]);
  assert.equal(f.located, 5);
  assert.deepEqual(f.places.map((p) => p.name), ['A', 'B', '']);
  const a = f.places[0];
  assert.equal(a.lat, (38.71 + 38.7102) / 2);
  assert.equal(a.taps, 180);
  assert.equal(a.rate, 90);
  assert.ok(a.spread < 15);
  assert.ok(f.places[1].spread > 150); // 0.003 degrees of latitude apart: about 330 m
  assert.equal(countFigures([{ uid: 'a', subs: [session(1, { start: '2026-12-01T08:00:00+00:00', minutes: 60 })] }]).places.length, 0);
});
