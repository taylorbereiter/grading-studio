// Quick with a full year of work: the gradebook and Home read each download's saved work once and no more until a save changes it,
// with every number the same as reading it all again; photos are checked a few at once and only the first time; and while papers open,
// the marking screen says which assignment it is and how far it has got. Made-up classes and papers only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');

const ROOT = path.join(__dirname, '..', '..', '..'), onDisk = require('./site-path');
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

let browser, srv, dir;
before(async () => { srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-speed-')); });
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

/* four classes with a year of every kind of column: papers scored by rubric and by points, marked or not, late, missing, excused,
   retakes, extra credit, left out, a grade read off the paper, two copies of one download's work, an older copy, typed scores */
const NAMES = ['Ada', 'Bea', 'Cal', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jon', 'Kim', 'Lou', 'Mia', 'Ned', 'Ola', 'Pip', 'Quin', 'Ria', 'Sol', 'Tess'].map(n => n + ' Madeup');
function bigSeed() {
  let r = 11; const rnd = n => (r = (r * 16807) % 2147483647) % n;
  const ink = k => ({ [k + '/Essay.pdf']: { 0: Array.from({ length: 5 }, (_, i) => ({ t: 'pen', w: 1.4, color: '#b21e27', pts: Array.from({ length: 30 }, (_, j) => [60 + j * 3, 100 + i * 40 + (j % 5)]) })) } });
  const RUB = { mode: 'rubric', criteria: ['Ideas', 'Organization', 'Language'] }, ls = {}, work = [], meta = [];
  const cls = c => {
    const units = [0, 1, 2, 3].map(u => ({ id: c + 'u' + u, name: 'Unit ' + (u + 1), items: [] }));
    for (let i = 0; i < 24; i++) {
      const due = new Date(Date.UTC(2026, 7, 24) + i * 6 * 864e5).toISOString().slice(0, 10), it = { id: c + 'i' + i, name: 'Task ' + (i + 1), classId: c, type: ['sum', 'ic', 'fm', 'ic', 'sum', 'xc'][i % 6], due };
      if (i % 6 === 5) it.typed = { max: null, s: Object.fromEntries(NAMES.filter(() => !rnd(3)).map(n => [n, { v: 1 + rnd(3) }])) };
      else if (i % 3 === 1) it.typed = { max: 20, s: Object.fromEntries(NAMES.map(n => [n, !rnd(9) ? { v: null, st: 'missing' } : !rnd(9) ? { v: 9, tries: [5] } : { v: rnd(41) / 2 }])) };
      else {
        const id = 'gs.b.' + c + i, pts = i % 2, t = Date.UTC(2026, 8, 1) + i * 3e8 + c.charCodeAt(1);
        const s = {}, read = {};
        for (const n of NAMES) {
          if (!rnd(12)) continue;   // no paper in it
          const g = pts ? { rubric: [], points: String(rnd(41) / 2), comment: '' } : { rubric: [0, 1, 2].map(() => (rnd(15) ? 1 + rnd(7) / 2 : null)), points: '', comment: rnd(2) ? 'You make a clear claim.' : '' };
          if (!rnd(10)) g.status = ['missing', 'excused', 'late'][rnd(3)]; if (!rnd(14)) g.outAvg = true; if (!rnd(14)) g.xc = 2; if (!rnd(9)) g.fb = true;
          if (!rnd(9)) { g.rubric = []; g.points = ''; }   // marked, not scored yet
          s[n] = { f: rnd(4) ? ink(n) : {}, h: {}, g };
          if (!rnd(10)) { read[n] = { total: rnd(20), max: 20 }; }
        }
        const w = { t, cls: c, setup: pts ? { mode: 'points', outOf: 20 } : RUB, s, ...(Object.keys(read).length ? { read } : {}) };
        it.batchId = id; it.setup = w.setup; work.push([id, w]); meta.push([id, { id, name: it.name, n: 20, scored: 20, marked: 0, fb: 0, t, asg: it.id }]);
        if (i === 6) { const q = structuredClone(w); q.t += 5; Object.values(q.s)[0].g.points = '3'; ls[id] = JSON.stringify(q); }   // the quick copy is the newer one
        if (i === 8) { const q = structuredClone(w); q.t -= 5; Object.values(q.s)[0].g.comment = 'old'; ls[id] = JSON.stringify(q); }   // and here the older
      }
      units[i / 6 | 0].items.push(it);
    }
    // two downloads on no card: one belongs to the class, one was opened again since
    for (const k of ['x', 'y']) { const id = 'gs.b.' + c + k, w = { t: Date.UTC(2026, 9, 1), cls: c, setup: { mode: 'points', outOf: 20 }, s: Object.fromEntries(NAMES.map(n => [n, { f: {}, h: {}, g: { rubric: [], points: String(rnd(20)), comment: '' } }])) }; work.push([id, w]); meta.push([id, { id, name: 'Loose ' + k, n: 20, scored: 20, marked: 0, fb: 0, t: w.t, ...(k === 'y' ? { newer: 'gs.b.' + c + 'x' } : {}) }]); }
    return { id: c, name: 'Class ' + c, names: NAMES, units };
  };
  const lib = { classes: ['c1', 'c2', 'c3', 'c4'].map(cls), loose: { id: '', units: [] }, units: [], seed2627: true, book: { w: { sum: 60, ic: 40, fm: 0 }, terms: [{ id: 't1', name: 'Term 1', start: '2026-08-10', end: '2026-11-30' }, { id: 't2', name: 'Term 2', start: '2026-12-01', end: '2027-06-30' }] } };
  ls['gs.lib'] = JSON.stringify(lib);
  return { n: work.length, seed: { ls, idb: { 'grading-studio-keep': { version: 2, stores: { papers: [], work, edits: [], meta } } } } };
}
// Every read of saved work the page makes, counted; and what a test can switch on before the app loads.
const COUNT = () => {
  window.READS = 0;
  for (const m of ['get', 'getAll', 'openCursor']) { const f = IDBObjectStore.prototype[m]; IDBObjectStore.prototype[m] = function (...a) { if (this.name === 'work') { window.READS++; if (localStorage.getItem('test.fail')) throw new Error('made to fail'); } return f.apply(this, a); }; }
};
async function newPage(ctx, errors, more) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY); if (more) await p.evaluateOnNewDocument(more); await p.setViewport({ width: 1440, height: 900 });
  return p;
}
async function open(hash, sel, seed, more) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await newPage(ctx, errors, more);
  await p.goto(srv.url + 'blank'); await plant(p, seed);
  await p.goto(srv.url + 'next/#/' + hash); await p.waitForSelector(sel, { timeout: 60000 });
  return { p, ctx, errors };
}
// Every cell, column and grade of every class and term: from the shared rows, and from all the saved work read again by the
// current app's own lines (engines/gbook.js bkLoad on its own). Also: working it out changes nothing in the shared rows.
const books = p => p.evaluate(async () => {
  const { readBook, B } = window.__class, lib = JSON.parse(localStorage.getItem('gs.lib'));
  const say = cols => lib.classes.map(c => {
    B.bkUse({ cls: c.id }); const all = B.bkClassCols(c, cols), conf = B.bkConf();
    return { c: c.id, cols: all.map(({ key, name, type, due, term, termId, cells }) => ({ key, name, type, due, term, termId, cells: [...cells] })),
      grades: ['', 't1', 't2'].map(t => c.names.map(n => B.bkGrade(n, t ? all.filter(x => x.termId === t) : all, conf))), owes: B.misByStu(c, all).map(s => [s.n, s.cols.map(x => x.key)]) };
  });
  const a = await readBook(), one = JSON.stringify(say(a.cols)), held = JSON.stringify(a.cols), again = JSON.stringify(say((await readBook()).cols));
  return { one, again, fresh: JSON.stringify(say(await B.bkLoad())), kept: held === JSON.stringify(a.cols) };
});

test('the gradebook reads each download once, typing scores reads none of them again, and every number is the same as reading it all', async () => {
  const { n, seed } = bigSeed(), { p, ctx, errors } = await open('class/c1/grades', 'td[data-cell="c1i1"]', seed, COUNT);
  await p.waitForFunction(() => window.__class); await new Promise(r => setTimeout(r, 1500));
  const opening = await p.evaluate(() => window.READS);
  assert.ok(opening <= n, 'opening read ' + opening + ' of ' + n + ' downloads');
  const was = await books(p);
  assert.ok(JSON.parse(was.fresh).every(c => c.cols.length > 20 && c.grades[0].filter(g => g.grade != null).length > 15), 'a full book to compare');
  assert.equal(was.one, was.fresh); assert.equal(was.again, was.fresh); assert.ok(was.kept, 'the shared rows are as they were');
  await p.click('td[data-cell="c1i1"][data-bkn="Bea Madeup"]'); await new Promise(r => setTimeout(r, 300));
  await p.evaluate(() => { window.READS = 0; });
  for (const v of ['20', '3', '17']) { await p.keyboard.type(v); await p.keyboard.press('Enter'); await new Promise(r => setTimeout(r, 250)); }
  await p.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('gs.lib')).classes[0].units[0].items[1].typed.s; return ['Bea', 'Cal', 'Dee'].map(k => s[k + ' Madeup'].v).join() === '20,3,17'; }, { timeout: 10000 });
  await new Promise(r => setTimeout(r, 800));
  assert.equal(await p.evaluate(() => window.READS), 0, 'no saved work was read again for three typed scores');
  const now = await books(p);
  assert.notEqual(now.fresh, was.fresh); assert.equal(now.one, now.fresh);
  // another tab of the class has it at once, and Home counts from the same rows
  await p.evaluate(() => { window.READS = 0; location.hash = '#/home'; }); await p.waitForSelector('.home', { timeout: 30000 }); await new Promise(r => setTimeout(r, 1500));
  assert.ok(await p.evaluate(() => window.READS) <= 1, 'Home reads no more than the one it shows as last handed back');
  assert.deepEqual(errors, []); await ctx.close();
});

test('a score saved in another window shows in the open gradebook, and only that download is read again', async () => {
  const { p, ctx, errors } = await open('class/c1/grades', 'td[data-cell="c1i3"]', bigSeed().seed, COUNT);
  const cell = 'tr[data-stu="0"] td[data-cell="c1i3"]'; await new Promise(r => setTimeout(r, 1000));
  await p.evaluate(() => { window.READS = 0; });
  const p2 = await newPage(ctx, errors); await p2.goto(srv.url + 'blank');
  await p2.evaluate(() => new Promise((res, rej) => {   // as a window that has just marked it leaves things (next/src/shared/tabs.js)
    const o = indexedDB.open('grading-studio-keep'); o.onerror = () => rej(o.error);
    o.onsuccess = () => { const t = o.result.transaction('work', 'readwrite'), s = t.objectStore('work'); s.get('gs.b.c13').onsuccess = e => { const d = e.target.result; d.t += 1000; d.s['Ada Madeup'] = { f: {}, h: {}, g: { rubric: [], points: '13', comment: '' } }; s.put(d, 'gs.b.c13'); }; t.oncomplete = () => { o.result.close(); localStorage.setItem('gsc.saved.gs.b.c13', 'other:' + Date.now() + ':full'); res(); }; };
  }));
  // The gradebook is behind the other window now. Chrome stops drawing a hidden page, and a wait that looks once a frame never looks again
  // when the score comes after the last frame, so this one looks by the clock.
  await p.waitForFunction(s => /^65/.test(document.querySelector(s).textContent), { timeout: 10000, polling: 100 }, cell);
  assert.equal(await p.evaluate(() => window.READS), 1);
  const b = await books(p); assert.equal(b.one, b.fresh);
  assert.deepEqual(errors, []); await ctx.close();
});

test('saved work that cannot be read says so, and is never a gradebook without it', async () => {
  const { p, ctx } = await open('class/c1/grades', '.empty', { ...bigSeed().seed, ls: { ...bigSeed().seed.ls, 'test.fail': '1' } }, COUNT);
  assert.equal(await p.$('td[data-cell]'), null);
  await p.evaluate(() => { localStorage.removeItem('test.fail'); location.hash = '#/class/c1/todo'; });
  await p.waitForFunction(() => !document.querySelector('.empty') || !/read/i.test(document.querySelector('.empty').textContent), { timeout: 15000 });
  await p.evaluate(() => { location.hash = '#/class/c1/grades'; }); await p.waitForSelector('td[data-cell]', { timeout: 15000 });
  await ctx.close();
});

/* ---------- opening papers ---------- */
const PHOTO = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'intake', 'photo.jpg'));
const shot = n => new Uint8Array(Buffer.concat([PHOTO, Buffer.from('photo ' + n)]));   // each its own file: what comes after the picture's end is not looked at
const WHO = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', 'Dov Madeup', 'Esme Placeholder', 'Finn Example'];
// Whole pictures being checked: how many in all and at once, each made to take a moment. And everything the waiting page says.
const WATCH = () => {
  window.PICS = { all: 0, now: 0, most: 0 }; window.SAID = [];
  const f = window.createImageBitmap;
  window.createImageBitmap = async (...a) => {
    if (!(a[0] instanceof Blob) || a.length > 1) return f.apply(window, a);
    const P = window.PICS; P.all++; P.most = Math.max(P.most, ++P.now);
    try { await new Promise(r => setTimeout(r, 120)); return await f.apply(window, a); } finally { P.now--; }
  };
  new MutationObserver(() => {
    const w = document.querySelector('[data-mkwait]'); if (!w) return;
    const b = w.querySelector('p').getBoundingClientRect(), bar = w.querySelector('[role=progressbar]');
    const s = { text: w.querySelector('p').textContent, title: document.querySelector('.mk-title').textContent, now: bar.getAttribute('aria-valuenow'), seen: b.width > 60 && b.height > 10 && b.top > 100 && b.bottom < innerHeight && bar.getBoundingClientRect().width > 100 };
    if (JSON.stringify(s) !== JSON.stringify(window.SAID.at(-1))) window.SAID.push(s);
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
};
const opened = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 });
const papers = p => p.evaluate(() => window.__mark.state().batch.students.map(s => [s.key, s.files.map(f => [f.path, f.kind, f.hurt])]));

test('a class of photos: the order is kept, a few are checked at once, and opening them again checks none; the screen says what it is doing', async () => {
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']);
  lib.classes[0].units[0].items.push({ id: 'i9', name: 'Book review', classId: 'c1', type: 'sum', due: '2026-11-20', setup: { mode: 'rubric', criteria: ['Ideas', 'Organization', 'Language'] } }); seed.ls['gs.lib'] = JSON.stringify(lib);
  const files = {}, want = []; let n = 0;
  for (const w of WHO) { const own = []; for (const f of ['Page 1.jpg', 'Page 2.jpg', 'Page 10.jpg']) { files[w + '/' + f] = shot(n++); own.push([w + '/' + f, 'img', false]); } want.push([w, own]); }
  files[WHO[1] + '/Page 2.jpg'] = shot(99).slice(0, PHOTO.length >> 1); want[1][1][1] = [WHO[1] + '/Page 2.jpg', 'other', true];   // cut off in the middle
  files[WHO[2] + '/Notes.pdf'] = await makePaper({ title: 'Notes' }); want[2][1].unshift([WHO[2] + '/Notes.pdf', 'pdf', false]);
  const zip = path.join(dir, 'Book review.zip'); fs.writeFileSync(zip, zipOf(files));
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring-for="i9"]', seed, WATCH);
  await p.click('[data-bring-for="i9"]'); await p.waitForSelector('.pop [role="menuitem"]');
  const [ch] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]); await ch.accept([zip]); await opened(p);
  assert.deepEqual(await papers(p), want);
  let pics = await p.evaluate(() => window.PICS);
  assert.ok(pics.most > 1 && pics.most <= 6, 'at once: ' + pics.most); assert.ok(pics.all >= 18 && pics.all <= 19 + 1, 'checked: ' + pics.all);
  const id = await p.evaluate(() => window.__mark.state().batch.id);
  // a score given here is in the gradebook, which had read this class before
  await p.evaluate(() => { location.hash = '#/class/c1/grades'; }); await p.waitForSelector('td[data-cell="i1"]', { timeout: 20000 });
  assert.equal(await p.$('td[data-cell="i9"]'), null, 'nothing scored in it yet');
  await p.evaluate(id => { window.PICS.all = 0; location.hash = '#/mark/' + encodeURIComponent(id); }, id); await opened(p);
  assert.deepEqual(await papers(p), want);
  assert.equal((await p.evaluate(() => window.PICS)).all, 1, 'only the damaged one is looked at again');
  await p.click('.mk-paper'); for (const k of '444') await p.keyboard.press(k);
  await p.waitForFunction(() => window.__mark.state().batch.students[0].grade.rubric.filter(v => v != null).length === 3, { timeout: 10000 });
  await p.evaluate(() => { location.hash = '#/class/c1/grades'; });
  await p.waitForFunction(() => /^100/.test(document.querySelector('td[data-cell="i9"]')?.textContent || ''), { timeout: 20000 });
  // after a refresh they are checked again, and the screen says which assignment and how far all the way
  await p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, id); await opened(p); await p.reload(); await opened(p);
  const said = await p.evaluate(() => window.SAID);
  assert.ok(said.length > 3, JSON.stringify(said)); assert.ok(said.every(s => s.seen), 'in sight: ' + JSON.stringify(said));
  assert.ok(said.every(s => /Grade 9 English/.test(s.title) && /Book review/.test(s.title)), 'named from the first moment: ' + JSON.stringify(said));
  assert.equal(said[0].text, 'Opening the papers…');
  const count = said.filter(s => s.now != null).map(s => +s.now); assert.deepEqual(count, [...count].sort((a, b) => a - b)); assert.ok(count.length >= 2);
  for (const s of said) if (s.now != null) assert.equal(s.text, 'Opening the papers: ' + s.now + ' of 6');
  assert.deepEqual(await papers(p), want);
  // a download no card points at any more is named from its own line
  await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('gs.lib')); for (const u of l.classes[0].units) u.items = u.items.filter(i => i.id !== 'i9'); localStorage.setItem('gs.lib', JSON.stringify(l)); });
  await p.reload(); await opened(p);
  assert.match((await p.evaluate(() => window.SAID)).at(-1).title, /Book review/);
  assert.deepEqual(errors, []); await ctx.close();
});
