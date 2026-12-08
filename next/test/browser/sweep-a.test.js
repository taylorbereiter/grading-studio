// The sweep of 8 Dec 2026, group A (rebuild/sweep-1208 findings A1 to A12, but A9): the shell's shortcuts, its dialogs and toasts, the welcome
// and Settings. Ctrl Shift Z redoes; shortcuts work from a slider but not through an open dialog or the welcome; a toast's Undo can be
// pressed over a sheet; a sheet starts in its field, and gives the keyboard back to what opened it; the welcome keeps the work that
// came in from her folder while she was being asked; a teacher from before the welcome keeps her words when a setting changes;
// Timetable keeps what she changed when she leaves it; Find lists Dark mode once.
// npm run next:browser. Every person here is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');
const { plantPlan } = require('./planseed.js');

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
  await p.setViewport({ width: 1440, height: 900 });
  return p;
}
const ls = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), k);
const until = async (f, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t0 > ms) return v; await new Promise(r => setTimeout(r, 100)); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
const hash = p => p.evaluate(() => location.hash);
const planKv = (p, k) => p.evaluate(k => new Promise(res => { const r = indexedDB.open('gs-lessons'); r.onsuccess = () => { const db = r.result; try { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { res(q.result || null); db.close(); }; q.onerror = () => res(null); } catch { res(null); } }; r.onerror = () => res(null); }), k);
const person = async (p, name) => ((await ls(p, 'gs.school')) || { people: [] }).people.find(x => x.name === name || x.gone);
const mod = async (p, key, shift) => { await p.keyboard.down('Control'); if (shift) await p.keyboard.down('Shift'); await p.keyboard.press(key); if (shift) await p.keyboard.up('Shift'); await p.keyboard.up('Control'); };

test('A5 A3 A6 A1 A4: a sheet starts in its field, plain keys stay out of it, Esc gives the keyboard back; Ctrl Shift Z redoes; a toast\'s Undo is pressed over a sheet', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, gradingSeed()); await plantPlan(p);
  await p.goto(srv.url + 'next/#/school');
  await p.waitForSelector('[data-school-page] [data-schpeople] [data-schpadd="Principal"]', { timeout: 30000 });
  // A5: Add a name starts in the name box, not on the sheet's Close, so what she types goes in
  await p.click('[data-schpadd="Principal"]');
  await p.waitForSelector('dialog[open] input[data-schpname]');
  await until(() => p.evaluate(() => document.activeElement && document.activeElement.matches('input[data-schpname]')), 3000);
  assert.ok(await p.evaluate(() => document.activeElement.matches('input[data-schpname]')), 'the name box has the keyboard: ' + await p.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));
  await p.keyboard.type('Rowan Placeholder');
  assert.equal(await p.$eval('input[data-schpname]', i => i.value), 'Rowan Placeholder');
  // A3: on a button in the sheet, n (To do) and ? (the shortcut list) are not the page's
  await p.focus('dialog[open] footer button');
  await p.keyboard.press('n'); await p.keyboard.press('?');
  await pause(400);
  assert.equal(await hash(p), '#/school', 'the screen stays');
  assert.ok(await p.$('dialog[open] input[data-schpname]'), 'the sheet stays open');
  await p.click('[data-schpok]');
  await p.waitForSelector('[data-schp] .schpname', { timeout: 10000 });
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  // A6: a sheet put away with Esc gives the keyboard back to the button that opened it
  const spot = await p.$eval('[data-schpeople] [data-schpadd]', b => b.dataset.schpadd);
  await p.click(`[data-schpadd="${spot}"]`);
  await p.waitForSelector('dialog[open] input[data-schpname]');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await until(() => p.evaluate(s => document.activeElement && document.activeElement.dataset.schpadd === s, spot), 3000);
  assert.equal(await p.evaluate(() => document.activeElement && document.activeElement.dataset.schpadd), spot, 'focus is back on what opened it');

  // A1: deleted, Ctrl Z puts her back, Ctrl Shift Z deletes her again (not a second undo, which took back adding her)
  const del = async () => {
    await p.click('[data-schp] [aria-haspopup="menu"]'); await p.waitForSelector('.pop [role="menuitem"]');
    await p.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].pop().click());
    await p.waitForFunction(() => !document.querySelector('[data-schp]'));
  };
  await del();
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await mod(p, 'z');
  await p.waitForSelector('[data-schp]', { timeout: 5000 });
  await mod(p, 'z', true);
  await p.waitForFunction(() => !document.querySelector('[data-schp]'), { timeout: 5000 });
  const gone = (await ls(p, 'gs.school')).people;
  assert.ok(gone.some(x => x.gone), 'redone: deleted again, the person she added still kept as deleted: ' + JSON.stringify(gone));
  await mod(p, 'z');
  await p.waitForSelector('[data-schp]', { timeout: 5000 });

  // A4: a toast with Undo, and a sheet opened over it: the toast comes up with the sheet and its Undo can be pressed (the steady
  // look hides toasts: shown again here)
  await p.addStyleTag({ content: '.toasts .toast{display:flex!important}' });
  await del();
  await p.waitForFunction(() => [...document.querySelectorAll('.toast')].some(x => x.querySelector('button')));
  await p.click('[data-schpeople] [data-schpadd="Principal"]');
  await p.waitForSelector('dialog[open] input[data-schpname]');
  const at = await p.evaluate(() => { const b = [...document.querySelectorAll('.toast button')].find(x => !x.classList.contains('x')), r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y); return { x, y, top: !!top && b.contains(top), info: [b.closest('dialog') ? 'in dialog ' + b.closest('dialog').className : 'not in dialog', JSON.stringify(r), top && top.outerHTML.slice(0, 100)].join(' / ') }; });
  assert.ok(at.top, 'Undo is on top, not under the sheet: ' + at.info);
  await p.mouse.click(at.x, at.y);
  assert.ok(await until(() => p.evaluate(() => [...document.querySelectorAll('[data-schp] .schpname')].some(b => /Rowan Placeholder/.test(b.textContent)))), 'Undo brought her back');
  assert.ok(await p.$('dialog[open] input[data-schpname]'), 'the click on the toast did not close the sheet');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('A2 A11: a slider keeps the shortcuts (? opens the list); Find lists Dark mode once', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, gradingSeed());
  await p.goto(srv.url + 'next/#/settings/marking');
  await p.waitForSelector('main input[type="range"]', { timeout: 30000 });
  await p.focus('main input[type="range"]');
  await p.keyboard.press('?');
  await p.waitForFunction(() => location.hash === '#/help/keys', { timeout: 5000 });
  await mod(p, 'k');
  await p.waitForSelector('dialog.cmd[open] input');
  await p.keyboard.type('dark');
  await p.waitForFunction(() => [...document.querySelectorAll('dialog.cmd [role="option"]')].some(x => x.textContent === 'Dark mode'));
  assert.equal(await p.$$eval('dialog.cmd [role="option"]', l => l.filter(x => x.textContent === 'Dark mode').length), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('A3 A7: plain keys stay out of the welcome; work that came in from her folder while she was asked keeps its settings', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), p = await page(ctx, errors);
  await p.goto(srv.url + 'next/#/');
  await p.waitForSelector('[data-welcome] [data-wlc="0"]', { timeout: 30000 });
  await p.type('[data-wlc="0"]', 'Biology 9');
  await p.click('[data-wlnext]');
  await p.waitForSelector('[data-wlway="points"]');
  await p.focus('[data-wlway="points"]');
  await p.keyboard.press('n'); await p.keyboard.press('?');
  await pause(400);
  assert.ok(await p.$('[data-welcome]'), 'the welcome stays');
  assert.ok(['', '#/', '#/home'].includes(await hash(p)), 'the screen behind stays: ' + await hash(p));
  await p.click('[data-wlway="points"]');
  await p.click('[data-wlnext]');
  // her folder from another computer, chosen at the last question: her settings and classes come in (as Bring work in puts them)
  const mine = { sys: 'Canvas', unit: 'Unit plans', ai: 'Gemini', aiOpen: 'tab', grade: { way: 'percent' }, hi: 1760000000000 };
  const setup = { mode: 'rubric', rows: [{ name: 'Ideas', top: 8 }] };
  await p.evaluate((mine, setup) => {
    localStorage.setItem('gs.lib', JSON.stringify({ classes: [{ id: 'k1', name: 'Grade 8 Science', names: ['Ada Example', 'Ben Sample'], units: [] }], loose: { id: '', units: [] }, me: mine }));
    localStorage.setItem('gs.setup', JSON.stringify(setup));
  }, mine, setup);
  await p.click('[data-wlnext]');
  await p.waitForFunction(() => !document.querySelector('[data-welcome]'), { timeout: 10000 });
  const lib = await ls(p, 'gs.lib');
  assert.deepEqual(lib.me, mine, 'her own settings, not the answers');
  assert.deepEqual(await ls(p, 'gs.setup'), setup, 'her last setup stays');
  assert.deepEqual(lib.classes.map(c => c.name), ['Grade 8 Science', 'Biology 9'], 'her classes, and the one she typed');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('A8: a teacher from before the welcome keeps her words when a Focus setting changes', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, gradingSeed());
  await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('gs.lib')); delete l.me; localStorage.setItem('gs.lib', JSON.stringify(l)); localStorage.removeItem('gs.words'); });
  await p.goto(srv.url + 'next/#/settings/focus');
  await p.waitForSelector('[data-shell-nav]', { timeout: 30000 });
  // A8: one timer setting changed
  await p.waitForSelector('[data-fc-len] select, select[data-fc-len]', { timeout: 30000 });
  const sel = (await p.$('select[data-fc-len]')) ? 'select[data-fc-len]' : '[data-fc-len] select';
  const v = await p.$eval(sel, s => [...s.options].map(o => o.value).find(x => x !== s.value));
  await p.select(sel, v);
  const me = await until(async () => { const l = await ls(p, 'gs.lib'); return l.me && l.me.focus && l.me; });
  assert.equal(me.focus.len, +v);
  assert.equal(me.sys, 'ManageBac'); assert.equal(me.unit, 'Atlas'); assert.equal(me.ai, 'Claude');
  const w = await until(() => ls(p, 'gs.words'));
  assert.equal(w.sys, 'ManageBac'); assert.equal(w.ai, 'Claude');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('A10: Timetable keeps what she changed when she leaves it; Load setup file put away unanswered keeps it unsaved', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, gradingSeed()); await plantPlan(p);
  await p.goto(srv.url + 'next/#/settings/timetable');
  await p.waitForSelector('main .ttclasses .ccrow input', { timeout: 30000 });
  const was = await p.$eval('main .ttclasses .ccrow input', i => i.value);
  await p.$eval('main .ttclasses .ccrow input', i => { i.focus(); i.select(); }); await p.keyboard.type('Grade 7 Art');
  await p.waitForFunction(() => document.querySelector('main .savebar [role="status"]').textContent.trim() !== '');
  // the setup file chooser, put away: still unsaved
  const [fc] = await Promise.all([p.waitForFileChooser({ timeout: 5000 }), p.click('main [data-setup-load]')]);
  await fc.cancel(); await pause(300);
  assert.notEqual(await p.$eval('main .savebar [role="status"]', e => e.textContent.trim()), '', 'still says it is not saved');
  // away to Home: kept
  await p.evaluate(() => { location.hash = '#/home'; });
  const s = await until(async () => { const v = await planKv(p, 'setup'); return v && v.classes.some(c => c.name === 'Grade 7 Art') && v; });
  assert.ok(s, 'kept on leaving: ' + JSON.stringify((await planKv(p, 'setup') || {}).classes) + ' ' + errors.join(' | ') + ' ' + await hash(p));
  assert.ok(!s.classes.some(c => c.name === was), 'in place of the old name');
  assert.deepEqual(errors, []);
  await ctx.close();
});
