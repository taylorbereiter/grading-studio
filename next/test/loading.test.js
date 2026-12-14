// Unit tests for speed/first-load loading behavior:
// 1. LazyCommandBar: blocked cmdbar chunk shows app.chunk_failed toast (never silent), resets open state, and retries on next press.
// 2. R8: dist/meta.json accounts for proof and gallery outputs and speed.js --check fails on missing metrics.
// 3. R9: Service worker registers immediately on pagehide/hidden and clears regP on failed registration for retry.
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
        b.onResolve({ filter: /^virtual:css-map$/ }, () => ({ path: 'virtual:css-map', namespace: 'v' }));
        b.onLoad({ filter: /^virtual:css-map$/, namespace: 'v' }, () => ({ contents: 'export const CSS_ORDER=[],LAZY_CSS=[],CSS_FILES={},CHUNK_CSS={},PART_CSS={};', loader: 'js' }));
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

test('LazyCommandBar: failed chunk fetch shows load-error toast, resets open state, and retries on next press', async () => {
  const origDoc = globalThis.document, origWin = globalThis.window, origRaf = globalThis.requestAnimationFrame, origCaf = globalThis.cancelAnimationFrame, origErr = console.error;
  // Minimal DOM for Preact render()
  class Node {
    constructor(type) { this.nodeType = type; this.childNodes = []; this.parentNode = null; this.style = {}; this.attributes = {}; }
    get firstChild() { return this.childNodes[0] || null; }
    get nextSibling() { const p = this.parentNode; if (!p) return null; const i = p.childNodes.indexOf(this); return i >= 0 ? p.childNodes[i + 1] || null : null; }
    insertBefore(n, before) {
      if (n.parentNode) n.parentNode.removeChild(n);
      n.parentNode = this;
      const i = before ? this.childNodes.indexOf(before) : -1;
      if (i >= 0) this.childNodes.splice(i, 0, n); else this.childNodes.push(n);
      return n;
    }
    appendChild(n) { return this.insertBefore(n, null); }
    removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) { this.childNodes.splice(i, 1); n.parentNode = null; } return n; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    removeAttribute(k) { delete this.attributes[k]; }
    addEventListener() {}
    removeEventListener() {}
  }
  const doc = {
    createElement: tag => Object.assign(new Node(1), { localName: tag, tagName: tag.toUpperCase() }),
    createElementNS: (_, tag) => Object.assign(new Node(1), { localName: tag, tagName: tag.toUpperCase() }),
    createTextNode: data => Object.assign(new Node(3), { data: String(data) }),
    addEventListener() {}, removeEventListener() {},
  };
  globalThis.document = doc;
  globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = id => clearTimeout(id);
  globalThis.window = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  console.error = () => {};
  try {
    const mod = await importBundled(`
      export { h, render } from 'preact';
      export { LazyCommandBar } from './app/shell.jsx';
      export { openCommandBar } from './services/commands.js';
      export { t } from './i18n/t.js';
    `);
    const root = doc.createElement('div');
    const toasts = [];
    let calls = 0, shouldFail = true, modalOpened = [];
    const FakeModal = ({ open }) => { modalOpened.push(open); return mod.h('div', { 'data-cmd-open': String(open) }); };
    const loader = () => {
      calls++;
      if (shouldFail) return Promise.reject(new Error('chunk blocked'));
      return Promise.resolve({ CommandBarModal: FakeModal });
    };

    mod.render(mod.h(mod.LazyCommandBar, { load: loader, notify: msg => toasts.push(msg) }), root);
    await new Promise(r => setTimeout(r, 20));

    // 1. First press while chunk is blocked -> toast shown with app.chunk_failed, modal not mounted
    mod.openCommandBar();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(calls, 1, 'attempted first fetch');
    assert.deepEqual(toasts, [mod.t('app.chunk_failed')], 'failed fetch surfaces ordinary app.chunk_failed message');
    assert.equal(modalOpened.length, 0, 'modal not rendered on failure');

    // 2. Second press after chunk unblocked -> retries cleanly and opens modal
    shouldFail = false;
    mod.openCommandBar();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(calls, 2, 'second press retried the chunk fetch');
    assert.equal(modalOpened[modalOpened.length - 1], true, 'CommandBarModal opened after retry succeeded');

    mod.render(null, root);
    await new Promise(r => setTimeout(r, 120));
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
    console.error = origErr;
  }
});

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
