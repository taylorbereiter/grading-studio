// The cards and bars over a paper: a page's own buttons stay clear of the comments, the text box's bar and an open comment stay in
// reach and with their words, Escape keeps a comment just typed, a picked mark has its colours, and a Word paper's row and tools say
// what they do. npm run next:browser. Every student is made up.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { makePaper, makeDocx } = require('../../../test/helpers/fixtures.js');
const { serveSite, openPapers, wait, launch } = require('./mark-near.js');

const ARIA = 'Aria Testwell', BRAM = 'Bram Sample', CLEO = 'Cleo Fixture';
let browser, srv, files;
before(async () => {
  srv = await serveSite(); browser = await launch();
  const word = Array.from({ length: 12 }, (_, i) => 'Paragraph ' + i + ' has some words about the story.').join('</w:t></w:r></w:p><w:p><w:r><w:t>');
  files = { [ARIA + '/Essay.pdf']: await makePaper({ pages: 2 }), [BRAM + '/Essay.docx']: makeDocx(word), [CLEO + '/Essay.docx']: makeDocx(word), [CLEO + '/Notes.pdf']: await makePaper({ pages: 1 }) };
});
after(async () => { await browser.close(); await srv.close(); });
async function paper(run) {
  const a = await openPapers(browser, srv, files), p = a.p;
  await p.evaluate(() => document.querySelector('[data-repx]')?.click());
  await a.student(ARIA);
  a.put = (k, ...ms) => p.evaluate((k, ms) => { const S = window.__mark.state(), pg = S.pages[k]; pg.marks().push(...ms); S.pages.forEach(q => q.refresh && q.refresh()); }, k, ms).then(() => wait(250));
  a.note = async (x, y, words) => { await a.tool('note'); await a.click(0, x, y); await p.waitForSelector('.mk-paper .pop textarea'); await p.keyboard.type(words); await p.keyboard.press('Enter'); await wait(100); };
  a.word = async key => { await p.click('[data-st="' + await a.index(key) + '"]'); await p.waitForFunction(k => { const s = window.__mark.state(); return s.batch.students[s.cur].key === k && document.querySelector('.docx [data-wnote]'); }, { timeout: 60000 }, key); await wait(150); };
  a.dark = k => p.$eval('[data-tool="' + k + '"]', e => e.getAttribute('aria-disabled') === 'true');
  a.color = (k, i) => p.evaluate((k, i) => window.__mark.state().pages[k].marks()[i].color, k, i);
  a.scroll = async top => { await p.evaluate(t => { document.querySelector('.mk-paper').scrollTop = t; }, top); await wait(120); };
  await run(a, p); assert.deepEqual(a.errors, []); await a.close();
}
const box = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
// the controls of a bar or card that can't be pressed where they are, and those hanging out of it
const lost = (p, sel, items) => p.$eval(sel, (el, items) => { const b = el.getBoundingClientRect(); return [...el.querySelectorAll(items)].filter(e => { const r = e.getBoundingClientRect(); if (!r.width) return false; const h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !h || !e.contains(h) || r.left < b.left || r.right > b.right || r.bottom > b.bottom + .5; }).map(e => e.outerHTML.slice(0, 80)); }, items);

test('A comment at the top of a page opens from anywhere on its card; the page buttons sit above the page and still work', () => paper(async (a, p) => {
  await a.note(300, 24, 'Add your name and the date at the top of the page');
  await a.scroll(0);
  const card = await p.evaluate(() => { const pg = window.__mark.state().pages[0], b = pg.boxes[0], c = pg.canvas.getBoundingClientRect(); return { left: c.left + b.x * pg.s, top: c.top + b.y * pg.s, right: c.left + (b.x + b.w) * pg.s, bottom: c.top + (b.y + b.h) * pg.s }; });
  await p.mouse.move(card.left + 30, card.bottom + 80); await p.mouse.move(card.right - 20, card.bottom - 6, { steps: 4 }); await wait(250);
  const over = await p.evaluate(c => { const s = new Set(); for (let x = c.left + 3; x < c.right; x += 6) for (let y = c.top + 2; y < c.bottom; y += 3) s.add(document.elementFromPoint(x, y).tagName); return [...s]; }, card);
  assert.deepEqual(over, ['CANVAS'], 'nothing lies over the card');
  await p.mouse.click(card.right - 25, card.top + 8); await p.waitForSelector('.mk-paper .pop textarea', { timeout: 3000 }); await p.keyboard.press('Escape');
  // from the page up to the buttons: they stay shown, clear of the page, the file's name and each other's page
  const bar = await box(p, '.pg .rchip'), page = await box(p, 'canvas[data-page]'), head = await box(p, '.mk-paper .fhead');
  assert.ok(bar.bottom <= page.top && bar.top >= head.bottom - 1 && Math.abs(bar.right - page.right) < 2, JSON.stringify([bar, page, head]));
  await p.mouse.move(bar.right - 60, page.top + 20); await wait(60); await p.mouse.move(bar.right - 60, page.top + 1); await p.mouse.move(bar.right - 60, bar.bottom - 3, { steps: 6 }); await wait(250);
  assert.ok(+await p.$eval('.pg .rchip', e => getComputedStyle(e).opacity) > .9, 'still shown with the pointer on them');
  assert.deepEqual(await lost(p, '.pg .rchip', 'button'), []);
  const second = await p.$$eval('.pg', l => l[1].querySelector('.rchip').getBoundingClientRect().top - l[0].getBoundingClientRect().bottom);
  assert.ok(second >= 0, 'and in the gap between two pages');
  await p.click('.pg .rchip [data-rot="1"]'); await p.waitForFunction(() => { const q = window.__mark.state().pages[0]; return !!q && q.W > q.H; }, { timeout: 10000, polling: 50 });
}));

test('The text box\'s bar is all in reach near the right edge, under the top bar, and as the paper is scrolled', () => paper(async (a, p) => {
  const ok = async what => assert.deepEqual(await lost(p, '.edbar', 'button, [data-grip]'), [], what);
  await a.tool('text');
  await a.click(0, 560, 300); await p.waitForSelector('.edbar'); await ok('near the right edge');
  const ed = await box(p, 'textarea.ed'); assert.ok((await box(p, '.edbar')).bottom <= ed.top, 'above the box where there is room');
  await p.keyboard.type('Check this'); await p.keyboard.press('Escape');
  // just under the top bar: the bar goes below the box
  await p.evaluate(() => { const pg = window.__mark.state().pages[0], P = document.querySelector('.mk-paper'); P.scrollTop += pg.canvas.getBoundingClientRect().top + 330 * pg.s - P.getBoundingClientRect().top - 16; }); await wait(120);
  const q = await a.at(0, 100, 330, false); await p.mouse.click(q.x, q.y); await p.waitForSelector('.edbar'); await p.keyboard.type('And this'); await ok('just under the top bar');
  assert.ok((await box(p, '.edbar')).top >= (await box(p, 'textarea.ed')).bottom, 'below the box');
  await p.evaluate(() => { document.querySelector('.mk-paper').scrollTop -= 200; }); await wait(150);
  assert.ok((await box(p, '.edbar')).bottom <= (await box(p, 'textarea.ed')).top, 'above it again once there is room'); await ok('scrolled');
  await p.click('.edbar [data-tc="blue"]'); await p.keyboard.press('Escape'); assert.equal((await a.marks()).at(-1).color, '#1F5FD1');
}));

test('An open comment stays beside its words through zoom and a folded panel', () => paper(async (a, p) => {
  await a.tool('note'); await a.click(0, 200, 380); await p.waitForSelector('.mk-paper .pop textarea'); await p.keyboard.type('Say more');
  const off = () => p.evaluate(() => { const S = window.__mark.state(), pg = S.pages[0], m = pg.pending, c = pg.canvas.getBoundingClientRect(), r = document.querySelector('.mk-paper .pop').getBoundingClientRect(), P = document.querySelector('.mk-paper').getBoundingClientRect(), x = c.left + m.ax * pg.s, y = c.top + m.ay * pg.s;
    return { dx: Math.round(r.left - x), dy: Math.round(Math.max(r.top - y, y - r.bottom)), s: pg.s, seen: r.top >= P.top && r.bottom <= P.bottom && r.left >= P.left && r.right <= P.right + 1 }; });
  const near = (o, what) => assert.ok(Math.abs(o.dx - 12) <= 2 && Math.abs(o.dy - 12) <= 2 && o.seen, what + ' ' + JSON.stringify(o));
  const first = await off(); near(first, 'as it opens');
  for (let i = 0; i < 4; i++) { await p.click('[data-zoom0] ~ button, [data-zoom0] ~ * button'); await wait(60); }
  await wait(300); const big = await off(); assert.ok(big.s > first.s * 1.3, 'zoomed in'); near(big, 'zoomed in');
  await p.click('[data-zoom0]'); await wait(300); near(await off(), 'back at 100%');
  await p.click('.mk-side [aria-label="Fold away the score panel"]'); await wait(500); const wide = await off(); assert.ok(wide.s > first.s * 1.1, 'the paper grows'); near(wide, 'with the score panel folded');
  await p.click('[data-panelshow]'); await wait(500);
  await p.setViewport({ width: 1120, height: 800 }); await wait(600); const small = await off(); assert.notEqual(small.s, first.s); near(small, 'in a smaller window');
  assert.equal(await p.$eval('.mk-paper .pop textarea', e => e.value), 'Say more');
}));

test('Escape keeps a new comment that has words, drops an empty one, and puts an old one back as it was', () => paper(async (a, p) => {
  await a.tool('note'); await a.click(0, 200, 300); await p.waitForSelector('.mk-paper .pop textarea'); await p.keyboard.type('A whole sentence'); await p.keyboard.press('Escape'); await wait(80);
  assert.deepEqual((await a.marks()).map(m => m.text), ['A whole sentence']); assert.equal((await a.look()).undo, 1);
  await a.click(0, 200, 500); await p.waitForSelector('.mk-paper .pop textarea'); await p.keyboard.type('  '); await p.keyboard.press('Escape'); await wait(80);
  assert.equal((await a.marks()).length, 1); assert.equal((await a.look()).undo, 1);
  const q = await p.evaluate(() => { const pg = window.__mark.state().pages[0], b = pg.boxes[0], c = pg.canvas.getBoundingClientRect(); return { x: c.left + (b.x + b.w / 2) * pg.s, y: c.top + (b.y + b.h / 2) * pg.s }; });
  await p.mouse.click(q.x, q.y); await p.waitForSelector('.mk-paper .pop textarea'); await p.keyboard.type(' and more'); await p.keyboard.press('Escape'); await wait(80);
  assert.deepEqual((await a.marks()).map(m => m.text), ['A whole sentence']);
  await a.undo(); assert.equal((await a.marks()).length, 0, 'one undo step takes it away');
}));

test('A picked mark shows its colours without moving a button, and a colour changes that mark only', () => paper(async (a, p) => {
  const RED = '#D7263D', BLUE = '#1F5FD1', GREEN = '#1E8A4C';
  await a.put(0, { t: 'oval', color: RED, sw: 1.6, x: 200, y: 200, w: 120, h: 60 }, { t: 'hl', color: '#FFE45C', x: 200, y: 500, w: 120, h: 14 }, { t: 'stamp', k: 'star', x: 450, y: 600, size: 44 });
  const ink = () => p.evaluate(() => [window.__mark.state().inkColor, window.__mark.state().hlColor, localStorage.getItem('gs.ink')]), was = await ink();
  const spots = () => p.$$eval('.mk-tools button[data-tool], .mk-tools [data-undo], .mk-tools [data-redo], .mk-tools [data-snip]', l => l.map(e => Math.round(e.getBoundingClientRect().top)));
  await a.tool('select'); const at = await spots(); assert.equal(await p.$('.mk-tools .sw'), null);
  await a.click(0, 202, 230); assert.equal((await a.look()).picked, 'oval');
  assert.deepEqual(await spots(), at, 'the buttons stay where they are');
  assert.deepEqual(await p.$$eval('.mk-tools .sw', l => l.map(e => e.dataset.sw + (e.getAttribute('aria-pressed') === 'true' ? '*' : ''))), ['red*', 'blue', 'green', 'purple', 'black']);
  await p.click('.mk-tools [data-sw="blue"]'); assert.equal(await a.color(0, 0), BLUE); assert.equal((await a.look()).undo, 1);
  assert.equal(await p.$eval('.mk-tools [data-sw="blue"]', e => e.getAttribute('aria-pressed')), 'true');
  // right-click: on it, and in the middle of it while it is picked
  for (const [x, c, hex] of [[202, 'green', GREEN], [260, 'red', RED]]) {
    const q = await a.at(0, x, 230); await p.mouse.click(q.x, q.y, { button: 'right' }); await p.waitForSelector('.mk-menu');
    await p.click('.mk-menu [data-ink-pick="' + c + '"]'); assert.equal(await a.color(0, 0), hex);
    assert.equal(await p.$eval('.mk-menu [data-ink-pick="' + c + '"]', e => e.getAttribute('aria-pressed')), 'true');
    await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.mk-menu'));
  }
  // a highlight has the highlight colours; a sticker has none
  await a.click(0, 260, 507); assert.equal((await a.look()).picked, 'hl'); await p.click('.mk-tools [data-sw="pink"]'); assert.equal(await a.color(0, 1), '#FFB8D6');
  await a.click(0, 450, 600); assert.equal((await a.look()).picked, 'stamp'); assert.equal(await p.$('.mk-tools .sw'), null);
  assert.deepEqual(await ink(), was, 'the ink for the next mark is as it was');
  for (let i = 0; i < 4; i++) await a.undo(); assert.equal(await a.color(0, 0), RED); assert.equal(await a.color(0, 1), '#FFE45C');
  // off every mark, the menu's colours are still the ink
  const q = await a.at(0, 100, 420); await p.mouse.click(q.x, q.y, { button: 'right' }); await p.waitForSelector('.mk-menu'); await p.click('.mk-menu [data-ink-pick="blue"]');
  assert.equal((await ink())[0], 'blue'); assert.equal(await a.color(0, 0), RED);
}));

test('A Word paper: the file\'s menu beside Download, no empty bar, and the drawing tools say what they need', () => paper(async (a, p) => {
  await a.tool('pen'); await a.word(BRAM);
  assert.equal(await p.$eval('.docx .wbar', e => e.getClientRects().length), 0, 'no empty bar');
  assert.ok((await box(p, '[data-wdl]')).right <= (await box(p, '.fwrap > .mk-fmenu')).left, 'Download and the menu are side by side');
  for (const k of ['pen', 'hl', 'oval', 'text', 'check', 'erase', 'stamp']) assert.equal(await a.dark(k), true, k);
  for (const k of ['select', 'note']) assert.equal(await a.dark(k), false, k);
  const said = () => p.$$eval('.toast span', l => l.map(e => e.textContent)), WORDS = 'Pen, check marks and stamps work on PDF pages. To use them here, turn this Word file into a PDF.';
  assert.equal(await p.$eval('[data-tool="hl"]', e => e.title), WORDS);
  // pen in hand from the last paper: a press on the words says why nothing is drawn, once
  const q = await p.$$eval('.dpage p.wp', l => { const r = l[3].getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 }; });
  assert.deepEqual(await said(), []); await p.mouse.click(q.x, q.y); await p.mouse.click(q.x + 200, q.y + 20); await wait(100); assert.deepEqual(await said(), [WORDS]);
  await p.click('[data-tool="check"]'); await wait(80); assert.deepEqual(await said(), [WORDS]); assert.equal((await a.look()).tool, 'pen', 'a gray tool is not picked up');
  // (the tests' own styles hide the notices, so the button is pressed in the page)
  await p.$eval('.toast button:not(.x)', e => e.click());
  await p.waitForSelector('dialog[open] [data-ok]', { visible: true }); await wait(300); await p.click('dialog[open] [data-ok]');
  await p.waitForFunction(() => window.__mark.state().pages.length > 0 && window.__mark.ready, { timeout: 60000, polling: 50 }); await wait(200);
  assert.equal(await a.dark('pen'), false, 'pages now, so the tools work'); await a.drag(0, [[100, 100], [140, 120], [180, 100]]); assert.equal((await a.marks()).at(-1).t, 'pen');
  // a Word file beside a PDF: the tools are for the PDF, and the Word page says so; Comment still comments
  await a.word(CLEO); assert.equal(await a.dark('pen'), false); assert.equal((await a.look()).tool, 'pen');
  const r = await p.$$eval('.dpage p.wp', l => { l[3].scrollIntoView({ block: 'center' }); const b = l[3].getBoundingClientRect(); return { x: b.x + 60, y: b.y + b.height / 2 }; });
  await p.evaluate(() => { for (const x of document.querySelectorAll('.toast .x')) x.click(); }); await wait(80);
  await a.tool('select'); await p.mouse.click(r.x, r.y); await wait(80); assert.deepEqual((await said()).filter(x => x === WORDS), []);
  await a.tool('hl'); await p.mouse.click(r.x, r.y); await wait(80); assert.deepEqual((await said()).filter(x => x === WORDS), [WORDS]);
  await a.tool('note'); await p.mouse.click(r.x, r.y); await p.waitForSelector('.wpop textarea', { timeout: 5000 });
}));

test('Every button is inside the comment card and the Screenshot bar, in the longest languages too', async () => {
  for (const lang of ['', 'de', 'fr']) await paper(async (a, p) => {
    if (lang) { await p.evaluate(l => localStorage.setItem('gs.lang', JSON.stringify(l)), lang); await p.reload(); await a.ready(); await a.student(ARIA); await p.waitForFunction(l => document.documentElement.lang === l, {}, lang); }
    await a.note(100, 300, 'Say more');
    const q = await p.evaluate(() => { const pg = window.__mark.state().pages[0], b = pg.boxes[0], c = pg.canvas.getBoundingClientRect(); return { x: c.left + (b.x + b.w / 2) * pg.s, y: c.top + (b.y + b.h / 2) * pg.s }; });
    await p.mouse.click(q.x, q.y); await p.waitForSelector('.mk-paper .pop [data-a=del]');
    assert.deepEqual(await lost(p, '.mk-paper .pop', 'button, textarea'), [], lang + ' card'); await p.keyboard.press('Escape');
    await p.click('[data-snip]'); await p.waitForSelector('[data-sniplayer] .snipbar'); await wait(100);
    for (const w of [1440, 1024, 669, 390]) { await p.setViewport({ width: w, height: 800 }); await wait(150); assert.deepEqual(await lost(p, '.snipbar', 'button, input'), [], lang + ' Screenshot bar at ' + w); }
    await p.keyboard.press('Escape');
  });
});
