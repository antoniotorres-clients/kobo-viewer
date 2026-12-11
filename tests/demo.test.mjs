// The demo for visitors without an account: it must never touch the real storage, Kobo or an AI provider, it must
// exist only behind the login screen, and its invented study must have something to show at every stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { demoHistory, demoSurveys, HOUSEHOLDS, OPEN, PROJECT, SCENARIO as SURVEY_DEMO, SHORTAGE, VILLAGE } from '../site/js/demo-data.js';
import * as countDemo from '../site/js/demo-count.js';
import { countFigures } from '../site/js/count.js';
import { isCountForm, projectKind } from '../site/js/kind.js';
import { demoReply } from '../site/js/demo-replies.js';
import { isolate } from '../site/js/demo.js';
import { ask, PROVIDERS } from '../site/js/ai.js';
import { keyFindings } from '../site/js/findings.js';
import { parseForm } from '../site/js/form.js';
import { colourPoints, mapPoints } from '../site/js/geo.js';
import { KoboClient } from '../site/js/kobo.js';
import { projectOverview } from '../site/js/project.js';
import { qualityChecks } from '../site/js/quality.js';
import { projectContext, readReport, surveyData } from '../site/js/report.js';
import { groupedAnswers, openQuestions, readThemes, themesInput } from '../site/js/themes.js';
import * as db from '../site/js/store.js';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-08T10:00:00Z');
const surveys = demoSurveys(NOW).map(({ asset, subs }) => ({ uid: asset.uid, title: asset.name, form: parseForm(asset), subs }));
const households = surveys.find((s) => s.uid === HOUSEHOLDS);

test('the demo is loaded only by its buttons on the login screen, and its visit is not in the page', () => {
  const html = read('index.html');
  const gate = html.match(/<section class="gate"[\s\S]*?<\/section>/)[0];
  assert.deepEqual([...gate.matchAll(/data-demo="(\w+)"/g)].map((m) => m[1]), ['survey', 'count']);
  assert.equal([...html.matchAll(/data-demo=/g)].length, 2);
  assert.doesNotMatch(html, /id="visit"|mailto:/);
  const users = readdirSync(new URL('../site/js/', import.meta.url)).filter((f) => !f.startsWith('demo') && /\.\/demo/.test(read(`js/${f}`)));
  assert.deepEqual(users, ['gate.js']);
  assert.match(read('js/gate.js'), /await import\('\.\/demo\.js'\);\s+await demo\.prepareDemo\(kind\);/); // isolated before the page starts
});

test('inside the demo nothing reads or writes the real storage, and only maps and this site use the network', async () => {
  const real = { touched: 0, getItem() { this.touched++; return 'REAL'; }, setItem() { this.touched++; }, removeItem() { this.touched++; } };
  const reached = [];
  const before = Object.fromEntries(['localStorage', 'sessionStorage', 'indexedDB', 'location', 'fetch'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  try {
    set('localStorage', real);
    set('sessionStorage', real);
    set('indexedDB', { open() { throw new Error('the real database was opened'); } });
    set('location', new URL('https://page.example/'));
    set('fetch', async (url) => { reached.push(String(url)); return new Response('{}'); });
    isolate(demoSurveys(NOW));

    for (const s of [localStorage, sessionStorage]) {
      assert.equal(s.getItem('kc.token'), null);
      s.setItem('kc.token', 'demo');
      assert.equal(s.getItem('kc.token'), 'demo');
      s.removeItem('kc.token');
      assert.equal(s.getItem('kc.token'), null);
    }
    assert.equal(real.touched, 0);

    await db.saveForm({ uid: 'a', name: 'A', version_id: 'v1' }, '2026-01-01');
    await db.putRecords([{ assetUid: 'a', id: 1 }, { assetUid: 'b', id: 1 }]);
    await db.putRecords([{ assetUid: 'a', id: 1, again: true }]);
    await db.addSync({ assetUid: 'a' });
    await db.addSync({ assetUid: 'a' });
    assert.deepEqual((await db.localSurveys()).map((s) => s.uid), ['a']);
    assert.deepEqual(await db.getRecords('a'), [{ assetUid: 'a', id: 1, again: true }]);
    assert.equal(await db.countRecords('b'), 1);
    assert.deepEqual((await db.getSyncs('a')).map((s) => s.seq), [1, 2]);

    const kobo = new KoboClient('https://demo.invalid', 'demo');
    assert.equal((await kobo.listAssets()).length, 3);
    assert.equal((await kobo.getAsset(HOUSEHOLDS)).uid, HOUSEHOLDS);
    assert.equal((await kobo.pullAll(HOUSEHOLDS)).length, households.subs.length);
    const { text } = surveyData(households.subs, households.form);
    const reply = await ask('anthropic', 'demo', { task: '', schema: {}, input: `${projectContext(households.form)}\n\n${text}` }, () => {}, (usage) => assert.deepEqual(usage, []));
    assert.ok(reply.findings.length);
    for (const url of ['https://kobo-relay.example.workers.dev/api/v2/assets/', 'https://eu.kobotoolbox.org/api/v2/assets/', PROVIDERS.openai.url]) await assert.rejects(fetch(url), TypeError);
    assert.deepEqual(reached, []);
    await fetch('https://tiles.openfreemap.org/styles/positron');
    await fetch('/vendor/x');
    assert.equal(reached.length, 2);
  } finally {
    for (const [name, was] of Object.entries(before)) { if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name]; }
  }
});

test('the project says that it is a demo, and its overview joins the three surveys', () => {
  assert.match(PROJECT, /^DEMO - /);
  const o = projectOverview(surveys);
  assert.match(o.study, /barragem do Vale da Lontra/);
  assert.deepEqual(o.surveys.map((s) => s.kind), ['interview', 'session', 'record']);
  assert.equal(o.places.list.length, 6);
  assert.ok(o.comparisons.length >= 2);
});

test('the stops of the visit have what their texts promise', () => {
  const { subs, form } = households;
  const shortage = form.questions.find((q) => q.path === SHORTAGE);
  const { differences, people } = keyFindings(subs, form);
  assert.ok(people.count);
  assert.ok(differences.list.some((d) => d.question === shortage && d.group.path === VILLAGE));
  const { legend } = colourPoints(mapPoints(subs, form).points, shortage, form.choices[shortage.list]);
  assert.deepEqual(legend.slice(0, 2).map((l) => l.label), ['Várias semanas', 'Nunca']); // orange and blue
  const checks = Object.fromEntries(qualityChecks(subs, form).checks.map((c) => [c.key, c.hits.length]));
  assert.deepEqual(checks, { duplicates: 2, dates: 0, short: 1, required: 1, outliers: 1, gps: 1, other: 1, edited: 0 });
});

test('the replies cite results that exist, type no figure and use every theme', () => {
  for (const { title, form, subs } of surveys) {
    const data = surveyData(subs, form);
    const report = readReport(demoReply(`${projectContext(form)}\n\n${data.text}`), data);
    assert.ok(report.findings.every((f) => f.quotes.length), title);
    assert.doesNotMatch(JSON.stringify(report), /"unchecked":true/, title);
    const open = openQuestions(subs, form);
    assert.equal(open.length, 1);
    assert.ok(Object.values(OPEN).includes(open[0].question.label));
    const { answers } = groupedAnswers(subs, open[0].question);
    const reply = demoReply(themesInput(open[0].question, answers, projectContext(form)));
    assert.equal(readThemes(reply, answers).themes.length, reply.themes.length, title);
  }
});

test('on any day the fieldwork of the study ended the day before, and the earlier syncs hold less than the last one', () => {
  for (const now of ['2026-12-08T00:00:30Z', '2027-03-01T23:59:00Z'].map(Date.parse)) {
    const given = demoSurveys(now);
    const yesterday = new Date(now - 86400000).toISOString().slice(0, 10);
    assert.equal(given.flatMap((s) => s.subs.map((x) => x.start.slice(0, 10))).sort().at(-1), yesterday);
    for (const { asset, subs } of given) {
      const counts = demoHistory(given, now).filter((h) => h.asset.uid === asset.uid).map((h) => h.pulled.length);
      assert.ok(counts[0] > 0 && counts[0] < counts[1] && counts[1] < subs.length, `${asset.name}: ${counts}`);
    }
  }
});

/* ---------- the count study (demo-count.js) ---------- */
const counted = countDemo.demoSurveys(NOW).map(({ asset, subs }) => ({ uid: asset.uid, title: asset.name, form: parseForm(asset), subs }));

test('the page itself reads the count study as a count, and the survey study as surveys', () => {
  assert.equal(projectKind(counted.map((s) => s.form)), 'count');
  assert.equal(projectKind(surveys.map((s) => s.form)), 'survey');
  assert.ok(surveys.every((s) => !isCountForm(s.form)));
  const names = [...surveys, ...counted].map((s) => s.title.replace(/ - [^-]+$/, ''));
  assert.deepEqual([...new Set(names)], [PROJECT, 'DEMO - T002 Baixa']); // two projects, apart
});

test('the stops of the count visit have what their texts promise', () => {
  const f = countFigures(counted);
  assert.equal(f.points.length, 3); // "três pontos"
  assert.equal(f.days.length, 3); // "três dias"
  assert.equal(f.enumerators.length, 3); // "três equipas"
  const rate = (name, slot) => f.pointSlot(f.points.find((p) => p.name === name).key, slot).rate;
  const best = (slot) => f.points.map((p) => p.name).sort((a, b) => rate(b, slot) - rate(a, slot))[0];
  assert.equal(best('08:00'), 'Rossio (estação)'); // "no Rossio, junto à estação, de manhã"
  assert.equal(best('12:30'), 'Praça da Figueira'); // "na Praça da Figueira, à hora de almoço"
  assert.equal(best('17:30'), 'Rua Augusta (Arco)'); // "na Rua Augusta, ao fim da tarde"
  assert.ok(rate('Rua Augusta (Arco)', '17:30') > rate('Rua Augusta (Arco)', '08:00'));
  assert.equal(f.places.length, 3);
  assert.deepEqual([...countDemo.SCENARIO.stations].sort(), f.points.map((p) => p.name).sort()); // the splash names the points
  assert.equal(f.located, f.sessions);
  assert.ok(f.places.every((p) => p.spread < 50));
  assert.deepEqual([f.short, f.continued, f.differs], [1, 1, 1]); // "sessões curtas, contagens retomadas, totais que não batem certo"
  assert.equal(f.notes.length, 3);
  assert.ok(f.age.some((a) => a.code === 'wheelchair') && f.age.some((a) => a.code === 'delivery'));
});

test('on any day the counting ended the day before, and the earlier syncs hold less than the last one', () => {
  for (const now of ['2026-12-08T00:00:30Z', '2027-03-01T23:59:00Z'].map(Date.parse)) {
    const given = countDemo.demoSurveys(now);
    const yesterday = new Date(now - 86400000).toISOString().slice(0, 10);
    assert.equal(given.flatMap((s) => s.subs.map((x) => x.start.slice(0, 10))).sort().at(-1), yesterday);
    for (const { asset, subs } of given) {
      const counts = countDemo.demoHistory(given, now).filter((h) => h.asset.uid === asset.uid).map((h) => h.pulled.length);
      assert.ok(counts[0] > 0 && counts[0] < counts[1] && counts[1] < subs.length, `${asset.name}: ${counts}`);
    }
  }
});

test('each scenario opens one of its own surveys and every stop has words and a tab', () => {
  for (const s of [SURVEY_DEMO, countDemo.SCENARIO]) {
    assert.ok(s.surveys(NOW).some(({ asset }) => asset.uid === s.open));
    assert.ok(s.stations.length >= 1 && s.stations.length <= 4); // the sampling points of the splash, at most its four
    assert.ok(s.ready);
    const lit = s.stops.findIndex((x) => x.at); // stops that light nothing open the visit; every stop after them lights the page
    assert.ok(lit > 0 && s.stops.slice(lit).every((x) => x.at));
    assert.ok(s.stops.every((x) => x.title && x.text && ['project', 'survey', 'count'].includes(x.view)));
    assert.equal(s.stops.filter((x) => x.last).length, 1);
    assert.ok(s.stops.at(-1).last);
  }
});

test('the pictures of a stop exist outside the renamed folders, with their real size, a caption and a description', () => {
  const shots = [SURVEY_DEMO, countDemo.SCENARIO].flatMap((s) => s.stops.flatMap((x) => x.shots ?? []));
  assert.ok(shots.length);
  for (const { src, size, caption, alt } of shots) {
    assert.match(src, /^img\/[\w-]+\.png$/, src);
    const png = readFileSync(new URL(`../site/${src}`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], size, src); // width and height in the PNG header
    assert.ok(caption && alt, src);
  }
});
