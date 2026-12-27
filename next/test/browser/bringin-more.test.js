// Papers brought in with no assignment or no class can be given one while they are open (mark/cardlink.jsx), a ZIP with papers this
// browser can't unpack never makes a student look as if they turned nothing in (mark/report.jsx), and nothing covers the box that says
// earlier work came over (mark/fileui.jsx CarryBox). Made-up classes and papers only.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');

const onDisk = require('./site-path');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/next/') p = '/next/index.html';
    const ok = /^\/(index|planner)\.html$|^\/(sw\.js|version\.json|manifest\.webmanifest)$|^\/icons\/[\w-]+\.png$|^\/lang\/[\w-]+\.js$|^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p);
    const f = onDisk(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}

const NAMES = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', '測試丁 Kite'];
let browser, srv, dir, P;
before(async () => {
  srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bringin-more-'));
  P = Object.fromEntries(await Promise.all([...NAMES, 'New'].map(async n => [n, await makePaper({ title: 'Paper ' + NAMES.indexOf(n) })])));
});
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const ASG = [{ id: 'i7', name: 'Narrative essay', type: 'sum', due: '2026-10-27' }, { id: 'i8', name: 'Poetry response', type: 'sum' }, { id: 'i9', name: 'Journal', type: 'ic' }];
function seedOf({ names = NAMES, items = ASG, edit } = {}) {
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']), c = lib.classes[0];
  c.names = names; c.info = {}; c.units[0].items = items.map(x => ({ ...x, classId: c.id })); c.units.length = 1;
  if (edit) edit(lib);
  // no older downloads: only what each test brings in
  delete seed.ls['gs.b.n1']; delete seed.ls['gs.b.n2']; seed.idb['grading-studio-keep'].stores.meta = [];
  seed.ls['gs.lib'] = JSON.stringify(lib); return seed;
}
async function open(hash, sel, seed = seedOf()) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY); await p.setViewport({ width: 1440, height: 900 });
  await p.goto(srv.url + 'blank'); await plant(p, seed);
  await p.goto(srv.url + 'next/#/' + hash); await p.waitForSelector(sel, { timeout: 60000 });
  return { p, ctx, errors };
}
let n = 0;
const zip = (files, name = 'Download') => { const d = path.join(dir, String(++n)); fs.mkdirSync(d); const f = path.join(d, name + '.zip'); fs.writeFileSync(f, zipOf(files)); return f; };
const each = f => Object.fromEntries(NAMES.map(x => [f(x), P[x]]));
const itemSays = (p, rx) => p.waitForFunction(s => { const m = [...document.querySelectorAll('.pop [role=menuitem]')].find(e => new RegExp(s).test(e.textContent)); return m && m.textContent; }, { timeout: 20000 }, rx.source).then(h => h.jsonValue());
const pickItem = (p, rx) => p.evaluate(s => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => new RegExp(s).test(e.textContent)).click(), rx.source);
async function bring(p, file, { from = '[data-bring-for="i7"]', item = /^Files or a ZIP/ } = {}) {
  await p.waitForSelector(from); await p.click(from); await itemSays(p, item);
  const [ch] = await Promise.all([p.waitForFileChooser(), pickItem(p, item)]);
  await ch.accept([].concat(file));
}
// the top bar's own part is the last to load: the Setup menu's class line and the line about no assignment come with it
const opened = async p => { await p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 }); await p.waitForSelector('.mk-fstab', { timeout: 30000 }); await p.waitForSelector('[data-setupopen]', { timeout: 30000 }); };
const toastSays = (p, rx) => p.waitForFunction(s => [...document.querySelectorAll('.toast')].some(e => new RegExp(s).test(e.textContent)), { timeout: 15000 }, rx.source);
const press = async (p, s) => { const e = await p.waitForSelector(s, { visible: true, timeout: 20000 }); await e.evaluate(x => x.click()); };
const setup = async (p, rx) => { await press(p, '[data-setupopen]'); const said = await itemSays(p, rx); await pickItem(p, rx); return said; };
const key = async (p, k) => { await p.keyboard.down('Control'); await p.keyboard.press(k); await p.keyboard.up('Control'); };
const lib = p => p.evaluate(() => JSON.parse(localStorage['gs.lib']));
const cardIn = (l, id) => { for (const c of l.classes.concat(l.loose)) for (const u of c.units) for (const it of u.items) if (it.id === id) return { c, u, it }; return null; };
const batch = p => p.evaluate(() => { const s = window.__mark.state(), b = s.batch; return { id: b.id, name: b.name, asg: b.assignment ? b.assignment.id : null, cls: b.classId || '', keys: b.students.map(x => x.key), cur: b.students[s.cur].key, rubric: b.students[s.cur].grade.rubric }; });
const linked = (p, on) => p.waitForFunction(o => !!window.__mark.state().batch.assignment === o, { timeout: 20000 }, on);
const saved = p => p.evaluate(() => window.__mark.saved());
// from Home, with "No assignment yet" picked
async function loose(p) {
  await bring(p, zip(each(x => x + '/essay.pdf'), 'Narrative essay'), { from: '[data-hbring]' });
  await p.waitForSelector('[data-arcard]'); await p.select('[data-arcard]', ''); await p.click('[data-argo]'); await opened(p);
}
async function score(p) {
  await p.waitForSelector('.mk-crit .sticks button:not([disabled])');
  for (const [r, v] of [[0, 3], [1, 4], [2, 3]]) await p.click('.mk-crit[data-row="' + r + '"] .sticks button[data-v="' + v + '"]');
  await saved(p);
}

// The line about no assignment loads after the student list. It used to push the list down as it came, so a press on one name
// opened the student above.
test('the student list stays where it is while the line about no assignment loads', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]');
  await loose(p); await p.waitForSelector('[data-loose]', { visible: true }); await saved(p);
  await p.evaluateOnNewDocument(() => {
    window.listAt = []; window.roomSeen = false;
    const look = () => { const b = document.querySelector('.mk-row'); if (b) { const y = Math.round(b.getBoundingClientRect().top); if (listAt.at(-1) !== y) listAt.push(y); } if (document.querySelector('[data-looseroom]')) roomSeen = true; requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  await p.reload(); await opened(p); await p.waitForSelector('[data-loose]', { visible: true });
  const at = await p.evaluate(() => listAt);
  assert.equal(at.length, 1, 'the first name was at ' + at.join(', then '));
  // put away: no room is kept for it
  await press(p, '[data-lnx]'); await p.waitForFunction(() => !document.querySelector('[data-loose]')); await saved(p);
  await p.reload(); await opened(p); await p.evaluate(() => new Promise(r => setTimeout(r, 300)));
  assert.deepEqual(await p.evaluate(() => [listAt.length, roomSeen]), [1, false]);
  assert.deepEqual(errors, []); await ctx.close();
});

test('papers open on no assignment say so in one line, and can be linked to the assignment they are for, scores and all', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]');
  await loose(p); await score(p);
  const was = await batch(p); assert.equal(was.asg, null);
  await p.waitForSelector('[data-loose]', { visible: true });
  assert.match(await p.$eval('[data-loose] .grow', e => e.textContent), /aren’t linked to an assignment, so their scores won’t count in the gradebook/);
  await press(p, '[data-lnopen]'); await p.waitForSelector('[data-link] [data-lnto]');
  assert.deepEqual(await p.$$eval('[data-lnto]', l => l.map(e => e.dataset.lnto)), ['i7', 'i9', 'i8'], 'the name most like theirs first, then the newest');
  assert.equal(await p.$eval('[data-lncls]', e => e.value), 'c1');
  await press(p, '[data-lnto="i7"]'); await linked(p, true); await toastSays(p, /Linked to Narrative essay/);
  await p.waitForFunction(() => !document.querySelector('[data-loose]')); await saved(p);
  const f = cardIn(await lib(p), 'i7'), now = await batch(p);
  assert.equal(f.it.batchId, was.id); assert.ok(f.it.setup, 'the card has the rubric the scores were given on');
  assert.deepEqual([now.asg, now.name, now.cur, now.cls, now.rubric], ['i7', 'Narrative essay', was.cur, 'c1', [3, 4, 3]]);
  // one step on the one undo list, back and forth
  await key(p, 'z'); await linked(p, false); await p.waitForSelector('[data-loose]');
  assert.deepEqual([cardIn(await lib(p), 'i7').it.batchId, cardIn(await lib(p), 'i7').it.setup], [undefined, undefined]);
  await key(p, 'y'); await linked(p, true); await saved(p);
  assert.equal(cardIn(await lib(p), 'i7').it.batchId, was.id);
  // there after a refresh, and in Grades with the score
  await p.reload(); await opened(p);
  assert.deepEqual([(await batch(p)).asg, (await batch(p)).rubric], ['i7', [3, 4, 3]]);
  await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForFunction(() => window.__class && window.__class.readBook, { timeout: 60000 });
  const cols = await p.evaluate(async () => { const k = window.__class, b = await k.readBook(), B = k.B; B.bookUse({ lib: b.lib }); B.bkUse({ cls: 'c1' }); return B.bkClassCols(b.lib.classes[0], b.cols).map(c => ({ name: c.name, type: c.type, n: [...c.cells.values()].filter(x => x.pct != null).length })); });
  assert.deepEqual(cols.filter(c => c.name === 'Narrative essay'), [{ name: 'Narrative essay', type: 'sum', n: 1 }], 'one column, of the assignment’s type, with the score');
  assert.deepEqual(errors, []); await ctx.close();
});

const OTHER = [{ id: 'i7', name: 'Narrative essay', type: 'sum', setup: { mode: 'points', outOf: 50 } }];
test('the line can be put away, and a new assignment can be made for the papers there', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]', seedOf({ items: OTHER }));
  await loose(p); await score(p); const was = await batch(p);
  // the card has another rubric and there are scores: asked, and Cancel changes nothing
  await press(p, '[data-lnopen]'); await press(p, '[data-lnto="i7"]'); await p.waitForSelector('[data-lnwork]');
  await p.evaluate(() => [...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'Cancel').click());
  await p.waitForSelector('[data-lnto="i7"]:not([disabled])');
  assert.equal((await batch(p)).asg, null); assert.equal(cardIn(await lib(p), 'i7').it.batchId, undefined);
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await press(p, '[data-lnx]'); await p.waitForFunction(() => !document.querySelector('[data-loose]'));
  await p.reload(); await opened(p); await new Promise(r => setTimeout(r, 800));
  assert.equal(await p.$('[data-loose]'), null, 'nor after a refresh');
  // the Setup menu still has the way to link them
  await setup(p, /^Link to an assignment/); await press(p, '[data-lnnew]'); await p.waitForSelector('[data-asg-dlg] input');
  assert.equal(await p.$eval('[data-asg-dlg] input', e => e.value), 'Narrative essay', 'named as the papers are');
  await press(p, '[data-asg-ok]'); await linked(p, true); await saved(p);
  const b = await batch(p), f = cardIn(await lib(p), b.asg);
  assert.notEqual(b.asg, 'i7'); assert.deepEqual([f.it.batchId, f.c.id], [was.id, 'c1']); assert.equal(cardIn(await lib(p), 'i7').it.batchId, undefined);
  assert.equal(f.it.setup.criteria.length, 3, 'their own rubric is the new card’s');
  assert.deepEqual(errors, []); await ctx.close();
});

test('linked with the rubric on the card, the papers use it, and Undo brings theirs back with every score', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]', seedOf({ items: OTHER }));
  await loose(p); await score(p);
  await press(p, '[data-lnopen]'); await press(p, '[data-lnto="i7"]'); await press(p, '[data-lncard]');
  await linked(p, true); await p.waitForFunction(() => window.__mark.state().setup.mode === 'points');
  await toastSays(p, /Linked to/); await p.evaluate(() => [...document.querySelectorAll('.toast button')].find(b => /Undo/.test(b.textContent)).click());
  await linked(p, false); await p.waitForFunction(() => window.__mark.state().setup.mode !== 'points');
  assert.deepEqual((await batch(p)).rubric, [3, 4, 3]); assert.deepEqual(cardIn(await lib(p), 'i7').it.setup, OTHER[0].setup);
  assert.deepEqual(errors, []); await ctx.close();
});

test('the class can be chosen in Setup: its roster goes in the list, and an assignment moves with its papers, with Undo', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]', seedOf({ edit: l => { l.classes[1].names = ['Nia Elsewhere', 'Omar Stand-in', NAMES[0]]; } }));
  await bring(p, zip(each(x => x + '/essay.pdf'))); await opened(p); await score(p); const was = await batch(p);
  assert.equal(await p.$('[data-loose]'), null, 'on an assignment there is no line');
  assert.match(await setup(p, /^Class: /), /Class: Grade 9 English/);
  await press(p, '[data-clspick] [data-cls="c2"]'); await toastSays(p, /Class: Grade 10 Literature/); await saved(p);
  const b = await batch(p), f = cardIn(await lib(p), 'i7');
  assert.deepEqual([b.cls, f.c.id, f.u.name, f.it.classId, f.it.batchId], ['c2', 'c2', 'Unit 1: Stories', 'c2', was.id], 'the card is in that class, in a unit of the same name');
  assert.ok(b.keys.includes('Nia Elsewhere') && b.keys.includes('Omar Stand-in')); assert.equal(b.cur, was.cur); assert.deepEqual(b.rubric, [3, 4, 3]);
  await p.reload(); await opened(p); assert.equal((await batch(p)).cls, 'c2'); assert.ok((await batch(p)).keys.includes('Nia Elsewhere'));
  // no class, then Undo
  await setup(p, /^Class: /); await press(p, '[data-clspick] [data-cls=""]');
  await p.waitForFunction(() => !window.__mark.state().batch.classId); await saved(p);
  assert.equal(cardIn(await lib(p), 'i7').c.id, ''); assert.ok(!(await batch(p)).keys.includes('Nia Elsewhere'));
  await key(p, 'z'); await p.waitForFunction(() => window.__mark.state().batch.classId === 'c2'); await saved(p);
  assert.equal(cardIn(await lib(p), 'i7').c.id, 'c2'); assert.ok((await batch(p)).keys.includes('Nia Elsewhere'));
  assert.deepEqual(errors, []); await ctx.close();
});

test('a folder on no roster: Student details asks which class instead of stopping there', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]');
  await bring(p, zip({ 'A Testwel/essay.pdf': P[NAMES[0]], 'Zed Nobody/essay.pdf': P[NAMES[1]] }), { from: '[data-hbring]' }); await opened(p);
  assert.equal((await batch(p)).cls, '');
  const at = await p.evaluate(() => window.__mark.state().batch.students.findIndex(s => s.key === 'A Testwel'));
  await press(p, '[data-st="' + at + '"]'); await p.waitForFunction(i => window.__mark.state().cur === i && document.querySelector('[data-pmore]'), {}, at);
  await press(p, '[data-pmore]'); await itemSays(p, /^Student details/); await pickItem(p, /^Student details/);
  await p.waitForSelector('dialog[open] [data-pmstranger] [data-clspick]'); assert.equal(await p.$('[data-stpick]'), null);
  await press(p, '[data-pmstranger] [data-cls="c1"]'); await p.waitForSelector('[data-pmstranger] [data-stpick]');
  await p.select('[data-stpick]', 'Aria Testwell'); await press(p, '[data-stlink]');
  await p.waitForFunction(() => !document.querySelector('[data-pmstranger]')); await saved(p);
  assert.deepEqual((await lib(p)).classes[0].info['Aria Testwell'].other, ['A Testwel']); assert.equal((await batch(p)).cls, 'c1');
  assert.deepEqual(errors, []); await ctx.close();
});

// one student's files in the ZIP packed as Windows packs a very large one (method 9), which no browser can unpack
function packed(file, name) {
  const b = fs.readFileSync(file), says = (at, len) => b.toString('utf8', at, at + len).startsWith(name);
  for (let i = 0; i + 46 < b.length; i++) {
    const sig = b.readUInt32LE(i);
    if (sig === 0x04034b50 && says(i + 30, b.readUInt16LE(i + 26))) b.writeUInt16LE(9, i + 8);
    if (sig === 0x02014b50 && says(i + 46, b.readUInt16LE(i + 28))) b.writeUInt16LE(9, i + 10);
  }
  fs.writeFileSync(file, b); return file;
}
async function report(p) {
  await setup(p, /What opened/); await p.waitForSelector('#openRepBox [data-group]');
  return p.evaluate(() => { const names = s => [...document.querySelectorAll('#openRepBox ' + s + ' [data-repgo]')].map(e => e.textContent), text = s => (document.querySelector('#openRepBox ' + s) || { textContent: '' }).textContent; return { maybe: names('[data-repmaybe]'), nothing: names('[data-group="nothing"]'), head: text('.xchk'), cant: text('[data-group="cant"]') }; });
}
test('a student whose paper is in a ZIP this browser can’t unpack is not said to have turned nothing in', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]');
  const files = each(x => x + '/essay.pdf'); delete files[NAMES[2] + '/essay.pdf'];
  await bring(p, packed(zip(files), NAMES[1])); await opened(p); await toastSays(p, /1 file in the ZIP couldn’t be unpacked here/);
  const r = await report(p);
  assert.deepEqual([r.maybe, r.nothing], [[NAMES[1]], [NAMES[2]]]);
  assert.match(r.head, /1 student has nothing turned in/); assert.match(r.cant, /1 file in the ZIP is packed/); assert.match(r.cant, /theirs may be in that ZIP/);
  assert.deepEqual(errors, []); await ctx.close();
});
test('one student’s ZIP that won’t open, among good ones: it is said, and the report has it', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]');
  const one = x => zip({ 'essay.pdf': P[x] }, x), bad = path.join(dir, NAMES[1] + '.zip'); fs.writeFileSync(bad, 'not a ZIP at all');
  await bring(p, [one(NAMES[0]), bad, one(NAMES[3])]); await opened(p); await toastSays(p, /That ZIP wouldn’t open/);
  const r = await report(p);
  assert.deepEqual([r.maybe, r.nothing], [[NAMES[1]], [NAMES[2]]]); assert.match(r.cant, /Bram Sample\.zip couldn’t be opened/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('when earlier work comes over, no message covers the box that says so', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]');
  const files = each(x => 'Essays/' + x + '/essay.pdf'); await bring(p, zip(files)); await opened(p);
  await p.waitForSelector('.mk-cmt:not([disabled])'); await p.type('.mk-cmt', 'Test feedback'); await saved(p);
  await p.goto(srv.url + 'blank'); await p.evaluate(() => sessionStorage.clear()); await p.goto(srv.url + 'next/#/class/c1/work');
  // the class downloaded again, inside another folder so it is sorted as it comes in, with one paper more
  await bring(p, zip({ ...files, ['Essays/' + NAMES[2] + '/late.pdf']: P.New }), { from: '[data-again-for="i7"]', item: /^A newer copy, as files/ });
  await p.waitForSelector('#carryBox', { timeout: 60000 }); await new Promise(r => setTimeout(r, 900));
  assert.deepEqual(await p.$$eval('.toast', l => l.map(e => e.textContent)), [], 'the box says it all: no message beside it');
  // and one that has something else to say goes above, off its buttons
  await p.click('[data-carrylate]'); await p.waitForSelector('.toast');
  assert.equal(await p.evaluate(() => { const b = document.querySelector('dialog[open] [data-ok]').getBoundingClientRect(), x = document.querySelector('.toast').getBoundingClientRect(); return !(x.right < b.left || x.left > b.right || x.bottom < b.top || x.top > b.bottom); }), false);
  await p.click('dialog[open] [data-ok]'); await p.waitForFunction(() => !document.querySelector('#carryBox'));
  assert.deepEqual(errors, []); await ctx.close();
});

/* ---------------- names in the student list ---------------- */
// Papers opened while the class had no names, so each is under its file's own name, and saved that way; then the roster is typed in
const FILES = { 'Testwell, Aria - Essay.pdf': 0, 'Sample_Bram_essay.pdf': 1, 'Cleo (Kiki) Fixture essay.pdf': 2, 'IMG_2231.pdf': 3, 'Zed Nobody essay.pdf': -1 };
const ROSTER = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', '測試丁 Kite'];
async function named(p) {
  await bring(p, zip(Object.fromEntries(Object.entries(FILES).map(([f, i]) => [f, P[NAMES[i] || 'New']])))); await opened(p);
  await go(p, 'IMG_2231'); await score(p); await go(p, 'Testwell, Aria - Essay'); await score(p);
  const at = await p.evaluate(() => location.hash);
  await p.goto(srv.url + 'blank');
  await p.evaluate(n => { const l = JSON.parse(localStorage['gs.lib']); l.classes[0].names = n; localStorage['gs.lib'] = JSON.stringify(l); }, ROSTER);
  await p.goto(srv.url + 'next/' + at); await opened(p);
}
const go = async (p, key) => { const i = await p.evaluate(k => window.__mark.state().batch.students.findIndex(s => s.key === k), key); await press(p, '.mk-row[data-st="' + i + '"]'); await p.waitForFunction(n => window.__mark.state().cur === n && window.__mark.ready, { timeout: 30000 }, i); };
const list = p => p.evaluate(() => [...document.querySelectorAll('.mk-rows>li')].map(li => { const nm = li.querySelector('.nm'); return nm ? nm.firstChild.textContent + (nm.querySelector('small') ? ' [' + nm.querySelector('small').textContent + ']' : '') + (li.querySelector('[data-askwho]') ? ' ?' : '') : '# ' + li.textContent; }));
const work = p => p.evaluate(() => Object.fromEntries(window.__mark.state().batch.students.filter(s => s.grade.rubric.some(v => v != null)).map(s => [s.key, s.grade.rubric])));
const CLEO = 'Cleo Fixture [Cleo (Kiki) Fixture essay]', SCORES = { 'IMG_2231': [3, 4, 3], 'Testwell, Aria - Essay': [3, 4, 3] };

test('the list has roster names, and the papers that match nobody first with Who is this?; the marks stay where they are', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]', seedOf({ names: [] })); await named(p);
  assert.deepEqual(await list(p), ['# Needs a name (2)', 'IMG_2231 ?', 'Zed Nobody essay ?', 'Aria Testwell', 'Bram Sample', CLEO, '測試丁 Kite']);
  assert.equal(await p.$eval('.mk-side .who h2', e => e.textContent), await p.$eval('.mk-row.on .nm', e => e.firstChild.textContent), 'the same name beside the score');
  assert.deepEqual(await work(p), SCORES);
  // a file's own name still finds its student
  await p.type('.mk-find input', 'kiki'); await p.waitForFunction(() => document.querySelectorAll('.mk-row').length === 1); assert.deepEqual(await list(p), [CLEO]);
  await p.keyboard.press('Escape'); await p.waitForFunction(() => document.querySelectorAll('.mk-row').length === 6);
  // marking moves nobody, and Next goes down the list as it is shown
  await go(p, 'Zed Nobody essay'); const was = await list(p); await score(p); assert.deepEqual(await list(p), was);
  await press(p, '[data-next-plain]'); await p.waitForFunction(() => document.querySelector('.mk-row.on .nm').textContent === 'Aria Testwell');
  // the grades and what opened say it the same way
  await setup(p, /What opened/); await p.waitForSelector('#openRepBox [data-group="who"]');
  assert.deepEqual(await p.$$eval('#openRepBox [data-group="who"] [data-repgo]', l => l.map(e => e.textContent)), ['IMG_2231', 'Zed Nobody essay']);
  assert.equal(await p.$('#openRepBox [data-group="odd"]'), null, 'not among what looks odd as well');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.evaluate(() => { location.hash = location.hash.replace(/$/, '/grades'); }); await p.waitForSelector('#glTable');
  assert.ok((await p.$$eval('#glTable .nm', l => l.map(e => e.textContent))).some(x => /^Aria Testwell/.test(x)));
  assert.deepEqual(errors, []); await ctx.close();
});

test('Name them goes from one paper to the next: on the roster, or added to it, with Undo', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]', seedOf({ names: [] })); await named(p);
  await p.waitForSelector('.mk-opened [data-repname]');
  assert.equal(await p.$eval('.mk-opened .grow', e => e.textContent), '3 students in Grade 9 English are matched by name. 2 papers need a name. Nothing from: 測試丁 Kite.');
  await press(p, '[data-repname]');
  const sheet = name => p.waitForFunction(n => { const h = document.querySelector('dialog[open].sheet h2'); return h && h.textContent === n && document.querySelector('[data-stpick]'); }, { timeout: 20000 }, name);
  await sheet('IMG_2231'); assert.equal(await p.evaluate(() => { const s = window.__mark.state(); return s.batch.students[s.cur].key; }), 'IMG_2231', 'the paper asked about is on screen');
  assert.equal(await p.$('[data-stnew]'), null, 'a camera’s file name is nobody to add');
  await p.select('[data-stpick]', '測試丁 Kite'); await press(p, '[data-stlink]');
  await sheet('Zed Nobody essay'); assert.match(await p.$eval('[data-stnew]', e => e.textContent), /Add Zed Nobody to the roster/); await press(p, '[data-stnew]');
  await p.waitForFunction(() => !document.querySelector('dialog[open]')); await saved(p);
  assert.deepEqual(await list(p), ['Aria Testwell', 'Bram Sample', CLEO, '測試丁 Kite [IMG_2231]', 'Zed Nobody']);
  assert.deepEqual(await work(p), SCORES, 'still saved under the names they came with');
  const c = (await lib(p)).classes[0]; assert.deepEqual([c.names, c.info['測試丁 Kite'].other, c.info['Zed Nobody'].other], [[...ROSTER, 'Zed Nobody'], ['IMG_2231'], ['Zed Nobody essay']]);
  // each a step of its own
  await key(p, 'z'); await p.waitForFunction(() => /Needs a name \(1\)/.test(document.querySelector('.mk-rows').textContent));
  await key(p, 'z'); await p.waitForFunction(() => /Needs a name \(2\)/.test(document.querySelector('.mk-rows').textContent));
  assert.deepEqual((await lib(p)).classes[0].names, ROSTER); assert.deepEqual(await work(p), SCORES);
  await key(p, 'y'); await p.waitForFunction(() => /Needs a name \(1\)/.test(document.querySelector('.mk-rows').textContent)); await saved(p);
  await p.reload(); await opened(p); assert.deepEqual((await list(p)).slice(0, 2), ['# Needs a name (1)', 'Zed Nobody essay ?']); assert.deepEqual(await work(p), SCORES);
  assert.deepEqual(errors, []); await ctx.close();
});

test('with names hidden, no name and no Who is this? is in the list, the panel or the opening line', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]', seedOf({ names: [] })); await named(p);
  await press(p, '[data-anonsw]'); await press(p, '[data-hnstart]'); await p.waitForFunction(() => /^Paper \d/.test(document.querySelector('.mk-row .nm').textContent)); await saved(p);
  for (const again of [false, true]) {
    if (again) { await p.reload(); await opened(p); }
    const all = await list(p); assert.equal(all.length, 6); assert.ok(all.every(x => /^Paper \d$/.test(x)), all.join());
    const html = await p.evaluate(() => [...document.querySelectorAll('.mk-list,.mk-side,.mk-opened')].map(e => e.outerHTML).join('\n'));
    assert.doesNotMatch(html, /Testwell|Kiki|Bram|IMG_2231|Nobody|data-repname|data-askwho/);
  }
  assert.deepEqual(errors, []); await ctx.close();
});

/* ---------------- a scan of the whole class ---------------- */
const pdf = async (name, pages) => { const d = path.join(dir, String(++n)); fs.mkdirSync(d); const f = path.join(d, name); fs.writeFileSync(f, await makePaper({ title: name, pages })); return f; };
// k pages in a row to each name, then opened
async function give(p, k) {
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < k; j++) await p.$eval('[data-spg="' + (i * k + j) + '"]', (e, c) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: c })), j > 0);
    await press(p, '[data-spn="' + i + '"]'); await p.waitForSelector('[data-spn="' + i + '"].has');
  }
  await press(p, '[data-spgo]'); await opened(p);
}
const pagesEach = p => p.evaluate(() => window.__mark.state().batch.students.map(s => s.files.reduce((n, f) => n + (f.numPages || 0), 0)));
const dialogUp = (p, s) => p.waitForSelector('dialog[open] ' + s, { timeout: 30000 });
test('a PDF of many pages that names nobody, on Home: one paper, or split by student', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]'), home = { from: '[data-hbring]' };
  const scan = await pdf('Class scan.pdf', 8);
  await bring(p, scan, home); await dialogUp(p, '[data-scask]');
  assert.match(await p.$eval('[data-scask]', e => e.textContent), /“Class scan” has 8 pages/);
  // closed: nothing came in
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]')); assert.match(await p.evaluate(() => location.hash), /#\/home/);
  await bring(p, scan, home); await dialogUp(p, '[data-scask]'); await press(p, '[data-scsplit]');
  await p.waitForSelector('.mk-split [data-spg="7"]', { timeout: 30000 });
  assert.equal(await p.$$eval('.mk-split .spg.own', l => l.length), 0, 'no page is given to anyone by itself');
  assert.deepEqual(await p.$$eval('.mk-split [data-spn] b', l => l.map(e => e.textContent)), NAMES);
  await give(p, 2); assert.deepEqual((await batch(p)).keys, NAMES); assert.deepEqual(await pagesEach(p), [2, 2, 2, 2]);
  assert.deepEqual(errors, []); await ctx.close();
});
test('one paper stays one paper; a named one, a short one and one opened before are not asked about', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]'), home = { from: '[data-hbring]' };
  const back = async () => { await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/home'); await p.waitForSelector('[data-hbring]'); };
  const long = await pdf('Long project.pdf', 6);
  await bring(p, long, home); await dialogUp(p, '[data-scask]'); await press(p, '[data-scone]'); await opened(p);
  assert.deepEqual((await batch(p)).keys, ['Long project']);
  for (const f of [long, await pdf('Testwell research.pdf', 6), await pdf('Untitled.pdf', 2)]) {
    await back(); await bring(p, f, home);
    await p.waitForFunction(() => document.querySelector('dialog[open]') || (/^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready), { timeout: 60000 });
    assert.equal(await p.$('[data-scask]'), null, path.basename(f));
  }
  assert.deepEqual(errors, []); await ctx.close();
});
test('on an assignment the split goes onto its class and its card; a class with no names is not asked', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i7"]');
  await bring(p, await pdf('scan0012.pdf', 4)); await dialogUp(p, '[data-scask]'); await press(p, '[data-scsplit]');
  await p.waitForSelector('.mk-split [data-spg="3"]', { timeout: 30000 }); await give(p, 1); const b = await batch(p); assert.deepEqual(await pagesEach(p), [1, 1, 1, 1]);
  assert.deepEqual([b.asg, b.cls, b.keys], ['i7', 'c1', NAMES]); assert.equal(cardIn(await lib(p), 'i7').it.batchId, b.id);
  await ctx.close();
  const q = await open('class/c1/work', '[data-bring-for="i7"]', seedOf({ names: [] }));
  await bring(q.p, await pdf('scan0013.pdf', 4)); await opened(q.p); assert.equal((await batch(q.p)).asg, 'i7');
  assert.deepEqual(errors.concat(q.errors), []); await q.ctx.close();
});
