// Build-time and runtime invariants for on-demand route CSS (next/src/app/css.js, next/build.js):
// - Hashed lazy stylesheets exist on disk and match version.json precache sums.
// - index.html preserves main's fixed stylesheet order with gs-util right after shell-css.
// - ensureCss inserts sheets at their fixed cascade position regardless of arrival order,
//   retries once on error, removes failed links, never caches failure, and recovers on retry.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

test('lazy route stylesheets are content-hashed, in version.json, and ordered properly in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const hrefs = [...head.matchAll(/<link rel="stylesheet" href="(dist\/[^"]+)">/g)].map(m => m[1]);
  assert.deepEqual(hrefs, ['dist/tokens.css', 'dist/parts-css.css', 'dist/shell-css.css', 'dist/focus-css.css', 'dist/pages-css.css']);
  const shellAt = head.indexOf('dist/shell-css.css'), utilAt = head.indexOf('<style id="gs-util">'), focusAt = head.indexOf('dist/focus-css.css');
  assert.ok(shellAt > 0 && utilAt > shellAt && focusAt > utilAt, 'gs-util sits at exact cascade position between shell-css and focus-css');
  const utilCss = /<style id="gs-util">([\s\S]*?)<\/style>/.exec(head)[1];
  for (const tok of ['.dot{', '.grow{', '.saved{', '.saved .sv-w{', '.slidebox{', '.st{', '.link{', '.strip{', '.home .first{', '.vh{', '.nb-vid{']) {
    assert.ok(utilCss.includes(tok), 'gs-util includes ' + tok);
  }
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  for (const base of ['plan-css', 'mark-css', 'class-css', 'todo-css']) {
    const matches = Object.keys(ver.sums).filter(k => k.startsWith('dist/' + base + '-') && k.endsWith('.css'));
    assert.equal(matches.length, 1, 'exactly one hashed ' + base + ' in version.json');
    const rel = matches[0], buf = fs.readFileSync(path.join(ROOT, rel));
    const sum = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(ver.sums[rel], sum, rel + ' SHA-256 matches version.json');
    assert.equal(rel, `dist/${base}-${sum.slice(0, 8)}.css`, rel + ' filename hash matches content');
  }
});

test('css.js inserts sheets in fixed cascade order, retries once on failure, never caches error, and recovers', async () => {
  // Run css.js in a minimal DOM mock so this proves exact runtime state transitions without Chrome.
  const src = fs.readFileSync(path.join(ROOT, 'next/src/app/css.js'), 'utf8')
    .replace(/import\s+\{[^}]+\}\s+from\s+'virtual:css-map';/, `
      const CSS_ORDER = ['tokens', 'parts-css', 'shell-css', 'plan-css', 'mark-css', 'class-css', 'todo-css', 'focus-css', 'pages-css'];
      const LAZY_CSS = ['plan-css', 'mark-css', 'class-css', 'todo-css'];
      const CSS_FILES = { 'plan-css': 'plan-css-11111111.css', 'mark-css': 'mark-css-22222222.css', 'class-css': 'class-css-33333333.css', 'todo-css': 'todo-css-44444444.css' };
      const CHUNK_CSS = { calendar: 1, mark: 2, class: 5 };
      const PART_CSS = { grades: 4 };
    `)
    .replace(/export function /g, 'function ') + '\nmodule.exports = { ensureCss, wrapLoaders };';

  const makeLink = (href, name) => ({
    tagName: 'LINK', rel: 'stylesheet', href, dataset: name ? { css: name } : {},
    remove() { const i = head.children.indexOf(this); if (i >= 0) head.children.splice(i, 1); },
  });
  const head = {
    children: ['tokens', 'parts-css', 'shell-css', 'focus-css', 'pages-css'].map(n => makeLink('dist/' + n + '.css')),
    querySelector(sel) {
      for (const part of sel.split(',')) {
        const dc = /\[data-css="([^"]+)"\]/.exec(part);
        const hr = /\[href="([^"]+)"\]/.exec(part);
        const found = this.children.find(el => (dc && el.dataset.css === dc[1]) || (hr && el.href === hr[1]));
        if (found) return found;
      }
      return null;
    },
    insertBefore(el, before) {
      const i = this.children.indexOf(before);
      if (i >= 0) this.children.splice(i, 0, el); else this.children.push(el);
      onAttach(el);
    },
    appendChild(el) { this.children.push(el); onAttach(el); },
  };
  let failSet = new Set(), attempts = {};
  function onAttach(el) {
    attempts[el.dataset.css] = (attempts[el.dataset.css] || 0) + 1;
    queueMicrotask(() => { if (failSet.has(el.dataset.css)) el.onerror(); else el.onload(); });
  }
  const mod = { exports: {} };
  vm.runInNewContext(src, {
    module: mod, exports: mod.exports,
    document: { head, createElement: () => makeLink('', '') },
    Promise, Map, Error,
  });
  const { ensureCss } = mod.exports;

  // 1. Load in reverse order (todo-css, class-css, mark-css, plan-css) -> DOM order must stay fixed!
  await ensureCss(['todo-css']);
  await ensureCss(['class-css']);
  await ensureCss(['mark-css']);
  assert.deepEqual(
    head.children.map(el => el.dataset.css || el.href.replace(/^dist\/|\.css$/g, '')),
    ['tokens', 'parts-css', 'shell-css', 'mark-css', 'class-css', 'todo-css', 'focus-css', 'pages-css'],
    'fixed cascade order preserved under reverse arrival'
  );

  // 2. Failure on plan-css -> retries once (2 attempts), removes link, rejects, does NOT cache failure
  failSet.add('plan-css');
  await assert.rejects(() => ensureCss(['plan-css']), /Stylesheet failed: plan-css/);
  assert.equal(attempts['plan-css'], 2, 'retried once on error');
  assert.equal(head.children.some(el => el.dataset.css === 'plan-css'), false, 'failed link removed from head');

  // 3. Recovery after transient failure -> inserts plan-css BEFORE mark-css in exact fixed position
  failSet.delete('plan-css');
  await ensureCss(['plan-css']);
  assert.equal(attempts['plan-css'], 3, 'subsequent navigation retried cleanly');
  assert.deepEqual(
    head.children.map(el => el.dataset.css || el.href.replace(/^dist\/|\.css$/g, '')),
    ['tokens', 'parts-css', 'shell-css', 'plan-css', 'mark-css', 'class-css', 'todo-css', 'focus-css', 'pages-css'],
    'recovered plan-css inserted at exact fixed position before mark-css'
  );
});

test('build-time verifyCssCoverage fails closed when boot or a route/part uses an uncovered lazy class or dynamic prefix', () => {
  const { parseCssSelectors, verifyCssCoverage } = require('../build.js');
  const lazySels = {
    'plan-css': parseCssSelectors('.cal-grid{display:grid}.st-ready{color:green}'),
    'mark-css': parseCssSelectors('.mk-paper{position:relative}.qmz-lg{width:9px}'),
    'class-css': parseCssSelectors('.book-wrap{overflow:auto}'),
    'todo-css': parseCssSelectors('.tdpage{display:block}'),
  };
  const lazyHeadClasses = Object.fromEntries(Object.entries(lazySels).map(([k, s]) => [k, new Set(s.flatMap(x => x.headClasses))]));
  const baseCssCls = new Set(['btn', 'dot']);
  const baseDom = { cls: new Set(['btn']), attrs: new Set(['data-raw']), ids: new Set() };

  // 1. Clean inputs pass
  assert.doesNotThrow(() => verifyCssCoverage({
    lazyHeadClasses, lazySels, baseCssCls, baseDom,
    bootSources: [{ file: 'next/src/app/shell.jsx', src: '<button class="btn" />' }],
    entries: [{ label: 'CHUNKS.mark', mask: 2, sources: [{ file: 'next/src/app/screens/mark.jsx', src: '<div class="mk-paper" />' }] }],
  }));

  // 2. Boot module using lazy-only class -> MUST FAIL BUILD
  assert.throws(() => verifyCssCoverage({
    lazyHeadClasses, lazySels, baseCssCls, baseDom,
    bootSources: [{ file: 'next/src/app/shell.jsx', src: '<div class="book-wrap" />' }],
    entries: [],
  }), /boot next\/src\/app\/shell\.jsx uses \.book-wrap from lazy class-css/);

  // 3. Route/part using lazy-only class without requesting sheet -> MUST FAIL BUILD
  assert.throws(() => verifyCssCoverage({
    lazyHeadClasses, lazySels, baseCssCls, baseDom,
    bootSources: [],
    entries: [{ label: 'PARTS.dialog', mask: 0, sources: [{ file: 'next/src/app/help/d.jsx', src: '<div class="tdpage" />' }] }],
  }), /PARTS\.dialog uses \.tdpage from lazy todo-css without requesting it/);

  // 4. Route/part using dynamic class prefix matching lazy-only class without requesting sheet -> MUST FAIL BUILD
  assert.throws(() => verifyCssCoverage({
    lazyHeadClasses, lazySels, baseCssCls, baseDom,
    bootSources: [],
    entries: [{ label: 'PARTS.quick', mask: 0, sources: [{ file: 'next/src/app/x.jsx', src: `<div class={'qmz-' + sz} />` }] }],
  }), /PARTS\.quick uses prefix "qmz-\*" matching \.qmz-lg from lazy mark-css without requesting it/);
});
