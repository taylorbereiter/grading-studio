// Two independent browser stores, two device ids and a single in-memory Drive.
// The clock really runs. Only the synthetic PDFs and invented keys below travel.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { launch } = require('../../../test/helpers/chrome');
const { plant, appReady, openZip, settle } = require('../../../test/helpers/app');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures');
const { serveBuild } = require('../../../test/helpers/steady');
const { fakeDrive } = require('./fakedrive');

const keys = ['Alpha Fixture', 'Beta Fixture'], paths = keys.map(k => k + '/Draft.pdf');
const pause = ms => new Promise(r => setTimeout(r, ms));
let browser, site, id, bins, seed;
before(async () => {
  browser = await launch({ args: ['--disable-gpu'] });
  site = await serveBuild({ index: fs.readFileSync(path.join(__dirname, '../../../classic/index.html'), 'utf8') });
  bins = {};
  for (const [i, file] of paths.entries()) bins[file] = await makePaper({ title: 'Example ' + i, pages: 3 });
  // Ask the real importer for the download id and setup. Both devices start
  // with precisely these bytes and no marks.
  const ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  try {
    const lib = JSON.stringify({ classes: [], loose: { id: '', units: [] }, seed2627: true });
    await p.goto(site.url + 'blank'); await plant(p, { ls: { 'gs.lib': lib } });
    await p.goto(site.url); await appReady(p); await openZip(p, zipOf(bins));
    await p.evaluate(() => __gs.saveNow()); await settle(p);
    id = await p.evaluate(() => __gs.state().batch.id);
    const work = await p.evaluate(k => JSON.parse(localStorage.getItem(k)), id);
    assert.deepEqual(work.s, {});
    const entries = paths.map(path => ({ path, data: { __b: path } }));
    seed = { bins, ls: { 'gs.lib': lib, 'gs.gEmail': JSON.stringify('teacher@example.com') },
      idb: { 'grading-studio-keep': { version: 2, stores: {
        papers: [[id, { id, label: 'Draft', entries }]], edits: [], work: [[id, work]],
        meta: [[id, { id, name: 'Draft', t: work.t, papers: true, n: keys.length }]],
      } } } };
  } finally { await ctx.close(); }
});
after(async () => { await browser?.close(); await site?.close(); });

async function until(f, message, ms = 10000) {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await f()) return Date.now() - start; await pause(40); }
  assert.fail(message);
}
async function device(t, D, phone = false, old = false) {
  const ctx = await browser.createBrowserContext(), p = await ctx.newPage(), errors = [];
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  p.on('pageerror', e => errors.push(e.message));
  await p.setBypassServiceWorker(true); await D.hook(p);
  // A foldable phone used open for marking. The width is not its identity.
  await p.setViewport({ width: phone ? 980 : 1440, height: 860, hasTouch: phone });
  await p.goto(site.url + 'blank');
  await plant(p, { ...seed, ls: { ...seed.ls, 'gs.phone': phone ? '1' : '0', 'gsc.dev': phone ? 'mobile' : 'desk' } });
  if (old) {
    await p.goto(site.url); await appReady(p);
    await p.evaluate(async id => { await __gs.gIn(); await __gs.syncNow(); await __gs.reopenKept(id); }, id);
    await settle(p);
  } else {
    await p.goto(site.url + 'next/#/mark/' + encodeURIComponent(id));
    await p.waitForFunction(() => window.__mark?.ready && __mark.read && __mark.state().pages[0]?.bmp && localStorage.getItem('gs.syncAt'));
    assert.equal(await p.evaluate(() => document.hidden), false);
  }
  return p;
}
async function pair(t, D = fakeDrive()) {
  const a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'papers listed');
  const b = await device(t, D, true);
  return { a, b, D };
}
const onDrive = (D, student = 0) => D.file().work[id].s[keys[student]];
const calls = (D, page, op) => D.calls.filter(x => x.page === page && x.op === op);
async function point(p, page = 0, x = 160) {
  return p.evaluate((page, x) => {
    const pg = __mark.state().pages[page];
    pg.canvas.scrollIntoView({ block: 'center' });
    const r = pg.canvas.getBoundingClientRect();
    return [r.left + x * pg.s, r.top + 360 * pg.s];
  }, page, x);
}
async function tick(p, page = 0, x) {
  await p.click('.mk-tools [data-tool="check"]');
  const pt = await point(p, page, x), start = Date.now();
  await p.mouse.click(...pt);
  return start;
}

test('two visible marking devices check versions, batch saves and fetch a changed revision automatically', async t => {
  const { a, b, D } = await pair(t);
  await until(() => calls(D, b, 'version').length >= 3, 'visible phone checked');
  const before = calls(D, b, 'read').length;
  await pause(2250);
  assert.equal(calls(D, b, 'read').length, before, 'unchanged version costs no media read');
  D.calls.length = 0;
  const start = await tick(a);
  await tick(a, 0, 260);
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length === 2, 'both marks sent', 4000);
  assert.equal(calls(D, a, 'write').length, 1);
  await until(() => calls(D, b, 'read').length, 'other device noticed the upload', 3000);
  t.diagnostic('Edit to automatic download ' + (Date.now() - start) + ' ms');
  assert.ok(!D.calls.some(c => c.page === b && c.method === 'POST'), 'phone sent no papers');
});

test('a competing write between the version check and PATCH makes the writer merge again', async t => {
  const D = fakeDrive(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'initial upload complete');
  let raced;
  D.intercept = call => {
    if (call.op !== 'write' || raced) return;
    raced = call;
    const f = D.file();
    f.work[id].s[keys[1]] = { f: {}, h: {}, g: { rubric: [], points: '', comment: 'A second device' }, v: { mobile: 1 } };
    D.body = JSON.stringify(f); D.etag++;
  };
  await tick(a);
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length, 'writer retried');
  assert.ok(raced.match); assert.equal(D.refused, 1);
  assert.equal(onDrive(D, 1).g.comment, 'A second device');
});

test('a failed read after seeing a new version retries the same revision, respecting Retry-After', async t => {
  const { a, b, D } = await pair(t);
  let failedAt;
  D.intercept = call => {
    if (call.page === b && call.op === 'read' && !failedAt) {
      failedAt = call.at;
      return { status: 429, headers: { 'Retry-After': '6' } };
    }
  };
  await tick(a);
  await until(() => failedAt, 'first request was throttled');
  const rev = D.etag;
  await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  await until(() => calls(D, b, 'read').some(c => c.at > failedAt), 'same version fetched again');
  const retry = D.calls.find(c => c.page === b && c.at > failedAt);
  assert.ok(retry.at - failedAt >= 5950, 'focus respects server pause');
  await pause(250);
  assert.equal(D.etag, rev);
});

test('an offline edit stays here and is sent on reconnect without another edit', async t => {
  const D = fakeDrive(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'papers listed');
  await a.setOfflineMode(true);
  await a.waitForFunction(() => !navigator.onLine);
  await tick(a);
  await a.waitForFunction((k, s) => JSON.parse(localStorage.getItem(k) || '{}').s?.[s]?.v?.desk, {}, id, keys[0]);
  const n = D.calls.length;
  await pause(2250);
  assert.equal(D.calls.length, n, 'no polling or sending offline');
  assert.equal(onDrive(D), undefined);
  await a.setOfflineMode(false);
  await until(() => onDrive(D)?.f[paths[0]]?.[0].length, 'reconnected', 4000);
});
