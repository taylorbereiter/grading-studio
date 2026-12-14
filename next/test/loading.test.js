// Unit tests for speed/first-load loading behavior:
// 1. R8: dist/meta.json accounts for proof and gallery outputs and speed.js --check fails on missing metrics.
// 2. R9: Service worker registers immediately on pagehide/hidden and clears regP on failed registration for retry.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const SRC = path.join(__dirname, '..', 'src');
const tmpDirs = [];
process.on('exit', () => { for (const d of tmpDirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });

async function importBundled(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-load-'));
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
    define: { __GS_LANGS_JSON__: '"[]"', __GS_DATA_V__: '1', __GS_APP_VERSION__: '"test"', __GS_GCID__: '""', __GS_MOVE__: 'null' },
  });
  return import(pathToFileURL(out).href);
}

test('R8: dist/meta.json includes proof and gallery outputs and speed.js --check fails on missing metrics', () => {
  const metaPath = path.join(__dirname, '..', '..', 'dist', 'meta.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const keys = Object.keys(meta.outputs);
  assert.ok(keys.some(k => k === 'dist/proof.js'), 'meta.json must account for dist/proof.js');
  assert.ok(keys.some(k => k === 'dist/gallery.js'), 'meta.json must account for dist/gallery.js');
  const speedSrc = fs.readFileSync(path.join(__dirname, '..', 'tools', 'speed.js'), 'utf8');
  assert.ok(!/if\s*\(\s*v\s*===\s*undefined\s*\)\s*continue/.test(speedSrc), 'speed.js --check must NOT silently skip missing metrics');
  // Live check (no Chrome): --only static --no-wait --check must exit non-zero because runtime metrics are missing
  let exitCode = 0, out = '';
  try {
    execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'speed.js'), '--only', 'static', '--no-wait', '--check'], { encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    exitCode = e.status;
    out = (e.stdout || '') + (e.stderr || '');
  }
  assert.equal(exitCode, 1, 'speed.js --check exits 1 when metrics are missing');
  assert.match(out, /FAIL.*MISSING/, 'speed.js --check reports MISSING failures');
});

test('R9: Service worker registers immediately on pagehide/hidden and retries after rejected registration', async () => {
  const origLoc = globalThis.location, origNav = globalThis.navigator, origDoc = globalThis.document, origWin = globalThis.window, origErr = console.error;
  const winListeners = new Map(), docListeners = new Map();
  let regCalls = 0, shouldFail = true, vis = 'visible';
  globalThis.location = { hash: '#/home', protocol: 'https:', href: 'https://example.test/' };
  globalThis.window = {
    addEventListener(ev, fn) { (winListeners.get(ev) || winListeners.set(ev, new Set()).get(ev)).add(fn); },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); },
  };
  globalThis.document = {
    readyState: 'loading',
    get visibilityState() { return vis; },
    addEventListener(ev, fn) { (docListeners.get(ev) || docListeners.set(ev, new Set()).get(ev)).add(fn); },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
  };
  const swMsg = [];
  const fakeSw = {
    controller: { postMessage() {} },
    addEventListener(ev, fn) { if (ev === 'message') swMsg.push(fn); },
    register() {
      regCalls++;
      if (shouldFail) return Promise.reject(new Error('network offline'));
      return Promise.resolve({ active: { postMessage() {} } });
    },
    getRegistration: async () => null,
  };
  Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: fakeSw }, configurable: true });
  console.error = () => {};
  try {
    const mod = await importBundled(`export { startUpdates, checkUpdate } from './app/update.js';`);
    mod.startUpdates();
    assert.equal(regCalls, 0, 'not registered before load+1.5s on normal boot');
    for (const fn of [...(winListeners.get('pagehide') || [])]) fn();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(regCalls, 1, 'pagehide before load+1.5s flushes SW registration immediately');
    shouldFail = false;
    await mod.checkUpdate();
    assert.equal(regCalls, 2, 'rejected registration cleared regP so subsequent call retries');
    for (const fn of swMsg) fn({ data: { type: 'gsn-state', checked: 'ok', state: {} } });
  } finally {
    globalThis.location = origLoc;
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true });
    globalThis.document = origDoc;
    globalThis.window = origWin;
    console.error = origErr;
  }
});
