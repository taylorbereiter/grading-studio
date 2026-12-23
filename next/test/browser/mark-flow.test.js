// Marking a stack without losing a score or a comment: what Enter and the number keys do after the mouse, a comment still open when she
// leaves, the points box, and papers opened from an assignment card. Real clicks and key presses, on made-up classes and papers only.
const { test, before, after } = require('node:test');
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


const NAMES = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture'];
const RUB = { mode: 'rubric', criteria: ['Ideas', 'Voice', 'Mechanics'], top: 4, half: true, outOf: 12 };
let browser, srv, dir, zip;
before(async () => {
  srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mark-flow-'));
  zip = path.join(dir, 'Book essay.zip');
  fs.writeFileSync(zip, zipOf(Object.fromEntries(await Promise.all(NAMES.map(async n => [n + '/essay.pdf', await makePaper({ title: 'Essay ' + NAMES.indexOf(n) })])))));
});
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

async function newPage(ctx, errors, size = { width: 1440, height: 900 }) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY); await p.setViewport(size);
  return p;
}
const opened = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read && document.querySelector('[data-pmore]') && document.querySelector('.mk-tools'), { timeout: 60000 });
// the papers brought in from the class page, on an assignment's card with its own setup
async function papers(setup, size) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await newPage(ctx, errors, size);
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']), c = lib.classes[0];
  c.names = NAMES; c.info = {}; c.units[0].items.push({ id: 'z1', name: 'Book essay', type: 'sum', due: '2026-10-27', classId: 'c1', setup });
  seed.ls['gs.lib'] = JSON.stringify(lib);
  await p.goto(srv.url + 'blank'); await plant(p, seed);
  await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="z1"]', { timeout: 60000 });
  await p.click('[data-bring-for="z1"]'); await p.waitForSelector('.pop [role=menuitem]');
  const [ch] = await Promise.all([p.waitForFileChooser(), p.evaluate(() => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => e.textContent.startsWith('Files or a ZIP')).click())]);
  await ch.accept([zip]); await opened(p);
  return { p, ctx, errors, hash: await p.evaluate(() => location.hash) };
}
async function run(setup, f, size) {
  const o = await papers(setup, size);
  try { await f(o.p, o); assert.deepEqual(o.errors, []); } finally { await o.ctx.close(); }
}
const frame = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r))));
const now = p => p.evaluate(() => { const s = window.__mark.state(), g = s.batch.students.map(x => x.grade); return { cur: s.cur, rubric: g.map(x => (x.rubric || []).slice()), points: g.map(x => x.points), status: g.map(x => x.status || ''), marks: s.pages.flatMap(q => q.marks().map(m => m.text || m.t)) }; });
const middle = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
const click = async (p, sel, count = 1) => { await p.waitForSelector(sel); await p.$eval(sel, e => e.scrollIntoView({ block: 'nearest' })); await frame(p); const [x, y] = await middle(p, sel); await p.mouse.click(x, y, { count }); await frame(p); };
const press = async (p, ...keys) => { for (const k of keys) { await p.keyboard.press(k); await frame(p); } };
const on = (p, i) => p.waitForFunction(i => window.__mark.state().cur === i && window.__mark.ready, { timeout: 15000 }, i);
const score = (row, v) => '.mk-crit[data-row="' + row + '"] .sticks [data-v="' + v + '"]';
const says = (p, s) => p.waitForFunction(s => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(s)), { timeout: 8000 }, s);
const paperAt = async (p, x, y) => { const r = await p.$eval('canvas[data-page]', e => { const b = e.getBoundingClientRect(); return [b.x, b.y]; }); await p.mouse.click(r[0] + x, r[1] + y); await frame(p); };
const comment = async (p, y, text) => { await click(p, '[data-tool="note"]'); await paperAt(p, 150, y); await p.waitForSelector('.mk-paper .pop textarea'); await p.keyboard.type(text); };
const notes = p => p.evaluate(() => window.__mark.state().pages.flatMap(q => q.marks().filter(m => m.t === 'note' || m.t === 'text').map(m => m.text)).sort());

test('a comment still open on the paper is kept by the close button and by Back', () => run(RUB, async (p, { hash }) => {
  await comment(p, 200, 'Kept by the close button');
  await click(p, '.mk-top [aria-label="Close marking"]');
  await p.waitForFunction(() => !/^#\/mark/.test(location.hash));
  await p.evaluate(h => { location.hash = h; }, hash); await opened(p);
  assert.deepEqual(await notes(p), ['Kept by the close button']);
  await comment(p, 330, 'Kept by Back');
  await p.goBack(); await p.waitForFunction(() => !/^#\/mark/.test(location.hash));
  await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/' + hash); await opened(p);
  assert.deepEqual(await notes(p), ['Kept by Back', 'Kept by the close button']);
  // a comment opened again and changed, then left by the class name in the top bar
  await click(p, '[data-tool="select"]');
  const at = await p.evaluate(() => { const g = window.__mark.state().pages[0], b = g.boxes.find(x => x.n.text === 'Kept by Back'), r = g.canvas.getBoundingClientRect(); return [r.x + (b.x + b.w / 2) * g.s, r.y + (b.y + b.h / 2) * g.s]; });
  await p.mouse.click(...at); await p.waitForSelector('.mk-paper .pop textarea');
  await p.keyboard.press('End'); await p.keyboard.type(', and more');
  await click(p, '.mk-title a'); await p.waitForFunction(() => location.hash === '#/class/c1/work');
  await p.evaluate(h => { location.hash = h; }, hash); await opened(p);
  assert.deepEqual(await notes(p), ['Kept by Back, and more', 'Kept by the close button']);
}));

test('a half-typed comment or text box survives the app being dropped in the background, and stays open for when she comes back', () => run(RUB, async (p, { ctx, errors, hash }) => {
  const away = () => p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  const back = () => p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  const kept = async () => { const q = await newPage(ctx, errors); await q.goto(srv.url + 'next/' + hash); await opened(q); const l = await notes(q); await q.close(); await p.bringToFront(); return l; };
  await comment(p, 200, 'Half typed');
  await away();
  assert.equal(await p.$eval('.mk-paper .pop textarea', e => e.value), 'Half typed', 'the box is still open');
  assert.deepEqual((await now(p)).marks, [], 'and nothing is put on the paper by it');
  await back(); await p.waitForFunction(() => document.querySelector('[data-save]').dataset.save === 'saved');
  // Escape keeps words just typed, as in a text box, and Undo takes them back out, in what is saved too
  await p.$eval('.mk-paper .pop textarea', e => e.focus()); await press(p, 'Escape');
  assert.equal(await p.$('.mk-paper .pop'), null);
  await p.evaluate(() => window.__mark.saved());
  assert.deepEqual(await kept(), ['Half typed']);
  await click(p, '[data-undo]'); await p.evaluate(() => window.__mark.saved());
  assert.deepEqual(await kept(), []);
  // one left open, and a text box, when the app is dropped without a word
  await comment(p, 200, 'Typed on the bus'); await press(p, 'Enter');
  await click(p, '[data-tool="text"]'); await paperAt(p, 150, 420); await p.waitForSelector('textarea.ed'); await p.keyboard.type('Boxed');
  await away(); await back();
  assert.ok(await p.$('textarea.ed'), 'the text box is still open');
  await comment(p, 330, 'Then the phone rang');
  await away();
  // gone without a word: nothing in the app hears that the page is closing
  await p.evaluate(() => { for (const e of ['pagehide', 'beforeunload', 'visibilitychange', 'freeze', 'blur']) window.addEventListener(e, x => x.stopImmediatePropagation(), true); });
  await p.close();
  const q = await newPage(ctx, errors); await q.goto(srv.url + 'next/' + hash); await opened(q);
  assert.deepEqual(await notes(q), ['Boxed', 'Then the phone rang', 'Typed on the bus']);
}));

test('Enter goes to the next paper after the mouse: scores, a status, a saved comment, a tool, a colour, zoom, Undo, a tab and a student; a button reached with Tab still answers Enter', () => run(RUB, async p => {
  // the papers have just come in: the keyboard is on the heading
  await press(p, '3', '3', '3', 'Enter'); await on(p, 1);
  await click(p, '[data-st="0"]'); await on(p, 0); await press(p, 'Enter'); await on(p, 1);
  // clicked scores stay
  await click(p, score(0, 3)); await click(p, score(1, 2.5)); await click(p, score(2, 2.5)); await press(p, 'Enter'); await on(p, 2);
  assert.deepEqual((await now(p)).rubric.slice(0, 2), [[3, 3, 3], [3, 2.5, 2.5]]);
  const nothing = async what => { await press(p, 'Enter'); await on(p, 2); assert.equal(await p.evaluate(() => document.activeElement === document.body || document.activeElement.matches('.mk-title,.mk-paper')), true, what + ' gave the keyboard back'); };
  await click(p, '[data-status="late"]'); await nothing('Late'); assert.equal((await now(p)).status[2], 'late');
  await p.evaluate(() => { localStorage.setItem('gs.bank', JSON.stringify(['Clear and careful.', 'Look again.'])); dispatchEvent(new StorageEvent('storage', { key: 'gs.bank' })); });
  const said = () => p.$eval('.mk-cmt', e => e.value);
  await click(p, '[data-cbank]'); await nothing('a saved comment'); assert.equal(await said(), 'Clear and careful.');
  await click(p, '[data-cbmore]'); await click(p, '.mk-cbm [role=menuitem][title="Look again."]'); await nothing('one from the list'); assert.equal(await said(), 'Clear and careful. Look again.');
  const z = () => p.$eval('[data-zoom0]', e => e.textContent), z0 = await z();
  await click(p, '.mk-zoom [aria-label="Zoom in"]'); const z1 = await z(); assert.notEqual(z1, z0); await nothing('Zoom in'); assert.equal(await z(), z1);
  await click(p, '[data-tool="check"]'); await click(p, '[data-sw="green"]'); await paperAt(p, 200, 240); await paperAt(p, 260, 240); await nothing('a colour');
  assert.equal((await now(p)).marks.length, 2);
  await click(p, '[data-undo]'); await nothing('Undo'); assert.equal((await now(p)).marks.length, 1, 'Enter did not undo a second mark');
  await click(p, '[data-setupopen]'); await p.waitForSelector('.pop [role=menuitem]'); await press(p, 'Escape');
  assert.equal(await p.evaluate(() => document.activeElement.matches('[data-setupopen]')), true, 'a menu closed with Escape leaves the keyboard on its button');
  await paperAt(p, 320, 240); await nothing('a click on the paper');
  // away to Grades and back by the tabs, then Enter goes on
  await click(p, '#tab-grades'); await p.waitForSelector('.mk-grades', { timeout: 60000 }); await click(p, '#tab-mark'); await on(p, 2);
  await click(p, '[data-st="0"]'); await on(p, 0); await click(p, '#tab-insights'); await p.waitForSelector('.mk-ins', { timeout: 60000 }); await click(p, '#tab-mark'); await on(p, 0);
  await press(p, 'Enter'); await on(p, 2);
  // the arrow keys move the mark she picked, not along the toolbar
  await click(p, '[data-tool="select"]'); await paperAt(p, 200, 240);
  const y = () => p.evaluate(() => window.__mark.state().pages[0].marks()[0].y), y0 = await y();
  await press(p, 'ArrowDown'); assert.ok(await y() > y0, 'the mark moved'); await press(p, 'Escape');
  // from the keyboard nothing changes: the button keeps the focus and Enter presses it
  await p.focus('[data-tool="pen"]'); await press(p, 'Enter');
  assert.equal(await p.evaluate(() => window.__mark.state().tool + ' ' + document.activeElement.dataset.tool), 'pen pen');
}));

test('a click on the score given takes it off, a drag from it moves it, and a double click only gives it', () => run(RUB, async p => {
  await click(p, score(0, 3)); assert.equal((await now(p)).rubric[0][0], 3);
  await click(p, score(0, 3)); assert.equal((await now(p)).rubric[0][0], null);
  await click(p, score(0, 2), 2); assert.equal((await now(p)).rubric[0][0], 2, 'a double click');
  const [x, y] = await middle(p, score(0, 2)), [x3] = await middle(p, score(0, 3));
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move((x + x3) / 2, y, { steps: 4 }); await p.mouse.move(x3, y, { steps: 4 }); await p.mouse.up(); await frame(p);
  assert.equal((await now(p)).rubric[0][0], 3, 'dragged');
  await p.mouse.move(x3, y); await p.mouse.down(); await p.mouse.move(x, y, { steps: 6 }); await p.mouse.move(x3, y, { steps: 6 }); await p.mouse.up(); await frame(p);
  assert.equal((await now(p)).rubric[0][0], 3, 'dragged away and back: still there');
}));

test('finding a student by name, then the number keys score them', () => run(RUB, async p => {
  await press(p, '/'); await p.waitForFunction(() => document.activeElement.matches('.mk-find input'));
  await p.keyboard.type('cleo'); await press(p, 'Enter'); await on(p, 2);
  assert.equal(await p.$eval('.mk-find input', e => e.value), ''); assert.equal((await p.$$('.mk-row')).length, 3);
  await press(p, '3', '3', '4'); assert.deepEqual((await now(p)).rubric[2], [3, 3, 4]);
  await press(p, '/'); await p.waitForFunction(() => document.activeElement.matches('.mk-find input')); await p.keyboard.type('zz'); await press(p, 'Escape', 'ArrowUp'); await on(p, 1);
}));

test('the last paper with a row left says which row, and only a finished stack says everyone has a score; Only this student goes nowhere', () => run(RUB, async p => {
  await press(p, '3', '3', '3', 'Enter'); await on(p, 1); await press(p, '3', '3', '3', 'Enter'); await on(p, 2);
  await press(p, '3'); await click(p, score(2, 3)); await press(p, 'Enter');
  await says(p, 'This is the last one. Voice still needs a score.'); await on(p, 2);
  await press(p, '4'); assert.deepEqual((await now(p)).rubric[2], [3, 4, 3], 'and that row is in hand');
  await press(p, 'Enter'); await says(p, 'Everyone has a score');
  await click(p, score(0, 3)); await press(p, 'n'); await says(p, 'Ideas still needs a score.');
  await press(p, 'ArrowUp'); await on(p, 1); await press(p, 'i'); await p.waitForSelector('.mk-solo');
  await p.evaluate(() => document.querySelectorAll('.toast').forEach(e => { e.dataset.old = ''; }));
  await press(p, 'Enter'); await p.focus('.mk-crit[data-row="0"] .srange'); await press(p, 'Enter');
  assert.equal(await p.$$eval('.toast:not([data-old])', l => l.length), 0); await on(p, 1);
}));

test('papers opened from an assignment card know their class: its name, Close, Setup, the Grades order and the student on its roster', () => run(RUB, async (p, { hash }) => {
  assert.equal(await p.evaluate(() => window.__mark.state().batch.classId ?? null), null, 'only the card knows the class');
  assert.equal(await p.$eval('.mk-title a', e => e.textContent + ' ' + e.getAttribute('href')), 'Grade 9 English #/class/c1/work');
  await click(p, '[data-setupopen]'); await p.waitForSelector('.pop [role=menuitem]');
  assert.ok((await p.$$eval('.pop [role=menuitem]', l => l.map(e => e.textContent))).some(s => s.startsWith('Gradebook'))); await press(p, 'Escape');
  await click(p, '[data-pmore]'); await p.waitForSelector('.pop [role=menuitem]');
  assert.doesNotMatch(await p.$eval('.pop', e => e.textContent), /not on the/);
  await press(p, 'Escape');
  await click(p, '#tab-grades'); await p.waitForFunction(() => /Grade 9 English/.test((document.querySelector('.mk-grades .oh') || {}).textContent || ''), { timeout: 60000 });
  await click(p, '.mk-top [aria-label="Close marking"]'); await p.waitForFunction(() => location.hash === '#/class/c1/work');
  await p.evaluate(h => { location.hash = h; }, hash); await opened(p);
  assert.ok(await p.$('.mk-title a'), 'and after opening again');
}));

test('rows out of 10 with halves: the middle of every step gives that step, at 1440 and 1050 wide; 1 then 0 is a 10, as one step', () => run({ ...RUB, top: 10 }, async p => {
  for (const width of [1440, 1050]) {
    await p.setViewport({ width, height: 900 }); await frame(p); await frame(p);
    for (const given of [null, 0, 1, 1.5, 8, 8.5, 10]) {
      if (given != null) { await p.evaluate(() => window.__mark.state().batch.students[0].grade.rubric[0]) === given || await click(p, score(0, given)); assert.equal((await now(p)).rubric[0][0], given, 'clicked ' + given + ' at ' + width); }
      // where each dot or number is drawn, and what is under it (the one given is the slider's own block)
      const off = await p.evaluate(() => { const s = document.querySelector('.mk-crit[data-row="0"] .sticks'), all = [...s.children], tw = parseFloat(getComputedStyle(s).getPropertyValue('--tw')), R = s.getBoundingClientRect();
        return all.map((b, j) => { const r = b.getBoundingClientRect(), x = R.x + tw / 2 + (R.width - tw) * j / (all.length - 1), e = document.elementFromPoint(x, r.y + r.height / 2); return [b.dataset.v, b.getAttribute('aria-pressed') === 'true' ? (e.matches('.srange') ? b.dataset.v : 'covered') : e.dataset.v]; }).filter(x => x[0] !== x[1]); });
      assert.deepEqual(off, [], 'with ' + given + ' given at ' + width);
    }
  }
  await click(p, score(0, 6.5)); assert.equal((await now(p)).rubric[0][0], 6.5);
  await p.evaluate(() => document.activeElement.blur());
  await press(p, 'ArrowDown'); await on(p, 1);
  await press(p, '1', '0', '7'); assert.deepEqual((await now(p)).rubric[1].slice(0, 2), [10, 7]);
  await p.keyboard.down('Control'); await press(p, 'z', 'z'); await p.keyboard.up('Control');
  assert.equal(((await now(p)).rubric[1] || [])[0] ?? null, null, 'one step back each');
  // on a slider with the keyboard, the next row's slider takes the 7
  await p.focus('.mk-crit[data-row="0"] .srange'); await press(p, '1'); await p.waitForFunction(() => document.activeElement.closest('[data-row="1"]')); await press(p, '0', '7');
  assert.deepEqual((await now(p)).rubric[1].slice(0, 2), [10, 7]);
}));

test('one total: a number types into the score box from anywhere, Enter and Enter goes on, 7/12 is 7 out of 12, and what is not a score is left out and said', () => run({ mode: 'points', criteria: [], outOf: 12 }, async p => {
  await press(p, '8'); assert.equal(await p.evaluate(() => document.activeElement.matches('.mk-pts input') && document.activeElement.value), '8');
  await press(p, '.', '5'); assert.equal((await now(p)).points[0], '8.5');
  await press(p, 'Enter', 'Enter'); await on(p, 1);
  await press(p, '7'); await p.keyboard.type('/12'); assert.equal((await now(p)).points[1], '7');
  assert.match(await p.$eval('.mk-side .total', e => e.textContent), /^7/);
  await press(p, 'Enter'); assert.equal(await p.$eval('.mk-pts input', e => e.value), '7');
  await click(p, '.mk-pts input', 3); await p.keyboard.type('abc'); assert.equal(await p.$eval('.mk-pts input', e => e.value), 'abc', 'what she types stays in view');
  await press(p, 'Enter'); await says(p, 'Type a number, or a percent like 85%.');
  assert.equal((await now(p)).points[1], '7'); assert.equal(await p.$eval('.mk-pts input', e => e.value), '7');
  await click(p, '.mk-pts input', 3); await p.keyboard.type('75%'); await press(p, 'Enter'); assert.equal((await now(p)).points[1], '6.5'); assert.equal(await p.$eval('.mk-pts input', e => e.value), '75%');
  await press(p, 'Enter'); await on(p, 2); await press(p, 'Enter'); await says(p, 'Cleo Fixture still needs a score.');
}));

test('Backspace straight after finishing a text box leaves it; picked with a click it goes', () => run(RUB, async p => {
  await click(p, '[data-tool="text"]'); await paperAt(p, 150, 300); await p.waitForSelector('textarea.ed'); await p.keyboard.type('Nice opening');
  await press(p, 'Enter', 'Backspace'); assert.deepEqual(await notes(p), ['Nice opening']);
  await click(p, '[data-tool="select"]'); await paperAt(p, 160, 300); await press(p, 'Backspace'); assert.deepEqual(await notes(p), []);
}));
