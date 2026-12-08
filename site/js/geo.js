// Map data: which submissions have coordinates, how points are coloured, and what the map may
// request from outside. Pure functions: no DOM, no network.
import { dayOf } from './analysis.js';
import { listsPeople, namesSomeone } from './anonymise.js';
import { answerOf } from './export.js';
import { LANG, tx } from './i18n.js';

// Categorical order checked for colour-blind separation, all pairs, on white.
export const POINT_COLORS = ['#de791c', '#2a6fb0', '#a8327a', '#2f9e6e'];
export const OTHER_COLOR = '#918579';
export const BLANK_COLOR = '#ffffff';

// Background tiles are never requested beyond this zoom, however far the user zooms in: a tile
// is then about 2 km wide, so its server cannot tell which house is being looked at.
export const MAX_TILE_ZOOM = 14;

const isBlank = (v) => v === undefined || v === null || v === '';

function valid(lat, lon) {
  if (isBlank(lat) || isBlank(lon)) return null;
  const a = Number(lat);
  const b = Number(lon);
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return a === 0 && b === 0 ? null : { lat: a, lon: b };
}

const gpsQuestions = (form) => form.questions.filter((q) => q.type === 'geopoint' && !q.inRepeat);

// A geopoint answer is "lat lon altitude accuracy". _geolocation is Kobo's own copy.
export function coordinates(sub, form) {
  for (const q of gpsQuestions(form)) {
    const [lat, lon] = String(sub[q.path] ?? '').trim().split(/\s+/);
    const c = valid(lat, lon);
    if (c) return c;
  }
  return Array.isArray(sub._geolocation) ? valid(...sub._geolocation) : null;
}

export function mapPoints(subs, form) {
  const points = [];
  for (const sub of subs) {
    const c = coordinates(sub, form);
    if (c) points.push({ ...c, day: dayOf(sub[form.meta.start]) || dayOf(sub._submission_time), sub });
  }
  return { points, without: subs.length - points.length, relevant: points.length > 0 || gpsQuestions(form).length > 0 };
}

// Questions worth colouring by: one answer each, at least two different answers on the map.
export function colourQuestions(points, form) {
  return form.questions.filter((q) => q.type === 'select_one' && !q.inRepeat
    && new Set(points.map((p) => p.sub[q.path]).filter((v) => !isBlank(v))).size > 1);
}

// The four most frequent answers get a colour; the rest share "Outras". Ties keep form order.
export function colourPoints(points, question, choices = []) {
  const labels = new Map(choices.map((c) => [c.name, c.label]));
  const counts = new Map(choices.map((c) => [c.name, 0]));
  const answers = points.map((p) => (question && !isBlank(p.sub[question.path]) ? String(p.sub[question.path]) : null));
  for (const a of answers) if (a !== null) counts.set(a, (counts.get(a) || 0) + 1);
  const ranked = [...counts].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, POINT_COLORS.length);
  const rest = ranked.slice(POINT_COLORS.length).reduce((t, [, n]) => t + n, 0);
  const blank = answers.filter((a) => a === null).length;
  const colors = new Map(top.map(([name], i) => [name, POINT_COLORS[i]]));
  const legend = top.map(([name, n], i) => ({ label: labels.get(name) ?? name, color: POINT_COLORS[i], n }));
  if (rest) legend.push({ label: tx`Outras`, color: OTHER_COLOR, n: rest });
  if (question && blank) legend.push({ label: tx`Sem resposta`, color: BLANK_COLOR, n: blank });
  return {
    legend,
    points: points.map((p, i) => ({
      lat: p.lat, lon: p.lon, day: p.day,
      color: !question ? POINT_COLORS[0] : answers[i] === null ? BLANK_COLOR : colors.get(answers[i]) ?? OTHER_COLOR,
      answer: !question ? null : answers[i] === null ? tx`Sem resposta` : labels.get(answers[i]) ?? answers[i],
    })),
  };
}

// Closed and numeric questions, without names, codes or contacts: the file has the exact place of each
// interview (owner decision, 2026-12-07). Same rule as for the AI (report.js): when in doubt, leave out.
const mapFields = (form) => form.questions.filter((q) => !q.inRepeat
  && (/^select_(one|multiple)$/.test(q.type) ? !listsPeople(q) : /^(integer|decimal|range)$/.test(q.type) && !namesSomeone(q)));

// GeoJSON (RFC 7946, WGS 84) of the points on the map, for ArcGIS ("JSON To Features" in Pro, or
// added directly to a map in ArcGIS Online). Coordinates are [longitude, latitude]. Each feature
// carries the submission id, the day and the answers of mapFields, under the question names. Built and
// downloaded in the browser only.
export function pointsGeoJSON(points, form) {
  const used = new Set(['id', 'date']);
  const fields = mapFields(form).map((question) => {
    let key = question.name;
    if (used.has(key)) key = question.path.replaceAll('/', '_'); // the same name in two groups
    for (let n = 2; used.has(key); n++) key = `${question.name}_${n}`;
    used.add(key);
    return { question, key };
  });
  return {
    type: 'FeatureCollection',
    features: points.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      properties: { id: p.sub._id ?? null, date: p.day || null, ...Object.fromEntries(fields.map(({ question, key }) => [key, answerOf(p.sub[question.path], question, form.choices)])) },
    })),
  };
}

// Applies the zoom limit to every source of a third-party style and prefers Portuguese names.
export function limitStyle(style) {
  const sources = Object.fromEntries(Object.entries(style.sources).map(([id, s]) =>
    [id, { ...s, maxzoom: Math.min(s.maxzoom ?? MAX_TILE_ZOOM, MAX_TILE_ZOOM) }]));
  const layers = JSON.parse(JSON.stringify(style.layers).replaceAll('["get","name_en"]', `["get","name:${LANG}"]`));
  return { ...style, sources, layers };
}
