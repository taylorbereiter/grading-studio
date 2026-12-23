// Papers brought in from whatever folder or ZIP a teacher was given (mark/arrive.js, mark/arrive-box.jsx): each one files itself under
// its student on the class's roster, and only what no name settles is asked about. Made-up classes and papers only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, idbRead } = require('../../../test/helpers/app.js');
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
  srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arrive-'));
  P = Object.fromEntries(await Promise.all([...NAMES, 'More', 'New'].map(async n => [n, await makePaper({ title: 'Paper ' + NAMES.indexOf(n) + (n === 'More' ? ' more' : n === 'New' ? ' new' : '') })])));
});
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

// a class with a roster, and an assignment waiting for papers
function seedOf({ names = NAMES, items = [{ id: 'i9', name: 'Narrative essay', type: 'sum', due: '2026-10-27' }] } = {}) {
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']), c = lib.classes[0];
  c.names = names; c.info = {}; c.units[0].items.push(...items.map(x => ({ ...x, classId: c.id })));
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
async function bring(p, file, { from = '[data-bring-for="i9"]', item = 'Files or a ZIP' } = {}) {
  await p.waitForSelector(from); await p.click(from);
  await p.waitForFunction(s => [...document.querySelectorAll('.pop [role=menuitem]')].some(e => e.textContent.startsWith(s)), {}, item);
  const [ch] = await Promise.all([p.waitForFileChooser(), p.evaluate(s => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => e.textContent.startsWith(s)).click(), item)]);
  await ch.accept([].concat(file));
}
const opened = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 });
const state = p => p.evaluate(() => { const b = window.__mark.state().batch; return { id: b.id, asg: b.assignment && b.assignment.id, cls: b.classId, s: Object.fromEntries(b.students.map(s => [s.key, s.files.map(f => f.path)])) }; });
const toastSays = (p, rx) => p.waitForFunction(s => [...document.querySelectorAll('.toast')].some(e => new RegExp(s).test(e.textContent)), { timeout: 15000 }, rx.source);
const each = f => Object.fromEntries(NAMES.map(n => [f(n), P[n]]));
const filed = f => Object.fromEntries(NAMES.map(n => [n, [n + '/' + f(n)]]));

test('a ZIP with folders inside folders, however the ZIP writes them, files each paper under its student', async () => {
  for (const [what, name] of [['a folder around "Submitted files"', n => 'Narrative essay/Submitted files/' + n + '/essay.pdf'], ['a Windows ZIP, with \\ between folders', n => 'Essay\\Submitted files\\' + n + '\\essay.pdf']]) {
    const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
    await bring(p, zip(each(name))); await opened(p);
    const got = await state(p);
    assert.deepEqual(got.s, filed(() => 'essay.pdf'), what);
    assert.equal(got.asg, 'i9');
    await toastSays(p, /Papers from 4 students are in/);
    // kept under those names, and there after a refresh
    const { k, v } = await idbRead(p, 'grading-studio-keep', 'papers');
    assert.deepEqual(v[k.indexOf(got.id)].entries.map(e => e.path).sort(), NAMES.map(n => n + '/essay.pdf').sort());
    await p.reload(); await opened(p);
    assert.deepEqual((await state(p)).s, got.s, what + ', after a refresh');
    assert.deepEqual(errors, []); await ctx.close();
  }
});

test('loose files with a name in each go under the roster names; the ones no name settles are asked about, and can be left out', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip({ 'Aria Testwell - essay.pdf': P[NAMES[0]], 'essay_Sample_Bram.pdf': P[NAMES[1]], 'essay final Cleo.pdf': P[NAMES[2]], 'scan0042.pdf': P[NAMES[3]], 'Instructions.pdf': P.More }));
  await p.waitForSelector('[data-arrive]');
  assert.match(await p.$eval('[data-armatched]', e => e.textContent), /^2 students in .* are matched by name\.$/);
  const rows = () => p.$$eval('[data-arrive] > table [data-arrow]', l => l.map(r => [r.querySelector('.bf-path').textContent, r.querySelector('select').selectedOptions[0].textContent]));
  assert.deepEqual(await rows(), [['essay final Cleo', 'Cleo Fixture'], ['scan0042', 'Leave it out'], ['Instructions', 'Leave it out']]);
  assert.match(await p.$eval('[data-arnone]', e => e.textContent), /測試丁 Kite/);
  const pick = await p.$$eval('[data-arrive] > table [data-arrow]', l => l.find(r => /scan0042/.test(r.textContent)).querySelector('select').dataset.arto);
  await p.select('[data-arto="' + pick + '"]', NAMES[3]);
  assert.equal(await p.$('[data-arnone]'), null, 'everyone has a paper now');
  assert.equal(await p.$eval('[data-argo]', e => e.textContent), 'Bring in 4 files');
  await p.click('[data-argo]'); await opened(p);
  assert.deepEqual((await state(p)).s, { 'Aria Testwell': ['Aria Testwell/Aria Testwell - essay.pdf'], 'Bram Sample': ['Bram Sample/essay_Sample_Bram.pdf'], 'Cleo Fixture': ['Cleo Fixture/essay final Cleo.pdf'], '測試丁 Kite': ['測試丁 Kite/scan0042.pdf'] });
  assert.deepEqual(errors, []); await ctx.close();
});

test('Cancel brings nothing in and leaves the assignment as it was', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip({ 'Aria Testwell.pdf': P[NAMES[0]], 'Bram Sample.pdf': P[NAMES[1]], 'scan0042.pdf': P[NAMES[3]] }));
  await p.waitForSelector('[data-arcancel]'); await p.click('[data-arcancel]');
  await p.waitForFunction(() => !document.querySelector('[data-arrive]') && !document.querySelector('[data-bring-for="i9"]').disabled);
  assert.equal(await p.evaluate(() => location.hash), '#/class/c1/work');
  assert.equal(await p.evaluate(() => JSON.parse(localStorage['gs.lib']).classes[0].units[0].items.find(x => x.id === 'i9').batchId), undefined);
  assert.deepEqual(errors, []); await ctx.close();
});

test("a class's folder with several assignments in it: the one being marked is picked, and only its papers come in", async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip({ ...each(n => 'English 9/Narrative essay/' + n + '/essay.pdf'), ...Object.fromEntries(NAMES.map(n => ['English 9/Poetry response/' + n + '/poem.pdf', P.More])) }));
  await p.waitForSelector('[data-arset]');
  assert.equal(await p.$eval('[data-arset]', e => e.selectedOptions[0].textContent), 'Narrative essay (4 students)');
  await p.click('[data-argo]'); await opened(p);
  assert.deepEqual((await state(p)).s, filed(() => 'essay.pdf'));
  assert.deepEqual(errors, []); await ctx.close();
});

test('from Home: the class is worked out from the names, and the papers go on the assignment picked', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring]', seedOf({ items: [{ id: 'i8', name: 'Poetry response', type: 'sum' }, { id: 'i9', name: 'Narrative essay', type: 'sum' }] }));
  await bring(p, zip(each(n => n + ' essay.pdf'), 'Narrative essay'), { from: '[data-hbring]' });
  await p.waitForSelector('[data-arcard]');
  assert.deepEqual(await p.$$eval('[data-arcard] option', l => l.map(o => [o.textContent, o.selected])), [['No assignment yet', false], ['Narrative essay', true], ['Poetry response', false]]);
  await p.click('[data-argo]'); await opened(p);
  const got = await state(p);
  assert.equal(got.asg, 'i9'); assert.deepEqual(got.s, filed(n => n + ' essay.pdf'));
  assert.equal(await p.evaluate(() => JSON.parse(localStorage['gs.lib']).classes[0].units[0].items.find(x => x.id === 'i9').batchId), got.id, 'and its card has them');
  assert.deepEqual(errors, []); await ctx.close();
});

// Marks are kept under the student and file names a download was opened with. A newer copy that would now be sorted under other
// names must keep the names the marks are under, or the teacher's work would look lost.
test('a newer copy of papers marked under their file names keeps those names, and the marks come over', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]', seedOf({ names: [] }));   // no roster yet: names as they came
  const files = each(n => n + ' essay.pdf');
  await bring(p, zip(files)); await opened(p);
  const old = await state(p);
  assert.deepEqual(Object.keys(old.s).sort(), NAMES.map(n => n + ' essay').sort());
  await p.waitForSelector('.mk-cmt:not([disabled])'); await p.type('.mk-cmt', 'Test feedback');
  await p.evaluate(() => window.__mark.saved());
  const who = await p.evaluate(() => window.__mark.state().batch.students[window.__mark.state().cur].key);
  await p.evaluate(names => { const l = JSON.parse(localStorage['gs.lib']); l.classes[0].names = names; localStorage['gs.lib'] = JSON.stringify(l); }, NAMES);
  await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/class/c1/work');
  await bring(p, zip({ ...files, 'Late one essay.pdf': P.New }), { from: '[data-again-for="i9"]', item: 'A newer copy, as files' });
  await p.waitForFunction(id => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.state().batch.id !== id, { timeout: 60000 }, old.id);
  const said = await p.evaluate(k => { const s = window.__mark.state().batch.students.find(x => x.key === k); return s && s.grade.comment; }, who);
  assert.equal(said, 'Test feedback');
  assert.deepEqual(errors, []); await ctx.close();
});
test('a newer copy whose folders need no sorting still goes under the names the first copy was filed under', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  // the first copy needed sorting (a folder around it), so its marks are under the roster names; the second is folders with a number before each name
  await bring(p, zip(each(n => 'Submitted files/' + n + '/essay.pdf'))); await opened(p);
  const old = await state(p);
  await p.waitForSelector('.mk-cmt:not([disabled])'); await p.type('.mk-cmt', 'Test feedback');
  await p.evaluate(() => window.__mark.saved());
  await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/class/c1/work');
  await bring(p, zip({ ...each(n => '80937 ' + n + '/essay.pdf'), ['80937 ' + NAMES[1] + '/draft.pdf']: P.New }), { from: '[data-again-for="i9"]', item: 'A newer copy, as files' });
  await p.waitForFunction(id => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.state().batch.id !== id, { timeout: 60000 }, old.id);
  const b = await p.evaluate(() => window.__mark.state().batch.students.map(s => [s.key, s.grade.comment || '', s.files.length]));
  assert.deepEqual(b.map(x => x[0]), NAMES); assert.equal(b.filter(x => x[1] === 'Test feedback').length, 1); assert.equal(b[1][2], 2);
  assert.deepEqual(errors, []); await ctx.close();
});

test('a ZIP that will not open says so in words that help', async () => {
  const { p, ctx } = await open('class/c1/work', '[data-bring-for="i9"]');
  const f = path.join(dir, 'Broken.zip'); fs.writeFileSync(f, Buffer.from('PK\u0003\u0004 not really a zip'));
  await bring(p, f); await toastSays(p, /ZIP wouldn’t open.*Unzip it on your computer/);
  assert.equal(await p.evaluate(() => location.hash), '#/class/c1/work'); await ctx.close();
});

test("on the marking screen: a class's ZIP added to one student is sorted to everyone, and the Add menu takes a folder for the class", async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip(each(n => n + '/essay.pdf'))); await opened(p);
  const add = async item => { await p.waitForFunction(() => { if (document.querySelector('.pop [role="menuitem"]')) return true; const b = document.querySelector('[data-addmenu]'); if (b) b.click(); return false; }, { timeout: 30000, polling: 400 });
    await p.evaluate(s => [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.includes(s)).click(), item); };
  const [ch] = await Promise.all([p.waitForFileChooser(), add('Add a file')]);
  await ch.accept([zip({ 'Aria Testwell retake.pdf': P.More, 'Cleo Fixture retake.pdf': P.New })]);
  await p.waitForSelector('[data-bfrow]');
  assert.deepEqual(await p.$$eval('[data-bfrow] select', l => l.map(s => s.selectedOptions[0].textContent.replace(/^\d+\. /, ''))), ['Aria Testwell', 'Cleo Fixture']);
  await p.click('[data-bfgo]');
  await p.waitForFunction(() => { const s = window.__mark.state().batch.students; return s[0].files.length === 2 && s[2].files.length === 2 && s[1].files.length === 1; }, { timeout: 30000 });
  await opened(p); await add('A folder or ZIP for the whole class');
  await p.waitForSelector('[data-fof="bring"]'); assert.ok(await p.$('[data-pd]'), 'a whole folder can be chosen');
  assert.deepEqual(errors, []); await ctx.close();
});
