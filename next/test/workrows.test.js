// The saved work the gradebook, Home and the reports share (students/workrows.js). A kept row must never outlive the save that changed
// it, whichever way the save came: this window, another window, a sync, a download forgotten, everything replaced. The writes here are
// the real ones (students/write.js, students/incoming.js) over a small stand-in for the browser's database. Made-up students only.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

/* a stand-in for the browser's storage: only what shared/idb.js asks of it */
const DB = new Map(), reads = [], hooks = {};   // DB: database -> store -> Map. reads: every [store, how, key]
const KEEP = 'grading-studio-keep';
const inRange = (r, k) => (r && r.lo !== undefined ? k >= r.lo && k <= r.hi : k === r);
function openDb(name) {
  const req = {};
  setImmediate(() => {
    if (!DB.has(name)) { let gone = false; req.transaction = { abort() { gone = true; } }; if (req.onupgradeneeded) req.onupgradeneeded({ oldVersion: 0 }); assert.ok(gone, 'a read must not make ' + name); req.onerror({ preventDefault() {} }); return; }
    const stores = DB.get(name);
    req.result = { objectStoreNames: { contains: s => stores.has(s) }, close() {}, transaction: names => tx(stores, [].concat(names)) };
    req.onsuccess();
  });
  return req;
}
function tx(stores, names) {
  const t = { ops: [], dead: false }, was = new Map(names.map(n => [n, new Map(stores.get(n))]));
  t.abort = () => { t.dead = true; for (const [n, m] of was) stores.set(n, m); };
  const ask = (name, how, key, fn) => { const r = {}; reads.push([name, how, key]); t.ops.push(() => { r.result = fn(stores.get(name)); if (r.onsuccess) r.onsuccess({ target: r }); }); return r; };
  t.objectStore = name => ({
    name, keyPath: null, transaction: t,
    get: k => ask(name, 'get', k, m => { if (hooks.fail && hooks.fail(name, k)) throw new Error('disk'); return structuredClone(m.get(k)); }),
    getAllKeys: r => ask(name, 'keys', null, m => [...m.keys()].filter(k => r === undefined || inRange(r, k)).sort()),
    getAll: r => ask(name, 'getAll', null, m => [...m.keys()].filter(k => r === undefined || inRange(r, k)).sort().map(k => structuredClone(m.get(k)))),
    put: (v, k) => ask(name, 'put', k, m => { m.set(k, structuredClone(v)); }),
    delete: k => ask(name, 'delete', k, m => { for (const x of [...m.keys()]) if (inRange(k, x)) m.delete(x); }),
    clear: () => ask(name, 'clear', null, m => m.clear()),
  });
  const run = async () => {
    for (let i = 0; i < t.ops.length && !t.dead; i++) { await new Promise(r => setImmediate(r)); try { t.ops[i](); } catch (e) { t.error = e; t.abort(); } }
    if (t.dead) return t.onabort && t.onabort();
    if (hooks.beforeCommit) await hooks.beforeCommit(t);
    t.oncomplete && t.oncomplete();
  };
  setImmediate(run);
  return t;
}
const LS = new Map();
globalThis.localStorage = { get length() { return LS.size; }, key: i => [...LS.keys()][i] ?? null, getItem: k => (LS.has(k) ? LS.get(k) : null), setItem: (k, v) => { LS.set(k, String(v)); }, removeItem: k => { LS.delete(k); } };
globalThis.indexedDB = { open: openDb };
globalThis.IDBKeyRange = { bound: (lo, hi) => ({ lo, hi }) };
const heard = new Set();
globalThis.window = { addEventListener: (k, f) => { if (k === 'storage') heard.add(f); }, removeEventListener() {} };
globalThis.__GS_DATA_V__ = 1;
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
const hear = (key, newValue) => { for (const f of heard) f({ key, newValue }); };

let W, I, R, S, lock;
before(async () => {
  lock = await import('../src/shared/lock.js'); await lock.start();
  W = await import('../src/students/write.js'); I = await import('../src/students/incoming.js');
  R = await import('../src/students/workrows.js'); S = await import('../src/students/index.js');
});
after(() => lock.stop());

const A = 'gs.b.a', B = 'gs.b.b', C = 'gs.b.c', ADA = 'Ada Madeup', HAL = 'Hal Madeup';
const pen = { 'p.pdf': { 0: [{ t: 'pen', pts: Array.from({ length: 50 }, (_, i) => [i, i]) }] } };
const rec = (t, n, f = pen) => ({ t, cls: 'c1', setup: { mode: 'points', outOf: 20 }, s: { [ADA]: { f, h: {}, g: { rubric: [], points: String(n), comment: 'Clear' } }, [HAL]: { f: { 'p.pdf': { 0: [] } }, h: {}, g: { rubric: [], points: '', comment: '' } } } });
beforeEach(() => {
  LS.clear(); LS.set('gs.dataV', '1'); for (const k of Object.keys(hooks)) delete hooks[k];
  DB.clear();
  DB.set(KEEP, new Map(['papers', 'work', 'meta', 'edits'].map(s => [s, new Map()])));
  DB.set('grading-studio-added', new Map([['files', new Map()]])); DB.set('grading-studio-examples', new Map([['ex', new Map()], ['pix', new Map()]]));
  for (const [id, d] of [[A, rec(100, 11)], [B, rec(300, 12)], [C, rec(200, 13)]]) { DB.get(KEEP).get('work').set(id, d); DB.get(KEEP).get('meta').set(id, { id, t: d.t, n: 2 }); }
  hear(null, null);   // everything cleared in another window: nothing from the test before counts
});
const kept = async () => new Map(await S.meta.entries());
const rows = async () => R.workRows(await kept());
const pts = async () => Object.fromEntries((await rows()).map(([id, d]) => [id, d.s[ADA].g.points]));
const asked = () => reads.filter(r => r[0] === 'work' && (r[1] === 'get' || r[1] === 'getAll')).map(r => (r[1] === 'getAll' ? 'ALL' : r[2]));

test('the rows come newest first with everything but the strokes, and a second read asks the database for none of them', async () => {
  const got = await rows();
  assert.deepEqual(got.map(([id]) => id), [B, C, A]);
  const [, d] = got[0], was = rec(300, 12);
  assert.deepEqual({ ...d, s: null }, { ...was, s: null });
  assert.deepEqual(d.s[ADA].g, was.s[ADA].g);
  const drawn = f => Object.values(f).some(pg => Object.values(pg).some(a => a.length));
  assert.equal(drawn(d.s[ADA].f), true, 'a marked paper still says so');
  assert.equal(drawn(d.s[HAL].f), false, 'and an unmarked one');
  assert.ok(JSON.stringify(d).length < JSON.stringify(was).length / 2, 'the strokes are not held');
  reads.length = 0;
  assert.deepEqual(await rows(), got);
  assert.deepEqual(asked(), []);
});

test('a save here re-reads that one download, and the new score is there', async () => {
  await rows(); reads.length = 0;
  await W.saveWork(A, d => { d.s[ADA].g.points = '19'; });
  LS.delete(A);   // the quick copy is not what makes it right
  reads.length = 0;
  assert.deepEqual(await pts(), { [A]: '19', [B]: '12', [C]: '13' });
  assert.deepEqual(asked(), [A]);
  // the same again with the clock standing still
  const now = Date.now; Date.now = () => 5e12;
  try { for (const v of ['7', '8']) { await W.saveWork(A, d => { d.s[ADA].g.points = v; }); LS.delete(A); assert.equal((await pts())[A], v); } } finally { Date.now = now; }
});

test('the quick copy counts when it is the newer one, and stops counting when it is not', async () => {
  await rows();
  LS.set(A, JSON.stringify(rec(900, 5))); assert.equal((await pts())[A], '5');
  LS.set(A, JSON.stringify(rec(901, 6))); assert.equal((await pts())[A], '6');
  LS.set(A, JSON.stringify(rec(50, 1))); assert.equal((await pts())[A], '11');
  LS.set('gs.b.quick', JSON.stringify(rec(5, 3))); assert.equal((await pts())['gs.b.quick'], '3');
  LS.delete('gs.b.quick'); assert.equal('gs.b.quick' in await pts(), false);
});

test('a save in another window shows, by its stamp alone, even before that window is heard', async () => {
  await rows();
  DB.get(KEEP).get('work').set(B, rec(310, 18)); LS.set('gsc.saved.' + B, 'other:310');
  reads.length = 0;
  assert.equal((await pts())[B], '18'); assert.deepEqual(asked(), [B]);
  DB.get(KEEP).get('work').set(B, rec(310, 17)); LS.set('gsc.saved.' + B, 'other:310:full');
  assert.equal((await pts())[B], '17');
  // a window that could not leave a stamp (a full store) is still heard by the time in the download's own line
  DB.get(KEEP).get('work').set(B, rec(320, 16)); DB.get(KEEP).get('meta').set(B, { id: B, t: 320, n: 2 });
  assert.equal((await pts())[B], '16');
});

test('work a sync brings in shows, and so does a download it takes away', async () => {
  await rows();
  await I.takeWork(C, rec(250, 20), 'sync'); assert.deepEqual(await pts(), { [A]: '11', [B]: '12', [C]: '20' });
  await W.dropDownload(C, 'sync'); assert.deepEqual(await pts(), { [A]: '11', [B]: '12' });
  // brought in again as it was
  DB.get(KEEP).get('work').set(C, rec(200, 9)); assert.equal((await pts())[C], '9');
});

test('a synced row that is taken back again is not kept', async () => {
  let step = 0, mid;
  hooks.beforeCommit = async t => {
    if (!t.ops.length || !reads.some(r => r[1] === 'put' && r[2] === A)) return;
    if (step++) return;
    LS.set(A, JSON.stringify(rec(101, 14)));   // a closing window saves just as the sync's copy goes in, and the book reads
    mid = new Map(await rows());
  };
  reads.length = 0;
  await assert.rejects(I.takeWork(A, rec(9999, 1), 'sync'), e => e.status === 412);
  delete hooks.beforeCommit; assert.equal(mid.get(A).t, 9999, 'the book was read in between');
  assert.equal((await pts())[A], '14');
  LS.delete(A); assert.equal((await pts())[A], '11');
});

test('work put back from an earlier copy, and everything replaced or removed, shows', async () => {
  await rows();
  await W.restoreWork(B, rec(5, 2)); assert.equal((await pts())[B], '2');
  DB.get(KEEP).get('work').set(A, rec(100, 15)); LS.set('gsc.over', 'x:done'); assert.equal((await pts())[A], '15');
  LS.delete('gsc.over');
  DB.get(KEEP).get('work').set(A, rec(100, 16)); hear(null, null); assert.equal((await pts())[A], '16');
});

test('a read that fails is an error, is not kept, and the next one reads again', async () => {
  hooks.fail = (store, k) => store === 'work' && k === B;
  await assert.rejects(rows());
  await assert.rejects(rows());
  delete hooks.fail;
  assert.deepEqual(await pts(), { [A]: '11', [B]: '12', [C]: '13' });
});

test('a save while the rows are being read is not lost', async () => {
  const k = await kept(), first = R.workRows(k);
  await W.saveWork(A, d => { d.s[ADA].g.points = '4'; });
  await first; LS.delete(A);
  assert.equal((await pts())[A], '4');
});
