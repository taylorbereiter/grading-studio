// The bug sweep of 8 Dec 2026, group B (the marking screen): keys that reached the paper from the other tabs, Ctrl+Z after leaving,
// marks from other apps made hers by themselves, one undo step for a slider drag, the margin comment box after removing a saved
// comment, undo after "Make marks editable", and the save writing what it stamped. Made-up students only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, appReady, openZip } = require('../../../test/helpers/app.js');
const { zipOf, makePaper } = require('../../../test/helpers/fixtures.js');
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

let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });
async function page(ctx, errors) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url || '')) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY);
  // GS_THROTTLE=6 runs the page that many times slower (CDP), to find what depends on timing before CI does
  if (+process.env.GS_THROTTLE > 1) await (await p.target().createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: +process.env.GS_THROTTLE });
  await p.setViewport({ width: 1440, height: 900 });
  return p;
}
// A download made with the current app, opened on the new marking screen once its papers are read. ls: kept in this browser before it opens.
async function openMarking(files, ls = {}) {
  const errors = [], ctx = await browser.createBrowserContext();
  const m = await page(ctx, errors);
  await m.goto(srv.url + 'blank'); await plant(m, gradingSeed());
  await m.goto(srv.url); await appReady(m);
  await openZip(m, await zipOf(files));
  const id = await m.evaluate(() => window.__gs.state().batch.id); await m.close();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank');
  await p.evaluate(ls => { for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v); }, ls);
  await p.goto(srv.url + 'next/#/mark/' + encodeURIComponent(id));
  await p.waitForFunction(() => window.__mark && window.__mark.ready && window.__mark.read && document.querySelector('[data-tool="select"]'), { timeout: 60000 });
  return { ctx, p, id, errors };
}
const nextAt = async (p, k, x, y) => {
  await p.evaluate(k => window.__mark.state().pages[k].canvas.scrollIntoView({ block: 'center' }), k);
  return p.evaluate((k, x, y) => { const pg = window.__mark.state().pages[k], r = pg.canvas.getBoundingClientRect(); return { x: r.left + x * pg.s, y: r.top + y * pg.s }; }, k, x, y);
};
const press = async (p, sel) => { await p.waitForSelector(sel); await p.click(sel); };
const ctrl = async (p, k) => { await p.keyboard.down('Control'); await p.keyboard.press(k); await p.keyboard.up('Control'); };
const toasts = p => p.evaluate(() => [...document.querySelectorAll('.toast')].map(e => e.textContent).join(' | '));
const grade = (p, i = 0) => p.evaluate(i => JSON.parse(JSON.stringify(window.__mark.state().batch.students[i].grade)), i);
const blur = p => p.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
// a check mark from the right-click menu, picked as it is placed
async function placeCheck(p, x, y) {
  const q = await nextAt(p, 0, x, y); await p.mouse.click(q.x, q.y, { button: 'right' });
  await press(p, '.mk-menu [data-act="check"]');
  await p.waitForFunction(() => !!window.__mark.state().selected);
}
const toTab = (p, id, tab) => p.evaluate((id, tab) => { location.hash = '#/mark/' + encodeURIComponent(id) + (tab ? '/' + tab : ''); }, id, tab);

// A paper marked in another app (as mark-files.test.js makes it): ink, highlights, typed text, a sticky note, a box, a line and a stamp.
async function markedPaper(title) {
  const { PDFDocument, PDFName, PDFString, PDFHexString } = require('pdf-lib');
  const doc = await PDFDocument.load(await makePaper({ title, lines: ['A made-up paragraph about a river and a town.', 'Another made-up line of the essay.'] })), ctx = doc.context;
  const red = [0.8, 0.1, 0.1], add = o => ctx.register(ctx.obj({ Type: 'Annot', F: 4, ...o }));
  const annots = [
    add({ Subtype: 'Ink', Rect: [100, 500, 220, 560], C: red, InkList: [[100, 520, 140, 560, 180, 500, 220, 540]], BS: { W: 2 } }),
    add({ Subtype: 'Highlight', Rect: [72, 600, 300, 614], C: [1, 0.9, 0.3], QuadPoints: [72, 614, 300, 614, 72, 600, 300, 600] }),
    add({ Subtype: 'Highlight', Rect: [72, 580, 250, 594], C: [1, 0.9, 0.3], QuadPoints: [72, 594, 250, 594, 72, 580, 250, 580], Contents: PDFHexString.fromText('Which chapter is this from?') }),
    add({ Subtype: 'FreeText', Rect: [320, 400, 520, 430], DA: PDFString.of('/Helv 14 Tf 0.8 0.1 0.1 rg'), Contents: PDFHexString.fromText('Good topic sentence!') }),
    add({ Subtype: 'Text', Rect: [500, 700, 520, 720], C: [0.4, 0.6, 0.9], Contents: PDFHexString.fromText('A made-up note') }),
    add({ Subtype: 'Square', Rect: [300, 300, 400, 340], C: red, BS: { W: 1.5 } }),
    add({ Subtype: 'Line', Rect: [80, 200, 300, 260], C: red, L: [80, 260, 300, 200] }),
    add({ Subtype: 'Stamp', Rect: [400, 100, 520, 140], Name: PDFName.of('Approved') }),
  ];
  doc.getPage(0).node.set(PDFName.of('Annots'), ctx.obj(annots));
  return doc.save();
}

test('B1: on Grades, a number, Backspace, the arrows, Enter and a tool key leave the paper out of sight as it was; leaving Mark lets go of the picked mark', async () => {
  const { ctx, p, id, errors } = await openMarking({ 'Aria Testwell/Essay.pdf': await makePaper({ title: 'One' }), 'Bram Sample/Essay.pdf': await makePaper({ title: 'Two' }) });
  await placeCheck(p, 200, 300);
  const tool = await p.evaluate(() => window.__mark.state().tool);
  await toTab(p, id, 'grades');
  await p.waitForFunction(() => document.querySelector('.markscreen[data-tab="grades"]') && !document.querySelector('.mk-paper') && document.querySelector('.mk-outwrap'), { timeout: 60000 });
  assert.equal(await p.evaluate(() => window.__mark.state().selected), null, 'the picked mark is let go');
  await blur(p);
  for (const k of ['3', 'Backspace', 'Delete', 'ArrowDown', 'ArrowRight', 'p', 'Enter']) await p.keyboard.press(k);
  await new Promise(r => setTimeout(r, 400));
  const s = await p.evaluate(() => { const s = window.__mark.state(); return { cur: s.cur, tool: s.tool, marks: s.batch.students[0].files[0].marks[0].length, rubric: s.batch.students[0].grade.rubric.filter(v => v != null).length }; });
  assert.deepEqual(s, { cur: 0, tool, marks: 1, rubric: 0 }, 'nothing changed on the paper she can\'t see');
  // back on Mark the keys work again
  await toTab(p, id, '');
  await p.waitForFunction(() => window.__mark.ready && document.querySelector('.mk-paper canvas'), { timeout: 60000 });
  await blur(p);
  await p.keyboard.press('3');
  await p.waitForFunction(() => window.__mark.state().batch.students[0].grade.rubric[0] === 3);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B2: Ctrl+Z after leaving the marking screen does not change the closed assignment', async () => {
  const { ctx, p, id, errors } = await openMarking({ 'Aria Testwell/Essay.pdf': await makePaper({ title: 'One' }), 'Bram Sample/Essay.pdf': await makePaper({ title: 'Two' }) });
  await blur(p);
  await p.keyboard.press('3');
  await p.waitForFunction(() => window.__mark.state().batch.students[0].grade.rubric[0] === 3);
  await p.evaluate(() => window.__mark.saved());
  await p.evaluate(() => { location.hash = '#/'; });
  await p.waitForFunction(() => !document.querySelector('.markscreen'), { timeout: 30000 });
  await new Promise(r => setTimeout(r, 300));
  await blur(p);
  await ctrl(p, 'z');
  await new Promise(r => setTimeout(r, 800));
  assert.doesNotMatch(await toasts(p), /Undone: Score/, 'nothing of the closed assignment is undone');
  await toTab(p, id, '');
  await p.waitForFunction(() => window.__mark && window.__mark.ready && window.__mark.state().batch, { timeout: 60000 });
  assert.equal((await grade(p)).rubric[0], 3, 'the score is still there');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B3: with "From now on" on, marks from other apps are made hers on the first paper and on a paper read ahead', async () => {
  const { ctx, p, errors } = await openMarking({ 'Aria Testwell/Essay.pdf': await markedPaper('Rivers'), 'Bram Sample/Essay.pdf': await markedPaper('Lakes'), 'Cleo Fixture/Essay.pdf': await makePaper({ title: 'Plain' }) }, { 'gs.impAuto': 'true' });
  const mine = k => p.evaluate(k => { const f = window.__mark.state().batch.students.find(s => s.key === k).files[0]; return (f.marks[0] || []).filter(m => m.imp).length; }, k);
  assert.equal(await p.evaluate(() => window.__mark.state().batch.students[window.__mark.state().cur].key), 'Aria Testwell');
  await p.waitForFunction(() => { const f = window.__mark.state().batch.students.find(s => s.key === 'Aria Testwell').files[0]; return (f.marks[0] || []).some(m => m.imp); }, { timeout: 30000 }).catch(() => {});
  assert.equal(await mine('Aria Testwell'), 7, 'the first paper');
  // the next paper is read ahead while she marks this one; opened, its marks are made hers too
  await p.waitForFunction(() => { const b = window.__mark.state().batch; return b && window.__mark.ready; });
  await new Promise(r => setTimeout(r, 1500));
  const b = await p.evaluate(() => window.__mark.state().batch.students.findIndex(s => s.key === 'Bram Sample'));
  await p.click('[data-st="' + b + '"]');
  await p.waitForFunction(i => window.__mark.state().cur === i && window.__mark.ready, { timeout: 60000 }, b);
  await p.waitForFunction(() => { const f = window.__mark.state().batch.students.find(s => s.key === 'Bram Sample').files[0]; return (f.marks[0] || []).some(m => m.imp); }, { timeout: 30000 }).catch(() => {});
  assert.equal(await mine('Bram Sample'), 7, 'the paper read ahead');
  // each once, and the other app's marks are no longer drawn by the paper under hers
  assert.equal(await mine('Aria Testwell'), 7);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B4: dragging a score slider across several scores is one undo step', async () => {
  const { ctx, p, errors } = await openMarking({ 'Aria Testwell/Essay.pdf': await makePaper({ title: 'One' }) });
  const r = await p.evaluate(() => { const e = document.querySelector('.mk-crit[data-row="0"] .srange').getBoundingClientRect(); return { x: e.left, y: e.top + e.height / 2, w: e.width }; });
  await p.mouse.move(r.x + 2, r.y); await p.mouse.down();
  for (let k = 1; k <= 10; k++) await p.mouse.move(r.x + 2 + (r.w - 4) * k / 10, r.y, { steps: 2 });
  await p.mouse.up();
  const top = await p.evaluate(() => window.__mark.state().batch.students[0].grade.rubric[0]);
  assert.ok(top >= 3, 'the drag went across the scores (' + top + ')');
  assert.equal(await p.evaluate(() => window.__mark.state().undoStack.length), 1, 'one step');
  await blur(p);
  await ctrl(p, 'z');
  await p.waitForFunction(() => window.__mark.state().batch.students[0].grade.rubric[0] == null, { timeout: 5000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B5: the margin comment box keeps the keyboard after a saved comment is removed: Enter still closes it', async () => {
  const { ctx, p, errors } = await openMarking({ 'Aria Testwell/Essay.pdf': await makePaper({ title: 'One' }) }, { 'gs.bank': JSON.stringify(['A made-up comment.', 'Another made-up comment.']) });
  await p.keyboard.press('c'); { const q = await nextAt(p, 0, 300, 400); await p.mouse.click(q.x, q.y); }
  await p.waitForSelector('.mk-paper .pop textarea');
  await p.waitForFunction(() => document.querySelectorAll('.mk-paper .pop .chips .chip').length === 2);
  await p.keyboard.type('Typed here.');
  await p.click('.mk-paper .pop .chips .chip:nth-child(1) [data-x]');
  await p.waitForFunction(() => document.querySelectorAll('.mk-paper .pop .chips .chip').length === 1);
  assert.ok(await p.evaluate(() => !!document.activeElement.closest('.mk-paper .pop')), 'the keyboard stays in the box');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('.mk-paper .pop'), { timeout: 5000 });
  const notes = await p.evaluate(() => window.__mark.state().pages[0].marks().filter(m => m.t === 'note').map(m => m.text));
  assert.deepEqual(notes, ['Typed here.'], 'Enter kept the comment');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B6: after Make marks editable, Ctrl+Z takes back the step it names (the score), not one that went with the file', async () => {
  const { ctx, p, errors } = await openMarking({ 'Aria Testwell/Essay.pdf': await markedPaper('Rivers'), 'Bram Sample/Essay.pdf': await makePaper({ title: 'Plain' }) });
  await blur(p);
  await p.keyboard.press('3');
  await p.waitForFunction(() => window.__mark.state().batch.students[0].grade.rubric[0] === 3);
  await placeCheck(p, 200, 650);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => { const n = document.querySelector('.mk-impnote [data-imp="make"]'); return n; }, { timeout: 60000 });
  await p.click('.mk-impnote [data-imp="make"]');
  await p.waitForFunction(() => { const n = window.__mark.ready && document.querySelector('.mk-impnote'); return n && /now yours to change/.test(n.textContent); }, { timeout: 30000 });
  assert.equal(await p.evaluate(() => window.__mark.state().undoStack.length), 1, 'the file\'s steps went; the score\'s stays');
  await blur(p);
  await ctrl(p, 'z');
  await p.waitForFunction(() => window.__mark.state().batch.students[0].grade.rubric[0] == null, { timeout: 5000 });
  await p.waitForFunction(() => /Undone: /.test([...document.querySelectorAll('.toast')].map(e => e.textContent).join(' ')), { timeout: 5000 });
  assert.match(await toasts(p), /Undone: Score/, 'the toast names the score');
  await ctrl(p, 'z');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await p.evaluate(() => window.__mark.state().batch.students[0].files[0].marks[0].filter(m => m.imp).length), 7, 'a second Ctrl+Z has nothing of the file\'s to take back');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B7: a save writes what it stamped: a change made while it is under way is not slipped into it under the old stamps', async () => {
  const { ctx, p, id, errors } = await openMarking({ 'Aria Testwell/Essay.pdf': await makePaper({ title: 'One' }) });
  // she changes the comment between the save stamping its record and writing the full copy (just as the full copy goes in)
  await p.evaluate(() => {
    const was = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) { if (window.__arm && this.name === 'work') { window.__arm = false; window.__mark.state().batch.students[0].grade.comment = 'Typed during the save.'; } return was.apply(this, a); };
  });
  await blur(p);
  await p.evaluate(() => { window.__arm = true; });
  await p.keyboard.press('3');
  await p.waitForFunction(() => window.__arm === false, { timeout: 10000 });
  await p.evaluate(() => window.__mark.saved());
  const kept = await p.evaluate(async id => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('grading-studio-keep'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const full = await new Promise((res, rej) => { const r = db.transaction('work').objectStore('work').get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    db.close();
    const quick = JSON.parse(localStorage.getItem(id) || 'null');
    const g = d => { const r = Object.values(d.s)[0]; return { rubric: r.g.rubric[0], comment: r.g.comment || '' }; };
    return { full: g(full), quick: quick && g(quick) };
  }, id);
  assert.deepEqual(kept.full, { rubric: 3, comment: '' }, 'the full copy holds what was stamped');
  if (kept.quick) assert.deepEqual(kept.quick, kept.full, 'the same as the quick copy');
  assert.deepEqual(errors, []);
  await ctx.close();
});
