// Sweep 1208, group D: bringing work in and the class page. A folder dropped on an assignment's card or on the marking screen is
// walked as the current app walks it (src/app/wiring.js entriesFromDrop); an empty folder dropped on Home is said; Find's three
// bring-in jobs open Home's pickers; the teacher's own assignment types reach the Assignments tab; Term setup's name box has room;
// the seating drag shows its chip; Add unit's suggested name is selected; an MYP gradebook has no weights line; a bad email stays
// in its box; a roster match with no assignment is named as Home names it. npm run next:browser. Every student here is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { standardFiles, zipOf, makePaper } = require('../../../test/helpers/fixtures.js');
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

let browser, srv, dir;
before(async () => { srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sweepd-')); });
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

async function page(ctx, errors, allow) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url || '') && !(allow && allow.test(m.text()))) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY);
  await p.setViewport({ width: 1440, height: 900 });
  return p;
}
// the seed with a card that has no papers yet (i9), and whatever else a test changes in the library
const seedWith = (fn = () => {}) => {
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']);
  lib.classes[0].units[0].items.push({ id: 'i9', name: 'Book review', classId: 'c1', type: 'sum', due: '2026-11-20' });
  fn(lib); seed.ls['gs.lib'] = JSON.stringify(lib); return seed;
};
// a folder on disk: { 'a/b.pdf': bytes }
const folder = (name, files) => {
  const top = path.join(dir, name); fs.mkdirSync(top, { recursive: true });
  for (const [k, v] of Object.entries(files)) { const f = path.join(top, k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, v); }
  return top;
};
// A real drop of files or folders from the computer (CDP), on the middle of the element
async function dropPaths(p, sel, paths) {
  const b = await (await p.$(sel)).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  const s = await p.target().createCDPSession(), data = { items: [], files: paths, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await s.send('Input.dispatchDragEvent', { type, x, y, data });
  await s.detach();
}
const toastSays = (p, re) => p.waitForFunction(r => [...document.querySelectorAll('[role=status], .toast')].some(e => new RegExp(r).test(e.textContent)), { timeout: 30000 }, re);
const menu = async (p, trigger, re) => {
  await p.click(trigger);
  await p.waitForFunction(re => [...document.querySelectorAll('.pop [role^="menuitem"]')].some(e => new RegExp(re).test(e.textContent)), {}, re);
  await p.evaluate(re => [...document.querySelectorAll('.pop [role^="menuitem"]')].find(e => new RegExp(re).test(e.textContent)).click(), re);
};
const marking = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready, { timeout: 60000 });
const studentsOf = p => p.evaluate(() => window.__mark.state().batch.students.filter(s => s.files.length).map(s => [s.key, s.files.map(f => f.path).sort()]).sort());

test('D1 D2: a folder dropped on an assignment card opens it for marking; folders dropped on the marking screen go to Bring in files or to the student', async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedWith());
  const papers = folder('Book review', await standardFiles());
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-item="i9"]', { timeout: 60000 });
  await dropPaths(p, '[data-item="i9"] .wn', [papers]);
  await marking(p);
  const got = await studentsOf(p);
  assert.deepEqual(got.map(s => s[0]), ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', 'Dov Madeup'], 'each student folder, the dropped folder taken off');
  assert.deepEqual(got[1][1], ['Bram Sample/Essay.pdf', 'Bram Sample/Extra notes.pdf']);
  const card = await p.evaluate(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].units[0].items.find(x => x.id === 'i9'));
  assert.equal(card.batchId, await p.evaluate(() => window.__mark.state().batch.id), 'the card is linked to the papers');

  // D2: a folder with two students' folders dropped on the paper goes to Bring in files, each with its folder path
  const late = folder('Late work', { 'Aria Testwell/Redo.pdf': await makePaper({ title: 'Redo' }), 'Cleo Fixture/Redo.pdf': await makePaper({ title: 'Redo too' }) });
  await p.waitForSelector('.mk-paper', { timeout: 60000 });
  await dropPaths(p, '.mk-paper', [late]);
  await p.waitForSelector('dialog[open] [data-bfgo]', { timeout: 30000 });
  const rows = await p.$$eval('dialog[open] .bf-path', l => l.map(e => e.textContent).sort());
  assert.deepEqual(rows, ['Aria Testwell/Redo.pdf', 'Cleo Fixture/Redo.pdf']);
  await p.click('dialog[open] [data-bfcancel]');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  // a folder holding one file, dropped on another student's name, adds that file to them
  const one = folder('Dov late', { 'Late page.pdf': await makePaper({ title: 'Late page' }) });
  const j = await p.evaluate(() => window.__mark.state().batch.students.findIndex(s => s.key === 'Dov Madeup'));
  await dropPaths(p, '[data-st="' + j + '"]', [one]);
  await p.waitForFunction(() => window.__mark.state().batch.students.find(s => s.key === 'Dov Madeup').files.some(f => f.path === 'Dov Madeup/Late page.pdf'), { timeout: 30000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('D4: an empty folder dropped on Home says nothing was found', async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedWith());
  const empty = path.join(dir, 'Nothing here'); fs.mkdirSync(empty);
  await p.goto(srv.url + 'next/#/home');
  await p.waitForSelector('[data-hbring]', { timeout: 60000 });
  await dropPaths(p, 'main', [empty]);
  await toastSays(p, 'Nothing found in what you dropped');
  assert.ok(/^#\/home/.test(await p.evaluate(() => location.hash)));
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Find's jobs (src/shell.js findRows: press('#pickFiles'), '#pickFolder', '#pickScan'): each opens its picker on Home, with or
// without a class
async function find(p, text) {
  await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control');
  await p.waitForSelector('dialog.cmd[open] input');
  await p.type('dialog.cmd[open] input', text);
  await p.waitForFunction(t => [...document.querySelectorAll('dialog.cmd[open] [role=option]')].some(o => o.textContent.trim().startsWith(t)), { timeout: 15000 }, text);
}
const run = (p, text) => p.evaluate(t => [...document.querySelectorAll('dialog.cmd[open] [role=option]')].find(o => o.textContent.trim().startsWith(t)).click(), text);
// Papers on no assignment ask which of the class's they are for (mark/arrive-box.jsx): none yet
const noAsg = async p => { await p.waitForSelector('[data-arcard]', { timeout: 30000 }); await p.select('[data-arcard]', ''); await p.click('[data-argo]'); };
test("D3: Find's Open student work, Open a folder of papers and Split a scan open their pickers on Home, with or without a class", async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedWith());
  const zip = path.join(dir, 'Find work.zip'); fs.writeFileSync(zip, zipOf(await standardFiles()));
  const scan = path.join(dir, 'Scan.pdf'); fs.writeFileSync(scan, await makePaper({ title: 'Everyone', pages: 2 }));
  await p.goto(srv.url + 'next/#/class/c1/grades'); await p.waitForSelector('[data-shell-nav]', { timeout: 60000 });
  await find(p, 'Open student work');
  const [c1] = await Promise.all([p.waitForFileChooser({ timeout: 20000 }), run(p, 'Open student work')]);
  assert.equal(await p.evaluate(() => location.hash), '#/home');
  assert.ok(c1.isMultiple(), 'the files picker');
  await c1.accept([zip]);
  await noAsg(p);
  await marking(p);
  assert.equal((await studentsOf(p)).length, 4);
  await find(p, 'Split a scan');
  const [c2] = await Promise.all([p.waitForFileChooser({ timeout: 20000 }), run(p, 'Split a scan')]);
  assert.ok(!c2.isMultiple(), 'one scan');
  await c2.accept([scan]);
  await p.waitForSelector('.mk-split', { timeout: 60000 });
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 30000 });
  // no class at all: still Home's folder picker, never a class address that isn't there
  const q = await page(ctx, errors);
  await q.goto(srv.url + 'blank');
  await plant(q, { ls: { 'gs.lib': JSON.stringify({ classes: [], loose: { id: '', units: [] } }) }, idb: {} });
  await q.goto(srv.url + 'next/#/todo'); await q.waitForSelector('[data-shell-nav]', { timeout: 60000 });
  await find(q, 'Open a folder of papers');
  const [c3] = await Promise.all([q.waitForFileChooser({ timeout: 20000 }), run(q, 'Open a folder of papers')]);
  assert.equal(await q.evaluate(() => location.hash), '#/home');
  assert.equal(await q.$eval('[data-hbring-in="folder"]', i => i.webkitdirectory), true);
  await c3.cancel();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("D5: the teacher's own assignment types are offered in New assignment and shown on their cards", async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank');
  await plant(p, seedWith(l => { l.book.cats = [{ id: 'sum' }, { id: 'ic' }, { id: 'fm' }, { id: 'lab', name: 'Lab report' }]; l.classes[0].units[0].items.find(x => x.id === 'i9').type = 'lab'; }));
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-item="i9"]', { timeout: 60000 });
  assert.match(await p.$eval('[data-item="i9"] .wn small', e => e.textContent), /Lab report/);
  await p.click('[data-newasg]');
  await p.waitForSelector('dialog[open] [role=radiogroup], dialog[open] .seg', { timeout: 30000 });
  const opts = await p.$$eval('dialog[open] button, dialog[open] label', l => l.map(e => e.textContent.trim()));
  assert.ok(opts.includes('Lab report'), opts.join(' | '));
  const before = await p.evaluate(() => localStorage.getItem('gs.lib'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.lib')), before, 'nothing saved by opening and closing it');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("D6 D9: Term setup's term names have room at 1440 wide, and an MYP class's gradebook has no weights line", async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedWith(l => { l.classes[1].way = 'myp'; }));
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('[data-book-more]', { timeout: 60000 });
  await menu(p, '[data-book-more]', 'Term setup');
  await p.waitForSelector('dialog[open] [data-term-row="0"] [data-tf="name"]');
  const w = await p.$eval('dialog[open] [data-term-row="0"] [data-tf="name"]', e => e.getBoundingClientRect().width);
  assert.ok(w >= 140, 'the term name box is ' + w + 'px wide');
  await p.keyboard.press('Escape');
  await p.goto(srv.url + 'next/#/class/c2/grades');
  await p.waitForSelector('[data-book-sum]', { timeout: 60000 });
  assert.doesNotMatch(await p.$eval('[data-book-sum]', e => e.textContent), /weighted/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('D7: dragging a student on the seating chart shows the chip under the pointer, inside the sheet', async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedWith());
  await p.goto(srv.url + 'next/#/class/c1/people/seating');
  await p.waitForSelector('dialog[open] [data-seat-room="pairs"]', { timeout: 60000 });
  await p.click('[data-seat-room="pairs"]');
  await p.waitForSelector('dialog[open] .seatchip[data-n]', { timeout: 30000 });
  const b = await (await p.$('dialog[open] .seatchip[data-n]')).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 20, y + 20); await p.mouse.move(x + 60, y + 40);
  const g = await p.evaluate(() => { const e = document.querySelector('.seatghost'); if (!e) return null; const r = e.getBoundingClientRect(); return { inSheet: !!e.closest('dialog[open]'), cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; });
  assert.ok(g, 'a chip while dragging');
  assert.ok(g.inSheet, 'drawn inside the sheet, over the page');
  assert.ok(Math.abs(g.cx - (x + 60)) < 3 && Math.abs(g.cy - (y + 40)) < 3, 'under the pointer: ' + JSON.stringify(g));
  await p.mouse.up();
  await p.waitForFunction(() => !document.querySelector('.seatghost'));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("D8 D10: Add unit's suggested name is selected, so typing replaces it; a bad email stays in its box, marked", async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedWith());
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-addunit]', { timeout: 60000 });
  await p.click('[data-addunit]');
  await p.waitForSelector('dialog[open] [data-uname]');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('[data-uname]'));
  await p.keyboard.type('Drama');
  assert.equal(await p.$eval('[data-uname]', e => e.value), 'Drama');
  await p.click('[data-uok]');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.some(u => u.name === 'Drama'), { timeout: 30000 });

  await p.goto(srv.url + 'next/#/class/c1/people');
  await p.waitForSelector('[data-roster-menu]', { timeout: 60000 });
  await menu(p, '[data-roster-menu]', '^Fill in details');
  const who = 'Bram Sample', box = `dialog[open] [data-fill="email"][data-fill-who="${who}"]`;
  await p.waitForSelector(box);
  await p.type(box, 'bram.sample'); await p.keyboard.press('Tab');
  await toastSays(p, '.');
  assert.equal(await p.$eval(box, e => e.value), 'bram.sample', 'what she typed is kept');
  assert.equal(await p.$eval(box, e => e.getAttribute('aria-invalid')), 'true');
  // put right, it saves and is no longer marked
  await p.click(box, { clickCount: 3 }); await p.keyboard.type('bram@example.com'); await p.keyboard.press('Tab');
  await p.waitForFunction(w => ((JSON.parse(localStorage.getItem('gs.lib')).classes[0].info || {})[w] || {}).email === 'bram@example.com' || JSON.stringify(JSON.parse(localStorage.getItem('gs.lib')).classes[0]).includes('bram@example.com'), { timeout: 30000 }, who);
  await p.waitForFunction(s => document.querySelector(s).getAttribute('aria-invalid') !== 'true', {}, box);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('D11: files matched to a roster with no assignment are named as Home names them', async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedWith());
  const f = path.join(dir, 'Aria Testwell speech.pdf'); fs.writeFileSync(f, await makePaper({ title: 'Speech' }));
  await p.goto(srv.url + 'next/#/class/c1/work/match');
  await p.waitForSelector('dialog[open] [data-fof="match"]', { timeout: 60000 });
  const [ch] = await Promise.all([p.waitForFileChooser(), p.click('dialog[open] [data-pf]')]);
  await ch.accept([f]);
  await p.waitForSelector('[data-mrgo]:not([disabled])', { timeout: 30000 });
  await p.click('[data-mrgo]');
  await noAsg(p);
  await marking(p);
  assert.equal(await p.evaluate(() => window.__mark.state().batch.name), 'Your download');
  assert.deepEqual(errors, []);
  await ctx.close();
});
