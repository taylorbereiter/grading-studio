// Stage 8, slice B: the class page, gradebook and students in the new app, row by row against rebuild/audit/gaps.md.
// npm run next:browser. Made-up classes only.

const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, appReady, classPage, pick } = require('../../../test/helpers/app.js');
const { STEADY } = require('../../../test/helpers/steady.js');
const { bookSeed } = require('./classseed.js');

const ROOT = path.join(__dirname, '..', '..', '..');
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
const libOf = p => p.evaluate(() => JSON.parse(localStorage.getItem('gs.lib')));


// Slice B of stage 8 (rebuild/audit/gaps.md, "Class page, gradebook, students"): each test names the rows it closes. Made-up classes only.
// A class with no roster beside the seed's, an assignment due next week with no papers, and time on the timer for one card.
const seedB = () => {
  const seed = bookSeed(), lib = JSON.parse(seed.ls['gs.lib']);
  lib.classes.push({ id: 'c9', name: 'Art 9', names: [], units: [] });
  lib.classes[0].units[0].items.push({ id: 'i20', name: 'Essay plan', classId: 'c1', type: 'sum', due: '2026-11-04' });
  seed.ls['gs.lib'] = JSON.stringify(lib);
  seed.ls['gs.focus'] = JSON.stringify({ days: { '2026-10-20': { s: 1800, p: 3, a: { i3: 1800 }, pa: { i3: 3 } } } });
  return seed;
};
const menu = async (p, trigger, re) => {
  await p.click(trigger);
  await p.waitForFunction(re => [...document.querySelectorAll('.pop [role^="menuitem"]')].some(e => new RegExp(re).test(e.textContent)), {}, re);
  await p.evaluate(re => [...document.querySelectorAll('.pop [role^="menuitem"]')].find(e => new RegExp(re).test(e.textContent)).click(), re);
};
const menuTexts = async (p, trigger) => {
  await p.click(trigger); await p.waitForSelector('.pop [role^="menuitem"]');
  const l = await p.$$eval('.pop [role^="menuitem"]', a => a.map(e => e.textContent));
  await p.focus('.pop [role^="menuitem"]'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.pop [role^="menuitem"]'));
  return l;
};
const paste = (p, sel, text) => p.evaluate((sel, text) => { const dt = new DataTransfer(); dt.setData('text/plain', text); document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, sel, text);

test('B-901 B-037 B-041 B-023 B-038: Class setup in the header; a class with no roster imports its old gradebook and the file becomes the roster; Grading and the sidebar order from the menu; the current app reads it', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/c9');
  await p.waitForSelector('[data-class-setup]', { timeout: 60000 });
  const before = await menuTexts(p, '[data-class-setup]');
  assert.ok(before.some(s => /^Add roster/.test(s)) && before.some(s => /^Import a gradebook/.test(s)) && before.some(s => /^How this class is graded|Grading/.test(s)), before.join(' | '));
  // B-037/B-041: Grading opens before there is a roster
  await menu(p, '[data-class-setup]', 'graded|Grading');
  await p.waitForSelector('dialog[open] [role="radiogroup"], dialog[open] .seg, dialog[open] [data-v]');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  // B-023: the Grades tab of a class with no roster offers the import, and its students become the roster
  await p.goto(srv.url + 'next/#/class/c9/grades');
  await p.waitForSelector('[data-bki-first]', { timeout: 60000 });
  await p.click('[data-bki-first]');
  await p.waitForSelector('dialog[open] [data-bki-paste]');
  await paste(p, 'dialog[open] [data-bki-paste]', ['Student\tColour wheel (10)', 'Testwell, Aria\t8', 'Madeup, Ivo\t9.5'].join('\n'));
  await p.waitForSelector('dialog[open] [data-bki-cols]');
  await p.select('dialog[open] [data-bki-go="1"]', 'new').catch(() => {});
  await p.waitForFunction(() => !document.querySelector('dialog[open] [data-bki-save]').disabled);
  await p.click('dialog[open] [data-bki-save]');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes.find(c => c.id === 'c9').names.length === 2, { timeout: 15000 });
  const c9 = (await libOf(p)).classes.find(c => c.id === 'c9');
  assert.deepEqual(c9.names, ['Aria Testwell', 'Ivo Madeup']);
  assert.equal(c9.units.flatMap(u => u.items).length, 1);
  await p.waitForFunction(() => !document.querySelector('[data-bki-first]') && document.querySelector('.book-wrap'), { timeout: 15000 });
  // B-901: with a roster the menu says Edit roster and no longer offers the import; Move up in the sidebar is one undo step
  await p.goto(srv.url + 'next/#/class/c9');
  await p.waitForSelector('[data-class-setup]', { timeout: 60000 });
  const after = await menuTexts(p, '[data-class-setup]');
  assert.ok(after.some(s => /^Edit roster/.test(s)) && !after.some(s => /^Import a gradebook/.test(s)), after.join(' | '));
  await menu(p, '[data-class-setup]', '^Move up in the sidebar');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes.map(c => c.id).join() === 'c1,c9,c2');
  await menu(p, '[data-class-setup]', '^Edit roster');
  await p.waitForSelector('dialog[open] [data-roster-names]');
  assert.equal(await p.$eval('dialog[open] [data-roster-names]', e => e.value), 'Aria Testwell\nIvo Madeup');
  await p.keyboard.press('Escape');
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.deepEqual(await old.evaluate(() => { const l = window.__gs.state().lib; return [l.classes.map(c => c.id), l.classes[1].names, l.classes[1].units.flatMap(u => u.items).map(i => i.name)]; }), [['c1', 'c9', 'c2'], ['Aria Testwell', 'Ivo Madeup'], ['Colour wheel']]);
  await old.close();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-005 B-006 B-007 B-010 B-002 B-003: a card\'s name opens it; typed-in pill; time spent on the card; a unit with assignments asks before it goes; the due date says what else is due that week', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-wname="i7"]', { timeout: 60000 });
  // B-006: the typed-in card carries the pill; B-005: its name goes to its scores in the gradebook
  assert.ok(await p.$('[data-item="i7"] [data-wtyped]'), 'typed-in pill');
  assert.equal(await p.$('[data-item="i20"] [data-wtyped]'), null);
  assert.equal(await p.$eval('[data-wname="i7"]', e => e.getAttribute('href')), '#/class/c1/grades/type-i7');
  // a card with no papers: its name opens the Bring in menu
  await p.click('[data-wname="i20"]');
  await p.waitForFunction(() => [...document.querySelectorAll('.pop [role^="menuitem"]')].some(e => /folder/i.test(e.textContent)));
  await p.keyboard.press('Escape');
  // a card whose papers are kept: its name opens them
  const kept = await p.$eval('[data-wname="i3"]', e => e.tagName === 'A' ? e.getAttribute('href') : '');
  if (kept) assert.match(kept, /^#\/mark\//);
  // B-007: the time spent grading, from the timer's log
  await p.waitForFunction(() => /30 min so far · about 10 minutes a paper/.test(document.querySelector('[data-item="i3"] .wn small').textContent), { timeout: 15000 });
  await p.click('[data-wname="i7"]');
  await p.waitForFunction(() => location.hash === '#/class/c1/grades');
  await p.waitForSelector('dialog[open]', { timeout: 15000 });
  await p.keyboard.press('Escape');
  // B-002/B-003: New assignment, a date in the week the essay plan is due
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-newasg]', { visible: true, timeout: 60000 });
  await p.$eval('[data-newasg]', e => e.click());   // the cards fill in their counts when the papers' save comes, so press it where it is now
  await p.waitForSelector('dialog[open] [data-asg-due]');
  await p.$eval('dialog[open] input[data-asg-due], dialog[open] [data-asg-due] input', e => { e.value = '2026-11-03'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForFunction(() => /Also due that week: 1 set, 6 papers/.test((document.querySelector('dialog[open] [data-asg-week]') || {}).textContent || ''), { timeout: 15000 });
  await p.$eval('dialog[open] input[data-asg-due], dialog[open] [data-asg-due] input', e => { e.value = '2027-02-10'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForFunction(() => /Nothing else to grade/.test((document.querySelector('dialog[open] [data-asg-week]') || {}).textContent || ''));
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-leave]'); await p.click('[data-leave]');   // a date was put in, so it asks
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  // B-010: a unit with assignments asks first; Cancel keeps it, Delete takes it, Undo brings it back
  const u = (await libOf(p)).classes[0].units[0];
  await menu(p, `[data-umenu="${u.id}"]`, '^Delete unit');
  await p.waitForSelector('dialog[open] [data-udel-ok]');
  assert.match(await p.$eval('dialog[open]', e => e.textContent), new RegExp(u.items.length + ' assignments go with it'));
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.ok((await libOf(p)).classes[0].units.some(x => x.id === u.id), 'Cancel keeps it');
  await menu(p, `[data-umenu="${u.id}"]`, '^Delete unit');
  await p.waitForSelector('dialog[open] [data-udel-ok]'); await p.click('dialog[open] [data-udel-ok]');
  await p.waitForFunction(id => !JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.some(x => x.id === id), {}, u.id);
  await p.evaluate(() => [...document.querySelectorAll('.toast button')].find(b => /Undo/.test(b.textContent)).click());
  await p.waitForFunction(id => JSON.parse(localStorage.getItem('gs.lib')).classes[0].units[0].id === id, {}, u.id);
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.equal(await old.evaluate(() => window.__gs.state().lib.classes[0].units[0].items.length), u.items.length);
  await old.close();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-067 B-068: an address for a class that is not there says so and shows the classes; #/class-named/<name> opens the class by its name', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class-named/grade%2010%20literature');
  await p.waitForFunction(() => location.hash === '#/class/c2', { timeout: 60000 });
  await p.goto(srv.url + 'next/#/class/nope');
  await p.waitForFunction(() => location.hash === '#/classes', { timeout: 60000 });
  await p.waitForFunction(() => /There is no class called “nope”/.test(document.body.textContent));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-055: Google Classroom\'s step 2 takes the ZIP of student work and opens it for marking', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  const { zipSync, strToU8 } = require('fflate');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-gcz-')), f = path.join(dir, 'Poster.zip');
  fs.writeFileSync(f, zipSync({ 'Poster/Aria Testwell - Poster.txt': strToU8('My poster'), 'Poster/Ivo Madeup - Poster.txt': strToU8('Another poster') }));
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/new');
  await p.waitForSelector('[data-roster-gc]', { timeout: 60000 });
  await p.click('[data-roster-gc]');
  await p.waitForSelector('[data-gc] [data-gc-zip]');
  const [chooser] = await Promise.all([p.waitForFileChooser(), p.click('[data-gc] [data-gc-zip]')]);
  await chooser.accept([f]);
  await p.waitForFunction(() => /^#\/mark\//.test(location.hash), { timeout: 30000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-029 B-030 B-032 B-031 B-033 B-034 B-035: a student\'s page for any term or the whole year, previous and next by button and arrow key, by-type bars, every assignment strip, against the class, rubric rows', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const old = await page(ctx, errors);
  await old.goto(srv.url + 'blank'); await plant(old, seedB());
  await old.goto(srv.url); await appReady(old);
  // the rubric rows the current app finds for the second student, across the year's summatives
  const rowsMain = await old.evaluate(async () => { const g = window.__gs, l = g.state().lib, c = l.classes[0], cols = g.bkClassCols(c, await g.bkLoad()), n = c.names[1];
    const names = new Set(); for (const p of g.chRowAvgs(c, cols.filter(x => x.termId === 't1'), n)) for (const e of p.by.values()) names.add(e.name); return [...names]; });
  await old.close();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'next/#/class/c1/people/2');
  await p.waitForSelector('[data-stu-strip]', { timeout: 60000 });
  assert.equal(await p.$eval('[data-stu-pos]', e => e.textContent), '2 of 6');
  // B-030: Next and Previous
  await p.click('[data-stu-next]'); await p.waitForFunction(() => location.hash === '#/class/c1/people/3');
  await p.waitForFunction(() => document.querySelector('[data-stu-pos]').textContent === '3 of 6');
  // B-032: Left and Right, not while typing in a box
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.press('ArrowLeft'); await p.waitForFunction(() => location.hash === '#/class/c1/people/2');
  await p.focus('[data-roster-find]'); await p.keyboard.press('ArrowRight'); await new Promise(r => setTimeout(r, 300));
  assert.equal(await p.evaluate(() => location.hash), '#/class/c1/people/2', 'arrow keys in the search box stay there');
  await p.evaluate(() => document.activeElement.blur());
  // B-031: each counted type with the class average, and formatives' feedback
  await p.waitForSelector('[data-stu-type="sum"] em');
  assert.ok(await p.$('[data-stu-fb]'), 'feedback given on formatives');
  // B-033: the term's assignments as blocks; B-029: the whole year adds the next term's
  const strip = () => p.$$eval('[data-stu-strip] .stsi b', a => a.map(e => e.textContent));
  assert.ok(!(await strip()).includes('Moved quiz'));
  await p.click('[data-stu-terms] [data-v="*"]');
  await p.waitForFunction(() => [...document.querySelectorAll('[data-stu-strip] .stsi b')].some(e => e.textContent === 'Moved quiz'));
  assert.equal(await p.$eval('[data-kpi="avg"] span', e => e.textContent), 'Average this year');
  await p.click('[data-stu-terms] [data-v="t1"]');
  await p.waitForFunction(() => ![...document.querySelectorAll('[data-stu-strip] .stsi b')].some(e => e.textContent === 'Moved quiz'));
  // B-034: the student's line over the class's middle half
  assert.ok(await p.$('[data-stu-line] svg polygon, [data-stu-line] svg rect.band'), 'the band is drawn');
  // B-035: the same rubric rows as the current app
  const rowsNew = await p.$$eval('[data-stu-row]', a => a.map(e => e.getAttribute('data-stu-row')));
  assert.deepEqual(rowsNew.sort(), rowsMain.sort());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-026 B-027 B-028 B-061 B-062: paste IDs and emails into the roster, type details down the list, add and remove another spelling; the current app reads them', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  const N = (await libOf(p)).classes[0].names;
  await p.goto(srv.url + 'next/#/class/c1/people/1');
  await p.waitForSelector('[data-roster-menu]', { timeout: 60000 });
  // B-026: Paste IDs and emails…; B-027: Cancel leaves everything, Fill in fills those on the roster
  await menu(p, '[data-roster-menu]', '^Paste IDs and emails');
  await p.waitForSelector('dialog[open] [data-paste-in]');
  await p.click('dialog[open] [data-paste-cancel]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await menu(p, '[data-roster-menu]', '^Paste IDs and emails');
  await p.waitForSelector('dialog[open] [data-paste-in]');
  await p.$eval('dialog[open] [data-paste-in]', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [N[0] + ',109001,first@example.org', N[2] + ',109003', 'Zed Nobody,100000,zed@example.org'].join('\n'));
  await p.click('dialog[open] [data-paste-fill]');
  await p.waitForFunction(n => { const i = JSON.parse(localStorage.getItem('gs.lib')).classes[0].info || {}; return (i[n] || {}).id === '109001'; }, {}, N[0]);
  await p.waitForFunction(() => /Filled in 2 students\. Not on the roster: Zed Nobody/.test(document.body.textContent), { timeout: 10000 });
  // B-028: details typed down the list, each kept when the box is left
  await menu(p, '[data-roster-menu]', '^Fill in details');
  await p.waitForSelector(`dialog[open] [data-fill="email"][data-fill-who="${N[1]}"]`);
  await p.evaluate(() => { window.__toasts = []; new MutationObserver(() => document.querySelectorAll('.toast').forEach(e => window.__toasts.push(e.textContent))).observe(document.body, { childList: true, subtree: true }); });
  await p.type(`dialog[open] [data-fill="id"][data-fill-who="${N[1]}"]`, 'S 9002'); await p.keyboard.press('Tab');
  await p.keyboard.type('second@example.org'); await p.keyboard.press('Tab');
  await p.keyboard.type('MYP 3'); await p.keyboard.press('Tab');
  await p.waitForFunction(n => { const i = (JSON.parse(localStorage.getItem('gs.lib')).classes[0].info || {})[n] || {}; return i.id === 'S9002' && i.email === 'second@example.org' && i.prev === 'MYP 3'; }, {}, N[1]);
  // each box saved once, when left: no "doesn’t look like an email" while the address was being typed (a save per key said it at every letter)
  assert.ok(!/doesn’t look like an email/.test(await p.evaluate(() => window.__toasts.join(' '))), 'no email warning while typing');
  await p.click('dialog[open] [data-fill-done]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  // B-062: another spelling added; B-061: one taken away
  await p.click('[data-sp-add]'); await p.waitForSelector('dialog[open] [data-sp-input]');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('dialog[open] [data-sp-input], dialog[open] [data-sp-input] input'));
  await p.keyboard.type('Tess W.'); await p.keyboard.press('Enter');
  await p.waitForSelector('[data-spelling="Tess W."]');
  await p.click('[data-sp-add]'); await p.waitForSelector('dialog[open] [data-sp-input]');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('dialog[open] [data-sp-input], dialog[open] [data-sp-input] input'));
  await p.keyboard.type('T. Testwell'); await p.click('dialog[open] [data-sp-ok]');
  await p.waitForSelector('[data-spelling="T. Testwell"]');
  await p.click('[data-spelling="Tess W."] [data-sp-drop]');
  await p.waitForFunction(n => JSON.stringify(((JSON.parse(localStorage.getItem('gs.lib')).classes[0].info || {})[n] || {}).other) === '["T. Testwell"]', {}, N[0]);
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  const main = await old.evaluate(N => { const c = window.__gs.state().lib.classes[0], i = n => c.info[n] || {}; return [i(N[0]).id, i(N[0]).email, i(N[0]).other, i(N[1]).id, i(N[1]).email, i(N[1]).prev, i(N[2]).id]; }, N);
  assert.deepEqual(main, ['109001', 'first@example.org', ['T. Testwell'], 'S9002', 'second@example.org', 'MYP 3', '109003']);
  await old.close();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-017 B-018: a name in the charts\' every-student table and in the learning goals table opens that student\'s page', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('[data-open-charts]', { timeout: 60000 });
  await p.click('[data-open-charts]'); await p.waitForSelector('[data-heat-stu]');
  const name = await p.$eval('[data-heat-stu]', e => e.textContent), href = await p.$eval('[data-heat-stu]', e => e.getAttribute('href'));
  const N = (await libOf(p)).classes[0].names;
  assert.equal(href, '#/class/c1/people/' + (N.indexOf(name) + 1));
  await p.click('[data-heat-stu]');
  await p.waitForFunction(h => location.hash === h, {}, href);
  await p.waitForFunction(n => (document.querySelector('#h-stu') || {}).textContent === n, {}, name);
  assert.equal(await p.$('dialog[open]'), null, 'the sheet closed');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-020 B-021 C-002 B-022 B-043: how the grade is worked out, the Entry list from a column, Enter in Out of adds the scores, Use another file in the import; the current app reads the new column', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('table.book[data-term="t1"]', { timeout: 60000 });
  // B-020: the explanation opens under the table
  await p.click('[data-book-how] summary');
  const how = await p.$eval('[data-book-how] p', e => (e.offsetParent ? e.textContent : ''));
  assert.match(how, /roster order/); assert.match(how, /term grade weights them/); assert.match(how, /never count against/);
  // B-021, C-002: Entry list for this column opens the list on that task
  await p.click('th[data-col="i4"] .colbtn');
  await p.waitForSelector('dialog[open] [data-col-entry]');
  const popup = new Promise(r => ctx.once('targetcreated', async tg => r(await tg.page())));
  await p.click('dialog[open] [data-col-entry]');
  const w = await popup;
  await w.waitForSelector('[data-mb] [data-mb-task]');
  assert.equal(await w.$eval('[data-mb-task]', e => e.value), 'i4');
  assert.equal(await p.$('dialog[open] [data-col-box]'), null, 'the column box closed');
  await w.close();
  // B-022: Enter in the Out of box adds the column
  await p.click('[data-book-add]');
  await p.waitForSelector('dialog[open] [data-add]');
  await p.type('dialog[open] input[data-add-name]', 'Enter quiz');
  const vs = await p.$$('dialog[open] [data-add-v]'); await vs[0].type('9');
  await p.$eval('dialog[open] [data-add-max]', e => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); }); await p.type('dialog[open] [data-add-max]', '12'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('dialog[open] [data-add]'));
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.flatMap(u => u.items).some(i => i.name === 'Enter quiz'));
  const it = (await libOf(p)).classes[0].units.flatMap(u => u.items).find(i => i.name === 'Enter quiz');
  assert.ok(it, 'the column was added'); assert.equal(it.typed.max, 12);
  // B-043: Use another file goes back to choosing a file, and a second paste is read
  await menu(p, '[data-book-more]', '^Import a gradebook');
  await p.waitForSelector('dialog[open] [data-bki-paste]');
  await paste(p, 'dialog[open] [data-bki-paste]', ['Student\tFirst file (10)', 'Testwell, Aria\t8'].join('\n'));
  await p.waitForSelector('dialog[open] [data-bki-cols]');
  await p.click('dialog[open] [data-bki-again]');
  await p.waitForSelector('dialog[open] [data-bki-paste]');
  await paste(p, 'dialog[open] [data-bki-paste]', ['Student\tSecond file (10)', 'Testwell, Aria\t7'].join('\n'));
  await p.waitForFunction(() => [...document.querySelectorAll('dialog[open] [data-bki-cols] input')].some(e => e.value === 'Second file'));
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  // the current app reads the column added with Enter
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  const seen = await old.evaluate(async () => { const g = window.__gs, c = g.state().lib.classes[0], cols = g.bkClassCols(c, await g.bkLoad()), col = cols.find(k => k.name === 'Enter quiz'); return col ? [...col.cells.values()].map(k => k.pct) : null; });
  assert.deepEqual(seen, [75]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-011 B-013 B-014 B-015 B-016 B-012: who is moving, where the class stands, rubric rows, summatives against in-class, the spread, each with the current app\'s numbers; the charts for the whole year', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const nums = s => (s || '').match(/\d+(\.\d+)?/g) || [];
  const old = await page(ctx, errors);
  await old.goto(srv.url + 'blank'); await plant(old, seedB());
  await old.goto(srv.url); await appReady(old);
  await classPage(old, 'c1');
  await old.waitForSelector('[data-book="c1"]'); await old.click('[data-book="c1"]');
  await old.waitForSelector('[data-bkterm="t1"]'); await old.click('[data-bkterm="t1"]');
  await old.waitForFunction(() => document.querySelector('[data-bkterm="t1"]').getAttribute('aria-selected') === 'true');
  await pick(old, '[data-ctab="charts"]'); await old.waitForSelector('#bkHeat');
  const was = await old.evaluate(() => { const a = id => (document.getElementById(id) || {}).getAttribute?.('aria-label') || null;
    return { move: a('bkMove'), stacks: a('bkStacks'), rows: a('bkRows'), scatter: a('bkScatter'), spread: [...document.querySelectorAll('#bkSpread .bkiqr')].map(e => e.dataset.tn + ' ' + e.dataset.tv).join(' ') }; });
  await old.close();
  for (const k of ['move', 'stacks', 'rows', 'scatter']) assert.ok(was[k], 'the current app draws ' + k);
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('table.book', { timeout: 60000 });
  if (!(await p.$('table.book[data-term="t1"]'))) { await p.click('.bookbar [data-v="t1"]'); await p.waitForSelector('table.book[data-term="t1"]'); }
  await p.click('[data-open-charts]');
  await p.waitForSelector('dialog[open] [data-chart="spread"] svg');
  const now = await p.evaluate(() => { const a = s => (document.querySelector('dialog[open] ' + s) || {}).getAttribute?.('aria-label') || null;
    return { move: a('[data-move]'), stacks: a('[data-stacks]'), rows: a('[data-rows]'), scatter: a('[data-scatter]'), spread: a('[data-spread]') }; });
  now.spread = now.spread.replace(/(^|\. )[^:]*: /g, ' ');   // the current app names each assignment on its own bar, not in the numbers
  for (const k of ['move', 'stacks', 'rows', 'scatter', 'spread']) assert.deepEqual(nums(now[k]), nums(was[k]), k + ': ' + now[k] + ' / ' + was[k]);
  assert.deepEqual(await p.$$eval('dialog[open] [data-move-row]', a => a.map(e => e.dataset.moveRow)), (was.move.match(/ (up|down) /g) || []).map(s => s.trim()));
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  // B-012: the whole year has its charts too, over every assignment of the year
  await p.click('.bookbar [data-v="*"]');
  await p.waitForSelector('[data-open-charts]');
  await p.click('[data-open-charts]');
  await p.waitForSelector('dialog[open] [data-chart="stacks"] svg');
  const year = await p.$$eval('dialog[open] [data-stack]', a => a.length), term = nums(now.stacks).length;
  assert.ok(year > 0 && (await p.$eval('dialog[open] [data-tile="avg"] span', e => e.textContent)) === 'Average grade', 'the year\'s tiles');
  assert.ok(await p.$('dialog[open] [data-heat]'));
  assert.ok(year >= (now.stacks.match(/\. /g) || []).length + 1, 'every assignment of the year');
  assert.ok(term > 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('H-004: Undo of a unit rename puts back only the name; a class added in another window since stays, and Redo renames it again', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/c1/work');
  const u = (await libOf(p)).classes[0].units[0], was = u.name;
  await p.waitForSelector(`[data-umenu="${u.id}"]`, { timeout: 60000 });
  await menu(p, `[data-umenu="${u.id}"]`, '^Rename');
  await p.waitForSelector('dialog[open] input[data-uname]');
  await p.$eval('dialog[open] input[data-uname]', e => e.select());
  await p.type('dialog[open] input[data-uname]', 'Poems');
  await p.click('dialog[open] [data-uok]');
  await p.waitForFunction(id => JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.find(x => x.id === id).name === 'Poems', {}, u.id);
  // another window adds a class
  const q = await page(ctx, errors);
  await q.goto(srv.url + 'next/#/class/new');
  await q.waitForSelector('dialog[open] [data-roster-name]', { timeout: 60000 });
  await q.type('dialog[open] [data-roster-name]', 'Grade 11 Drama');
  await q.$eval('dialog[open] [data-roster-names]', e => { e.value = 'Hal Pretend\nIvy Notreal'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await q.click('dialog[open] [data-roster-save]');
  await q.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes.some(c => c.name === 'Grade 11 Drama'));
  await q.close();
  // Ctrl+Z in the first window
  await p.bringToFront(); await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  await p.waitForFunction((id, was) => JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.find(x => x.id === id).name === was, {}, u.id, was);
  assert.ok((await libOf(p)).classes.some(c => c.name === 'Grade 11 Drama'), 'the class added in the other window is still there');
  await p.keyboard.down('Control'); await p.keyboard.press('y'); await p.keyboard.up('Control');
  await p.waitForFunction(id => JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.find(x => x.id === id).name === 'Poems', {}, u.id);
  assert.ok((await libOf(p)).classes.some(c => c.name === 'Grade 11 Drama'));
  // the current app reads both
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.deepEqual(await old.evaluate(id => { const l = window.__gs.state().lib; return [l.classes[0].units.find(x => x.id === id).name, l.classes.some(c => c.name === 'Grade 11 Drama')]; }, u.id), ['Poems', true]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('H-021 B-904: Undo of a School link deleted brings back the link on the page at once and keeps a person added in another window since', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.evaluate(() => localStorage.setItem('gs.school', JSON.stringify({ items: [{ id: 'sl1', kind: 'link', name: 'Staff handbook', url: 'https://handbook.example.org/', t: 1 }, { id: 'sn1', kind: 'note', name: 'Bell times', note: 'Ask the office', t: 2 }], order: [], ot: 0 })));
  const sch = q => q.evaluate(() => JSON.parse(localStorage.getItem('gs.school')));
  await p.goto(srv.url + 'next/#/school');
  await p.waitForSelector('[data-sch="sl1"] [data-schmore]', { timeout: 60000 });
  await menu(p, '[data-sch="sl1"] [data-schmore]', '^Delete');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.school')).items.find(i => i.id === 'sl1').gone);
  // another window adds the principal
  const q = await page(ctx, errors);
  await q.goto(srv.url + 'next/#/school');
  await q.waitForSelector('[data-schpadd="Principal"]', { timeout: 60000 });
  await q.click('[data-schpadd="Principal"]');
  await q.waitForSelector('input[data-schpname]');
  await q.type('input[data-schpname]', 'Rowan Placeholder');
  await q.click('[data-schpok]');
  await q.waitForFunction(() => (JSON.parse(localStorage.getItem('gs.school')).people || []).length === 1);
  await q.close();
  await p.bringToFront(); await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  await p.waitForFunction(() => !JSON.parse(localStorage.getItem('gs.school')).items.find(i => i.id === 'sl1').gone);
  assert.deepEqual(((await sch(p)).people || []).map(x => x.name), ['Rowan Placeholder'], 'the person added since stays');
  // B-904: the page shows it at once, and Redo takes it away again
  await p.waitForSelector('[data-sch="sl1"]', { timeout: 5000 });
  await p.keyboard.down('Control'); await p.keyboard.press('y'); await p.keyboard.up('Control');
  await p.waitForFunction(() => !document.querySelector('[data-sch="sl1"]'), { timeout: 5000 });
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  await p.waitForSelector('[data-sch="sl1"]', { timeout: 5000 });
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.deepEqual(await old.evaluate(() => { const s = JSON.parse(localStorage.getItem('gs.school')); return [s.items.filter(i => !i.gone).length, s.people.length]; }), [2, 1]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('H-066: a report comment typed just before the tab is left is kept, and the current app reads it', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  const N = (await libOf(p)).classes[0].names;
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('[data-open-reports]', { timeout: 60000 });
  await p.click('[data-open-reports]');
  await p.waitForSelector('[data-rp-text]');
  await p.focus('[data-rp-text]'); await p.keyboard.press('End'); await p.keyboard.type(' Last words.');
  await p.goto(srv.url + 'blank');   // straight away: the page is left before the 400 ms wait to save
  const reps = await p.evaluate(n => Object.values(((JSON.parse(localStorage.getItem('gs.lib')).classes[0].info || {})[n] || {}).rep || {}).map(r => r.text || ''), N[0]);
  assert.ok(reps.some(x => /Last words\.$/.test(x)), 'kept: ' + JSON.stringify(reps));
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.ok(await old.evaluate(n => Object.values(((window.__gs.state().lib.classes[0].info || {})[n] || {}).rep || {}).some(r => /Last words\.$/.test(r.text || '')), N[0]));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('H-062 H-063: the Assignments tab shows a unit renamed in another window, and the gradebook shows marks another window saved, without leaving the page', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  const lib = await libOf(p), u = lib.classes[0].units[0], N = lib.classes[0].names;
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector(`[data-unit="${u.id}"]`, { timeout: 60000 });
  // H-062: another window renames the unit
  const q = await page(ctx, errors);
  await q.goto(srv.url + 'next/#/class/c1/work');
  await q.waitForSelector(`[data-umenu="${u.id}"]`, { timeout: 60000 });
  await menu(q, `[data-umenu="${u.id}"]`, '^Rename');
  await q.waitForSelector('dialog[open] input[data-uname]');
  await q.$eval('dialog[open] input[data-uname]', e => e.select());
  await q.type('dialog[open] input[data-uname]', 'Renamed elsewhere');
  await q.click('dialog[open] [data-uok]');
  await p.waitForFunction(id => (document.querySelector(`[data-unit="${id}"]`) || {}).textContent?.includes('Renamed elsewhere'), { timeout: 10000, polling: 100 }, u.id);
  // H-063: another window saves marks in a download the way the current app does (the work, then gsc.saved.<id>)
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('table.book', { timeout: 60000 });
  if (!(await p.$('table.book[data-term="t1"]'))) { await p.click('.bookbar [data-v="t1"]'); await p.waitForSelector('table.book[data-term="t1"]'); }
  const cell = () => p.$eval('tr[data-stu="0"] td[data-cell="i3"]', e => e.textContent);
  const was = await cell();
  await q.evaluate(n => { const w = JSON.parse(localStorage.getItem('gs.b.n1')); w.s[n].g = { ...w.s[n].g, rubric: [1, 1, 1], at: Date.now() }; w.t = Date.now(); localStorage.setItem('gs.b.n1', JSON.stringify(w)); localStorage.setItem('gsc.saved.gs.b.n1', 'otherwin:' + Date.now()); }, N[0]);
  await p.waitForFunction(w => document.querySelector('tr[data-stu="0"] td[data-cell="i3"]').textContent !== w, { timeout: 10000, polling: 100 }, was);   // a window behind another draws no frames
  assert.notEqual(await cell(), was);
  await q.close();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('H-028: with the app in German, the gradebook\'s due dates are written the German way from the first page, before any paper is opened', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.evaluate(() => localStorage.setItem('gs.lang', JSON.stringify('de')));
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('[data-open-charts]', { timeout: 60000 });
  const want = await p.evaluate(() => new Date('2026-09-19T12:00:00').toLocaleDateString('de', { month: 'short', day: 'numeric' }));
  const en = await p.evaluate(() => new Date('2026-09-19T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
  await p.click('[data-open-charts]');
  await p.waitForSelector('dialog[open] [data-stacks]');
  const head = await p.$eval('dialog[open] [data-stacks]', e => e.textContent);
  assert.ok(head.includes(want), head + ' has ' + want);
  assert.ok(!head.includes(en), 'not the English ' + en);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('H-047: downloads kept before papers marked were counted get the count from their saved work once the app opens; the current app reads it', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  const metaOf = q => q.evaluate(() => new Promise(res => { const r = indexedDB.open('grading-studio-keep'); r.onsuccess = () => { const g = r.result.transaction('meta').objectStore('meta').getAll(); g.onsuccess = () => { res(g.result); r.result.close(); }; }; }));
  assert.ok((await metaOf(p)).every(m => m.marked == null), 'the seed has no counts');
  await p.goto(srv.url + 'next/#/home');
  await p.waitForFunction(() => new Promise(res => { const r = indexedDB.open('grading-studio-keep'); r.onsuccess = () => { const g = r.result.transaction('meta').objectStore('meta').getAll(); g.onsuccess = () => { res(g.result.every(m => m.marked != null)); r.result.close(); }; }; }), { timeout: 20000, polling: 250 });
  const m = await metaOf(p);
  assert.deepEqual(m.map(x => [x.id, x.marked]), m.map(x => [x.id, 6]), 'every paper was marked in the seed');
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.deepEqual(await metaOf(old), m, 'the current app reads the same rows and leaves them');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-065 B-039: each class page has its own address: attendance for a day or looking back, seating, progress sheets, charts, goals, report comments, missing work', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  const at = async (addr, sel, back) => {
    await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/class/c1/' + addr);
    await p.waitForSelector(sel, { timeout: 15000 });
    await p.waitForFunction(b => location.hash === '#/class/c1/' + b, {}, back);
  };
  await at('people/attendance/2026-10-26', 'dialog[open] [data-att="c1"]', 'people');
  assert.ok(await p.evaluate(() => document.querySelector('dialog[open] [data-att]').textContent.includes('26')), 'that day');
  await at('people/attendance/all', 'dialog[open] [data-att="c1"]', 'people');
  assert.equal(await p.$eval('dialog[open] .attbar [aria-checked="true"], dialog[open] .attbar [aria-pressed="true"]', e => e.textContent), 'Look back', 'looking back');
  await at('people/seating', 'dialog[open] [data-seating], dialog[open] [data-seat-start]', 'people');
  await at('people/sheets', 'dialog[open] [data-pss-sheet]', 'people');
  await at('grades/charts', 'dialog[open] [data-charts]', 'grades');
  await at('grades/goals', 'dialog[open] [data-goals]', 'grades');
  await at('grades/reports', 'dialog[open] [data-rp-text]', 'grades');
  await at('grades/sheets', 'dialog[open] [data-pss-sheet]', 'grades');
  await at('todo/missing', '[data-mis]', 'todo');
  await p.waitForSelector('#h-mis:focus');
  await p.keyboard.down('Shift'); await p.keyboard.press('?'); await p.keyboard.up('Shift');
  await p.waitForSelector('main[data-route="help/keys"] kbd');
  await p.goBack();
  await p.waitForSelector('main[data-route="class/c1/todo"] [data-mis]');
  await p.waitForSelector('#h-mis:focus', { timeout: 5000 });
  await p.keyboard.press('Tab');
  assert.ok(await p.$eval('[data-mis-words]', el => document.activeElement === el), 'after Back, Tab reaches the first Missing work action');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-065: tabbing to Class setup while Missing work is loading keeps focus and scroll there', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  try {
    const p = await page(ctx, errors);
    const seed = seedB(), lib = JSON.parse(seed.ls['gs.lib']);
    lib.todo = { ...lib.todo, items: Array.from({ length: 40 }, (_, i) => ({ id: 'td' + i, x: 'Task ' + i, c: 'c1' })) };
    lib.me = { ...lib.me, tabs: ['missing'] };
    seed.ls['gs.lib'] = JSON.stringify(lib);
    await p.goto(srv.url + 'blank'); await plant(p, seed);
    // The class's tabs share one book, which this page has already, so what is left to wait for is the tab's own code (class/todo.jsx),
    // held back from the start, whenever the page asks for it.
    const outs = Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'dist/meta.json'), 'utf8')).outputs), code = path.basename(outs.find(([, o]) => o.entryPoint === 'next/src/app/class/todo.jsx')[0]);
    const held = []; let holding = true;
    p.on('request', r => { if (holding && r.url().includes(code)) held.push(r); else r.continue(); });
    await p.setRequestInterception(true);
    await p.goto(srv.url + 'next/#/class/c1/work');
    await p.waitForSelector('[id="tab-pin:missing"]');
    await p.waitForSelector('[data-class-setup]');
    await p.click('[id="tab-pin:missing"]');
    await p.waitForSelector('main[data-route="class/c1/todo/missing"] [aria-busy="true"]');
    await p.keyboard.press('Tab');
    const setup = await p.waitForSelector('[data-class-setup]:focus', { timeout: 2000 });
    const top = await p.$eval('main', el => el.scrollTop);
    for (let i = 0; i < 100 && !held.length; i++) await new Promise(r => setTimeout(r, 50));
    assert.ok(held.length, 'the tab is still loading'); holding = false; await Promise.all(held.map(r => r.continue()));
    await p.waitForSelector('main[data-route="class/c1/todo"] [data-mis]');
    const state = await setup.evaluate(el => ({
      setupFocused: document.activeElement === el,
      scroll: document.querySelector('main').scrollTop,
      missingBelow: document.getElementById('h-mis').getBoundingClientRect().top > innerHeight,
    }));
    assert.deepEqual(state, { setupFocused: true, scroll: top, missingBelow: true });
    await p.keyboard.press('Enter');
    await p.waitForSelector('.pop [role^="menuitem"]');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('B-902: Class setup > Pages in the tab row keeps Seating and Missing work beside the five tabs, each opening its tool; one taken out again; the current app shows the same pins', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-class-setup]', { timeout: 60000 });
  assert.equal(await p.$('#tab-pin\\:seating'), null, 'nothing kept yet');
  await menu(p, '[data-class-setup]', '^Pages in the tab row');
  await p.waitForSelector('dialog[open] [data-kt="seating"] [role="switch"]');
  assert.deepEqual(await p.$$eval('dialog[open] [data-kt]', a => a.map(e => e.dataset.kt)), ['attendance', 'seating', 'missing', 'charts', 'goals', 'reports']);
  await p.click('dialog[open] [data-kt="seating"] [role="switch"]');
  await p.waitForFunction(() => document.querySelector('dialog[open] [data-kt="seating"] [role="switch"]').getAttribute('aria-checked') === 'true');
  await p.click('dialog[open] [data-kt="missing"] [role="switch"]');
  await p.waitForFunction(() => (JSON.parse(localStorage.getItem('gs.lib')).me || {}).tabs?.join() === 'seating,missing', { polling: 100, timeout: 10000 });
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.waitForSelector('#tab-pin\\:seating'); await p.waitForSelector('#tab-pin\\:missing');
  await p.click('#tab-pin\\:seating');
  await p.waitForSelector('dialog[open] [data-seat-menu], dialog[open] [data-seat-start]', { timeout: 30000 });
  await p.waitForFunction(() => location.hash === '#/class/c1/people');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.click('#tab-pin\\:missing');
  await p.waitForSelector('[data-mis]', { timeout: 30000 });
  await p.waitForFunction(() => location.hash === '#/class/c1/todo');
  // the current app shows the same two pages in its tab row
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  await classPage(old, 'c1');
  await old.waitForSelector('.ctabs > [data-ctab="seating"]'); await old.waitForSelector('.ctabs > [data-ctab="missing"]');
  await old.close();
  // taken out again
  await menu(p, '[data-class-setup]', '^Pages in the tab row');
  await p.waitForSelector('dialog[open] [data-kt="seating"] [role="switch"][aria-checked="true"]');
  await p.click('dialog[open] [data-kt="seating"] [role="switch"]');
  await p.waitForFunction(() => (JSON.parse(localStorage.getItem('gs.lib')).me || {}).tabs?.join() === 'missing', { polling: 100, timeout: 10000 });
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.getElementById('tab-pin:seating') && document.getElementById('tab-pin:missing'));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-024 B-025 B-057: Report comments has Progress sheets in its bar and the three grade cut-offs in Wording; the draft warning on Progress sheets opens Report comments; the current app reads the cut-offs', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.goto(srv.url + 'next/#/class/c1/grades/reports');
  await p.waitForSelector('dialog[open] [data-rp-words]', { timeout: 60000 });
  // B-025: cut-offs
  await p.click('dialog[open] [data-rp-words]');
  await p.waitForSelector('[data-rp-cut="0"]');
  const was = await p.$$eval('[data-rp-cut]', a => a.map(e => +e.value));
  assert.equal(was.length, 3);
  await p.$eval('[data-rp-cut="1"]', e => { e.value = ''; }); await p.type('[data-rp-cut="1"]', '72');
  await p.click('[data-rp-words-save]');
  await p.waitForFunction(() => ((JSON.parse(localStorage.getItem('gs.lib')).book || {}).rep || {}).cut?.[1] === 72, { polling: 100, timeout: 10000 });
  const cut = await p.evaluate(() => JSON.parse(localStorage.getItem('gs.lib')).book.rep.cut);
  assert.deepEqual(cut, [was[0], 72, was[2]].sort((a, b) => b - a));
  // B-024: Progress sheets from the reports bar
  await p.click('dialog[open] [data-rp-sheets]');
  await p.waitForSelector('dialog[open] [data-pss-sheet]', { timeout: 30000 });
  await p.waitForFunction(() => location.hash === '#/class/c1/grades' && !document.querySelector('[data-reports]'));
  // B-057: the seed's report comments are drafts nobody has looked at; the warning opens Report comments
  await p.waitForSelector('dialog[open] [data-pss-reports]');
  await p.click('dialog[open] [data-pss-reports]');
  await p.waitForSelector('dialog[open] [data-rp-text]', { timeout: 30000 });
  await p.waitForFunction(() => location.hash === '#/class/c1/grades' && !document.querySelector('[data-pss-sheet]'));
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.deepEqual(await old.evaluate(() => window.__gs.rptConf().cut), cut);
  await old.close();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-058: a person on the School page shows how many open to-dos name them, and the count opens To do showing only theirs; the current app counts the same', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.evaluate(() => {
    localStorage.setItem('gs.school', JSON.stringify({ items: [], order: [], ot: 0, people: [{ id: 'p1', at: 1, name: 'Dana Example', role: 'Principal' }, { id: 'p2', at: 1, name: 'Lee Sample', role: 'Librarian' }] }));
    const l = JSON.parse(localStorage.getItem('gs.lib')), t0 = Date.now();
    l.todo = { ...(l.todo || {}), items: [...((l.todo || {}).items || []),
      { id: 'tq1', x: 'Ask about the trip', d: '', c: '', who: '', a: '', rep: '', note: '', done: 0, made: t0, t: t0, ppl: ['p1'] },
      { id: 'tq2', x: 'Send the forms', d: '', c: '', who: '', a: '', rep: '', note: '', done: 0, made: t0, t: t0, ppl: ['p1'] },
      { id: 'tq3', x: 'Old line', d: '', c: '', who: '', a: '', rep: '', note: '', done: t0, made: t0, t: t0, ppl: ['p1', 'p2'] }] };
    localStorage.setItem('gs.lib', JSON.stringify(l));
  });
  await p.goto(srv.url + 'next/#/school');
  await p.waitForSelector('[data-schptd="p1"]', { timeout: 30000 });
  assert.match(await p.$eval('[data-schptd="p1"]', e => e.textContent), /^2 to-dos$/);
  assert.equal(await p.$('[data-schptd="p2"]'), null, 'a done line is not counted');
  await p.click('[data-schptd="p1"]');
  await p.waitForFunction(() => location.hash === '#/todo', { timeout: 30000 });
  await p.waitForFunction(() => { const t = document.body.textContent; return t.includes('Ask about the trip') && t.includes('Send the forms'); }, { timeout: 30000 });
  const old = await page(ctx, errors);
  await old.goto(srv.url + '#/school'); await appReady(old);
  await old.waitForSelector('[data-schptd="p1"]', { timeout: 30000 });
  assert.match(await old.$eval('[data-schptd="p1"]', e => e.textContent), /^2 to-dos$/);
  await old.close();
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-060 B-056: a card dropped on a class in the sidebar goes to that class\'s unit of the same name, a unit dropped there goes to its end, Ctrl+Z takes it back; the current app reads where they went', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  const lib = await libOf(p), c1 = lib.classes[0], c2 = lib.classes[1], u = c1.units[0], it = u.items[0];
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector(`[data-item="${it.id}"]`, { timeout: 60000 });
  const side = `[data-shell-nav] .sclasses a[href="#/class/${c2.id}"]`;
  await p.waitForSelector(side);
  const drag = (from, to) => p.evaluate((from, to) => {
    const dt = new DataTransfer(), a = document.querySelector(from), b = document.querySelector(to);
    a.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
    const ov = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }); b.dispatchEvent(ov);
    const lit = b.classList.contains('over');
    b.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
    return { took: ov.defaultPrevented, lit };
  }, from, to);
  assert.deepEqual(await drag(`[data-item="${it.id}"]`, side), { took: true, lit: true });
  const where = () => p.evaluate(id => { const l = JSON.parse(localStorage.getItem('gs.lib')); for (const c of l.classes) for (const u of c.units) { const x = u.items.find(k => k.id === id); if (x) return [c.id, u.name, x.classId]; } return null; }, it.id);
  await p.waitForFunction((id, cid) => JSON.parse(localStorage.getItem('gs.lib')).classes.find(c => c.id === cid).units.some(u => u.items.some(k => k.id === id)), { polling: 100, timeout: 10000 }, it.id, c2.id);
  assert.deepEqual(await where(), [c2.id, u.name, c2.id]);
  await p.waitForFunction(id => !document.querySelector(`[data-item="${id}"]`), {}, it.id);
  // a unit onto the sidebar
  const u2 = c1.units[1] || c1.units[0];
  await p.waitForSelector(`[data-unit="${u2.id}"] .whead h3`);
  await drag(`[data-unit="${u2.id}"] .whead h3`, side);
  await p.waitForFunction((uid, cid) => { const l = JSON.parse(localStorage.getItem('gs.lib')); const c = l.classes.find(k => k.id === cid); return c.units[c.units.length - 1].id === uid; }, { polling: 100, timeout: 10000 }, u2.id, c2.id);
  // the current app reads it
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.ok(await old.evaluate((uid, cid) => { const c = window.__gs.state().lib.classes.find(k => k.id === cid); return c.units.some(u => u.id === uid); }, u2.id, c2.id));
  await old.close();
  // Ctrl+Z puts the unit back in its class
  await p.bringToFront();
  await p.click('h1'); await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  await p.waitForFunction((uid, cid) => JSON.parse(localStorage.getItem('gs.lib')).classes.find(k => k.id === cid).units.some(u => u.id === uid), { polling: 100, timeout: 10000 }, u2.id, c1.id);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-056: No class says how its assignments reach a class: dragged onto one in the sidebar, or Move to…', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('gs.lib')); l.loose = { ...(l.loose || {}), units: [{ id: 'ul1', name: 'Loose', items: [{ id: 'il1', name: 'A worksheet', classId: '' }] }] }; localStorage.setItem('gs.lib', JSON.stringify(l)); });
  await p.goto(srv.url + 'next/#/class/-/work');
  await p.waitForSelector('[data-loose-say]', { timeout: 60000 });
  assert.match(await p.$eval('[data-loose-say]', e => e.textContent), /sidebar/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-903: the Assignments tab she lands on shows the counts filled in at load without leaving it', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  // the download's card is formative, so its card says how much feedback is given: a count the oldest kept rows lack
  await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('gs.lib')); for (const u of l.classes[0].units) for (const x of u.items) if (x.batchId) x.type = 'fm'; localStorage.setItem('gs.lib', JSON.stringify(l)); });
  // two students' feedback marked complete in the saved work (the current app saves it this way)
  await p.evaluate(() => { const w = JSON.parse(localStorage.getItem('gs.b.n1')); for (const k of Object.keys(w.s).slice(0, 2)) w.s[k].g = { ...w.s[k].g, fb: 1 }; w.t = Date.now() + 1000; localStorage.setItem('gs.b.n1', JSON.stringify(w)); });
  const lib = await libOf(p), it = lib.classes[0].units.flatMap(u => u.items).find(x => x.batchId);
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector(`[data-item="${it.id}"]`, { timeout: 60000 });
  const was = await p.$eval(`[data-item="${it.id}"]`, e => e.textContent);
  await p.waitForFunction(() => new Promise(res => { const r = indexedDB.open('grading-studio-keep'); r.onsuccess = () => { const g = r.result.transaction('meta').objectStore('meta').getAll(); g.onsuccess = () => { res(g.result.every(m => m.marked != null)); r.result.close(); }; }; }), { timeout: 20000, polling: 250 });
  await p.waitForFunction((id, w) => document.querySelector(`[data-item="${id}"]`).textContent !== w, { timeout: 10000 }, it.id, was);
  // the same as a fresh load shows
  const now = await p.$eval(`[data-item="${it.id}"]`, e => e.textContent);
  await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector(`[data-item="${it.id}"]`, { timeout: 60000 });
  await p.waitForFunction((id, now) => document.querySelector(`[data-item="${id}"]`).textContent === now, { timeout: 10000 }, it.id, now);
  assert.match(now, /2 of 6 feedback complete · papers not in this browser/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-905: an MYP student\'s page shows the 1 to 7, the total and each criterion\'s level, never a percent; a level set there is kept and the current app reads it', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('gs.lib')), c = l.classes[0]; Object.assign(c, { way: 'myp', ib: { group: 'sci' } }); c.lv = { t1: { [c.names[0]]: { A: 5, B: 6, C: 7, t: 1 } } }; localStorage.setItem('gs.lib', JSON.stringify(l)); });
  await p.goto(srv.url + 'next/#/class/c1/people/1');
  await p.waitForSelector('[data-myp-stu] [data-kpi="lv-A"]', { timeout: 60000 });
  if (!(await p.$eval('[data-myp-stu] [data-fit-box]', e => e.textContent)).length) throw new Error('no fit box');
  assert.equal(await p.$('[data-kpi="avg"]'), null, 'no percent average');
  assert.equal(await p.$eval('[data-kpi="lv-A"] b', e => e.textContent), '5');
  assert.equal(await p.$eval('[data-kpi="lv-D"] b', e => e.textContent), '–');
  assert.equal(await p.$eval('[data-kpi="grade"] b', e => e.textContent), '–', 'D is still to set');
  // D set from the page: the grade comes
  await p.click('[data-myp-stu] [data-lv="D:4"]');
  await p.waitForFunction(() => document.querySelector('[data-kpi="grade"] b').textContent !== '–', { timeout: 10000 });
  const g = await p.$eval('[data-kpi="grade"] b', e => e.textContent);
  assert.equal(await p.$eval('[data-kpi="total"] b', e => e.textContent), '22');
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  assert.equal(await old.evaluate(() => { const G = window.__gs, c = G.state().lib.classes[0]; return String(G.ibTerm(c.lv.t1[c.names[0]], G.ibCrit(c), G.ibBounds(c)).grade); }), g);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('B-906: an MYP class has Charts on its Grades tab: grades set, the middle grade and levels, the stacks by criterion, the 1 to 7s, each task and how often; the address opens it; the current app counts the same grades', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, seedB());
  await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('gs.lib')), c = l.classes[0]; Object.assign(c, { way: 'myp', ib: { group: 'sci' } });
    c.lv = { t1: { [c.names[0]]: { A: 5, B: 6, C: 7, D: 4, t: 1 }, [c.names[1]]: { A: 3, B: 4, C: 5, D: 6, t: 1 }, [c.names[2]]: { A: 8, t: 1 } } }; localStorage.setItem('gs.lib', JSON.stringify(l)); });
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('[data-open-charts]', { timeout: 60000 });
  await p.click('[data-open-charts]');
  await p.waitForSelector('dialog[open] [data-myp-charts] [data-tile="set"]', { timeout: 30000 });
  const n = await p.evaluate(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].names.length);
  assert.equal(await p.$eval('[data-tile="set"] b', e => e.textContent), `2 of ${n}`);
  assert.equal(await p.$eval('[data-tile="lv-A"] b', e => e.textContent), '5');
  assert.equal(await p.$$eval('[data-myp-stack="set"] .cp-ibstack', a => a.length), 4);
  assert.equal(await p.$$eval('[data-myp-grades] .cp-band', a => a.length), 7);
  assert.equal(await p.$$eval('[data-myp-often] .cp-band', a => a.length), 4);
  assert.equal(await p.$('dialog[open] [data-chart="trend"]'), null, 'not the percent charts');
  const grades = await p.$$eval('[data-myp-grades] .cp-band', a => a.map(e => +e.querySelector('b').textContent));
  // the address opens it too
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open] [data-myp-charts]'));
  await p.goto(srv.url + 'next/#/class/c1/grades/charts');
  await p.waitForSelector('dialog[open] [data-myp-charts]', { timeout: 30000 });
  const old = await page(ctx, errors);
  await old.goto(srv.url); await appReady(old);
  const want = await old.evaluate(() => { const G = window.__gs, c = G.state().lib.classes[0], crit = G.ibCrit(c), bd = G.ibBounds(c);
    return [7, 6, 5, 4, 3, 2, 1].map(g => c.names.filter(n => G.ibTerm((c.lv.t1 || {})[n] || {}, crit, bd).grade === g).length); });
  assert.deepEqual(grades, want);
  assert.equal(want.reduce((a, b) => a + b, 0), 2);
  await old.close();
  assert.deepEqual(errors, []);
  await ctx.close();
});
