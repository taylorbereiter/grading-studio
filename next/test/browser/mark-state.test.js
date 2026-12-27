// What the marking screen says and where it puts things: a paper marked Missing or half scored, what Undo took back, the ? keys, messages
// and names that cover nothing, the side pane, the focus timer, and scoring on a phone. Real clicks and touches on made-up papers only.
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


const NAMES = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture'];
const RUB = { mode: 'rubric', criteria: ['Ideas', 'Voice', 'Mechanics'], top: 4, half: true, outOf: 12 };
let browser, srv, dir, zip;
before(async () => {
  srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mark-state-'));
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
async function papers(setup, size, more) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await newPage(ctx, errors, size);
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']), c = lib.classes[0];
  c.names = NAMES; c.info = {}; c.units[0].items.push({ id: 'z1', name: 'Book essay', type: 'sum', due: '2026-10-27', classId: 'c1', setup });
  if (more) more(lib);
  seed.ls['gs.lib'] = JSON.stringify(lib);
  await p.goto(srv.url + 'blank'); await plant(p, seed);
  await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="z1"]', { timeout: 60000 });
  await p.click('[data-bring-for="z1"]'); await p.waitForSelector('.pop [role=menuitem]');
  const [ch] = await Promise.all([p.waitForFileChooser(), p.evaluate(() => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => e.textContent.startsWith('Files or a ZIP')).click())]);
  await ch.accept([zip]); await opened(p);
  return { p, ctx, errors, hash: await p.evaluate(() => location.hash) };
}
async function run(setup, f, size, more) {
  const o = await papers(setup, size, more);
  try { await f(o.p, o); assert.deepEqual(o.errors, []); } finally { await o.ctx.close(); }
}
const frame = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r))));
const now = p => p.evaluate(() => { const s = window.__mark.state(), g = s.batch.students.map(x => x.grade); return { cur: s.cur, rubric: g.map(x => (x.rubric || []).slice()), points: g.map(x => x.points), status: g.map(x => x.status || ''), comment: g.map(x => x.comment || ''), marks: s.pages.flatMap(q => q.marks().map(m => m.text || m.t)) }; });
const middle = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
const click = async (p, sel, count = 1) => { await p.waitForSelector(sel); await p.$eval(sel, e => e.scrollIntoView({ block: 'nearest' })); await frame(p); const [x, y] = await middle(p, sel); await p.mouse.click(x, y, { count }); await frame(p); };
const press = async (p, ...keys) => { for (const k of keys) { await p.keyboard.press(k); await frame(p); } };
const on = (p, i) => p.waitForFunction(i => window.__mark.state().cur === i && window.__mark.ready, { timeout: 15000 }, i);
const score = (row, v) => '.mk-crit[data-row="' + row + '"] .sticks [data-v="' + v + '"]';
const LEVELS = [{ 4: 'A clear idea carried through', 2: 'An idea, not always clear' }, { 4: 'A strong voice' }, {}];
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const text = (p, sel) => p.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim());
const box = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const apart = (a, b) => a.r <= b.x + 0.5 || b.r <= a.x + 0.5 || a.b <= b.y + 0.5 || b.b <= a.y + 0.5;
const ctrlZ = async p => { await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await frame(p); };
const toasts = p => p.$$eval('.toast', l => l.map(e => e.textContent));
const showToasts = p => p.addStyleTag({ content: '.toast{display:flex!important}' });   // the steady pages leave them out
// asked again from here each time: a wait left inside the page stops for good if it looks while the pages are being drawn again
const until = async (p, f, ...a) => { for (const end = Date.now() + 15000; !(await p.evaluate(f, ...a).catch(() => false));) { if (Date.now() > end) throw new Error('waited too long for ' + f); await new Promise(r => setTimeout(r, 50)); } };

test('Missing over scores already given: the button says so, the rows are set aside, and one line says the scores are kept; pressed again they count', () => run(RUB, async p => {
  await click(p, score(0, 4)); await click(p, score(1, 3)); await click(p, score(2, 2));
  const whole = await text(p, '.mk-side .total'); assert.match(whole, /^9 ?\/ 12 \d+%$/);
  await click(p, '[data-status="missing"]');
  assert.equal(await text(p, '.mk-side [data-kept]'), 'Missing. The scores here are kept but not counted.');
  assert.ok(await p.$eval('.mk-crits', e => +getComputedStyle(e).opacity < 0.6), 'the rows are faded');
  const chip = await p.$eval('[data-status="missing"]', e => ({ bg: getComputedStyle(e).backgroundColor, tick: !!e.querySelector('svg') })), off = await p.$eval('[data-status="late"]', e => getComputedStyle(e).backgroundColor);
  assert.ok(chip.tick && chip.bg !== off && chip.bg !== 'rgb(255, 255, 255)', JSON.stringify([chip, off]));
  assert.deepEqual((await now(p)).rubric[0], [4, 3, 2], 'the scores themselves are as they were');
  // Late leaves the scores counted
  await click(p, '[data-status="late"]'); assert.equal(await text(p, '.mk-side .total'), whole);
  await click(p, '[data-status="excused"]'); assert.equal(await text(p, '.mk-side [data-kept]'), 'Excused. The scores here are kept but not counted.');
  await click(p, '[data-status="excused"]'); assert.equal(await text(p, '.mk-side .total'), whole);
  assert.equal(await p.$('.mk-crits.aside'), null);
}));

test('a paper with rows still to score says how many are left, with no percent, in the panel and in the list', () => run(RUB, async p => {
  await click(p, score(0, 4));
  assert.equal(await text(p, '.mk-side .total'), '4 so far · 2 rows left');
  assert.match(await text(p, '[data-st="0"]'), /1 of 3 rows$/);
  await click(p, score(1, 4)); assert.equal(await text(p, '.mk-side .total'), '8 so far · 1 row left');
  await click(p, score(2, 4)); assert.match(await text(p, '.mk-side .total'), /^12 ?\/ 12 100%$/);
  assert.match(await text(p, '[data-st="0"]'), /100%$/);
}));

test('? shows every key over the paper, the marking keys with them, and closes back to it; anywhere else it opens Help', () => run(RUB, async (p, { hash }) => {
  await press(p, '?');
  await p.waitForSelector('dialog[open] [data-pmkeys]');
  const l = await text(p, '[data-pmkeys]');
  for (const s of ['Next student', 'Highlight', 'Next to score']) assert.ok(l.includes(s), s);
  assert.equal(await p.evaluate(() => location.hash), hash);
  await press(p, 'Escape'); await until(p, () => !document.querySelector('[data-pmkeys]'));
  await press(p, '3'); assert.equal((await now(p)).rubric[0][0], 3, 'the keys score again');
  // the same list from the paper's own menu
  await click(p, '[data-pmore]'); await p.waitForSelector('.pop [role=menuitem]');
  await p.evaluate(() => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => e.textContent.startsWith('All keys')).click());
  await p.waitForSelector('dialog[open] [data-pmkeys]'); await press(p, 'Escape');
  await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForSelector('[data-home="say"]', { timeout: 30000 });
  await press(p, '?'); await until(p, () => location.hash.startsWith('#/help/keys'));
}));

test('Undo after typing a comment takes back the typing, one step for each visit to the box, and names the student when it changes another paper', () => run(RUB, async p => {
  await click(p, score(0, 4)); await click(p, '[data-st="1"]'); await on(p, 1);
  await click(p, '.mk-cmt'); await p.keyboard.type('Clear start.'); await click(p, '.mk-side .who');
  await click(p, '.mk-cmt'); await p.keyboard.press('End'); await p.keyboard.type(' More detail.'); await click(p, '.mk-side .who');
  // a visit that changes nothing is no step
  await click(p, '.mk-cmt'); await click(p, '.mk-side .who');
  assert.equal((await now(p)).comment[1], 'Clear start. More detail.');
  await ctrlZ(p); assert.deepEqual([(await now(p)).comment[1], await p.$eval('.mk-cmt', e => e.value)], ['Clear start.', 'Clear start.']);
  await ctrlZ(p); const s = await now(p); assert.equal(s.comment[1], ''); assert.equal(s.cur, 1); assert.equal(s.rubric[0][0], 4, 'the other paper is untouched');
  assert.deepEqual(await toasts(p), ['Undone: Comment']);
  await ctrlZ(p); await on(p, 0);
  assert.ok((await now(p)).rubric[0][0] == null);
  assert.deepEqual(await toasts(p), ['Undone: Score (Aria Testwell)'], 'one message, in place of the last');
  // and forward again
  await click(p, '[data-redo]'); await click(p, '[data-redo]'); assert.equal((await now(p)).comment[1], 'Clear start.');
  await p.evaluate(() => window.__mark.saved());
}));

test('messages and names cover nothing: Undo says one thing at a time above the zoom buttons, a tool is named beside itself, and the opened line goes by itself', () => run(RUB, async p => {
  await showToasts(p);
  // the line about what opened: under the menus, and gone after a while
  await p.waitForSelector('.mk-opened');
  assert.ok(await p.evaluate(() => { const z = e => +getComputedStyle(e).zIndex; return z(document.querySelector('.mk-opened')) < 30; }), 'under the tool menus');
  await p.mouse.move(700, 300);
  const hl = await middle(p, '[data-tool="hl"]'); await p.mouse.move(...hl); await p.waitForSelector('.tip,[role=tooltip]');
  await until(p, () => [...document.querySelectorAll('[role=tooltip]')].some(e => e.textContent.startsWith('Highlight') && e.getBoundingClientRect().width));
  const tip = await p.evaluate(() => { const r = [...document.querySelectorAll('[role=tooltip]')].find(e => e.textContent.startsWith('Highlight')).getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; });
  for (const k of ['pen', 'hl', 'oval', 'text']) assert.ok(apart(tip, await box(p, '[data-tool="' + k + '"]')), 'the name leaves ' + k + ' clear');
  await p.mouse.move(700, 300);
  await until(p, () => !document.querySelector('.mk-opened'));
  for (const v of [1, 2, 3, 4]) await click(p, score(0, v));
  for (let i = 0; i < 4; i++) await ctrlZ(p);
  assert.equal((await toasts(p)).length, 1);
  assert.ok(apart(await box(p, '.toast'), await box(p, '.mk-zoom')), 'above the zoom buttons');
  assert.equal(await p.$eval('.toast', e => getComputedStyle(e).pointerEvents), 'none', 'and a click goes through it');
  await until(p, () => !document.querySelector('.toast'));
}, undefined, lib => { lib.classes[0].names = [...NAMES, 'Dov Madeup']; }));

test('a page turned and taken back is the size it was, and the message says Turn', () => run(RUB, async p => {
  const w = () => p.$eval('canvas[data-page]', e => Math.round(e.getBoundingClientRect().width)), w0 = await w();
  await p.waitForSelector('[data-rot="1"]'); await p.$eval('[data-rot="1"]', e => e.click());
  await until(p, () => { const c = window.__mark.state().pages[0]; return c.W > c.H; });
  await ctrlZ(p); await until(p, () => { const c = window.__mark.state().pages[0]; return c.W < c.H; });
  await until(p, x => Math.abs(document.querySelector('canvas[data-page]').getBoundingClientRect().width - x) < 2, w0);
  assert.deepEqual(await toasts(p), ['Undone: Turn']);
}));

test('the foot of the score panel fits at 1024 and 1100 wide', () => run(RUB, async p => {
  for (const [width, height] of [[1024, 768], [1100, 700]]) {
    await p.setViewport({ width, height }); await frame(p); await frame(p);
    const side = await box(p, '.mk-side'), l = await p.$$eval('.mk-side .foot .btn', b => b.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.right, e.scrollWidth - e.clientWidth]; }));
    assert.equal(l.length, 3);
    for (const [x, r, over] of l) assert.ok(x >= side.x && r <= width - 8 && over <= 0, width + ': ' + JSON.stringify(l));
  }
}));

test('One at a time opens on the paper, with the rubric as the other tab, and side by side again has the rubric beside it', () => run(RUB, async p => {
  await press(p, 'b'); await p.waitForSelector('[data-sptab="rubric"][aria-selected="true"]');
  await click(p, '[data-spmode="one"]');
  await until(p, () => { const t = document.querySelector('.sptab[aria-selected="true"]'); return t && t.dataset.sptab !== 'rubric'; });
  const shown = () => p.$eval('canvas[data-page]', e => { const r = e.getBoundingClientRect(), a = document.elementFromPoint(r.x + r.width / 3, Math.max(r.y, 160) + 60); return a === e; });
  assert.equal(await shown(), true, 'the paper is what shows');
  await click(p, '[data-next-plain]'); await on(p, 1); await p.waitForSelector('canvas[data-page]');
  assert.equal(await shown(), true, 'for the next student too');
  // the rubric is a press away, and stays once she has picked it
  await click(p, '[data-sptab="rubric"]'); await p.waitForSelector('[data-sprow]');
  await click(p, '[data-next-plain]'); await on(p, 2); assert.ok(await p.$('[data-sptab="rubric"][aria-selected="true"]'));
  await click(p, '.sptab:not([data-sptab="rubric"])'); await click(p, '[data-spmode="two"]');
  await p.waitForSelector('canvas[data-page]');
}));

test('the cards on Insights line up', () => run(RUB, async p => {
  for (const r of [0, 1, 2]) await click(p, score(r, 3));
  await click(p, '#tab-insights'); await p.waitForSelector('.mk-ins .charts>.card', { timeout: 60000 });
  const y = await p.$$eval('.mk-ins .charts>.card', l => l.slice(0, 2).map(e => Math.round(e.getBoundingClientRect().top)));
  assert.equal(y.length, 2); assert.equal(y[0], y[1]);
}));

test('the focus timer over a paper starts folded, and neither it nor its panel covers the tools, the zoom buttons or the scores', () => run(RUB, async (p, { hash }) => {
  await p.evaluate(() => { location.hash = '#/todo'; }); await p.waitForSelector('[data-fc-aside] [data-fc-start]', { timeout: 30000 });
  await click(p, '[data-fc-aside] [data-fc-start]'); await opened(p); assert.equal(await p.evaluate(() => location.hash), hash);
  await p.waitForSelector('[data-fc-panel="pill"]');
  for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768]]) {
    await p.setViewport({ width, height }); await frame(p); await frame(p);
    const clear = async () => { const f = await box(p, '[data-fc-panel]'); assert.ok(f.w && f.r <= width && f.b <= height); for (const s of ['.mk-tools', '.mk-zoom', '.mk-side', '.mk-top', '.mk-list']) assert.ok(apart(f, await box(p, s)), width + ': clear of ' + s + ' ' + JSON.stringify(f)); };
    await clear();
    await click(p, '[data-fc-unfold]'); await p.waitForSelector('[data-fc-panel="run"]'); await clear();
    await click(p, '[data-fc-fold]'); await p.waitForSelector('[data-fc-panel="pill"]');
  }
}));

const tap = async (p, sel) => { await p.waitForSelector(sel); await p.tap(sel); await frame(p); await frame(p); };
const fingers = async p => { const c = await p.createCDPSession(); return (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); };

test('on a phone the rows keep still when one is scored, so two quick taps are two scores', () => run({ ...RUB, half: false, levels: LEVELS }, async p => {
  await p.$eval('.mk-crit[data-row="0"]', e => e.scrollIntoView({ block: 'start' })); await frame(p);
  const tops = () => p.$$eval('.mk-crit', l => l.map(e => Math.round(e.getBoundingClientRect().top))), t0 = await tops();
  const one = await middle(p, score(0, 4)), two = await middle(p, score(1, 3));
  await p.touchscreen.tap(...one); await p.touchscreen.tap(...two); await frame(p);
  assert.deepEqual((await now(p)).rubric[0].slice(0, 2), [4, 3]);
  assert.deepEqual(await tops(), t0);
  assert.equal(await p.$eval('[data-lvl="0"]', e => e.textContent), LEVELS[0][4]);
  assert.deepEqual(await p.$$eval('[data-critstamp]', l => l.map(e => e.disabled)), [false, false, true]);
}, PHONE));

test('on a phone Undo stays in reach with the pen in hand, its colours show beside the tools, and a picked mark has Delete', () => run(RUB, async p => {
  await tap(p, '[data-tool="pen"]');
  await tap(p, '[data-sw="blue"]'); await until(p, () => document.querySelector('[data-sw="blue"]').getAttribute('aria-pressed') === 'true');
  const c = await box(p, 'canvas[data-page]'), x = c.x + c.w * 0.4, y = c.y + 110, touch = await fingers(p);
  await touch('touchStart', x, y); for (let i = 1; i < 8; i++) { await touch('touchMove', x + i * 8, y); await frame(p); } await touch('touchEnd');
  await until(p, () => window.__mark.state().pages[0].marks().length === 1);
  const inReach = async sel => { const at = await middle(p, sel); return p.evaluate((sel, x, y) => { const e = document.elementFromPoint(x, y); return !!e && !!e.closest(sel); }, sel, ...at); };
  for (const size of [PHONE, { ...PHONE, width: 844, height: 390 }]) {
    await p.setViewport(size); await frame(p); await frame(p);
    await p.$eval('[data-tool="pen"]', e => e.scrollIntoView({ block: 'center' })); await tap(p, '[data-tool="pen"]');
    await p.$eval('.mk-tools', e => { e.scrollTop = 0; }); await frame(p);
    for (const s of ['[data-undo]', '[data-sw="blue"]', '[data-w="1.2"]', '[data-w="3.5"]']) assert.equal(await inReach(s), true, size.width + ': ' + s);
  }
  await p.setViewport(PHONE); await frame(p); await frame(p);
  assert.equal(await p.$('[data-delpicked]'), null, 'a line just drawn is left alone');
  await tap(p, '[data-tool="select"]'); assert.equal(await p.$('.mk-tset'), null);
  await p.touchscreen.tap(x + 28, y); await p.waitForSelector('[data-delpicked]', { visible: true });
  const d = await box(p, '[data-delpicked]'); assert.ok(d.h >= 40 && d.x >= c.x && d.r <= c.r);
  await tap(p, '[data-delpicked]');
  assert.equal(await p.evaluate(() => window.__mark.state().pages[0].marks().length), 0); assert.equal(await p.$('[data-delpicked]'), null);
  await tap(p, '[data-undo]'); assert.equal(await p.evaluate(() => window.__mark.state().pages[0].marks().length), 1);
}, PHONE));

test('on a phone two quick taps fit the words across the screen, the next paper opens at the same place, and two more show the whole page', () => run(RUB, async p => {
  const at = () => p.evaluate(() => { const a = document.querySelector('.mk-paper'), c = document.querySelector('canvas[data-page]').getBoundingClientRect(); return { left: a.scrollLeft, top: a.scrollTop, w: c.width }; });
  const c = await box(p, 'canvas[data-page]'), was = await at();
  // one tap is only a tap
  await p.touchscreen.tap(c.x + 120, c.y + 160); await new Promise(r => setTimeout(r, 700)); assert.equal((await at()).w, was.w);
  const twice = async () => { await p.touchscreen.tap(c.x + 120, c.y + 160); await p.touchscreen.tap(c.x + 120, c.y + 160); };
  await twice(); await until(p, w => document.querySelector('canvas[data-page]').getBoundingClientRect().width > w * 1.3 && document.querySelector('.mk-paper').scrollLeft > 4, was.w);
  await new Promise(r => setTimeout(r, 300)); const fit = await at();
  await tap(p, '[data-next-plain]'); await on(p, 1);
  await until(p, x => Math.abs(document.querySelector('.mk-paper').scrollLeft - x) < 4, fit.left);
  const next = await at(); assert.ok(Math.abs(next.w - fit.w) < 2); assert.equal(next.top, 0);
  await twice(); await until(p, w => Math.abs(document.querySelector('canvas[data-page]').getBoundingClientRect().width - w) < 2, was.w);
}, PHONE));

test('on a phone Rubric setup shows each row\'s name and its learning goal', () => run(RUB, async p => {
  await p.evaluate(() => [...document.querySelectorAll('.mk-side button')].find(e => e.textContent.includes('Edit rubric')).click());
  await p.waitForSelector('[data-suname="0"]');
  const name = await box(p, '[data-suname="0"]'), goal = await box(p, '[data-sugoal="0"]'), out = await box(p, '[data-surm="0"]');
  assert.ok(name.w > 200, 'the name has room: ' + name.w); assert.ok(goal.w > 200 && goal.r <= 390); assert.ok(apart(name, goal) && apart(name, out) && apart(goal, out));
  await p.touchscreen.tap(...await middle(p, '[data-suname="0"]')); await frame(p);
  assert.equal(await p.evaluate(() => document.activeElement.matches('[data-suname="0"]')), true, 'a tap on the name is on the name');
}, PHONE, lib => { lib.goals = [{ id: 'g1', name: 'Understanding what a story says and how' }]; }));

test('on a phone Home has the papers to go on with straight under the greeting; the lesson row says planning', () => run(RUB, async (p, { hash }) => {
  await click(p, score(0, 3)); await p.evaluate(() => window.__mark.saved());
  await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForSelector('[data-home="carry"]', { timeout: 30000 });
  const b = await box(p, '[data-home="carry"]'); assert.ok(b.b < 844 * 0.6, 'on the first screen: ' + b.b);
  assert.match(await text(p, '[data-home="carry"]'), /Book essay.*3 of 3 left/);
  await tap(p, '[data-home="carry"] a'); await until(p, h => location.hash === h, hash);
  await opened(p);
  await p.setViewport({ width: 1440, height: 900 }); await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForSelector('[data-home="carry"]', { timeout: 30000 });
  assert.match(await text(p, '[data-home="carry"]'), /Book essay.*3 of 3 left/, 'and at a desk');
}, PHONE));
