// Downloads in pages from a simulated Kobo. All data is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KoboClient } from '../site/js/kobo.js';

// onRequest(n, data) runs after request n was answered. ignoresQuery: a server that forgets the filter.
async function pull(size, { onRequest = () => {}, ignoresQuery = false } = {}) {
  const data = Array.from({ length: size }, (_, i) => ({ _id: 10 + i }));
  const urls = [];
  const progress = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const p = new URL(url).searchParams;
    urls.push(p);
    const after = ignoresQuery || !p.has('query') ? -1 : JSON.parse(p.get('query'))._id.$gt;
    const left = data.filter((s) => s._id > after);
    const start = Number(p.get('start'));
    const results = left.slice(start, start + Number(p.get('limit')));
    const body = { count: left.length, next: start + results.length < left.length ? 'more' : null, results };
    onRequest(urls.length, data);
    return { ok: true, status: 200, json: async () => body };
  };
  try {
    const all = await new KoboClient('http://relay', 'abc').pullAll('aTest', (got, total) => progress.push([got, total]));
    return { ids: all.map((s) => s._id), urls, progress };
  } finally { globalThis.fetch = real; }
}

test('up to 1000 submissions take one request, without a filter', async () => {
  const { ids, urls } = await pull(1000);
  assert.deepEqual([ids.length, urls.length, urls[0].has('query'), urls[0].get('start')], [1000, 1, false, '0']);
  assert.deepEqual((await pull(0)).ids, []);
});

test('more pages bring every submission once, and the total does not shrink', async () => {
  const { ids, progress } = await pull(2500);
  assert.deepEqual([ids.length, new Set(ids).size], [2500, 2500]);
  assert.deepEqual(progress, [[1000, 2500], [2000, 2500], [2500, 2500]]);
});

test('a submission deleted during the download hides no other', async () => {
  const { ids } = await pull(1500, { onRequest: (n, data) => { if (n === 1) data.splice(5, 1); } });
  assert.ok(ids.includes(1010)); // the first of page two, skipped when pages were asked by position
  assert.equal(new Set(ids).size, 1500);
});

test('a server that ignores the filter stops the sync instead of looping', async () => {
  await assert.rejects(pull(1500, { ignoresQuery: true }), /ordem inesperada/);
});
