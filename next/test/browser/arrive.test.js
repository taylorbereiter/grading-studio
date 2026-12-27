// Papers brought in from whatever folder or ZIP a teacher was given (mark/arrive.js, mark/arrive-box.jsx): each one files itself under
// its student on the class's roster, and only what no name settles is asked about. Made-up classes and papers only.
const { test, before, after } = require('../../../test/helpers/ci-cases');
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
test('papers marked while an older ZIP’s Chinese names still came out garbled open again with their marks', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]', seedOf({ names: [] }));
  // 王小明 and 林大生 in Big5, as Windows in Taiwan writes them, and as they used to be read
  const old = [[0xA4, 0xFD, 0xA4, 0x70, 0xA9, 0xFA], [0xAA, 0x4C, 0xA4, 0x6A, 0xA5, 0xCD]].map(b => Buffer.from(b)), bad = old.map(b => b.toString('latin1'));
  await bring(p, zip(Object.fromEntries(bad.map((n, i) => [n + '/essay.pdf', P[NAMES[i]]])))); await opened(p);
  const first = await state(p); assert.deepEqual(Object.keys(first.s).sort(), [...bad].sort());
  await p.waitForSelector('.mk-cmt:not([disabled])'); await p.type('.mk-cmt', 'Test feedback'); await p.evaluate(() => window.__mark.saved());
  await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/class/c1/work');
  // the same ZIP as it really is: the names as Big5 bytes, not marked as anything
  const f = zip({ 'AAAAAA/essay.pdf': P[NAMES[0]], 'BBBBBB/essay.pdf': P[NAMES[1]] }), z = fs.readFileSync(f);
  ['AAAAAA/', 'BBBBBB/'].forEach((n, i) => { for (let k = z.indexOf(n); k >= 0; k = z.indexOf(n, k + 1)) old[i].copy(z, k); }); fs.writeFileSync(f, z);
  await bring(p, f, { from: '[data-again-for="i9"]', item: 'A newer copy, as files' });
  await opened(p);
  const b = await p.evaluate(() => ({ id: window.__mark.state().batch.id, said: window.__mark.state().batch.students.map(s => s.grade.comment || '').filter(Boolean) }));
  assert.equal(b.id, first.id, 'the same papers'); assert.deepEqual(b.said, ['Test feedback']);
  assert.deepEqual(errors, []); await ctx.close();
});
test('files named exactly as the students stay as they are, and nothing is asked', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip(each(n => n + '.pdf'))); await opened(p);
  assert.deepEqual((await state(p)).s, Object.fromEntries(NAMES.map(n => [n, [n + '.pdf']])));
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

const cardOf = (p, id = 'i9') => p.evaluate(id => JSON.parse(localStorage['gs.lib']).classes[0].units[0].items.find(x => x.id === id).batchId, id);
const setNames = (p, names) => p.evaluate(n => { const l = JSON.parse(localStorage['gs.lib']); l.classes[0].names = n; localStorage['gs.lib'] = JSON.stringify(l); }, names);
const work = async p => { await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/class/c1/work'); };
const dropOn = (p, sel, list) => p.evaluate((sel, list) => { const dt = new DataTransfer(); for (const [name, b64] of list) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name)); const el = document.querySelector(sel);
  for (const n of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(n, { bubbles: true, cancelable: true, dataTransfer: dt })); }, sel, list.map(([n, b]) => [n, Buffer.from(b).toString('base64')]));

// The one that cost a class its papers: a late paper dropped on a card took everyone else's off the assignment.
test('a late paper dropped on an assignment that has papers is added to them, with every mark where it was; Cancel and Use only these are there too', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip(Object.fromEntries(NAMES.slice(0, 3).map(n => [n + '/essay.pdf', P[n]])))); await opened(p);
  const was = await state(p);
  await p.waitForSelector('.mk-cmt:not([disabled])'); await p.type('.mk-cmt', 'Test feedback'); await p.evaluate(() => window.__mark.saved());
  await work(p); await p.waitForSelector('[data-again-for="i9"]');
  const late = [['Kite late essay.pdf', P[NAMES[3]]]];
  const card = '[data-again-for="i9"]';
  await dropOn(p, card, late); await p.waitForSelector('[data-arrive]'); await p.click('[data-argo]');
  await p.waitForSelector('[data-armore]');
  assert.match(await p.$eval('[data-armore]', e => e.textContent), /This is from 1 student, and Narrative essay has papers from 3 students\./);
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await cardOf(p), was.id, 'stopped: nothing changed');
  await p.waitForFunction(s => !document.querySelector(s).disabled, {}, card);
  await dropOn(p, card, late); await p.waitForSelector('[data-arrive]'); await p.click('[data-argo]');
  await p.waitForSelector('[data-aradd]'); await p.click('[data-aradd]');
  await p.waitForSelector('[data-bfrow]', { timeout: 60000 });
  assert.equal(await p.$eval('[data-bfrow] select', s => s.selectedOptions[0].textContent.replace(/^\d+\. /, '')), NAMES[3]);
  await p.click('[data-bfgo]');
  await p.waitForFunction(n => window.__mark.state().batch.students.find(s => s.key === n).files.length === 1, { timeout: 30000 }, NAMES[3]);
  const now = await state(p);
  assert.equal(now.id, was.id); assert.equal(await cardOf(p), was.id);
  for (const n of NAMES.slice(0, 3)) assert.deepEqual(now.s[n], was.s[n], n);
  assert.equal(await p.evaluate(() => window.__mark.state().batch.students.filter(s => s.grade.comment === 'Test feedback').length), 1);
  await p.evaluate(() => window.__mark.saved()); await p.reload(); await opened(p);
  assert.equal((await state(p)).s[NAMES[3]].length, 1, 'still there after a refresh');
  assert.deepEqual(errors, []); await ctx.close();
});
test('Add late papers… in the menu, and Use only these starts the assignment again with what came in', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip(Object.fromEntries(NAMES.slice(0, 3).map(n => [n + '/essay.pdf', P[n]])))); await opened(p);
  const was = await state(p);
  await work(p); await p.waitForSelector('[data-again-for="i9"]'); await p.click('[data-again-for="i9"]');
  await p.waitForFunction(() => [...document.querySelectorAll('.pop [role=menuitem]')].some(e => e.textContent.startsWith('Add late papers')));
  await p.evaluate(() => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => e.textContent.startsWith('Add late papers')).click());
  await p.waitForSelector('[data-fof="bring"]');
  const f = path.join(dir, 'Bram Sample second.pdf'); fs.writeFileSync(f, P.New);
  const [ch] = await Promise.all([p.waitForFileChooser(), p.click('[data-pf]')]); await ch.accept([f]);
  await p.waitForSelector('[data-bfrow]', { timeout: 60000 }); await p.click('[data-bfgo]');
  await p.waitForFunction(() => window.__mark.state().batch.students.find(s => s.key === 'Bram Sample').files.length === 2, { timeout: 30000 });
  assert.equal((await state(p)).id, was.id);
  await work(p); await p.waitForSelector('[data-again-for="i9"]');
  await bring(p, zip({ [NAMES[3] + '/essay.pdf']: P[NAMES[3]] }), { from: '[data-again-for="i9"]', item: 'A newer copy, as files' });
  await p.waitForSelector('[data-arover]'); await p.click('[data-arover]');
  await p.waitForFunction(id => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.state().batch.id !== id, { timeout: 60000 }, was.id);
  assert.equal(await cardOf(p), (await state(p)).id);
  const { k } = await idbRead(p, 'grading-studio-keep', 'papers'); assert.ok(k.includes(was.id), 'the papers from before are still kept');
  assert.deepEqual(errors, []); await ctx.close();
});

test('papers that came in under a wrong name before are sorted when the same folder is brought in again, unless they were marked', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]', seedOf({ names: [] }));
  const f = zip(each(n => 'Narrative essay/Submitted files/' + n + '/essay.pdf'));
  await bring(p, f); await opened(p);
  const old = await state(p); assert.deepEqual(Object.keys(old.s), ['Submitted files'], 'as it came, with no names to go by');
  await p.goto(srv.url + 'blank'); await setNames(p, NAMES); await work(p);
  await bring(p, f, { from: '[data-again-for="i9"]', item: 'A newer copy, as files' });
  await p.waitForFunction(id => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.state().batch.id !== id, { timeout: 60000 }, old.id);
  const now = await state(p); assert.deepEqual(now.s, filed(() => 'essay.pdf'));
  const { k, v } = await idbRead(p, 'grading-studio-keep', 'meta'); assert.equal(v[k.indexOf(old.id)].newer, now.id, 'the wrong copy is the older one');
  assert.deepEqual(errors, []); await ctx.close();
});

// Canvas, Moodle and Google Classroom put the name in each file's name. With one file each, the names were read as the papers came in
// and lost as soon as they opened again, and a score given the first day came apart from its paper.
for (const [site, name] of [['Google Classroom', n => n + ' - Essay.pdf'], ['Moodle', n => n + '_123456_assignsubmission_file_/Essay.pdf'], ['Canvas', n => n.toLowerCase().split(' ').reverse().join('') + '_12156_880355_essay.pdf']]) {
  test(site + ': each student keeps their name and their score when the papers open again', async () => {
    const names = NAMES.slice(0, 3), files = Object.fromEntries(names.map(n => [name(n), P[n]]));
    const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]', seedOf({ names: [] }));
    await bring(p, zip(files)); await opened(p);
    const want = site === 'Canvas' ? names.map(n => n.toLowerCase().split(' ').reverse().join('')) : names;
    const got = await state(p); assert.deepEqual(Object.keys(got.s).sort(), want.slice().sort());
    await p.waitForSelector('.mk-cmt:not([disabled])'); await p.type('.mk-cmt', 'Test feedback'); await p.evaluate(() => window.__mark.saved());
    await p.reload(); await opened(p);
    const rows = () => p.evaluate(() => window.__mark.state().batch.students.map(s => [s.key, s.files.length, s.grade.comment || '']).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
    const seen = await rows();
    assert.deepEqual(seen.map(r => [r[0], r[1]]), want.slice().sort().map(n => [n, 1])); assert.equal(seen.filter(r => r[2] === 'Test feedback').length, 1);
    // work the fault had already split: one student's under the plain file name, the way it was saved after a refresh
    const [k0] = seen.find(r => !r[2]), plain = name(names.find(n => name(n).startsWith(k0))).replace(/\/.*$|\.pdf$/, '');
    await p.goto(srv.url + 'blank');
    await p.evaluate(async (id, to) => { const db = await new Promise(r => { const q = indexedDB.open('grading-studio-keep'); q.onsuccess = () => r(q.result); }), tx = db.transaction('work', 'readwrite'), o = tx.objectStore('work'), g = q => new Promise(r => { q.onsuccess = () => r(q.result); });
      const d = await g(o.get(id)); d.s[to] = { f: {}, h: {}, g: { rubric: [], points: '', comment: 'After the refresh' } }; d.t = Date.now(); await g(o.put(d, id)); db.close(); localStorage.removeItem(id); }, got.id, plain);
    await p.goto(srv.url + 'next/#/mark/' + encodeURIComponent(got.id)); await opened(p);
    const both = await rows();
    assert.deepEqual(both.map(r => [r[0], r[1]]), want.slice().sort().map(n => [n, 1]), 'no extra rows');
    assert.deepEqual(both.map(r => r[2]).filter(Boolean).sort(), ['After the refresh', 'Test feedback']); assert.equal(both.find(r => r[0] === k0)[2], 'After the refresh');
    assert.deepEqual(errors, []); await ctx.close();
  });
}

test('one ZIP for each student, with the same file names in every one, and one student’s own folder', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, NAMES.map(n => zip({ 'essay.pdf': P[n], 'notes.pdf': P.More }, n))); await opened(p);
  assert.deepEqual((await state(p)).s, Object.fromEntries(NAMES.map(n => [n, [n + '/essay.pdf', n + '/notes.pdf']])));
  assert.deepEqual(errors, []); await ctx.close();
  const b = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(b.p, zip({ 'Notes.pdf': P.More, 'River essay.pdf': P.New }, 'Bram Sample')); await opened(b.p);
  const got = await state(b.p); assert.deepEqual(got.s['Bram Sample'], ['Bram Sample/Notes.pdf', 'Bram Sample/River essay.pdf']); assert.equal(Object.keys(got.s).length, NAMES.length);
  assert.deepEqual(b.errors, []); await b.ctx.close();
  // no names on the class: each ZIP is a student
  const d = await open('class/c1/work', '[data-bring-for="i9"]', seedOf({ names: [] }));
  await bring(d.p, NAMES.slice(0, 2).map(n => zip({ 'essay.pdf': P[n] }, n))); await opened(d.p);
  assert.deepEqual((await state(d.p)).s, Object.fromEntries(NAMES.slice(0, 2).map(n => [n, [n + '/essay.pdf']])));
  assert.deepEqual(d.errors, []); await d.ctx.close();
});

test('another class’s papers on this class’s card: the box says whose they look like', async () => {
  const seed = seedOf(), lib = JSON.parse(seed.ls['gs.lib']), c = lib.classes[0];
  lib.classes.push({ ...JSON.parse(JSON.stringify(c)), id: 'c7', name: 'Grade 9 Madeup B', names: ['Dara Fiction', 'Enzo Sample', 'Faye Placeholder'], info: {}, units: [{ id: 'u7', name: 'Unit', items: [] }] });
  seed.ls['gs.lib'] = JSON.stringify(lib);
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]', seed);
  await bring(p, zip({ 'Dara Fiction/essay.pdf': P.New, 'Enzo Sample/essay.pdf': P.More, 'Faye Placeholder/essay.pdf': P[NAMES[0]] }));
  await p.waitForSelector('[data-arother]'); assert.match(await p.$eval('[data-arother]', e => e.textContent), /look like Grade 9 Madeup B’s papers/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('dropped on the class page beside the cards, papers come in for that class, and it asks which assignment', async () => {
  const { p, ctx, errors } = await open('class/c1/grades', 'table.book, .main h2');
  await dropOn(p, '#main', [['Papers.zip', zipOf(each(n => n + '/essay.pdf'))]]);
  await p.waitForSelector('[data-arcard]', { timeout: 30000 }); await p.select('[data-arcard]', 'i9'); await p.click('[data-argo]'); await opened(p);
  const got = await state(p); assert.equal(got.asg, 'i9'); assert.deepEqual(got.s, filed(() => 'essay.pdf'));
  assert.equal(await p.$('.hdrop'), null);
  assert.deepEqual(errors, []); await ctx.close();
});

test('on the marking screen: a paper named for someone else asks before it goes on the student shown, and linking a paper never suggests a student who has one', async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]');
  await bring(p, zip({ ...Object.fromEntries(NAMES.slice(0, 2).map(n => [n + '/essay.pdf', P[n]])), 'Cee Fixture/essay.pdf': P.New }));
  await p.waitForSelector('[data-arrive]');
  await p.select('[data-arrive] > table select', 'Cee Fixture'); await p.click('[data-argo]'); await opened(p);
  if (await p.$('[data-repx]')) await p.click('[data-repx]');
  await dropOn(p, '.mk-paper', [['Bram Sample late.pdf', P.More]]);
  await p.waitForSelector('[data-bfrow]'); assert.equal(await p.$eval('[data-bfrow] select', s => s.selectedOptions[0].textContent.replace(/^\d+\. /, '')), 'Bram Sample');
  await p.click('[data-bfcancel]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  const i = await p.evaluate(() => window.__mark.state().batch.students.findIndex(s => s.key === 'Cee Fixture'));
  await p.click('[data-st="' + i + '"]'); await p.waitForFunction(i => window.__mark.state().cur === i && window.__mark.ready && document.querySelector('[data-pmore]'), {}, i);
  await p.click('[data-pmore]'); await p.waitForFunction(() => [...document.querySelectorAll('.pop [role=menuitem]')].some(e => e.textContent.startsWith('Student details')));
  await p.evaluate(() => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => e.textContent.startsWith('Student details')).click());
  await p.waitForSelector('[data-stpick]'); assert.equal(await p.$eval('[data-stpick]', s => s.value), 'Cleo Fixture', 'the near match with no paper yet');
  assert.deepEqual(errors, []); await ctx.close();
});

// Canvas puts marked files back on its assignment by the names it gave them, loose in the ZIP.
test('Canvas files filed under their students go back under the names Canvas gave them, when files keep their names', async () => {
  const seed = seedOf(); seed.ls['gs.xnames'] = 'false';
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]', seed);
  const names = NAMES.slice(0, 3), canvas = n => n.toLowerCase().split(' ').reverse().join('') + '_12156_88035' + names.indexOf(n) + '_essay.pdf';
  await bring(p, zip(Object.fromEntries(names.map(n => [canvas(n), P[n]])))); await opened(p);
  assert.deepEqual((await state(p)).s, { ...Object.fromEntries(names.map(n => [n, [n + '/' + canvas(n)]])), [NAMES[3]]: [] });
  await p.evaluate(() => { location.hash += '/return'; }); await p.waitForFunction(() => window.__mark.out && window.__mark.out.X, { timeout: 60000 });
  assert.deepEqual(await p.evaluate(() => { const X = window.__mark.out.X; for (const st of window.__mark.state().batch.students) for (const f of st.files) f.marks[0] = [{ t: 'stamp', k: 'sp', x: 420, y: 300, size: 16, color: '#D7263D' }]; return X.nameOut(X.exportPlan(true)).map(o => o.path).sort(); }), names.map(canvas).sort());
  assert.deepEqual(errors, []); await ctx.close();
});
