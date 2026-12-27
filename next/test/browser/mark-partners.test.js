// Partners and videos, saved a second time and in the less usual ways round (mark/pairs.js): a video added to a pair that is saved
// already reaches both, a partner gets the video of a student with no paper, and Their own scores leaves each score, comment, note and
// stamp as it was, with Undo. Then what a teacher can meet on the way: the same video written two ways, a copy she took off, two files
// of one name, another assignment opened while the videos go in, and no room to keep them. Every student and file here is made up.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { harness } = require('./e2harness.js');
const { zipOf, makePaper } = require('../../../test/helpers/fixtures.js');
const { gradingSeed } = require('../../../test/helpers/steady.js');
const h = harness(before, after);
let dir;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-partners-')); });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const A = 'Aria Testwell', B = 'Bram Sample', C = 'Cleo Fixture';
const LINK = 'https://www.youtube.com/watch?v=abcdefghijk';
const short = url => Buffer.from('[InternetShortcut]\r\nURL=' + url + '\r\n');
const seed = () => { const s = gradingSeed(), lib = JSON.parse(s.ls['gs.lib']); for (const [id, name] of [['i9', 'Speech'], ['i8', 'Debate']]) lib.classes[0].units[0].items.push({ id, name, classId: 'c1', type: 'sum', due: '2026-11-20' }); s.ls['gs.lib'] = JSON.stringify(lib); return s; };
async function opened(files) {
  const s = seed(), p = await h.fresh(1440, s.idb || {}, s.ls);
  await p.evaluate(() => Promise.all([['grading-studio-added', 'files'], ['grading-studio-videos', 'v']].map(([n, s]) => new Promise(res => { const r = indexedDB.open(n, 1); r.onupgradeneeded = () => r.result.createObjectStore(s); r.onsuccess = () => { r.result.close(); res(); }; }))));
  const z = path.join(dir, Object.keys(files).length + '-' + Math.random().toString(36).slice(2) + '.zip'); fs.writeFileSync(z, zipOf(files));
  await h.open(p, 'class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]'); await p.click('[data-bring-for="i9"]');
  await p.waitForSelector('.pop [role="menuitem"]');
  const [pick] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]); await pick.accept([z]);
  await p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark?.ready && __mark.read, { timeout: 60000 });
  // the clock runs from here on: which of two partners' scores is newer goes by it
  await p.evaluate(() => { const t0 = Date.now(), r0 = performance.now(); Date.now = () => Math.round(t0 + performance.now() - r0); });
  return p;
}
const box = async p => {
  await p.click('[data-setupopen]');
  await p.waitForFunction(() => { const it = [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.includes('Partners and videos')); if (it) it.click(); return !!it; });
  await p.waitForSelector('dialog[open] [data-pvgo]');
};
const row = k => `dialog[open] [data-pvrow="${k}"] `;
const pair = async (p, a, b) => { await p.click(row(a) + '[data-pvp]'); await p.click(row(a) + `[data-pvto="${b}"]`); await p.waitForSelector(row(a) + `[data-pvto="${b}"][aria-pressed=true]`); await p.click(row(a) + '[data-pvdone]'); };
const save = async p => { await p.waitForSelector('dialog[open] [data-pvgo]:not([disabled])'); await p.click('dialog[open] [data-pvgo]'); await p.waitForSelector('dialog[open]', { hidden: true }); await p.waitForFunction(() => __mark.ready); };
const has = (p, k) => p.evaluate(k => __mark.state().batch.students.find(s => s.key === k).files.map(f => f.kind).sort(), k);
const groups = p => p.evaluate(() => (__mark.state().batch.groups || []).map(g => [g.k.slice().sort(), g.own || 0]));
const own = p => p.evaluate(() => [...document.querySelectorAll('dialog[open] .pv-own button')].at(-1).click());
const names = (p, k) => p.evaluate(k => __mark.state().batch.students.find(s => s.key === k).files.map(f => f.name).sort(), k);
const sid = (p, k) => p.evaluate(k => __mark.state().batch.students.findIndex(s => s.key === k), k);
const open = async (p, k) => { const i = await sid(p, k); await p.click(`[data-st="${i}"]`); await p.waitForFunction(i => __mark.state().cur === i && __mark.ready, {}, i); };
const score = async (p, k, vals) => { await open(p, k); for (const [i, v] of vals.entries()) await p.click(`.mk-crit[data-row="${i}"] [data-v="${v}"]`); };
const undo = async (p, key = 'z') => { await p.keyboard.down('Control'); await p.keyboard.press(key); await p.keyboard.up('Control'); };
const place = async (p, sel, dy) => { const was = await p.evaluate(() => Object.values(__mark.state().batch.students[__mark.state().cur].files[0].marks || {}).flat().length); await p.click(sel); const c = await p.evaluate(() => { const r = __mark.state().pages[0].canvas.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top }; }); await p.mouse.move(c.x, c.y + dy); await p.mouse.click(c.x, c.y + dy); await p.waitForFunction(n => Object.values(__mark.state().batch.students[__mark.state().cur].files[0].marks || {}).flat().length > n, {}, was); };
const menu = async (p, path, says) => { await p.waitForSelector(`[data-fmenu="${path}"]`); await p.click(`[data-fmenu="${path}"]`); await p.waitForFunction(says => { const it = [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.startsWith(says)); if (it) it.click(); return !!it; }, {}, says); };
const rubric = (p, ...ks) => p.evaluate(ks => ks.map(k => (__mark.state().batch.students.find(s => s.key === k).grade.rubric || []).slice()), ks);
const papers = async () => ({ [A + '/Outline.pdf']: await makePaper({ title: 'An outline' }), [B + '/Outline.pdf']: await makePaper({ title: 'Another outline' }), [C + '/Outline.pdf']: await makePaper({ title: 'A third outline' }) });

test('a video added to a pair that is saved already reaches both of them, and a third who joins in the same save', async () => {
  const p = await opened(await papers());
  try {
    await box(p); await pair(p, A, B); await save(p);
    assert.deepEqual(await groups(p), [[[A, B], 0]]);
    const links = await Promise.all([A, B, C].map(k => has(p, k)));
    assert.ok(links.every(l => !l.includes('link')));
    await box(p); await p.type(row(A) + '[data-pvlink]', LINK); await save(p);
    for (const k of [A, B]) assert.equal((await has(p, k)).filter(x => x === 'link').length, 1, k + ' has the video once');
    assert.ok(!(await has(p, C)).includes('link'));
    await box(p); await pair(p, A, C); await save(p);
    for (const k of [A, B, C]) assert.equal((await has(p, k)).filter(x => x === 'link').length, 1, k + ' has the video once');
    assert.deepEqual(await groups(p), [[[A, B, C], 0]]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('a partner gets the video of a student who handed in nothing else, who gets the paper', async () => {
  const p = await opened({ [A + '/Speech.url']: short(LINK), [B + '/Essay.pdf']: await makePaper({ title: 'An essay' }) });
  try {
    await box(p); await pair(p, A, B);
    assert.match(await p.$eval(row(B) + '.pv-vid', e => e.textContent), /Aria/);
    await save(p);
    assert.deepEqual([await has(p, A), await has(p, B)], [['link', 'pdf'], ['link', 'pdf']]);
    assert.deepEqual(await groups(p), [[[A, B], 0]]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Their own scores: each partner keeps the score and comment they had, through Undo and Redo', async () => {
  const p = await opened(await papers());
  const grades = () => p.evaluate(keys => keys.map(k => { const g = __mark.state().batch.students.find(s => s.key === k).grade; return [(g.rubric || [])[0] ?? null, g.comment || '']; }), [A, B, C]);
  const open = async k => { const i = await p.evaluate(k => __mark.state().batch.students.findIndex(s => s.key === k), k); await p.click(`[data-st="${i}"]`); await p.waitForFunction(i => __mark.state().cur === i && __mark.ready, {}, i); };
  const mark = async (k, v, say) => { await open(k); await p.click(`.mk-crit[data-row="0"] [data-v="${v}"]`); await p.click('.mk-cmt'); await p.keyboard.type(say); await p.keyboard.press('Escape'); };
  try {
    await mark(A, 4, 'Good, both of you'); await mark(B, 2, 'Slow down');
    const was = await grades();
    assert.deepEqual(was, [[4, 'Good, both of you'], [2, 'Slow down'], [null, '']]);
    await box(p);
    await p.evaluate(() => [...document.querySelectorAll('dialog[open] .pv-own button')].at(-1).click());
    await pair(p, A, B); await pair(p, A, C); await save(p);
    assert.deepEqual(await groups(p), [[[A, B, C], 1]]);
    assert.deepEqual(await grades(), was, 'no score or comment changed hands');
    await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
    await p.waitForFunction(() => !(__mark.state().batch.groups || []).length);
    assert.deepEqual(await grades(), was);
    await p.keyboard.down('Control'); await p.keyboard.press('y'); await p.keyboard.up('Control');
    await p.waitForFunction(() => (__mark.state().batch.groups || []).length === 1);
    assert.deepEqual(await grades(), was);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Their own scores: a score stamped on a paper stays with the student whose paper it is', async () => {
  const p = await opened(await papers());
  // the stamps that show for a student, on any of their papers
  const stamps = k => p.evaluate(k => __mark.state().batch.students.find(s => s.key === k).files.flatMap(f => Object.values(f.marks || {}).flat()).filter(m => m.t === 'stamp' && (!m.o || m.o === k)).map(m => m.k + ' ' + m.text), k);
  try {
    await score(p, A, [4, 4, 4]); await place(p, '[data-stampscore]', 120); await place(p, '.mk-crit[data-row="0"] .cn button:not(.nm)', 220);
    await score(p, B, [2]); await open(p, A);
    const was = await stamps(A); assert.equal(was.length, 2);
    await box(p); await own(p); await pair(p, A, B); await pair(p, A, C); await save(p);
    assert.deepEqual([await stamps(A), await stamps(B), await stamps(C)], [was, [], []]);
    assert.deepEqual(await rubric(p, A, B, C), [[4, 4, 4], [2], []]);
    await undo(p); await p.waitForFunction(() => !(__mark.state().batch.groups || []).length);
    assert.deepEqual(await stamps(A), was);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Their own scores: the only typed notes, a third partner’s, are shared by all three', async () => {
  const p = await opened(await papers());
  const notes = () => p.evaluate(ks => ks.map(k => { const g = __mark.state().batch.students.find(s => s.key === k).grade; return g.tn ? g.tn.l.map(x => x.s).join(' ') : ''; }), [A, B, C]);
  try {
    await box(p); await own(p); await pair(p, A, B); await save(p);
    await score(p, A, [4]); await score(p, C, [2]);
    await p.click('[data-pmore]');
    await p.waitForFunction(() => { const it = [...document.querySelectorAll('.pop [role^="menuitem"]')].find(e => (e.querySelector('b') || e).textContent.trim() === 'Typed notes'); if (it) it.click(); return !!it; });
    await p.waitForSelector('.mk-tn .tned'); await p.click('.mk-tn .tned'); await p.keyboard.type('Cleo asked well');
    await p.waitForFunction(k => { const g = __mark.state().batch.students.find(s => s.key === k).grade; return g.tn && g.tn.l.some(x => x.s === 'Cleo asked well'); }, {}, C);
    await box(p); await own(p); await pair(p, A, C); await save(p);
    assert.deepEqual(await notes(), ['Cleo asked well', 'Cleo asked well', 'Cleo asked well']);
    assert.deepEqual(await rubric(p, A, B, C), [[4], [], [2]]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('a scored student who joins a pair with nothing scored brings the score, and one who joins an adjusted pair gets the group’s', async () => {
  const p = await opened(await papers());
  try {
    await box(p); await pair(p, A, B); await save(p);
    await score(p, C, [3, 3]); await score(p, A, [1]); await undo(p);
    await p.waitForFunction(k => !(__mark.state().batch.students.find(s => s.key === k).grade.rubric || []).length, {}, A);
    await box(p); await pair(p, A, C); await save(p);
    assert.deepEqual(await rubric(p, A, B, C), [[3, 3], [3, 3], [3, 3]]);
    await undo(p); await p.waitForFunction(() => __mark.state().batch.groups[0].k.length === 2);
    assert.deepEqual(await rubric(p, A, B, C), [[], [], [3, 3]]);
    // the pair scored 4, and Aria alone changed to 2; Cleo's score is cleared first, so the group's is the one there is
    await p.evaluate(k => { __mark.state().batch.students.find(s => s.key === k).grade = { rubric: [], comment: '' }; }, C);
    await open(p, A); await p.select('[data-grpmode]', '2'); await p.waitForFunction(() => __mark.state().batch.groups[0].own === 2);
    await score(p, B, [4, 4]); await open(p, A);
    await p.evaluate(() => [...document.querySelectorAll('[data-grpband] button, [data-grpband] [role="radio"]')].find(e => /^Just /.test(e.textContent.trim())).click());
    await score(p, A, [2]);
    await p.waitForFunction(k => __mark.state().batch.students.find(s => s.key === k).grade.adj, {}, A);
    await box(p); await pair(p, A, C); await save(p);
    assert.deepEqual(await rubric(p, A, B, C), [[2, 4], [4, 4], [4, 4]]);
    assert.deepEqual(await groups(p), [[[A, B, C], 2]]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('the same video written two ways is one video, and a copy taken off a partner stays off when a third joins', async () => {
  const p = await opened({ [A + '/Speech.url']: short(LINK), [A + '/Essay.pdf']: await makePaper({ title: 'An essay' }), [B + '/Talk.url']: short('https://youtu.be/abcdefghijk'), [B + '/Paper.pdf']: await makePaper({ title: 'A paper' }), [C + '/Work.pdf']: await makePaper({ title: 'Some work' }) });
  try {
    await box(p); await pair(p, A, B); await save(p);
    assert.deepEqual(await names(p, B), ['Essay.pdf', 'Paper.pdf', 'Talk.url']);
    await open(p, B); await menu(p, B + '/Talk.url', 'Remove');
    await p.waitForFunction(k => !__mark.state().batch.students.find(s => s.key === k).files.some(f => f.kind === 'link'), {}, B);
    await box(p); await pair(p, A, C); await save(p);
    assert.deepEqual([await names(p, B), await names(p, C)], [['Essay.pdf', 'Paper.pdf'], ['Essay.pdf', 'Speech.url', 'Work.pdf']]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Group work: a partner with a file of the same name shares the marks of the copy they were given', async () => {
  const p = await opened(await papers());
  const shared = () => p.evaluate((A, B) => { const f = k => __mark.state().batch.students.find(s => s.key === k).files, m = f(A)[0].marks; return f(B).filter(x => x.marks && x.marks === m).map(x => x.name); }, A, B);
  try {
    await open(p, A); await menu(p, A + '/Outline.pdf', 'Group work');
    await p.waitForSelector(`dialog[open] [data-grpto="${B}"]:not([disabled])`); await p.click(`dialog[open] [data-grpto="${B}"]`);
    await p.waitForFunction(() => (__mark.state().batch.groups || []).length === 1);
    assert.deepEqual(await names(p, B), ['Outline (added 2).pdf', 'Outline.pdf']);
    assert.deepEqual(await shared(), ['Outline (added 2).pdf']);
    // the switch off and on again: the same copy is used, and nobody is given a second one
    await p.waitForSelector(`dialog[open] [data-grpto="${B}"][disabled]`);
    await p.click('dialog[open] [data-grponce] [role="switch"]'); await p.waitForFunction(() => !(__mark.state().batch.groups || []).length);
    assert.ok(await p.$(`dialog[open] [data-grpto="${B}"][disabled]`), 'they have a copy already');
    await p.click('dialog[open] [data-grponce] [role="switch"]'); await p.waitForFunction(() => (__mark.state().batch.groups || []).length === 1);
    assert.deepEqual([await names(p, B), await shared()], [['Outline (added 2).pdf', 'Outline.pdf'], ['Outline (added 2).pdf']]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Add a video with a notes page: a partner who was there already gets both', async () => {
  const p = await opened(await papers());
  try {
    await box(p); await pair(p, A, B); await save(p); await open(p, A);
    // the paper is drawn again after the save, which closes a menu opened too early
    await p.waitForFunction(() => { const it = [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => /video or recording/.test(e.textContent)), b = document.querySelector('[data-addmenu]'); if (it) it.click(); else if (b && !document.querySelector('.pop')) b.click(); return !!it; }, { polling: 100 });
    await p.waitForSelector('dialog[open] input[data-vdlink]'); await p.type('dialog[open] input[data-vdlink]', LINK); await p.click('dialog[open] [data-np="lined"]');
    await p.waitForSelector('dialog[open] [data-vdadd]:not([disabled])'); await p.click('dialog[open] [data-vdadd]');
    await p.waitForSelector('dialog[open]', { hidden: true }); await p.waitForFunction(() => __mark.ready);
    assert.deepEqual(await names(p, B), ['Outline (added 2).pdf', 'Outline.pdf', 'Presentation notes.pdf', 'Presentation video.url']);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('another assignment opened while the videos go in: nothing of it is touched, and the rest goes in when the first is opened again', async () => {
  const s = seed(), p = await h.fresh(1440, s.idb || {}, s.ls);
  const setUp = async (it, vids) => {
    await p.waitForSelector(`[data-bring-for="${it}"]`); await p.click(`[data-bring-for="${it}"]`);
    await p.waitForFunction(() => { const x = [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => /presentations or videos/.test(e.textContent)); if (x) x.click(); return !!x; });
    await p.waitForSelector('dialog[open] [data-pvlink="0"]');
    if (vids) { const ks = await p.$$eval('[data-pvrow]', r => r.map(x => x.dataset.pvrow)); for (const i of [0, 2]) { await p.type(`dialog[open] [data-pvlink="${i}"]`, 'https://vimeo.com/10000' + i); await pair(p, ks[i], ks[i + 1]); } }
    await p.waitForSelector('dialog[open] [data-sngo]:not([disabled])'); await p.click('dialog[open] [data-sngo]');
  };
  const at = async id => { await p.waitForFunction(id => __mark.state().batch && __mark.state().batch.id === id && __mark.ready, {}, id); };
  try {
    await h.open(p, 'class/c1/work'); await setUp('i8');
    await p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark?.ready && __mark.state().batch, { timeout: 60000 });
    await open(p, C); await p.click('.mk-cmt'); await p.keyboard.type('A clear case'); await p.keyboard.press('Escape'); await p.evaluate(() => __mark.saved());
    const other = await p.evaluate(() => [location.hash, __mark.state().batch.id]);
    // she opens the other assignment once the first video is in: the files still to be read wait until it is the one open
    await p.evaluate(o => { const ab = Blob.prototype.arrayBuffer, away = () => window.__mine && window.__mark.state().batch?.id !== window.__mine[1];
      Blob.prototype.arrayBuffer = async function () { const B = window.__mark?.state().batch; if (B && B.name === 'Speech' && !window.__back) { await new Promise(r => setTimeout(r, 50)); while (window.__mine && !away()) await new Promise(r => setTimeout(r, 10)); } return ab.call(this); };
      const n = setInterval(() => { const B = window.__mark?.state().batch; if (B && B.name === 'Speech' && B.students.some(s => s.files.some(f => f.kind === 'link'))) { clearInterval(n); window.__mine = [location.hash, B.id]; location.hash = o; } }, 5); }, other[0]);
    await p.evaluate(() => { location.hash = '#/class/c1/work'; }); await setUp('i9', true);
    await p.waitForFunction(() => window.__mine, { timeout: 60000 }); const mine = await p.evaluate(() => window.__mine);
    await at(other[1]); await p.waitForFunction(() => [...document.querySelectorAll('.toast')].some(e => /when you open Speech again/.test(e.textContent)));
    assert.deepEqual(await p.evaluate(() => [(__mark.state().batch.groups || []).length, __mark.state().batch.students.flatMap(s => s.files).filter(f => f.kind === 'link').length, __mark.state().batch.students.map(s => s.grade.comment || '').join('')]), [0, 0, 'A clear case']);
    await p.evaluate(x => { window.__back = 1; location.hash = x; }, mine[0]); await at(mine[1]);
    await p.waitForFunction(() => (__mark.state().batch.groups || []).length === 2);
    assert.deepEqual(await p.evaluate(() => __mark.state().batch.students.slice(0, 4).map(s => s.files.filter(f => f.kind === 'link').length)), [1, 1, 1, 1]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('no room: a copy that can’t be kept is said, and saving again after one video failed doesn’t put the other in twice', async () => {
  const p = await opened(await papers());
  const said = rx => p.waitForFunction(s => [...document.querySelectorAll('.toast')].some(e => new RegExp(s).test(e.textContent)), {}, rx);
  try {
    await p.evaluate(() => { navigator.storage.estimate = async () => ({ quota: 50000, usage: 0 }); });
    const small = path.join(dir, 'small.mp4'), big = path.join(dir, 'big.mp4'); fs.writeFileSync(small, Buffer.alloc(2000, 1)); fs.writeFileSync(big, Buffer.alloc(90000, 1));
    await box(p); await pair(p, A, B);
    for (const [i, f] of [[0, small], [2, big]]) { const [c] = await Promise.all([p.waitForFileChooser(), p.click(`dialog[open] [data-pvfile="${i}"]`)]); await c.accept([f]); await p.waitForSelector(`dialog[open] [data-pvunfile="${i}"]`); }
    await p.click('dialog[open] [data-pvgo]'); await said('There isn’t room on this computer for that video');
    await p.click('dialog[open] [data-pvunfile="2"]'); await save(p);
    assert.equal((await has(p, A)).filter(x => x === 'link' || x === 'media').length, 1);
    assert.deepEqual(await groups(p), [[[A, B], 0]]);
    p.errors.length = 0;   // the video that had no room is written to the console, for the person fixing it
    await p.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (/files/.test(this.name)) throw new DOMException('full', 'QuotaExceededError'); return put.call(this, v, k); }; });
    await box(p); await p.type(row(C) + '[data-pvlink]', LINK); await save(p); await said('couldn’t keep');
  } finally { await p.ctx.close(); }
});
