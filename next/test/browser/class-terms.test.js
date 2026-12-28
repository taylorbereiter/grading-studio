// Where a score is shown and where it leads: an assignment dated between terms, the term the gradebook opens on, a paper's score that
// opens that student's paper, cells never under the parts that stay put, the Scores list on a phone, moving a student with their
// scores, the class page's tabs, and an assignment whose papers aren't in this browser. npm run next:browser. Made-up classes only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures.js');
const { harness } = require('./e2harness.js');
const { bookSeed } = require('./classseed.js');
const { paper } = require('./mark-touch.js');

const h = harness(before, after);
const NAMES = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', 'Dov Madeup', 'Esme Placeholder', 'Finn Example'];
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true };
// the class of classseed.js, changed by more before the page opens, on the day given
async function fresh({ more, day, seed = bookSeed() } = {}) {
  const lib = JSON.parse(seed.ls['gs.lib']); if (more) more(lib.classes[0], lib);
  const p = await h.fresh(1440, {}, { 'gs.lib': lib });
  if (day) await p.evaluateOnNewDocument(at => { const T = Date.parse(at + 'T10:20:00Z'), D = Date; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(T); } static now() { return T; } }; }, day);
  p.done = async () => { assert.deepEqual(p.errors, []); await p.ctx.close(); };
  return p;
}
const grades = async (p, id = 'c1') => { await h.open(p, 'class/' + id + '/grades'); await p.waitForSelector('table.book tbody tr', { timeout: 60000 }); };
const libOf = p => p.evaluate(() => JSON.parse(localStorage.getItem('gs.lib')));
const items = c => c.units.flatMap(u => u.items);
const itemNamed = async (p, name) => items((await libOf(p)).classes[0]).find(i => i.name === name);
const press = (p, sel) => p.$eval(sel, e => e.click());
const termOn = p => p.$eval('.bookbar [aria-checked="true"], .bookbar [aria-pressed="true"]', e => e.textContent.trim());
const pickTerm = (p, name) => p.evaluate(n => [...document.querySelectorAll('.bookbar button')].find(b => b.textContent.trim() === n).click(), name);
const grade = (p, i) => p.$eval('tr[data-stu="' + i + '"] td[data-grade]', e => e.dataset.grade);
const toast = (p, words) => p.waitForFunction(w => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(w)), { timeout: 10000 }, words);
const toastPress = (p, label) => p.evaluate(l => [...document.querySelectorAll('.toast button')].filter(b => b.textContent.trim() === l).pop().click(), label);
const tabOn = p => p.$eval('[role="tab"][aria-selected="true"]', e => e.textContent.replace(/\d+$/, '').trim());
const card = (id, name, due, more) => ({ id, name, classId: 'c1', type: 'ic', due, ...more });
const typed = (max, v) => ({ typed: { max, s: Object.fromEntries(NAMES.map((n, i) => [n, { v: v[i % v.length] }])) } });

test('Scores added in the break between terms: the column is shown, said to be in no term, and one press counts it in the term that just ended; Undo takes that back', async () => {
  const p = await fresh({ day: '2026-12-23' });
  await grades(p);
  assert.equal(await termOn(p), 'Term 1'); const was = await grade(p, 0);
  assert.equal(await p.$('[data-outside]'), null);
  await press(p, '[data-book-add]'); await p.waitForSelector('dialog[open] [data-add-name]');
  await p.type('dialog[open] input[data-add-name]', 'Break worksheet');
  await p.focus('[data-add-v]'); await p.keyboard.type('2'); await press(p, '[data-add-save]');
  // the column itself, in view and marked
  await p.waitForSelector('[data-outside="t1"]');
  const it = await itemNamed(p, 'Break worksheet'); assert.equal(it.due, '2026-12-23'); assert.ok(!it.term, 'its term is not decided for her');
  assert.equal(await termOn(p), 'Outside the terms');
  await p.waitForSelector('th[data-col="' + it.id + '"].fresh');
  assert.match(await p.$eval('[data-outside]', e => e.textContent), /“Break worksheet” isn’t in any term, so it doesn’t count yet\.\s*Count in Term 1/);
  // said in Term 1 too, where nothing has changed
  await pickTerm(p, 'Term 1'); await p.waitForSelector('td[data-cell="i1"]');
  assert.equal(await grade(p, 0), was); assert.ok(await p.$('[data-outside="t1"]')); assert.equal(await p.$('td[data-cell="' + it.id + '"]'), null);
  await press(p, '[data-count-in]');
  await p.waitForSelector('td[data-cell="' + it.id + '"]'); assert.equal(await termOn(p), 'Term 1');
  await p.waitForFunction(w => document.querySelector('tr[data-stu="0"] td[data-grade]').dataset.grade !== w, {}, was);
  assert.equal(await p.$('[data-outside]'), null); assert.equal((await itemNamed(p, 'Break worksheet')).term, 't1');
  await toast(p, 'Assignment changed'); await toastPress(p, 'Undo');
  await p.waitForSelector('[data-outside="t1"]'); assert.ok(!(await itemNamed(p, 'Break worksheet')).term); assert.equal(await grade(p, 0), was);
  // scores added in another term open that term
  await press(p, '[data-book-add]'); await p.waitForSelector('dialog[open] [data-add-name]'); await p.type('dialog[open] input[data-add-name]', 'January quiz');
  await p.$eval('[data-add-due]', e => { e.value = '2027-01-15'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.focus('[data-add-v]'); await p.keyboard.type('9'); await press(p, '[data-add-save]');
  await p.waitForSelector('th[data-col="' + ((await itemNamed(p, 'January quiz')) || { id: 'none' }).id + '"]').catch(() => {});
  await p.waitForFunction(() => /January quiz/.test(document.querySelector('table.book thead').textContent)); assert.equal(await termOn(p), 'Term 2');
  await p.done();
});

test('Several assignments in no term: before the first term and after the last, each with the term that ended before it', async () => {
  const p = await fresh({ day: '2026-10-27', more: c => c.units[0].items.push(card('z1', 'Summer reading', '2026-07-20', typed(10, [8])), card('z2', 'Break one', '2026-12-22', typed(10, [8])), card('z3', 'Break two', '2026-12-28', typed(10, [6])), card('z4', 'April quiz', '2027-04-05', typed(10, [6]))) });
  await grades(p);
  assert.equal(await termOn(p), 'Term 1');
  assert.deepEqual(await p.$$eval('[data-outside]', l => l.map(e => e.dataset.outside)), ['t1']);
  assert.match(await p.$eval('[data-outside]', e => e.textContent), /^2 assignments aren’t in any term/);
  await pickTerm(p, 'Term 2'); await p.waitForSelector('td[data-cell="i9"]');
  assert.match(await p.$eval('[data-outside="t2"]', e => e.textContent), /“April quiz”.*Count in Term 2/);
  await pickTerm(p, 'Outside the terms'); await p.waitForSelector('td[data-cell="z1"]');
  assert.deepEqual((await p.$$eval('[data-outside]', l => l.map(e => e.dataset.outside))).sort(), ['t1', 't2']);
  await press(p, '[data-outside="t1"] [data-count-in]');
  await p.waitForSelector('td[data-cell="z2"]');
  // z2 is on the screen before the press, too: the count is in once it is saved
  let now; const term = id => now.find(i => i.id === id).term || '';
  for (let i = 0; i < 50; i++) { now = items((await libOf(p)).classes[0]); if (term('z1')) break; await new Promise(r => setTimeout(r, 100)); }
  assert.deepEqual(['z1', 'z2', 'z3', 'z4'].map(term), ['t1', 't1', 't1', '']);
  await p.done();
});

test('A gradebook with four quarters opens in a break on the quarter that just ended, not on the first one', async () => {
  const p = await fresh({ day: '2026-12-23', more: (c, lib) => { lib.book.terms = [['q1', '2026-08-10', '2026-10-16'], ['q2', '2026-10-19', '2026-12-18'], ['q3', '2027-01-04', '2027-03-12'], ['q4', '2027-03-15', '2027-06-04']].map(([id, start, end], i) => ({ id, name: 'Quarter ' + (i + 1), start, end })); } });
  await grades(p); assert.equal(await termOn(p), 'Quarter 2');
  await p.done();
});

test('Arrow keys in a class of 32 with 30 assignments: the cell they are on is never under the names, the headings or the Term grade', async () => {
  const many = Array.from({ length: 32 }, (_, i) => 'Student' + String.fromCharCode(65 + i % 26) + (i > 25 ? 'x' : '') + (i % 5 ? ' Invented' : ' Longsurname-Invented'));
  const p = await fresh({ more: c => { c.names = many; c.units = [{ id: 'u1', name: 'Unit 1', items: Array.from({ length: 30 }, (_, i) => card('b' + i, 'Assignment ' + (i + 1) + (i % 4 ? '' : ' with a longer name'), '2026-09-' + String(1 + i % 28).padStart(2, '0'), { typed: { max: 20, s: Object.fromEntries(many.map((n, j) => [n, { v: (i * 7 + j) % 21 }])) } })) }]; } });
  for (const [width, height] of [[1440, 900], [1280, 720], [820, 700]]) {
    await p.setViewport({ width, height }); await grades(p);
    const first = await p.$eval('td[data-bked]', e => { e.focus(); return e.dataset.cell; }); assert.ok(first);
    const covered = async () => p.evaluate(() => new Promise(done => requestAnimationFrame(() => { const td = document.activeElement, r = td.getBoundingClientRect(); done([[r.x + 3, r.y + r.height / 2], [r.right - 3, r.y + r.height / 2], [r.x + r.width / 2, r.y + 3], [r.x + r.width / 2, r.bottom - 3]].filter(([x, y]) => { const e = document.elementFromPoint(x, y); return !e || !td.contains(e); }).length ? td.dataset.cell + ' ' + td.dataset.bkn : ''); })));
    const bad = [];
    for (const [key, n] of [['ArrowRight', 29], ['ArrowDown', 31], ['ArrowLeft', 29], ['ArrowUp', 31]]) for (let i = 0; i < n; i++) { await p.keyboard.press(key); const s = await covered(); if (s) bad.push(width + ' ' + key + ' ' + s); }
    assert.deepEqual(bad, []);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.cell), first);
  }
  await p.done();
});

test('A score from a marked paper: a click, or Enter, opens that student’s paper; typing on it says where the score is and offers to open it; the column box opens the papers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-terms-')), z = path.join(dir, 'Speech.zip');
  fs.writeFileSync(z, zipOf({ 'Aria Testwell/Speech.pdf': await makePaper({ title: 'A speech' }), 'Bram Sample/Speech.pdf': await makePaper({ title: 'Another speech' }), 'Cleo Fixture/Speech.pdf': await makePaper({ title: 'A third speech' }) }));
  const p = await fresh({ more: c => c.units[0].items.push(card('p1', 'Paper speech', '2026-10-20', { setup: { mode: 'points', outOf: 10 } })) });
  const marking = () => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 });
  const who = () => p.evaluate(() => { const s = window.__mark.state(); return s.batch.students[s.cur].key; });
  await h.open(p, 'class/c1/work'); await p.waitForSelector('[data-bring-for="p1"]'); await p.click('[data-bring-for="p1"]'); await p.waitForSelector('.pop [role="menuitem"]');
  const [chooser] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]); await chooser.accept([z]); await marking();
  await p.evaluate(async () => { window.__mark.state().batch.students.forEach((s, i) => { s.grade.points = String(7 + i); }); });
  await p.waitForSelector('.mk-cmt:not([disabled])'); await p.type('.mk-cmt', 'Clear and calm'); await p.evaluate(() => window.__mark.saved());
  const cell = i => 'tr[data-stu="' + i + '"] td[data-cell="p1"]';
  await grades(p); await p.waitForSelector(cell(2) + '[data-paper]');
  await p.click(cell(2)); await marking(); assert.equal(await who(), 'Cleo Fixture');
  // Enter does the same, and the arrows stop on it
  await grades(p); await p.waitForSelector(cell(1) + '[data-paper]'); await p.focus(cell(0)); await p.keyboard.press('ArrowDown');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.bkn), 'Bram Sample');
  // typing never changes it: it says so, and Open goes to the paper
  await p.keyboard.type('5'); await toast(p, 'This score comes from the marked paper.'); assert.match(await p.$eval(cell(1), e => e.textContent), /80/);
  await p.keyboard.press('Enter'); await marking(); assert.equal(await who(), 'Bram Sample');
  await grades(p); await p.waitForSelector(cell(0) + '[data-paper]'); await p.focus(cell(0)); await p.keyboard.type('9'); await toast(p, 'This score comes from the marked paper.'); await toastPress(p, 'Open'); await marking(); assert.equal(await who(), 'Aria Testwell');
  // the column's own box
  await grades(p); await press(p, 'th[data-col="p1"] button'); await p.waitForSelector('dialog[open] [data-col-papers]');
  // its fields stay inside it
  assert.deepEqual(await p.$eval('dialog[open]', d => { const r = d.getBoundingClientRect(); return [...d.querySelectorAll('[data-col-box] :is(input,select,button,a)')].map(e => [e.outerHTML.slice(0, 80), Math.round(e.getBoundingClientRect().left - r.left), Math.round(r.right - e.getBoundingClientRect().right)]).filter(x => x[1] < 0 || x[2] < 0); }), []);
  await p.click('dialog[open] [data-col-papers]'); await marking();
  fs.rmSync(dir, { recursive: true, force: true }); await p.done();
});

test('Scores on a phone: the list is the term chosen, with no Percent or Points, and an assignment open for typing starts near the top', async () => {
  const p = await fresh(); await p.setViewport(PHONE);
  await h.open(p, 'class/c1/grades'); await p.waitForSelector('[data-phone-scores] [data-ph-col="i4"]');
  const list = () => p.$$eval('[data-ph-col]', l => l.map(e => e.dataset.phCol).sort());
  const t1 = await list(); assert.ok(!t1.includes('i9') && !t1.includes('i10'), t1.join());
  assert.ok(!/Percent|Points/.test(await p.$eval('.bookbar', e => e.textContent)));
  await pickTerm(p, 'Term 2'); await p.waitForSelector('[data-ph-col="i9"]'); assert.deepEqual(await list(), ['i10', 'i9']);
  await pickTerm(p, 'Term 1'); await p.waitForSelector('[data-ph-col="i4"]'); await p.tap('[data-ph-col="i4"]'); await p.waitForSelector('[data-ph-one="i4"] [data-ph-in]');
  assert.equal(await p.$('[data-book-add]'), null); assert.equal(await p.$('.gfoot'), null);
  const y = await p.$eval('[data-ph-in]', e => e.getBoundingClientRect().top + scrollY); assert.ok(y < 340, 'first box at ' + y);
  assert.ok(await p.$eval('[data-ph-one] h2', e => /Vocabulary quiz\s*\/ 20/.test(e.textContent)));
  await p.tap('[data-ph-back]'); await p.waitForSelector('[data-ph-col="i4"]'); assert.ok(await p.$('[data-book-add]'));
  await p.done();
});

test('Moving a student: the box says the scores stay, a tick brings the ones of linked assignments, a score already there is never replaced, and one Undo puts both classes back', async () => {
  const more = (c, lib) => {
    const g = (id, n) => { items(c).find(i => i.id === id).group = n; };
    g('i4', 'g1'); g('i6', 'g2'); g('i7', 'g3'); g('i9', 'g4');
    lib.classes[1].units = [{ id: 'k', name: 'Unit 1', items: [
      { id: 'k1', name: 'Vocabulary quiz', type: 'ic', due: '2026-09-30', classId: 'c2', group: 'g1', typed: { max: 20, s: { 'Nia Elsewhere': { v: 11 } } } },
      { id: 'k2', name: 'Timed paragraph', type: 'ic', due: '2026-10-29', classId: 'c2', group: 'g2', typed: { max: null, s: { 'Aria Testwell': { v: 50 } } } },   // has one already
      { id: 'k3', name: 'Speech', type: 'sum', due: '2026-12-18', classId: 'c2', group: 'g3', typed: { max: 30, s: {} } },   // out of something else
      { id: 'k4', name: 'Lab report', type: 'ic', due: '2027-01-10', classId: 'c2', group: 'g4' }] }];
  };
  const p = await fresh({ more }), was = await libOf(p);
  const openMove = async () => { await h.open(p, 'class/c1/people/1'); await p.waitForSelector('[data-stu-menu]'); await p.click('[data-stu-menu]'); await p.waitForSelector('.pop [role="menuitem"]'); await p.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => /Move/.test(e.textContent)).click()); await p.waitForSelector('dialog[open] [data-move-to="c2"]'); };
  const rec = async id => { const r = (items((await libOf(p)).classes[1]).find(i => i.id === id).typed || { s: {} }).s['Aria Testwell']; return r ? r.v : null; };
  const moved = yes => p.waitForFunction(y => JSON.parse(localStorage.getItem('gs.lib')).classes[1].names.includes('Aria Testwell') === y, {}, yes);
  await openMove();
  assert.match(await p.$eval('[data-move-say]', e => e.textContent), /Grade 9 English/);
  assert.ok(await p.$eval('[data-move-along] input', e => e.checked));
  if (process.env.GS_SHOT) await p.screenshot({ path: process.env.GS_SHOT });
  await p.click('dialog[open] [data-move-to="c2"]'); await moved(true);
  assert.deepEqual([await rec('k1'), await rec('k2'), await rec('k3'), await rec('k4')], [18, 50, null, 10]);
  assert.equal(items((await libOf(p)).classes[0]).find(i => i.id === 'i4').typed.s['Aria Testwell'].v, 18, 'the score stays in the class it was given in');
  assert.equal(items((await libOf(p)).classes[1])[0].typed.s['Nia Elsewhere'].v, 11);
  await toastPress(p, 'Undo'); await moved(false);
  assert.deepEqual((await libOf(p)).classes.map(c => [c.names, items(c).map(i => i.typed && i.typed.s)]), was.classes.map(c => [c.names, items(c).map(i => i.typed && i.typed.s)]));
  // not ticked: nothing goes along
  await openMove(); await p.click('[data-move-along] input'); await p.click('dialog[open] [data-move-to="c2"]'); await moved(true);
  assert.deepEqual([await rec('k1'), await rec('k2'), await rec('k4')], [null, 50, null]);
  await p.done();
});

test('A class opens on Assignments the first time and then on the tab last used for it; old addresses, Back and links about planning go where they say', async () => {
  const p = await fresh();
  const at = async (hash, tab) => { await h.open(p, hash); await p.waitForFunction(t => (document.querySelector('[role="tab"][aria-selected="true"]') || { textContent: '' }).textContent.startsWith(t), { timeout: 20000 }, tab).catch(async () => assert.equal(await tabOn(p), tab, hash)); };
  await at('class/c1', 'Assignments');
  assert.deepEqual((await p.$$eval('[role="tab"]', l => l.map(e => e.textContent.replace(/\d+$/, '').trim()))).slice(0, 5), ['Assignments', 'Grades', 'People', 'Course line', 'To do']);
  await p.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find(e => /^People/.test(e.textContent)).click()); await p.waitForFunction(() => location.hash === '#/class/c1/people');
  // The address changes before the class screen's effect remembers People.
  // Leave only once that write has happened, then test reopening the class.
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('gsn.classTab'))?.c1 === 'people');
  await h.open(p, 'home'); await p.waitForSelector('.home');
  await at('class/c1', 'People'); await at('class/c2', 'Assignments');   // each class its own
  await at('class/c1/course', 'Course line'); await at('class/c1/grades', 'Grades'); await at('class/c1', 'Grades');
  // Back to the bare address: the tab it showed, not the one used since
  await p.evaluate(() => { location.hash = '#/class/c1/people'; }); await p.waitForFunction(() => /^People/.test(document.querySelector('[role="tab"][aria-selected="true"]').textContent));
  await p.goBack(); await p.waitForFunction(() => location.hash === '#/class/c1' && document.querySelector('[role="tab"][aria-selected="true"]').textContent === 'Grades');
  // a week of the course line from Home
  await h.open(p, 'home'); await p.waitForSelector('.home');
  const plan = await p.$$eval('a[href^="#/class/"]', l => l.map(a => a.getAttribute('href')).filter(x => /course/.test(x)));
  for (const x of plan) assert.match(x, /^#\/class\/[^/]+\/course/);
  await p.done();
});

test('An assignment scored here whose papers are not in this browser says so and offers to bring them back; on a phone its name has the row to itself', async () => {
  const p = await fresh({ more: c => c.units[0].items.push(card('z1', 'A comparison of two short poems about rivers', '2026-10-01')) });
  await h.open(p, 'class/c1/work'); await p.waitForSelector('[data-bring-for="i3"]');
  const row = () => p.$eval('[data-bring-for="i3"]', e => e.closest('.wrow').textContent);
  assert.match(await row(), /6 of 6 scored · papers not in this browser/); assert.match(await row(), /Bring the papers back/); assert.doesNotMatch(await row(), /Ready to return/);
  assert.match(await p.$eval('[data-bring-for="z1"]', e => e.textContent), /^Bring in papers$/);
  await p.setViewport(PHONE); await h.open(p, 'class/c1/work'); await p.waitForSelector('[data-bring-for="z1"]');
  const got = await p.$eval('[data-wname="z1"]', e => { const r = e.getBoundingClientRect(), b = document.querySelector('[data-bring-for="z1"]').getBoundingClientRect(); return { w: r.width, lines: Math.round(e.querySelector('b').getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight) || 1), below: b.top >= r.bottom - 1, over: document.documentElement.scrollWidth - innerWidth }; });
  assert.ok(got.w > 200 && got.below && got.over <= 0, JSON.stringify(got));
  await p.done();
});

test('A quiz open at phone width: Setup and Quick mark are both on the screen, and Quick mark is in Setup’s menu too', async () => {
  const p = await paper(h, [390, 844], true);
  for (const width of [390, 360]) {
    await p.setViewport({ ...PHONE, width }); await new Promise(r => setTimeout(r, 200));
    for (const sel of ['[data-quicktop]', '[data-setupopen]']) {
      const r = await p.$eval(sel, e => { const q = e.getBoundingClientRect(), inside = [[q.left + 2, q.top + q.height / 2], [q.right - 2, q.top + q.height / 2]].every(([x, y]) => e.contains(document.elementFromPoint(x, y))); return { left: q.left, right: q.right, inside }; });
      assert.ok(r.left >= 0 && r.right <= width && r.inside, width + ' ' + sel + ' ' + JSON.stringify(r));
    }
  }
  await p.tap('[data-setupopen]'); await p.waitForFunction(() => [...document.querySelectorAll('.pop [role="menuitem"]')].some(e => /Quick mark/.test(e.textContent)));
  await p.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => /Quick mark/.test(e.textContent)).click()); await p.waitForSelector('dialog[open][data-qm]');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});
