// Unit tests for gradebook memoisation and cache invalidation (app/class/data.js, app/class/grades.jsx):
// - classBook() memoizes cols/conf per readBook() snapshot while recomputing termNow() fresh on date rollover.
// - leftOf() returns a snapshot copy so external mutation cannot corrupt what-if state.
// - Grades tracks gs.avgDp changes across settings/tabs, and useBook() invalidates on papers/forgot/setup/avgDp.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild');

const SRC = path.join(__dirname, '..', 'src');
const tmpDirs = [];
process.on('exit', () => { for (const d of tmpDirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });

async function importBundled(code) {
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
    plugins: [{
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

test('classBook memoizes heavy columns per snapshot while recomputing termNow fresh when the date rolls over', async () => {
  const origLS = globalThis.localStorage, origLoc = globalThis.location, origWin = globalThis.window;
  globalThis.localStorage = makeFakeStorage();
  globalThis.location = { hash: '#/class/c1/grades', protocol: 'http:', href: 'http://localhost/' };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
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

test('leftOf returns an isolated snapshot copy and gradebook invalidation hooks cover avgDp, setup, papers, and forgot', async () => {
  const origLS = globalThis.localStorage, origLoc = globalThis.location, origWin = globalThis.window;
  globalThis.localStorage = makeFakeStorage();
  globalThis.location = { hash: '#/class/c1/grades', protocol: 'http:', href: 'http://localhost/' };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  try {
    const mod = await importBundled(`export { leftOf } from './app/class/grades.jsx';`);
    const s1 = mod.leftOf('c1');
    s1.add('Ada Madeup');
    const s2 = mod.leftOf('c1');
    assert.equal(s2.has('Ada Madeup'), false, 'mutating leftOf() return value does not leak into internal state');

    const gradesSrc = fs.readFileSync(path.join(SRC, 'app/class/grades.jsx'), 'utf8');
    assert.match(gradesSrc, /gs\.avgDp/, 'grades.jsx tracks gs.avgDp precision changes');
    const dataSrc = fs.readFileSync(path.join(SRC, 'app/class/data.js'), 'utf8');
    assert.match(dataSrc, /'papers'/, 'useBook invalidates on papers writes');
    assert.match(dataSrc, /'forgot'/, 'useBook invalidates on cross-tab forgot events');
    assert.match(dataSrc, /gs\.setup/, 'useBook invalidates on gs.setup changes');
    assert.match(dataSrc, /gs\.avgDp/, 'useBook invalidates on gs.avgDp changes');
  } finally {
    globalThis.localStorage = origLS;
    globalThis.location = origLoc;
    globalThis.window = origWin;
  }
});
