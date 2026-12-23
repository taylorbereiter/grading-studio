// Drawing near what is on the page already: a stroke, a highlight or a check starts where it is pressed and leaves the marks there
// alone, a still click on one picks it up, the next comment on a line of writing opens, a click that puts a menu away leaves no dot,
// a dragged mark never leaves the pages, and a text box closed as it was is no step. npm run next:browser. Every student is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { makePaper } = require('../../../test/helpers/fixtures.js');
const { serveSite, openPapers, wait, launch } = require('./mark-near.js');

let browser, srv, files;
before(async () => { srv = await serveSite(); browser = await launch(); files = { 'Aria Testwell/Essay.pdf': await makePaper({ pages: 2 }), 'Bram Sample/Essay.pdf': await makePaper({ pages: 1 }) }; });
after(async () => { await browser.close(); await srv.close(); });
const kinds = l => l.map(m => m.t);
async function paper(run) {
  const a = await openPapers(browser, srv, files); await a.student('Aria Testwell');
  // marks put on a page straight away, as if she had made them
  a.put = (k, ...ms) => a.p.evaluate((k, ms) => { const S = window.__mark.state(), pg = S.pages[k]; pg.marks().push(...ms); S.pages.forEach(q => window.__mark.renderPage && q.refresh && q.refresh()); }, k, ms);
  await run(a, a.p); assert.deepEqual(a.errors, []); await a.close();
}
const CHECK = (x, y) => ({ t: 'check', color: '#2E7D32', x, y, size: 22 });

test('Pen, highlighter, circle and check started on a mark draw there; a still click picks the mark up', () => paper(async (a, p) => {
  await a.put(0, CHECK(300, 600), { t: 'text', color: '#D92D20', x: 200, y: 650, size: 14, text: 'Good hook here', bw: 200 }, { t: 'stamp', k: 'star', x: 450, y: 600, size: 44 });
  const first = await a.marks(), same = async (n, what) => { const ms = await a.marks(); assert.deepEqual(ms.slice(0, 3), first, what + ': the marks there stay as they are'); assert.equal(ms.length, n, what); return ms.at(-1); };
  await a.tool('pen'); await a.drag(0, [[300, 602], [330, 612], [356, 600]]);
  assert.equal((await same(4, 'pen')).t, 'pen'); assert.equal((await a.look()).tool, 'pen');
  await a.drag(0, [[450, 600], [480, 612], [500, 600]]); assert.equal((await same(5, 'pen from a sticker')).t, 'pen');
  await a.tool('hl'); await a.drag(0, [[250, 657], [290, 657], [330, 657]]);
  assert.equal((await same(6, 'highlight')).t, 'hl'); assert.equal((await a.look()).tool, 'hl');
  await a.tool('oval'); await a.drag(0, [[300, 602], [340, 640], [360, 660]]); assert.equal((await same(7, 'circle')).t, 'oval');
  // checks close together, one after another, and one wobbled over a sticker
  await a.tool('check'); await a.click(0, 312, 600); await a.click(0, 324, 600); await a.drag(0, [[450, 600], [460, 606]]);
  assert.deepEqual(kinds((await a.marks()).slice(7)), ['check', 'check', 'check']); assert.equal((await a.look()).tool, 'check'); await same(10, 'checks');
  // still clicks
  await a.click(0, 328, 599); assert.deepEqual([(await a.look()).tool, (await a.look()).picked], ['select', 'check']); await same(10, 'a check clicked with Check');
  await a.tool('pen'); await a.click(0, 450, 612); assert.deepEqual([(await a.look()).tool, (await a.look()).picked], ['select', 'stamp']); await same(10, 'a sticker clicked with the pen');
  await a.tool('pen'); await a.click(0, 215, 657); await p.waitForSelector('textarea.ed'); assert.equal((await a.look()).tool, 'text'); await p.keyboard.press('Escape'); await same(10, 'her text clicked with the pen');
}));

test('A second comment on the same line of writing opens; a drag up or down still moves the first one\'s line', () => paper(async (a, p) => {
  await a.tool('note'); await a.click(0, 90, 400); await p.waitForSelector('.pop textarea'); await p.keyboard.type('First'); await p.keyboard.press('Enter'); await wait(80);
  const line = () => p.evaluate(() => window.__mark.state().pages[0].boxes.find(b => b.n.text === 'First').ry), y = await line(), one = (await a.marks())[0];
  await a.click(0, 300, y); await p.waitForSelector('.pop textarea', { timeout: 3000 }); await p.keyboard.type('Second'); await p.keyboard.press('Enter'); await wait(80);
  await a.drag(0, [[380, y], [420, y + 1], [470, y + 4]]); await p.waitForSelector('.pop textarea', { timeout: 3000 }); await p.keyboard.type('Third'); await p.keyboard.press('Enter'); await wait(80);
  const ms = await a.marks(); assert.deepEqual(ms.map(m => m.text), ['First', 'Second', 'Third']); assert.deepEqual(ms[0], one, 'the first comment and its line stay');
  assert.equal((await a.look()).tool, 'note');
  // up or down: the line moves, one step
  const undo = (await a.look()).undo; await a.drag(0, [[200, y], [201, y + 12], [202, y + 24]]);
  assert.equal((await a.marks()).length, 3); assert.ok(Math.abs(await line() - y - 24) < 3, 'the line moved: ' + [y, await line()]); assert.equal((await a.look()).undo, undo + 1); assert.equal(await p.$('.pop textarea'), null);
  await a.undo(); assert.ok(Math.abs(await line() - y) < 1);
  // with Select it moves as it always has, and an open box is only closed by a click along its neighbour's line
  await a.tool('select'); await a.drag(0, [[200, y], [201, y + 20]]); assert.ok(Math.abs(await line() - y - 20) < 3); await a.undo();
}));

test('A click that closes a menu or leaves a typing box draws nothing; a stroke does', () => paper(async (a, p) => {
  await a.tool('pen');
  await p.click('[data-lf-open]'); await p.waitForSelector('.mk-lfmenu'); await a.click(0, 300, 300); assert.equal(await p.$('.mk-lfmenu'), null); assert.deepEqual(await a.marks(), [], 'menu');
  const q = await a.at(0, 300, 300); await p.mouse.click(q.x, q.y, { button: 'right' }); await p.waitForSelector('.mk-menu'); await a.click(0, 100, 300); assert.equal(await p.$('.mk-menu'), null); assert.deepEqual(await a.marks(), [], 'right-click menu');
  await p.click('.mk-find input'); await a.click(0, 300, 320); assert.deepEqual(await a.marks(), [], 'Find box');
  const box = await p.$('.mk-panel textarea, [data-comment], .mk-score textarea, .mk-side textarea') || await p.evaluateHandle(() => [...document.querySelectorAll('textarea')].find(e => e.getClientRects().length));
  await box.asElement().click(); await p.keyboard.type('Nice work'); await a.click(0, 300, 340); assert.deepEqual(await a.marks(), [], 'the student comment');
  assert.notEqual(await p.evaluate(() => document.activeElement.tagName), 'TEXTAREA');
  await a.tool('check'); await p.click('[data-lf-open]'); await p.waitForSelector('.mk-lfmenu'); await a.click(0, 300, 300); assert.deepEqual(await a.marks(), [], 'no check either');
  // the click after it is a real one, and leaving a box with Check in hand still checks
  await a.click(0, 300, 300); assert.deepEqual(kinds(await a.marks()), ['check']);
  await p.click('.mk-find input'); await a.click(0, 400, 300); assert.deepEqual(kinds(await a.marks()), ['check', 'check']);
  await a.tool('pen'); await a.click(0, 300, 500); assert.deepEqual(kinds(await a.marks()), ['check', 'check', 'pen'], 'a dot meant as one');
  await p.click('.mk-find input'); await a.drag(0, [[200, 540], [240, 550], [280, 540]]);
  await p.click('[data-lf-open]'); await p.waitForSelector('.mk-lfmenu'); await a.drag(0, [[200, 580], [240, 590], [280, 580]]);
  assert.deepEqual(kinds(await a.marks()), ['check', 'check', 'pen', 'pen', 'pen']);
}));

test('A mark dragged off its page lands on the page it is dropped on, or stops at the edge', () => paper(async (a, p) => {
  await a.put(0, CHECK(300, 740), { t: 'text', color: '#D92D20', x: 100, y: 730, size: 14, text: 'Good point', bw: 120 });
  await a.tool('select');
  const down = async (from, to) => { const s = await a.at(0, ...from), r = await p.evaluate(() => { const [x, y] = window.__mark.state().pages.map(q => q.canvas.getBoundingClientRect()); return { gap: y.top, end: x.bottom, s: window.__mark.state().pages[1].s, left: y.left }; });
    await p.mouse.move(s.x, s.y); await p.mouse.down(); await p.mouse.move(s.x, s.y + 10, { steps: 2 }); const q = to(r, s); await p.mouse.move(q.x, q.y, { steps: 6 }); await wait(60); await p.mouse.up(); await wait(60); };
  const before = await a.marks(), undo = (await a.look()).undo;
  await down([299, 746], (r, s) => ({ x: r.left + 200 * r.s, y: r.gap + 60 * r.s }));
  assert.deepEqual(kinds(await a.marks(0)), ['text']);
  let m = (await a.marks(1))[0]; assert.ok(Math.abs(m.x - 201) < 3 && Math.abs(m.y - 54) < 3, 'where it was let go: ' + [m.x, m.y]);
  assert.equal((await a.look()).undo, undo + 1);
  await a.undo(); assert.deepEqual(await a.marks(0), before); assert.deepEqual(await a.marks(1), []);
  await a.redo(); assert.deepEqual([kinds(await a.marks(0)), kinds(await a.marks(1))], [['text'], ['check']]);
  // it can be picked up there, and dragged back past the top of its page into the gap it stops at the edge
  await a.tool('select'); await a.click(1, m.x - 2, m.y + 6); assert.equal((await a.look()).picked, 'check');
  await a.undo();
  // text goes too
  await down([110, 737], (r) => ({ x: r.left + 210 * r.s, y: r.gap + 107 * r.s }));
  m = (await a.marks(1))[0]; assert.equal(m.t, 'text'); assert.ok(Math.abs(m.x - 200) < 3 && Math.abs(m.y - 100) < 3, [m.x, m.y].join());
  await a.undo();
  // off the side: the whole mark stays on the page
  await down([299, 746], (r) => ({ x: r.left - 40, y: r.end - 100 }));
  m = (await a.marks(0)).find(x => x.t === 'check'); assert.ok(m.x >= 9.8 && m.x < 11, 'at the left edge: ' + m.x);
  await a.undo();
  // and the arrow keys stop there too
  await a.click(0, 299, 746); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.down('Shift'); for (let i = 0; i < 8; i++) await p.keyboard.press('ArrowDown'); await p.keyboard.up('Shift');
  m = (await a.marks(0)).find(x => x.t === 'check'); assert.ok(m.y <= 792 - 7 && m.y > 775, 'at the foot: ' + m.y);
}));

test('A text box opened and closed as it was is no step, and Redo stays', () => paper(async (a, p) => {
  await a.tool('text'); await a.click(0, 200, 300); await p.waitForSelector('textarea.ed'); await p.keyboard.type('Good hook'); await p.keyboard.press('Escape');
  await a.tool('check'); await a.click(0, 400, 300); await a.undo();
  const was = await a.look(); assert.deepEqual([was.undo, was.redo], [1, 1]);
  await a.tool('pen'); await a.click(0, 215, 300); await p.waitForSelector('textarea.ed'); await p.keyboard.press('Escape'); await wait(60);
  const now = await a.look(); assert.deepEqual([now.undo, now.redo], [1, 1]);
  await a.redo(); assert.deepEqual(kinds(await a.marks()), ['text', 'check']); await a.undo();
  // changed: one step, and it goes back to what it said
  await a.tool('text'); await a.click(0, 215, 300); await p.waitForSelector('textarea.ed'); await p.keyboard.press('End'); await p.keyboard.type('!'); await p.keyboard.press('Escape'); await wait(60);
  assert.equal((await a.marks())[0].text, 'Good hook!'); assert.equal((await a.look()).undo, 2);
  await a.undo(); assert.equal((await a.marks())[0].text, 'Good hook');
  // its size, too
  await a.click(0, 215, 300); await p.waitForSelector('.edbar'); await p.click('.edbar [data-sz="1"]'); await p.keyboard.press('Escape'); await wait(60);
  assert.equal((await a.marks())[0].size, 16); await a.undo(); assert.equal((await a.marks())[0].size, 14);
  // emptied: gone, and Undo brings it back
  await a.click(0, 215, 300); await p.waitForSelector('textarea.ed'); await p.$eval('textarea.ed', e => e.select()); await p.keyboard.press('Backspace'); await p.keyboard.press('Escape'); await wait(60);
  assert.deepEqual(await a.marks(), []); await a.undo(); assert.equal((await a.marks())[0].text, 'Good hook');
}));
