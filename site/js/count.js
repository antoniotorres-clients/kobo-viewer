// Figures of a Field Counter count project. Pure: no DOM, no network. The unit is the tap, one entry of the repeat group
// `events`; a session is one submission. Every survey of the project has the same form (kind.js), so their sessions
// are added up. Hours and days are read from the time text that the phone sent, its own clock, never converted to the
// zone of the browser. Rates are taps per hour of counting, so a short session weighs less.
// Coordinates (the app's gps, when it sends one) are read as on the survey map (geo.js) and stay in the browser.
import { coordinates } from './geo.js';

export const COUNT = {
  join: 5,     // minutes: a session that starts this soon after the end of the previous one, same counter and point, continues it
  short: 0.75, // a counting period under this share of the median length is short
};

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const text = (v) => (v === undefined || v === null ? '' : String(v).trim());
const dayOf = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(text(iso)) ? text(iso).slice(0, 10) : null);
// Minutes since midnight on the phone's clock, from "2026-12-01T08:30:00.000+00:00".
const clockOf = (iso) => {
  const m = /T(\d{2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?/.exec(text(iso));
  return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3] ?? 0) / 60 : null;
};
const hhmm = (clock) => `${String(Math.floor(clock / 60) % 24).padStart(2, '0')}:${String(Math.floor(clock % 60)).padStart(2, '0')}`;
const pointKey = (name) => name.toLowerCase().replace(/\s+/g, ' ');
const rate = (taps, minutes) => (minutes > 0 ? (60 * taps) / minutes : null);
function median(values) {
  const s = values.filter((v) => v !== null).sort((a, b) => a - b);
  if (!s.length) return null;
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
const tally = (list, key) => {
  const m = new Map();
  for (const x of list) { const k = key(x); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
};
// [{ code, n }] by most taps, then by code.
const sorted = (map) => [...map].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n || String(a.code).localeCompare(String(b.code)));

// One session from one submission. uid: of the survey, so that two surveys never mix their sessions.
function session(uid, sub, form) {
  const events = Array.isArray(sub.events) ? sub.events : [];
  const taps = events.map((e) => ({ time: text(e['events/time']), zone: text(e['events/zone']), gender: text(e['events/gender']), age: text(e['events/age']) }));
  const start = text(sub.start), end = text(sub.end);
  const ms = Date.parse(end) - Date.parse(start);
  const minutes = Number.isFinite(ms) && ms >= 0 && ms <= 24 * 3600000 ? ms / 60000 : null;
  const location = text(sub.location);
  return {
    key: `${uid}/${sub._id}`, uid, id: sub._id, sessionId: text(sub.session_id), start, end, minutes,
    day: dayOf(start), clock: clockOf(start), point: location, pointKey: pointKey(location),
    enumerator: text(sub.enumerator), weather: text(sub.weather), notes: text(sub.notes),
    coords: form ? coordinates(sub, form) : null,
    appTotal: num(sub.total), appInside: num(sub.total_inside), appOutside: num(sub.total_outside), taps,
  };
}

// Sessions that continue each other (the app's "Continue counting") make one counting period.
function periodsOf(sessions) {
  const order = [...sessions].sort((a, b) => a.uid.localeCompare(b.uid) || a.pointKey.localeCompare(b.pointKey)
    || a.enumerator.localeCompare(b.enumerator) || (Date.parse(a.start) || 0) - (Date.parse(b.start) || 0));
  const periods = [];
  for (const s of order) {
    const last = periods.at(-1)?.sessions.at(-1);
    const gap = last ? (Date.parse(s.start) - Date.parse(last.end)) / 60000 : NaN;
    if (last && last.uid === s.uid && last.pointKey === s.pointKey && last.enumerator === s.enumerator && gap >= -1 && gap <= COUNT.join) periods.at(-1).sessions.push(s);
    else periods.push({ sessions: [s] });
  }
  for (const p of periods) {
    const [first] = p.sessions;
    Object.assign(p, { point: first.point, pointKey: first.pointKey, day: first.day, clock: first.clock, start: first.start, end: p.sessions.at(-1).end,
      enumerator: first.enumerator, weather: first.weather,
      minutes: p.sessions.every((s) => s.minutes !== null) ? p.sessions.reduce((t, s) => t + s.minutes, 0) : null,
      taps: p.sessions.reduce((t, s) => t + s.taps.length, 0) });
  }
  return periods.sort((a, b) => String(a.day).localeCompare(String(b.day)) || (a.clock ?? 0) - (b.clock ?? 0) || a.point.localeCompare(b.point));
}

// Minutes of one session in each clock hour of its day: { 8: 30, 9: 30 }.
function minutesByHour(s) {
  const out = new Map();
  if (s.clock === null || s.minutes === null) return out;
  for (let at = s.clock, left = s.minutes; left > 1e-9;) {
    const hour = Math.floor(at / 60) % 24;
    const step = Math.min(left, 60 - (at % 60));
    out.set(hour, (out.get(hour) ?? 0) + step);
    at += step; left -= step;
  }
  return out;
}

// Metres between two points, close enough at the size of a town.
const metres = (a, b) => 6371000 * Math.hypot(((b.lat - a.lat) * Math.PI) / 180, ((b.lon - a.lon) * Math.PI * Math.cos((a.lat * Math.PI) / 180)) / 180);

// One point per place on the map, where its sessions were: the mean of their coordinates. A session without a place
// name is a point of its own.
function placesOf(sessions, pointName) {
  const groups = new Map();
  for (const s of sessions) {
    if (!s.coords) continue;
    const key = s.point ? s.pointKey : `#${s.key}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups].map(([key, list]) => {
    const at = { lat: list.reduce((t, s) => t + s.coords.lat, 0) / list.length, lon: list.reduce((t, s) => t + s.coords.lon, 0) / list.length };
    const all = sessions.filter((s) => (s.point ? s.pointKey : `#${s.key}`) === key);
    const taps = all.reduce((t, s) => t + s.taps.length, 0);
    const minutes = all.reduce((t, s) => t + (s.minutes ?? 0), 0);
    return { key, name: key.startsWith('#') ? '' : pointName(key), ...at, taps, minutes, rate: rate(taps, minutes), sessions: all.length, located: list.length,
      spread: Math.max(...list.map((s) => metres(at, s.coords))) };
  }).sort((a, b) => b.taps - a.taps || a.name.localeCompare(b.name));
}

// surveys: [{ uid, subs, form }], subs as Kobo sends them (repeat entries under `events`).
export function countFigures(surveys) {
  const sessions = surveys.flatMap(({ uid, subs, form }) => (subs ?? []).map((sub) => session(uid, sub, form)));
  const taps = sessions.flatMap((s) => s.taps.map((t) => ({ ...t, session: s })));
  const minutes = sessions.reduce((t, s) => t + (s.minutes ?? 0), 0);
  const periods = periodsOf(sessions);
  const typical = median(periods.map((p) => p.minutes));

  // Points, with the first spelling seen.
  const names = new Map();
  for (const s of sessions) if (s.point && !names.has(s.pointKey)) names.set(s.pointKey, s.point);
  const pointName = (key) => names.get(key) ?? '';
  const days = [...new Set(sessions.map((s) => s.day).filter(Boolean))].sort();

  const group = (key) => {
    const m = new Map();
    for (const s of sessions) {
      const k = key(s);
      if (k === null) continue;
      const g = m.get(k) ?? { taps: 0, minutes: 0, sessions: 0 };
      g.taps += s.taps.length; g.minutes += s.minutes ?? 0; g.sessions += 1;
      m.set(k, g);
    }
    for (const g of m.values()) g.rate = rate(g.taps, g.minutes);
    return m;
  };
  const byPoint = group((s) => (s.point ? s.pointKey : null));
  const byDay = group((s) => s.day);
  const byPointDay = group((s) => (s.point && s.day ? `${s.pointKey}|${s.day}` : null));
  const byWeather = group((s) => s.weather || null);

  // Counting periods by the time they started (08:30), per point.
  const slots = [...new Set(periods.filter((p) => p.clock !== null).map((p) => hhmm(p.clock)))].sort();
  const bySlot = new Map();
  for (const p of periods) {
    if (p.clock === null || !p.point) continue;
    const k = `${p.pointKey}|${hhmm(p.clock)}`;
    const g = bySlot.get(k) ?? { taps: 0, minutes: 0 };
    g.taps += p.taps; g.minutes += p.minutes ?? 0;
    bySlot.set(k, g);
  }
  for (const g of bySlot.values()) g.rate = rate(g.taps, g.minutes);

  // Through the day: taps in each clock hour over the minutes counted in that hour, per day and for all days.
  const hourly = new Map(); // `${day}|${hour}` and `all|${hour}` -> { taps, minutes }
  const add = (k, field, n) => { const g = hourly.get(k) ?? { taps: 0, minutes: 0 }; g[field] += n; hourly.set(k, g); };
  for (const s of sessions) {
    for (const [hour, m] of minutesByHour(s)) { add(`${s.day}|${hour}`, 'minutes', m); add(`all|${hour}`, 'minutes', m); }
    for (const t of s.taps) {
      const c = clockOf(t.time);
      if (c === null) continue;
      const hour = Math.floor(c / 60) % 24;
      add(`${s.day}|${hour}`, 'taps', 1); add(`all|${hour}`, 'taps', 1);
    }
  }
  const hours = [...new Set([...hourly.keys()].filter((k) => k.startsWith('all|') && hourly.get(k).minutes > 0).map((k) => Number(k.slice(4))))].sort((a, b) => a - b);
  const profile = (day) => hours.map((hour) => { const g = hourly.get(`${day}|${hour}`) ?? { taps: 0, minutes: 0 }; return { hour, taps: g.taps, minutes: g.minutes, rate: rate(g.taps, g.minutes) }; });
  const all = profile('all');
  const peak = all.filter((h) => h.rate !== null).sort((a, b) => b.rate - a.rate || a.hour - b.hour)[0] ?? null;

  // Who passed. Gender is asked of every tap; "na" is a delivery, which has no gender.
  const zone = sorted(tally(taps, (t) => t.zone));
  const age = sorted(tally(taps, (t) => t.age));
  const gender = sorted(tally(taps, (t) => t.gender));
  const people = taps.filter((t) => t.gender && t.gender !== 'na');
  const genderPeople = sorted(tally(people, (t) => t.gender));
  const cross = (rowKey, colKey) => {
    const rows = sorted(tally(taps, (t) => (t[colKey] ? t[rowKey] : ''))).map((r) => r.code);
    const cols = sorted(tally(taps, (t) => (t[rowKey] ? t[colKey] : ''))).map((c) => c.code);
    const cells = tally(taps, (t) => (t[rowKey] && t[colKey] ? `${t[rowKey]}|${t[colKey]}` : ''));
    return { rows, cols, n: (r, c) => cells.get(`${r}|${c}`) ?? 0, total: [...cells.values()].reduce((a, b) => a + b, 0) };
  };

  // What to look at: short periods, continued sessions, and app totals that differ from the taps received.
  for (const p of periods) {
    p.short = typical !== null && p.minutes !== null && p.minutes < COUNT.short * typical;
    p.parts = p.sessions.length;
    p.differs = p.sessions.filter((s) => s.appTotal !== null && s.appTotal !== s.taps.length);
  }

  return {
    taps: taps.length, sessions: sessions.length, periods, minutes, rate: rate(taps.length, minutes),
    points: [...byPoint].map(([key, g]) => ({ key, name: pointName(key), ...g })).sort((a, b) => b.taps - a.taps || a.name.localeCompare(b.name)),
    days: days.map((day) => ({ day, ...byDay.get(day) })),
    pointDay: (key, day) => byPointDay.get(`${key}|${day}`) ?? null,
    slots, pointSlot: (key, slot) => bySlot.get(`${key}|${slot}`) ?? null,
    hours, profile: all, dayProfile: (day) => profile(day), peak,
    zone, age, gender, genderPeople, people: people.length,
    zoneByAge: cross('age', 'zone'), genderByAge: cross('age', 'gender'), zoneByGender: cross('gender', 'zone'),
    weather: [...byWeather].map(([code, g]) => ({ code, ...g })).sort((a, b) => b.sessions - a.sessions || a.code.localeCompare(b.code)),
    notes: periods.flatMap((p) => p.sessions.filter((s) => s.notes).map((s) => ({ point: p.point, day: s.day, clock: s.clock, enumerator: s.enumerator, text: s.notes }))),
    enumerators: [...new Set(sessions.map((s) => s.enumerator).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    short: periods.filter((p) => p.short).length, continued: periods.filter((p) => p.parts > 1).length,
    differs: periods.reduce((t, p) => t + p.differs.length, 0),
    places: placesOf(sessions, pointName), located: sessions.filter((s) => s.coords).length,
    first: days[0] ?? null, last: days.at(-1) ?? null,
  };
}

export { hhmm };
