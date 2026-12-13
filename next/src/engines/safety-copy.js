// MADE BY next/build.js FROM src/safety-copy.js. Do not edit.
// The two apps put back each other's safety copies. Keep their reader and writer together.
function makeSafetyCopies({ APP_VERSION, version, live, openOld = openSavedDatabase }) {
  const SAFETY_DB = 'grading-studio-safety', SNAP_KEEP = 3, KEEP_DB = 'grading-studio-keep', SLICE_MAX = 32e6;
  // What a safety copy holds, besides every gs.* key in localStorage. Papers stay out: they're large and never change.
  const STORES = [[KEEP_DB, 'work'], [KEEP_DB, 'meta'], [KEEP_DB, 'edits'], ['grading-studio-added', 'files'], ['grading-studio-examples', 'ex'], ['grading-studio-examples', 'pix']];   // examples' pictures are small, and a copy put back needs them
  const lsKeys = pre => { const o = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(pre)) o.push(k); } return o; };
  const readAll = (db, name) => new Promise((res, rej) => {
    const tx = db.transaction(name), o = tx.objectStore(name), a = o.getAll(), b = o.getAllKeys();
    tx.oncomplete = () => res({ k: b.result, v: a.result }); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  });
  const keysOf = (db, name) => new Promise((res, rej) => { const q = db.transaction(name).objectStore(name).getAllKeys(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const writeAll = (db, name, fn) => new Promise((res, rej) => {
    const tx = db.transaction(name, 'readwrite');
    tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    try { fn(tx.objectStore(name)); } catch (e) { tx.abort(); rej(e); }
  });
  async function withDb(name, fn) { const db = await openOld(name); if (!db) return null; try { return await fn(db); } finally { db.close(); } }
  const safetyDb = () => new Promise((res, rej) => {
    const r = indexedDB.open(SAFETY_DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('data'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });

  /* safety copies */
  // A browser refuses one record over about 130 MB, so a copy is kept as records in the data store: "id" holds localStorage, and "id|0", "id|1"... hold slices
  // of the stores, { where, k, v }, of at most SLICE_MAX. A larger file gets a slice to itself, which fits since the app saved it as one record.
  const sizeOf = v => !v || typeof v !== 'object' ? (typeof v === 'string' ? v.length * 2 : 8) : ArrayBuffer.isView(v) ? v.buffer.byteLength : v instanceof ArrayBuffer ? v.byteLength : Object.values(v).reduce((n, x) => n + sizeOf(x), 16);   // a view is stored with its whole buffer
  function sliced(stores) {
    const out = [];
    for (const [where, s] of Object.entries(stores)) {
      let p = null, n = 0;
      s.k.forEach((k, i) => {
        const z = sizeOf(s.v[i]);
        if (!p || n + z > SLICE_MAX) { out.push(p = { where, k: [], v: [] }); n = 0; }
        p.k.push(k); p.v.push(s.v[i]); n += z;
      });
    }
    return out;
  }
  const slicesOf = id => IDBKeyRange.bound(id + '|', id + '|\uffff');
  // Everything in one transaction, so a closed tab or a full disk leaves no part of a copy behind.
  const inCopies = (db, fn) => new Promise((res, rej) => {
    const tx = db.transaction(['meta', 'data'], 'readwrite');
    tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    try { fn(tx.objectStore('meta'), tx.objectStore('data')); } catch (e) { rej(e); try { tx.abort(); } catch {} }
  });
  const dropCopy = (meta, data, id) => { meta.delete(id); data.delete(id); data.delete(slicesOf(id)); };
  const valid = ok => { if (!ok) throw new Error('Incomplete safety copy'); };
  const record = v => v && typeof v === 'object' && !Array.isArray(v);
  const places = new Set(STORES.map(([db, name]) => db + '/' + name));
  function checkStore(where, s) {
    valid(places.has(where) && s && Array.isArray(s.k) && Array.isArray(s.v) && s.k.length === s.v.length);
  }
  function checkCopy({ ls, stores }) {
    valid(record(ls) && record(stores));
    for (const [k, raw] of Object.entries(ls)) {
      valid(k.startsWith('gs.') && typeof raw === 'string');
      if (k === 'gs.lib') valid(Array.isArray(JSON.parse(raw)?.classes));
      if (k.startsWith('gs.b.') || k === 'gs.tomb') valid(record(JSON.parse(raw)));
    }
    for (const [where, s] of Object.entries(stores)) {
      checkStore(where, s);
      valid(new Set(s.k).size === s.k.length);
    }
    // Old copies have no slice count. A graded row without either copy of
    // its actual marks is not a valid instruction to erase those marks.
    const work = stores[KEEP_DB + '/work'], meta = stores[KEEP_DB + '/meta'];
    const full = new Map(work?.k.map((id, i) => [id, work.v[i]]));
    if (work) for (const v of work.v) valid(record(v));
    if (meta) meta.k.forEach((id, i) => {
      const m = meta.v[i];
      valid(record(m));
      if (m.scored || m.marked || m.partial || m.fb) {
        const a = ls[id] && JSON.parse(ls[id]), b = full.get(id);
        const newest = !a || (b?.t || 0) > (a.t || 0) ? b : a;
        valid(record(newest?.s));
      }
    });
  }
  function readLocal() {
    const ls = {};
    for (const k of lsKeys('gs.')) { const v = localStorage.getItem(k); valid(v != null); ls[k] = v; }
    return ls;
  }
  // o.state: this copy is for an update, and how that went: running, done, failed or stopped. o.replace: the id of the copy this one takes the place of.
  async function snapshot(why, toV = version(), o = {}) {
    const ls = readLocal();
    const stores = {};
    for (const [dbName, name] of STORES) await withDb(dbName, async db => { if (db.objectStoreNames.contains(name)) stores[dbName + '/' + name] = await readAll(db, name); });
    if (!Object.keys(ls).length && !Object.values(stores).some(s => s.k.length)) return null;   // a brand-new browser has nothing to keep
    checkCopy({ ls, stores });
    const t = Date.now(), id = t + '-' + Math.random().toString(36).slice(2, 6), m = { id, t, why, app: APP_VERSION, fromV: version(), toV, ...(o.state ? { state: o.state } : {}) };
    const db = await safetyDb();
    try {
      if (o.state) live();
      await inCopies(db, (meta, data) => {
        // Optional header only. Old versions read ls as before and Forget
        // leaves an empty slice in its place, keeping the count valid.
        const slices = sliced(stores);
        data.put({ ls, slices: slices.length }, id); slices.forEach((p, i) => data.put(p, id + '|' + i)); meta.put(m, id);
        if (o.replace) dropCopy(meta, data, o.replace);
      });
      const old = (await readAll(db, 'meta')).v.sort((a, b) => b.t - a.t).slice(SNAP_KEEP);
      if (old.length) await inCopies(db, (meta, data) => { for (const c of old) dropCopy(meta, data, c.id); });
    } finally { db.close(); }
    return m;
  }
  const snapshots = () => withDb(SAFETY_DB, async db => db.objectStoreNames.contains('meta') ? (await readAll(db, 'meta')).v.sort((a, b) => b.t - a.t) : []).then(l => l || []);
  const readCopy = id => withDb(SAFETY_DB, db => new Promise((res, rej) => {
    const tx = db.transaction('data'), o = tx.objectStore('data'), a = o.get(id), b = o.getAll(slicesOf(id)), keys = o.getAllKeys(slicesOf(id));
    tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    tx.oncomplete = () => {
      if (!a.result) return res(null);
      try {
        const stores = {}, ids = new Set(keys.result), n = b.result.length;
        if ('slices' in a.result) valid(a.result.slices === n);
        for (let i = 0; i < n; i++) {
          valid(ids.has(id + '|' + i));
          const p = b.result[i]; checkStore(p.where, p);
          const s = stores[p.where] ||= { k: [], v: [] };
          s.k = s.k.concat(p.k); s.v = s.v.concat(p.v);
        }
        const rec = { ls: a.result.ls, stores };
        checkCopy(rec); res(rec);
      } catch (e) { rej(e); }
    };
  }));
  const markCopy = (id, state) => withDb(SAFETY_DB, async db => { const all = await readAll(db, 'meta'), c = all.v.find(x => x.id === id); if (c) await writeAll(db, 'meta', o => o.put({ ...c, state }, id)); }).catch(e => console.error(e));
  // Everything a safety copy holds goes back exactly as it was, and anything added since goes, even from a store that didn't exist yet.
  // Papers aren't in a copy and stay, so a download opened since keeps its row, with no marks. That way Forget can still reach it and an undo finds its papers.
  async function putBackData(rec) {
    checkCopy(rec);
    const before = readLocal(), opened = [], pending = [], applied = [];
    const local = ls => {
      for (const k of lsKeys('gs.')) if (!(k in ls)) localStorage.removeItem(k);
      // Shrink existing records first so an otherwise fitting restore can succeed.
      const changes = Object.entries(ls).filter(([k, v]) => localStorage.getItem(k) !== v);
      const growth = ([k, v]) => v.length - (localStorage.getItem(k) || '').length;
      for (const [k, v] of changes.sort((a, b) => growth(a) - growth(b))) localStorage.setItem(k, v);
    };
    try {
      // Open every target before clearing anything. A brand-new browser can
      // need stores it hasn't written to yet. Never upgrade an older database.
      for (const dbName of new Set(STORES.map(([d]) => d))) {
        const names = STORES.filter(([d]) => d === dbName).map(([, n]) => n);
        const wanted = n => rec.stores[dbName + '/' + n];
        let db = await openOld(dbName);
        if (!db && names.some(n => wanted(n)?.k.length)) {
          db = await new Promise((res, rej) => {
            const r = indexedDB.open(dbName, dbName === KEEP_DB ? 2 : 1);
            r.onupgradeneeded = e => {
              if (e.oldVersion) { r.transaction.abort(); return; }
              for (const n of names) r.result.createObjectStore(n);
              if (dbName === KEEP_DB) r.result.createObjectStore('papers');
            };
            r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
          });
        }
        if (!db) continue;
        opened.push(db);
        const rows = {}, old = {};
        for (const n of names) {
          const s = wanted(n);
          if (!db.objectStoreNames.contains(n)) { valid(!s?.k.length); continue; }
          rows[n] = { k: s ? [...s.k] : [], v: s ? [...s.v] : [] };
          // The grading database is committed last, as ONE transaction.
          // Keep the other databases' originals in case that commit fails.
          if (dbName !== KEEP_DB || n === 'meta') old[n] = await readAll(db, n);
        }
        if (rows.meta && db.objectStoreNames.contains('papers')) {
          const papers = new Set((await keysOf(db, 'papers')).filter(k => !String(k).includes('|')));
          const now = rows.meta, was = old.meta;
          now.k.forEach((k, i) => { if (now.v[i].papers && !papers.has(k)) now.v[i] = { ...now.v[i], papers: false }; });
          for (const k of papers) if (!now.k.includes(k)) {
            const m = { ...(was.v[was.k.indexOf(k)] || { id: k, name: 'A download', n: 0, t: Date.now() }), scored: 0, papers: true };
            for (const field of ['marked', 'partial', 'fb', 'sent', 'sentT', 'ret', 'back']) delete m[field];
            now.k.push(k); now.v.push(m);
          }
        }
        if (Object.keys(rows).length) pending.unshift({ db, rows, old });
      }
      try {
        local(rec.ls);
        for (const entry of pending) { await replaceStores(entry.db, entry.rows); applied.push(entry); }
      } catch (e) {
        try { local(before); } catch (err) { console.error(err); }
        for (const { db, old } of applied.reverse()) {
          try { await replaceStores(db, old); } catch (err) { console.error(err); }
        }
        throw e;   // the safety copy made before this operation also remains available
      }
    } finally { for (const db of opened) db.close(); }
  }
  function replaceStores(db, rows) {
    return new Promise((res, rej) => {
      const tx = db.transaction(Object.keys(rows), 'readwrite');
      tx.oncomplete = res; tx.onabort = () => rej(tx.error || new Error('Restore aborted'));
      try {
        for (const [n, s] of Object.entries(rows)) {
          const o = tx.objectStore(n); o.clear();
          s.k.forEach((k, i) => o.put(s.v[i], k));
        }
      } catch (e) { tx.abort(); rej(e); }
    });
  }
  // The button on the start screen. How things are now is kept first, so a wrong click can be undone too.
  async function putBack(id) {
    const rec = await readCopy(id);
    if (!rec) throw new Error('That safety copy is gone');
    await snapshot('Before putting back an earlier safety copy', version());
    await putBackData(rec);
  }
  // Forget means gone, so a forgotten download comes out of every safety copy too, and Put back can't bring it back.
  const forget = id => withDb(SAFETY_DB, db => !db.objectStoreNames.contains('data') ? null : new Promise((res, rej) => {
    const tx = db.transaction('data', 'readwrite'), c = tx.objectStore('data').openCursor(), mine = k => k === id || String(k).startsWith(id + '|');   // late files and Word edits are keyed "id|..."
    tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    c.onsuccess = () => {
      const x = c.result; if (!x) return;
      const r = x.value;
      if (r.ls) {
        for (const k of Object.keys(r.ls)) if (k.includes(id)) delete r.ls[k];
        if (r.ls['gs.batches']) { try { const b = JSON.parse(r.ls['gs.batches']); delete b[id]; r.ls['gs.batches'] = JSON.stringify(b); } catch {} }
        x.update(r);
      } else if (r.k.some(mine)) {   // the rest of a slice stays; a slice that's left empty does no harm
        const on = r.k.map(k => !mine(k));
        x.update({ where: r.where, k: r.k.filter((_, i) => on[i]), v: r.v.filter((_, i) => on[i]) });
      }
      x.continue();
    };
  }));

  return { STORES, lsKeys, withDb, readAll, writeAll, markCopy, snapshot, snapshots, readCopy, putBack, putBackData, forget };
}

// Only our aborted creation means there was no database. All other errors must stop the operation.
function openSavedDatabase(name) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name);
    let absent = false, blocked = false;
    r.onupgradeneeded = () => { absent = true; r.transaction.abort(); };
    r.onsuccess = () => { if (blocked) r.result.close(); else res(r.result); };
    r.onerror = e => { if (absent) { e.preventDefault(); res(null); } else rej(r.error); };
    r.onblocked = () => { blocked = true; rej(new Error('Database blocked: ' + name)); };
  });
}

export { makeSafetyCopies };
