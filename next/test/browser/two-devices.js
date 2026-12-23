// Two browsers with stores and device ids of their own, a laptop (desk) and a phone (mobile), sharing one pretend Drive, with the same
// download of three made-up students open on both. The direct link is left out unless a test puts one in, so everything goes by Drive.
// The steps drive-live.test.js proves itself with, for the files that ask about what a teacher sees.
const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { launch } = require('../../../test/helpers/chrome');
const { plant, appReady, openZip, settle } = require('../../../test/helpers/app');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures');
const { serveBuild } = require('../../../test/helpers/steady');
const { fakeDrive } = require('./fakedrive');

const keys = ['Alpha Fixture', 'Beta Fixture', 'Gamma Fixture'], paths = keys.map(k => k + '/Draft.pdf');
const pause = ms => new Promise(r => setTimeout(r, ms));
const T = { keys, paths, pause, fakeDrive };
T.start = () => {
  before(async () => {
    T.browser = await launch({ args: ['--disable-gpu'] });
    T.site = await serveBuild({ index: fs.readFileSync(path.join(__dirname, '../../../classic/index.html'), 'utf8') });
    const bins = {};
    for (const [i, file] of paths.entries()) bins[file] = await makePaper({ title: 'Example ' + i, pages: 3 });
    const ctx = await T.browser.createBrowserContext(), p = await ctx.newPage();
    try {
      const lib = JSON.stringify({ classes: [], loose: { id: '', units: [] }, seed2627: true });
      await p.goto(T.site.url + 'blank'); await plant(p, { ls: { 'gs.lib': lib } });
      await p.goto(T.site.url); await appReady(p); await openZip(p, zipOf(bins));
      await p.evaluate(() => __gs.saveNow()); await settle(p);
      const id = T.id = await p.evaluate(() => __gs.state().batch.id), work = await p.evaluate(k => JSON.parse(localStorage.getItem(k)), id);
      T.seed = { bins, ls: { 'gs.lib': lib, 'gs.gEmail': JSON.stringify('teacher@example.com') },
        idb: { 'grading-studio-keep': { version: 2, stores: {
          papers: [[id, { id, label: 'Draft', entries: paths.map(path => ({ path, data: { __b: path } })) }]], edits: [], work: [[id, work]],
          meta: [[id, { id, name: 'Draft', t: work.t, papers: true, n: keys.length }]],
        } } } };
    } finally { await ctx.close(); }
  });
  after(async () => { await T.browser?.close(); await T.site?.close(); });
};
T.until = async (f, message, ms = 10000) => {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await f()) return Date.now() - start; await pause(40); }
  assert.fail(message);
};
const outputs = () => Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, '../../../dist/meta.json'), 'utf8')).outputs);
const chunk = entry => path.basename(outputs().find(([, o]) => o.entryPoint === entry)[0]);
// opts: phone, w and h, ls (more of this browser's settings), before(p) before the first page, at (the address), wait false (no paper)
T.device = async (t, D, opts = {}) => {
  const ctx = await T.browser.createBrowserContext(), p = await ctx.newPage(), errors = [], phone = !!opts.phone;
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  p.on('pageerror', e => errors.push(e.message));
  D.module ||= { file: chunk('next/src/whole/live-transport.js'), js: "export function connect() { return { state: () => 'none', send: () => false, onRecord() {}, stop() {} }; }" };
  await p.setBypassServiceWorker(true); await D.hook(p, u => D.serve?.(u));
  await opts.before?.(p);
  await p.setViewport({ width: opts.w || (phone ? 390 : 1440), height: opts.h || (phone ? 844 : 900), hasTouch: phone, isMobile: phone });
  await p.goto(T.site.url + 'blank');
  await plant(p, { ...T.seed, idb: D.idb || T.seed.idb, ls: { ...T.seed.ls, ...D.ls, 'gs.phone': phone ? '1' : '0', 'gsc.dev': phone ? 'mobile' : 'desk', ...opts.ls } });
  await p.goto(T.site.url + 'next/' + (opts.at ?? '#/mark/' + encodeURIComponent(T.id)));
  if (opts.wait !== false) await T.open(p, true);
  return p;
};
T.open = (p, synced) => p.waitForFunction(synced => window.__mark?.ready && __mark.read && __mark.state().pages[0]?.bmp && (!synced || localStorage.getItem('gs.syncAt')), {}, !!synced);
T.go = async p => { await p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, T.id); await T.open(p); };
T.pair = async (t, D = fakeDrive(), a = {}, b = {}) => {
  const laptop = await T.device(t, D, a);
  await T.until(() => D.file()?.files?.[T.id], 'papers listed');
  return { a: laptop, b: await T.device(t, D, { phone: true, ...b }), D };
};
T.onDrive = (D, student = 0) => D.file().work[T.id].s[keys[student]];
T.calls = (D, p, op) => D.calls.filter(x => x.page === p && (!op || x.op === op));
T.pick = async (p, i) => {
  await p.evaluate(i => document.querySelector('.mk-row[data-st="' + i + '"]').click(), i);
  await p.waitForFunction(i => __mark.ready && __mark.state().cur === i && __mark.state().pages[0]?.bmp, {}, i);
};
T.score = (p, v, row = 0) => p.evaluate((row, v) => document.querySelector('.mk-crit[data-row="' + row + '"] [data-v="' + v + '"]').click(), row, v);
T.comment = async (p, text) => { await p.focus('.mk-cmt'); await p.keyboard.type(text); await p.keyboard.press('Escape'); };
// what is on the screen's own copy of a student: the first two rows and the comment
T.grade = (p, i = 0) => p.evaluate(i => { const g = __mark.state().batch.students[i].grade; return [g.rubric[0] ?? null, g.rubric[1] ?? null, g.comment || '']; }, i);
T.cur = p => p.evaluate(() => __mark.state().cur);
T.stored = p => p.evaluate(id => new Promise((resolve, reject) => {
  const open = indexedDB.open('grading-studio-keep');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result, read = db.transaction('work').objectStore('work').get(id);
    read.onerror = () => { db.close(); reject(read.error); };
    read.onsuccess = () => { db.close(); resolve(read.result || null); };
  };
}), T.id);
// the lazy sync module the page itself is using, as window.drive
T.observe = async p => {
  await p.evaluate(async file => {
    const entry = performance.getEntriesByType('resource').find(e => e.name.endsWith('/' + file));
    window.drive = await import(entry.name);
  }, chunk('next/src/whole/drive.js'));
};
T.sync = p => p.evaluate(() => drive.syncNow());
T.state = p => p.evaluate(() => drive.syncState());
// what the screen says of trouble with the sync (app/saving/sync-chip.jsx), or null
T.chip = p => p.evaluate(() => { const c = document.querySelector('.sync-chip'); return c && [c.dataset.synct, c.innerText.trim()]; });
T.asks = p => p.evaluate(() => drive.S.questions?.asks.length || 0);
// hidden and shown again, as a phone put down or a tab left is
T.hide = (p, on) => p.evaluate(on => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => on ? 'hidden' : 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
}, on);
module.exports = T;
