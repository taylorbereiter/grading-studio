// Two independent browser stores, two device ids and a single in-memory Drive.
// The clock really runs. Only the synthetic PDFs and invented keys below travel.
const { test, timed, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { launch } = require('../../../test/helpers/chrome');
const { plant, appReady, openZip, settle } = require('../../../test/helpers/app');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures');
const { serveBuild } = require('../../../test/helpers/steady');
const { fakeDrive } = require('./fakedrive');
const { withInk, measure, requestMinute, steadyMinute } = require('./live-mark-bench');

const keys = ['Alpha Fixture', 'Beta Fixture'], paths = keys.map(k => k + '/Draft.pdf');
const pause = ms => new Promise(r => setTimeout(r, ms));
let browser, site, id, otherId, bins, seed;
before(async () => {
  // The test launcher blocks DNS (including .local). Use local candidates
  // directly for the real data channel between isolated browser stores.
  browser = await launch({ args: ['--disable-gpu', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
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
function transportFile({ outputs }) {
  const [file] = Object.entries(outputs).find(([, o]) => o.entryPoint === 'next/src/whole/live-transport.js');
  return path.basename(file);
}
function replaceTransport(js) {
  return { file: transportFile(require('../../../dist/meta.json')), js };
}
function observeLink(p, meta = require('../../../dist/meta.json')) {
  return p.evaluate(async file => {
    const entry = performance.getEntriesByType('resource').find(e => e.name.endsWith('/' + file));
    window.linkState = (await import(entry.name)).connect().state;
  }, transportFile(meta));
}
async function device(t, D, phone = false, old = false, serve) {
  const ctx = await browser.createBrowserContext(), p = await ctx.newPage(), errors = [];
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  p.on('pageerror', e => errors.push(e.message));
  if (!D.real && !D.module) D.module = replaceTransport(`
    export function connect() {
      return { state: () => 'none', send: () => false, onRecord() {}, stop() {} };
    }`);
  await p.setBypassServiceWorker(true); await D.hook(p, serve || D.build?.serve);
  // A foldable phone used open for marking. The width is not its identity.
  await p.setViewport({ width: phone ? 980 : 1440, height: 860, hasTouch: phone, isMobile: phone });
  await p.goto(site.url + 'blank');
  await plant(p, { ...seed, idb: D.idb || seed.idb, ls: { ...seed.ls, ...D.ls, 'gs.phone': phone ? '1' : '0', 'gsc.dev': phone ? 'mobile' : 'desk' } });
  if (old) {
    await p.goto(site.url); await appReady(p);
    await p.evaluate(async id => { await __gs.gIn(); await __gs.syncNow(); await __gs.reopenKept(id); }, id);
    await settle(p);
  } else {
    if (serve) {
      // The pre-live app takes a download only while it is closed.
      await p.goto(site.url + 'next/');
      await p.waitForFunction(() => localStorage.getItem('gs.syncAt'));
    }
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

// Replace just the lazy transport in this test's browser. Each context
// still has separate storage, app code, writing, merge and Drive requests.
// There is no testing hook in the shipped app.
async function direct(t, D = fakeDrive()) {
  const hook = D.hook, devices = [], sent = [];
  D.module = replaceTransport(`
    export function connect() {
      let state = 'direct';
      return {
        state: () => state,
        onState: f => { window.setLink = v => { state = v; f(); }; },
        poke: () => { window.pokes = (window.pokes || 0) + 1; },
        send: message => { window.bridge(message).catch(() => {}); return true; },
        onRecord: f => { window.deliver = f; },
        stop: () => { window.deliver = null; }
      };
    }`);
  const deliver = ({ to, message }) => to.evaluate(m => window.deliver(m), message);
  D.hook = async p => {
    devices.push(p);
    await p.exposeFunction('bridge', message => {
      const event = { from: p, to: devices.find(page => page !== p), message };
      sent.push(event);
      if (!D.drop) {
        event.delivery = deliver(event);
        return event.delivery;
      }
    });
    await hook(p);
  };
  const both = await pair(t, D);
  for (const p of devices) await p.waitForFunction(() => !!window.deliver, { timeout: 4000 });
  return { ...both, sent, deliver };
}
const onDrive = (D, student = 0) => D.file().work[id].s[keys[student]];
const calls = (D, page, op) => D.calls.filter(x => x.page === page && x.op === op);
// Wait behind any incoming write already issued by the delivered message.
const afterWrites = p => p.evaluate(() => navigator.locks.request('gs-save', () => {}));
const lockSave = p => p.evaluate(() => new Promise(resolve => {
  navigator.locks.request('gs-save', () => new Promise(done => { window.unlock = done; resolve(); }));
}));
const saveWaiting = p => p.evaluate(async () => (await navigator.locks.query()).pending.some(l => l.name === 'gs-save'));
async function point(p, page = 0, x = 160, y = 360) {
  return p.evaluate((page, x, y) => {
    const pg = __mark.state().pages[page];
    pg.canvas.scrollIntoView({ block: 'center' });
    const r = pg.canvas.getBoundingClientRect();
    return [r.left + x * pg.s, r.top + y * pg.s];
  }, page, x, y);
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
// A word being put together in a comment (an accent, a character), which nothing coming in may interrupt. A caret merely left in the
// box holds nothing back (sync-two-devices.test.js).
const composing = (p, on) => p.evaluate(on => {
  const box = document.querySelector('.mk-cmt');
  box.focus();
  box.dispatchEvent(new CompositionEvent(on ? 'compositionstart' : 'compositionend', { bubbles: true }));
}, on);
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
async function watchInk(p, page = 0, x = 160, y = 360) {
  await p.evaluate((n, x, y) => {
    const pg = __mark.state().pages[n], c = pg.canvas, ctx = c.getContext('2d'), k = c.width / (pg.W + pg.side);
    const box = () => ctx.getImageData((x - 18) * k, (y - 18) * k, 36 * k, 36 * k).data;
    const old = box(), count = pg.marks().length;
    window.sawInk = 0;
    function frame() {
      if (pg.marks().length > count && box().some((v, i) => v !== old[i])) {
        window.sawInk = performance.timeOrigin + performance.now();
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, page, x, y);
}

test('the real link loads only on signed-in marking screens, stays out of the sample and stops on leaving', async t => {
  const D = fakeDrive(), ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  t.after(() => ctx.close());
  const url = site.url + 'next/', paper = url + '#/mark/' + encodeURIComponent(id);
  const file = replaceTransport('').file;
  // The deferred startup module runs after Drive's reconnect opportunity.
  const [laterPath] = Object.entries(require('../../../dist/meta.json').outputs)
    .find(([, o]) => o.entryPoint === 'next/src/whole/later.js');
  const later = path.basename(laterPath);
  let loaded = 0;
  await p.setBypassServiceWorker(true);
  await D.hook(p);
  p.on('request', r => { if (r.url().endsWith('/' + file)) loaded++; });
  await p.goto(site.url + 'blank');
  await plant(p, { ...seed,
    ls: { 'gs.lib': seed.ls['gs.lib'], 'sample:gs.lib': seed.ls['gs.lib'], 'sample:gs.gEmail': seed.ls['gs.gEmail'],
      'sample:gs.sampleBuilt': '"example"' },
    idb: { ...seed.idb, 'sample-grading-studio-keep': seed.idb['grading-studio-keep'] },
  });
  for (const sample of [false, true]) {
    if (sample) {
      await p.goto(site.url + 'blank');
      await p.evaluate(email => {
        localStorage.setItem('gs.gEmail', email);
        localStorage.setItem('gs.sampleOn', '1');
      }, seed.ls['gs.gEmail']);
    }
    await p.goto(paper);
    await p.waitForFunction(() => window.__mark?.ready && __mark.state().pages[0]?.bmp);
    assert.equal(await p.evaluate(() => !!window.__gsSample?.on), sample);
    await p.waitForFunction(file => performance.getEntriesByType('resource').some(r => r.name.endsWith('/' + file)), {}, later);
    assert.equal(loaded, 0);
    assert.equal(D.signalReqs, 0);
  }
  await p.goto(site.url + 'blank');
  await p.evaluate(() => localStorage.removeItem('gs.sampleOn'));
  await p.goto(url);
  await p.waitForFunction(() => localStorage.getItem('gs.syncAt'));
  assert.equal(loaded, 0, 'signed-in home');
  await p.goto(paper);
  await until(() => D.signalReqs, 'marking started the handshake');
  assert.equal(loaded, 1);
  await observeLink(p);
  await p.evaluate(() => { location.hash = '#/home'; });
  await p.waitForFunction(() => window.linkState() === 'off');
});

// Keep a real channel in the regular browser checks. GS_MARK_BENCH=1
// repeats each measurement 20 times and adds the matched Drive-only run.
const benchmark = !!process.env.GS_MARK_BENCH;
timed('a late join wakes a lone visible laptop and the first mark arrives directly', { timeout: benchmark ? 250000 : 52000 }, async t => {
  const D = fakeDrive();
  D.real = true;
  D.driveLatencyMs = 200;
  const a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'papers listed');
  // Observe the instance the app already started, without starting a
  // second one or waking the laptop by focusing or reloading the page.
  await observeLink(a);
  await a.evaluate(() => {
    window.visibilityChanges = 0;
    document.addEventListener('visibilitychange', () => ++window.visibilityChanges);
  });
  await a.waitForFunction(() => window.linkState() === 'none', { timeout: 35000, polling: 100 });
  await pause(2600);
  assert.equal(await a.evaluate(() => window.linkState()), 'none', 'a paired check did not wake on our own last signal');
  if (benchmark) { await pause(20000); await requestMinute(t, D, [a], pause); }
  const opened = Date.now(), b = await device(t, D, true);
  await Promise.all([a, b].map(p => p.waitForSelector('[data-live=direct]', { timeout: 20000 })));
  const linked = Date.now();
  await watchInk(a);
  const start = await tick(b);
  await a.waitForFunction(() => window.sawInk, { timeout: 1000 });
  const seen = Math.round(await a.evaluate(() => window.sawInk));
  assert.equal(await a.evaluate(() => window.visibilityChanges), 0);
  assert.equal(await ink(a), 1);
  assert.ok(calls(D, a, 'version').some(c => c.paired && c.at >= opened), 'the grading check watched both versions');
  t.diagnostic('Phone open to direct ' + (linked - opened) + ' ms, to visible first mark ' + (seen - opened) +
    ' ms, edit to visible ' + (seen - start) + ' ms');
  const noticed = calls(D, a, 'version').find(c => c.paired && c.at >= opened);
  assert.ok(seen - opened < 20000, 'one idle interval plus negotiation');
  assert.ok(seen - noticed.at < 7500, 'prompt negotiation after noticing the phone');
  assert.ok(seen - start < 1000);
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length, 'first edit also reached Drive');
  if (benchmark) {
    await pause(25000);
    await requestMinute(t, D, [a, b], pause);
  }
});

for (const real of benchmark ? [true, false] : [true]) {
  test('marking latency over ' + (real ? 'loopback WebRTC' : 'Drive alone') + ' with 200 ms Drive requests', { timeout: 450000 }, async t => {
    const D = fakeDrive();
    D.real = real;
    D.driveLatencyMs = 200;
    D.idb = withInk(seed.idb, keys[1], paths[1]);
    const { a, b } = await pair(t, D);
    await measure(t, { a, b, D, until, pick, point, watchInk, id, keys, paths, n: benchmark ? 20 : 1 });
  });
}

// GS_MARK_BASE=<commit> node --test --test-name-pattern="steady minute" next/test/browser/drive-live.test.js
// Keep the real transport running in both modes. A newer signaling
// protocol makes this version settle in 'none', with the ordinary
// fallback probes still visible in the request counts.
if (process.env.GS_MARK_BASE) for (const direct of [false, true]) {
  for (const ref of [process.env.GS_MARK_BASE, null]) {
    const mode = direct ? 'Linked' : 'Drive only';
    test('steady minute of marking, ' + mode + ', ' + (ref || 'current build'), { timeout: 200000 }, async t => {
      const D = fakeDrive();
      D.real = true;
      D.driveLatencyMs = 200;
      if (ref) D.build = builtAt(ref);
      if (!direct) {
        D.signalN = 1;
        D.signals = [{ id: 's1', version: 1, body: JSON.stringify({ app: 'Grading Studio live-link', v: 99, peers: {}, sig: {} }) }];
      }
      const { a, b } = await pair(t, D);
      for (const p of [a, b]) {
        await observeLink(p, D.build?.meta);
        await p.waitForFunction(state => window.linkState() === state, { timeout: 35000 }, direct ? 'direct' : 'none');
      }
      await pause(5000);
      if (!direct && !ref) { await pause(20000); await requestMinute(t, D, [a, b], pause, mode); }
      const count = () => onDrive(D)?.f[paths[0]]?.[0]?.length;
      await steadyMinute(t, { a, b, D, point, pause, until, ink, count });
      for (const p of [a, b]) assert.equal(await p.evaluate(() => window.linkState()), direct ? 'direct' : 'none');
    });
  }
}

test('two visible marking devices check versions, batch saves and fetch a changed revision automatically', async t => {
  const { a, b, D } = await pair(t);
  const polls = () => calls(D, b, 'version').filter(c => c.paired).length;
  await until(polls, 'visible phone checked');
  const before = calls(D, b, 'read').length, count = polls();
  await until(() => polls() > count, 'phone checked the same revision again');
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
  await b.waitForSelector('[data-live="received"]');
  assert.match(await b.$eval('.mk-live', el => el.title), /Received at .*\d/);
  const revision = D.etag, sent = polls();
  await until(() => polls() > sent, 'next check after taking the ink');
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
  await observeDrive(other);
  await refresh(other);
  await other.waitForFunction(() => drive.S.questions?.asks.length === 1);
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

// A two-second pause ends active typing. Share no CPU with other tests
// while the other device sends its ink and this one reads it.
timed('a comment in progress keeps its focus and caret, then takes ink without moving the paper', async t => {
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
  await observeDrive(a);
  await refresh(a);
  await a.evaluate(() => drive.S.busy);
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

test('a Classic copy using the previous sync can read a new mark and send back a comment', async t => {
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

// A known earlier build served directly from git, in memory. Neither a
// second checkout nor a special build of the app is needed.
function builtAt(sha) {
  assert.match(sha, /^[0-9a-f]{8,40}$/);
  const zip = require('node:child_process').execFileSync('git',
    ['archive', '--format=zip', sha, '--', 'index.html', 'sw.js', 'version.json', 'dist'], { maxBuffer: 64 << 20 });
  const files = require('fflate').unzipSync(zip);
  const serve = u => {
    if (!u.startsWith(site.url + 'next/')) return;
    const name = new URL(u).pathname.slice('/next/'.length) || 'index.html';
    const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', woff2: 'font/woff2' };
    return files[name] ? { contentType: mime[name.split('.').pop()] || 'application/octet-stream', body: Buffer.from(files[name]) } : { status: 404 };
  };
  return { serve, meta: JSON.parse(Buffer.from(files['dist/meta.json'])) };
}

// Use the normal focus sync while staying on the current screen. In
// Settings press Sync now and check the actual "synced" line as well.
async function syncHere(p, D) {
  const before = calls(D, p, 'read').length;
  const at = await p.evaluate(() => localStorage.getItem('gs.syncAt'));
  const button = await p.$('[data-svsync]');
  if (button) {
    await p.waitForSelector('[data-svsync]:not([disabled])');
    await p.click('[data-svsync]');
  } else await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await until(() => calls(D, p, 'read').length > before, 'this device read the file');
  await p.waitForFunction(at => localStorage.getItem('gs.syncAt') !== at, { timeout: 10000 }, at);
  if (button) await p.waitForFunction(() => document.querySelector('[data-svstate]')?.textContent === 'synced');
}
const scoreButton = '.mk-crit[data-row="0"] [data-v="3"]';
const scoreThree = p => p.$eval(scoreButton, el => el.click());
const gradeOnScreen = p => p.evaluate(selector => [
  document.querySelector(selector)?.getAttribute('aria-pressed') === 'true', document.querySelector('.mk-cmt')?.value,
], scoreButton);
const storedStudent = (p, which = id) => p.evaluate((id, key) => new Promise((resolve, reject) => {
  const open = indexedDB.open('grading-studio-keep');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result, read = db.transaction('work').objectStore('work').get(id);
    read.onerror = () => { db.close(); reject(read.error); };
    read.onsuccess = () => { db.close(); resolve(read.result?.s?.[key] || null); };
  };
}), which, keys[0]);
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
// GS_CLOSED_BUILD=<commit> runs these same assertions against an archived
// build on BOTH sides. No reload, no application hooks to force the merge.
for (const [where, route, selector] of [
  ['Home', 'home', '.hello'], ['a class', 'class/c1', '.classpage .clh'],
  ['Settings', 'settings/saving', '[data-svsync]'], ['another assignment'],
]) test('a closed paper takes the phone score and comment while the laptop is on ' + where, async t => {
  const D = fakeDrive();
  if (process.env.GS_CLOSED_BUILD) D.build = builtAt(process.env.GS_CLOSED_BUILD);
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
  const { a, b, D } = await pair(t);
  await lockSave(a);
  try {
    await comment(a, 'Last change before leaving');
    await a.evaluate(() => { window.detached = __mark.state().batch; location.hash = '#/home'; });
    await a.waitForSelector('.hello');
    await until(() => saveWaiting(a), 'the leaving save is waiting on the write lock');
    const reads = calls(D, a, 'read').length;
    await a.evaluate(() => window.dispatchEvent(new Event('focus')));
    await a.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, id);
    await a.waitForSelector('.markscreen');
    await a.waitForFunction(async id => (await navigator.locks.query()).held.filter(l => l.name === 'gs-view-' + id).length === 2, {}, id);
    assert.equal(await a.evaluate(() => __mark.ready), false, 'the reopen did not read the pre-save copy');
    assert.equal(calls(D, a, 'read').length, reads, 'sync is waiting too');
  } finally { await a.evaluate(() => window.unlock()); }
  await reopen(a);
  assert.deepEqual(await gradeOnScreen(a), [false, 'Last change before leaving']);
  await until(() => onDrive(D)?.g.comment === 'Last change before leaving', 'last change sent');
  await until(async () => (await gradeOnScreen(b))[1] === 'Last change before leaving', 'last change visible');
  await scoreThree(b);
  await syncHere(b, D);
  await until(async () => (await gradeOnScreen(a))[0], 'the new screen still receives edits');
  assert.deepEqual(await gradeOnScreen(a), [true, 'Last change before leaving']);
});

test('partners who share one grade: typing about one never writes over the score just given to the other', { timeout: 90000 }, async t => {
  const { a, b, D } = await direct(t);
  await a.evaluate(([one, two]) => { const s = __mark.state(); s.batch.groups = [{ k: [two, one], p: { [one]: one + '/Draft.pdf', [two]: two + '/Draft.pdf' } }]; s.saveSoon(); }, keys);
  await until(() => D.file().work[id].groups?.length, 'the group is in Drive');
  for (const p of [a, b]) { await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForSelector('.hello'); await syncHere(p, D); await reopen(p); await p.waitForFunction(() => __mark.state().batch.groups?.length === 1); }
  const grade = (p, i) => p.evaluate(i => { const g = __mark.state().batch.students[i].grade; return [g.rubric[0] ?? null, g.rubric[1] ?? null, g.comment || ''].join(); }, i);
  await b.evaluate(() => document.querySelector('.mk-row[data-st="1"]').click());
  await b.waitForFunction(() => __mark.ready && __mark.state().cur === 1 && __mark.state().pages[0]?.bmp);
  await a.focus('.mk-cmt'); await a.keyboard.type('Good'); await a.evaluate(() => __mark.saved());
  await pause(2500);   // the caret stays in the box, past the pause that counts as typing
  await b.evaluate(() => { document.querySelector('.mk-crit[data-row="0"] [data-v="4"]').click(); document.querySelector('.mk-crit[data-row="1"] [data-v="3"]').click(); });
  await pause(700);   // the phone's record is here directly, before Drive has it
  await a.keyboard.type(' work'); await a.evaluate(() => __mark.saved());
  const both = async p => [await grade(p, 0), await grade(p, 1)].every(g => g === '4,3,Good work');
  await a.evaluate(() => document.activeElement.blur());
  await until(async () => await both(a) && await both(b), 'both partners have the scores and the comment on both devices', 45000);
});

test('a direct receipt queued on the save lock cannot update a detached batch', async t => {
  const { a, b, D } = await direct(t);
  await lockSave(a);
  try {
    await scoreThree(b);
    await until(() => saveWaiting(a), 'the incoming record is waiting');
    await a.evaluate(() => { window.detached = __mark.state().batch; location.hash = '#/home'; });
    await a.waitForSelector('.hello');
  } finally { await a.evaluate(() => window.unlock()); }
  await until(() => onDrive(D)?.g.rubric[0] === 3, 'phone score on Drive');
  await syncHere(a, D);
  assert.equal((await storedStudent(a)).g.rubric[0], 3);
  assert.equal(await a.evaluate(() => window.detached.students[0].grade.rubric[0] ?? null), null);
  await reopen(a);
  assert.deepEqual(await gradeOnScreen(a), [true, '']);
});

// The old open-row skip left the phone's version in Drive and the
// laptop working from its earlier copy. Recreate exactly that split
// during an edit, then let the laptop finish AFTER it has read Drive.
for (const mode of ['different pages', 'score and comment', 'competing comments']) {
  test('an edit completed after reading the phone change preserves both versions for ' + mode, async t => {
    const { a, b, D } = await pair(t);
    const conflict = mode === 'competing comments', pages = mode === 'different pages';
    if (pages) {
      await a.click('.mk-tools [data-tool="pen"]');
      await a.mouse.move(...await point(a));
      await a.mouse.down();
    } else await composing(a, true);
    if (pages) await tick(b, 2);
    else if (conflict) await comment(b, 'Phone note');
    else await scoreThree(b);
    await b.evaluate(() => __mark.saved());
    await syncHere(b, D);
    if (pages) assert.equal(onDrive(D).f[paths[0]][2].length, 1);
    else if (conflict) assert.equal(onDrive(D).g.comment, 'Phone note');
    else assert.equal(onDrive(D).g.rubric[0], 3);
    const revision = D.etag;
    await observeDrive(a);
    await refresh(a);
    await until(() => calls(D, a, 'read').some(c => c.revision === revision), 'laptop read the phone change');
    await a.evaluate(() => drive.S.busy);
    assert.equal(await storedStudent(a), null, 'local work is still at the earlier revision');
    if (pages) {
      await a.mouse.move(...await point(a, 0, 245), { steps: 5 });
      await a.mouse.up();
      await until(async () => await ink(a, 2) && await ink(b), 'both pages visible on both devices');
      const saved = onDrive(D).f[paths[0]];
      assert.equal(saved[0].length, 1);
      assert.equal(saved[2].length, 1);
      return;
    }
    assert.equal(await a.evaluate(() => document.activeElement === document.querySelector('.mk-cmt')), true);
    await composing(a, false);
    await a.keyboard.type('Laptop note');
    await a.keyboard.press('Escape');
    if (!conflict) {
      await until(async () => (await gradeOnScreen(a))[0] && (await gradeOnScreen(b))[1] === 'Laptop note', 'both fields visible');
      assert.deepEqual([onDrive(D).g.rubric[0], onDrive(D).g.comment], [3, 'Laptop note']);
      return;
    }
    await a.evaluate(() => __mark.saved());
    await a.evaluate(() => { location.hash = '#/settings/saving'; });
    await a.waitForSelector('[data-svdrivedecide]', { timeout: 6500 });
    await a.click('[data-svdrivedecide]');
    await a.waitForSelector('.cf-row');
    const rows = await a.$$eval('.cf-row', rows => rows.map(r => r.textContent));
    assert.equal(rows.length, 1);
    assert.ok(rows[0].includes('Laptop note') && rows[0].includes('Phone note'));
    assert.equal((await storedStudent(a)).g.comment, 'Laptop note');
    assert.equal(onDrive(D).g.comment, 'Phone note');
  });
}

// An additional release check when both builds are in git. A shallow CI
// checkout needs no second build and always has the Classic check above.
if (process.env.GS_PREVIOUS_SYNC) test('the previous release and a live marking screen exchange work both ways', async t => {
  const { serve } = builtAt(process.env.GS_PREVIOUS_SYNC);
  const D = fakeDrive();
  D.real = true;
  const a = await device(t, D);
  await tick(a);
  await until(() => onDrive(D)?.f[paths[0]], 'new client saved ink');
  const b = await device(t, D, true, false, serve);
  assert.equal(await ink(b), 1);
  await comment(b, 'From the earlier release');
  await until(async () => await a.$eval('.mk-cmt', el => el.value) === 'From the earlier release', 'old client delivered its comment', 26000);
  assert.equal(await ink(a), 1);
  assert.equal(calls(D, b, 'version').some(c => c.paired), false);
  assert.equal(onDrive(D).f[paths[0]][0].length, 1);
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

test('without an exposed ETag the first of two racing writers still notices the later revision', async t => {
  const D = fakeDrive();
  D.noTag = true;
  const { a, b } = await pair(t, D);
  const waiting = [];
  D.intercept = call => {
    if (call.op !== 'write' || waiting.length === 2) return;
    assert.equal(call.match, undefined);
    return new Promise(resolve => {
      waiting.push(resolve);
      if (waiting.length === 2) for (const done of waiting) done();
    });
  };
  try {
    await Promise.all([tick(a), tick(b, 2)]);
    await until(() => waiting.length === 2, 'both writes passed their version checks');
    await until(async () => await ink(a, 2) && await ink(b), 'the overwritten writer reconciled again');
    assert.equal(onDrive(D).f[paths[0]][0].length, 1);
    assert.equal(onDrive(D).f[paths[0]][2].length, 1);
  } finally { for (const done of waiting) done(); }
});

test('signing out while a download is in flight cannot apply the old account’s record', async t => {
  const { a, b, D } = await pair(t);
  await observeDrive(b);
  let resume, waiting;
  const gate = new Promise(r => { resume = r; });
  D.intercept = call => {
    if (call.page === b && call.op === 'read') { waiting = true; return gate; }
  };
  try {
    await tick(a);
    await until(() => waiting, 'the phone has started a download');
    await b.evaluate(() => { window.pendingRead = drive.S.busy; location.hash = '#/settings/saving'; });
    await b.waitForSelector('[data-svout]');
    await b.click('[data-svout]');
    await b.waitForSelector('[data-svin]');
  } finally { resume(); }
  await b.evaluate(() => window.pendingRead);
  await b.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, id);
  await b.waitForFunction(() => __mark.ready && __mark.state().pages[0]?.bmp && document.querySelector('.mk-top'));
  assert.equal(await ink(b), 0, 'the signed-out phone did not take the download');
  assert.equal(await b.$('.mk-live'), null);
});

test('an edit started while the receiving save lock is busy cannot be overwritten', async t => {
  const { a, b, D } = await pair(t);
  await lockSave(b);
  await tick(a);
  await until(() => onDrive(D)?.f[paths[0]], 'upload complete');
  await until(() => saveWaiting(b), 'receiver is waiting on the lock');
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

test('an offline mark and a simultaneous online mark reconcile on reconnect without another edit', async t => {
  const { a, b, D } = await pair(t);
  await a.setOfflineMode(true);
  await a.waitForFunction(() => !navigator.onLine);
  await tick(a);
  await a.waitForFunction((k, s) => JSON.parse(localStorage.getItem(k) || '{}').s?.[s]?.v?.desk, {}, id, keys[0]);
  const fromLaptop = () => D.calls.filter(c => c.page === a).length;
  const n = fromLaptop();
  await tick(b, 2);
  await until(() => onDrive(D)?.f[paths[0]]?.[2]?.length, 'the phone uploaded while the laptop was offline');
  await until(() => calls(D, b, 'version').some(c => c.paired), 'the other device continued polling');
  assert.equal(fromLaptop(), n, 'no polling or sending offline');
  assert.equal(onDrive(D).f[paths[0]][2].length, 1);
  assert.equal(onDrive(D).f[paths[0]][0]?.length || 0, 0);
  await a.setOfflineMode(false);
  await until(async () => await ink(a, 2) && await ink(b), 'both screens caught up', 5500);
  for (const page of [0, 2]) assert.equal(onDrive(D).f[paths[0]][page].length, 1);
});

test('direct ink reaches the other canvas before the local debounce, with the exact revision saved later', async t => {
  const { a, b, D, sent } = await direct(t);
  assert.equal(await a.$eval('.mk-top [data-live="direct"]', el => el.title), 'Device connected');
  await watchInk(b);
  await a.evaluate(() => window.addEventListener('pointerdown', e => {
    if (e.target.matches('canvas')) window.edited = performance.timeOrigin + performance.now();
  }, true));
  const rev = D.etag;
  await tick(a);
  await b.waitForFunction(() => window.sawInk, { timeout: 1000 });
  const delay = Math.round(await b.evaluate(() => window.sawInk) - await a.evaluate(() => window.edited));
  t.diagnostic('Direct stub edit to visible ink ' + delay + ' ms');
  assert.ok(delay >= 0 && delay < 200);
  assert.equal(D.etag, rev);
  assert.equal(sent.length, 1);
  const stored = p => p.evaluate((id, k) => JSON.parse(localStorage.getItem(id) || '{}').s?.[k]?.v, id, keys[0]);
  assert.equal(await stored(a), undefined, 'sender has not saved yet');
  assert.deepEqual(await stored(b), sent[0].message.v, 'recipient saved independently');
  await until(() => stored(a), 'sender saved normally');
  assert.deepEqual(await stored(a), sent[0].message.v);
  await until(() => onDrive(D)?.v, 'record became durable');
  assert.deepEqual(onDrive(D).v, sent[0].message.v);
  const label = await b.$eval('.mk-live', el => el.title);
  assert.match(label, /Device connected .*Received at .*\d/);
  assert.ok(await b.$eval('.mk-top .mk-live time', el => el.getBoundingClientRect().width > 0), 'receipt time fits the foldable');
  if (process.env.GS_LIVE_CAPTURE) {
    for (const [p, name] of [[a, 'computer'], [b, 'phone']]) {
      await p.screenshot({ path: 'out/live-' + name + '.png', clip: { x: 0, y: 0, width: p.viewport().width, height: 175 } });
    }
  }
  await observeDrive(b);
  await b.evaluate(() => window.setLink('none'));
  assert.equal(await b.$eval('[data-live="received"]', el => el.title), label.split(' · ')[1]);
  await until(async () => await driveStatus(b) === 'synced', 'the phone confirmed the uploaded revision');
  assert.equal(D.etag, rev + 1, 'no second upload of the same revision');
});

test('incoming ink keeps names hidden on the open page and on a page redrawn after a fold', async t => {
  const D = fakeDrive();
  D.idb = structuredClone(seed.idb);
  const work = D.idb['grading-studio-keep'].stores.work[0][1];
  work.anon = { on: true, order: keys };
  work.share = { codes: {}, boxes: Object.fromEntries([0, 2].map(n => [paths[0] + '|' + n, [[.6, .1, .1, .1]]])) };
  const { a, b, sent } = await direct(t, D);
  // Both the first composite and every display frame must have the box.
  // A released canvas owns no pixels until that page is visible again.
  await b.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage;
    window.samples = [[], [], []];
    function read(pg) {
      const { canvas: c, idx, W, side } = pg;
      if (idx === 1 || !c?.width || !pg.bmp) return;
      const value = c.getContext('2d').getImageData(.65 * W * c.width / (W + side), .15 * c.height, 1, 1).data[0];
      if (samples[idx].at(-1) !== value) samples[idx].push(value);
    }
    proto.drawImage = function (...args) {
      draw.apply(this, args);
      const pg = __mark.state().pages.find(p => p.canvas === this.canvas);
      if (pg) queueMicrotask(() => read(pg));
    };
    function frame() { __mark.state().pages.forEach(read); requestAnimationFrame(frame); }
    frame();
  });
  await watchInk(b);
  await tick(a);
  await b.waitForFunction(() => window.sawInk, { timeout: 5000 });
  await b.setViewport({ width: 382, height: 580, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await b.waitForFunction(() => !__mark.state().pages[2].canvas.width, { timeout: 5000 });
  await tick(a, 2);
  await until(() => ink(b, 2), 'ink arrived while the third page was released');
  assert.ok(sent.length >= 2);
  await b.evaluate(() => __mark.state().pages[2].canvas.scrollIntoView({ block: 'center' }));
  await b.waitForFunction(() => {
    const pg = __mark.state().pages[2], c = pg.canvas, k = c.width / (pg.W + pg.side);
    if (!pg.bmp || !k || !samples[2].length) return false;
    const data = c.getContext('2d').getImageData(142 * k, 342 * k, 36 * k, 36 * k).data;
    for (let i = 0; i < data.length; i += 4) if (data[i + 1] - data[i] > 40) return true;
  }, { timeout: 5000 });
  assert.deepEqual(await b.evaluate(() => samples), [[17], [], [17]]);
});

test('the connected toolbar keeps its controls reachable across phone folds and turns', async t => {
  const { a, b } = await direct(t);
  await tick(a);
  await b.waitForSelector('[data-live=direct] time', { visible: true });
  const issues = [];
  for (const [width, height] of [[382, 580], [594, 368], [669, 867], [951, 585]]) {
    await b.setViewport({ width, height, isMobile: true, hasTouch: true });
    await b.evaluate(async () => {
      await document.fonts.ready;
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    });
    const top = await b.$eval('.mk-top', el => el.clientHeight);
    for (const saving of [false, true]) {
      if (saving) await b.evaluate(() => __mark.state().saveSoon());
      const found = await b.evaluate(async (top, saving) => {
        await new Promise(requestAnimationFrame);
        const header = document.querySelector('.mk-top'), status = header.querySelector('[data-live=direct]');
        const issues = [], rect = el => el.getBoundingClientRect(), box = rect(status);
        const clock = rect(status.querySelector('time'));
        if (!clock.width || clock.right > box.right + 1 || clock.left < box.left - 1) issues.push('receipt missing or clipped');
        if (saving && !header.querySelector('[data-save=saving]')) issues.push('save label missing');
        if (header.clientHeight !== top) issues.push('header moved the paper');
        if (header.scrollWidth > header.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1) issues.push('overflow');
        for (const el of document.querySelectorAll('.mk-top button,.mk-top a,.mk-fstab')) {
          const r = rect(el);
          if (!r.width || !r.height) continue;
          const name = el.getAttribute('aria-label') || el.textContent;
          if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1 ||
              !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) issues.push(name + ' unreachable');
          if (r.left < box.right && box.left < r.right && r.top < box.bottom && box.top < r.bottom) issues.push(name + ' overlaps status');
        }
        return issues;
      }, top, saving);
      if (process.env.GS_LIVE_CAPTURE) {
        const path = 'out/live-' + width + 'x' + height + (saving ? '-saving' : '') + '.png';
        await b.screenshot({ path, clip: { x: 0, y: 0, width, height: 156 } });
      }
      for (const issue of found) issues.push(width + 'x' + height + (saving ? ' saving ' : ' ') + issue);
      if (saving) await b.evaluate(() => __mark.saved());
    }
    await b.tap('[data-setupopen]');
    await b.waitForSelector('.pop [role=menuitem]', { visible: true, timeout: 2000 });
    await b.keyboard.press('Escape');
  }
  assert.deepEqual(issues, []);
  assert.equal(await ink(b), 1);
});

test('direct scores, comments, undo and redo do not wait on Drive, and a late message is harmless', async t => {
  const { a, b, D, sent, deliver } = await direct(t);
  await a.evaluate(() => document.querySelector('.mk-crit[data-row="0"] [data-v="3"]').click());
  const score = () => b.evaluate(() => __mark.state().batch.students[0].grade.rubric[0]);
  await until(async () => await score() === 3, 'score on phone', 900);
  await comment(a, 'Example');
  await until(async () => await b.$eval('.mk-cmt', el => el.value) === 'Example', 'comment on phone', 900);
  assert.equal(sent.length, 2, 'send once on leaving the box');
  await tick(a);
  await until(() => ink(b), 'check on phone', 900);
  const old = sent.at(-1);
  await undo(a);
  await until(async () => !await ink(b), 'undo on phone', 900);
  await deliver(old);
  await afterWrites(b);
  assert.equal(await ink(b), 0);
  await undo(a, true);
  await until(() => ink(b), 'redo on phone', 900);
  await until(() => onDrive(D)?.f[paths[0]], 'all edits became durable');
  assert.equal(onDrive(D).g.comment, 'Example');
  assert.equal(onDrive(D).g.rubric[0], 3);
});

timed('Drive reconciles a lost direct message', async t => {
  const { a, b, D, sent } = await direct(t);
  D.drop = true;
  const start = await tick(a);
  await until(() => sent.length === 1, 'record offered to link', 500);
  assert.equal(await ink(b), 0);
  await until(() => ink(b), 'Drive delivered the dropped message', 5000);
  t.diagnostic('Dropped direct message to visible Drive fallback ' + (Date.now() - start) + ' ms');
  assert.deepEqual(onDrive(D).v, sent[0].message.v);
});

test('a malformed, misaddressed or incompatible record cannot replace local ink', async t => {
  const { a, b, D, sent, deliver } = await direct(t);
  await tick(a);
  await until(() => ink(b), 'first mark received', 900);
  const { message } = sent[0], v = { ...message.v, other: 100 };
  const blank = { ...message, v, record: { ...message.record, f: {}, v } };
  for (const invalid of [
    { ...blank, batch: 'different' },
    { ...blank, shape: 'different rubric' },
    { ...blank, student: 'unknown' },
    { ...blank, v: message.v },
    { ...blank, record: { ...blank.record, f: { [paths[0]]: { 0: null } } } },
    { ...blank, record: { ...blank.record, f: { unknown: { 0: [{ t: 'check', x: 50, y: 50 }] } } } },
  ]) await deliver({ to: b, message: invalid });
  await until(() => onDrive(D)?.f[paths[0]], 'original ink archived');
  assert.equal(await ink(b), 1);
  assert.deepEqual(await b.evaluate((k, s) => JSON.parse(localStorage.getItem(k)).s[s].v, id, keys[0]), message.v);
  assert.deepEqual(onDrive(D).v, message.v);
});

test('one version request watches grading and wakes the link for a changed handshake without downloading work', async t => {
  const { b, D } = await direct(t);
  await until(() => calls(D, b, 'version').some(c => c.paired), 'first paired version observation');
  await b.evaluate(() => { window.setLink('none'); window.pokes = 0; });
  D.calls.length = 0;
  D.signals = [{ id: 's1', version: 1 }];
  await until(() => b.evaluate(() => window.pokes), 'a new handshake woke the link', 3500);
  const n = calls(D, b, 'version').length;
  await until(() => calls(D, b, 'version').length > n, 'quiet check', 3500);
  assert.equal(await b.evaluate(() => window.pokes), 1);
  D.signals[0].version++;
  await until(async () => await b.evaluate(() => window.pokes) === 2, 'updated handshake woke the link again', 3500);
  assert.ok(calls(D, b, 'version').every(c => c.paired));
  assert.equal(calls(D, b, 'read').length, 0);
});

test('a direct message mid-stroke waits, then both the complete stroke and the incoming mark survive', async t => {
  const { a, b, D, sent } = await direct(t);
  await b.click('.mk-tools [data-tool="pen"]');
  const [x, y] = await point(b, 0, 285);
  await b.mouse.move(x, y); await b.mouse.down(); await b.mouse.move(x + 45, y + 40, { steps: 8 });
  await tick(a);
  await until(() => sent.length === 1, 'link sent the check', 500);
  await sent[0].delivery;
  await afterWrites(b);
  assert.equal(await ink(b), 0, 'stroke remains in progress');
  await b.mouse.move(x + 65, y - 55, { steps: 10 }); await b.mouse.up();
  await until(async () => await ink(b) === 2 && await ink(a) === 2, 'both edits appeared after lifting the pen', 1350);
  const marks = await b.evaluate(() => __mark.state().pages[0].marks());
  assert.ok(marks.some(m => m.t === 'pen' && m.pts.length > 2 && m.pts.at(-1)[1] < m.pts[0][1]));
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length === 2, 'both marks reached Drive');
  await undo(b);
  await until(async () => await ink(a) === 1 && await ink(b) === 1, 'undo with direct ink', 900);
  assert.equal(await a.evaluate(() => __mark.state().pages[0].marks()[0].t), 'check');
});

test('a direct undo back to blank before the first local save still supersedes the original ink', async t => {
  const { a, b, D, sent, deliver } = await direct(t);
  await tick(a);
  await until(() => ink(b), 'initial check', 450);
  await undo(a);
  await until(async () => !await ink(b), 'the check was erased', 800);
  assert.equal(sent.length, 2);
  assert.ok(sent[1].message.v.desk > sent[0].message.v.desk);
  await deliver(sent[0]);
  await until(() => onDrive(D)?.v, 'the blank record was uploaded');
  assert.deepEqual(onDrive(D).v, sent[1].message.v);
  assert.deepEqual(onDrive(D).f, {});
  assert.equal(await ink(b), 0);
  assert.deepEqual(await a.evaluate((id, key) => JSON.parse(localStorage.getItem(id)).s[key].v, id, keys[0]), sent[1].message.v);
});

test('two direct edits keep their own revisions while the first local save is waiting', async t => {
  const { a, b, D, sent } = await direct(t);
  await lockSave(a);
  try {
    await tick(a);
    await until(() => saveWaiting(a), 'first save queued');
    await tick(a, 0, 270);
    await until(async () => await ink(b) === 2, 'both edits reached the phone before either local write', 900);
    assert.equal(sent.length, 2);
    assert.ok(sent[1].message.v.desk > sent[0].message.v.desk);
  } finally { await a.evaluate(() => window.unlock()); }
  const saved = () => a.evaluate((id, k) => JSON.parse(localStorage.getItem(id) || '{}').s?.[k], id, keys[0]);
  await until(async () => (await saved())?.f[paths[0]][0].length === 2, 'both edits saved here');
  assert.deepEqual((await saved()).v, sent[1].message.v);
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length === 2, 'both edits on Drive');
  assert.deepEqual(onDrive(D).v, sent[1].message.v);
});

test('an edit during the full write recognises its own quick copy and still goes directly', async t => {
  const { a, b, D, sent } = await direct(t);
  // Hold just the completion notification. The quick copy and window
  // stamp are already visible, but saveWork is still waiting on IndexedDB.
  await a.evaluate(() => {
    const proto = IDBTransaction.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'oncomplete');
    Object.defineProperty(proto, 'oncomplete', { ...descriptor, set(fn) {
      if (this.db.name !== 'grading-studio-keep' || this.mode !== 'readwrite' || !this.objectStoreNames.contains('work')) {
        return descriptor.set.call(this, fn);
      }
      Object.defineProperty(proto, 'oncomplete', descriptor);
      descriptor.set.call(this, e => { window.finishWrite = () => fn.call(this, e); });
    } });
  });
  await tick(a);
  await a.waitForFunction(() => !!window.finishWrite, { timeout: 4000 });
  try {
    await tick(a, 0, 270);
    await until(async () => await ink(b) === 2, 'second mark sent during the first full write', 900);
    assert.equal(sent.length, 2);
    assert.ok(sent[1].message.v.desk > sent[0].message.v.desk);
  } finally { await a.evaluate(() => window.finishWrite()); }
  await a.evaluate(() => __mark.saved());
  const saved = await a.evaluate((id, k) => JSON.parse(localStorage.getItem(id)).s[k], id, keys[0]);
  assert.deepEqual(saved.v, sent[1].message.v);
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length === 2, 'both marks on Drive');
  assert.deepEqual(onDrive(D).v, saved.v);
});

test('both devices can make a second round of concurrent edits to a directly merged record', async t => {
  const { a, b, D, sent, deliver } = await direct(t);
  // Make the two sends genuinely concurrent. Keep the Drive out of this
  // proof by delaying the very next full download until after both rounds.
  D.drop = true;
  let resume;
  const gate = new Promise(r => { resume = r; });
  D.intercept = async c => { if (c.op === 'read') await gate; };
  try {
    for (let i = 0; i < 2; i++) {
      await Promise.all([tick(a, 0, 90 + i * 120), tick(b, 2, 90 + i * 120)]);
      await until(() => sent.length === (i + 1) * 2, 'both sends were captured', 700);
      await Promise.all(sent.slice(-2).map(deliver));
      await until(async () => await ink(a, 2) === i + 1 && await ink(b) === i + 1, 'both accepted round ' + (i + 1), 1800);
    }
  } finally { resume(); }
  await until(() => onDrive(D)?.f[paths[0]]?.[2]?.length === 2, 'the combined revision reached Drive');
  assert.equal(onDrive(D).f[paths[0]][0].length, 2);
});

for (const touch of [false, true]) test('an open margin note keeps its draft and caret during direct ink with ' +
  (touch ? 'touch' : 'a mouse'), async t => {
  const { a, b, D, sent } = await direct(t);
  const [receiver, sender] = touch ? [b, a] : [a, b];
  await receiver.bringToFront();
  const press = selector => touch ? receiver.tap(selector) : receiver.click(selector);
  await press('.mk-tools [data-tool="note"]');
  const xy = await point(receiver, 0, 300);
  if (touch) await receiver.touchscreen.tap(...xy);
  else await receiver.mouse.click(...xy);
  // The touch screen waits for a tap on the field. Watch the actual
  // textarea and keep the caret in the middle of its unsaved text.
  const field = await receiver.waitForSelector('.pop textarea');
  await press('.pop textarea');
  await receiver.keyboard.type('Keep going');
  await field.evaluate(el => el.setSelectionRange(4, 4));
  await tick(sender);
  await until(() => sent.some(e => e.to === receiver), 'ink sent to the editing device');
  await sent.find(e => e.to === receiver).delivery;
  await afterWrites(receiver);
  assert.deepEqual(await field.evaluate(el => [
    !!__mark.state().activeEditor?.note, el.isConnected, el === document.activeElement,
    el.value, el.selectionStart, el.selectionEnd,
  ]), [true, true, true, 'Keep going', 4, 4]);
  await receiver.keyboard.type(' this');
  await press('.pop [data-a="ok"]');
  await until(async () => await ink(b) === 2 && await ink(a) === 2, 'note and check both appeared', 1600);
  await until(() => onDrive(D)?.f[paths[0]]?.[0]?.length === 2, 'note and check stored');
  assert.equal(onDrive(D).f[paths[0]][0].find(m => m.t === 'note').text, 'Keep this going');
});

// Read the public exports of the lazy module the screen is using.
// No replacement save or merge code is installed in the browser.
async function observeDrive(p) {
  const [file] = Object.entries(require('../../../dist/meta.json').outputs).find(([, o]) => o.entryPoint === 'next/src/whole/drive.js');
  await p.evaluate(async file => {
    const entry = performance.getEntriesByType('resource').find(e => e.name.endsWith('/' + file));
    window.drive = await import(entry.name);
  }, path.basename(file));
}
async function holdCompletion(p) {
  await p.evaluate(() => {
    const proto = IDBTransaction.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'oncomplete');
    Object.defineProperty(proto, 'oncomplete', { ...descriptor, set(fn) {
      if (this.db.name !== 'grading-studio-keep' || this.mode !== 'readwrite' || !this.objectStoreNames.contains('work')) {
        return descriptor.set.call(this, fn);
      }
      Object.defineProperty(proto, 'oncomplete', descriptor);
      descriptor.set.call(this, e => { window.finishWrite = () => fn.call(this, e); });
    } });
  });
}
const forceSync = p => p.evaluate(() => drive.syncNow());
const driveStatus = p => p.evaluate(() => drive.syncState());
const refresh = p => p.evaluate(() => window.dispatchEvent(new Event('focus')));
const versionless = () => Object.assign(fakeDrive(), { noTag: true });
function phoneChange(D, update) {
  const out = D.file();
  update(out.work[id], out);
  D.body = JSON.stringify(out);
  D.etag++;
}
const phoneRecord = (text = 'From the phone') => ({
  g: { rubric: [], points: '', comment: text }, f: {}, h: {}, at: Date.now(), v: { mobile: Date.now() },
});

for (const event of ['pagehide', 'beforeunload']) test('returning from ' + event + ' promotes quick-only ink and takes the next phone edit', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to receive');
  await observeDrive(a);
  await a.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }));
  await tick(a);
  await a.evaluate(type => window.dispatchEvent(new Event(type, { cancelable: true })), event);
  assert.ok(await a.evaluate(id => !!JSON.parse(localStorage.getItem(id))?.s, id));
  phoneChange(D, w => { w.s[keys[1]] = phoneRecord(); });
  await a.evaluate(type => {
    delete navigator.onLine;
    if (type === 'pagehide') window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    else window.dispatchEvent(new Event('focus'));
  }, event);
  await until(async () => (await storedStudent(a))?.f[paths[0]][0]?.length === 1, 'quick copy reached IndexedDB after return', 3000);
  await until(() => a.evaluate(() => __mark.state().batch.students[1].grade.comment === 'From the phone'), 'phone edit arrived');
  await until(() => onDrive(D)?.f[paths[0]][0]?.length === 1, 'last mark reached Drive');
  assert.equal(await ink(a), 1);
  assert.equal(await a.$eval('[data-save]', el => el.dataset.save), 'saved');
});

test('a cancelled beforeunload promotes its quick copy without any focus or visibility event', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to edit');
  await a.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    window.returns = 0;
    for (const event of ['focus', 'pageshow', 'visibilitychange']) window.addEventListener(event, () => window.returns++);
  });
  await scoreThree(a);
  await a.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  assert.equal(await storedStudent(a), null, 'not yet in IndexedDB');
  await until(async () => (await storedStudent(a))?.g.rubric[0] === 3, 'the return timer promoted the score', 2500);
  assert.equal(await a.evaluate(() => window.returns), 0);
});

test('a busy paper cannot block another assignment or a manual sync', async t => {
  const D = versionless(); addSecondAssignment(D);
  const a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to receive');
  await observeDrive(a);
  await composing(a, true);
  phoneChange(D, (w, out) => { w.s[keys[0]] = phoneRecord(); out.work[otherId].s[keys[0]] = phoneRecord('Other download'); });
  const before = await a.evaluate(() => drive.syncAt());
  await forceSync(a);
  assert.equal(await driveStatus(a), 'saving');
  assert.equal(await a.evaluate(() => drive.syncAt()), before);
  assert.equal((await storedStudent(a, otherId))?.g.comment, 'Other download');
  assert.equal(await a.evaluate(() => document.activeElement.matches('.mk-cmt')), true);
  const reads = calls(D, a, 'read').length;
  await forceSync(a);
  assert.ok(calls(D, a, 'read').length > reads);
  await composing(a, false);
  await a.evaluate(() => document.activeElement.blur());
  await until(async () => (await gradeOnScreen(a))[1] === 'From the phone', 'the waiting paper also caught up');
});

test('the direct snapshot never labels changed page structure as the previous paper', async t => {
  const { a, b, sent } = await direct(t);
  await tick(a);
  await until(() => ink(b), 'first stroke delivered');
  await a.evaluate(() => __mark.saved());
  sent.length = 0;
  // Rotate the page and its ink in the same turn, then commit a score
  // before the full save, just as a quick turn followed by a tap would.
  await a.evaluate(() => {
    const s = __mark.state(), st = s.batch.students[0], f = st.files[0], m = f.marks[0][0];
    f.rot = { 0: 90 };
    [m.x, m.y] = [s.pages[0].H - m.y, m.x];
    s.saveSoon();
    document.querySelector('.mk-crit[data-row="0"] [data-v="3"]').click();
  });
  await a.evaluate(() => __mark.saved());
  assert.equal((await storedStudent(a)).r[paths[0]][0], 90);
  assert.equal(sent.length, 0, 'no ink in the wrong coordinate system');
  assert.equal((await storedStudent(b)).f[paths[0]][0][0].x, 160);
});

test('only the sender writes a normal burst with no exposed ETag', async t => {
  const { a, b, D } = await direct(t, versionless());
  D.calls.length = 0;
  await tick(a);
  await tick(a, 0, 250);
  await until(async () => await ink(b) === 2, 'both marks arrived directly');
  await until(() => onDrive(D)?.f[paths[0]][0].length === 2, 'sender uploaded the burst');
  await observeDrive(b);
  await b.waitForFunction(() => !drive.S.busy && drive.S.polling.interval === 20000 && Number.isFinite(drive.S.polling.next));
  assert.equal(calls(D, b, 'write').length, 0);
  assert.equal(calls(D, a, 'write').length, 1);
  assert.equal(calls(D, a, 'write')[0].match, undefined);
});

test('a direct receipt reaches Drive if the sender disappears before uploading', async t => {
  const { a, b, D } = await direct(t, versionless());
  D.calls.length = 0;
  await tick(a);
  await until(() => ink(b), 'the laptop sent the mark directly', 900);
  await a.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }));
  await a.close();
  await b.evaluate(() => window.setLink('none'));
  await until(() => onDrive(D)?.f[paths[0]][0].length, 'the surviving phone made the mark durable', 7500);
  assert.equal(calls(D, a, 'write').length, 0);
  assert.equal(calls(D, b, 'write').length, 1);
  assert.equal(await ink(b), 1);
});

test('a receipt appears only after the complete incoming copy is stored', async t => {
  const { a, b } = await direct(t);
  await holdCompletion(b);
  await tick(a);
  await b.waitForFunction(() => !!window.finishWrite);
  try {
    await b.evaluate(() => new Promise(requestAnimationFrame));
    assert.doesNotMatch(await b.$eval('.mk-live', el => el.title), /Received/);
  } finally { await b.evaluate(() => window.finishWrite()); }
  await until(() => b.$('.mk-live time'), 'receipt after the commit');
});

async function homeBeside(t, opener = false) {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready for a second tab');
  const home = opener ? (await Promise.all([
    new Promise(resolve => a.once('popup', resolve)), a.evaluate(() => { window.open('about:blank'); }),
  ]))[0] : await a.browserContext().newPage();
  await home.setBypassServiceWorker(true); await D.hook(home);
  await home.goto(site.url + 'next/#/home');
  await until(() => calls(D, home, 'read').length, 'home tab reconnected');
  await observeDrive(home);
  await home.evaluate(() => drive.S.busy);
  await a.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }));
  return { a, home, D };
}

async function deleteOnPhone(D) {
  const { workVec } = await import('../../src/engines/merge.js');
  phoneChange(D, (work, out) => {
    out.tomb[id] = { t: Date.now(), name: 'Draft', v: { ...workVec(work), mobile: Date.now() } };
    delete out.work[id]; delete out.meta[id]; delete out.files[id];
  });
}

test('reopening an unsaved paper hands off its view lock and a sibling can delete after recovery', async t => {
  const { a, home, D } = await homeBeside(t);
  const locks = () => home.evaluate(async id => (await navigator.locks.query()).held.filter(l => l.name === 'gs-view-' + id).length, id);
  await a.bringToFront();
  await a.evaluate(id => {
    const put = IDBObjectStore.prototype.put, set = Storage.prototype.setItem;
    const fail = () => { throw new DOMException('Disk full', 'QuotaExceededError'); };
    Storage.prototype.setItem = function (k, v) { return k === id ? fail() : set.call(this, k, v); };
    IDBObjectStore.prototype.put = function (v, k) { return this.name === 'work' && k === id ? fail() : put.call(this, v, k); };
    window.mend = () => { Storage.prototype.setItem = set; IDBObjectStore.prototype.put = put; };
  }, id);
  await scoreThree(a);
  await a.evaluate(() => { location.hash = '#/home'; });
  await a.waitForSelector('.hello');
  assert.equal(await locks(), 1, 'the failed save still holds the paper');
  await a.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, id);
  await a.waitForSelector(scoreButton, { timeout: 4500 });
  assert.equal((await gradeOnScreen(a))[0], true, 'the unsaved score was reopened');
  await a.evaluate(() => window.mend());
  await comment(a, 'Storage recovered');
  assert.equal(await a.evaluate(() => __mark.saved()), true);
  await a.evaluate(() => { location.hash = '#/home'; });
  await a.waitForSelector('.hello');
  await forceSync(home);
  assert.equal(onDrive(D)?.g.rubric[0], 3);
  await deleteOnPhone(D);
  await forceSync(home);
  assert.equal(await locks(), 0, 'both view locks released');
  assert.ok(await hasTomb(home), 'sibling could apply the deletion');
  assert.equal(await storedStudent(home), null);
});

for (const gone of [false, true]) test('a closing save just after the newest-work read defeats a stale ' +
  (gone ? 'deletion' : 'incoming put'), async t => {
  const { a, home, D } = await homeBeside(t, true);
  if (gone) await deleteOnPhone(D);
  else phoneChange(D, w => { w.s[keys[1]] = phoneRecord(); w.t = Date.now() + 3600000; });
  // Let newestWork read both copies. Before it can return the old quick
  // value, the other tab runs its real, synchronous pagehide save. Its view
  // lock is released before the Home tab can try for an exclusive one.
  await home.evaluate((id, key, selector) => {
    const read = IDBObjectStore.prototype.get, get = Storage.prototype.getItem;
    const request = navigator.locks.request.bind(navigator.locks);
    const closed = new Promise(done => { window.closedPaper = done; });
    navigator.locks.request = async (name, ...args) => {
      if (name === 'gs-view-' + id) await closed;
      return request(name, ...args);
    };
    let readWork = false;
    IDBObjectStore.prototype.get = function (k) {
      const r = read.call(this, k);
      if (this.name === 'work' && k === id) r.addEventListener('success', () => { readWork = true; });
      return r;
    };
    Storage.prototype.getItem = function (k) {
      const value = get.call(this, k);
      if (k === id && readWork) {
        Storage.prototype.getItem = get;
        IDBObjectStore.prototype.get = read;
        opener.document.querySelector(selector).click();
        opener.dispatchEvent(new opener.Event('pagehide'));
        window.closingScore = JSON.parse(get.call(this, k))?.s[key]?.g.rubric[0];
      }
      return value;
    };
  }, id, keys[0], scoreButton);
  const syncing = forceSync(home);
  try {
    await home.waitForFunction(() => window.closingScore === 3, { timeout: 4000 });
    await a.close();
  } finally { await home.evaluate(() => window.closedPaper()); await syncing; }
  assert.equal(await hasTomb(home), false);
  assert.equal(D.file().work[id]?.s[keys[0]]?.g.rubric[0], 3, 'the closing score reached Drive');
  if (!gone) assert.equal(onDrive(D, 1)?.g.comment, 'From the phone');
  assert.ok(calls(D, home, 'write').every(x => !x.match));
});

test('a quick save before an incoming put commits aborts that transaction', async t => {
  const { a, home, D } = await homeBeside(t, true);
  phoneChange(D, w => { w.s[keys[1]] = phoneRecord(); w.t = Date.now() + 3600000; });
  await home.evaluate((id, selector) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v, k) {
      const r = put.call(this, v, k);
      if (this.name === 'work' && k === id) {
        IDBObjectStore.prototype.put = put;
        for (const type of ['abort', 'complete']) this.transaction.addEventListener(type, () => { window.outcome = type; });
        r.addEventListener('success', () => {
          opener.document.querySelector(selector).click();
          opener.dispatchEvent(new opener.Event('pagehide'));
        });
      }
      return r;
    };
  }, id, scoreButton);
  const syncing = forceSync(home);
  try { await home.waitForFunction(() => window.outcome, { timeout: 4000 }); }
  finally { await a.close(); await syncing; }
  assert.equal(await home.evaluate(() => window.outcome), 'abort');
  assert.equal(onDrive(D)?.g.rubric[0], 3);
  assert.equal(onDrive(D, 1)?.g.comment, 'From the phone');
});

test('a missing lock query cannot strand a deferred deletion after the other tab closes', async t => {
  const { a, home, D } = await homeBeside(t);
  await deleteOnPhone(D);
  await forceSync(home);
  assert.equal(await driveStatus(home), 'saving');
  assert.equal(await hasTomb(home), false);
  await home.evaluate(() => { navigator.locks.query = undefined; });
  await a.close();
  await until(() => hasTomb(home), 'the next idle version check retried the protected deletion', 19500);
});

test('a closing tab beats a future-dated Drive put when its stamp changes during the write', async t => {
  const { a, home, D } = await homeBeside(t);
  phoneChange(D, w => { w.s[keys[1]] = phoneRecord(); w.t = Date.now() + 3600000; });
  await holdCompletion(home);
  const syncing = forceSync(home);
  await home.waitForFunction(() => window.finishWrite, { timeout: 5000 });
  try {
    await comment(a, 'Saved while closing');
    await a.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.equal(await home.evaluate((id, key) => JSON.parse(localStorage.getItem(id))?.s[key]?.g.comment, id, keys[0]), 'Saved while closing');
    await a.close();
  } finally { await home.evaluate(() => window.finishWrite()); }
  await syncing;
  assert.equal((await storedStudent(home))?.g.comment, 'Saved while closing');
  assert.equal(onDrive(D)?.g.comment, 'Saved while closing');
  assert.equal(onDrive(D, 1)?.g.comment, 'From the phone');
  assert.ok(calls(D, home, 'write').every(x => !x.match));
});

test('a Drive deletion waits for the save lock and restores a newer edit before removing anything', async t => {
  const { a, home, D } = await homeBeside(t);
  await deleteOnPhone(D);
  // Prevent the competing window's automatic navigation from hiding
  // the premature deletion we are testing on the old build.
  await a.evaluate(() => window.addEventListener('storage', e => {
    if (e.key?.startsWith('gsc.forgot.')) e.stopImmediatePropagation();
  }, true));
  await lockSave(home);
  let syncing;
  try {
    await scoreThree(a);
    await a.evaluate(() => { window.savingEdit = __mark.saved(); });
    await until(() => saveWaiting(home), 'a real score is waiting for the lock');
    syncing = forceSync(home);
    await until(() => home.evaluate(async id => !!JSON.parse(localStorage.getItem('gs.tomb'))?.[id] ||
      (await navigator.locks.query()).pending.filter(l => l.name === 'gs-save').length >= 2, id), 'deletion queued');
    assert.equal(await home.evaluate(id => !!JSON.parse(localStorage.getItem('gs.tomb'))?.[id], id), false,
      'not even a tombstone may be committed before the check');
    await home.evaluate(() => window.unlock());
    await until(async () => (await storedStudent(home))?.g.rubric[0] === 3, 'edit committed');
    await syncing;
    assert.equal(await a.evaluate(() => window.savingEdit), true);
    assert.equal(onDrive(D)?.g.rubric[0], 3);
    assert.equal(D.file().tomb[id], undefined);
  } finally { await home.evaluate(() => window.unlock()); await syncing; }
});

test('Sync now acknowledges the edit it flushes before reading local work', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to edit');
  await observeDrive(a);
  const [before, after, status] = await a.evaluate(async selector => {
    await drive.S.busy;
    const at = drive.syncAt();
    document.querySelector(selector).click();
    await drive.syncNow();
    return [at, drive.syncAt(), drive.syncState()];
  }, scoreButton);
  assert.equal(onDrive(D).g.rubric[0], 3, 'the upload contains the flushed score');
  assert.equal(status, 'synced', 'no later save needs another round trip');
  assert.ok(after > before);
});

test('Sync now retries a failed quick and full save when storage recovers', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to edit');
  await observeDrive(a);
  const saved = await a.evaluate(async (id, selector) => {
    const put = IDBObjectStore.prototype.put, set = Storage.prototype.setItem;
    const fail = () => { throw new DOMException('Disk full', 'QuotaExceededError'); };
    Storage.prototype.setItem = function (k, v) { return k === id ? fail() : set.call(this, k, v); };
    IDBObjectStore.prototype.put = function (v, k) { return this.name === 'work' && k === id ? fail() : put.call(this, v, k); };
    try {
      document.querySelector(selector).click();
      return await __mark.saved();
    } finally { Storage.prototype.setItem = set; IDBObjectStore.prototype.put = put; }
  }, id, scoreButton);
  assert.equal(saved, false);
  assert.equal(await storedStudent(a), null);
  await forceSync(a);
  assert.equal((await storedStudent(a))?.g.rubric[0], 3);
  assert.equal(onDrive(D)?.g.rubric[0], 3);
});

test('a later local save and an unfinished paper upload cannot be reported as synced', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to edit');
  await observeDrive(a);
  let release;
  D.intercept = call => {
    if (call.op === 'write' && !release) return new Promise(r => { release = r; });
  };
  await scoreThree(a); await a.evaluate(() => __mark.saved());
  const syncing = forceSync(a);
  await until(() => release, 'first upload waiting');
  try {
    await comment(a, 'Later save');
    await a.evaluate(() => __mark.saved());
  } finally { release(); }
  await syncing;
  assert.equal(await driveStatus(a), 'saving');
  for (const state of ['saving', 'offline', 'signin']) {
    assert.equal(await a.evaluate(s => { drive.S.state = s; drive.setPapersState(''); return drive.syncState(); }, state), state);
  }
  await forceSync(a);
  assert.equal(onDrive(D).g.comment, 'Later save');
});

test('a structural change waits for closing without advancing the successful sync stamp', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready for another edit');
  await observeDrive(a);
  // Drive already has the files while its reply is still in flight. Take the
  // baseline after that upload has finished updating the laptop's sync time.
  await a.waitForFunction(() => !drive.S.busy);
  const before = await a.evaluate(() => drive.syncAt());
  phoneChange(D, w => { w.s[keys[0]] = { ...phoneRecord(), r: { [paths[0]]: { 0: 90 } } }; });
  await forceSync(a);
  assert.notEqual(await driveStatus(a), 'synced');
  assert.equal(await a.evaluate(() => drive.syncAt()), before);
  await a.waitForSelector('[data-live=pending]');
  assert.equal(await storedStudent(a), null);
  await a.evaluate(() => { location.hash = '#/home'; });
  await until(async () => (await storedStudent(a))?.r[paths[0]][0] === 90, 'closed download received the change');
  await until(async () => await driveStatus(a) === 'synced', 'complete after closing');
});

test('undoing and redoing a page turn repositions incoming pen, highlight, margin note and text', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to turn');
  await observeDrive(a);
  const H = await a.evaluate(() => __mark.state().pages[0].H);
  await a.waitForSelector('.mk-paper [data-rot="1"]');
  await a.$eval('.mk-paper [data-rot="1"]', el => el.click());
  await a.waitForFunction(h => __mark.ready && __mark.state().pages[0]?.W === h, {}, H);
  await a.evaluate(() => __mark.saved());
  await forceSync(a);
  const colour = '#225599';
  const marks = [
    { t: 'pen', pts: [[111, 80, .5], [133, 90, .6]], color: colour, w: 2 },
    { t: 'hl', x: 160, y: 160, w: 50, h: 20, color: colour },
    { t: 'note', ax: 175, ay: 260, text: 'Remote note', color: colour },
    { t: 'text', x: 310, y: 310, text: 'Remote text', size: 12, color: colour },
  ];
  phoneChange(D, w => {
    const r = w.s[keys[0]];
    assert.equal(r.r[paths[0]][0], 90);
    r.f = { [paths[0]]: { 0: marks } };
    r.v.mobile = r.at = Date.now();
  });
  await forceSync(a);
  const current = () => a.evaluate(() => __mark.state().batch.students[0].files[0].marks[0]);
  assert.deepEqual(await current(), marks);
  await undo(a);
  const [pen, hl, note, text] = await current();
  assert.deepEqual(pen.pts, [[80, H - 111, .5], [90, H - 133, .6]]);
  assert.deepEqual([hl.x, hl.y, hl.w, hl.h], [160, H - 210, 20, 50]);
  assert.deepEqual([note.ax, note.ay], [260, H - 175]);
  assert.equal(text.text, 'Remote text');
  assert.notEqual(text.x, 310);
  await undo(a, true);
  assert.deepEqual(await current(), marks);
});

// Exercise the same input tag as speech recognition without requesting a microphone.
async function asDictated(p, selector) {
  await p.$eval(selector, el => {
    const voice = {};
    el.addEventListener('input', e => { e.dictated = voice; }, true);
  });
}

test('undoing a dictated comment keeps the score received from the phone', async t => {
  const { a, b } = await direct(t);
  await asDictated(a, '.mk-cmt');
  await comment(a, 'Spoken draft');
  await a.evaluate(() => __mark.saved());
  await until(async () => (await gradeOnScreen(b))[1] === 'Spoken draft', 'the phone received the comment');
  await scoreThree(b);
  await until(async () => (await gradeOnScreen(a))[0], 'the laptop received the score');
  await a.bringToFront();
  await undo(a);
  assert.deepEqual(await gradeOnScreen(a), [true, '']);
  await undo(a, true);
  assert.deepEqual(await gradeOnScreen(a), [true, 'Spoken draft']);
});

for (const voice of [false, true]) test(voice
  ? 'undoing a voice-tagged notes step keeps the incoming phone line'
  : 'a link receipt cannot turn a later undo into a deletion of the other device’s typed notes', async t => {
  const { a, b } = await direct(t);
  await a.waitForSelector('[data-pmore]'); await a.click('[data-pmore]');
  await a.waitForSelector('.pop [role^="menuitem"]');
  await a.evaluate(() => [...document.querySelectorAll('.pop [role^="menuitem"]')]
    .find(e => (e.querySelector('b') || e).textContent.trim() === 'Typed notes').click());
  // Opening Typed notes focuses the editor after it appears. Finish
  // opening before typing, or that focus can undo the blur below.
  await a.waitForFunction(() => document.activeElement?.matches('.mk-tn .tned'));
  if (voice) await asDictated(a, '.mk-tn .tned');
  await a.click('.mk-tn .tned'); await a.keyboard.type('First');
  if (voice) assert.ok(await a.evaluate(() => !!__mark.state().undoStack.at(-1).voice));
  await a.evaluate(() => document.activeElement.blur());
  const notes = p => p.evaluate(() => __mark.state().batch.students[0].grade.tn?.l.map(x => x.s).join(' '));
  await until(async () => (await notes(b))?.includes('First'), 'original notes reached the phone');
  await a.evaluate(() => __mark.saved());
  await b.evaluate(() => {
    const s = __mark.state();
    s.batch.students[0].grade.tn.l.push({ s: 'Peer' }); s.saveSoon();
  });
  await until(async () => (await notes(a))?.includes('Peer'), 'phone notes came back');
  await undo(a);
  assert.equal(await notes(a), 'Peer');
  await undo(a, true);
  assert.equal(await notes(a), 'First Peer');
});

test('undo and redo preserve a second criterion scored on the other device', async t => {
  const { a, b } = await direct(t);
  await scoreThree(a); await a.evaluate(() => __mark.saved());
  await until(async () => (await gradeOnScreen(b))[0], 'first criterion reached the phone');
  await b.$eval('.mk-crit[data-row="1"] [data-v="2"]', el => el.click());
  const scores = p => p.evaluate(() => {
    const r = __mark.state().batch.students[0].grade.rubric; return [r[0] ?? null, r[1] ?? null];
  });
  await until(async () => (await scores(a))[1] === 2, 'second criterion reached the laptop');
  await undo(a);
  assert.deepEqual(await scores(a), [null, 2]);
  await undo(a, true);
  assert.deepEqual(await scores(a), [3, 2]);
});

test('a manual sync during a quota pause visibly queues a retry and both couriers observe the pause', async t => {
  const D = versionless();
  D.real = true;
  const a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'connected');
  await observeDrive(a);
  let failedAt;
  D.intercept = call => {
    if (call.op === 'read' && !failedAt) {
      failedAt = call.at;
      return { status: 429, headers: { 'Retry-After': '7' } };
    }
  };
  await forceSync(a);
  assert.equal(await driveStatus(a), 'not');
  await forceSync(a);
  assert.equal(await driveStatus(a), 'saving');
  await a.evaluate(() => window.dispatchEvent(new Event('online')));
  assert.equal(await driveStatus(a), 'saving');
  await until(() => calls(D, a, 'read').some(c => c.at >= failedAt + 6950), 'scheduled sync was retried', 10000);
  assert.deepEqual(D.calls.filter(c => c.at > failedAt + 150 && c.at < failedAt + 6950).map(c => c.op), [],
    'no handshake or sync requests inside the quota pause');
});

test('a conflict choice during a quota pause applies once when the retry is due', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'ready to edit');
  await observeDrive(a);
  await comment(a, 'Laptop draft');
  await a.evaluate(() => __mark.saved());
  phoneChange(D, w => { w.s[keys[0]] = phoneRecord('Phone draft'); });
  await forceSync(a);
  assert.equal(await a.evaluate(() => drive.S.questions?.asks.length), 1);
  let blocked;
  D.intercept = call => {
    if (call.op === 'read' && !blocked) { blocked = true; return { status: 429 }; }
  };
  await forceSync(a);
  assert.ok(blocked);
  await a.evaluate(() => {
    const { asks, email } = drive.S.questions, q = asks[0];
    return drive.syncNow({ email, asks, picked: { [q.id + '|' + q.key]: 'b' } });
  });
  assert.equal(await driveStatus(a), 'saving');
  await until(async () => ['not', 'synced'].includes(await driveStatus(a)), 'retry completed', 9000);
  assert.equal(await a.evaluate(() => drive.S.questions), null, 'the same question did not return');
  assert.equal((await storedStudent(a)).g.comment, 'Phone draft');
  assert.equal(onDrive(D).g.comment, 'Phone draft');
});

test('scrolling while directly connected does not turn on rapid polling', async t => {
  const { a, b, D } = await direct(t);
  const devices = [[a, 'laptop'], [b, 'phone']];
  const snapshot = p => p.evaluate(() => ({ ...drive.S.polling, now: performance.now() }));
  await Promise.all(devices.map(async ([p, name]) => {
    await observeDrive(p);
    // Even a direct link owes a startup list. Wait for its reply and
    // the next ordinary check to be scheduled before counting anything.
    await until(() => calls(D, p, 'version').some(c => c.paired), name + ' made its first poll', 25000);
    await p.waitForFunction(() => !drive.S.busy && drive.S.polling.interval === 20000 &&
      Number.isFinite(drive.S.polling.next) && document.querySelector('[data-live=direct]'));
  }));
  await a.mouse.move(...await point(a));
  await a.evaluate(() => {
    window.wheels = 0;
    document.querySelector('.mk-paper').addEventListener('wheel', () => ++window.wheels, { passive: true });
  });
  const before = await Promise.all(devices.map(([p]) => snapshot(p)));
  const start = Date.now();
  for (let i = 1; i <= 6; i++) {
    await a.mouse.wheel({ deltaY: 40 });
    await a.waitForFunction(n => window.wheels >= n, {}, i);
  }
  const after = await Promise.all(devices.map(([p]) => snapshot(p)));
  const elapsed = Date.now() - start;
  // A full sync also reads version metadata. Only the paired list is
  // a scheduled poll. Include both in the failure trace for each device.
  const versions = devices.map(([p]) => calls(D, p, 'version').filter(c => c.at >= start));
  const report = devices.map(([, name], i) => {
    const all = versions[i], times = all.map(c => (c.paired ? 'poll' : 'metadata') + ' +' + (c.at - start) + ' ms');
    return name + ' in ' + elapsed + ' ms, ' + all.length + ' version calls ' + times.join(', ') +
      ', interval ' + after[i].interval + ' ms, next check in ' + Math.round(after[i].next - after[i].now) + ' ms';
  }).join('\n');
  const ordinary = (initial, end) => end.interval === 20000 && Number.isFinite(end.next) &&
    end.next >= initial.next && end.next - end.now <= end.interval;
  for (const [i, end] of after.entries()) {
    const due = before[i].next, allowed = end.now < due ? 0 : 1 + Math.floor((end.now - due) / 20000);
    assert.ok(versions[i].filter(c => c.paired).length <= allowed, report);
    assert.ok(ordinary(before[i], end), report);
    if (!versions[i].length) assert.equal(end.next, due, report);
  }
  // A brief loss really should restore rapid polling, even after the
  // connection is back. The same check must reject that schedule.
  await a.evaluate(() => { window.setLink('none'); window.setLink('direct'); });
  const rapid = await snapshot(a);
  assert.equal(rapid.interval, 2000, report);
  assert.equal(ordinary(after[0], rapid), false, report);
});

test('the Drive metadata validator is never sent as an upload precondition', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'connected');
  await observeDrive(a);
  await a.evaluate(() => {
    const send = window.fetch.bind(window);
    window.fetch = async (url, opts) => {
      const r = await send(url, opts);
      if (!String(url).includes('/f1?fields=id,version')) return r;
      return new Response(await r.text(), { status: 200, headers: { ETag: '"metadata-only"' } });
    };
  });
  D.calls.length = 0;
  await scoreThree(a); await forceSync(a);
  assert.equal(calls(D, a, 'write').length, 1);
  assert.equal(calls(D, a, 'write')[0].match, undefined);
});

test('a missing sync file is rediscovered from a fresh listing without reopening', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'connected');
  await observeDrive(a);
  D.body = null;
  D.intercept = call => !D.body && ['version', 'read'].includes(call.op) ? { status: 404 } : null;
  await scoreThree(a); await forceSync(a);
  assert.equal(D.file()?.work[id]?.s[keys[0]]?.g.rubric[0], 3);
  await until(async () => await driveStatus(a) === 'synced', 'the queued save also finished');
});

test('a marking route without a kept paper does not reject every incoming change', async t => {
  const D = versionless(), a = await device(t, D);
  await until(() => D.file()?.files?.[id], 'connected');
  await observeDrive(a);
  await a.evaluate(() => { location.hash = '#/home'; });
  await a.waitForSelector('.hello');
  await a.evaluate(id => new Promise((resolve, reject) => {
    const open = indexedDB.open('grading-studio-keep');
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('papers', 'readwrite');
      tx.objectStore('papers').delete(id);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), id);
  phoneChange(D, (w, out) => { delete out.files[id]; });
  await forceSync(a);
  await a.evaluate(id => { drive.P.files = {}; location.hash = '#/mark/' + encodeURIComponent(id); }, id);
  await a.waitForFunction(() => document.body.textContent.includes('aren’t kept in this browser'), { timeout: 5000 });
  await a.evaluate(() => drive.S.busy);
  phoneChange(D, w => { w.s[keys[0]] = phoneRecord(); });
  await refresh(a);
  await until(async () => (await storedStudent(a))?.g.comment === 'From the phone', 'grade kept for the missing paper', 3000);
  await until(async () => await driveStatus(a) === 'synced', 'sync finished', 2000);
});

test('a lone laptop relies on the combined revision check after negotiation stops', async t => {
  const D = versionless(); D.real = true;
  D.signalN = 1;
  D.signals = [{ id: 's1', version: 1, body: JSON.stringify({ app: 'Grading Studio live-link', v: 99, peers: {}, sig: {} }) }];
  // The standalone link's idle probe would run after 15.2 s plus up
  // to 500 ms jitter. Bring only that timer forward, so any stray probe
  // would fire well before the app's next combined revision check.
  const hook = D.hook;
  D.hook = async p => {
    await p.evaluateOnNewDocument(() => {
      const later = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => later(fn, ms >= 15200 && ms < 15700 ? 50 : ms, ...args);
    });
    await hook(p);
  };
  const a = await device(t, D);
  await observeLink(a);
  await a.waitForFunction(() => window.linkState() === 'none', { timeout: 35000 });
  const probes = D.signalReqs;
  const before = calls(D, a, 'version').length;
  await until(() => calls(D, a, 'version').slice(before).some(c => c.paired), 'combined check while the link is idle');
  assert.equal(D.signalReqs, probes, 'no separate signaling probe');
});

async function goHome(p) {
  await p.evaluate(() => { location.hash = '#/home'; });
  await p.waitForSelector('.hello');
  await p.evaluate(() => drive.S.busy);
}
async function forgetPaper(p, D) {
  // The class page uses this same command, including safety copies,
  // the real tombstone vector and removal of the local paper.
  const [file] = Object.entries(require('../../../dist/meta.json').outputs)
    .find(([, o]) => o.entryPoint === 'next/src/app/class/assignment.jsx');
  await goHome(p);
  const ok = await p.evaluate(async (file, id) => {
    const { forgetDownload } = await import(new URL(file, document.baseURI).href);
    return forgetDownload(id, 'Draft');
  }, file, id);
  assert.ok(ok);
  await forceSync(p);
  assert.ok(D.file().tomb[id]);
  assert.equal(D.file().work[id], undefined);
}
const kept = p => p.evaluate(id => new Promise((resolve, reject) => {
  const r = indexedDB.open('grading-studio-keep');
  r.onerror = () => reject(r.error);
  r.onsuccess = () => {
    const db = r.result, tx = db.transaction(['work', 'meta', 'papers']);
    const reads = ['work', 'meta', 'papers'].map(store => tx.objectStore(store).count(id));
    tx.oncomplete = () => { db.close(); resolve(reads.map(r => r.result)); };
    tx.onabort = () => reject(tx.error);
  };
}), id);
const hasTomb = p => p.evaluate(id => !!JSON.parse(localStorage.getItem('gs.tomb'))?.[id], id);

test('the direct channel rejects a bare gone even while the receiver has a pending edit', async t => {
  const { a, D, deliver } = await direct(t, versionless());
  D.drop = true;
  await scoreThree(a);
  await deliver({ to: a, message: { batch: id, kind: 'gone', v: { mobile: Date.now() } } });
  await a.evaluate(() => __mark.saved());
  assert.equal(await hasTomb(a), false);
  assert.equal((await storedStudent(a)).g.rubric[0], 3);
  assert.deepEqual(await kept(a), [1, 1, 1]);
});

for (const linked of [false, true]) {
  const how = linked ? 'with the direct link' : 'over Drive alone';
  const openPair = async t => {
    const pairOfDevices = await (linked ? direct : pair)(t, versionless());
    const { a, b } = pairOfDevices;
    await Promise.all([observeDrive(a), observeDrive(b)]);
    // Disconnect only the transport for the deleting device by leaving
    // its marking screen. A delayed direct packet mustn't decide a deletion.
    return pairOfDevices;
  };
  for (const stage of ['debounce', 'in flight']) test('deleting on the phone during a laptop save (' + stage + ') restores both copies ' + how, async t => {
    const { a, b, D, sent } = await openPair(t);
    // An independent Home tab is syncing while the laptop is grading.
    const home = await a.browserContext().newPage();
    await home.setBypassServiceWorker(true);
    await D.hook(home); await home.goto(site.url + 'next/#/home');
    await until(() => calls(D, home, 'read').length, 'second laptop tab signed in');
    await observeDrive(home); await home.evaluate(() => drive.S.busy);
    // Stop the phone at its upload so neither a background check nor
    // a slow machine can deliver the tombstone before the edit starts.
    // Its marking screen has closed. The laptop can still have a last
    // data-channel message in flight which the phone won't receive.
    await a.bringToFront();
    await a.evaluate(() => drive.S.busy);
    D.drop = true;
    let publish, syncing;
    D.intercept = c => {
      if (c.page === b && c.op === 'write' && !publish) return new Promise(r => { publish = r; });
    };
    const forgetting = forgetPaper(b, D);
    try {
      await until(() => publish, 'phone has prepared its deletion');
      if (stage === 'in flight') await holdCompletion(a);
      await comment(a, 'Still here');
      await a.evaluate(() => document.activeElement.blur());
      if (stage === 'in flight') {
        await a.evaluate(() => { window.savingEdit = __mark.saved(); });
        await until(() => a.evaluate(() => !!window.finishWrite), 'the edit has a write in progress', 3000);
      } else assert.equal(await storedStudent(a), null, 'debounce is still running');
      if (linked) await until(() => sent.some(e => e.from === a), 'edit offered to the last known link', 400);
      publish(); await forgetting;
      const before = calls(D, home, 'read').length;
      syncing = forceSync(home);
      await until(() => calls(D, home, 'read').length > before, 'the deletion was read');
      await until(async () => await saveWaiting(home) || !(await home.evaluate(() => !!drive.S.busy)),
        'the deletion reached the save lock or finished checking');
      assert.equal(await hasTomb(home), false, 'a pending edit cannot be deleted');
    } finally {
      publish?.();
      if (stage === 'in flight') await a.evaluate(() => window.finishWrite?.()).catch(() => {});
      await forgetting;
      await syncing;
    }
    await until(async () => (await storedStudent(home))?.g.comment === 'Still here', 'laptop saved');
    await forceSync(home);
    // The marking tab can publish just after Home, queuing a follow-up.
    // Require both tabs to be idle on the same Drive revision for two polls.
    // Check the contents separately so a missing record still fails.
    const idle = p => p.evaluate(() => !drive.S.busy);
    let previous;
    await until(async () => {
      const revision = D.etag;
      const quiet = (await Promise.all([idle(a), idle(home)])).every(Boolean) && revision === D.etag;
      const done = quiet && revision === previous;
      previous = quiet ? revision : null;
      return done;
    }, 'both laptop tabs finished syncing');
    assert.equal(D.file().tomb[id], undefined);
    assert.ok(D.file().work[id], 'the restored paper is on Drive');
    assert.equal(onDrive(D).g.comment, 'Still here');
    await forceSync(b);
    assert.equal((await storedStudent(b))?.g.comment, 'Still here');
    assert.equal(await hasTomb(b), false);
    assert.deepEqual(await kept(a), [1, 1, 1]);
    assert.ok(D.calls.filter(c => c.op === 'write').every(c => !c.match));
  });

  for (const open of [true, false]) test('an unchanged ' + (open ? 'open' : 'closed') + ' paper accepts deletion ' + how, async t => {
    const { a, b, D } = await openPair(t);
    if (!open) await goHome(a);
    await forgetPaper(b, D);
    await forceSync(a);
    if (open) {
      assert.equal(await hasTomb(a), false);
      assert.deepEqual(await kept(a), [1, 1, 1]);
      assert.equal(await a.evaluate(() => __mark.ready), true);
      assert.notEqual(await driveStatus(a), 'synced');
      await a.evaluate(() => {
        window.puts = 0;
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          if (this.name === 'work') ++window.puts;
          return put.apply(this, args);
        };
      });
      await goHome(a);
      await until(async () => (await kept(a)).every(n => !n), 'closing accepted the deletion');
      assert.equal(await a.evaluate(() => window.puts), 0, 'closing did not write a stale copy');
    }
    for (const p of [a, b]) {
      await forceSync(p);
      assert.deepEqual(await kept(p), [0, 0, 0]);
      assert.equal(await hasTomb(p), true);
    }
    assert.equal(D.file().work[id], undefined);
    assert.ok(D.file().tomb[id]);
  });
}
