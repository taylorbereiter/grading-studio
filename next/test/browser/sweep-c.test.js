// The Planner fixes of the 8 Dec 2026 sweep (group C): undo in and after the lesson editor, a slide put back once, a file that is
// not a lesson, the class screen window fitting long text, undo from an older toast, the calendar's date picked from its pop-up,
// and a document closed right after typing. Made-up lessons only (planseed.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fflate = require('fflate');
const { kit, wait, until } = require('./e1kit.js');
const { LESSONS } = require('./planseed.js');

const K = kit();
before(K.start); after(K.stop);
const lessons = f => { const L = JSON.parse(JSON.stringify(LESSONS)); f(L); return L; };
const key = async (p, k) => { await p.keyboard.down('Control'); await p.keyboard.press(k); await p.keyboard.up('Control'); };
const blur = p => p.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
const undoOn = (p, re) => p.evaluate(re => { const x = [...document.querySelectorAll('.toast')].reverse().find(e => new RegExp(re).test(e.textContent)); const b = x && [...x.querySelectorAll('button')].find(b => /Undo/.test(b.textContent)); if (!b) throw new Error('no Undo on ' + re); b.click(); }, re);
const kvBlobText = (p, k) => p.evaluate(k => new Promise((res, rej) => { const r = indexedDB.open('gs-lessons'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess = async () => { r.result.close(); res(q.result ? await q.result.text() : null); }; q.onerror = () => rej(q.error); }; r.onerror = () => rej(r.error); }), k);
const stepItem = async (p, sel, label) => { await p.click(sel); await p.waitForSelector('.pop [role^="menuitem"]'); await K.item(p, label); };

test('C1: an editor step undoes only the slides, look and title onto the lesson as it is now, and none reaches the lesson after the editor closes', async () => {
  const p = await K.fresh();
  await K.edit(p, 'L3', 2);
  await p.click('main .ed-form input[data-box="title"]'); await p.keyboard.press('End'); await p.keyboard.type(' new');
  assert.ok(await until(async () => (await K.lessonInDb(p, 'L3')).slides[2].title === 'Warm-up new'), 'typed');
  await p.click('main .lbar .seg [data-v="ready"]');
  assert.ok(await until(async () => !!(await K.lessonInDb(p, 'L3')).ready), 'ready');
  await blur(p); await wait(900);
  await key(p, 'z');
  assert.ok(await until(async () => (await K.lessonInDb(p, 'L3')).slides[2].title === 'Warm-up'), 'the typing is undone');
  assert.ok((await K.lessonInDb(p, 'L3')).ready, 'Ready, set after the typing, stays');
  await key(p, 'y');
  assert.ok(await until(async () => (await K.lessonInDb(p, 'L3')).slides[2].title === 'Warm-up new'), 'and redone');
  await key(p, 'z');
  assert.ok(await until(async () => (await K.lessonInDb(p, 'L3')).slides[2].title === 'Warm-up'));
  // the editor closes; Draft from the lesson view; then Ctrl+Y and Ctrl+Z change nothing of the lesson
  await p.click('main .lh .seg [data-v="lesson"]');
  await p.waitForFunction(() => !document.querySelector('main .editor'));
  await p.click('main .lbar .seg [data-v="draft"]');
  assert.ok(await until(async () => !(await K.lessonInDb(p, 'L3')).ready), 'draft');
  await blur(p);
  const was = await K.lessonInDb(p, 'L3');
  await key(p, 'y'); await wait(800); await key(p, 'z'); await wait(800);
  const now = await K.lessonInDb(p, 'L3');
  assert.equal(now.slides[2].title, 'Warm-up'); assert.ok(!now.ready, 'still a draft');
  assert.equal(now.updated, was.updated, 'nothing was saved');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('C2: a slide removed in the lesson view comes back once with Undo', async () => {
  const p = await K.fresh();
  await K.open(p, 'lesson/L3');
  await stepItem(p, 'main [data-step="2"]', 'Remove');
  assert.ok(await until(async () => (await K.lessonInDb(p, 'L3')).slides.length === 4), 'removed');
  await undoOn(p, 'removed');
  assert.ok(await until(async () => (await K.lessonInDb(p, 'L3')).slides.length >= 5), 'back');
  await wait(600);
  const ids = (await K.lessonInDb(p, 'L3')).slides.map(s => s.id);
  assert.deepEqual(ids, ['L3s0', 'L3s1', 'L3s2', 'L3s3', 'L3s4'], 'once, in its place');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('C3: a file that is not a lesson, chosen in Import or dropped, says so and stays where she is', async () => {
  const p = await K.fresh();
  await K.open(p, 'calendar/import');
  await p.waitForSelector('dialog.sheet [data-import]');
  const bad = fflate.zipSync({ 'notes.txt': fflate.strToU8('made-up notes') });
  await p.evaluate(b64 => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([a], 'Not a lesson.gslesson')); const i = document.querySelector('dialog.sheet [data-import]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); }, Buffer.from(bad).toString('base64'));
  assert.ok(await until(() => p.evaluate(() => [...document.querySelectorAll('.toast')].some(x => /lesson/i.test(x.textContent)))), 'she is told');
  await wait(500);
  assert.match(await p.evaluate(() => location.hash), /^#\/calendar/, 'still on the calendar');
  assert.ok(await p.$('dialog.sheet[open] [data-import]'), 'the Import sheet stays open');
  // dropped anywhere
  await K.open(p, 'home');
  await p.evaluate(b64 => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([a], 'Junk.gslesson', { type: 'application/zip' })); const el = document.querySelector('main');
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, Buffer.from('not a zip at all').toString('base64'));
  await wait(1200);
  assert.match(await p.evaluate(() => location.hash), /^#\/home/, 'still at home');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('C4: the class screen window makes long text smaller to fit, as her own window does', async () => {
  const long = Array.from({ length: 14 }, (_, i) => '• Line ' + (i + 1) + ' of a long list of made-up steps for the class').join('\n');
  const p = await K.fresh(1366, lessons(L => { const s = L.find(x => x.id === 'L3').slides[0]; Object.assign(s, { layout: 'content', title: 'Many steps', body: long }); }));
  await K.open(p, 'lesson/L3/slides');
  await p.keyboard.press('F5');
  await p.waitForSelector('.present');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('.present'), { timeout: 5000 });
  const got = p.ctx.waitForTarget(x => x.type() === 'page' && x !== p.target(), { timeout: 10000 });
  await p.keyboard.press('w');
  const w = await (await got).page();
  await w.waitForSelector('#fit .ls-slide .ls-body');
  const b = await w.$eval('#fit .ls-body', el => ({ over: el.scrollHeight > el.clientHeight + 2, shrunk: el.classList.contains('ls-shrunk') }));
  assert.ok(b.shrunk && !b.over, 'fitted: ' + JSON.stringify(b));
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('C5: Undo on a removed file, link or taught note puts back only that, onto the lesson as it is now', async () => {
  const p = await K.fresh(1366, lessons(L => { const l = L.find(x => x.id === 'L3'); l.files = [{ id: 'F1', name: 'Poem cards.pdf', kind: 'other', type: 'application/pdf', size: 900, added: 1792000000000 }]; l.links = [{ id: 'K1', name: 'Sonnet notes', url: 'https://example.com/sonnets' }]; }));
  await K.open(p, 'lesson/L3');
  await p.click('main .mats button[aria-label="Remove"]');
  assert.ok(await until(async () => !(await K.lessonInDb(p, 'L3')).files), 'file off');
  await p.click('main .lbar .seg [data-v="ready"]');
  assert.ok(await until(async () => !!(await K.lessonInDb(p, 'L3')).ready), 'then ready');
  await undoOn(p, 'Poem cards');
  assert.ok(await until(async () => ((await K.lessonInDb(p, 'L3')).files || []).length === 1), 'the file is back');
  assert.ok((await K.lessonInDb(p, 'L3')).ready, 'and Ready, set after, stays');
  // a link
  await p.evaluate(() => [...document.querySelectorAll('main .mats .mlist li')].find(li => /Sonnet notes/.test(li.textContent)).querySelector('button[aria-label="Remove"]').click());
  assert.ok(await until(async () => !(await K.lessonInDb(p, 'L3')).links), 'link off');
  await p.click('main .lbar .seg [data-v="draft"]');
  assert.ok(await until(async () => !(await K.lessonInDb(p, 'L3')).ready), 'then a draft again');
  await undoOn(p, 'Sonnet notes');
  assert.ok(await until(async () => ((await K.lessonInDb(p, 'L3')).links || []).length === 1), 'the link is back');
  let l = await K.lessonInDb(p, 'L3');
  assert.ok(!l.ready, 'still a draft'); assert.equal(l.files.length, 1);
  // a taught note (L1: taught to A1, and ready)
  await K.open(p, 'lesson/L1');
  await stepItem(p, 'main [data-tg="0"] button', 'Remove');
  assert.ok(await until(async () => !(await K.lessonInDb(p, 'L1')).taught), 'note off');
  await p.click('main .lbar .seg [data-v="draft"]');
  assert.ok(await until(async () => !(await K.lessonInDb(p, 'L1')).ready), 'then a draft');
  await undoOn(p, 'emoved');
  assert.ok(await until(async () => ((await K.lessonInDb(p, 'L1')).taught || []).length === 1), 'the note is back');
  l = await K.lessonInDb(p, 'L1');
  assert.ok(!l.ready, 'still a draft'); assert.equal(l.taught[0].classId, 'A1');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('C6: a date picked from the calendar’s pop-up goes there at once; typed keys still wait for Enter', async () => {
  const p = await K.fresh();
  await K.open(p, 'calendar/class');
  const title = () => p.$eval('#cal-title', e => e.textContent);
  const first = await title();
  // keys first: an arrow changes the date in the box, the week stays until Enter
  await p.focus('[data-focus="cal-date"]');
  await p.keyboard.press('ArrowUp'); await wait(300);
  assert.equal(await title(), first, 'not while typing');
  await p.keyboard.press('Enter');
  assert.ok(await until(async () => (await title()) !== first), 'Enter goes');
  // a pick: the box has the keyboard, the date changes with no key pressed since it was focused
  await blur(p); await p.focus('[data-focus="cal-date"]');
  await p.$eval('[data-focus="cal-date"]', i => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '2026-11-18'); i.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.ok(await until(async () => /November/.test(await title()) && /\b16\b/.test(await title())), 'went to that week: ' + await title());
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('C8: a lesson document closed straight after typing keeps the last words', async () => {
  const p = await K.fresh(1366, lessons(L => { L.find(x => x.id === 'L2').files = [{ id: 'D1', name: 'Reading guide', kind: 'doc', type: 'text/html', size: 120, added: 1792000000000 }]; }));
  await p.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('gs-lessons'); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(new Blob(['<h1>Reading guide</h1><p>Read each stanza twice.</p>'], { type: 'text/html' }), 'file:D1'); tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error); }; }));
  await K.open(p, 'lesson/L2');
  await p.click('main .mopen');
  await p.waitForFunction(() => /stanza twice/.test((document.querySelector('[data-docpage]') || {}).textContent || ''));
  await p.click('[data-docpage] p'); await p.keyboard.press('End'); await p.keyboard.type(' Then aloud.');
  await p.evaluate(() => [...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim() === 'Close').click());
  await p.waitForFunction(() => !document.querySelector('[data-docpage]'));
  assert.ok(await until(async () => /Then aloud\./.test(await kvBlobText(p, 'file:D1') || '')), 'kept: ' + await kvBlobText(p, 'file:D1'));
  assert.deepEqual(p.errors, []); await p.ctx.close();
});
