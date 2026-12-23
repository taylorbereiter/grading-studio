// Scores that go missing or to the wrong student: a name corrected on the roster, a class list file, scores pasted and typed into
// Add scores, a type changed, and what a gradebook cell reads and says. npm run next:browser. Made-up classes only.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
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


// A class page opened on the made-up class (classseed.js), more: changes to that class before it opens.
const setInput = (p, sel, v) => p.$eval(sel, (e, v) => { e.focus(); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const paste = (p, sel, text) => p.evaluate((sel, text) => { const dt = new DataTransfer(); dt.setData('text/plain', text); document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, sel, text);
async function open(tab, more) {
  const ctx = await browser.createBrowserContext(), errors = [], p = await page(ctx, errors), seed = bookSeed();
  if (more) { const lib = JSON.parse(seed.ls['gs.lib']); more(lib.classes[0], lib); seed.ls['gs.lib'] = JSON.stringify(lib); }
  await p.goto(srv.url + 'blank'); await plant(p, seed);
  await p.goto(srv.url + 'next/#/class/c1/' + tab);
  await p.waitForSelector(tab === 'people' ? '[data-roster-edit]' : 'table.book tbody tr', { timeout: 60000 });
  return { p, errors, done: async () => { assert.deepEqual(errors, []); await ctx.close(); } };
}
const cls = async p => (await libOf(p)).classes[0];
const typed = async (p, id) => { const s = (await cls(p)).units.flatMap(u => u.items).find(i => i.id === id).typed.s; return Object.fromEntries(Object.entries(s).map(([n, { t, ...r }]) => [n, r])); };
const saved = (p, id, name, v, st = '') => p.waitForFunction((id, name, v, st) => { const r = JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.flatMap(u => u.items).find(i => i.id === id).typed.s[name] || {}; return (r.v == null ? null : r.v) === v && (r.st || '') === st; }, { timeout: 10000, polling: 50 }, id, name, v, st);
const toastSays = (p, re) => p.waitForFunction(re => [...document.querySelectorAll('.toasts *')].some(e => new RegExp(re).test(e.textContent)), { timeout: 10000, polling: 50 }, re.source);
const toastPress = (p, label) => p.evaluate(label => { const b = [...document.querySelectorAll('.toasts button')].find(b => b.textContent.trim() === label); if (!b) throw new Error('no ' + label); b.click(); }, label);
const cell = (n, id) => 'tr[data-stu="' + n + '"] td[data-cell="' + id + '"]';
// selects a cell and types over it, one key at a time, as a teacher does
async function type(p, n, id, text, enter = true) { await p.focus(cell(n, id)); await p.keyboard.type(text); if (enter) await p.keyboard.press('Enter'); }
const roster = async p => { await p.click('[data-roster-edit]'); await p.waitForSelector('dialog[open] [data-roster-names]'); };
const names = p => p.$eval('dialog[open] [data-roster-names]', e => e.value);
const NAMES = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', 'Dov Madeup', 'Esme Placeholder', 'Finn Example'];

test('Edit roster: a corrected name is asked about, and the student keeps scores, details, attendance, seat, levels, to-dos and saved marks; one Undo puts it all back', async () => {
  const { p, done } = await open('people', (c, lib) => {
    c.info = { 'Bram Sample': { id: '20260002', email: 'bram@example.com', note: 'Sits near the front', other: ['bsample'] } };
    c.att = { '2026-10-01': { m: { 'Bram Sample': 'a', 'Aria Testwell': 'l' }, n: { 'Bram Sample': 'Flu' } } };
    c.seats = { ...(c.seats || {}), desks: { d1: 'Bram Sample', d2: 'Aria Testwell' }, pins: ['Bram Sample'] };
    c.pred = { t1: { 'Bram Sample': 6 } };
    lib.todo = { ...(lib.todo || {}), items: [{ id: 'x1', c: 'c1', who: 'Bram Sample', text: 'Call home', t: 1 }] };
  });
  const was = await libOf(p), c0 = was.classes[0], NEW = 'Bram Samplewell', scores = c => c.units.flatMap(u => u.items).filter(i => i.typed && i.typed.s['Bram Sample']).map(i => i.id);
  assert.ok(scores(c0).length > 5);
  await p.goto(srv.url + 'next/#/class/c1/grades'); await p.waitForSelector(cell(1, 'i3')); const row = () => p.$$eval('tr[data-stu="1"] td', t => t.map(e => e.textContent)); const rowWas = await row();
  await p.goto(srv.url + 'next/#/class/c1/people'); await p.waitForSelector('[data-roster-edit]');
  await roster(p);
  await setInput(p, 'dialog[open] [data-roster-names]', NAMES.map(n => (n === 'Bram Sample' ? NEW : n)).join('\n'));
  await p.click('dialog[open] [data-roster-save]');
  await p.waitForSelector('dialog[open] [data-rn-yes]');
  assert.equal(await p.$eval('dialog[open] h2', e => e.textContent), 'Is Bram Samplewell the same student as Bram Sample?');
  assert.ok(await p.$eval('[data-rn-yes]', e => e === document.activeElement && e.classList.contains('pri')), 'Same student is the main button');
  // Escape goes back to the list with nothing saved and nothing typed lost
  await p.keyboard.press('Escape'); await p.waitForSelector('dialog[open] [data-roster-names]');
  assert.match(await names(p), /Bram Samplewell/); assert.deepEqual((await cls(p)).names, NAMES);
  await p.click('dialog[open] [data-roster-save]'); await p.waitForSelector('dialog[open] [data-rn-yes]'); await p.click('[data-rn-yes]');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].names[1] === 'Bram Samplewell');
  const now = await libOf(p), c = now.classes[0], bare = r => { const { t, ...x } = r; return x; };
  for (const id of scores(c0)) { const a = c0.units.flatMap(u => u.items).find(i => i.id === id).typed.s, b = c.units.flatMap(u => u.items).find(i => i.id === id).typed.s; assert.deepEqual(bare(b[NEW]), bare(a['Bram Sample']), id); assert.ok(!b['Bram Sample']); assert.deepEqual(bare(b['Aria Testwell'] || {}), bare(a['Aria Testwell'] || {})); }
  assert.deepEqual(c.info[NEW], { id: '20260002', email: 'bram@example.com', note: 'Sits near the front', other: ['bsample', 'Bram Sample'] });
  assert.deepEqual(c.att['2026-10-01'].m, { [NEW]: 'a', 'Aria Testwell': 'l' }); assert.equal(c.att['2026-10-01'].n[NEW], 'Flu');
  assert.equal(c.seats.desks.d1, NEW); assert.deepEqual(c.seats.pins, [NEW]); assert.deepEqual(c.pred, { t1: { [NEW]: 6 } }); assert.equal(now.todo.items.find(x => x.id === 'x1').who, NEW);
  // the row in the gradebook is the same but for the name: marks given on papers are still theirs
  await p.goto(srv.url + 'next/#/class/c1/grades'); await p.waitForSelector(cell(1, 'i3'));
  await p.waitForFunction(w => [...document.querySelectorAll('tr[data-stu="1"] td')].map(e => e.textContent).join('|') === w, { timeout: 20000, polling: 100 }, rowWas.join('|'));
  // and on their page, reached again, Undo takes back the whole of it in one press
  await toastSays(p, /Roster saved/); await toastPress(p, 'Undo');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].names[1] === 'Bram Sample');
  const back = (await libOf(p)).classes[0], strip = x => JSON.parse(JSON.stringify(x, (k, v) => (['t', 'gone', 'at', 'fv', 'v0'].includes(k) || (k === 'v' && v && typeof v === 'object') ? undefined : v)));
  assert.deepEqual(strip(back), strip(c0));
  await done();
});

test('Edit roster: "A different student" gives the new one an empty record; Save with nothing changed changes nothing, comma names included', async () => {
  const odd = ['Elsewhere, Nia', 'Stand-in Omar', 'Pretend, Hal'];
  const { p, done } = await open('people', c => { const m = Object.fromEntries(NAMES.slice(0, 3).map((n, i) => [n, odd[i]])); for (const u of c.units) for (const i of u.items) if (i.typed) i.typed.s = Object.fromEntries(Object.entries(i.typed.s).map(([n, r]) => [m[n] || n, r])); c.names = c.names.map(n => m[n] || n); });
  const raw = await p.evaluate(() => localStorage.getItem('gs.lib'));
  await roster(p); await p.click('dialog[open] [data-roster-save]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.lib')), raw);
  // one student added at the end: every other line stays as it was
  await roster(p); await setInput(p, 'dialog[open] [data-roster-names]', (await names(p)) + '\nNotreal, Ivy'); await p.click('dialog[open] [data-roster-save]');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].names.length === 7);
  assert.deepEqual((await cls(p)).names, [...odd, ...NAMES.slice(3), 'Notreal, Ivy']);
  assert.equal((await typed(p, 'i4'))['Elsewhere, Nia'].v, 18);
  // another student in Finn's place
  await roster(p); await setInput(p, 'dialog[open] [data-roster-names]', (await names(p)).replace('Finn Example', 'Gus Invented')); await p.click('dialog[open] [data-roster-save]');
  await p.waitForSelector('dialog[open] [data-rn-no]'); await p.click('[data-rn-no]');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].names.includes('Gus Invented'));
  const s = await typed(p, 'i4'); assert.ok(!s['Gus Invented']); assert.equal(s['Finn Example'].v, 17, 'the old scores are kept, as they were for a student taken off');
  await done();
});

test('A class list file: names turned round, IDs and emails kept, and what was read is said', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-roster-')), 'list.csv');
  fs.writeFileSync(f, 'Student Name,Student ID,Email\n"Testwell, Aria",20260001,aria@example.com\n"Sample, Bram",20260002,bram@example.com\n"Invented, Gus",20260003,gus@example.com\n');
  const { p, done } = await open('people');
  await roster(p); await (await p.$('[data-roster-input]')).uploadFile(f);
  await p.waitForSelector('[data-roster-said]');
  assert.equal(await p.$eval('[data-roster-said]', e => e.textContent), 'Read 3 students. Student IDs: 3. Emails: 3.');
  assert.equal(await names(p), 'Aria Testwell\nBram Sample\nGus Invented');
  // a typing mistake in the file put right by hand keeps its ID
  await setInput(p, 'dialog[open] [data-roster-names]', 'Aria Testwell\nBram Sample\nGus Inventad\n' + NAMES.slice(2).join('\n'));
  await p.click('dialog[open] [data-roster-save]');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes[0].names.length === 7);
  const c = await cls(p); assert.deepEqual(c.names, ['Aria Testwell', 'Bram Sample', 'Gus Inventad', ...NAMES.slice(2)]);
  assert.deepEqual([c.info['Aria Testwell'], c.info['Bram Sample'].email, c.info['Gus Inventad'].id], [{ id: '20260001', email: 'aria@example.com' }, 'bram@example.com', '20260003']);
  fs.rmSync(path.dirname(f), { recursive: true, force: true });
  await done();
});

const add = async p => { await p.click('[data-book-add]'); await p.waitForSelector('dialog[open] [data-add]'); };
const boxes = p => p.$$eval('dialog[open] [data-add-v]', l => l.map(e => e.value || e.placeholder));
const note = p => p.$eval('[data-add-note]', e => e.textContent);
test('Add scores: a pasted column keeps blank rows, a list is read line by line, and neither blanks a score that is there', async () => {
  const { p, done } = await open('grades');
  await add(p); await p.type('dialog[open] input[data-add-name]', 'Quiz 5');
  await paste(p, '[data-add-paste]', '18\n\n15\n14\n13\n12\n'); await p.waitForSelector('[data-add-note]');
  assert.deepEqual(await boxes(p), ['18', '', '15', '14', '13', '12']); assert.match(await note(p), /^Read 5 of 6\./);
  await paste(p, '[data-add-paste]', '18\n17\n16\n15\n14\n'); await p.waitForFunction(() => /5 scores for 6 students\. Check the last few\./.test(document.querySelector('[data-add-note]').textContent));
  assert.deepEqual(await boxes(p), ['18', '17', '16', '15', '14', '12']);
  await paste(p, '[data-add-paste]', 'Name\tQuiz\nSample, Bram\tm\nAria Testwell\t19.3\nCleo Fixture\tabsent\nDov Madeup\t\nNia Elsewhere\t9\nFinn Example\t10 late');
  await p.waitForFunction(() => /Read 3 of 6/.test(document.querySelector('[data-add-note]').textContent));
  assert.deepEqual(await boxes(p), ['19.5', 'Missing', '16', '15', '14', '10']);
  const said = await note(p); assert.match(said, /left out: Nia Elsewhere/); assert.match(said, /No score read for Cleo Fixture, Dov Madeup/); assert.match(said, /1 score was rounded/);
  await p.click('[data-add-save]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  const it = (await cls(p)).units.flatMap(u => u.items).find(i => i.name === 'Quiz 5');
  assert.deepEqual(NAMES.map(n => [it.typed.s[n].v, it.typed.s[n].st || '']), [[19.5, ''], [null, 'missing'], [16, ''], [15, ''], [14, ''], [10, 'late']]);
  await done();
});

test('Add scores: a click beside it does nothing once something is typed; Escape, X and Cancel ask first; Keep typing and Leave', async () => {
  const { p, done } = await open('grades');
  const items = async () => (await cls(p)).units.flatMap(u => u.items).length, n0 = await items();
  await add(p); await p.mouse.click(40, 500); await p.waitForFunction(() => !document.querySelector('dialog[open]'));   // nothing typed: closes as before
  await add(p); await p.type('dialog[open] input[data-add-name]', 'Quiz 6');
  await p.focus('dialog[open] [data-add-v]'); await p.keyboard.type('18'); await p.keyboard.press('Enter'); await p.keyboard.type('16');
  await p.mouse.click(40, 500); await new Promise(r => setTimeout(r, 200));
  assert.deepEqual((await boxes(p)).slice(0, 2), ['18', '16']); assert.ok(!(await p.$('[data-keep-typing]')));
  const asks = async () => { await p.waitForSelector('[data-keep-typing]'); assert.equal(await p.$eval('dialog.dlg[open] h2', e => e.textContent), 'Leave without saving?'); };
  for (const how of ['Escape', 'Escape', 'Escape', 'x', 'cancel']) {
    if (how === 'Escape') await p.keyboard.press('Escape'); else await p.click(how === 'x' ? 'dialog.sheet[open]>header button' : '[data-add-cancel]');
    await asks();
    if (how === 'Escape') await p.keyboard.press('Escape'); else await p.click('[data-keep-typing]');
    await p.waitForFunction(() => !document.querySelector('[data-keep-typing]')); assert.deepEqual((await boxes(p)).slice(0, 2), ['18', '16'], how);
  }
  await p.keyboard.press('Escape'); await asks(); await p.click('[data-leave]'); await p.waitForFunction(() => !document.querySelector('dialog[open]')); assert.equal(await items(), n0);
  await add(p); await p.type('dialog[open] input[data-add-name]', 'Quiz 6');
  await p.focus('dialog[open] [data-add-v]'); await p.keyboard.type('18'); await p.keyboard.press('Enter'); await p.keyboard.type('16'); await p.keyboard.press('Escape'); await asks();
  assert.ok(await p.$eval('[data-keep-typing]', e => e === document.activeElement)); await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('[data-keep-typing]')); await p.click('[data-add-save]');
  await p.waitForFunction(() => !document.querySelector('dialog[open]')); assert.equal(await items(), n0 + 1);
  const it = (await cls(p)).units.flatMap(u => u.items).find(i => i.name === 'Quiz 6'); assert.deepEqual([it.typed.s['Aria Testwell'].v, it.typed.s['Bram Sample'].v], [18, 16]);
  await done();
});

test('A message still up never covers the question in a small box: it stays at the bottom of the window', async () => {
  const { p, done } = await open('grades');
  // with the movement and the toasts on, which the other tests hide (steady.js): a held animation was the cause
  await p.evaluate(() => { for (const e of document.querySelectorAll('style')) if (/\.toast\{display:none/.test(e.textContent)) e.remove(); });
  await add(p); await p.focus('dialog[open] [data-add-v]'); await p.keyboard.type('17.3'); await p.keyboard.press('Enter'); await toastSays(p, /Rounded to 17\.5/);
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-keep-typing]');
  const [box, msg] = await p.evaluate(async () => { const d = document.querySelector('dialog.dlg[open]'), of = e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }; await Promise.all(d.getAnimations().map(a => a.finished)); return [of(d), of(d.querySelector('.toasts .toast'))]; });
  assert.ok(msg.top >= box.bottom, JSON.stringify([box, msg])); assert.ok(msg.bottom > 820, 'at the bottom of the window');
  await p.click('[data-leave]'); await done();
});

test('Add scores boxes: Enter and the arrows go down and up with the score selected; m, e, l and 18+2 are read; a wrong one holds Save', async () => {
  const { p, done } = await open('grades');
  await add(p); await p.type('dialog[open] input[data-add-name]', 'Quiz 7');
  assert.deepEqual(await p.$eval('dialog[open] [data-add-v]', e => [e.type, e.inputMode]), ['text', 'decimal']);
  await p.focus('dialog[open] [data-add-v]');
  for (const v of ['18+2', 'm', 'e', '14 late', '13']) { await p.keyboard.type(v); await p.keyboard.press('Enter'); }
  const at = () => p.evaluate(() => { const l = [...document.querySelectorAll('[data-add-v]')], e = document.activeElement; return [l.indexOf(e), e.selectionStart, e.selectionEnd, e.value]; });
  assert.deepEqual(await at(), [5, 0, 0, '']);
  await p.keyboard.press('ArrowUp'); assert.deepEqual(await at(), [4, 0, 2, '13']);
  await p.keyboard.type('12'); await p.keyboard.press('ArrowDown'); await p.keyboard.type('what'); await p.click('[data-add-save]');
  await toastSays(p, /isn’t a score.*m for missing, e for excused or l for late/); assert.ok(await p.$('dialog[open] [data-add]')); assert.equal((await at())[0], 5);
  await setInput(p, 'dialog[open] [data-add] tr:nth-child(6) [data-add-v]', '80'); await p.keyboard.press('Enter');
  await toastSays(p, /Finn Example has 80 out of 20\./); await toastPress(p, 'Make it 80%'); await p.waitForFunction(() => /80%|16/.test([...document.querySelectorAll('[data-add-v]')][5].value));
  await p.click('[data-add-save]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  const s = (await cls(p)).units.flatMap(u => u.items).find(i => i.name === 'Quiz 7').typed.s;
  assert.deepEqual(NAMES.map(n => [s[n].v, s[n].st || '', s[n].xc || 0]), [[18, '', 2], [null, 'missing', 0], [null, 'excused', 0], [14, 'late', 0], [12, '', 0], [16, '', 0]]); assert.equal(s['Finn Example'].p, 80);
  await done();
});

test('Edit typed scores: another type, Formative too, keeps every score, and going back gives the same marks', async () => {
  const { p, done } = await open('grades');
  const was = await typed(p, 'i4');
  const edit = async type => {
    await p.click('th[data-col="i4"] .colbtn'); await p.waitForSelector('dialog[open] [data-col-typed]'); await p.click('[data-col-typed]'); await p.waitForSelector('dialog[open] [data-add]');
    await p.evaluate(type => [...document.querySelectorAll('[data-add] [role="radio"]')].find(b => b.textContent.trim() === type).click(), type);
  };
  await edit('Formative'); await p.waitForSelector('[data-fm-kept]'); assert.match(await p.$eval('[data-fm-kept]', e => e.textContent), /feedback only\. The scores are kept/);
  await p.click('[data-add-save]'); await p.waitForFunction(() => !document.querySelector('dialog[open]') && JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.flatMap(u => u.items).find(i => i.id === 'i4').type === 'fm');
  assert.deepEqual(await typed(p, 'i4'), was);
  // Enter on a formative cell with a score under it doesn't drop the score
  await p.focus(cell(0, 'i4')); await p.keyboard.press('Enter'); await toastSays(p, /The scores are kept/); assert.deepEqual(await typed(p, 'i4'), was);
  await edit('Summative'); await p.click('[data-add-save]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.deepEqual(await typed(p, 'i4'), was);
  await done();
});

test('A gradebook cell: "late" keeps the score and marks it late, "/ 20" stands beside it, and a score over the total or rounded is said', async () => {
  const { p, done } = await open('grades');
  await type(p, 1, 'i4', 'late'); await saved(p, 'i4', 'Bram Sample', 15, 'late');
  await type(p, 2, 'i4', '18 late'); await saved(p, 'i4', 'Cleo Fixture', 18, 'late');
  await type(p, 3, 'i4', 'e'); await saved(p, 'i4', 'Dov Madeup', null, 'excused');
  await type(p, 4, 'i4', 'leaf'); await toastSays(p, /Type 18, 18\+2, m for missing, e for excused or l for late/); await saved(p, 'i4', 'Esme Placeholder', 14);
  await type(p, 0, 'i4', '80', false); assert.equal(await p.$eval('[data-cin-max]', e => e.textContent), '/ 20');
  await p.keyboard.press('Enter'); await saved(p, 'i4', 'Aria Testwell', 80); await toastSays(p, /Aria Testwell has 80 out of 20\./);
  await toastPress(p, 'Make it 80%'); await saved(p, 'i4', 'Aria Testwell', 16);
  await type(p, 0, 'i4', '90'); await saved(p, 'i4', 'Aria Testwell', 90); await toastSays(p, /has 90 out of 20/); await toastPress(p, 'Undo'); await saved(p, 'i4', 'Aria Testwell', 16);
  await type(p, 0, 'i4', '17.3'); await saved(p, 'i4', 'Aria Testwell', 17.5); await toastSays(p, /Rounded to 17\.5\. Scores go in half points\./);
  // a pasted block says it once
  await p.focus(cell(0, 'i4'));
  await p.evaluate(s => { const dt = new DataTransfer(); dt.setData('text/plain', '17.3\n16.2\n15'); document.querySelector(s).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, cell(0, 'i4'));
  await saved(p, 'i4', 'Bram Sample', 16, 'late'); await toastSays(p, /2 scores were rounded/);
  await done();
});

test('Import a gradebook says how many scores it rounded', async () => {
  const { p, done } = await open('grades');
  await p.click('[data-book-more]'); await p.waitForFunction(() => [...document.querySelectorAll('.pop [role^="menuitem"]')].some(e => /Import a gradebook/.test(e.textContent)));
  await p.evaluate(() => [...document.querySelectorAll('.pop [role^="menuitem"]')].find(e => /Import a gradebook/.test(e.textContent)).click());
  await p.waitForSelector('[data-bki-paste]');
  await paste(p, '[data-bki-paste]', 'Student\tMap quiz (20)\nAria Testwell\t17.3\nBram Sample\t16\nCleo Fixture\t15.2\nDov Madeup\t14.5');
  await p.waitForSelector('[data-bki-go="1"]'); await p.select('[data-bki-go="1"]', 'new'); await p.waitForSelector('[data-bki-save]:not([disabled])'); await p.click('[data-bki-save]');
  await toastSays(p, /2 scores were rounded to the nearest half point/);
  const s = (await cls(p)).units.flatMap(u => u.items).find(i => /Map quiz/.test(i.name)).typed.s; assert.deepEqual(NAMES.slice(0, 4).map(n => s[n].v), [17.5, 16, 15, 14.5]);
  await done();
});

test('On a phone the same: late is late, a score over the total is said, and Make it % reads it as a percent', async () => {
  const { p, done } = await open('grades');
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await p.reload();
  await p.waitForSelector('[data-ph-col="i4"]', { timeout: 60000 }); await p.tap('[data-ph-col="i4"]'); await p.waitForSelector('[data-ph-in]');
  const put = async (i, v) => { const el = (await p.$$('[data-ph-in]'))[i]; await el.evaluate(e => { e.focus(); e.select && e.select(); }); await p.keyboard.type(v); await p.keyboard.press('Enter'); };
  await put(1, 'late'); await saved(p, 'i4', 'Bram Sample', 15, 'late');
  await put(0, '80'); await saved(p, 'i4', 'Aria Testwell', 80); await toastSays(p, /Aria Testwell has 80 out of 20\./); await toastPress(p, 'Make it 80%'); await saved(p, 'i4', 'Aria Testwell', 16);
  await done();
});

test('Add scores: IDs with scores beside them go to the students with those IDs, whatever the order, and an ID is never a score', async () => {
  const { p, done } = await open('grades', c => { c.info = { 'Aria Testwell': { id: '20260001' }, 'Cleo Fixture': { id: '20260003' } }; });
  await add(p); await p.type('dialog[open] input[data-add-name]', 'Quiz 8');
  await paste(p, '[data-add-paste]', '20260003\t15\n20260009\t9\n20260001\t18\n'); await p.waitForSelector('[data-add-note]');
  assert.deepEqual(await boxes(p), ['18', '', '15', '', '', '']); assert.match(await note(p), /^Read 2 of 3\..*20260009/);
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-leave]'); await p.click('[data-leave]'); await done();
});

test('Add a class from a list file: names, IDs and emails come in right, with nothing logged', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-roster-')), f = path.join(dir, 'list.csv');
  fs.writeFileSync(f, '﻿No.,Name,Class,Student ID,Email\r\n1,"Testwell, Aria",10A,20260001,aria@example.com\r\n2,"Sample, Bram",10A,20260002,bram@example.com\r\n');
  const { p, done } = await open('people');
  await p.goto(srv.url + 'next/#/class/new');
  await p.waitForSelector('dialog[open] [data-roster-names]'); await setInput(p, 'dialog[open] [data-roster-name]', '10A Invented');
  await (await p.$('[data-roster-input]')).uploadFile(f); await p.waitForSelector('[data-roster-said]');
  assert.equal(await names(p), 'Aria Testwell\nBram Sample');
  await p.click('dialog[open] [data-roster-save]'); await p.waitForFunction(() => JSON.parse(localStorage.getItem('gs.lib')).classes.some(c => c.name === '10A Invented'));
  const c = (await libOf(p)).classes.find(c => c.name === '10A Invented');
  assert.deepEqual(c.names, ['Aria Testwell', 'Bram Sample']);
  assert.deepEqual(c.info, { 'Aria Testwell': { id: '20260001', email: 'aria@example.com' }, 'Bram Sample': { id: '20260002', email: 'bram@example.com' } });
  fs.rmSync(dir, { recursive: true, force: true }); await done();
});
