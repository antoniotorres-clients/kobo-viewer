// Repeat groups and map data against the invented roster fixture (8 households, 19 people).
// Expected values are counted by hand from tests/fixtures/roster-submissions.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseForm } from '../site/js/form.js';
import { analyseRepeats, peopleQuestions, repeatRows } from '../site/js/analysis.js';
import { colourPoints, colourQuestions, coordinates, limitStyle, mapPoints, pointsGeoJSON, BLANK_COLOR, OTHER_COLOR, POINT_COLORS } from '../site/js/geo.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const form = parseForm(load('roster-form.json'));
const subs = load('roster-submissions.json');

test('repeat totals: households without members do not lower the mean', () => {
  const [g] = analyseRepeats(subs, form);
  assert.equal(g.repeat.path, 'people/m');
  assert.equal(g.repeat.label, 'Household members');
  assert.equal(g.count, 19); // 4+2+5+2+1+0+3+2
  assert.equal(g.withRows, 7);
  assert.equal(g.mean, 19 / 7);
});

test('repeat percentages are per person, over those with an answer', () => {
  const [g] = analyseRepeats(subs, form);
  const school = g.items.find((x) => x.question.name === 'm_school').result;
  assert.equal(school.answered, 8);
  assert.equal(school.blank, 11);
  assert.deepEqual(school.rows.map((r) => [r.name, r.n, r.pct]), [['yes', 5, 62.5], ['no', 3, 37.5]]);
  assert.deepEqual(g.items.find((x) => x.question.name === 'm_sex').result.rows.map((r) => r.n), [10, 9]);
});

test('age pyramid by sex leaves out a person without age', () => {
  const { bands, counted, excluded } = analyseRepeats(subs, form)[0].pyramid;
  assert.equal(counted, 18);
  assert.equal(excluded, 1);
  assert.equal(bands.length, 15);
  assert.equal(bands.at(-1).label, '70-74');
  assert.deepEqual(bands.map((b) => b.female), [0, 2, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0]);
  assert.deepEqual(bands.map((b) => b.male), [2, 0, 1, 1, 2, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1]);
});

test('nested repeats are read through their parent; forms without repeats give none', () => {
  const f = parseForm({ content: { survey: [
    { type: 'begin_repeat', name: 'a' }, { type: 'integer', name: 'x' },
    { type: 'begin_repeat', name: 'b' }, { type: 'integer', name: 'y' }, { type: 'end_repeat' }, { type: 'end_repeat' }] } });
  assert.deepEqual(f.repeats.map((r) => [r.path, r.questions.map((q) => q.path)]), [['a', ['a/x']], ['a/b', ['a/b/y']]]);
  const data = [{ a: [{ 'a/x': '1', 'a/b': [{ 'a/b/y': '2' }, { 'a/b/y': '3' }] }, { 'a/x': '4' }] }, {}];
  assert.equal(repeatRows(data, f.repeats[1]).length, 2);
  assert.equal(analyseRepeats(data, f)[0].pyramid, null);
  assert.deepEqual(analyseRepeats([], parseForm({})), []);
});

test('an age in months is not taken for an age in years', () => {
  const choices = { s: [{ name: '1', label: 'Mulher' }, { name: '2', label: 'Homem' }] };
  const sex = { type: 'select_one', list: 's', name: 'q2', label: 'Sexo' };
  assert.equal(peopleQuestions({ questions: [{ type: 'integer', name: 'q1', label: 'Idade em meses' }, sex] }, choices), null);
  const found = peopleQuestions({ questions: [{ type: 'integer', name: 'q1', label: 'Idade' }, sex] }, choices);
  assert.deepEqual([found.female, found.male], ['1', '2']);
});

test('coordinates come from the geopoint answer, then from _geolocation', () => {
  const { points, without, relevant } = mapPoints(subs, form);
  assert.equal(points.length, 6); // 5 geopoint answers, 1 only in _geolocation
  assert.equal(without, 2);
  assert.equal(relevant, true);
  assert.deepEqual([points[0].lat, points[0].lon, points[0].day], [38.574, -7.904, '2026-04-01']);
  for (const bad of [{}, { gps: '0 0 0 0' }, { gps: '95 10' }, { gps: '38.5' }, { _geolocation: [null, null] }]) assert.equal(coordinates(bad, form), null);
});

test('four most frequent answers get a colour, the rest share Outras', () => {
  const { points } = mapPoints(subs, form);
  const [q] = colourQuestions(points, form);
  assert.equal(q.path, 'water');
  const r = colourPoints(points, q, form.choices.water);
  assert.deepEqual(r.legend.map((g) => [g.label, g.n]), [['Well', 2], ['Tap', 1], ['River', 1], ['Spring', 1], ['Outras', 1]]);
  assert.deepEqual(r.points.map((p) => p.color), [POINT_COLORS[0], POINT_COLORS[0], POINT_COLORS[1], POINT_COLORS[2], POINT_COLORS[3], OTHER_COLOR]);
  assert.equal(colourPoints([{ sub: {} }], q).points[0].color, BLANK_COLOR);
  // what reaches the map carries no submission fields
  assert.deepEqual(Object.keys(r.points[0]), ['lat', 'lon', 'day', 'color', 'answer']);
});

test('no background source may request tiles beyond zoom 14', () => {
  const s = limitStyle({ sources: { a: { maxzoom: 6 }, b: { maxzoom: 20 }, c: { url: 'x' } },
    layers: [{ layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']] } }] });
  assert.deepEqual(Object.values(s.sources).map((x) => x.maxzoom), [6, 14, 14]);
  assert.deepEqual(s.layers[0].layout['text-field'][1], ['get', 'name:pt']);
});

test('GeoJSON export: [lon, lat] order, id, day and the answers as labels', () => {
  const { points } = mapPoints(subs, form);
  const fc = pointsGeoJSON(points, form);
  assert.equal(fc.type, 'FeatureCollection');
  assert.equal(fc.features.length, points.length);
  assert.deepEqual(fc.features[0].geometry.coordinates, [-7.904, 38.574]);
  assert.deepEqual(fc.features[0].properties, { id: 501, date: '2026-04-01', water: 'Well' });
});

test('GeoJSON export: closed and numeric answers only, without names, codes or contacts', () => {
  const list = { list_name: 'l', name: 'a', label: ['Option A'] };
  const asset = { content: { choices: [list], survey: [
    { type: 'select_one', select_from_list_name: 'l', name: 'bairro', label: ['Bairro'] },
    { type: 'select_one', select_from_list_name: 'l', name: 'who', label: ['Nome do inquiridor'] },
    { type: 'integer', name: 'phone', label: ['Telefone'] },
    { type: 'integer', name: 'date', label: ['Rooms'] },
    { type: 'text', name: 'opinion', label: ['What do you think?'] },
    { type: 'begin_group', name: 'g', label: ['G'] }, { type: 'select_multiple', select_from_list_name: 'l', name: 'bairro', label: ['Other places'] }, { type: 'end_group' },
  ] } };
  const sub = { _id: 1, bairro: 'a', who: 'a', phone: '923000000', date: '3', opinion: 'x', 'g/bairro': 'a', _submitted_by: 'account' };
  const [f] = pointsGeoJSON([{ lat: 1, lon: 2, day: '2026-01-01', sub }], parseForm(asset)).features;
  assert.deepEqual(f.properties, { id: 1, date: '2026-01-01', bairro: 'Option A', date_2: 3, g_bairro: 'Option A' });
});
