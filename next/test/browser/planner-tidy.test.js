// Moving lessons, the timetable's set-up, and the calendar's tidier views: a lesson moved from its menu, a copy that starts on the next
// free period, work due on a weekend, a class with lessons taken off the timetable, the gradebook's classes offered there, breaks as
// one row, the Semester view's first row, and where a new unit starts. Made-up work at the stopped clock (planseed.js, Tuesday
// 27 October 2026). npm run next:browser.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { LESSONS, SETUP, UNITS, lesson } = require('./planseed.js');
const h = harness(before, after);
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = (p, fn, ...a) => p.waitForFunction(fn, { timeout: 8000 }, ...a);
const eventually = async (read, ok, what) => { let x; for (let k = 0; k < 40; k++) { x = await read(); if (x && ok(x)) return x; await wait(150); } assert.fail(what + ': ' + JSON.stringify(x)); };
const day = (p, id, d) => eventually(() => h.lessonInDb(p, id), l => l.slots[0].date === d, id + ' on ' + d);
const press = (p, label, within = 'button') => p.evaluate((l, w) => [...document.querySelectorAll(w)].filter(b => b.textContent.trim() === l).pop().click(), label, within);
const item = async (p, rx) => { await until(p, s => [...document.querySelectorAll('.pop [role^="menuitem"]')].some(b => new RegExp(s).test(b.textContent)), rx); await p.evaluate(s => [...document.querySelectorAll('.pop [role^="menuitem"]')].find(b => new RegExp(s).test(b.textContent)).click(), rx); };
const toastPress = async (p, l) => { await until(p, l => [...document.querySelectorAll('.toast button')].some(b => b.textContent.trim() === l), l); await press(p, l, '.toast button'); };
const cardMenu = async (p, id) => { await p.waitForSelector('[data-cardmenu="' + id + '"]'); await p.$eval('[data-cardmenu="' + id + '"]', b => b.click()); };
const set = (p, sel, v, i = 0) => p.evaluate((sel, v, i) => { const el = document.querySelectorAll(sel)[i]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v, i);
const pick = (p, sel, v) => p.$eval(sel, (el, v) => { const s = el.matches('select') ? el : el.querySelector('select'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const label = (p, l, i = 0) => p.evaluateHandle((l, i) => { const x = [...document.querySelectorAll('main .field')].filter(f => f.querySelector('label')?.textContent === l)[i]; return x && x.querySelector('input,select'); }, l, i);
const done = async p => { assert.deepEqual(p.errors, []); await p.ctx.close(); };
const due = (p, id, name, d) => p.evaluate((id, name, d) => { const l = JSON.parse(localStorage.getItem('gs.lib')); l.classes[0].units[0].items.push({ id, name, classId: 'c1', type: 'sum', due: d }); localStorage.setItem('gs.lib', JSON.stringify(l)); }, id, name, d);

test('Move to another day, from a card’s menu and from the lesson’s own: one press, and Undo', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'calendar/class');
  await cardMenu(p, 'L3'); await item(p, '^Move to another day');
  await p.waitForSelector('[data-move-list] li');
  const rows = await p.$$eval('[data-move-day]', x => x.map(e => [e.dataset.moveDay, e.innerText.replace(/\s+/g, ' ')]));
  assert.deepEqual(rows.slice(0, 3).map(r => r[0]), ['2026-10-27', '2026-11-02', '2026-11-03'], 'the class’s days from today, less the one it is on');
  assert.match(rows[0][1], /1:30 PM.*Reading a poem aloud/); assert.match(rows[1][1], /9:00 AM.*Not planned/);
  await p.click('[data-move-day="2026-11-02"] button');
  await day(p, 'L3', '2026-11-02'); await toastPress(p, 'Undo'); await day(p, 'L3', '2026-10-29');
  // From the lesson page, for the class the page is about; words typed in the editor before it stay.
  await h.open(p, 'lesson/L1/edit/A2/2026-10-26');
  await p.waitForSelector('main .ed-top input'); await set(p, 'main .ed-top input', 'Stress, again');
  await p.click('main [data-focus="lesson-menu"]'); await item(p, '^Move to another day.*Grade 9 English B');
  await p.waitForSelector('[data-move-day="2026-11-04"]'); await p.click('[data-move-day="2026-11-04"] button');
  const l = await eventually(() => h.lessonInDb(p, 'L1'), l => l.slots.some(s => s.classId === 'A2' && s.date === '2026-11-04') && l.title === 'Stress, again', 'moved, with its new title');
  assert.ok(l.slots.some(s => s.classId === 'A1' && s.date === '2026-10-26'), 'the other class keeps its day'); assert.equal(l.slots.length, 2);
  await until(p, () => location.hash === '#/lesson/L1/edit/A2/2026-11-04');
  await toastPress(p, 'Undo');
  await eventually(() => h.lessonInDb(p, 'L1'), l => l.slots.some(s => s.classId === 'A2' && s.date === '2026-10-26'), 'back');
  await done(p);
});

test('On a phone the calendar says how to move and open, and a press on a day opens its week', async () => {
  const p = await h.fresh(390);
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument(() => { const m = window.matchMedia.bind(window); window.matchMedia = q => (q === '(pointer:coarse)' ? { ...m('all'), matches: true, media: q, addEventListener() {}, removeEventListener() {} } : m(q)); });
  await h.open(p, 'calendar/time');
  assert.match(await p.$eval('.calh p', e => e.textContent), /Open a lesson’s menu to move it/);
  await h.open(p, 'calendar/month');
  assert.match(await p.$eval('.calh p', e => e.textContent), /Press a day/);
  await p.evaluate(() => [...document.querySelectorAll('.md:not(.out)')].find(d => d.querySelector('.mdn').textContent === '14').querySelector('.mdn').click());
  await until(p, () => location.hash === '#/calendar/class' && /October 12/.test(document.querySelector('#cal-title').textContent));
  await done(p);
});

test('By time: two lessons on one period both show, each with its title', async () => {
  const p = await h.fresh(1440, { lessons: [...LESSONS, lesson('L9', 'Sonnets by hand', [{ classId: 'A1', date: '2026-10-29' }], {})] });
  await h.open(p, 'calendar/time');
  const [a, b] = await p.evaluate(() => ['L3', 'L9'].map(id => { const e = document.querySelector('.tslot a[data-lesson="' + id + '"]'), r = e.getBoundingClientRect(), t = e.querySelector('b').getBoundingClientRect(); return { x: r.x, r: r.right, y: r.y, title: t.width }; }));
  assert.equal(a.y, b.y); assert.ok(a.r <= b.x, 'side by side'); assert.ok(a.title > 40 && b.title > 40, 'room for the titles: ' + a.title + ', ' + b.title);
  await done(p);
});

test('Work due on a Sunday shows in the week and the month, in a slim column; a weekend with nothing stays away', async () => {
  const p = await h.fresh(1440); await due(p, 'iz', 'Sunday essay', '2026-11-01');
  for (const v of ['class', 'time']) {
    await h.open(p, 'calendar/' + v);
    assert.ok(await p.$eval('.cal', c => c.innerText.includes('Sunday essay')), v);
    const w = await p.$$eval('.cal .hd .dh', x => x.map(e => [e.textContent.trim(), e.getBoundingClientRect().width]));
    assert.equal(w.length, 6); assert.match(w[5][0], /Sun\s*1/); assert.ok(w[5][1] < w[4][1], 'slimmer');
    await p.click('[data-focus="cal-next"]'); await until(p, () => document.querySelectorAll('.cal .hd .dh').length === 5);
    await p.click('[data-focus="cal-today"]');
  }
  // with its class off, By class has nothing to show there
  await h.open(p, 'calendar/class');
  await p.evaluate(() => [...document.querySelectorAll('.filters .chip')].find(b => b.textContent === 'Grade 9 English').click());
  await until(p, () => document.querySelectorAll('.cal .hd .dh').length === 5);
  await p.evaluate(() => [...document.querySelectorAll('.filters .chip')].find(b => b.textContent === 'Grade 9 English').click());
  await h.open(p, 'calendar/month');
  const sw = () => p.$eval('.filters [role="switch"]', b => b.getAttribute('aria-checked'));
  assert.equal(await sw(), 'true'); assert.ok(await p.$eval('.cal.month', c => c.textContent.includes('Sunday essay')));
  await p.click('.filters [role="switch"]'); await until(p, () => document.querySelectorAll('.cal .hd .dh').length === 5);   // her choice stays
  await p.click('[data-focus="cal-next"]'); await wait(200); assert.equal(await sw(), 'false');
  await done(p);
  // a month with nothing on a weekend opens without them; an event of a weekend's own brings its day
  const q = await h.fresh(1440, { setup: { ...SETUP, events: [{ date: '2026-10-29', to: '2026-11-03', label: 'Exam days' }, { date: '2026-11-07', label: 'Book fair' }] } });
  await h.open(q, 'calendar/class'); assert.equal((await q.$$('.cal .hd .dh')).length, 5, 'days that run on over a weekend don’t');
  await q.click('[data-focus="cal-next"]'); await until(q, () => /Sat\s*7/.test(document.querySelector('.cal .hd').textContent) && document.querySelector('.cal').textContent.includes('Book fair'));
  await done(q);
});

test('A class with lessons is asked about before it leaves the timetable, and its lessons are under Not on the timetable, ready to move', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'settings/timetable');
  await p.waitForSelector('main .ttclasses .card');
  const bin = i => p.evaluate(i => document.querySelectorAll('.ttclasses .ccrow')[i].querySelector('[aria-label="Remove class"]').click(), i);
  await bin(1);
  await p.waitForSelector('dialog.dlg[open]');
  assert.match(await p.$eval('dialog.dlg[open] .body', e => e.textContent), /Grade 10 Literature has 2 lessons\. They stay in “All lessons” under “Not on the timetable”\./);
  await press(p, 'Cancel', 'dialog.dlg button'); await until(p, () => !document.querySelector('dialog.dlg[open]'));
  assert.equal((await p.$$('.ttclasses .ccrow')).length, 3);
  await bin(1); await p.waitForSelector('[data-remove-class]'); await p.click('[data-remove-class]');
  await until(p, () => document.querySelectorAll('.ttclasses .ccrow').length === 2);
  await p.click('[data-focus="save-timetable"]');
  await eventually(() => h.kvInDb(p, 'setup'), s => s.classes.length === 2, 'saved');
  await h.open(p, 'calendar/loose');
  await p.waitForSelector('[data-all-loose][aria-pressed="true"]');
  const list = await p.$$eval('.alll .lrow .main', x => x.map(e => e.innerText.replace(/\s+/g, ' ')));
  assert.deepEqual(list, ['Point of view, again Not on the timetable · Oct 28', 'Unreliable narrators Not on the timetable · Oct 27']);
  // moved to a class that is there
  await h.open(p, 'calendar/class'); await cardMenu(p, 'L5'); await item(p, '^Move to another day');
  await p.waitForSelector('dialog.sheet select'); await pick(p, 'dialog.sheet select', 'A2');
  await p.waitForSelector('[data-move-day="2026-10-28"]'); await p.click('[data-move-day="2026-10-28"] button');
  await eventually(() => h.lessonInDb(p, 'L5'), l => l.slots[0].classId === 'A2', 'on the class picked');
  await done(p);
});

test('An empty timetable offers the gradebook’s classes; a second time lands on the next day; a break is one row, kept a day at a time', async () => {
  const p = await h.fresh(1440, { setup: { classes: [], daysOff: [], events: [] }, lessons: [], units: [] });
  await h.open(p, 'settings/timetable');
  await p.waitForSelector('[data-add-mine]');
  assert.deepEqual(await p.$$eval('[data-add-mine]', x => x.map(b => b.textContent)), ['Add Grade 9 English', 'Add Grade 10 Literature']);
  await p.click('[data-add-mine="Grade 9 English"]');
  await until(p, () => document.querySelectorAll('[data-add-mine]').length === 1 && document.querySelector('.ttclasses .ccrow input').value === 'Grade 9 English');
  const add = () => p.click('.addmeet button');
  await add(); await (await label(p, 'Starts')).evaluate(e => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '10:15'); e.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(100); for (let k = 0; k < 5; k++) { await add(); await wait(60); }
  // Name and Course line up, the bin is beside them, and the button has room above it
  const box = await p.evaluate(() => { const y = e => e.getBoundingClientRect(), r = document.querySelector('.ccrow'), i = [...r.querySelectorAll('input')].map(y), m = [...document.querySelectorAll('.mrow')].map(y), b = y(r.querySelector('button')); return { a: i[0].y, b: i[1].y, mid: i[0].y + i[0].height / 2, bin: b.y + b.height / 2, gap: y(document.querySelector('.addmeet button')).y - m[m.length - 1].bottom, between: m[1].y - m[0].bottom }; });
  assert.equal(box.a, box.b); assert.ok(Math.abs(box.mid - box.bin) <= 3, 'the bin beside the boxes: ' + JSON.stringify(box)); assert.ok(box.gap >= 8 && box.between >= 6, JSON.stringify(box));
  
  await p.evaluate(() => document.querySelectorAll('.dlist')[0].lastElementChild.querySelector('button').click()); await wait(100);
  const inDates = async (i, v) => { await p.evaluate((i, v) => { const el = document.querySelectorAll('.dlist')[0].querySelectorAll('input')[i]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, i, v); await wait(60); };
  await inDates(0, '2026-12-21'); await inDates(1, '2027-01-01'); await inDates(2, 'Winter break');
  await p.click('[data-focus="save-timetable"]');
  const s = await eventually(() => h.kvInDb(p, 'setup'), s => s.classes.length === 1, 'saved');
  assert.deepEqual(s.classes[0].meets.map(m => [m.dow, m.start]), [[1, '10:15'], [2, '10:15'], [3, '10:15'], [4, '10:15'], [5, '10:15'], [1, '10:15']]);
  assert.equal(s.daysOff.length, 10); assert.deepEqual(s.daysOff[0], { date: '2026-12-21', label: 'Winter break' }); assert.deepEqual(s.daysOff[9], { date: '2027-01-01', label: 'Winter break' });
  assert.ok(!s.daysOff.some(d => ['2026-12-26', '2026-12-27'].includes(d.date)), 'one a weekday');
  // read again it is one row still, and a day already there keeps its own when another is added
  await h.open(p, 'settings/timetable'); await p.waitForSelector('.dlist .drow');
  assert.deepEqual(await p.$$eval('.dlist', x => [...x[0].querySelectorAll('.drow')].map(r => [...r.querySelectorAll('input')].map(i => i.value))), [['2026-12-21', '2027-01-01', 'Winter break']]);
  await inDates(1, '2026-12-23'); await p.click('[data-focus="save-timetable"]');
  await eventually(() => h.kvInDb(p, 'setup'), s => s.daysOff.length === 3, 'a shorter break');
  await done(p);
});

test('Semester: this week first with the past folded, room around the words, and nothing asked for after the last week', async () => {
  const p = await h.fresh(1440, { setup: { ...SETUP, semEnd: '2026-10-29' } });
  await h.open(p, 'calendar/semester');
  await p.waitForSelector('.ahead [data-gap]');
  assert.match(await p.$eval('.ahh .mute', e => e.textContent), /^2 classes/, 'tomorrow and Thursday, not Friday or next week');
  assert.equal(await p.$eval('.sem [data-wk]', e => e.dataset.wk), '2026-10-26');
  assert.equal(await p.$eval('[data-sem-past]', b => b.textContent), 'Show past weeks (8)');
  await p.click('[data-sem-past]'); await until(p, () => document.querySelector('.sem [data-wk]').dataset.wk === '2026-08-31');
  const pad = await p.evaluate(() => { const g = s => getComputedStyle(document.querySelector(s)); return [g('.ahead').paddingLeft, g('.sem .cell').paddingLeft, g('.gaps li').columnGap]; });
  assert.deepEqual(pad, ['16px', '8px', '8px']);
  await done(p);
  // a last day that is a Monday is a last week, as a setup file keeps it
  const q = await h.fresh(1440, { setup: { ...SETUP, semEnd: '2026-10-26' } });
  await h.open(q, 'calendar/semester'); await q.waitForSelector('.ahead [data-gap]');
  assert.match(await q.$eval('.ahh .mute', e => e.textContent), /^3 classes/, 'to that Friday');
  await done(q);
});

test('A new unit starts after the course’s last one; put over another, the sheet says which and until when', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'calendar/semester'); await p.click('[data-sem-new]');
  await p.waitForSelector('[data-unit-start]');
  const start = () => p.$eval('select[data-unit-start]', s => s.value), said = () => p.$eval('select[data-unit-start]', s => s.closest('.field').querySelector('.hint')?.textContent || '');
  assert.equal(await start(), '2026-11-16'); assert.equal(await said(), '');
  await pick(p, 'select[data-unit-start]', '2026-10-26'); await until(p, () => document.querySelector('.unitedit .hint'));
  assert.equal(await said(), 'Unit 2: Poetry runs until Nov 13');
  await done(p);
  // another course picked: its own next week
  const q = await h.fresh(1440, { units: UNITS.map(u => (u.id === 'U3' ? { ...u, weeks: u.weeks.slice(0, 2) } : u)) });
  await h.open(q, 'calendar/semester'); await q.click('[data-sem-new]'); await q.waitForSelector('[data-unit-start]');
  await q.evaluate(() => { const s = document.querySelector('.unitedit select'); s.value = 'Grade 10'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await until(q, () => document.querySelector('select[data-unit-start]').value === '2026-11-02');
  await done(q);
});

test('A copy starts on the class’s next free period, and never lands on the lesson it is made from', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'calendar/class'); await cardMenu(p, 'L2'); await item(p, '^Copy to another');
  await p.waitForSelector('dialog.sheet input[type="date"]');
  const date = () => p.$eval('dialog.sheet input[type="date"]', i => i.value), off = () => p.$eval('[data-focus="copy-make"]', b => b.disabled);
  assert.equal(await date(), '2026-11-02', 'Thursday has a lesson: the Monday after'); assert.equal(await off(), false);
  await set(p, 'dialog.sheet input[type="date"]', '2026-10-27'); await until(p, () => document.querySelector('[data-focus="copy-make"]').disabled);
  await done(p);
  const q = await h.fresh(1440); await h.open(q, 'lesson/L2'); await q.click('main [data-focus="lesson-menu"]'); await item(q, '^Copy to another');
  await q.waitForSelector('dialog.sheet select'); await pick(q, 'dialog.sheet select', 'A2');
  await until(q, () => document.querySelector('dialog.sheet input[type="date"]').value === '2026-10-28');   // the other section's own next one
  await done(q);
});

test('F5 presents with the cursor in a box; the arrow says where it goes; the week counts what the planning pace counts; buttons have room', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'home'); await p.evaluate(() => { location.hash = '#/lesson/L3'; });
  const back = () => p.$eval('[data-focus="lesson-back"]', a => [a.textContent, a.getAttribute('href')]);
  await p.waitForSelector('[data-focus="lesson-back"]'); assert.deepEqual(await back(), ['Home', '#/home']);
  await p.evaluate(() => { location.hash = '#/lesson/L3/edit'; }); await p.waitForSelector('main .ed-top input');
  assert.deepEqual(await back(), ['Home', '#/home'], 'the same from view to view');
  await p.click('main .ed-top input'); await p.keyboard.press('F5');
  await p.waitForSelector('.present'); await p.keyboard.press('Escape');
  await h.open(p, 'class/c1/course'); await p.waitForSelector('.wk.cur .wkh small');
  assert.match(await p.$eval('.wk.cur .wkh small', e => e.textContent), /^2 of 3/); assert.match(await p.$eval('[aria-labelledby="h-pace"] p', e => e.textContent), /^2 of 3/);
  await p.waitForSelector('[data-focus="unit-new-doc"]');
  const gap = await p.evaluate(() => document.querySelector('[data-focus="unit-new-doc"]').getBoundingClientRect().x - document.querySelector('[data-focus="unit-add-file"]').getBoundingClientRect().right);
  assert.ok(gap >= 6, 'Add files and New document: ' + gap);
  await p.evaluate(() => { location.hash = '#/lesson/L3'; }); await until(p, () => document.querySelector('[data-focus="lesson-back"]')?.textContent === 'Grade 9 English'); assert.deepEqual(await back(), ['Grade 9 English', '#/class/c1/course']);
  await h.open(p, 'calendar/class'); await p.evaluate(() => { location.hash = '#/lesson/L3'; }); await until(p, () => document.querySelector('[data-focus="lesson-back"]')?.textContent === 'Calendar');
  await h.open(p, 'calendar/all'); await p.waitForSelector('[data-all-loose]');
  const row = await p.evaluate(() => { const a = document.querySelector('[data-all-find]').getBoundingClientRect(), b = document.querySelector('[data-all-loose]').getBoundingClientRect(); return { gap: b.x - a.right, in: b.y >= a.y && b.bottom <= a.bottom + 1 }; });
  assert.ok(row.gap >= 6 && row.in, JSON.stringify(row));
  await done(p);
});
