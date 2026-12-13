// Synthetic work only. Exercise both copies of a grade and the actual backup,
// restore and exit paths in a new, discarded browser context for every test.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../../test/helpers/chrome');
const { plant } = require('../../../test/helpers/app');
const { gradingSeed, serveBuild } = require('../../../test/helpers/steady');

let browser, srv;
before(async () => { srv = await serveBuild({}); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

async function fixture(t, { quick = false } = {}) {
  const ctx = await browser.createBrowserContext();
  t.after(() => ctx.close());
  const p = await ctx.newPage();
  await p.goto(srv.url + 'blank');
  const seed = gradingSeed();
  for (const id of ['gs.b.n1', 'gs.b.n2']) {
    const w = JSON.parse(seed.ls[id]);
    w.t += 1000; Object.values(w.s)[0].g.comment = 'Latest feedback';
    seed.idb['grading-studio-keep'].stores.work.push([id, w]);
    if (!quick) delete seed.ls[id];
  }
  await plant(p, seed);
  await p.goto(srv.url + 'next/proof.html');
  await p.waitForFunction(() => window.__next?.write);
  await p.evaluate(async () => {
    await window.__next.start();
    window.refuses = async fn => { try { await fn(); } catch { return true; } return false; };
    // An asynchronous IndexedDB open failure on a database that DOES
    // exist. No fake "missing" return values, no actual version change.
    window.fault = async fn => {
      const open = IDBFactory.prototype.open;
      let hit = false;
      IDBFactory.prototype.open = function (name) {
        if (!hit && name === 'grading-studio-keep') { hit = true; return open.call(this, name, 1); }
        return open.apply(this, arguments);
      };
      try { return (await refuses(fn)) && hit; } finally { IDBFactory.prototype.open = open; }
    };
  });
  return p;
}

test('a failed replacement leaves the download index and every existing piece intact', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const id = 'gs.b.n1', part = id + '|0|0', path = 'sample.txt', { papers } = __next.students;
    const original = { id, entries: [{ path, parts: 1, size: 3, data: null }] };
    await papers.put(original, id);
    await papers.put(new Uint8Array([1, 2, 3]), part);
    const replace = data => __next.write.takePapers(id, { id, entries: [{ path, data }] }, 'take');
    const put = IDBObjectStore.prototype.put;
    let attempts = 0, pieces = 0;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'papers' && key === part) pieces++;
      if (this.name === 'papers' && key === id) {
        attempts++;
        throw new DOMException('No more room', 'QuotaExceededError');
      }
      return put.apply(this, arguments);
    };
    // A tiny view of a large buffer takes the real split-file path.
    const big = new Uint8Array(new ArrayBuffer(100000001), 0, 4);
    big.set([4, 5, 6, 7]);
    try {
      for (const data of [new Uint8Array([4, 5]), big]) {
        if (!await refuses(() => replace(data))) return false;
        if (JSON.stringify(await papers.get(id)) !== JSON.stringify(original)) return false;
        if (String(await papers.get(part)) !== '1,2,3') return false;
      }
    } finally { IDBObjectStore.prototype.put = put; }
    await replace(big);
    const split = String(await papers.get(part));
    await replace(new Uint8Array([8, 9]));
    return { attempts, pieces, split, compact: String((await papers.get(id)).entries[0].data), cleaned: await papers.get(part) === undefined };
  });
  assert.deepEqual(result, { attempts: 2, pieces: 1, split: '4,5,6,7', compact: '8,9', cleaned: true });
});

test('a failed library read or invalid record never resets the classes, a good retry adds the class', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const raw = localStorage.getItem('gs.lib'), get = Storage.prototype.getItem;
    const add = () => __next.write.saveLibrary(l => l.classes.push({ id: 'c3', name: 'New', names: [], units: [] }));
    Storage.prototype.getItem = function (k) {
      if (k === 'gs.lib') throw new DOMException('Synthetic failure', 'UnknownError');
      return get.apply(this, arguments);
    };
    let stopped;
    try { stopped = await refuses(add); } finally { Storage.prototype.getItem = get; }
    const same = raw === localStorage.getItem('gs.lib');
    for (const bad of ['{', 'null', '[]', '{"other":true}', '{"classes":{}}']) {
      localStorage.setItem('gs.lib', bad);
      if (!(await refuses(add)) || localStorage.getItem('gs.lib') !== bad) return false;
    }
    localStorage.setItem('gs.lib', raw);
    await add();
    const v = JSON.parse(localStorage.getItem('gs.lib'));
    const scores = v.classes.flatMap(c => c.units.flatMap(u => u.items.flatMap(i => Object.values(i.typed?.s || {})))).filter(x => x.v != null);
    return { stopped, same, classes: v.classes.length, scores: scores.length };
  });
  assert.deepEqual(result, { stopped: true, same: true, classes: 3, scores: 17 });
});

test('a stale quick copy cannot replace newer feedback when reading the full copy fails', async t => {
  const p = await fixture(t, { quick: true });
  const result = await p.evaluate(async () => {
    const id = 'gs.b.n1', before = localStorage.getItem(id), full = __next.students.work;
    const edit = () => __next.write.saveWork(id, d => { Object.values(d.s)[1].g.comment = 'Unrelated edit'; });
    const stopped = await fault(edit), same = before === localStorage.getItem(id);
    const comment = w => Object.values(w.s)[0].g.comment;
    const original = comment(await full.get(id));
    const { full: ok } = await edit(), w = await full.get(id);
    return { stopped, same, original, ok, latest: comment(w), other: Object.values(w.s)[1].g.comment };
  });
  assert.deepEqual(result, { stopped: true, same: true, original: 'Latest feedback', ok: true, latest: 'Latest feedback', other: 'Unrelated edit' });
});

test('a failed work read cannot make a safety copy or finish a take-home file', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const S = await __next.safety(), T = await __next.saving().take();
    localStorage.setItem('gs.lastBackup', '123');
    let closed = false;
    const sink = { write: async () => {}, close: async () => { closed = true; } };
    const blocked = await fault(() => S.snapshot('Test'));
    const exportBlocked = await fault(() => T.makeTakeHome(sink, 'synthetic test'));
    const first = await __next.students.work.entries();
    return { blocked, exportBlocked, closed, backup: localStorage.getItem('gs.lastBackup'), copies: (await S.snapshots()).length, count: first.length };
  });
  assert.deepEqual(result, { blocked: true, exportBlocked: true, closed: false, backup: '123', copies: 0, count: 2 });
});

test('a graded row without its student records cannot be backed up as complete', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const S = await __next.safety(), T = await __next.saving().take();
    const work = __next.students.work, id = 'gs.b.n1', good = await work.get(id);
    localStorage.setItem('gs.lastBackup', '123');
    const blocked = [];
    let closed = false;
    const sink = { write: async () => {}, close: async () => { closed = true; } };
    for (const bad of [null, {}]) {
      if (bad) await work.put(bad, id); else await work.del(id);
      blocked.push(await refuses(() => S.snapshot('Test')), await refuses(() => T.makeTakeHome(sink, 'synthetic test')));
    }
    await work.put(good, id);
    await S.snapshot('Retry');
    return { blocked, closed, backup: localStorage.getItem('gs.lastBackup'), copies: (await S.snapshots()).length };
  });
  assert.deepEqual(result, { blocked: [true, true, true, true], closed: false, backup: '123', copies: 1 });
});

test('the backup date advances only for a complete file that can be read back', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const T = await __next.saving().take(), pass = 'test copy only', chunks = [];
    localStorage.setItem('gs.lastBackup', '123');
    const sink = { write: async b => chunks.push(b.slice()), close: async () => {}, file: async () => new Blob(chunks).slice(0, -1) };
    const truncated = await refuses(() => T.makeTakeHome(sink, pass)), afterFailure = localStorage.getItem('gs.lastBackup');
    chunks.length = 0;
    sink.file = async () => new Blob(chunks);
    await T.makeTakeHome(sink, pass);
    const { B } = await T.readTakeHome(await sink.file(), pass);
    return { truncated, afterFailure, advanced: +localStorage.getItem('gs.lastBackup') > 123, rows: Object.keys(B.work).length, comment: Object.values(B.work['gs.b.n1'].s)[0].g.comment };
  });
  assert.deepEqual(result, { truncated: true, afterFailure: '123', advanced: true, rows: 2, comment: 'Latest feedback' });
});

test('a typed grade saved after archiving blocks year changes and an outdated removal confirmation', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const S = __next.saving(), Y = await S.year(), T = await S.take(), R = await S.remove();
    const h = await (await navigator.storage.getDirectory()).getFileHandle('test.gswork', { create: true });
    T.useSink(h);
    const made = await Y.yearArchive('2026', 'test only', 'Archive'), opened = await Y.yearOpen(await h.getFile(), 'test only');
    const before = await R.removeInfo();
    await __next.write.saveLibrary(l => {
      const c = l.classes[0], card = c.units.flatMap(u => u.items).find(it => it.id === 'i4');
      card.typed.s[c.names[0]] = { v: 19, t: Date.now() + 5 };
    });
    const saved = localStorage.getItem('gs.lib'), current = await R.removeInfo();
    const stale = async fn => { try { await fn(); } catch (e) { return e.changed === true; } return false; };
    const remove = await stale(() => R.removeHere(before.stamp));
    const start = await stale(() => Y.yearStart({ from: '2026', to: '2027', file: made.name }, made.stamp));
    const replace = await stale(() => Y.yearReplace(opened, { name: '2026', file: made.name }, made.stamp));
    return { remove, start, replace, changed: current.changed, intact: saved === localStorage.getItem('gs.lib'), rows: (await __next.students.work.entries()).length };
  });
  assert.deepEqual(result, { remove: true, start: true, replace: true, changed: true, intact: true, rows: 2 });
});

test('a missing slice cannot be put back over newer work, and an older complete copy still opens', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const S = await __next.safety(), { safetyData, work } = __next.students;
    const { id } = await S.snapshot('Test'), old = await safetyData.get(id);
    const count = old.slices;
    delete old.slices; await safetyData.put(old, id);
    const legacyRows = (await S.readCopy(id)).stores['grading-studio-keep/work'].k.length;
    const last = id + '|' + (count - 1);
    await safetyData.del(last);
    await safetyData.put({ ...old, slices: count }, id);
    const before = await work.entries(), lib = localStorage.getItem('gs.lib');
    const blocked = await refuses(() => S.putBack(id));
    return { blocked, legacyRows, intact: JSON.stringify(before) === JSON.stringify(await work.entries()) && localStorage.getItem('gs.lib') === lib };
  });
  assert.deepEqual(result, { blocked: true, legacyRows: 2, intact: true });
});

test('restore preflights every database and rolls back a synchronous failure after clear', async t => {
  const p = await fixture(t);
  const result = await p.evaluate(async () => {
    const S = await __next.safety(), { work, meta, added } = __next.students;
    await added.put({ data: new Uint8Array([1]) }, 'gs.b.n1|test');
    const snap = await S.snapshot('Before'), rec = await S.readCopy(snap.id);
    await added.put({ data: new Uint8Array([2]) }, 'gs.b.n1|test');
    await __next.write.saveLibrary(l => { l.classes[0].name = 'Later class'; });
    await __next.write.saveWork('gs.b.n1', w => { Object.values(w.s)[0].g.comment = 'Later feedback'; });
    const read = async () => JSON.stringify([localStorage.getItem('gs.lib'), localStorage.getItem('gs.b.n1'), await work.entries(), await meta.entries(), await added.entries()]);
    const before = await read(), open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (db) {
      if (db === 'grading-studio-added') throw new DOMException('Synthetic failure', 'UnknownError');
      return open.apply(this, arguments);
    };
    let failedOpen, failedPut;
    try { failedOpen = await refuses(() => S.putBackData(rec)); } finally { IDBFactory.prototype.open = open; }
    const same = before === await read(), put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      if (this.name === 'meta' && this.transaction.db.name === 'grading-studio-keep') throw new DOMException('Synthetic failure', 'QuotaExceededError');
      return put.apply(this, arguments);
    };
    try { failedPut = await refuses(() => S.putBack(snap.id)); } finally { IDBObjectStore.prototype.put = put; }
    return { failedOpen, same, failedPut, rolledBack: before === await read(), undo: (await S.snapshots()).length };
  });
  assert.deepEqual(result, { failedOpen: true, same: true, failedPut: true, rolledBack: true, undo: 2 });
});
