// Lessons that must not go out of sight, and what a teacher wrote or chose that must not be lost: a lesson on a day its class doesn't
// meet, a lesson on two classes, the after-class note, and the presses beside them that used to throw something away.
// Made-up lessons at the stopped clock (planseed.js, Tuesday 27 October 2026). npm run next:browser.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { LESSONS, SETUP, lesson } = require('./planseed.js');
const h = harness(before, after);
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = (p, fn, ...a) => p.waitForFunction(fn, { timeout: 8000 }, ...a);
// What is stored, once it is as asked; the last reading fails the test with what is there instead.
const stored = async (p, id, ok, what) => { let x; for (let k = 0; k < 40; k++) { x = await h.lessonInDb(p, id); if (x && ok(x)) return x; await wait(150); } assert.fail(what + ': ' + JSON.stringify({ slots: x && x.slots, taught: x && x.taught, ready: x && x.ready, titles: x && x.slides.map(s => s.title) })); };
const toastSays = (p, rx) => until(p, s => [...document.querySelectorAll('.toast')].some(e => new RegExp(s).test(e.textContent)), rx.source);
const toastPress = async (p, label) => { await until(p, l => [...document.querySelectorAll('.toast button')].some(b => b.textContent.trim() === l), label); await p.evaluate(l => [...document.querySelectorAll('.toast button')].filter(b => b.textContent.trim() === l).pop().click(), label); };
const state = (p, word) => p.evaluate(w => [...document.querySelectorAll('.lbar .seg button, .lbar [role="radio"], .lbar button')].find(b => b.textContent.trim() === w).click(), word);
const pick = (p, sel, v) => p.$eval(sel, (s, v) => { const el = s.matches('select') ? s : s.querySelector('select'); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const NOTE = '.lside .after textarea', GOT = '[data-focus="got-to"]';
const val = (p, sel) => p.$eval(sel, s => (s.matches('select,textarea') ? s : s.querySelector('select')).value);
const agenda = l => l.slides.find(s => s.layout === 'agenda').title;
const retitled = (l, title) => ({ ...l, slides: l.slides.map(s => (s.layout === 'agenda' ? { ...s, title } : s)) });
const note = (classId, date, text, slide = 3) => ({ classId, date, slide, of: 5, note: text, at: 1792000000000 });
const withL = (id, f) => LESSONS.map(l => (l.id === id ? { ...l, ...f } : l));
const SHARED = [{ classId: 'A1', date: '2026-10-26' }, { classId: 'A2', date: '2026-10-26' }];
const done = async p => { assert.deepEqual(p.errors, []); await p.ctx.close(); };
const drag = (p, id, to) => p.evaluate((id, to) => {
  const a = document.querySelector('.lcw a[data-lesson="' + id + '"]'), b = document.querySelectorAll(to[0])[to[1]], dt = new DataTransfer();
  a.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
  return new Promise(r => setTimeout(() => {
    const can = b.classList.contains('can'), over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }); b.dispatchEvent(over);
    b.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
    r({ can, takes: over.defaultPrevented });
  }, 150));
}, id, to);
// The cell of a class on a day of the By class week: its row by the class's name, the day by its place (Monday 0).
const cell = async (p, name, i) => { const n = await p.evaluate(name => { const rows = [...document.querySelectorAll('[role="row"]')]; return [...document.querySelectorAll('[role="cell"].cc')].indexOf(rows.find(r => r.querySelector('.cc') && r.firstElementChild.textContent.trim() === name)?.querySelector('.cc')); }, name); assert.ok(n >= 0, 'a row for ' + name); return ['[role="cell"].cc', n + i]; };

test('Ready or Draft on a taught lesson: Undo puts the place and the note back', async () => {
  for (const word of ['Ready', 'Draft']) {
    const had = [note('A1', '2026-10-27', 'Stopped at the second stanza')];
    const p = await h.fresh(1440, { lessons: withL('L2', { taught: had }) });
    await h.open(p, 'lesson/L2');
    await p.waitForSelector(NOTE);
    await state(p, word);
    await stored(p, 'L2', l => !l.taught && !!l.ready === (word === 'Ready'), word + ' is kept');
    await toastSays(p, /No longer marked as taught/);
    await toastPress(p, 'Undo');
    const l = await stored(p, 'L2', l => l.taught && l.taught.length === 1, 'the record is back');
    assert.deepEqual(l.taught, had); assert.deepEqual(l.ready, { at: 1792000000000 });
    await until(p, s => document.querySelector(s).value === 'Stopped at the second stanza', NOTE);
    await done(p);
  }
});

test('A note typed and Ready pressed at once: Undo brings that note back', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'lesson/L2');
  await p.waitForSelector(NOTE); await p.click(NOTE); await p.keyboard.type('Two groups still to read');
  await (await p.evaluateHandle(() => [...document.querySelectorAll('.lbar button')].find(b => b.textContent.trim() === 'Draft'))).click();   // a real press: it leaves the box first
  await toastPress(p, 'Undo');
  const l = await stored(p, 'L2', l => l.taught && l.taught[0].note === 'Two groups still to read', 'the note');
  assert.ok(l.ready, 'and Ready, as it was'); await done(p);
});

test('The after-class note is kept as it is typed: without leaving the box, and when the page goes away straight after', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'lesson/L2');
  await p.waitForSelector(NOTE); await p.click(NOTE); await p.keyboard.type('Read the last stanza again');
  await stored(p, 'L2', l => l.taught && l.taught[0].note === 'Read the last stanza again', 'kept while still in the box');
  assert.ok(await p.$eval(NOTE, t => t === document.activeElement), 'the box still has the cursor');
  await p.evaluate(() => { const n = Date.now() + 60000; Date.now = () => n; });   // the clock is stopped here: a minute on
  await p.keyboard.type(' tomorrow');
  await p.reload(); await p.waitForSelector(NOTE);
  await until(p, s => document.querySelector(s).value === 'Read the last stanza again tomorrow', NOTE);
  // to another screen, straight after the last key
  await p.click(NOTE); await p.keyboard.down('Control'); await p.keyboard.press('End'); await p.keyboard.up('Control'); await p.keyboard.type(', first thing');
  await p.evaluate(() => { location.hash = '#/calendar/class'; });
  await stored(p, 'L2', l => l.taught[0].note === 'Read the last stanza again tomorrow, first thing', 'kept on the way out');
  await done(p);
});

test('A note alone does not say the class finished: the place is asked for, and a note taken out again leaves no record', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'lesson/L2');
  await p.waitForSelector(NOTE); await p.click(NOTE); await p.keyboard.type('Ran out of time');
  let l = await stored(p, 'L2', l => l.taught && l.taught[0].note === 'Ran out of time', 'the note');
  assert.equal(l.taught[0].slide, 0, 'where they got to is not known');
  await until(p, () => document.querySelector('.lside .after .ask select')?.selectedOptions[0].textContent === 'Which slide did they get to?');
  assert.ok(await p.evaluate(() => document.querySelector('.after [data-focus="got-to"]').compareDocumentPosition(document.querySelector('.after textarea')) & 4), 'the place is asked above the note');
  assert.ok(!/finished|slide 0/i.test(await p.$eval('main', m => m.innerText)), 'nowhere says finished, or slide 0');
  // the previous version of the Planner reads it as it is, and Home says taught, no slide
  await p.goto(h.srv.url + 'planner.html');
  await until(p, () => window.__planner && Array.isArray(window.__planner.L.lessons) && window.__planner.L.lessons.some(l => l.id === 'L2'));
  assert.deepEqual(await p.evaluate(() => { const l = window.__planner.L.lessons.find(l => l.id === 'L2'); return window.__present.normTaught(l.taught).map(x => [x.classId, x.slide, x.note]); }), [['A1', 0, 'Ran out of time']]);
  await h.open(p, ''); await until(p, () => document.querySelector('main [data-taught]'));
  assert.equal((await p.$eval('main [data-taught]', x => x.textContent)).replace(/^[\s·]+/, '').toLowerCase(), 'taught');
  await h.open(p, 'lesson/L2'); await p.waitForSelector(NOTE);
  await pick(p, GOT, '3');
  l = await stored(p, 'L2', l => l.taught[0].slide === 3, 'the place chosen'); assert.equal(l.taught[0].note, 'Ran out of time');
  await until(p, () => !document.querySelector('.lside .after .ask'));
  await done(p);
  const q = await h.fresh(1440);
  await h.open(q, 'lesson/L2'); await q.waitForSelector(NOTE); await q.click(NOTE); await q.keyboard.type('x');
  await stored(q, 'L2', l => l.taught, 'a note');
  await q.keyboard.press('Backspace');
  await stored(q, 'L2', l => !l.taught, 'no note, no place: no record');
  // the same when the page goes before the emptied box is saved
  await q.keyboard.type('y'); await stored(q, 'L2', l => l.taught, 'a note');
  await q.evaluate(() => { const n = Date.now() + 60000; Date.now = () => n; });
  await q.keyboard.press('Backspace'); await q.reload(); await q.waitForSelector(NOTE);
  await until(q, () => Object.values(JSON.parse(localStorage.getItem('gsp.taughtIn') || '{}').items || {}).every(x => x.f));
  await stored(q, 'L2', l => !l.taught, 'still no record');
  await done(q);
  // the list's own Edit: the note taken out, the place still not chosen, is no record either (never "got to slide 1")
  const e = await h.fresh(1440, { lessons: withL('L2', { taught: [note('A1', '2026-10-27', 'Fire drill', 0)] }) });
  await h.open(e, 'lesson/L2'); await e.waitForSelector('[data-tg="0"] button'); await e.click('[data-tg="0"] button');
  await until(e, () => document.querySelector('.pop [role="menuitem"]')); await e.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(b => b.textContent.trim() === 'Edit').click());
  await e.waitForSelector('dialog[open] input'); await e.focus('dialog[open] input'); await e.keyboard.down('Control'); await e.keyboard.press('a'); await e.keyboard.up('Control'); await e.keyboard.press('Backspace'); await e.click('[data-focus="taught-save"]');
  await stored(e, 'L2', l => !l.taught, 'nothing said, no record'); await done(e);
  // a day with only a note doesn't hide where the class stopped the time before: Present begins there
  const r = await h.fresh(1440, { lessons: withL('L2', { taught: [note('A1', '2026-10-26', '', 3), note('A1', '2026-10-27', 'Fire drill', 0)] }) });
  await h.open(r, 'lesson/L2'); await r.waitForSelector(NOTE);
  await r.evaluate(() => { location.hash = '#/lesson/L2/present/A1/2026-10-27'; });
  await until(r, () => / 3 of 5/.test(document.querySelector('.present .prbar .num')?.textContent || ''));
  await done(r);
});

test('After Present, a note on its own is kept with the slide the class got to', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'lesson/L2'); await p.waitForSelector(NOTE);
  await p.evaluate(() => { location.hash = '#/lesson/L2/present/A1/2026-10-27'; });
  await p.waitForSelector('.present'); await wait(400);
  await p.keyboard.press('ArrowRight'); await until(p, () => / 2 of 5/.test(document.querySelector('.prbar .num').textContent));
  await p.keyboard.press('ArrowRight'); await until(p, () => / 3 of 5/.test(document.querySelector('.prbar .num').textContent));
  await p.evaluate(() => { const n = Date.now() + 9 * 60000; Date.now = () => n; });   // nine minutes on
  await p.keyboard.press('Escape');
  await until(p, () => [...document.querySelectorAll('dialog[open] button')].some(b => b.textContent.trim() === 'Not now'));
  await p.evaluate(() => [...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim() === 'Not now').click());
  await until(p, () => !document.querySelector('.present') && !document.querySelector('dialog[open]'));
  await p.waitForSelector(NOTE); await p.click(NOTE); await p.keyboard.type('Good talk');
  const l = await stored(p, 'L2', l => l.taught && l.taught[0].note === 'Good talk', 'the note');
  assert.equal(l.taught[0].slide, 3); await done(p);
});

test('Turning off sharing takes off the other class only, and Undo gives it back', async () => {
  const slots = [{ classId: 'A1', date: '2026-10-26' }, { classId: 'A2', date: '2026-10-26' }, { classId: 'A1', date: '2026-10-29' }];
  const p = await h.fresh(1440, { lessons: [lesson('S1', 'Two days of sonnets', slots, {})] });
  await h.open(p, 'lesson/S1/lesson/A1/2026-10-26');
  await p.waitForSelector('.lside [role="switch"], .lside input[type="checkbox"]');
  const flip = () => p.evaluate(() => { const s = [...document.querySelectorAll('.lside [role="switch"], .lside input[type="checkbox"]')].find(x => /both|also/i.test((x.closest('label') || x.parentElement).textContent + (x.getAttribute('aria-label') || ''))); s.click(); });
  await flip();
  let l = await stored(p, 'S1', l => l.slots.length < 3, 'taken off');
  assert.deepEqual(l.slots, [slots[0], slots[2]], 'its own class keeps both days');
  await toastSays(p, /Taken off Grade 9 English B/); await toastPress(p, 'Undo');
  l = await stored(p, 'S1', l => l.slots.length === 3, 'back');
  assert.deepEqual(new Set(l.slots.map(s => s.classId + s.date)), new Set(slots.map(s => s.classId + s.date)));
  await done(p);
  // two days of one class is not "given to both"
  const q = await h.fresh(1440, { lessons: [lesson('S2', 'One class, two days', [slots[0], slots[2]], {})] });
  await h.open(q, 'lesson/S2');
  assert.equal(await q.evaluate(() => [...document.querySelectorAll('.lside [role="switch"], .lside input[type="checkbox"]')].some(x => x.checked || x.getAttribute('aria-checked') === 'true')), false);
  await done(q);
});

test('Words typed in the editor and Ready pressed straight after: both are kept', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'lesson/L3/edit');
  await p.waitForSelector('main .ed-form input[data-box="title"]', { timeout: 10000 });
  await p.click('main .ed-form input[data-box="title"]'); await p.keyboard.press('End'); await p.keyboard.type(' at the volta');
  await state(p, 'Ready');
  await wait(1500);   // the editor's own save has run
  const l = await h.lessonInDb(p, 'L3');
  assert.match(l.slides[0].title, / at the volta$/); assert.ok(l.ready, 'still Ready');
  await done(p);
});

test('A day off on a planned day: the save says so and moves the lesson on; until then every calendar view shows it', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'settings/timetable');
  await p.waitForSelector('main .ttset .dlist');
  const off = (await p.$$('main .ttset .dlist'))[0];
  await (await off.$(':scope > div:last-child button')).click();
  const inputs = await (await off.$$('.drow')).pop().$$('input');
  await inputs[0].type('10292026'); await inputs[1].type('Storm day');
  await p.click('main [data-focus="save-timetable"]');
  await toastSays(p, /1 lesson is on a day its class no longer meets/);
  // left as it is: on the calendar, marked, in each view
  for (const v of ['class', 'time', 'month']) {
    await p.evaluate(v => { location.hash = '#/calendar/' + v; }, v);
    await until(p, () => document.querySelector('main a[data-lesson="L3"] [data-tag="noper"]'));
    assert.match(await p.$eval('main a[data-lesson="L3"]', a => a.textContent), /No class this day/);
  }
  // its menu moves it to the next free class (Monday 2 November), and Undo puts it back
  await h.open(p, 'calendar/class');
  const move = async () => { await p.click('.lcw a[data-lesson="L3"]', { button: 'right' }); await until(p, () => [...document.querySelectorAll('.pop [role="menuitem"]')].some(b => b.textContent.includes('Move to the next free class'))); await p.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(b => b.textContent.includes('Move to the next free class')).click()); };
  await move();
  let l = await stored(p, 'L3', l => l.slots[0].date === '2026-11-02', 'moved on');
  await toastPress(p, 'Undo');
  l = await stored(p, 'L3', l => l.slots[0].date === '2026-10-29', 'back on its day');
  await done(p);
});

test('The timetable’s save moves the lesson with one press, for a class that lost a day too', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'settings/timetable');
  await p.waitForSelector('main .ttset .dlist');
  const off = (await p.$$('main .ttset .dlist'))[0];
  await (await off.$(':scope > div:last-child button')).click();
  const inputs = await (await off.$$('.drow')).pop().$$('input');
  await inputs[0].type('10292026'); await inputs[1].type('Storm day');
  await p.click('main [data-focus="save-timetable"]');
  await toastPress(p, 'Move to the next free class');
  await stored(p, 'L3', l => l.slots[0].date === '2026-11-02', 'moved on');
  await done(p);
});

test('Lessons of a class no longer on the timetable, and on a weekend, stay on the calendar', async () => {
  const setup = { ...SETUP, classes: SETUP.classes.filter(c => c.id !== 'B1') };
  const p = await h.fresh(1440, { setup, lessons: [...LESSONS, lesson('W1', 'Saturday workshop', [{ classId: 'A1', date: '2026-10-31' }], {})] });
  for (const v of ['class', 'time', 'month']) {
    await h.open(p, 'calendar/' + v);
    assert.ok(await p.$('main a[data-lesson="L4"]'), v + ': the lesson of the class taken off');
    assert.ok(await p.$('main a[data-lesson="W1"]'), v + ': the lesson on a Saturday');
  }
  await done(p);
});

test('Dragging: only a day the class meets takes the lesson, and Undo puts a move back', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'calendar/class');
  const bad = await drag(p, 'L5', await cell(p, 'Grade 10 Literature', 0));   // B1 has no Monday
  assert.deepEqual(bad, { can: false, takes: false }); await wait(400);
  assert.deepEqual((await h.lessonInDb(p, 'L5')).slots, [{ classId: 'B1', date: '2026-10-28' }]);
  const good = await drag(p, 'L5', await cell(p, 'Grade 10 Literature', 4));
  assert.deepEqual(good, { can: true, takes: true });
  let l = await stored(p, 'L5', l => l.slots[0].date === '2026-10-30', 'moved to Friday');
  await toastSays(p, /Moved to/); await toastPress(p, 'Undo');
  l = await stored(p, 'L5', l => l.slots[0].date === '2026-10-28', 'back on Wednesday');
  await until(p, () => document.querySelector('a[data-lesson="L5"]'));
  await done(p);
});

test('A copy to a day the class does not meet says so first', async () => {
  const p = await h.fresh(1440, { lessons: LESSONS.map(l => (l.id === 'L3' ? retitled(l, '10/29 Agenda') : l)) });
  for (const from of ['card', 'lesson']) {
    if (from === 'card') { await h.open(p, 'calendar/class'); await p.click('.lcw a[data-lesson="L3"]', { button: 'right' }); }
    else { await h.open(p, 'lesson/L3'); await p.click('main [data-focus="lesson-more"], main button[aria-haspopup="menu"]'); }
    await until(p, () => [...document.querySelectorAll('.pop [role="menuitem"]')].some(b => /Copy to another class/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(b => /Copy to another class/.test(b.textContent)).click());
    await p.waitForSelector('dialog.sheet input[type="date"]');
    const set = d => p.$eval('dialog.sheet input[type="date"]', (i, d) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, d); i.dispatchEvent(new Event('input', { bubbles: true })); }, d);
    await set('2026-11-06'); await p.waitForSelector('[data-focus="copy-warn"]');   // a Friday
    await set('2026-11-05'); await until(p, () => !document.querySelector('[data-focus="copy-warn"]'));
  }
  // the copy's agenda is for its own day; the first lesson's is as it was
  await p.click('[data-focus="copy-make"]');
  await until(p, () => /^#\/lesson\/(?!L3)/.test(location.hash));
  const id = await p.evaluate(() => location.hash.split('/')[2]);
  const c = await stored(p, id, () => true, 'the copy');
  assert.equal(agenda(c), '11/5 Agenda'); assert.equal(agenda(await h.lessonInDb(p, 'L3')), '10/29 Agenda');
  await done(p);
});

test('The agenda slide says the day the lesson moved to, and what the teacher wrote there stays', async () => {
  const p = await h.fresh(1440, { lessons: LESSONS.map(l => (l.id === 'L5' ? retitled(l, '10/28 Agenda') : l.id === 'L4' ? retitled(l, 'Our plan for 10/27') : l)) });
  await h.open(p, 'calendar/class');
  await drag(p, 'L5', await cell(p, 'Grade 10 Literature', 4));
  let l = await stored(p, 'L5', l => l.slots[0].date === '2026-10-30', 'moved'); assert.equal(agenda(l), '10/30 Agenda');
  await toastPress(p, 'Undo');
  l = await stored(p, 'L5', l => l.slots[0].date === '2026-10-28', 'back'); assert.equal(agenda(l), '10/28 Agenda');
  await until(p, () => document.querySelector('a[data-lesson="L4"]')); await wait(300);
  await drag(p, 'L4', await cell(p, 'Grade 10 Literature', 4));
  l = await stored(p, 'L4', l => l.slots[0].date === '2026-10-30', 'moved'); assert.equal(agenda(l), 'Our plan for 10/27');
  await done(p);
});

test('A lesson on two classes opens as the class pressed, and its note is kept for that class', async () => {
  const p = await h.fresh(1440);
  await h.open(p, 'calendar/class');
  const [sel, n] = await cell(p, 'Grade 9 English B', 0);
  await p.evaluate((sel, n) => document.querySelectorAll(sel)[n].querySelector('a[data-lesson="L1"]').click(), sel, n);
  await p.waitForSelector(NOTE);
  assert.equal(await val(p, '[data-focus="after-slot"]'), 'A2|2026-10-26', 'the note is for the class pressed');
  assert.match(await p.$eval('[data-focus="after-slot"]', s => (s.matches('select') ? s : s.querySelector('select')).selectedOptions[0].textContent), /Grade 9 English B/);
  await p.click(NOTE); await p.keyboard.type('B needs the glossary');
  // to the other class at once: each keeps its own
  await pick(p, '[data-focus="after-slot"]', 'A1|2026-10-26');
  let l = await stored(p, 'L1', l => l.taught.some(x => x.classId === 'A2'), 'B’s note');
  assert.equal(l.taught.find(x => x.classId === 'A2').note, 'B needs the glossary'); assert.equal(l.taught.find(x => x.classId === 'A1').note, '');
  await until(p, s => document.querySelector(s).value === '', NOTE);
  assert.equal(await p.evaluate(() => location.hash), '#/lesson/L1/lesson/A1/2026-10-26');
  // the class stays from view to view, and through a reload
  await pick(p, '[data-focus="after-slot"]', 'A2|2026-10-26'); await until(p, s => document.querySelector(s).value === 'B needs the glossary', NOTE);
  await p.evaluate(() => [...document.querySelectorAll('main button')].find(b => b.textContent.trim() === 'Slides').click());
  await until(p, () => location.hash === '#/lesson/L1/slides/A2/2026-10-26');
  await p.evaluate(() => [...document.querySelectorAll('main button')].find(b => b.textContent.trim() === 'Lesson').click());
  await until(p, s => document.querySelector(s)?.value === 'B needs the glossary', NOTE);
  assert.equal(await p.$('.present'), null, 'a class and day in the address no longer starts Present by itself');
  // Home: each class's row opens the lesson as that class
  await done(p);
  const q = await h.fresh(1440, { lessons: [lesson('T1', 'Shared today', [{ classId: 'A1', date: '2026-10-27' }, { classId: 'B1', date: '2026-10-27' }], {})] });
  await h.open(q, '');
  const to = await q.$$eval('main a[href*="lesson/T1"]', a => a.map(x => x.getAttribute('href')));
  assert.ok(to.some(x => x.includes('/A1/2026-10-27')) && to.some(x => x.includes('/B1/2026-10-27')), to.join(' '));
  await done(q);
});
