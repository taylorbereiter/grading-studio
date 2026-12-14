// Unit tests for gradebook memoisation, engine state, and cache invalidation (app/class/data.js, app/class/grades.jsx):
// - classBook() memoizes cols/conf per readBook() snapshot while recomputing termNow() fresh on date rollover.
// - classBook() restores engine bk.cls on a cache hit so bkColMax / bkParse on col.d columns see the right class.
// - leftOf() returns a snapshot copy so external mutation cannot corrupt what-if state.
// - useBook() re-reads on papers, gs.setup, gs.avgDp, and cross-tab forgot/setup/avgDp events.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild');

const SRC = path.join(__dirname, '..', 'src');
const tmpDirs = [];
process.on('exit', () => { for (const d of tmpDirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });

async function importBundled(code, extraPlugins = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-gb-'));
  tmpDirs.push(dir);
  const out = path.join(dir, 'mod.mjs');
  await esbuild.build({
    stdin: { contents: code, resolveDir: SRC, loader: 'jsx' },
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    mainFields: ['module', 'main'],
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    loader: { '.json': 'json', '.webp': 'dataurl', '.woff2': 'dataurl' },
    plugins: [...extraPlugins, {
      name: 'test-virtuals',
      setup(b) {
        b.onResolve({ filter: /^pdfjs-worker-text$/ }, () => ({ path: 'pdfjs-worker-text', namespace: 'v' }));
        b.onLoad({ filter: /^pdfjs-worker-text$/, namespace: 'v' }, () => ({ contents: 'export default "";', loader: 'js' }));
        b.onResolve({ filter: /^pdfjs-dist(\/.*)?$/ }, () => ({ path: 'pdfjs-dist', namespace: 'v' }));
        b.onLoad({ filter: /^pdfjs-dist$/, namespace: 'v' }, () => ({ contents: 'export const getDocument = () => {}; export default { getDocument };', loader: 'js' }));
      },
    }],
    define: { __GS_LANGS_JSON__: '"[]"', __GS_DATA_V__: '1', __GS_APP_VERSION__: '"test"', __GS_GCID__: '""', __GS_MOVE__: 'null', __GS_CSS_MAP_JSON__: '"{\\"CSS_ORDER\\":[],\\"LAZY_CSS\\":[],\\"CSS_FILES\\":{},\\"CHUNK_CSS\\":{},\\"PART_CSS\\":{}}"' },
  });
  return import(pathToFileURL(out).href);
}

function makeFakeStorage() {
  const m = new Map();
  return {
    get length() { return m.size; },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: k => { m.delete(String(k)); },
    clear: () => { m.clear(); },
  };
}

function makeFakeWindow() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { let s = listeners.get(type); if (!s) { s = new Set(); listeners.set(type, s); } s.add(fn); },
    removeEventListener(type, fn) { const s = listeners.get(type); if (s) s.delete(fn); },
    dispatch(type, ev) { const s = listeners.get(type); if (s) for (const fn of [...s]) fn(ev); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
}

test('classBook memoizes heavy columns per snapshot while recomputing termNow fresh when the date rolls over', async () => {
  const origLS = globalThis.localStorage, origLoc = globalThis.location, origWin = globalThis.window;
  globalThis.localStorage = makeFakeStorage();
  globalThis.location = { hash: '#/class/c1/grades', protocol: 'http:', href: 'http://localhost/' };
  globalThis.window = makeFakeWindow();
  try {
    const mod = await importBundled(`export { classBook } from './app/class/data.js';`);
    const snap = {
      lib: {
        classes: [{ id: 'c1', name: 'Math', names: ['Ada Madeup'], units: [] }],
        loose: { id: '', units: [] },
        book: {
          terms: [
            { id: 't1', name: 'Term 1', start: '2026-01-01', end: '2026-06-30' },
            { id: 't2', name: 'Term 2', start: '2026-07-01', end: '2026-12-31' },
          ],
        },
      },
      cols: [],
    };
    const RealDate = globalThis.Date;
    let fakeNow = new RealDate('2026-03-15T12:00:00Z').getTime();
    globalThis.Date = class extends RealDate {
      constructor(...a) { super(...(a.length ? a : [fakeNow])); }
      static now() { return fakeNow; }
    };
    try {
      const x1 = mod.classBook(snap, 'c1');
      assert.equal(x1.now, 't1', 'initial term is t1 in March');
      fakeNow = new RealDate('2026-09-15T12:00:00Z').getTime();
      const x2 = mod.classBook(snap, 'c1');
      assert.equal(x2.now, 't2', 'classBook recomputes termNow outside WeakMap cache when date changes');
      assert.equal(x2.cols, x1.cols, 'cached cols reference stays memoized for same snapshot');
    } finally {
      globalThis.Date = RealDate;
    }
  } finally {
    globalThis.localStorage = origLS;
    globalThis.location = origLoc;
    globalThis.window = origWin;
  }
});

test('classBook restores engine bk.cls on a cache hit so bkColMax and bkParse see the right class', async () => {
  const origLS = globalThis.localStorage, origLoc = globalThis.location, origWin = globalThis.window;
  globalThis.localStorage = makeFakeStorage();
  globalThis.location = { hash: '#/class/c1/grades', protocol: 'http:', href: 'http://localhost/' };
  globalThis.window = makeFakeWindow();
  try {
    const mod = await importBundled(`
      export { classBook } from './app/class/data.js';
      export { engine as B } from './students/book.js';
    `);
    const snap = {
      lib: {
        classes: [
          { id: 'c1', name: 'Math', names: ['Ada Madeup'], units: [] },
          { id: 'c2', name: 'Science', names: ['Ben Other'], units: [] },
        ],
        loose: { id: '', units: [] },
        book: { terms: [{ id: 't1', name: 'Term 1', start: '2026-01-01', end: '2026-12-31' }] },
      },
      cols: [
        {
          key: 'd1',
          cls: 'c1',
          name: 'Essay',
          type: 'sum',
          due: '2026-03-10',
          d: { setup: { mode: 'points', outOf: 20 }, s: { 'Ada Madeup': { g: { points: 16 } } } },
        },
      ],
    };
    const x1 = mod.classBook(snap, 'c1');
    assert.equal(x1.cols.length, 1);
    assert.equal(mod.B.bkColMax(x1.cols[0]), 20, 'cache miss sets engine class to c1');

    // Simulate another caller (such as missingByClass) leaving bk.cls on another class.
    mod.B.bkUse({ cls: 'c2' });

    // Cache hit for c1 must restore bk.cls to c1.
    const x2 = mod.classBook(snap, 'c1');
    assert.equal(x2.cols, x1.cols, 'second call hits WeakMap cache');
    assert.equal(mod.B.bkColMax(x2.cols[0]), 20, 'bkColMax resolves c1 column after cache hit');
    assert.deepEqual(mod.B.bkParse('75%', {}, x2.cols[0]), { v: 15, p: 75, st: '' }, 'bkParse resolves percent using c1 column max after cache hit');
  } finally {
    globalThis.localStorage = origLS;
    globalThis.location = origLoc;
    globalThis.window = origWin;
  }
});

test('leftOf returns an isolated snapshot copy and useBook re-reads on papers, setup, avgDp, and cross-tab forgot', async () => {
  const origLS = globalThis.localStorage, origLoc = globalThis.location, origWin = globalThis.window;
  globalThis.localStorage = makeFakeStorage();
  globalThis.location = { hash: '#/class/c1/grades', protocol: 'http:', href: 'http://localhost/' };
  const win = makeFakeWindow();
  globalThis.window = win;
  try {
    const gMod = await importBundled(`export { leftOf } from './app/class/grades.jsx';`);
    const s1 = gMod.leftOf('c1');
    s1.add('Ada Madeup');
    const s2 = gMod.leftOf('c1');
    assert.equal(s2.has('Ada Madeup'), false, 'mutating leftOf() return value does not leak into internal state');

    // Exercise useBook() behaviorally with a lightweight hook/readBook stub so every invalidation trigger is verified.
    const hookPlugin = {
      name: 'stub-useBook-deps',
      setup(b) {
        b.onResolve({ filter: /^preact\/hooks$/ }, () => ({ path: 'preact/hooks', namespace: 'hb' }));
        b.onLoad({ filter: /^preact\/hooks$/, namespace: 'hb' }, () => ({
          contents: `
            export const cleanups = [];
            export function useState(init) { let v = typeof init === 'function' ? init() : init; return [v, next => { v = next; }]; }
            export function useEffect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); }
          `,
          loader: 'js',
        }));
        b.onResolve({ filter: /\.\.\/\.\.\/students\/book\.js$/ }, () => ({ path: 'stub-book', namespace: 'hb' }));
        b.onLoad({ filter: /^stub-book$/, namespace: 'hb' }, () => ({
          contents: `
            export let reads = 0;
            export async function readBook() { reads++; return { lib: { classes: [] }, cols: [] }; }
            export const classCols = () => [];
            export const classIn = () => null;
            export const conf = () => ({ terms: [] });
            export const termNow = () => '';
            export const fullLibrary = () => ({ classes: [] });
            export const engine = { bkUse() {} };
          `,
          loader: 'js',
        }));
      },
    };
    const uMod = await importBundled(`
      export { useBook } from './app/class/data.js';
      export { saved } from './shared/saved.js';
      export { cleanups } from 'preact/hooks';
      export { reads } from '../../students/book.js';
    `, [hookPlugin]);

    uMod.useBook();
    assert.equal(uMod.reads, 1, 'initial mount triggers readBook');

    uMod.saved({ side: 'students', kind: 'papers', id: 'd1' });
    assert.equal(uMod.reads, 2, 'papers save triggers readBook');

    uMod.saved({ side: 'students', kind: 'setting', id: 'gs.setup' });
    assert.equal(uMod.reads, 3, 'gs.setup setting save triggers readBook');

    uMod.saved({ side: 'students', kind: 'setting', id: 'gs.avgDp' });
    assert.equal(uMod.reads, 4, 'gs.avgDp setting save triggers readBook');

    win.dispatch('storage', { key: 'gsc.forgot.d1', newValue: String(Date.now()), storageArea: globalThis.localStorage });
    assert.equal(uMod.reads, 5, 'cross-tab forgot event triggers readBook');

    win.dispatch('storage', { key: 'gs.setup', newValue: '{}', storageArea: globalThis.localStorage });
    assert.equal(uMod.reads, 6, 'cross-tab gs.setup storage event triggers readBook');

    win.dispatch('storage', { key: 'gs.avgDp', newValue: '1', storageArea: globalThis.localStorage });
    assert.equal(uMod.reads, 7, 'cross-tab gs.avgDp storage event triggers readBook');

    for (const c of uMod.cleanups) c();
  } finally {
    globalThis.localStorage = origLS;
    globalThis.location = origLoc;
    globalThis.window = origWin;
  }
});
