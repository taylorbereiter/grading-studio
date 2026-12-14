// Behavioral tests for Home counts engine split (students/home-counts.js, students/home-next.js, students/todo-auto.js):
// - home-counts attendance totals match engines/gbook.js attRec/attDayCount across taken, off, absent, late, excused, and disabled cases.
// - home-next does not load gcore/gbook when there is no recent finished rubric set, dynamically loads gcore/gbook when one exists, and never loads ginsight/gdraw.
// - engines/gbook.js pastScore matches engines/ginsight.js pastScore across rubric, points, sheet, typed percent, missing, and excused cases.
// - todo-auto skips loading students/book.js when no class has a roster yet.
// - dist/meta.json proves home-counts does not statically import gbook, and home-next has no static or direct dynamic import reaching ginsight/gdraw.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..', 'src');
const tmpDirs = [];
process.on('exit', () => { for (const d of tmpDirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });

async function importBundled(code, extraPlugins = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hc-'));
  tmpDirs.push(dir);
  const out = path.join(dir, 'mod.mjs');
  await esbuild.build({
    stdin: { contents: code, resolveDir: SRC, loader: 'js' },
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    mainFields: ['module', 'main'],
    loader: { '.json': 'json', '.webp': 'dataurl' },
    plugins: extraPlugins,
    define: { __GS_LANGS_JSON__: '"[]"', __GS_DATA_V__: '1', __GS_APP_VERSION__: '"test"', __GS_GCID__: '""', __GS_MOVE__: 'null', __GS_CSS_MAP_JSON__: '"{\\"CSS_ORDER\\":[],\\"LAZY_CSS\\":[],\\"CSS_FILES\\":{},\\"CHUNK_CSS\\":{},\\"PART_CSS\\":{}}"' },
  });
  return import(pathToFileURL(out).href);
}

test('home-counts attendance matches gbook attRec/attDayCount and never loads gbook statically', async () => {
  const todayIso = '2026-09-10';
  const now = new Date('2026-09-10T10:00:00').getTime();
  const cTaken = { id: 'c1', name: 'English 9', names: ['Ada Madeup', 'Ben Mock', 'Cleo Fake', 'Dan Stub'], att: { [todayIso]: { t: now, m: { 'Ben Mock': 'l', 'Cleo Fake': 'a', 'Dan Stub': 'e' } } }, units: [] };
  const cOff = { id: 'c2', name: 'Math 9', names: ['Ada Madeup'], att: { [todayIso]: { t: now, off: true, m: { 'Ada Madeup': 'a' } } }, units: [] };
  const cNone = { id: 'c3', name: 'Art 9', names: ['Ada Madeup'], att: {}, units: [] };
  const cEmpty = { id: 'c4', name: 'Music 9', names: [], att: {}, units: [] };
  let libNow = { classes: [cTaken, cOff, cNone, cEmpty], loose: { id: '', units: [] }, todo: { items: [] }, me: {} };
  const planNow = {
    setup: {
      classes: [
        { id: 'P1', name: 'English 9', color: '#1F6FB2', meets: [{ dow: 4, start: '09:00', end: '10:00' }] },
        { id: 'P2', name: 'Math 9', color: '#1F6FB2', meets: [{ dow: 4, start: '10:15', end: '11:15' }] },
        { id: 'P3', name: 'Art 9', color: '#1F6FB2', meets: [{ dow: 4, start: '11:30', end: '12:30' }] },
        { id: 'P4', name: 'Music 9', color: '#1F6FB2', meets: [{ dow: 4, start: '13:00', end: '14:00' }] },
      ],
      daysOff: [],
    },
    lessons: [],
  };

  let gbookLoaded = false;
  const mod = await importBundled(`
    export { countsForHome } from './students/home-counts.js';
    export { attRec, attDayCount } from './engines/gbook.js';
    export const setLib = l => { globalThis.__testLib = l; };
    export const setPlan = p => { globalThis.__testPlan = p; };
  `, [{
    name: 'stub-home-deps',
    setup(b) {
      b.onResolve({ filter: /^\.\/index\.js$/ }, args => {
        if (!args.importer.endsWith('home-counts.js')) return null;
        return { path: 'stub-idx', namespace: 't' };
      });
      b.onLoad({ filter: /^stub-idx$/, namespace: 't' }, () => ({ contents: 'export const lastBackup = { json: () => 0 };', loader: 'js' }));
      b.onResolve({ filter: /^\.\/counts\.js$/ }, () => ({ path: 'stub-counts', namespace: 't' }));
      b.onLoad({ filter: /^stub-counts$/, namespace: 't' }, () => ({
        contents: `
          export const readLibrary = () => globalThis.__testLib;
          export const readKept = async () => new Map();
          export const groups = () => ({ mark: [], back: [], old: [] });
          export const whereOf = () => ({ cls: null, it: null });
          export const stateOf = () => ({ of: 0, done: 0, left: 0, fm: false });
          export const canOpen = () => false;
          export const backOf = () => 0;
          export const todoChoices = () => ({ off: { mark: true, back: true, plan: true, miss: true }, auto: {} });
        `,
        loader: 'js',
      }));
      b.onResolve({ filter: /^\.\.\/planning\/today\.js$/ }, () => ({ path: 'stub-today', namespace: 't' }));
      b.onLoad({ filter: /^stub-today$/, namespace: 't' }, () => ({
        contents: `
          export const readPlan = async () => globalThis.__testPlan;
          export const isoDay = () => '2026-09-10';
          export const toPlan = () => [];
          export const dayRows = p => ({ off: null, rows: p.setup.classes.map(c => ({ c, m: c.meets[0], lessons: [] })) });
          export const nowRow = () => null;
        `,
        loader: 'js',
      }));
      b.onResolve({ filter: /^\.\/home-next\.js$/ }, () => ({ path: 'stub-next', namespace: 't' }));
      b.onLoad({ filter: /^stub-next$/, namespace: 't' }, () => ({ contents: 'export const nextCard = async () => null;', loader: 'js' }));
      b.onResolve({ filter: /^\.\.\/engines\/gbook\.js$/ }, args => {
        if (args.importer.endsWith('home-counts.js')) { gbookLoaded = true; }
        return null;
      });
    },
  }]);

  assert.equal(gbookLoaded, false, 'home-counts must not import engines/gbook.js');
  mod.setLib(libNow);
  mod.setPlan(planNow);
  const res = await mod.countsForHome(now);
  const byName = Object.fromEntries(res.teach.rows.map(r => [r.name, r.att]));

  const refRec = mod.attRec(cTaken, todayIso), refCnt = mod.attDayCount(cTaken, todayIso);
  assert.deepEqual(byName['English 9'], { classId: 'c1', taken: !!refRec, l: refCnt.l, a: refCnt.a, e: refCnt.e });
  assert.deepEqual(byName['Math 9'], { classId: 'c2', taken: false, l: 0, a: 0, e: 0 }, 'off day counts as not taken');
  assert.deepEqual(byName['Art 9'], { classId: 'c3', taken: false, l: 0, a: 0, e: 0 }, 'no record counts as not taken');
  assert.equal(byName['Music 9'], null, 'empty roster returns null');

  // Attendance switched off globally
  mod.setLib({ ...libNow, me: { att: false } });
  const offRes = await mod.countsForHome(now);
  assert.ok(offRes.teach.rows.every(r => r.att === null), 'att: false disables all attendance lines');
});

test('home-next skips loading gcore/gbook when no recent rubric exists, loads them dynamically when one does, and never loads ginsight/gdraw', async () => {
  const mod = await importBundled(`
    export { nextCard } from './students/home-next.js';
    export const setWork = w => { globalThis.__testWork = w; };
  `, [{
    name: 'spy-home-next',
    setup(b) {
      b.onResolve({ filter: /^\.\/index\.js$/ }, () => ({ path: 'stub-hn-idx', namespace: 'hn' }));
      b.onLoad({ filter: /^stub-hn-idx$/, namespace: 'hn' }, () => ({
        contents: 'export const newestWork = async () => globalThis.__testWork;',
        loader: 'js',
      }));
      b.onResolve({ filter: /^\.\/counts\.js$/ }, () => ({ path: 'stub-hn-c', namespace: 'hn' }));
      b.onLoad({ filter: /^stub-hn-c$/, namespace: 'hn' }, () => ({
        contents: `
          export const stateOf = () => ({ of: 3, done: 3, left: 0, fm: false });
          export const whereOf = () => ({ cls: { name: 'Grade 9' }, it: null });
          export const canOpen = () => true;
        `,
        loader: 'js',
      }));
      b.onResolve({ filter: /^\.\.\/engines\/gbook\.js$/ }, () => ({
        path: path.join(SRC, 'engines', 'gbook.js'),
        namespace: 'spy-gb',
        pluginData: { real: path.join(SRC, 'engines', 'gbook.js') },
      }));
      b.onLoad({ filter: /.*/, namespace: 'spy-gb' }, args => ({
        contents: `globalThis.__gbHits = (globalThis.__gbHits || 0) + 1;\n` + fs.readFileSync(args.pluginData.real, 'utf8'),
        resolveDir: path.dirname(args.pluginData.real),
        loader: 'js',
      }));
      b.onResolve({ filter: /(^|\/)ginsight\.js$/ }, () => {
        globalThis.__giResolved = (globalThis.__giResolved || 0) + 1;
        return { path: 'fail-gi', namespace: 'hn-ban' };
      });
      b.onResolve({ filter: /(^|\/)gdraw\.js$/ }, () => {
        globalThis.__gdResolved = (globalThis.__gdResolved || 0) + 1;
        return { path: 'fail-gd', namespace: 'hn-ban' };
      });
      b.onLoad({ filter: /.*/, namespace: 'hn-ban' }, () => ({
        contents: 'throw new Error("home-next must not load ginsight or gdraw");',
        loader: 'js',
      }));
    },
  }]);

  globalThis.__gbHits = 0;
  globalThis.__giResolved = 0;
  globalThis.__gdResolved = 0;
  const now = Date.now();
  const empty = await mod.nextCard({ classes: [] }, new Map(), { mark: [], back: [], old: [] }, now);
  assert.equal(empty, null);
  assert.equal(globalThis.__gbHits, 0, 'gbook is not loaded when no recent finished set exists');
  assert.equal(globalThis.__giResolved, 0, 'ginsight is never resolved by home-next');
  assert.equal(globalThis.__gdResolved, 0, 'gdraw is never resolved by home-next');

  // Now provide a recent finished rubric set and verify workStat computes exact averages dynamically without touching ginsight/gdraw or DOM.
  mod.setWork({
    setup: { mode: 'rubric', criteria: ['Ideas', 'Evidence'], top: 4 },
    s: {
      'Ada Madeup': { g: { rubric: [4, 2] } },
      'Ben Mock': { g: { rubric: [3, 1] } },
      'Cleo Fake': { g: { rubric: [4, 2] } },
    },
  });
  const m = { id: 'w1', name: 'Essay 1', t: now - 1000 };
  const card = await mod.nextCard({ classes: [] }, new Map([['w1', m]]), { mark: [], back: [m], old: [] }, now);
  assert.ok(card, 'returns rubric summary card');
  assert.equal(card.low, 1, 'Evidence is the lowest rubric row');
  assert.equal(card.flat, false);
  assert.equal(card.rows[0].name, 'Ideas');
  assert.equal(card.rows[1].low, 3);
  assert.equal(globalThis.__gbHits, 1, 'gbook loaded once on demand');
  assert.equal(globalThis.__giResolved, 0, 'ginsight is never resolved even with a recent finished rubric');
  assert.equal(globalThis.__gdResolved, 0, 'gdraw is never resolved even with a recent finished rubric');
});

test('gbook.pastScore matches ginsight.pastScore across rubric, points, sheet, typed percent, missing, and excused cases', async () => {
  const origDoc = globalThis.document, origImg = globalThis.Image;
  globalThis.document = { createElement: () => ({ getContext: () => null }) };
  globalThis.Image = class { set src(_) {} };
  try {
    const mod = await importBundled(`
      export { pastScore as gbPastScore } from './engines/gbook.js';
      export { pastScore as giPastScore } from './engines/ginsight.js';
    `);
    const suRub = { mode: 'rubric', criteria: ['Ideas', 'Evidence'], top: 4 };
    const suPts = { mode: 'points', max: 20 };
    const cases = [
      [suRub, { rubric: [4, 2] }],
      [suRub, { rubric: [3, null] }],
      [suRub, { rubric: [4, 4], pk: 95 }],
      [suRub, { status: 'missing' }],
      [suRub, { status: 'excused' }],
      [suRub, { sheet: 6 }],
      [suPts, { points: 17 }],
      [suPts, { points: '', sheet: 15 }],
      [suPts, { read: { score: 18, max: 20 } }],
    ];
    for (const [su, g] of cases) {
      assert.deepEqual(mod.gbPastScore(su, g), mod.giPastScore(su, g));
    }
  } finally {
    globalThis.document = origDoc;
    globalThis.Image = origImg;
  }
});

test('home-next starts gcore/gbook imports in parallel before newestWork resolves and handles null work', async () => {
  const mod = await importBundled(`
    export { nextCard } from './students/home-next.js';
    export const setPromise = p => { globalThis.__workPromise = p; };
  `, [{
    name: 'spy-parallel',
    setup(b) {
      b.onResolve({ filter: /^\.\/index\.js$/ }, () => ({ path: 'stub-p-idx', namespace: 'hp' }));
      b.onLoad({ filter: /^stub-p-idx$/, namespace: 'hp' }, () => ({
        contents: 'export const newestWork = () => globalThis.__workPromise;',
        loader: 'js',
      }));
      b.onResolve({ filter: /^\.\/counts\.js$/ }, () => ({ path: 'stub-p-c', namespace: 'hp' }));
      b.onLoad({ filter: /^stub-p-c$/, namespace: 'hp' }, () => ({
        contents: `
          export const stateOf = () => ({ of: 3, done: 3, left: 0, fm: false });
          export const whereOf = () => ({ cls: { name: 'Grade 9' }, it: null });
          export const canOpen = () => true;
        `,
        loader: 'js',
      }));
      b.onResolve({ filter: /^\.\.\/engines\/gcore\.js$/ }, () => ({
        path: path.join(SRC, 'engines', 'gcore.js'),
        namespace: 'spy-pgc',
        pluginData: { real: path.join(SRC, 'engines', 'gcore.js') },
      }));
      b.onLoad({ filter: /.*/, namespace: 'spy-pgc' }, args => ({
        contents: `globalThis.__pGcHits = (globalThis.__pGcHits || 0) + 1;\n` + fs.readFileSync(args.pluginData.real, 'utf8'),
        resolveDir: path.dirname(args.pluginData.real),
        loader: 'js',
      }));
      b.onResolve({ filter: /^\.\.\/engines\/gbook\.js$/ }, () => ({
        path: path.join(SRC, 'engines', 'gbook.js'),
        namespace: 'spy-pgb',
        pluginData: { real: path.join(SRC, 'engines', 'gbook.js') },
      }));
      b.onLoad({ filter: /.*/, namespace: 'spy-pgb' }, args => ({
        contents: `globalThis.__pGbHits = (globalThis.__pGbHits || 0) + 1;\n` + fs.readFileSync(args.pluginData.real, 'utf8'),
        resolveDir: path.dirname(args.pluginData.real),
        loader: 'js',
      }));
    },
  }]);

  globalThis.__pGcHits = 0;
  globalThis.__pGbHits = 0;
  const now = Date.now();
  let resolveWork;
  mod.setPromise(new Promise(r => { resolveWork = r; }));
  const m = { id: 'w-par', name: 'Essay parallel', t: now - 1000 };
  const pending = mod.nextCard({ classes: [] }, new Map([['w-par', m]]), { mark: [], back: [m], old: [] }, now);

  // Yield microtasks/macrotask while newestWork is still unresolved: imports must have started already.
  await new Promise(r => setTimeout(r, 15));
  assert.equal(globalThis.__pGcHits, 1, 'gcore import started before newestWork resolved');
  assert.equal(globalThis.__pGbHits, 1, 'gbook import started before newestWork resolved');

  resolveWork({
    setup: { mode: 'rubric', criteria: ['Ideas', 'Evidence'], top: 4 },
    s: {
      'Ada Madeup': { g: { rubric: [4, 2] } },
      'Ben Mock': { g: { rubric: [3, 1] } },
      'Cleo Fake': { g: { rubric: [4, 2] } },
    },
  });
  const card = await pending;
  assert.ok(card, 'returns rubric summary card once work resolves');
  assert.equal(card.low, 1);
  assert.deepEqual(card.rows.map(r => [r.name, r.avg, r.low]), [['Ideas', 3.7, 0], ['Evidence', 1.7, 3]]);

  // Null work still returns null cleanly.
  const mNull = { id: 'w-null', name: 'Missing work', t: now - 500 };
  mod.setPromise(Promise.resolve(null));
  const empty = await mod.nextCard({ classes: [] }, new Map([['w-null', mNull]]), { mark: [], back: [mNull], old: [] }, now);
  assert.equal(empty, null, 'null download returns null');
});

test('todo-auto does not load students/book.js when no class has a roster', async () => {
  const mod = await importBundled(`
    export { autoLines } from './students/todo-auto.js';
  `, [{
    name: 'spy-book',
    setup(b) {
      b.onResolve({ filter: /^\.\/book\.js$/ }, () => ({ path: 'spy-book-mod', namespace: 'sb' }));
      b.onLoad({ filter: /^spy-book-mod$/, namespace: 'sb' }, () => ({
        contents: 'globalThis.__bookLoaded = (globalThis.__bookLoaded || 0) + 1; export const missingByClass = async () => ({});',
        loader: 'js',
      }));
    },
  }]);

  globalThis.__bookLoaded = 0;
  const lib = { classes: [{ id: 'c1', name: 'Empty', names: [], units: [] }], loose: { id: '', units: [] }, todo: { items: [] } };
  const lines = await mod.autoLines(Date.now(), { lib, kept: new Map(), plan: null });
  assert.deepEqual(lines, []);
  assert.equal(globalThis.__bookLoaded, 0, 'book.js is not imported when all rosters are empty');
});

test('built dist/meta.json has no static import from home-counts to gbook and no static or direct dynamic import from home-next to ginsight or gdraw', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'meta.json'), 'utf8'));
  const staticInputs = entry => {
    const seen = new Set(), stack = [entry], ins = new Set();
    while (stack.length) {
      const f = stack.pop();
      if (seen.has(f) || !meta.outputs[f]) continue;
      seen.add(f);
      for (const k of Object.keys(meta.outputs[f].inputs || {})) ins.add(k);
      for (const i of meta.outputs[f].imports || []) if (i.kind === 'import-statement') stack.push(i.path);
    }
    return ins;
  };
  const findOut = src => Object.entries(meta.outputs).find(([, v]) => Object.keys(v.inputs || {}).includes(src))?.[0];
  const hcOut = findOut('next/src/students/home-counts.js');
  const hnOut = findOut('next/src/students/home-next.js');
  assert.ok(hcOut && hnOut, 'home-counts and home-next chunks exist in dist/meta.json');
  assert.equal(staticInputs(hcOut).has('next/src/engines/gbook.js'), false, 'home-counts chunk does not statically pull gbook.js');
  assert.equal(staticInputs(hnOut).has('next/src/engines/ginsight.js'), false, 'home-next chunk does not statically pull ginsight.js');
  assert.equal(staticInputs(hnOut).has('next/src/engines/gdraw.js'), false, 'home-next chunk does not statically pull gdraw.js');
  const hnDyn = (meta.outputs[hnOut].imports || []).filter(i => i.kind === 'dynamic-import');
  const dynInputs = new Set();
  for (const d of hnDyn) for (const k of staticInputs(d.path)) dynInputs.add(k);
  assert.equal(dynInputs.has('next/src/engines/ginsight.js'), false, 'home-next direct dynamic imports do not pull ginsight.js');
  assert.equal(dynInputs.has('next/src/engines/gdraw.js'), false, 'home-next direct dynamic imports do not pull gdraw.js');
  assert.equal(dynInputs.has('next/src/engines/gcore.js'), true, 'home-next direct dynamic imports reach gcore.js');
  assert.equal(dynInputs.has('next/src/engines/gbook.js'), true, 'home-next direct dynamic imports reach gbook.js');
});
