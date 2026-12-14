// Behavioral tests for splitting PPTX/template ZIP (engines/planpptx.js) out of the Planner base engine (engines/planbase.js):
// - engine(p) without a custom template never loads planpptx.js or fflate.
// - engine(p) with a custom template loads planpptx.js asynchronously, notifies onTpl/tplRevision, guards against stale template switches, and retries after load failure.
// - downloadAll/downloadWeek abort cleanly with the error toast and emit no ZIP when loadPlanPptx fails or buildPptx throws.
// - dist/meta.json proves home, calendar, class, lesson, library, and time do not statically import planpptx.js or fflate.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..', 'src');
const tmpDirs = [];
process.on('exit', () => { for (const d of tmpDirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });

async function importBundled(code, extraPlugins = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pptx-'));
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
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    plugins: extraPlugins,
    define: { __GS_LANGS_JSON__: '"[]"', __GS_DATA_V__: '1', __GS_APP_VERSION__: '"test"', __GS_GCID__: '""', __GS_MOVE__: 'null', __GS_CSS_MAP_JSON__: '"{\\"CSS_ORDER\\":[],\\"LAZY_CSS\\":[],\\"CSS_FILES\\":{},\\"CHUNK_CSS\\":{},\\"PART_CSS\\":{}}"' },
  });
  return import(pathToFileURL(out).href);
}

test('engine(p) without a template never resolves planpptx.js or fflate', async () => {
  let pptxResolved = 0, fflateResolved = 0;
  const mod = await importBundled(`
    export { engine } from './planning/engine.js';
  `, [{
    name: 'ban-pptx',
    setup(b) {
      b.onResolve({ filter: /(^|\/)planpptx\.js$/ }, () => { pptxResolved++; return { path: 'ban-px', namespace: 'ban' }; });
      b.onResolve({ filter: /^fflate$/ }, () => { fflateResolved++; return { path: 'ban-ff', namespace: 'ban' }; });
      b.onLoad({ filter: /.*/, namespace: 'ban' }, () => ({ contents: 'export const tplPreview = () => { throw new Error("unexpected"); };', loader: 'js' }));
    },
  }]);

  const E = mod.engine({ setup: { classes: [] }, lessons: [], units: [], deflook: 'clean', activities: [] });
  assert.ok(E && typeof E.slideHtml === 'function', 'base planner engine works');
  assert.equal(E.L.tplImg, null);
  assert.equal(fflateResolved, 0, 'planbase does not import fflate');
  // planpptx is only referenced behind dynamic import() in loadPlanPptx, which is never called without a template.
  assert.equal(E.L.setup.classes.length, 0);
});

test('engine(p) template preview loads asynchronously, notifies subscribers, ignores stale loads, and retries after error', async () => {
  const mod = await importBundled(`
    export { engine, tplRevision, onTpl, tplReady } from './planning/engine.js';
    export const setLoader = fn => { globalThis.__pptxLoader = fn; };
  `, [{
    name: 'mock-plan-loader',
    setup(b) {
      b.onResolve({ filter: /^\.\/plan\.js$/ }, () => ({ path: 'mock-plan', namespace: 'mp' }));
      b.onLoad({ filter: /^mock-plan$/, namespace: 'mp' }, () => ({
        contents: 'export const loadPlanPptx = () => globalThis.__pptxLoader();',
        loader: 'js',
      }));
    },
  }]);

  const revs = [];
  const off = mod.onTpl(r => revs.push(r));
  try {
    let calls = 0;
    // 1. First load fails -> engine must reset tpl so next call retries.
    mod.setLoader(async () => { calls++; throw new Error('chunk blocked'); });
    const planA = { setup: { classes: [], template: 'TPL_A' }, lessons: [], units: [], deflook: '', activities: [] };
    const E = mod.engine(planA);
    await mod.tplReady();
    assert.equal(calls, 1, 'attempted first template load');
    assert.equal(E.L.tplImg, null, 'tplImg remains null after failure');

    // 2. Retry succeeds and publishes revision + tplImg.
    let resolveSecond;
    mod.setLoader(() => {
      calls++;
      return new Promise(r => { resolveSecond = r; });
    });
    const revBeforeRetry = mod.tplRevision();
    mod.engine(planA);
    assert.equal(calls, 2, 'retries template load after previous failure');
    assert.ok(mod.tplRevision() > revBeforeRetry, 'notifies revision immediately when starting new template');

    resolveSecond({ tplPreview: async () => { E.L.tplImg = 'blob:tpl-a'; } });
    await mod.tplReady();
    assert.equal(E.L.tplImg, 'blob:tpl-a', 'tplImg populated on retry success');
    assert.ok(revs.length >= 2, 'onTpl subscriber notified after tplPreview finished');

    // 3. Stale load race: start TPL_B, switch to null before TPL_B resolves -> TPL_B must NOT overwrite tplImg or bump rev.
    let resolveB;
    mod.setLoader(() => new Promise(r => { resolveB = r; }));
    const planB = { setup: { classes: [], template: 'TPL_B' }, lessons: [], units: [], deflook: '', activities: [] };
    mod.engine(planB);
    const pB = mod.tplReady();
    const planNone = { setup: { classes: [], template: null }, lessons: [], units: [], deflook: '', activities: [] };
    mod.engine(planNone);
    assert.equal(E.L.tplImg, null, 'clearing template clears tplImg immediately');
    const revAfterClear = mod.tplRevision();
    let staleRan = false;
    resolveB({ tplPreview: async () => { staleRan = true; E.L.tplImg = 'blob:stale-b'; } });
    await pB;
    assert.equal(staleRan, false, 'stale tplPreview is skipped once template changed');
    assert.equal(E.L.tplImg, null, 'tplImg stays null');
    assert.equal(mod.tplRevision(), revAfterClear, 'no spurious notification from stale load');
  } finally {
    off();
  }
});

test('downloadAll and downloadWeek fail closed with error toast when loadPlanPptx or buildPptx throws', async () => {
  const origDoc = globalThis.document, origUrl = globalThis.URL, origST = globalThis.setTimeout;
  const downloads = [];
  globalThis.setTimeout = (...a) => { const id = origST(...a); if (id && id.unref) id.unref(); return id; };
  globalThis.document = {
    createElement: () => ({ href: '', download: '', click: () => downloads.push(true), remove: () => {} }),
    body: { appendChild: () => {} },
  };
  globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
  try {
    const mod = await importBundled(`
      export { downloadAll, downloadWeek } from './app/screens/lesson-tools.jsx';
      export const setPptx = fn => { globalThis.__mockPptx = fn; };
    `, [{
      name: 'stub-lesson-tools',
      setup(b) {
        b.onResolve({ filter: /^\.\.\/\.\.\/planning\/engine\.js$/ }, () => ({ path: 'st-eng', namespace: 'lt' }));
        b.onLoad({ filter: /^st-eng$/, namespace: 'lt' }, () => ({
          contents: `
            export const engine = () => ({ fileBase: l => l.title || 'lesson' });
            export const loadPlanPptx = () => globalThis.__mockPptx();
          `,
          loader: 'js',
        }));
        b.onResolve({ filter: /^\.\.\/\.\.\/ui\/index\.js$/ }, () => ({ path: 'st-ui', namespace: 'lt' }));
        b.onLoad({ filter: /^st-ui$/, namespace: 'lt' }, () => ({
          contents: `
            export const toast = m => { (globalThis.__toasts = globalThis.__toasts || []).push(m); };
            export const Sheet = () => null, Dialog = () => null, Button = () => null, IconButton = () => null, Icon = () => null, TextInput = () => null, Checkbox = () => null, Segmented = () => null, Menu = () => null, Chip = () => null, EmptyState = () => null;
          `,
          loader: 'js',
        }));
        b.onResolve({ filter: /^\.\.\/\.\.\/i18n\/t\.js$/ }, () => ({ path: 'st-i18n', namespace: 'lt' }));
        b.onLoad({ filter: /^st-i18n$/, namespace: 'lt' }, () => ({
          contents: 'export const t = k => k; export const date = () => "Mon 1/1"; export const addLines = () => {};',
          loader: 'js',
        }));
        b.onResolve({ filter: /^\.\.\/\.\.\/planning\/plan\.js$/ }, () => ({ path: 'st-plan', namespace: 'lt' }));
        b.onLoad({ filter: /^st-plan$/, namespace: 'lt' }, () => ({
          contents: 'export const lessonBlob = async () => null;',
          loader: 'js',
        }));
        b.onResolve({ filter: /^\.\.\/router\.js$/ }, () => ({ path: 'st-rtr', namespace: 'lt' }));
        b.onLoad({ filter: /^st-rtr$/, namespace: 'lt' }, () => ({
          contents: 'export const go = () => {}, PARTS = {};',
          loader: 'js',
        }));
        b.onResolve({ filter: /^\.\.\/plan\/lessons\.js$/ }, () => ({ path: 'st-les', namespace: 'lt' }));
        b.onLoad({ filter: /^st-les$/, namespace: 'lt' }, () => ({
          contents: `
            export const weekDays = () => ['2026-10-05'];
            export const periods = p => p.setup.classes.map(c => ({ c }));
            export const lessonsOn = p => p.lessons;
            export const at = d => new Date(d);
            export const varName = () => '';
            export const ownFiles = () => [];
            export const classOf = () => null;
          `,
          loader: 'js',
        }));
      },
    }]);

    const lesson = { id: 'l1', title: 'Cell Division', slides: [{ id: 's1', layout: 'title', title: 'Cell Division', body: '' }] };
    const plan = { setup: { classes: [{ id: 'c1', name: 'Bio 9' }] }, lessons: [lesson] };

    // Case 1: loadPlanPptx rejects (chunk offline/blocked)
    globalThis.__toasts = [];
    downloads.length = 0;
    mod.setPptx(async () => { throw new Error('network error'); });
    await mod.downloadAll(plan, lesson);
    assert.equal(downloads.length, 0, 'downloadAll must not emit a zip when planpptx fails');
    assert.ok(globalThis.__toasts.includes('tool.pptx_failed'), 'downloadAll shows pptx_failed toast');

    globalThis.__toasts = [];
    downloads.length = 0;
    await mod.downloadWeek(plan, '2026-10-05');
    assert.equal(downloads.length, 0, 'downloadWeek must not emit a deck-less zip when planpptx fails');
    assert.ok(globalThis.__toasts.includes('tool.pptx_failed'), 'downloadWeek shows pptx_failed toast');
    assert.ok(!globalThis.__toasts.includes('tool.week_done'), 'downloadWeek does not show success toast on failure');

    // Case 2: buildPptx succeeds -> downloads zip cleanly
    globalThis.__toasts = [];
    downloads.length = 0;
    mod.setPptx(async () => ({ buildPptx: () => new Uint8Array([80, 75, 5, 6]) }));
    await mod.downloadAll(plan, lesson);
    assert.equal(downloads.length, 1, 'downloadAll emits zip when buildPptx succeeds');
    assert.ok(!globalThis.__toasts.includes('tool.pptx_failed'));
  } finally {
    globalThis.setTimeout = origST;
    globalThis.document = origDoc;
    globalThis.URL = origUrl;
  }
});

test('built dist/meta.json excludes planpptx.js and fflate from static route graphs of Home, Calendar, Class, Lesson, Library, and Time', () => {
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
  const pptxOut = Object.entries(meta.outputs).find(([, v]) => Object.keys(v.inputs || {}).includes('next/src/engines/planpptx.js'))?.[0];
  assert.ok(pptxOut, 'planpptx.js exists as a built chunk in dist/meta.json');
  for (const scr of ['home.jsx', 'calendar.jsx', 'class.jsx', 'lesson.jsx', 'library.jsx', 'time.jsx']) {
    const out = Object.entries(meta.outputs).find(([, v]) => (v.entryPoint || '').endsWith('/' + scr))?.[0];
    assert.ok(out, scr + ' entry exists in dist/meta.json');
    const ins = staticInputs(out);
    assert.equal(ins.has('next/src/engines/planpptx.js'), false, scr + ' must not statically import planpptx.js');
    assert.equal(ins.has('node_modules/fflate/esm/browser.js'), false, scr + ' must not statically import fflate');
  }
});
