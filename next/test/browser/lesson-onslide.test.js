// Typing on the slide itself in the lesson editor (plan/onslide.jsx; src/planner/lessons.js startEdit, rich.js rtEditor): a box on
// the big slide is clicked or opened with Enter and typed in where it is, the lesson's own fields keep what is typed in the current
// Planner's own marks, the boxes beside the slide follow both ways, Escape and undo work, and the current Planner (classic/) reads
// the lesson the same. Made-up lessons only (planseed.js). GS_THROTTLE=5 runs the page five times slower, as CI's machines are.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { kit, wait, until } = require('./e1kit.js');
const { LESSONS } = require('./planseed.js');

const K = kit();
before(K.start); after(K.stop);
async function fresh(width, lessons) {
  const p = await K.fresh(width, lessons);
  if (+process.env.GS_THROTTLE > 1) await (await p.target().createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: +process.env.GS_THROTTLE });
  return p;
}
const ON = 'main .ed-stagewrap .slidebox';
// The editor open on L3 at its third slide (a Content slide: "Warm-up" and two bullets), with the part that types on the slide in.
async function editor(p, slide = 2) { await K.edit(p, 'L3', slide); await p.waitForSelector(ON + ' .ls-ed[data-k="title"][role="button"]', { timeout: 8000 }); }
const typingIn = p => p.evaluate(() => { const a = document.activeElement; return a && a.closest('.edtype') ? a.dataset.k : ''; });
const slideOf = async (p, i) => (await K.lessonInDb(p, 'L3')).slides[i];

test('a title clicked on the slide is typed in where it is, at the slide’s own size; the saved title and the box beside it follow', async () => {
  const p = await fresh(1366);
  await editor(p);
  // hover and focus show the box; it is named, reached with Tab, and says it can be typed in
  assert.equal(await p.$eval(ON + ' [data-k="title"]', b => b.getAttribute('aria-label') + '|' + b.tabIndex), 'Title|0');
  await p.click(ON + ' [data-k="title"]');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('.edtype textarea[data-k="title"]'));
  // laid over the slide's own box: the same place and the same text size once scaled (never made smaller to fit)
  const g = await p.evaluate(() => { const a = document.querySelector('.edtype [data-k="title"]'), b = document.querySelector('.ed-stagewrap .slidebox [data-k="title"]'), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return { dx: Math.abs(ra.left - rb.left) + Math.abs(ra.top - rb.top) + Math.abs(ra.width - rb.width), fa: getComputedStyle(a).fontSize, fb: getComputedStyle(b).fontSize, hidden: getComputedStyle(b).visibility }; });
  assert.ok(g.dx < 2, 'over its box: ' + g.dx); assert.equal(g.fa, g.fb, 'the slide’s own text size'); assert.equal(g.hidden, 'hidden', 'the slide’s own drawing of the box is under it');
  await p.keyboard.type(' for today');
  const s = await until(async () => { const x = await slideOf(p, 2); return x.title === 'Warm-up for today' && x; });
  assert.ok(s, 'the lesson’s title field has it');
  assert.equal(await p.$eval('main .ed-form input[data-box="title"]', i => i.value), 'Warm-up for today', 'the box beside the slide shows it');
  assert.equal(await typingIn(p), 'title', 'and the cursor stayed on the slide while the side box changed');
  // Enter ends a one-line box and leaves the keyboard on it
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('.edtype') && document.activeElement && document.activeElement.matches('.slidebox [data-k="title"]'));
  assert.match(await p.$eval(ON + ' [data-k="title"]', b => b.textContent), /Warm-up for today/i);
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('the slide’s text typed on the slide with a bullet and bold is kept in the current Planner’s marks, shown beside it, and read the same by the current Planner', async () => {
  const p = await fresh(1366);
  await editor(p);
  await p.click(ON + ' [data-k="body"]');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('.edtype [contenteditable][data-k="body"]'));
  await p.keyboard.down('Control'); await p.keyboard.press('a'); await p.keyboard.up('Control'); await p.keyboard.press('Backspace');
  // numbers, then bullets, from their keys (the line left after clearing keeps the kind it had, as the current Planner's does)
  const kind = () => p.$eval('.edtype [data-k="body"] .rt', d => d.className);
  await p.keyboard.down('Control'); await p.keyboard.down('Shift'); await p.keyboard.press('7'); await p.keyboard.up('Shift'); await p.keyboard.up('Control');
  assert.match(await kind(), /rt-n/);
  await p.keyboard.down('Control'); await p.keyboard.down('Shift'); await p.keyboard.press('8'); await p.keyboard.up('Shift'); await p.keyboard.up('Control');
  assert.match(await kind(), /rt-b/);
  await p.keyboard.type('Read it');
  await p.keyboard.type(' ');
  await p.keyboard.down('Control'); await p.keyboard.press('b'); await p.keyboard.up('Control'); await p.keyboard.type('twice'); await p.keyboard.down('Control'); await p.keyboard.press('b'); await p.keyboard.up('Control');
  await p.keyboard.press('Enter'); await p.keyboard.press('Tab'); await p.keyboard.type('then aloud');
  const want = '• Read it **twice**\n\t• then aloud';
  const s = await until(async () => { const x = await slideOf(p, 2); return x.body === want && x; });
  assert.ok(s, 'saved as the current Planner writes it: ' + JSON.stringify((await slideOf(p, 2)).body));
  const side = await p.$eval('main .ed-form .rtbox', b => ({ b: !!b.querySelector('.rt-b b'), lvl: !!b.querySelector('.rt-b.l1'), text: b.textContent }));
  assert.ok(side.b && side.lvl && /Read it twice/.test(side.text) && /then aloud/.test(side.text), 'the box beside the slide shows the bullet, the bold and the indent: ' + JSON.stringify(side));
  // the text tools above the slide are lit while the slide's text is typed in, and show bold where the cursor is
  assert.ok(await p.$('main .slidetools.live'), 'the text tools are lit');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('.edtype') && document.activeElement && document.activeElement.matches('.slidebox [data-k="body"]'));
  assert.ok(await p.$eval(ON + ' [data-k="body"]', b => !!b.querySelector('.rt-b b')), 'the slide draws it');
  assert.deepEqual(p.errors, []);
  const l = await K.lessonInDb(p, 'L3');
  for (const [k, [a, b]] of Object.entries(await K.sameInPlanner(p, 'L3', l))) assert.deepEqual(a, b, k + ' reads the same in the current Planner');
  const theirs = await p.evaluate(() => window.__planner.L.lessons.find(x => x.id === 'L3').slides[2]);
  assert.equal(theirs.body, want); assert.equal(theirs.title, 'Warm-up');
  await p.ctx.close();
});

test('typing in the box beside the slide changes the slide; a box on the slide typed in changes the box beside it, both ways without losing the newer words', async () => {
  const p = await fresh(1366);
  await editor(p);
  await p.click('main .ed-form input[data-box="title"]'); await p.keyboard.press('End'); await p.keyboard.type(' beside');
  await p.waitForFunction(on => /Warm-up beside/i.test(document.querySelector(on + ' [data-k="title"]').textContent), {}, ON);
  await p.click(ON + ' [data-k="title"]'); await p.waitForSelector('.edtype textarea[data-k="title"]');
  assert.equal(await p.$eval('.edtype textarea', t => t.value), 'Warm-up beside', 'the slide’s box opens with the newer words');
  await p.keyboard.type(' and on');
  await p.waitForFunction(() => document.querySelector('main .ed-form input[data-box="title"]').value === 'Warm-up beside and on');
  await p.click('main .ed-form input[data-box="title"]');
  await p.waitForFunction(() => !document.querySelector('.edtype'));
  await p.keyboard.press('End'); await p.keyboard.type('!');
  const s = await until(async () => { const x = await slideOf(p, 2); return x.title === 'Warm-up beside and on!' && x; });
  assert.ok(s, 'every word kept: ' + (await slideOf(p, 2)).title);
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('keys typed at once after the click land in the box, even when they come the moment it appears', async () => {
  const p = await fresh(1366);
  await editor(p);
  // the worst order: a letter typed in the very moment the box goes into the page (before it is painted)
  await p.evaluate(on => new Promise(res => {
    const o = new MutationObserver(() => { if (!document.querySelector('.edtype [data-k]')) return; o.disconnect(); document.execCommand('insertText', false, 'Q'); res(); });
    o.observe(document.body, { childList: true, subtree: true }); document.querySelector(on + ' [data-k="title"]').click();
  }), ON);
  // and real keys straight after a click, no waiting
  await p.click(ON + ' [data-k="body"]'); await p.keyboard.type('Z');
  const s = await until(async () => { const x = await slideOf(p, 2); return /Q$/.test(x.title) && /Z/.test(x.body) && x; });
  assert.ok(s, 'both keys landed: ' + JSON.stringify(await slideOf(p, 2)));
  assert.equal(s.title, 'Warm-upQ');
  // a letter typed on a box that has the keyboard (reached with Tab) starts typing in it, and never runs a one-key shortcut
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('.slidebox [data-k="body"]'));
  const hash = await p.evaluate(() => location.hash);
  await p.focus(ON + ' [data-k="title"]'); await p.keyboard.type('n');
  assert.ok(await until(async () => (await slideOf(p, 2)).title === 'Warm-upQn'), 'the letter went into the title');
  assert.equal(await p.evaluate(() => location.hash), hash, 'n did not open To do');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('Enter opens a box reached with Tab, Escape ends it and leaves the keyboard on the box; undo takes back what was typed on the slide', async () => {
  const p = await fresh(1366);
  await editor(p);
  await p.focus(ON + ' [data-k="title"]'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('.edtype [data-k="title"]'));
  await p.keyboard.type(' undone');
  assert.ok(await until(async () => (await slideOf(p, 2)).title === 'Warm-up undone'), 'typed');
  // the arrow keys stay in the box while typing (they move between slides only when no box has the cursor)
  await p.keyboard.press('ArrowDown'); await wait(150);
  assert.equal(await p.$eval('main .ed-list .th.on', b => b.dataset.slideI), '2');
  // Alt+Down is the editor's shortcut for the next slide: not while typing on the slide
  await p.keyboard.down('Alt'); await p.keyboard.press('ArrowDown'); await p.keyboard.up('Alt'); await wait(150);
  assert.equal(await p.$eval('main .ed-list .th.on', b => b.dataset.slideI), '2', 'shortcuts wait while typing on the slide');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('.edtype') && document.activeElement && document.activeElement.matches('.slidebox [data-k="title"]'));
  await wait(900);   // a new step, as a moment's pause makes one
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  assert.ok(await until(async () => (await slideOf(p, 2)).title === 'Warm-up'), 'undo took it back: ' + (await slideOf(p, 2)).title);
  assert.equal(await p.$eval('main .ed-form input[data-box="title"]', i => i.value), 'Warm-up');
  assert.match(await p.$eval(ON + ' [data-k="title"]', b => b.textContent), /^Warm-up$/i);
  await p.keyboard.down('Control'); await p.keyboard.press('y'); await p.keyboard.up('Control');
  assert.ok(await until(async () => (await slideOf(p, 2)).title === 'Warm-up undone'), 'and redo puts it back');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('leaving the editor straight after typing on the slide keeps every word', async () => {
  const p = await fresh(1366);
  await editor(p);
  await p.click(ON + ' [data-k="title"]'); await p.waitForSelector('.edtype textarea');
  await p.keyboard.type(' kept');
  await p.evaluate(() => { location.hash = '#/lesson/L3'; });   // within the 400 ms the save waits for
  assert.ok(await until(async () => (await slideOf(p, 2)).title === 'Warm-up kept'), 'saved when the editor closed');
  // and moving to another slide straight after typing
  await editor(p);
  await p.click(ON + ' [data-k="title"]'); await p.waitForSelector('.edtype textarea');
  await p.keyboard.type('!'); await p.click('main .ed-list [data-slide-i="3"]');
  assert.ok(await until(async () => (await slideOf(p, 2)).title === 'Warm-up kept!'), 'saved when the slide changed');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('an empty slide says what to click; the picture box chooses a picture, from the mouse or Enter', async () => {
  const p = await fresh(1366);
  await editor(p, 4);
  // Saving… and Saved take the same room, so the editor under them never moves as a save starts and ends (a click aimed at a
  // button below landed beside it when the longer word wrapped to a line of its own).
  await p.evaluate(() => { window.__tops = new Set(); const see = () => { const b = document.querySelector('main [data-focus="layout"]'), st = document.querySelector('main [data-focus="save-state"]'); if (b && st) window.__tops.add(st.textContent.trim() + '@' + Math.round(b.getBoundingClientRect().top + scrollY)); };
    see(); new MutationObserver(see).observe(document.querySelector('main .ed-top'), { childList: true, subtree: true, characterData: true }); });
  await p.click('main [data-focus="add-slide"]');
  await p.waitForFunction(() => document.querySelector('main .ed-list .th.on').dataset.slideI === '5');
  await p.waitForFunction(() => [...window.__tops].some(x => /^Saving/.test(x)) && [...window.__tops].some(x => /^Saved/.test(x)), { timeout: 10000 });
  { const tops = await p.evaluate(() => [...window.__tops]); assert.equal(new Set(tops.map(x => x.split('@')[1])).size, 1, 'the layout button stays where it is through a save: ' + tops.join(', ')); }
  await p.waitForFunction(on => { const t = document.querySelector(on + ' [data-k="title"] .ls-ph'); return t && t.textContent === 'Click to type a title'; }, { timeout: 5000 }, ON);
  assert.equal(await p.$eval(ON + ' [data-k="body"] .ls-ph', x => x.textContent), 'Click to type');
  // a picture slide: its box offers a picture, and opens the picture chooser
  await p.click('main [data-focus="layout"]'); await p.waitForSelector('.sheet [data-layout="picture"]'); await p.click('.sheet [data-layout="picture"]');
  await p.waitForFunction(on => { const t = document.querySelector(on + ' [data-k="img"] .ls-ph'); return t && t.textContent === 'Click to add a picture'; }, { timeout: 5000 }, ON);
  assert.equal(await p.$eval(ON + ' [data-k="img"]', b => b.getAttribute('aria-label') + '|' + b.tabIndex), 'Picture|0');
  const [c1] = await Promise.all([p.waitForFileChooser({ timeout: 5000 }), p.click(ON + ' [data-k="img"]')]);
  assert.ok(c1, 'a click chooses a picture'); await c1.cancel();
  await p.focus(ON + ' [data-k="img"]');
  const [c2] = await Promise.all([p.waitForFileChooser({ timeout: 5000 }), p.keyboard.press('Enter')]);
  assert.ok(c2, 'so does Enter'); await c2.cancel();
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('the text tools above the slide work on the slide’s text, and every box of a layout with more boxes can be typed in', async () => {
  const L = JSON.parse(JSON.stringify(LESSONS));
  const p = await fresh(1366, L);
  await editor(p, 3);   // a Discuss slide: title, text and a bottom line
  await p.click(ON + ' [data-k="foot"]'); await p.waitForSelector('.edtype [contenteditable][data-k="foot"]');
  await p.keyboard.press('End'); await p.keyboard.type(' now');
  assert.ok(await until(async () => (await slideOf(p, 3)).foot === 'Think · Pair · Share now'), 'the bottom line is kept');
  await p.click(ON + ' [data-k="body"]'); await p.waitForSelector('.edtype [contenteditable][data-k="body"]');
  await p.keyboard.down('Control'); await p.keyboard.press('a'); await p.keyboard.up('Control');
  await p.click('main .slidetools [data-rt="numbers"]');
  assert.ok(await until(async () => (await slideOf(p, 3)).body === '1. Which word carries the poem?'), 'numbers from the tools: ' + (await slideOf(p, 3)).body);
  assert.equal(await typingIn(p), 'body', 'the tools keep the cursor in the box on the slide');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('on a phone the slide’s boxes are tapped and typed in too', async () => {
  const p = await fresh(390);
  await editor(p);
  await p.tap(ON + ' [data-k="title"]');
  await p.waitForFunction(() => document.activeElement && document.activeElement.matches('.edtype [data-k="title"]'));
  await p.keyboard.type(' on a phone');
  assert.ok(await until(async () => (await slideOf(p, 2)).title === 'Warm-up on a phone'), 'kept');
  const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(over <= 1, 'nothing runs off the side: ' + over);
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

// The way into the editor: Edit lesson beside Present (and E), a lesson just made opening in the editor, Edit on Home's lesson card
// and today's classes, and Edit lesson in a calendar card's menu.
test('Edit lesson beside Present opens the editor and reads Done there; E does the same', async () => {
  const p = await fresh(1366);
  await K.open(p, 'lesson/L3');
  const bar = await p.$eval('main .lbar', b => [...b.querySelectorAll('button')].map(x => x.dataset.focus || x.textContent.trim()));
  assert.ok(bar.indexOf('edit-lesson') >= 0 && bar.indexOf('edit-lesson') === bar.indexOf('present') - 1, 'right before Present: ' + bar.join(', '));
  assert.equal(await p.$eval('main [data-focus="edit-lesson"]', b => b.textContent.trim()), 'Edit lesson');
  assert.ok(await p.$('main [data-focus="edit-lesson"] svg'), 'with the pen');
  await p.click('main [data-focus="edit-lesson"]');
  await p.waitForFunction(() => location.hash === '#/lesson/L3/edit');
  await p.waitForSelector(ON + ' .ls-ed[data-k="title"][role="button"]', { timeout: 10000 });
  assert.equal(await p.$eval('main [data-focus="edit-lesson"]', b => b.textContent.trim()), 'Done');
  assert.equal(await p.$eval('main .lh [aria-checked="true"]', b => b.textContent.trim()), 'Edit', 'the Lesson | Slides | Edit choice stays and follows');
  // E pressed the moment Done has changed the address, before the page is drawn again, opens the editor again: the key goes by
  // the address as it is, not by the view the page last drew (which sent it back to the lesson it was already on).
  await p.evaluate(() => addEventListener('hashchange', function f() { if (location.hash !== '#/lesson/L3') return; removeEventListener('hashchange', f);
    if (document.activeElement) document.activeElement.blur(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true })); }));
  await p.click('main [data-focus="edit-lesson"]');
  await p.waitForFunction(() => location.hash === '#/lesson/L3/edit', { timeout: 10000 });
  await p.waitForSelector(ON + ' .ls-ed[data-k="title"][role="button"]', { timeout: 10000 });
  await p.click('main [data-focus="edit-lesson"]');
  await p.waitForFunction(() => location.hash === '#/lesson/L3');
  // E from the keyboard, both ways (with nothing typed in)
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.press('e');
  await p.waitForFunction(() => location.hash === '#/lesson/L3/edit');
  await p.waitForSelector(ON + ' .ls-ed[data-k="title"][role="button"]', { timeout: 10000 });
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.press('e');
  await p.waitForFunction(() => location.hash === '#/lesson/L3');
  // The Slides view's strip of slides is one Tab stop (the button keeps the page under 25 presses): the arrow keys move along it
  await K.open(p, 'lesson/L3/slides');
  await p.waitForSelector('main .slidestrip [data-slide-i="0"]');
  assert.deepEqual(await p.$$eval('main .slidestrip button', bs => bs.map(b => b.tabIndex)).then(a => [a[0], a.slice(1).every(x => x === -1)]), [0, true]);
  await p.focus('main .slidestrip [data-slide-i="0"]');
  await p.keyboard.press('ArrowRight');
  await p.waitForFunction(() => document.activeElement.dataset.slideI === '1' && document.activeElement.tabIndex === 0);
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('a lesson just made from a class page or the calendar opens in the editor, its empty slide saying what to click; one with slides opens on the Lesson view', async () => {
  const p = await fresh(1366);
  await K.open(p, 'class/c1');
  await p.click('main [data-plan="A1|2026-11-02"]');
  await p.waitForFunction(() => /^#\/lesson\/[^/]+\/edit$/.test(location.hash) && !/\/L\d\//.test(location.hash), { timeout: 10000 });
  await p.waitForSelector(ON + ' .ls-ed[data-k="title"][role="button"]', { timeout: 10000 });
  await K.open(p, 'calendar/class');
  await p.click('main [data-plan="A2|2026-10-28"]');
  await p.waitForFunction(() => /^#\/lesson\/[^/]+\/edit$/.test(location.hash) && !/\/L\d\//.test(location.hash), { timeout: 10000 });
  await p.waitForSelector('main .editor ' + ON.slice(5) + ' .ls-ed[data-k="title"][role="button"]', { timeout: 10000 });
  await p.click('main .ed-list [data-slide-i="2"]');
  await p.waitForFunction(on => { const t = document.querySelector(on + ' [data-k="title"] .ls-ph'); return t && t.textContent === 'Click to type a title'; }, { timeout: 5000 }, ON);
  assert.equal(await p.$('dialog[open]'), null, 'no tutorial on the way in');
  await K.open(p, 'calendar/class');
  await p.click('main a[data-lesson="L3"]');
  await p.waitForFunction(() => location.hash === '#/lesson/L3');
  await p.waitForSelector('main .lessonpage', { timeout: 10000 });
  assert.equal(await p.$eval('main .lessonpage', e => e.dataset.view), 'lesson');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('Home offers Edit on the lesson card and on today’s classes, and a calendar card’s menu has Edit lesson', async () => {
  const p = await fresh(1366);
  await p.emulateTimezone('UTC');   // this fixture asks which class meets at STEADY's fixed instant
  await K.open(p, 'home');
  await p.waitForSelector('[data-home="teach"] [data-tedit]', { timeout: 20000 });
  const rows = await p.$$eval('[data-home="teach"] [data-tedit]', a => a.map(x => [x.dataset.tedit, x.hash, x.textContent, x.getAttribute('aria-label')]));
  assert.ok(rows.some(r => r[1] === '#/lesson/L2/edit' && r[2] === 'Edit' && /: Edit$/.test(r[3])), JSON.stringify(rows));
  const now = await p.$eval('[data-now-edit]', a => [a.hash, a.textContent.trim(), !!a.querySelector('svg')]).catch(() => null);
  assert.ok(now && /^#\/lesson\/L\d\/edit$/.test(now[0]) && now[1] === 'Edit lesson' && now[2], 'the lesson card: ' + JSON.stringify(now));
  await p.click('[data-now-edit]');
  await p.waitForFunction(h => location.hash === h, {}, now[0]);
  await p.waitForSelector(ON + ' .ls-ed[data-k="title"][role="button"]', { timeout: 10000 });
  await K.open(p, 'calendar/class');
  await p.click('.lcw a[data-lesson="L3"]', { button: 'right' }); await p.waitForSelector('.pop [role="menuitem"]');
  await K.item(p, 'Edit lesson');
  await p.waitForFunction(() => location.hash === '#/lesson/L3/edit');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});
