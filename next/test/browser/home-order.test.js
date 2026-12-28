// Home puts the work first, on a laptop and a phone; Focus and the theme each in one place; and the phone's Classes and Settings.
// Made-up classes, students and work only (test/helpers/steady.js). npm run next:browser.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { gradingSeed, PLAN_SETUP, STEADY } = require('../../../test/helpers/steady.js');

const onDisk = require('./site-path');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp' };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/next/') p = '/next/index.html';
    const ok = /^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p), f = onDisk(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}
let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

// The clock stands at Tuesday 27 October 2026, 10:20. Every set is kept with its papers unless a test says otherwise.
const NOW = Date.parse('2026-10-27T10:20:00Z'), HOUR = 36e5;
const kv = setup => ({ version: 1, stores: { lessons: [], kv: setup ? [['setup', setup]] : [] } });
// sets: [name, papers, scored, hours ago]
const SETS = [['Poetry analysis', 6, 2, 30], ['Reading journal', 12, 0, 2], ['Film review', 8, 0, 40], ['Debate notes', 9, 0, 50], ['Short speech', 5, 5, 60], ['Lab write-up', 7, 7, 70]];
function seedOf({ sets = SETS, setup = PLAN_SETUP, classes, look, lang, papers = 1 } = {}) {
  const s = gradingSeed(), lib = JSON.parse(s.ls['gs.lib']), ids = sets.map((x, i) => 'gs.b.h' + i);
  for (const k of ['gs.b.n1', 'gs.b.n2']) delete s.ls[k];
  lib.classes[0].units = [{ id: 'u1', name: 'Unit 1', items: sets.map(([name], i) => ({ id: 'h' + i, name, classId: 'c1', type: 'sum', batchId: ids[i] })) }];
  if (classes) lib.classes = classes;
  lib.me = { sys: '', unit: '', hi: 1 };
  s.ls['gs.lib'] = JSON.stringify(lib); s.ls['gsc.folderLater'] = String(NOW); s.ls['gs.lastBackup'] = String(NOW);
  s.idb['grading-studio-keep'].stores.meta = sets.map(([name, n, scored, ago], i) => [ids[i], { id: ids[i], name, n, scored, t: NOW - ago * HOUR, asg: 'h' + i, papers: papers ? n : 0 }]);
  s.idb['gs-lessons'] = kv(setup);
  if (look) s.ls['gs.look'] = JSON.stringify(look); if (lang) s.ls['gs.lang'] = JSON.stringify(lang);
  return s;
}
async function open(hash, sel, opt = {}) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage(), phone = !!opt.phone;
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.emulateTimezone('UTC'); await p.evaluateOnNewDocument(STEADY);
  await p.setViewport(phone ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: opt.w || 1440, height: opt.h || 900 });
  await p.goto(srv.url + 'blank'); await plant(p, seedOf(opt));
  await p.goto(srv.url + 'next/#/' + hash); await p.waitForSelector(sel, { timeout: 60000 });
  return { p, shot, done: async () => { assert.deepEqual(errors, []); await ctx.close(); } };
  // GS_SHOTS=<folder> keeps a picture of each state, to look at
  async function shot(name) { if (!process.env.GS_SHOTS) return; await new Promise(r => setTimeout(r, 700)); const vp = p.viewport(), H = await p.$eval('main', e => e.scrollHeight); await p.setViewport({ ...vp, height: Math.min(2400, Math.max(vp.height, H + 60)) }); await new Promise(r => setTimeout(r, 200)); await p.screenshot({ path: process.env.GS_SHOTS + '/' + name + '.png' }); await p.setViewport(vp); }
}
const box = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; });
const until = (p, f, ...a) => p.waitForFunction(f, { timeout: 15000, polling: 50 }, ...a);

/* ---------- the work first ---------- */
for (const [w, h, phone] of [[1440, 900], [1280, 720], [390, 844, true]]) {
  test('Home at ' + w + 'x' + h + ' opens on the set she marked last, with its button in view, then her classes and to-dos, then what was handed back', async () => {
    const { p, shot, done } = await open('home', '[data-carry-go]', { w, h, phone });
    await p.waitForSelector('[data-home="todo"]');
    await shot('ho-many-' + w);
    // the set in progress, not the newest download nobody has started
    assert.match(await p.$eval('[data-carry]', e => e.textContent), /Carry on.*Poetry analysis.*Grade 9 English · 4 of 6 left.*Keep marking/s);
    const go = await box(p, '[data-carry-go]'); assert.ok(go.top > 0 && go.bottom < h * 0.6, JSON.stringify(go));
    const order = await p.$$eval('.home [data-home]:not([data-home="say"])', l => l.filter(e => e.offsetParent).map(e => [e.dataset.home, e.getBoundingClientRect()]).sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left).map(x => x[0]));
    assert.equal(order[0], 'carry'); assert.equal(order[1], 'teach'); assert.equal(order.at(-1), 'kept');
    // no wider than its page, and every block starts at the same edge
    assert.ok(await p.$eval('main', e => e.scrollWidth <= e.clientWidth + 1));
    const left = await p.$$eval('.home>section,.home>.homegrid,.home>details', l => [...new Set(l.map(e => Math.round(e.getBoundingClientRect().left)))]); assert.equal(left.length, 1, left.join());
    await p.click('[data-carry-go]'); await until(p, () => location.hash === '#/mark/gs.b.h0');
    await done();
  });
}
test('Carry on shows three more sets, one to hand back always among them, and all of them when asked; pressing a row opens it', async () => {
  const { p, done } = await open('home', '[data-carry-go]');
  const rows = () => p.$$eval('[data-home="carry"] li.hl', l => l.map(e => e.querySelector('b').textContent));
  assert.deepEqual(await rows(), ['Mark Reading journal', 'Mark Film review', 'Hand back Short speech']);
  await p.click('[data-carry-all]');
  assert.deepEqual(await rows(), ['Mark Reading journal', 'Mark Film review', 'Mark Debate notes', 'Hand back Short speech', 'Hand back Lab write-up']);
  await p.click('[data-home="carry"] [data-id="gs.b.h4"] a.go'); await until(p, () => /^#\/mark\/gs\.b\.h4/.test(location.hash));
  await done();
});
test('with only sets to hand back, Carry on is the newest of them; nothing started yet says Start marking', async () => {
  let a = await open('home', '[data-carry-go]', { sets: SETS.slice(4) });
  assert.equal(await a.p.$eval('[data-carry-go]', e => e.textContent + ' ' + e.hash), 'Hand back #/mark/gs.b.h0/return');
  await a.done();
  a = await open('home', '[data-carry-go]', { sets: SETS.slice(1, 3) });
  assert.equal(await a.p.$eval('[data-carry-go]', e => e.textContent + ' ' + e.hash), 'Start marking #/mark/gs.b.h0');
  await a.done();
});
test('nothing to mark is one line with Bring in papers, not an empty box; a day without a timetable is one line too', async () => {
  for (const phone of [false, true]) {
    const { p, shot, done } = await open('home', '[data-home="carry"] [data-hbring]', { sets: [], setup: null, phone });
    await shot('ho-none-' + (phone ? 390 : 1440));
    assert.match(await p.$eval('[data-home="carry"]', e => e.textContent), /Nothing to mark or hand back/);
    assert.ok((await box(p, '[data-home="carry"]')).height < (phone ? 130 : 80)); assert.ok((await box(p, '[data-home="nott"]')).height < (phone ? 150 : 80));
    assert.ok(await p.$('[data-tt-go]')); assert.equal(await p.$('[data-home="start"]'), null);
    await done();
  }
});
test('a new teacher sees what to do first: a class, papers, the timetable, or the sample; and it makes way once there is a class with students', async () => {
  const { p, shot, done } = await open('home', '[data-home="start"] [data-hbring]:not(:disabled)', { sets: [], setup: null, classes: [] });
  await shot('ho-new-1440');
  assert.equal((await p.$$eval('.home [data-home]:not([data-home="say"])', l => l[0].dataset.home)), 'start');
  assert.equal(await p.$('[data-home="carry"]'), null);
  assert.deepEqual(await p.$$eval('[data-home="start"] li a, [data-home="start"] li button', l => l.map(e => e.textContent)), ['Add a class', 'Bring in papers', 'Set up your timetable']);
  assert.ok(await p.$('[data-home="start"] [data-home-sample]'));
  await p.click('[data-start-class]'); await until(p, () => location.hash === '#/class/new');
  await done();
  // a class named in the welcome, with nobody in it yet: its own button, to add its students
  const b = await open('home', '[data-home="start"]', { sets: [], setup: null, classes: [{ id: 'c7', name: 'Grade 7 Drama', names: [], units: [] }] });
  assert.equal(await b.p.$eval('[data-home="start"] li a', e => e.textContent + ' ' + e.hash), 'Grade 7 Drama #/class/c7/people');
  await b.done();
});
test('once her classes are over, today is one line, and a press shows the day again with the attendance still to take', async () => {
  const setup = JSON.parse(JSON.stringify(PLAN_SETUP)); setup.classes[0].meets = [{ dow: 2, start: '08:00', end: '09:00' }]; setup.classes[1].meets = [{ dow: 2, start: '09:05', end: '10:05' }];
  const { p, shot, done } = await open('home', '[data-home="teach"]', { setup });
  assert.match(await p.$eval('[data-home="teach"] summary', e => e.textContent), /Today’s classes are over/);
  assert.ok((await box(p, '[data-home="teach"]')).height < 70);
  assert.equal(await p.$eval('[data-tatt]', e => e.checkVisibility()), false);
  await shot('ho-over-1440');
  await p.click('[data-home="teach"] summary'); await until(p, () => document.querySelector('[data-tatt]').checkVisibility());
  await shot('ho-over-open-1440');
  await p.click('[data-tatt="c1"]'); await until(p, () => location.hash.startsWith('#/class/c1/people'));
  await done();
});
test('in German and French, Home and Settings fit a phone, with no word cut off', async () => {
  for (const lang of ['de', 'fr']) {
    const { p, shot, done } = await open('home', '[data-carry-go]', { phone: true, lang });
    const cut = () => p.evaluate(() => [...document.querySelectorAll('main .btn, main .lrow b, main h1, main h2')].filter(e => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 6 || e.getBoundingClientRect().right > innerWidth)).map(e => e.textContent));
    await shot('ph-home-' + lang); assert.deepEqual(await cut(), []);
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('.setlist'); await shot('ph-settings-' + lang); assert.deepEqual(await cut(), []);
    await done();
  }
});
test('Midnight: the new lines on Home read clearly', async () => {
  const { p, shot, done } = await open('home', '[data-carry-go]', { look: 'midnight' });
  await shot('ho-dark-1440');
  const low = await p.evaluate(() => {
    const n = s => { const m = String(s).match(/[\d.]+/g).map(Number); return /^color\(srgb/.test(s) ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
    const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])), lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const out = [];
    for (const s of ['.carry h2', '.cname', '.carry p>span:last-child', '[data-carry-go]', '.carry .hl b', '.carry .hl small', '.hmore .link', '.hkept p', '.hkept .link', '.say']) {
      const e = document.querySelector(s), up = []; for (let x = e; x; x = x.parentElement) up.unshift(x);
      let bg = [255, 255, 255]; for (const x of up) bg = over(n(getComputedStyle(x).backgroundColor), bg);
      const [a, b] = [lum(over(n(getComputedStyle(e).color), bg)), lum(bg)].sort((x, y) => y - x), c = (a + .05) / (b + .05); if (c < 4.5) out.push(s + ' ' + c.toFixed(2));
    }
    return out;
  });
  assert.deepEqual(low, []); await done();
});

/* ---------- the sidebar and Focus ---------- */
test('Focus keeps its place while another tab holds up the first read of saved work', async t => {
  const ctx = await browser.createBrowserContext();
  t.after(() => ctx.close());
  const other = await ctx.newPage();
  await other.goto(srv.url + 'blank'); await plant(other, seedOf());
  // Keep a transaction open on the real metadata store without changing it.
  await other.evaluate(() => new Promise((resolve, reject) => {
    const r = indexedDB.open('grading-studio-keep');
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const db = r.result, store = db.transaction('meta', 'readwrite').objectStore('meta');
      const hold = () => {
        if (window.release) return db.close();
        store.get('unused').onsuccess = hold;
      };
      hold(); resolve();
    };
  }));
  const p = await ctx.newPage();
  await p.setViewport({ width: 1280, height: 720 });
  await p.evaluateOnNewDocument(STEADY);
  await p.goto(srv.url + 'next/#/home');
  const classes = '[data-shell-nav] .sclasses';
  await p.waitForSelector(classes);
  const first = (await box(p, classes)).top;
  // Wait for the sidebar module to arrive while the data is still pending.
  const { outputs } = JSON.parse(fs.readFileSync(onDisk('/next/dist/meta.json'), 'utf8'));
  const [chunk] = Object.keys(outputs).filter(k => outputs[k].entryPoint === 'next/src/app/focus/side.js');
  await until(p, url => performance.getEntriesByName(url).length, srv.url + 'next/' + chunk);
  await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal((await box(p, classes)).top, first, 'the class list did not move during loading');
  assert.equal(await p.$$eval('[data-shell-nav] .nav', els => els[3]?.textContent.trim()), 'Focus');
  await other.evaluate(() => { window.release = true; });
  await p.waitForSelector('[data-fc-navbox] [data-fc-nav]');
  assert.equal((await box(p, classes)).top, first, 'the timer replaced the plain button in place');
});

test('Focus is in the sidebar under To do, from the first drawing on, and its panel opens beside the button that was pressed', async () => {
  const { p, shot, done } = await open('home', '[data-shell-nav]', { h: 720, w: 1280 });
  const names = () => p.$$eval('[data-shell-nav] .nav', l => l.map(e => e.querySelector('span:not(.dot)').textContent));
  const first = await names(); assert.deepEqual(first.slice(0, 4), ['Home', 'Calendar', 'To do', 'Focus']);
  const was = await p.$eval('[data-shell-nav] .sclasses', e => e.getBoundingClientRect().top);
  await p.waitForSelector('[data-fc-navbox] [data-fc-nav]', { timeout: 20000 });
  assert.deepEqual(await names(), first); assert.equal(await p.$eval('[data-shell-nav] .sclasses', e => e.getBoundingClientRect().top), was, 'nothing below it moves');
  assert.equal(await p.$('.hello button, .hello a'), null, 'one way to Focus on Home, the sidebar’s');
  await p.click('[data-fc-nav]'); await p.waitForSelector('[data-fc-panel="start"]'); await shot('ho-focus-1280');
  const b = await box(p, '[data-fc-nav]'), a = await box(p, '[data-fc-panel]');
  assert.ok(a.left - b.right < 40 && a.left >= b.right && Math.abs(a.top - b.top) < 12 && a.bottom <= 720, JSON.stringify([a, b]));
  await p.click('[data-fc-nav]'); await until(p, () => !document.querySelector('[data-fc-panel]'));
  // started, the session keeps to the bottom corner, clear of the work
  await p.click('[data-fc-nav]'); await p.waitForSelector('[data-fc-start]'); await p.click('[data-fc-start]');
  const going = '[data-fc-panel="run"], [data-fc-panel="pill"]';   // on papers it starts folded to its pill
  await p.waitForSelector(going); assert.ok(720 - (await box(p, going)).bottom < 20);
  await done();
});
test('the theme is picked in Settings, Display; Not backed up at the foot of the sidebar opens Saving and sync', async () => {
  const { p, done } = await open('home', '[data-savewarn]');
  assert.equal(await p.$('[data-shell-nav] [role="radio"]'), null);
  await p.click('[data-savewarn]'); await until(p, () => location.hash === '#/settings/saving');
  await p.evaluate(() => { location.hash = '#/settings/display'; }); await p.waitForSelector('.setbody [role="radiogroup"] [role="radio"]');
  await p.evaluate(() => [...document.querySelectorAll('.setbody .looks [role="radio"]')].find(e => /Midnight/.test(e.textContent)).click());
  await until(p, () => JSON.parse(localStorage.getItem('gs.look')) === 'midnight');
  await done();
});

/* ---------- the phone ---------- */
test('phone: Classes ends with Add a class, with classes or without; More has the focus timer; the welcome no longer sends her to a sidebar', async () => {
  for (const classes of [undefined, []]) {
    const { p, shot, done } = await open('classes', 'main .list a[href="#/class/new"]', { phone: true, classes, sets: classes ? [] : SETS });
    await shot('ph-classes-' + (classes ? 'none' : 'some'));
    assert.match(await p.$eval('main .list li:last-child', e => e.textContent), /^Add a class/);
    await p.tap('main .list a[href="#/class/new"]'); await until(p, () => location.hash === '#/class/new');
    await done();
  }
  const m = await open('more', 'main .list', { phone: true }); await m.shot('ph-more');
  await m.p.evaluate(() => [...document.querySelectorAll('main .lrow')].find(e => /Focus timer/.test(e.textContent)).click());
  await m.p.waitForSelector('[data-fc-panel="start"]'); await m.done();
  for (const f of ['prefs.en.json', 'de/prefs.json', 'ja/prefs.json']) { const l = JSON.parse(fs.readFileSync(require('path').join(__dirname, '../../lang', f), 'utf8')); for (const k of ['prefs.wl_done', 'prefs.wl_done_cls']) assert.doesNotMatch(l[k], /sidebar|Seitenleiste|サイドバー/); }
});
test('phone: Settings is a list of its nine groups, all in reach, and each page has the way back to it', async () => {
  const { p, shot, done } = await open('settings', '.setlist', { phone: true });
  await shot('ph-settings');
  const rows = await p.$$eval('.setlist a', l => l.map(e => { const r = e.getBoundingClientRect(), b = e.querySelector('b'); return { go: e.hash, w: r.right <= innerWidth && r.left >= 0, h: r.height, cut: b.scrollWidth > b.clientWidth }; }));
  assert.equal(rows.length, 9); assert.ok(rows.every(r => r.w && r.h >= 44 && !r.cut), JSON.stringify(rows));
  assert.ok((await box(p, '.setlist')).bottom < 844 - 60, 'all nine without scrolling');
  await p.tap('.setlist a[href="#/settings/marking"]'); await p.waitForSelector('[data-stpress]'); await shot('ph-marking');
  assert.equal(await p.$eval('main h1', e => e.textContent), 'Marking'); assert.equal(await p.$('.setnav'), null);
  await p.tap('[data-setback]'); await p.waitForSelector('.setlist');
  await done();
  // a computer opens on Display with the groups beside it, as before
  const c = await open('settings', '.setnav [aria-current="page"]'); assert.equal(await c.p.$eval('.setnav [aria-current]', e => e.textContent), 'Display'); await c.done();
});
