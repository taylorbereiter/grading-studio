// What a phone shows and how big its small controls are: this week's calendar opens on today, attendance is one short row a
// student, headings and tags keep their words whole, and small controls are big enough for a finger. On a computer nothing of this
// applies. Made-up classes and papers only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { bookSeed } = require('./classseed.js');
const { appReady, openZip, settle } = require('../../../test/helpers/app.js');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures.js');

const h = harness(before, after);
async function open(route, phone = [390, 844]) {
  const p = await h.fresh(1440, {}, bookSeed().ls);
  await p.emulateTimezone('UTC');
  await p.setViewport(phone ? { width: phone[0], height: phone[1], isMobile: true, hasTouch: true } : { width: 1440, height: 900 });
  await h.open(p, route);
  return p;
}
const box = (p, sel) => p.$$eval(sel, es => es.map(e => e.getBoundingClientRect()).filter(r => r.width && r.height).map(r => ({ x: r.x, y: r.y, w: r.width, h: r.height, r: r.right })));
const done = async p => { assert.deepEqual(p.errors, []); await p.ctx.close(); };
const until = (p, fn, ...a) => p.waitForFunction(fn, { timeout: 8000 }, ...a);

test('Calendar on a phone: this week opens with today beside the class names, another week on its first day', async () => {
  for (const view of ['class', 'time']) {
    const p = await open('calendar/' + view), cal = view === 'class' ? '.cal.byclass' : '.cal.bytime';
    await p.waitForSelector(cal + ' .dh.now');
    const at = () => p.evaluate(cal => { const b = document.querySelector(cal), n = b.querySelector('.dh.now'), c = b.querySelector('.cr').firstElementChild, q = e => e.getBoundingClientRect();
      return { left: b.scrollLeft, box: q(b).left, names: [q(c).left, q(c).right], today: n && [q(n).left, q(n).right], end: q(b).right, wide: b.scrollWidth > b.clientWidth }; }, cal);
    const a = await at();
    assert.ok(a.wide && a.left > 0, 'the week is wider than the phone');
    assert.ok(Math.abs(a.today[0] - a.names[1]) <= 2, 'today starts where the class names end: ' + JSON.stringify(a));
    assert.ok(Math.abs(a.names[0] - a.box) <= 1, 'the class names stay at the left');
    assert.ok(a.today[1] <= a.end + 1, 'and all of today shows');
    await p.click('.calnav .pn button:last-of-type, .calnav [aria-label^="Next"]');
    await until(p, cal => document.querySelector(cal) && !document.querySelector(cal + ' .dh.now'), cal);
    assert.equal((await at()).left, 0, 'next week opens on its first day');
    await done(p);
  }
  const c = await open('calendar/class', null);
  assert.equal(await c.$eval('.cal.byclass', e => e.scrollLeft), 0); await done(c);
});

test('Attendance on a phone: one 52px row a student, three buttons, and the reason only once a student is absent', async () => {
  const p = await open('class/c1/people/attendance');
  await p.waitForSelector('[data-att-row="0"]');
  for (const r of await box(p, '[data-att-row]')) assert.ok(r.h <= 53, 'a row is ' + r.h);
  const b = await box(p, '[data-att-row="0"] button');
  assert.equal(b.length, 3); for (const r of b) assert.ok(r.w >= 44 && r.h >= 44, JSON.stringify(r));
  assert.deepEqual(await p.$$eval('[data-att-row="0"] button', es => es.map(e => [e.textContent, e.getAttribute('aria-label')])), [['P', 'Present'], ['L', 'Late'], ['A', 'Absent']]);
  assert.equal((await p.$$('[data-att-why]')).length, 0);
  const saved = () => p.evaluate(() => { const a = JSON.parse(localStorage.getItem('gs.lib')).classes[0], d = document.querySelector('[data-att-day]').dataset.attDay; return a.names.slice(0, 3).map(n => ((a.att || {})[d] || { m: {} }).m[n] || ''); });
  await p.tap('[data-att-row="1"] [data-att-s="a"]');
  await p.waitForSelector('[data-att-row="1"] [data-att-why="a"][aria-checked="true"]');
  assert.deepEqual(await p.$$eval('[data-att-why]', es => es.map(e => e.closest('[data-att-row]').dataset.attRow)), ['1', '1'], 'under that one student');
  for (const r of await box(p, '[data-att-why],[data-att-note]')) assert.ok(r.h >= 40 && r.r <= 390);
  await p.tap('[data-att-row="1"] [data-att-why="e"]');
  await p.waitForSelector('[data-att-row="1"] [data-att-why="e"][aria-checked="true"]');
  assert.equal(await p.$eval('[data-att-row="1"] [data-att-s="a"]', e => e.getAttribute('aria-checked')), 'true');
  await p.tap('[data-att-row="1"] [data-att-s="a"]');   // pressing A again must not undo "excused"
  await p.tap('[data-att-row="2"] [data-att-s="l"]');
  await p.waitForSelector('[data-att-row="2"] [data-att-s="l"][aria-checked="true"]');
  await until(p, () => { const a = JSON.parse(localStorage.getItem('gs.lib')).classes[0]; return Object.values(a.att || {}).some(d => d.m[a.names[2]] === 'l'); });
  assert.deepEqual(await saved(), ['', 'e', 'l']);
  await p.tap('[data-att-row="1"] [data-att-s="p"]');
  await until(p, () => !document.querySelector('[data-att-why]'));
  await done(p);
  // a computer keeps the four choices in words
  const c = await open('class/c1/people/attendance', null); await c.waitForSelector('[data-att-row="0"]');
  assert.deepEqual(await c.$$eval('[data-att-row="0"] button', es => es.map(e => e.textContent)), ['Present', 'Late', 'Absent, reason unknown', 'Absent, excused']);
  await done(c);
});

// every word of a text on one line: a word whose range has two boxes was broken
const broken = (p, sel) => p.$$eval(sel, es => es.flatMap(e => { const out = [], w = document.createTreeWalker(e, 4);
  while (w.nextNode()) for (const m of w.currentNode.data.matchAll(/[^\s-]+/g)) { const r = document.createRange(); r.setStart(w.currentNode, m.index); r.setEnd(w.currentNode, m.index + m[0].length); if (new Set([...r.getClientRects()].map(q => Math.round(q.top))).size > 1) out.push(m[0]); }
  return out; }));
test('Whole gradebook and Assignments on a phone, closed and open: no word is broken in the middle', async () => {
  for (const size of [[390, 844], [720, 840]]) {
    const p = await open('class/c1/grades', size);
    if (size[0] < 641) { await p.waitForSelector('[data-ph-whole], [data-ph-col]'); await p.evaluate(() => [...document.querySelectorAll('main button')].find(b => /Whole gradebook/.test(b.textContent)).click()); }
    await p.waitForSelector('.book thead tr.c th[data-col]');
    // the columns a teacher's own names make
    await p.evaluate(() => { const s = [...document.querySelectorAll('.book thead tr.c th[data-col] [data-raw]')]; ['Persuasive paragraph', 'Vocabulary quiz 1', 'Story elements poster'].forEach((x, i) => { s[i].textContent = x; }); });
    assert.deepEqual(await broken(p, '.book thead th'), []);
    for (const r of await box(p, '.book thead tr.c th[data-col]')) assert.ok(r.w >= 84, 'a column is ' + r.w);
    await h.open(p, 'class/c1/work'); await p.waitForSelector('[data-wtyped]');
    assert.deepEqual(await broken(p, '.classwork .wname, .classwork .tag'), []);
    for (const r of await box(p, '[data-wtyped]')) assert.ok(r.h < 24, 'the tag is on one line');
    assert.equal(await p.evaluate(() => document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth), 0, 'nothing pushes the page sideways');
    await done(p);
  }
});

const SMALL = { 'class/c1/grades': '.classpage .seg button, .classpage .btn', 'class/c1/todo/missing': '.classpage .seg button, .classpage .btn', library: 'main .chip, main .btn',
  'lesson/L3': '.lbar .seg button, .lh .seg button, main .btn', 'calendar/class': '.calnav button, .filters .chip', todo: 'main .chip, main .seg button', 'settings/display': '.setbody .seg button, .setbody .btn' };
test('Small controls are 40px tall under a finger, and a computer keeps its own sizes', async () => {
  const p = await open('home');
  for (const [route, sel] of Object.entries(SMALL)) {
    await h.open(p, route); await p.waitForSelector(sel);
    const low = await p.$$eval(sel, es => es.map(e => [(e.getAttribute('aria-label') || e.textContent).trim(), Math.round(e.getBoundingClientRect().height)]).filter(x => x[1] && x[1] < 40));
    assert.deepEqual(low, [], route);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, route + ' fits');
  }
  await done(p);
  const c = await open('class/c1/grades', null); await c.waitForSelector('.classpage .seg button');
  assert.deepEqual([...new Set((await box(c, '.classpage .seg:not(.sm) button')).map(r => Math.round(r.h)))], [28]);
  await h.open(c, 'library'); await c.waitForSelector('main .chip');
  assert.deepEqual([...new Set((await box(c, 'main .chip')).map(r => Math.round(r.h)))], [28]);
  await done(c);
});

test('Marking on a phone: the stamp menu’s dots are 36px, Edit rubric and the comment colors have room, a computer’s stay small', async () => {
  const p = await h.fresh();
  await p.goto(h.srv.url); await appReady(p); await openZip(p, zipOf({ 'Aria Testwell/Essay.pdf': await makePaper(), 'Bram Sample/Essay.pdf': await makePaper() }));
  await p.evaluate(() => window.__gs.saveNow()); await settle(p);
  const id = await p.evaluate(() => window.__gs.state().batch.id);
  for (const phone of [true, false]) {
    await p.goto(h.srv.url + 'blank');
    await p.setViewport(phone ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1440, height: 900 });
    await h.open(p, 'mark/' + encodeURIComponent(id));
    await p.waitForFunction(() => window.__mark?.ready && window.__mark.read && document.querySelector('.mk-paper canvas[data-page]'), { timeout: 60000 });
    if (phone) await p.waitForSelector('[data-repx]', { visible: true }), await p.click('[data-repx]'), await p.waitForSelector('.mk-opened', { hidden: true });   // said once
    const spot = async tool => { await p.$eval('.mk-tools [data-tool=' + tool + ']', e => e.click()); const r = (await box(p, '.mk-paper canvas[data-page]'))[0]; await (phone ? p.touchscreen.tap(r.x + 90, r.y + 150) : p.mouse.click(r.x + 90, r.y + 150)); };
    await spot('stamp'); await p.waitForSelector('.mk-menu .st-sw');
    const dots = await box(p, '.mk-menu .st-sw'), menu = (await box(p, '.mk-menu'))[0];
    assert.ok(dots.length >= 9); for (const d of dots) { assert.equal(Math.round(d.w) + 'x' + Math.round(d.h), phone ? '36x36' : '18x18'); assert.ok(d.r <= menu.r, 'inside the menu'); }
    if (phone) {
      // the keyboard left on the paper by the tap, as a slow phone has it: Esc still closes the menu
      await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.mk-menu'));
      assert.ok((await box(p, '[data-editrubric]'))[0].h >= 40);
      await spot('note'); await p.waitForSelector('.mk-paper .pop .nsw');
      // the room is around the dot: 3px outside its edge is still that dot
      const hit = await p.$$eval('.mk-paper .pop .nsw', es => es.map(e => { e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left - 2, r.top + r.height / 2) === e && document.elementFromPoint(r.right + 2, r.top + r.height / 2) === e; }));
      assert.ok(hit.length >= 6 && hit.every(Boolean), JSON.stringify(hit));
    }
  }
  await done(p);
});
