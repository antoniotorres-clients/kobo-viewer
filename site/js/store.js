// IndexedDB wrapper for the local copy. It only adds and updates records; it never deletes.
// The merge rules live in merge.js.

// Keeps its old name: renaming it would hide every local copy already stored in the browser.
const DB_NAME = 'kobo-companion';
const DB_VERSION = 1;
let dbPromise = null;

// The demo keeps its invented data in memory (demo.js). Called before anything opens the real database.
export function useDb(db) { dbPromise = Promise.resolve(db); }

function req(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export function openDb() {
  if (dbPromise) return dbPromise;
  if (!('indexedDB' in globalThis)) return Promise.reject(new Error('This browser cannot keep a local copy (IndexedDB unavailable).'));
  dbPromise = new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('forms', { keyPath: ['uid', 'versionId'] }).createIndex('byUid', 'uid');
      db.createObjectStore('submissions', { keyPath: ['assetUid', 'id'] }).createIndex('byAsset', 'assetUid');
      db.createObjectStore('syncs', { keyPath: 'seq', autoIncrement: true }).createIndex('byAsset', 'assetUid');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

async function store(name, mode = 'readonly') {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}

function done(tx) {
  return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
}

export async function saveForm(asset, savedAt) {
  const s = await store('forms', 'readwrite');
  const versionId = asset.version_id || asset.deployed_version_id || 'unversioned';
  const existing = await req(s.get([asset.uid, versionId]));
  if (!existing) await req(s.add({ uid: asset.uid, versionId, savedAt, name: asset.name, asset }));
}

// Every version of the form kept here, oldest first.
export async function formVersions(uid) {
  const s = await store('forms');
  const rows = await req(s.index('byUid').getAll(uid));
  rows.sort((a, b) => String(a.savedAt).localeCompare(String(b.savedAt)));
  return rows;
}

export const latestForm = async (uid) => (await formVersions(uid)).at(-1) ?? null;

export async function localSurveys() {
  const s = await store('forms');
  const rows = await req(s.getAll());
  const byUid = new Map();
  for (const r of rows) if (!byUid.has(r.uid) || String(r.savedAt) > String(byUid.get(r.uid).savedAt)) byUid.set(r.uid, r);
  return [...byUid.values()].map((r) => ({ uid: r.uid, name: r.name, savedAt: r.savedAt, asset: r.asset })); // asset: the newest form
}

export async function getRecords(assetUid) {
  const s = await store('submissions');
  return req(s.index('byAsset').getAll(assetUid));
}

export async function countRecords(assetUid) {
  const s = await store('submissions');
  return req(s.index('byAsset').count(assetUid));
}

export async function putRecords(records) {
  const db = await openDb();
  const tx = db.transaction('submissions', 'readwrite');
  const s = tx.objectStore('submissions');
  for (const r of records) s.put(r);
  await done(tx);
}

export async function addSync(entry) {
  const s = await store('syncs', 'readwrite');
  await req(s.add(entry));
}

export async function getSyncs(assetUid) {
  const s = await store('syncs');
  const rows = await req(s.index('byAsset').getAll(assetUid));
  return rows.sort((a, b) => a.seq - b.seq);
}
