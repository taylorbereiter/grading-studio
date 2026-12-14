// On-demand route CSS (next/src/app/css.js, next/build.js):
// 1. Cascade order is fixed regardless of navigation order or cold deep link, with identical computed styles.
// 2. A failed stylesheet retries once, never caches failure, never renders an unstyled screen, and recovers cleanly.
// 3. All hashed lazy sheets are precached in version.json / sw.js and load offline after one online visit.
// 4. Zero FOUC: a screen never mounts into <main> before its stylesheet has finished loading on a delayed network.
// Made-up data only (test/helpers/steady.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { gradingSeed, PLAN_SETUP } = require('../../../test/helpers/steady.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
const FIXED_ORDER = ['tokens', 'parts-css', 'shell-css', 'plan-css', 'mark-css', 'class-css', 'todo-css', 'focus-css', 'pages-css'];

const site = { block: null, delay: null, offline: false, hits: {} };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html';
    const m = /^\/(index\.html|planner\.html|sw\.js|version\.json|manifest\.webmanifest|icons\/[\w-]+\.png|dist\/[\w-]+\.(js|css|woff2|webp))$/.exec(p);
    const rel = m && m[1], f = rel && path.join(ROOT, rel);
    if (!rel || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    site.hits[rel] = (site.hits[rel] || 0) + 1;
    if (site.offline) { res.writeHead(503); return res.end(); }
    if (site.block && site.block.test(rel)) { res.writeHead(503); return res.end(); }
    const send = () => {
      res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()], 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(f));
    };
    if (site.delay && site.delay.rx.test(rel)) setTimeout(send, site.delay.ms); else send();
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}

let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

async function openSeeded(hash) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(srv.url + 'blank');
  const seed = gradingSeed();
  seed.idb['gs-lessons'] = { version: 1, stores: { lessons: [], kv: [['setup', PLAN_SETUP]] } };
  await plant(p, seed);
  await p.goto(srv.url + hash);
  await p.waitForSelector('[data-shell-nav]', { timeout: 30000 });
  return { ctx, p, errors };
}

function sheetOrder(p) {
  return p.evaluate(() => [...document.head.querySelectorAll('link[rel="stylesheet"]')].map(l => {
    if (l.dataset.css) return l.dataset.css;
    const m = /dist\/([\w-]+?)(?:-[0-9a-f]{8})?\.css$/.exec(l.getAttribute('href') || '');
    return m ? m[1] : l.getAttribute('href');
  }));
}

function assertSubOrder(order) {
  let prev = -1;
  for (const name of order) {
    const idx = FIXED_ORDER.indexOf(name);
    assert.ok(idx > prev, `stylesheet order violation: ${name} after index ${prev} in [${order.join(', ')}]`);
    prev = idx;
  }
}

async function sampleStyles(p) {
  return p.evaluate(() => {
    const pick = (sel, props) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return Object.fromEntries(props.map(k => [k, cs[k]]));
    };
    return {
      saved: pick('.saved', ['display', 'fontSize', 'flexWrap', 'color']),
      savedIcon: pick('.saved .i', ['color']),
      grow: pick('.side .grow', ['flexGrow']),
      book: pick('table.book', ['borderCollapse', 'fontSize', 'width']),
      lhead: pick('.lhead', ['display', 'alignItems', 'marginBottom']),
      calGrid: pick('.cal .cr', ['display', 'borderTopStyle']),
    };
  });
}

test('fixed cascade order and identical computed styles across different navigation orders and cold deep link', async () => {
  Object.assign(site, { block: null, delay: null, offline: false, hits: {} });
  const clsId = gradingSeed().ls['gs.lib'] ? JSON.parse(gradingSeed().ls['gs.lib']).classes[0].id : 'c1';

  // Path A: Calendar -> Todo -> Class Grades
  const a = await openSeeded('#/calendar/class');
  await a.p.waitForSelector('.cal.byclass', { timeout: 30000 });
  const calA = await sampleStyles(a.p);
  assertSubOrder(await sheetOrder(a.p));
  await a.p.evaluate(() => { location.hash = '#/todo'; });
  await a.p.waitForSelector('.tdpage', { timeout: 30000 });
  assertSubOrder(await sheetOrder(a.p));
  await a.p.evaluate(id => { location.hash = '#/class/' + id + '/grades'; }, clsId);
  await a.p.waitForSelector('.book-wrap', { timeout: 30000 });
  const orderA = await sheetOrder(a.p);
  assertSubOrder(orderA);
  const gradesA = await sampleStyles(a.p);
  await a.ctx.close();

  // Path B: Todo -> Class Grades -> Calendar (reverse order)
  const b = await openSeeded('#/todo');
  await b.p.waitForSelector('.tdpage', { timeout: 30000 });
  assertSubOrder(await sheetOrder(b.p));
  await b.p.evaluate(id => { location.hash = '#/class/' + id + '/grades'; }, clsId);
  await b.p.waitForSelector('.book-wrap', { timeout: 30000 });
  assertSubOrder(await sheetOrder(b.p));
  const gradesB = await sampleStyles(b.p);
  await b.p.evaluate(() => { location.hash = '#/calendar/class'; });
  await b.p.waitForSelector('.cal.byclass', { timeout: 30000 });
  const orderB = await sheetOrder(b.p);
  assertSubOrder(orderB);
  const calB = await sampleStyles(b.p);
  await b.ctx.close();

  // Path C: Cold deep link directly to Class Grades
  const c = await openSeeded('#/class/' + clsId + '/grades');
  await c.p.waitForSelector('.book-wrap', { timeout: 30000 });
  assertSubOrder(await sheetOrder(c.p));
  const gradesC = await sampleStyles(c.p);
  await c.ctx.close();

  assert.deepEqual(orderA, orderB, 'exact <head> stylesheet order matches regardless of visit order');
  assert.deepEqual(gradesA, gradesB, 'Class Grades computed styles match across navigation orders');
  assert.deepEqual(gradesA, gradesC, 'Class Grades computed styles match cold deep link');
  assert.deepEqual(calA, calB, 'Calendar computed styles match across navigation orders');
  assert.deepEqual(a.errors, []); assert.deepEqual(b.errors, []); assert.deepEqual(c.errors, []);
});

test('failed stylesheet retries once, never caches failure or renders unstyled, and recovers on retry', async () => {
  Object.assign(site, { block: /^dist\/class-css-/, delay: null, offline: false, hits: {} });
  const clsId = gradingSeed().ls['gs.lib'] ? JSON.parse(gradingSeed().ls['gs.lib']).classes[0].id : 'c1';
  const { ctx, p } = await openSeeded('#/home');
  await p.waitForSelector('[data-home="say"]', { timeout: 30000 });
  // Navigate to Class Grades while class-css is blocked
  await p.evaluate(id => { location.hash = '#/class/' + id + '/grades'; }, clsId);
  await p.waitForFunction(() => document.querySelectorAll('.toast, [role="status"]').length > 0 && [...document.querySelectorAll('.toast, [role="status"]')].some(el => /couldn.?t load|failed|reload|try again/i.test(el.textContent)), { timeout: 15000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 400));
  const classKey = Object.keys(site.hits).find(k => k.startsWith('dist/class-css-'));
  assert.ok(classKey, 'class-css was requested');
  assert.equal(site.hits[classKey], 2, 'failed stylesheet retried exactly once');
  const stateWhileBlocked = await p.evaluate(() => ({
    hasLink: !!document.head.querySelector('link[data-css="class-css"]'),
    hasBook: !!document.querySelector('.book-wrap'),
  }));
  assert.equal(stateWhileBlocked.hasLink, false, 'failed <link> was removed from <head>');
  assert.equal(stateWhileBlocked.hasBook, false, 'Class Grades did not render unstyled while its CSS failed');

  // Unblock and navigate again -> must retry and succeed!
  site.block = null;
  await p.evaluate(() => { location.hash = '#/home'; });
  await p.waitForSelector('[data-home="say"]', { timeout: 15000 });
  await p.evaluate(id => { location.hash = '#/class/' + id + '/grades'; }, clsId);
  await p.waitForSelector('.book-wrap', { timeout: 30000 });
  const styled = await p.evaluate(() => ({
    sheet: !!document.head.querySelector('link[data-css="class-css"]')?.sheet,
    spacing: getComputedStyle(document.querySelector('table.book')).borderSpacing,
    sticky: getComputedStyle(document.querySelector('table.book thead th')).position,
  }));
  assert.deepEqual(styled, { sheet: true, spacing: '0px 0px', sticky: 'sticky' }, 'Class Grades renders fully styled after recovery');
  await ctx.close();
});

test('zero FOUC: route never mounts before its delayed stylesheet finishes loading', async () => {
  Object.assign(site, { block: null, delay: { rx: /^dist\/class-css-/, ms: 250 }, offline: false, hits: {} });
  const clsId = gradingSeed().ls['gs.lib'] ? JSON.parse(gradingSeed().ls['gs.lib']).classes[0].id : 'c1';
  const { ctx, p, errors } = await openSeeded('#/home');
  await p.waitForSelector('[data-home="say"]', { timeout: 30000 });
  await p.evaluate(() => {
    window.__fouc = false;
    const obs = new MutationObserver(() => {
      if (document.querySelector('.book-wrap')) {
        const l = document.head.querySelector('link[data-css="class-css"]');
        if (!l || !l.sheet) window.__fouc = true;
      }
    });
    obs.observe(document.querySelector('main'), { childList: true, subtree: true });
  });
  await p.evaluate(id => { location.hash = '#/class/' + id + '/grades'; }, clsId);
  await p.waitForSelector('.book-wrap', { timeout: 30000 });
  assert.equal(await p.evaluate(() => window.__fouc), false, 'Class Grades did not mount before class-css applied');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('all hashed lazy stylesheets are in version.json and load offline via service worker', async () => {
  Object.assign(site, { block: null, delay: null, offline: false, hits: {} });
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  for (const prefix of ['dist/plan-css-', 'dist/mark-css-', 'dist/class-css-', 'dist/todo-css-']) {
    const key = Object.keys(ver.sums).find(k => k.startsWith(prefix) && k.endsWith('.css'));
    assert.ok(key, `${prefix}*.css present in version.json sums`);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, key))).digest('hex');
    assert.equal(ver.sums[key], actual, `${key} SHA-256 matches disk`);
  }

  const { ctx, p, errors } = await openSeeded('#/home');
  await p.waitForSelector('[data-home="say"]', { timeout: 30000 });
  // Wait for service worker precache to complete on first online visit
  await p.waitForFunction(async b => {
    const has = (await caches.keys()).includes('gs-app-2');
    if (!has) return false;
    const r = await (await caches.open('gs-app-2')).match(new URL('version.json', location.href).href);
    return !!r && (await r.json()).build === b;
  }, { timeout: 60000, polling: 200 }, ver.build);

  // Go offline (server returns 503 for everything)
  site.offline = true;
  await p.evaluate(() => { location.hash = '#/calendar/class'; });
  await p.waitForSelector('.cal.byclass', { timeout: 30000 });
  assert.equal(await p.$eval('.cal .cr', el => getComputedStyle(el).display), 'grid', 'Calendar styled offline');
  await p.evaluate(() => { location.hash = '#/todo'; });
  await p.waitForSelector('.tdpage', { timeout: 30000 });
  assert.equal(await p.$eval('.tdgrid', el => getComputedStyle(el).display), 'grid', 'To do styled offline');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('blocked lazy command bar chunk shows load-failure toast and recovers on next press', async () => {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'meta.json'), 'utf8'));
  const cmdChunk = Object.entries(meta.outputs)
    .filter(([, o]) => (o.entryPoint || '').endsWith('next/src/ui/cmdbar.jsx') || Object.keys(o.inputs || {}).some(i => i.endsWith('next/src/ui/cmdbar.jsx')))
    .map(([f]) => path.basename(f));
  assert.ok(cmdChunk.length >= 1, 'located cmdbar chunk in dist/meta.json');
  const rx = new RegExp('^dist/(?:' + cmdChunk.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')$');

  Object.assign(site, { block: rx, delay: null, offline: false, hits: {} });
  const { ctx, p, errors } = await openSeeded('#/home');
  await p.waitForSelector('[data-home="say"]', { timeout: 30000 });
  await p.click('button.find');
  await p.waitForFunction(() => [...document.querySelectorAll('.toast, [role="status"]')].some(el => /couldn.?t load|failed|reload|try again/i.test(el.textContent)), { timeout: 15000 });
  assert.equal(await p.$('dialog.cmd[open]'), null, 'command bar did not open while chunk was blocked');

  site.block = null;
  await p.click('button.find');
  await p.waitForSelector('dialog.cmd[open]', { timeout: 15000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});
