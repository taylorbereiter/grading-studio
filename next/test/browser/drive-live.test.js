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
async function ink(p, page = 0, student = 0) {
  return p.evaluate((i, n) => __mark.state().batch.students[i].files[0].marks[n]?.length || 0, student, page);
}
async function comment(p, text) {
  await p.focus('.mk-cmt');
  await p.keyboard.type(text);
  await p.keyboard.press('Escape');
}
async function undo(p, redo = false) {
  await p.keyboard.down('Control');
  if (redo) await p.keyboard.down('Shift');
  await p.keyboard.press('z');
  if (redo) await p.keyboard.up('Shift');
  await p.keyboard.up('Control');
}
async function pick(p, i) {
  await p.evaluate(i => document.querySelector('.mk-row[data-st="' + i + '"]').click(), i);
  await p.waitForFunction(i => __mark.ready && __mark.state().cur === i && __mark.state().pages[0]?.bmp, {}, i);
}
async function watchInk(p, page = 0, x = 160) {
  await p.evaluate((n, x) => {
    const pg = __mark.state().pages[n], c = pg.canvas, ctx = c.getContext('2d'), k = c.width / (pg.W + pg.side);
    const box = () => ctx.getImageData((x - 18) * k, 342 * k, 36 * k, 36 * k).data;
    const old = box();
    window.sawInk = 0;
    function frame() {
      if (pg.marks().length && box().some((v, i) => v !== old[i])) {
        window.sawInk = performance.timeOrigin + performance.now();
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, page, x);
}

test('two visible marking devices check versions, batch saves and fetch a changed revision automatically', async t => {
  const { a, b, D } = await pair(t);
  await until(() => calls(D, b, 'version').length >= 3, 'visible phone checked');
  const before = calls(D, b, 'read').length;
  await pause(2250);
  assert.equal(calls(D, b, 'read').length, before, 'unchanged version costs no media read');
  D.calls.length = 0;
  await watchInk(b);
  const start = await tick(a);
  await tick(a, 0, 260);
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length === 2, 'both marks sent', 4000);
  assert.equal(calls(D, a, 'write').length, 1);
  await until(() => calls(D, b, 'read').length, 'other device noticed the upload', 3000);
  await until(async () => await ink(b) === 2 && await b.evaluate(() => !!window.sawInk), 'both marks visible on the open paper', 1800);
  const delay = Math.round(await b.evaluate(() => window.sawInk) - start);
  t.diagnostic('Drive edit to visible ink ' + delay + ' ms');
  assert.ok(delay < 5000);
  const revision = D.etag;
  await pause(2500);
  assert.equal(D.etag, revision, 'taking ink in does not re-upload the work');
  assert.ok(!D.calls.some(c => c.page === b && c.method === 'POST'), 'phone sent no papers');
});

test('simultaneous marks on different pages of one paper converge and undo leaves the other device’s mark', async t => {
  const { a, b, D } = await pair(t);
  await Promise.all([tick(a), tick(b, 2)]);
  const both = () => onDrive(D)?.f[paths[0]]?.[0]?.length && onDrive(D)?.f[paths[0]]?.[2]?.length;
  await until(both, 'both pages on Drive');
  await until(async () => await ink(a, 2) && await ink(b), 'both devices received the other page');
  await undo(a);
  await until(async () => !await ink(a) && await ink(a, 2), 'undo removed just the local mark');
  await until(async () => !await ink(b) && await ink(b, 2), 'undo reached the other paper');
  await undo(a, true);
  await until(both, 'redo restored both pages on Drive');
});

test('incoming ink on the same page survives local undo and an incoming change during redo', async t => {
  const { a, b } = await pair(t);
  await Promise.all([tick(a, 0, 150), tick(b, 0, 320)]);
  await until(async () => await ink(a) === 2 && await ink(b) === 2, 'both checks on the same page');
  await undo(a);
  await until(async () => await ink(a) === 1 && await ink(b) === 1, 'local undo on both devices');
  assert.ok(await a.evaluate(() => __mark.state().pages[0].marks()[0].x > 300));
  await tick(b, 0, 410);
  await until(async () => await ink(a) === 2, 'another remote mark');
  await undo(a, true);
  assert.equal(await ink(a), 3, 'redo kept both remote marks');
});

test('two different comments on the same student stay separate for the teacher to choose', async t => {
  const { a, b, D } = await pair(t);
  const first = 'First draft', second = 'Another draft';
  await Promise.all([comment(a, first), comment(b, second)]);
  await until(() => onDrive(D)?.g.comment, 'one device sent its draft');
  const other = onDrive(D).g.comment === first ? b : a;
  await other.evaluate(() => window.dispatchEvent(new Event('focus')));
  await pause(300);
  assert.equal(await a.$eval('.mk-cmt', el => el.value), first);
  assert.equal(await b.$eval('.mk-cmt', el => el.value), second);
  await other.evaluate(() => { location.hash = '#/settings/saving'; });
  await other.waitForSelector('[data-svdrivedecide]', { timeout: 6000 });
  await other.click('[data-svdrivedecide]');
  await other.waitForSelector('.cf-row');
  assert.equal(await other.$$eval('.cf-row', rows => rows.length), 1);
  const words = await other.$eval('.cf-row', el => el.textContent);
  assert.ok(words.includes(first) && words.includes(second), 'both versions shown');
});

test('concurrent edits to different students arrive without changing the selected student', async t => {
  const { a, b, D } = await pair(t);
  await pick(b, 1);
  await Promise.all([tick(a), tick(b)]);
  await until(() => onDrive(D)?.f[paths[0]] && onDrive(D, 1)?.f[paths[1]], 'both students reached Drive');
  await until(async () => await ink(b) && await ink(a, 0, 1), 'both students on both devices');
  assert.deepEqual(await Promise.all([a, b].map(p => p.evaluate(() => __mark.state().cur))), [0, 1]);
});

test('a comment in progress keeps its focus and caret, then takes ink without moving the paper', async t => {
  const { a, b, D } = await pair(t);
  await a.focus('.mk-cmt');
  await a.keyboard.type('Keep writing');
  const scroll = await a.evaluate(() => {
    const s = __mark.state(), box = document.activeElement;
    box.setSelectionRange(4, 4);
    const paper = document.querySelector('.mk-paper');
    paper.scrollTop = 420;
    window.beforeInk = { paper, canvas: s.pages[0].canvas, zoom: s.zoom, box };
    return paper.scrollTop;
  });
  await tick(b, 0, 235);
  await until(() => onDrive(D)?.f[paths[0]], 'new ink on Drive');
  await a.evaluate(() => window.dispatchEvent(new Event('focus')));
  await pause(500);
  assert.deepEqual(await a.evaluate(() => {
    const { box } = window.beforeInk;
    return [document.activeElement === box, box.value, box.selectionStart, box.selectionEnd];
  }), [true, 'Keep writing', 4, 4]);
  assert.equal(await ink(a), 0);
  await a.keyboard.type(' on'); await a.keyboard.press('Escape');
  await until(() => ink(a), 'ink after leaving the box');
  await until(async () => await b.$eval('.mk-cmt', el => el.value) === 'Keep on writing', 'comment on the other device');
  assert.deepEqual(await a.evaluate(() => {
    const s = __mark.state(), old = window.beforeInk;
    return [old.paper.isConnected, s.pages[0].canvas === old.canvas, old.zoom === s.zoom, old.paper.scrollTop, old.box.value];
  }), [true, true, true, scroll, 'Keep on writing']);
  assert.equal(onDrive(D).g.comment, 'Keep on writing');
});

test('a copy using the previous sync can read a new mark and send back a comment', async t => {
  const D = fakeDrive(), a = await device(t, D);
  await tick(a);
  await until(() => onDrive(D)?.f[paths[0]], 'new client saved a mark');
  const old = await device(t, D, true, true);
  assert.equal(await old.evaluate(() => __gs.state().batch.students[0].files[0].marks[0].length), 1);
  await old.evaluate(() => {
    __gs.state().batch.students[0].grade.comment = 'Earlier client';
    return __gs.saveNow();
  });
  await settle(old); await old.evaluate(() => __gs.syncNow());
  await until(async () => await a.$eval('.mk-cmt', el => el.value) === 'Earlier client', 'the open new client took the old comment');
  assert.equal(await ink(a), 1);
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
  assert.equal(await a.evaluate(() => __mark.state().batch.students[1].grade.comment), 'A second device');
});

test('an edit started while the receiving save lock is busy cannot be overwritten', async t => {
  const { a, b, D } = await pair(t);
  await b.evaluate(() => new Promise(resolve => {
    navigator.locks.request('gs-save', () => new Promise(done => { window.unlock = done; resolve(); }));
  }));
  await tick(a);
  await until(() => onDrive(D)?.f[paths[0]], 'upload complete');
  await until(() => b.evaluate(async () => (await navigator.locks.query()).pending.some(l => l.name === 'gs-save')), 'receiver is waiting on the lock');
  await tick(b, 2);
  await b.evaluate(() => window.unlock());
  await until(async () => await ink(b) && await ink(a, 2), 'both edits survived');
  assert.equal(await ink(b, 2), 1);
});

test('a failed last-moment local read keeps local work intact and retries the same Drive revision', async t => {
  const { a, b, D } = await pair(t);
  await tick(b, 2);
  await until(() => ink(a, 2), 'the first change reached the laptop');
  await b.evaluate(id => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === 'work' && key === id) {
        IDBObjectStore.prototype.get = get;
        window.blocked = true;
        throw new Error('Cannot read this record');
      }
      return get.call(this, key);
    };
  }, id);
  await tick(a);
  await until(() => b.evaluate(() => window.blocked), 'local read failed');
  assert.equal(await ink(b), 0);
  assert.equal(await ink(b, 2), 1);
  const rev = D.etag;
  await until(() => ink(b), 'same revision retried after failed local read');
  assert.equal(await ink(b, 2), 1);
  assert.equal(D.etag, rev);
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
  await until(() => ink(b), 'the retried download appeared on the open paper');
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
