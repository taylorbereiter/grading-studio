// The clean-up of kept videos nothing names (students/write.js sweepVideos) runs a little after every opening. It must not ask the
// browser for everything kept here in one go: with a year of videos that is more than the computer's memory. A video named by a
// shortcut inside a download stays, in a small download and in one kept in pieces. Made-up students only.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { start, fresh } = require('./returnkit.js');

test('the clean-up of kept videos reads one record at a time, no video pieces, and keeps what a download names', { timeout: 120000 }, async () => {
  const a = await start({ say: false }), { p } = a;
  await p.evaluate(async () => {
    const url = id => new TextEncoder().encode('[InternetShortcut]\nURL=gs-video:' + id + '\n');
    await new Promise(res => { const r = indexedDB.open('grading-studio-videos', 1); r.onupgradeneeded = () => r.result.createObjectStore('v'); r.onsuccess = () => { r.result.close(); res(); }; });
    const put = (db, st, v, k) => new Promise((res, rej) => { const r = indexedDB.open(db); r.onsuccess = () => { const tx = r.result.transaction(st, 'readwrite'); tx.objectStore(st).put(v, k); tx.oncomplete = () => { r.result.close(); res(); }; tx.onabort = () => rej(tx.error); }; });
    for (const id of ['goneVideo01', 'smallVideo1', 'pieceVideo1']) await put('grading-studio-videos', 'v', { id, name: id + '.webm', type: 'video/webm', size: 3, at: 1000, blob: new Blob([new Uint8Array(3)]) }, id);
    await put('grading-studio-keep', 'papers', { id: 'gs.b.s1', label: '', entries: [{ path: 'Omar Khalid/Talk.url', data: url('smallVideo1') }] }, 'gs.b.s1');
    await put('grading-studio-keep', 'papers', new Uint8Array(1000), 'gs.b.b1|0|0'); await put('grading-studio-keep', 'papers', url('pieceVideo1'), 'gs.b.b1|1|0');
    await put('grading-studio-keep', 'papers', { id: 'gs.b.b1', label: '', entries: [{ path: 'Omar Khalid/Film.mp4', data: null, parts: 1, size: 1000 }, { path: 'Omar Khalid/Talk.url', data: null, parts: 1, size: 60 }] }, 'gs.b.b1');
  });
  await p.evaluateOnNewDocument(() => {
    window.__gsSweepMs = 1500; window.__reads = [];
    for (const f of ['get', 'getAll']) { const was = IDBObjectStore.prototype[f]; IDBObjectStore.prototype[f] = function (k, ...r) { if (this.name === 'papers' || this.name === 'files') window.__reads.push([f, this.name, typeof k === 'string' ? k : k ? 'range' : 'everything']); return was.call(this, k, ...r); }; }
  });
  await fresh(a, 'home', 'main');
  const left = () => p.evaluate(() => new Promise(res => { const r = indexedDB.open('grading-studio-videos'); r.onsuccess = () => { const q = r.result.transaction('v').objectStore('v').getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result.sort()); }; }; }));
  for (let i = 0; i < 100 && (await left()).includes('goneVideo01'); i++) await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(await left(), ['pieceVideo1', 'smallVideo1']);
  const reads = await p.evaluate(() => window.__reads);
  assert.deepEqual(reads.filter(r => r[2] === 'everything'), [], 'nothing asks for every kept file at once');
  assert.ok(!reads.some(r => r[2] === 'gs.b.b1|0|0'), 'a video’s own pieces are not read');
  assert.deepEqual(a.errors, []); await a.close();
});
