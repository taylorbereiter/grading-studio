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
let browser, site, id, otherId, bins, seed;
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
    otherId = await p.evaluate((path, size) => __gs.batchIdOf([{ path, file: { size } }]), paths[0], bins[paths[0]].length);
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
async function device(t, D, phone = false) {
  const ctx = await browser.createBrowserContext(), p = await ctx.newPage(), errors = [];
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  p.on('pageerror', e => errors.push(e.message));
  await p.setBypassServiceWorker(true); await D.hook(p);
  // A foldable phone used open for marking. The width is not its identity.
  await p.setViewport({ width: phone ? 980 : 1440, height: 860, hasTouch: phone, isMobile: phone });
  await p.goto(site.url + 'blank');
  await plant(p, { ...seed, idb: D.idb || seed.idb, ls: { ...seed.ls, ...D.ls, 'gs.phone': phone ? '1' : '0', 'gsc.dev': phone ? 'mobile' : 'desk' } });
  await p.goto(site.url + 'next/#/mark/' + encodeURIComponent(id));
  await p.waitForFunction(() => window.__mark?.ready && __mark.read && __mark.state().pages[0]?.bmp && localStorage.getItem('gs.syncAt'));
  assert.equal(await p.evaluate(() => document.hidden), false);
  return p;
}
async function pair(t, D = fakeDrive()) {
  const a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'papers listed');
  const b = await device(t, D, true);
  return { a, b, D };
}

const onDrive = (D, student = 0) => D.file().work[id].s[keys[student]];
const lockSave = p => p.evaluate(() => new Promise(resolve => {
  navigator.locks.request('gs-save', () => new Promise(done => { window.unlock = done; resolve(); }));
}));
const saveWaiting = p => p.evaluate(async () => (await navigator.locks.query()).pending.some(l => l.name === 'gs-save'));
async function comment(p, text) {
  await p.focus('.mk-cmt');
  await p.keyboard.type(text);
  await p.keyboard.press('Escape');
}
// Use the normal focus sync while staying on the current screen. In
// Settings press Sync now and check the actual "synced" line as well.
async function syncHere(p, D) {
  const before = (D.reads || 0);
  const at = await p.evaluate(() => localStorage.getItem('gs.syncAt'));
  const button = await p.$('[data-svsync]');
  if (button) {
    await p.waitForSelector('[data-svsync]:not([disabled])');
    await p.click('[data-svsync]');
  } else await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await until(() => (D.reads || 0) > before, 'this device read the file');
  await p.waitForFunction(at => localStorage.getItem('gs.syncAt') !== at, { timeout: 10000 }, at);
  if (button) await p.waitForFunction(() => document.querySelector('[data-svstate]')?.textContent === 'synced');
}
const scoreButton = '.mk-crit[data-row="0"] [data-v="3"]';
const scoreThree = p => p.$eval(scoreButton, el => el.click());
const gradeOnScreen = p => p.evaluate(selector => [
  document.querySelector(selector)?.getAttribute('aria-pressed') === 'true', document.querySelector('.mk-cmt')?.value,
], scoreButton);
const storedStudent = p => p.evaluate((id, key) => new Promise((resolve, reject) => {
  const open = indexedDB.open('grading-studio-keep');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result, read = db.transaction('work').objectStore('work').get(id);
    read.onerror = () => { db.close(); reject(read.error); };
    read.onsuccess = () => { db.close(); resolve(read.result?.s?.[key] || null); };
  };
}), id, keys[0]);
async function reopen(p, which = id) {
  await p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, which);
  await p.waitForFunction(id => window.__mark?.ready && __mark.read && __mark.state().batch?.id === id &&
    __mark.state().pages[0]?.bmp && document.querySelector('.mk-cmt'), {}, which);
}
function addSecondAssignment(D) {
  D.idb = structuredClone(seed.idb);
  const stores = D.idb['grading-studio-keep'].stores, work = stores.work[0][1];
  stores.papers.push([otherId, { id: otherId, label: 'Another draft', entries: [stores.papers[0][1].entries[0]] }]);
  stores.meta.push([otherId, { id: otherId, name: 'Another draft', t: work.t, papers: true, n: 1 }]);
  stores.work.push([otherId, structuredClone(work)]);
}
for (const [where, route, selector] of [
  ['Home', 'home', '.hello'], ['a class', 'class/c1', '.classpage .clh'],
  ['Settings', 'settings/saving', '[data-svsync]'], ['another assignment'],
]) test('a closed paper takes the phone score and comment while the laptop is on ' + where, async t => {
  const D = fakeDrive();
  if (!route) addSecondAssignment(D);
  if (route === 'class/c1') D.ls = { 'gs.lib': JSON.stringify({ ...JSON.parse(seed.ls['gs.lib']),
    classes: [{ id: 'c1', name: 'Example class', units: [], names: [] }] }) };
  const { a, b } = await pair(t, D);
  await a.evaluate(() => { window.detached = __mark.state().batch; });
  if (route) {
    await a.evaluate(route => { location.hash = '#/' + route; }, route);
    await a.waitForSelector(selector, { visible: true });
    assert.equal(await a.$('.markscreen'), null);
  } else await reopen(a, otherId);
  await scoreThree(b);
  await comment(b, 'Phone feedback');
  await b.evaluate(() => __mark.saved());
  await syncHere(b, D);
  const remote = onDrive(D).g;
  assert.deepEqual([remote.rubric[0], remote.comment], [3, 'Phone feedback']);
  await syncHere(a, D);
  // Check the full save *before* reopening could trigger another sync.
  const saved = (await storedStudent(a))?.g;
  assert.equal(await a.evaluate(() => window.detached.students[0].grade.comment), '', 'a detached batch was not updated');
  await reopen(a);
  assert.equal(await a.evaluate(() => !!window.detached && window.detached !== __mark.state().batch), true, 'same tab, new batch');
  const shown = await gradeOnScreen(a);
  assert.deepEqual({ stored: [saved?.rubric[0], saved?.comment], shown },
    { stored: [3, 'Phone feedback'], shown: [true, 'Phone feedback'] }, 'the completed sync updated storage and the reopened screen');
});

test('leaving with a delayed save keeps both sync and an immediate reopen behind that save', async t => {
  const D = fakeDrive(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'papers listed');
  await lockSave(a);
  try {
    await comment(a, 'Last change before leaving');
    await a.evaluate(() => { window.detached = __mark.state().batch; location.hash = '#/home'; });
    await a.waitForSelector('.hello');
    await until(() => saveWaiting(a), 'the leaving save is waiting on the write lock');
    const reads = (D.reads || 0);
    await a.evaluate(() => window.dispatchEvent(new Event('focus')));
    await a.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, id);
    await a.waitForSelector('.markscreen');
    await a.waitForFunction(async id => (await navigator.locks.query()).held.filter(l => l.name === 'gs-view-' + id).length === 2, {}, id);
    assert.equal(await a.evaluate(() => __mark.ready), false, 'the reopen did not read the pre-save copy');
    assert.equal((D.reads || 0), reads, 'sync is waiting too');
  } finally { await a.evaluate(() => window.unlock()); }
  await reopen(a);
  assert.deepEqual(await gradeOnScreen(a), [false, 'Last change before leaving']);
  await until(() => onDrive(D)?.g.comment === 'Last change before leaving', 'last change sent');
});

test('a failed final save keeps the real paper safe from Sync now until Try again succeeds', async t => {
  const { a, b, D } = await pair(t);
  // Fail the quick copy and the full write of the last local edit. Other
  // writes still work, so a sync reading the stale record could overwrite it.
  await a.evaluate((id, key) => {
    const put = IDBObjectStore.prototype.put, set = Storage.prototype.setItem;
    const full = () => { throw new DOMException('The disk is full', 'QuotaExceededError'); };
    Storage.prototype.setItem = function (k, v) { if (k === id) full(); return set.call(this, k, v); };
    IDBObjectStore.prototype.put = function (v, k) {
      if (this.name === 'work' && v.s?.[key]?.g?.comment) full();
      return put.call(this, v, k);
    };
    window.mend = () => { Storage.prototype.setItem = set; IDBObjectStore.prototype.put = put; };
  }, id, keys[0]);
  await comment(a, 'Unsaved draft');
  await a.evaluate(() => { location.hash = '#/settings/saving'; });
  await a.waitForSelector('[data-savebar="not"]');
  await a.waitForSelector('[data-svsync]:not([disabled])');
  await b.click('.mk-row[data-st="1"]');
  await b.waitForFunction(() => __mark.ready && __mark.state().cur === 1);
  await scoreThree(b);
  await b.evaluate(() => __mark.saved());
  await syncHere(b, D);
  assert.equal(onDrive(D, 1).g.rubric[0], 3);
  const at = await a.evaluate(() => localStorage.getItem('gs.syncAt'));
  await a.click('[data-svsync]');
  await a.waitForFunction(at => document.querySelector('[data-svstate]')?.textContent === 'not synced' ||
    localStorage.getItem('gs.syncAt') !== at, {}, at);
  assert.equal(await a.evaluate(() => localStorage.getItem('gs.syncAt')), at, 'the stale copy was not synced');
  assert.equal(await a.$eval('[data-svstate]', el => el.textContent), 'not synced');
  await a.evaluate(() => window.mend());
  await a.click('[data-saveretry]');
  await a.waitForSelector('[data-savebar]', { hidden: true });
  assert.equal((await storedStudent(a)).g.comment, 'Unsaved draft');
  await syncHere(a, D);
  assert.equal(onDrive(D).g.comment, 'Unsaved draft');
  assert.equal(onDrive(D, 1).g.rubric[0], 3);
  await reopen(a);
  assert.deepEqual(await gradeOnScreen(a), [false, 'Unsaved draft']);
  assert.equal(await a.evaluate(() => __mark.state().batch.students[1].grade.rubric[0]), 3);
});

test('a storage format refusal keeps the last edit for retry when the original format is available', async t => {
  const D = fakeDrive(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'papers listed');
  await a.evaluate(() => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) { return k === 'gs.dataV' ? '9999' : get.call(this, k); };
    window.mend = () => { Storage.prototype.getItem = get; };
  });
  await comment(a, 'Waiting for compatible storage');
  await a.waitForSelector('.mk-save[data-save="cannot:format"]');
  await a.evaluate(() => { location.hash = '#/settings/saving'; });
  await a.waitForSelector('[data-svsync]:not([disabled])');
  const at = await a.evaluate(() => localStorage.getItem('gs.syncAt'));
  await a.click('[data-svsync]');
  await a.waitForFunction(at => document.querySelector('[data-svstate]')?.textContent === 'not synced' ||
    localStorage.getItem('gs.syncAt') !== at, {}, at);
  assert.equal(await a.evaluate(() => localStorage.getItem('gs.syncAt')), at);
  assert.equal(await storedStudent(a), null);
  await a.evaluate(() => window.mend());
  await syncHere(a, D);
  assert.equal(onDrive(D)?.g.comment, 'Waiting for compatible storage');
  assert.equal((await storedStudent(a))?.g.comment, 'Waiting for compatible storage');
});
