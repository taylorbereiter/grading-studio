// Back (the browser's, the phone's swipe, the installed app's) closes what is open on top and leaves the page where it is, and the
// browser's history is as long after a dialog as it was before it (ui/back.js); a dialog with typing in it asks before it is left
// (ui/overlay.jsx, typed). Made-up classes and papers only.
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

let browser, srv, dir;
before(async () => { srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'back-')); });
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

// a class with a roster, on its Grades tab, reached from Home and the class list: two pages behind it
async function open(phone, from = ['classes', 'class/c1/grades'], ready = '[data-book-add]') {
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']), c = lib.classes[0];
  c.names = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture']; c.info = {};
  c.units[0].items.push({ id: 'i9', name: 'Speech', classId: c.id, type: 'sum', due: '2026-11-20', setup: { mode: 'rubric', criteria: ['Ideas', 'Organization'] } });
  seed.ls['gs.lib'] = JSON.stringify(lib);
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY);
  if (+process.env.GS_THROTTLE > 1) await (await p.target().createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: +process.env.GS_THROTTLE });
  await p.setViewport(phone ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1440, height: 900 });
  await p.goto(srv.url + 'blank'); await plant(p, seed);
  await p.goto(srv.url + 'next/#/home'); await p.waitForSelector('main h1', { timeout: 60000 });
  for (const h of from) { await p.evaluate(h => { location.hash = '#/' + h; }, h); await p.waitForSelector('main[data-route="' + h + '"]'); }
  await p.waitForSelector(ready, { timeout: 60000 });
  const cdp = await p.createCDPSession();
  // where the browser is in its history, once nothing is still being taken out of it: the address and how many pages are behind
  const at = async () => {
    for (let was = null, same = 0; ;) {
      const h = await cdp.send('Page.getNavigationHistory'), now = JSON.stringify([h.currentIndex, h.entries[h.currentIndex].url, await p.evaluate(() => (history.state && history.state.gsBack) || 0)]);
      same = now === was ? same + 1 : 0; was = now;
      if (same >= 4) { const [i, url, step] = JSON.parse(now); return { i, hash: new URL(url).hash, step, urls: h.entries.map(e => new URL(e.url).hash) }; }
      await new Promise(r => setTimeout(r, 60));
    }
  };
  const back = () => p.evaluate(() => history.back());
  return { p, ctx, errors, at, back, cdp };
}
const dialogs = p => p.evaluate(() => document.querySelectorAll('dialog[open]').length);
const nOpen = (p, n) => p.waitForFunction(n => document.querySelectorAll('dialog[open]').length === n, { timeout: 10000 }, n);
const press = (p, sel) => p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); });
const asked = p => p.waitForSelector('dialog[open] [data-keep-typing]', { timeout: 10000 });
const add = async p => { await press(p, '[data-book-add]'); await p.waitForSelector('dialog[open] [data-add-name]'); };
const GRADES = '#/class/c1/grades';

for (const phone of [true, false]) test('Back closes a sheet and stays on the page, Forward brings nothing back, and one more Back leaves: ' + (phone ? 'phone' : 'computer'), async () => {
  const { p, ctx, errors, at, back } = await open(phone), start = await at();
  assert.equal(start.hash, GRADES);
  await add(p); assert.equal((await at()).step, 1);
  await back(); await nOpen(p, 0);
  assert.deepEqual([(await at()).i, (await at()).hash], [start.i, GRADES], 'nothing was typed: it closes at once and the page stays');
  await p.evaluate(() => history.forward());
  const f = await at(); assert.deepEqual([f.i, f.hash, await dialogs(p)], [start.i, GRADES, 0], 'Forward leaves her on the page');
  await back(); await p.waitForFunction(() => location.hash === '#/classes');
  assert.equal((await at()).i, start.i - 1);
  // and Forward from there comes back to the page, with one Back to the class list again
  await p.evaluate(() => history.forward()); await p.waitForFunction(h => location.hash === h, {}, GRADES);
  await back(); await p.waitForFunction(() => location.hash === '#/classes');
  assert.deepEqual(errors, []); await ctx.close();
});

test('a dialog closed by its own X, Cancel, Escape or a click outside leaves no step behind it', async () => {
  const { p, ctx, errors, at, back } = await open(), start = await at();
  const ways = { x: () => press(p, 'dialog[open] header button'), escape: () => p.keyboard.press('Escape'), outside: () => p.mouse.click(20, 450),
    cancel: () => p.evaluate(() => [...document.querySelectorAll('dialog[open] footer button')].find(b => b.textContent.trim() === 'Cancel').click()) };
  for (const [k, close] of Object.entries(ways)) {
    await add(p); await close(); await nOpen(p, 0);
    const a = await at(); assert.deepEqual([k, a.i, a.step, a.hash], [k, start.i, 0, GRADES]);
  }
  await back(); await p.waitForFunction(() => location.hash === '#/classes');
  assert.deepEqual(errors, []); await ctx.close();
});

test('Add scores with something typed asks first, every way out; Keep typing keeps it, Leave drops it', async () => {
  const { p, ctx, errors, at, back } = await open(true), start = await at();
  await add(p); await p.type('dialog[open] [data-add-name]', 'Quiz nine'); await p.type('dialog[open] [data-add-v]', '17');
  const kept = async () => { await press(p, '[data-keep-typing]'); await nOpen(p, 1); assert.deepEqual(await p.evaluate(() => [document.querySelector('[data-add-name]').value, document.querySelector('[data-add-v]').value]), ['Quiz nine', '17']); };
  // a click outside is most likely a slip, so with something typed it does nothing
  await p.evaluate(() => { const d = document.querySelector('dialog.sheet[open]'); d.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 2 })); });
  await new Promise(r => setTimeout(r, 200)); assert.equal(await p.$('[data-keep-typing]'), null); await nOpen(p, 1);
  const ways = { back, x: () => press(p, 'dialog[open] header button'), escape: () => p.keyboard.press('Escape'),
    cancel: () => p.evaluate(() => [...document.querySelectorAll('dialog[open] footer button')].find(b => b.textContent.trim() === 'Cancel').click()) };
  for (const [k, leave] of Object.entries(ways)) {
    await leave(); await asked(p);
    assert.equal(await p.evaluate(() => [...document.querySelectorAll('dialog[open] footer')].pop().querySelector('button').textContent), 'Keep typing', k + ': Keep typing comes first');
    assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Keep typing');
    await kept(); const a = await at(); assert.deepEqual([k, a.i, a.step, a.hash], [k, start.i + 1, 1, GRADES]);
  }
  // Back twice with nothing pressed in between, and Escape again and again: the second one keeps typing, nothing is lost
  await back(); await asked(p); await at(); await back(); await nOpen(p, 1);
  for (let i = 0; i < 5; i++) { await p.keyboard.press('Escape'); await at(); }
  assert.ok(await dialogs(p) >= 1); assert.equal(await p.$eval('[data-add-name]', e => e.value), 'Quiz nine');
  if (await dialogs(p) === 1) await back();
  await asked(p); await press(p, '[data-leave]'); await nOpen(p, 0);
  const a = await at(); assert.deepEqual([a.i, a.hash], [start.i, GRADES], 'left the sheet, not the page');
  await add(p); assert.equal(await p.$eval('[data-add-name]', e => e.value), ''); await back(); await nOpen(p, 0);
  // saved: it closes without asking
  await add(p); await p.type('dialog[open] [data-add-name]', 'Quiz ten'); await p.type('dialog[open] [data-add-v]', '9'); await press(p, '[data-add-save]'); await nOpen(p, 0);
  assert.equal((await at()).i, start.i);
  assert.deepEqual(errors, []); await ctx.close();
});

test('a dialog over a dialog: Back closes one at a time, and two closed at once take both steps out', async () => {
  const { p, ctx, errors, at, back } = await open(false, ['classes', 'class/c1/people'], '[data-roster-edit]'), start = await at();
  const two = async () => { await press(p, '[data-roster-edit]'); await p.waitForSelector('[data-roster-gc],[data-class-del]'); await nOpen(p, 1); await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await nOpen(p, 2); };
  await two(); assert.equal((await at()).step, 2);
  await back(); await nOpen(p, 1); assert.ok(await p.$('dialog[open] [data-roster-name]')); assert.equal((await at()).step, 1);
  await back(); await nOpen(p, 0); assert.deepEqual([(await at()).i, (await at()).step], [start.i, 0]);
  // a long press on Back, to before both: both close
  await two(); await at(); await p.evaluate(() => history.go(-2)); await nOpen(p, 0);
  assert.deepEqual([(await at()).i, (await at()).hash], [start.i, '#/class/c1/people']);
  // Leave closes the question and the dialog under it together
  await press(p, '[data-roster-edit]'); await p.waitForSelector('[data-roster-names]'); await p.type('[data-roster-names]', 'x'); await back(); await asked(p); await press(p, '[data-leave]'); await nOpen(p, 0);
  const a = await at(); assert.deepEqual([a.i, a.step, a.hash], [start.i, 0, '#/class/c1/people']);
  await back(); await p.waitForFunction(() => location.hash === '#/classes');
  assert.deepEqual(errors, []); await ctx.close();
});

test('a page asked for from a dialog: it opens, and Back from it goes to the page under the dialog', async () => {
  const { p, ctx, errors, at, back } = await open(), start = await at();
  const bar = async () => { await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await p.waitForSelector('dialog.cmd[open]'); };
  await bar(); await p.keyboard.type('settings'); await p.keyboard.press('Enter'); await p.waitForFunction(() => location.hash.startsWith('#/settings'));
  let a = await at(); assert.deepEqual([a.i, a.step, await dialogs(p)], [start.i + 1, 0, 0]);
  await back(); await p.waitForFunction(h => location.hash === h, {}, GRADES); assert.equal((await at()).i, start.i);
  // a page asked for the moment a dialog closes, by a link and by the address, is not lost while its step is coming out
  await add(p);
  await p.evaluate(() => { document.querySelector('dialog[open] header button').click(); return new Promise(r => requestAnimationFrame(() => setTimeout(() => { document.querySelector('[data-shell-nav] a[href="#/home"]').click(); r(); }, 0))); });
  await p.waitForSelector('main[data-route="home"]'); a = await at(); assert.deepEqual([a.i, a.hash, a.step], [start.i + 1, '#/home', 0]);
  await back(); await p.waitForFunction(h => location.hash === h, {}, GRADES); await p.waitForSelector('[data-book-add]');
  for (const ms of [0, 1, 4, 12]) {
    await add(p);
    await p.evaluate(ms => { document.querySelector('dialog[open] header button').click(); return new Promise(r => setTimeout(() => { location.hash = '#/todo'; r(); }, ms)); }, ms);
    await p.waitForSelector('main[data-route="todo"]'); a = await at(); assert.equal(a.hash, '#/todo', 'after ' + ms + ' ms');
    await back(); await p.waitForFunction(h => location.hash === h, {}, GRADES); await p.waitForSelector('[data-book-add]'); await at();
  }
  // Find over a sheet with typing in it: the page asked for waits for the question
  await add(p); await p.type('dialog[open] [data-add-name]', 'Quiz nine');
  await bar(); await p.keyboard.type('settings'); await p.keyboard.press('Enter'); await asked(p);
  await press(p, '[data-keep-typing]'); await nOpen(p, 1); assert.equal((await at()).hash, GRADES); assert.equal(await p.$eval('[data-add-name]', e => e.value), 'Quiz nine');
  await bar(); await p.keyboard.type('settings'); await p.keyboard.press('Enter'); await asked(p); await press(p, '[data-leave]');
  await p.waitForFunction(() => location.hash.startsWith('#/settings')); await nOpen(p, 0); await back(); await p.waitForFunction(h => location.hash === h, {}, GRADES);
  assert.deepEqual(errors, []); await ctx.close();
});

test('the address changed while a dialog is open: it goes there, or asks first when something is typed', async () => {
  const { p, ctx, errors, at, back } = await open(), start = await at(), to = h => p.evaluate(h => { location.hash = h; }, h);
  await add(p); await to('#/todo'); await p.waitForSelector('main[data-route="todo"]'); await nOpen(p, 0);
  assert.equal((await at()).step, 0);
  await back(); await p.waitForFunction(h => location.hash === h, {}, GRADES); assert.equal((await at()).i, start.i, 'one Back, not two');
  await p.waitForSelector('[data-book-add]'); await add(p); await p.type('dialog[open] [data-add-name]', 'Quiz nine');
  await to('#/todo'); await asked(p); assert.equal(await p.evaluate(() => location.hash), GRADES); await press(p, '[data-keep-typing]'); await nOpen(p, 1);
  assert.equal(await p.$eval('[data-add-name]', e => e.value), 'Quiz nine'); assert.equal((await at()).step, 1);
  await to('#/todo'); await asked(p); await press(p, '[data-leave]'); await p.waitForSelector('main[data-route="todo"]'); await nOpen(p, 0);
  assert.deepEqual([(await at()).i, (await at()).step], [start.i + 1, 0]);
  await back(); await p.waitForFunction(h => location.hash === h, {}, GRADES); await p.waitForSelector('[data-book-add]');
  // a Back that jumps over the steps (browsers do, when nothing was touched since the last one): with typing open it asks too
  await add(p); await p.type('dialog[open] [data-add-name]', 'Quiz nine'); await at();
  await p.evaluate(() => history.go(-2)); await asked(p); assert.equal(await p.evaluate(() => location.hash), GRADES);
  await press(p, '[data-keep-typing]'); await nOpen(p, 1); assert.equal(await p.$eval('[data-add-name]', e => e.value), 'Quiz nine');
  await back(); await asked(p); await press(p, '[data-leave]'); await nOpen(p, 0); assert.equal((await at()).hash, GRADES);
  await back(); await p.waitForFunction(() => location.hash === '#/classes');
  assert.deepEqual(errors, []); await ctx.close();
});

test('loaded again with a dialog open: it comes back without the dialog and without its step', async () => {
  const { p, ctx, errors, at, back } = await open(), start = await at();
  await add(p); await at(); await p.reload(); await p.waitForSelector('[data-book-add]', { timeout: 60000 });
  const a = await at(); assert.deepEqual([a.i, a.step, a.hash, await dialogs(p)], [start.i, 0, GRADES, 0]);
  await back(); await p.waitForFunction(() => location.hash === '#/classes');
  assert.deepEqual(errors, []); await ctx.close();
});

test('Back closes a menu, and a menu item that opens a dialog leaves one step for the dialog', async () => {
  const { p, ctx, errors, at, back } = await open(true, ['classes', 'class/c1/work'], '[data-bring-for="i9"]'), start = await at();
  await press(p, '[data-bring-for="i9"]'); await p.waitForSelector('.pop[role=menu]'); assert.equal((await at()).step, 1);
  await back(); await p.waitForFunction(() => !document.querySelector('.pop[role=menu]')); assert.deepEqual([(await at()).i, (await at()).hash], [start.i, start.hash]);
  await press(p, '[data-bring-for="i9"]'); await p.waitForSelector('.pop[role=menu]'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.pop[role=menu]'));
  assert.deepEqual([(await at()).i, (await at()).step], [start.i, 0]);
  await back(); await p.waitForFunction(() => location.hash === '#/classes');
  assert.deepEqual(errors, []); await ctx.close();
});

test('Add a class, a page that is a dialog: Back and Cancel go back once, and Save goes to the class', async () => {
  const { p, ctx, errors, at, back } = await open(true, ['classes'], 'main h1'), start = await at();
  const there = async () => { await p.evaluate(() => { location.hash = '#/class/new'; }); await p.waitForSelector('dialog[open] [data-roster-name]'); await at(); };
  await there(); await back(); await p.waitForFunction(() => location.hash === '#/classes'); await nOpen(p, 0); assert.equal((await at()).i, start.i);
  await there(); await p.evaluate(() => [...document.querySelectorAll('dialog[open] footer button')].find(b => b.textContent.trim() === 'Cancel').click()); await p.waitForFunction(() => location.hash === '#/classes'); assert.equal((await at()).i, start.i);
  await there(); await p.type('[data-roster-name]', 'Year 9 Test'); await back(); await asked(p); await press(p, '[data-keep-typing]'); await nOpen(p, 1);
  await press(p, '[data-roster-save]'); await p.waitForFunction(() => /^#\/class\/(?!new)[^/]+\/people$/.test(location.hash)); await nOpen(p, 0);
  assert.equal((await at()).step, 0);
  assert.deepEqual(errors, []); await ctx.close();
});

test('Rubric setup: a row added is asked about, and Back never leaves marking', async () => {
  const { p, ctx, errors, at, back } = await open(true, ['classes', 'class/c1/work'], '[data-bring-for="i9"]');
  const z = path.join(dir, 'Speech.zip'); fs.writeFileSync(z, zipOf({ 'Aria Testwell/Outline.pdf': await makePaper({ title: 'An outline' }), 'Bram Sample/Outline.pdf': await makePaper({ title: 'Another' }) }));
  await press(p, '[data-bring-for="i9"]'); await p.waitForSelector('.pop [role="menuitem"]');
  const [ch] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]); await ch.accept([z]);
  await p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 });
  const start = await at();
  const setup = async () => { await p.evaluate(() => window.__setupOpen ? window.__setupOpen() : document.querySelector('[data-editrubric]').click()); await p.waitForSelector('dialog[open] [data-setup]'); };
  await setup(); await back(); await nOpen(p, 0); assert.deepEqual([(await at()).i, (await at()).hash], [start.i, start.hash], 'nothing changed: it closes at once');
  await setup(); await press(p, '[data-suadd]'); await p.waitForSelector('[data-suname="2"]');
  for (const leave of [back, () => p.keyboard.press('Escape'), () => press(p, '[data-sucancel]')]) { await leave(); await asked(p); await press(p, '[data-keep-typing]'); await nOpen(p, 1); assert.ok(await p.$('[data-suname="2"]')); }
  await back(); await asked(p); await press(p, '[data-leave]'); await nOpen(p, 0);
  assert.deepEqual([(await at()).i, (await at()).hash], [start.i, start.hash]);
  assert.deepEqual(await p.evaluate(() => window.__mark.state().setup.criteria), ['Ideas', 'Organization']);
  await setup(); await press(p, '[data-suadd]'); await press(p, '[data-susave]'); await nOpen(p, 0); assert.equal(await p.evaluate(() => window.__mark.state().setup.criteria.length), 3);
  assert.deepEqual(errors, []); await ctx.close();
});

test('what covers the screen without being a dialog closes on Back too: the name picker, and a to-do opened on a phone', async () => {
  const { p, ctx, errors, at, back } = await open(true), start = await at();
  await press(p, '[data-pick-name]'); await p.waitForSelector('.pk');
  assert.equal((await at()).step, 1);
  await back(); await p.waitForFunction(() => !document.querySelector('.pk'));
  assert.deepEqual([(await at()).i, (await at()).hash], [start.i, GRADES]);
  // Close, its own button, leaves no step behind it
  await press(p, '[data-pick-name]'); await p.waitForSelector('.pk'); await at();
  await press(p, '[data-pk="close"]'); await p.waitForFunction(() => !document.querySelector('.pk'));
  assert.deepEqual([(await at()).i, (await at()).step], [start.i, 0]);

  await p.evaluate(() => { location.hash = '#/todo'; }); await p.waitForSelector('[data-td-new]', { timeout: 20000 });
  await p.type('[data-td-new]', 'Copy the made-up handout'); await p.keyboard.press('Enter');
  await p.waitForSelector('[data-td-row] .tdmain'); const page = await at();
  await press(p, '[data-td-row] .tdmain'); await p.waitForSelector('[data-td-pane]');
  assert.equal((await at()).step, 1);
  await back(); await p.waitForFunction(() => !document.querySelector('[data-td-pane]'));
  assert.deepEqual([(await at()).i, (await at()).hash], [page.i, '#/todo']);
  // beside the list on a computer it is part of the page, so Back leaves the page as it always has
  await p.setViewport({ width: 1440, height: 900 }); await p.reload(); await p.waitForSelector('[data-td-row] .tdmain'); await press(p, '[data-td-row] .tdmain'); await p.waitForSelector('[data-td-pane]');
  assert.equal((await at()).step, 0);
  assert.deepEqual(errors, []); await ctx.close();
});
