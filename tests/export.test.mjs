// The exported files, against invented data. Expected values are written by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { parseForm } from '../site/js/form.js';
import { formNames } from '../site/js/merge.js';
import { completeTable, csv, dataSheets, reviewSheet } from '../site/js/export.js';
import { columnName, workbook } from '../site/js/xlsx.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

const asset = { name: 'Invented', content: {
  choices: [['a', 'Well; deep'], ['b', 'River']].map(([name, label]) => ({ list_name: 'l', name, label: [label] })),
  survey: [
    { type: 'start', name: 'start' }, { type: 'calculate', name: 'score' },
    { type: 'geopoint', name: 'gps', label: ['Place'] },
    { type: 'select_multiple', select_from_list_name: 'l', name: 'water', label: ['Water'] },
    { type: 'text', name: 'why', label: ['Why?'] }, { type: 'decimal', name: 'area', label: ['Area'] }, { type: 'text', name: 'why2', label: ['Why?'] },
    { type: 'begin_repeat', name: 'm', label: ['C. Members'] }, { type: 'integer', name: 'age', label: ['Age'] },
    { type: 'begin_repeat', name: 'k', label: ['Trips'] }, { type: 'date', name: 'on', label: ['Day'] }, { type: 'end_repeat' },
    { type: 'end_repeat' },
  ] } };
const form = parseForm(asset);
const names = formNames([asset]);
const subs = [
  { _id: 1, _uuid: 'u', __version__: 'v', 'meta/instanceID': 'x', 'formhub/uuid': 'y', rootUuid: 'z', _submission_time: '2026-04-01T12:00:00', _submitted_by: 'acc', start: '2026-04-01T10:05:00.000+01:00',
    gps: '1.5 -2.25 100 5', water: 'a b', why: '=1+1', area: '2.5', why2: 'line 1\nline "2"', score: '7', forgotten: 'kept',
    m: [{ 'm/age': '30', 'm/k': [{ 'm/k/on': '2026-01-02' }] }, { 'm/age': '4' }] },
  { _id: 2, _submission_time: '2026-04-02T12:00:00', m: [{ 'm/age': '50' }] },
];
const alerts = [{ id: 2, severity: 'warn', title: 'No GPS', detail: 'Missing' }, { id: 2, severity: 'info', title: 'Other', detail: 'Which?' }];
const bare = (cell) => cell?.date ?? cell;

test('complete table: every answer, labels instead of codes, repeat groups in numbered columns', () => {
  const [head, one, two] = completeTable(subs, form, names, alerts);
  assert.equal(new Set(head).size, head.length);
  const row = (cells) => Object.fromEntries(head.map((h, i) => [h, bare(cells[i])]).filter(([, v]) => v !== null));
  assert.deepEqual(row(one), {
    Código: 1, Início: '2026-04-01 10:05:00', 'Recebida no KoboToolbox (UTC)': '2026-04-01 12:00:00', Conta: 'acc',
    'Place (latitude)': 1.5, 'Place (longitude)': -2.25, 'Place (altitude)': 100, 'Place (precisão)': 5,
    Water: 'Well; deep | River', 'Why? (why)': '=1+1', Area: 2.5, 'Why? (why2)': 'line 1\nline "2"', score: '7', forgotten: 'kept',
    'Members 1: Age': 30, 'Members 1: Trips 1: Day': '2026-01-02', 'Members 2: Age': 4,
  });
  assert.deepEqual(row(two), { Código: 2, 'Recebida no KoboToolbox (UTC)': '2026-04-02 12:00:00', 'Alertas de qualidade': 'No GPS | Other', 'Members 1: Age': 50 });
});

test('CSV for Excel in Portuguese: separators, decimal commas, and text never runs as a formula', () => {
  assert.equal(csv([['a;b', 'say "x"', 2.5, null, { date: '2026-01-02' }], ['=1+1', '+244 923 000 000', '-cmd', '@x', -3]]),
    '﻿"a;b";"say ""x""";2,5;;2026-01-02\r\n\'=1+1;+244 923 000 000;\'-cmd;\'@x;-3\r\n');
});

// Reads the zip through its directory, as Excel does.
async function unzip(blob) {
  const b = Buffer.from(await blob.arrayBuffer());
  const end = b.length - 22;
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  const files = new Map();
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    assert.equal(b.readUInt32LE(at), 0x02014b50);
    const length = b.readUInt16LE(at + 28);
    const start = b.readUInt32LE(at + 42);
    assert.equal(b.readUInt32LE(start), 0x04034b50);
    const data = start + 30 + b.readUInt16LE(start + 26);
    files.set(b.toString('utf8', at + 46, at + 46 + length), inflateRawSync(b.subarray(data, data + b.readUInt32LE(at + 20))).toString('utf8'));
    at += 46 + length;
  }
  return files;
}

test('Excel: sheets linked by the submission code, and text stays text', async () => {
  const sheets = dataSheets({ subs, form, names, alerts, flagged: 1, daily: { title: 'Per day', note: '', head: 'Day', rows: [['1 abr.', 1], ['2 abr.', 1]] } });
  assert.deepEqual(sheets.map((s) => s.name), ['Gráficos', 'Dados', 'Members', 'Trips']);
  assert.deepEqual(sheets[2].rows.slice(1), [[1, 1, 30], [1, 2, 4], [2, 1, 50]]);
  assert.deepEqual(sheets[3].rows.slice(1), [[1, 1, 1, { date: '2026-01-02' }]]);
  const files = await unzip(await workbook(sheets));
  const data = files.get('xl/worksheets/sheet2.xml');
  assert.match(data, /t="inlineStr"><is><t xml:space="preserve">=1\+1<\/t>/);
  assert.doesNotMatch(data, /<f>/);
  for (const [path, xml] of files) if (path.endsWith('.rels')) for (const [, target] of xml.matchAll(/Target="\/([^"]*)"/g)) assert.ok(files.has(target), target);
  for (const [, part] of files.get('[Content_Types].xml').matchAll(/PartName="\/([^"]*)"/g)) assert.ok(files.has(part), part);
});

test('Excel: one native chart for each chart of the page, on the cells of its table', async () => {
  const roster = parseForm(load('roster-form.json'));
  const people = load('roster-submissions.json');
  const sheets = dataSheets({ subs: people, form: roster, names: formNames([load('roster-form.json')]), alerts: [], flagged: 0, daily: { title: 'Per day', note: '', head: 'Day', rows: [['1 abr.', 8]] } });
  const [{ charts, rows }] = sheets;
  // m_age is a number: a table of statistics and no chart, as on the page.
  assert.deepEqual(charts.map((c) => c.title), ['Per day', 'Submissões por conta', 'Qualidade dos dados', 'Main source of water', 'Pirâmide etária', 'Sexo', 'Attends school?']);
  for (const c of charts) assert.deepEqual(rows.slice(c.first, c.last + 1).map((r) => r[0].v ?? r[0]), c.labels);
  for (let i = 1; i < charts.length; i++) assert.ok(charts[i].row * 20 >= charts[i - 1].row * 20 + charts[i - 1].height, 'charts do not overlap');
  const school = charts.at(-1);
  assert.deepEqual([school.labels, school.series[0].values], [['Yes', 'No'], [0.625, 0.375]]);
  const files = await unzip(await workbook(sheets));
  assert.equal([...files.keys()].filter((f) => f.startsWith('xl/charts/')).length, charts.length);
  assert.match(files.get('xl/charts/chart7.xml'), new RegExp(`'Gráficos'!\\$C\\$${school.first + 1}:\\$C\\$${school.last + 1}`));
});

test('Excel: characters, sheet names and old dates that would make Excel refuse the file', async () => {
  const files = await unzip(await workbook([
    { name: 'A/B: [x]?', rows: [['a\u0000b & <c>', 'x'.repeat(40000), { date: '1850-01-01' }, { date: '2026-01-02' }]] },
    { name: 'a b x', rows: [] }, { name: 'N'.repeat(40), rows: [] }, { name: 'n'.repeat(40), rows: [] }]));
  const found = [...files.get('xl/workbook.xml').matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(found.slice(0, 2), ['A B x', 'a b x 2']);
  assert.ok(found.every((n) => n.length <= 31) && new Set(found.map((n) => n.toLowerCase())).size === 4, found.join());
  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, />ab &amp; &lt;c&gt;</);
  assert.ok(Math.max(...[...sheet.matchAll(/preserve">([^<]*)</g)].map((m) => m[1].length)) <= 32767);
  assert.match(sheet, />1850-01-01</);
  assert.match(sheet, /<v>46024<\/v>/);
  assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ['A', 'Z', 'AA', 'ZZ', 'AAA']);
});

test('review list: one row per alert, with the reason, the day and the account', () => {
  assert.deepEqual(reviewSheet(subs, form, [...alerts, { id: 1, severity: 'crit', title: 'Twin', detail: 'Like 2' }]).rows.slice(1), [
    [2, 'Atenção', 'No GPS', { v: 'Missing', s: 'wrap' }, { date: '2026-04-02' }, null],
    [2, 'Informação', 'Other', { v: 'Which?', s: 'wrap' }, { date: '2026-04-02' }, null],
    [1, 'Crítico', 'Twin', { v: 'Like 2', s: 'wrap' }, { date: '2026-04-01' }, 'acc'],
  ]);
});
