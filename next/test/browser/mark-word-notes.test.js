// Comments on a Word paper are kept however the box is left (Done, Enter, Escape, the next words, another student, another tool, Close, Back,
// a reload, the page hidden), and each one added, changed or deleted is one step for Undo and Redo, on the paper it belongs to and
// nowhere else. npm run next:browser. Every student here is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { makePaper, makeDocx } = require('../../../test/helpers/fixtures.js');
const { serveSite, openPapers, wait, launch } = require('./mark-near.js');

const ARIA = 'Aria Testwell', CLEO = 'Cleo Fixture', DOV = 'Dov Madeup';
let browser, srv, files;
before(async () => {
  srv = await serveSite(); browser = await launch();
  const word = Array.from({ length: 30 }, (_, i) => 'Paragraph ' + i + ' has some words about the story.').join('</w:t></w:r></w:p><w:p><w:r><w:t>');
  files = { [ARIA + '/Essay.pdf']: await makePaper({ pages: 1 }), [CLEO + '/Essay.docx']: makeDocx(word), [DOV + '/Essay.pdf']: await makePaper({ pages: 1 }) };
});
after(async () => { await browser.close(); await srv.close(); });

async function word() {
  const a = await openPapers(browser, srv, files), p = a.p;
  a.word = async () => { await a.student(CLEO); await p.waitForSelector('.docx [data-wnote]', { timeout: 60000 }); };
  // a click on a word of a paragraph, with the Comment tool
  a.words = async n => {
    const q = await p.evaluate(n => { const e = document.querySelectorAll('.dpage p.wp')[n]; e.scrollIntoView({ block: 'center' }); const s = [...e.querySelectorAll('[data-ri]')].at(-1), t = s.firstChild, i = t.textContent.indexOf('words') >= 0 ? t.textContent.indexOf('words') : 1, r = document.createRange(); r.setStart(t, i + 1); r.setEnd(t, i + 2); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, n);
    await p.mouse.click(q.x, q.y); await p.waitForSelector('.wpop textarea', { timeout: 5000 });
  };
  // the comments in the file itself: the words each covers, and what it says
  a.file = () => p.evaluate(key => {
    const S = window.__mark.state(), f = S.batch.students.find(s => s.key === key).files[0], z = S.fflate.unzipSync(f.data), W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const xml = n => z[n] && new DOMParser().parseFromString(new TextDecoder().decode(z[n]), 'application/xml'), d = xml('word/document.xml'), c = xml('word/comments.xml'); if (!c) return [];
    return [...c.getElementsByTagNameNS(W, 'comment')].map(e => { const id = e.getAttributeNS(W, 'id'); let on = false, on2 = ''; for (const x of d.getElementsByTagNameNS(W, '*')) { if (x.localName === 'commentRangeStart' && x.getAttributeNS(W, 'id') === id) on = true; if (x.localName === 'commentRangeEnd' && x.getAttributeNS(W, 'id') === id) on = false; if (on && x.localName === 't') on2 += x.textContent; } return on2 + ': ' + e.textContent; });
  }, CLEO);
  a.shown = () => p.evaluate(() => ({ cards: [...document.querySelectorAll('.wnotes .wnote span')].map(e => e.firstChild.textContent), pink: document.querySelectorAll('.wpend').length, boxes: document.querySelectorAll('.wpop').length }));
  a.back = async () => { await a.ready(); await a.word(); await wait(100); };
  await a.word(); await a.tool('note');
  return a;
}

test('A Word comment is kept when its box is left without Done', async () => {
  const a = await word(), p = a.p;
  await a.words(1); await p.keyboard.type('With Enter'); await p.keyboard.press('Enter');
  await a.words(2); await p.keyboard.type('With Done'); await p.click('.wpop [data-a=ok]');
  await a.words(3); await p.keyboard.type('Then other words');
  await a.words(16);   // the next comment starts on the words pressed, and the last one is kept
  assert.deepEqual((await a.shown()).cards, ['With Enter', 'With Done', 'Then other words']);
  assert.equal(await p.$eval('.dpage .wpend', e => e.closest('p').textContent.slice(0, 12)), 'Paragraph 16');
  await p.keyboard.press('Escape');
  await a.words(5); await p.keyboard.type('Then another student'); await a.student(DOV); await a.word();
  await a.words(6); await p.keyboard.type('Then another tool'); await a.tool('select'); await a.tool('note');
  await a.words(7); await p.keyboard.type('Then the Grades tab'); await p.evaluate(() => { location.hash += '/grades'; }); await p.waitForFunction(() => !document.querySelector('.docx'));
  await p.evaluate(() => history.back()); await p.waitForSelector('.docx [data-wnote]');
  await a.words(8); await p.keyboard.type('With Escape'); await p.keyboard.press('Escape');   // as on a PDF page
  await a.words(10);   // left empty: nothing is added, and the words are not left tinted
  await a.words(9); await p.keyboard.press('Escape');
  const want = ['With Enter', 'With Done', 'Then other words', 'Then another student', 'Then another tool', 'Then the Grades tab', 'With Escape'];
  assert.deepEqual(await a.shown(), { cards: want, pink: 0, boxes: 0 });
  assert.deepEqual(await a.file(), want.map(x => 'words: ' + x));
  await a.saved(); await p.reload(); await a.back();
  assert.deepEqual((await a.shown()).cards, want);
  // the same for one changed: the next words keep what was typed
  await a.tool('note'); await p.click('.wnotes .wnote'); await p.waitForSelector('.wpop textarea'); await p.keyboard.press('End'); await p.keyboard.type(', and more'); await a.words(16); await p.keyboard.press('Escape');
  assert.equal((await a.shown()).cards[0], 'With Enter, and more');
  // Escape on one that was there already puts it back as it was
  await a.tool('note'); await p.click('.wnotes .wnote'); await p.waitForSelector('.wpop textarea'); await p.keyboard.press('End'); await p.keyboard.type(', not this'); await p.keyboard.press('Escape');
  assert.equal((await a.shown()).cards[0], 'With Enter, and more');
  assert.deepEqual(a.errors, []); await a.close();
});

test('A Word comment still being typed is kept by a reload, Close, Back and the page being hidden', async () => {
  const a = await word(), p = a.p, want = [];
  const typed = async (n, text) => { await a.tool('note'); await a.words(n); await p.keyboard.type(text); want.push(text); };
  await typed(1, 'Then a reload'); await p.reload(); await a.back(); assert.deepEqual((await a.shown()).cards, want);
  await typed(2, 'Then a reload again'); await p.reload(); await a.back(); assert.deepEqual((await a.shown()).cards, want);
  await typed(3, 'Then Close'); await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForFunction(() => !document.querySelector('.docx')); await p.goto(a.url); await a.back(); assert.deepEqual((await a.shown()).cards, want);
  await p.goto(srv.url + 'blank'); await p.goto(a.url); await a.back();
  await typed(4, 'Then Back'); await p.goBack(); await wait(300); await p.goto(a.url); await a.back(); assert.deepEqual((await a.shown()).cards, want);
  // Hidden: a phone may never bring the page back. The words so far are in the file, the box stays open, and clearing it takes them out
  await typed(5, 'Then hidden');
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
  await a.saved(); assert.equal((await a.file()).at(-1), 'words: Then hidden');
  assert.equal(await p.$eval('.wpop textarea', e => e.value), 'Then hidden');
  await p.$eval('.wpop textarea', e => e.select()); await p.keyboard.press('Backspace'); await p.keyboard.press('Escape'); await a.saved(); want.pop();
  assert.deepEqual(await a.file(), want.map(x => 'words: ' + x));
  assert.deepEqual(a.errors, []); await a.close();
});

test('Undo and Redo on a Word comment: added, changed and deleted, and never another student\'s mark', async () => {
  const a = await word(), p = a.p;
  await a.student(ARIA); await a.tool('check'); await a.click(0, 300, 300); assert.equal((await a.marks()).length, 1);
  await a.word(); await a.tool('note');
  await a.words(2); await p.keyboard.type('First thought'); await p.keyboard.press('Enter'); await wait(150);
  await p.click('.wnotes .wnote'); await p.waitForSelector('.wpop textarea'); await p.$eval('.wpop textarea', e => { e.value = 'Second thought'; }); await p.click('.wpop [data-a=ok]'); await wait(150);
  await p.click('.wnotes .wnote'); await p.waitForSelector('.wpop textarea'); await p.click('.wpop [data-a=del]'); await wait(150);
  assert.deepEqual(await a.file(), []);
  const seen = [];
  for (let i = 0; i < 3; i++) { await a.undo(); await a.saved(); seen.push(await a.file()); }
  assert.deepEqual(seen, [['words: Second thought'], ['words: First thought'], []]);
  assert.deepEqual((await a.look()).cur, await a.index(CLEO)); assert.equal((await a.shown()).pink, 0);
  seen.length = 0; for (let i = 0; i < 3; i++) { await a.redo(); await a.saved(); seen.push(await a.file()); }
  assert.deepEqual(seen, [['words: First thought'], ['words: Second thought'], []]);
  await a.undo(); await a.saved();
  // words typed in the paper since stay when the comment is taken back
  await p.click('.docx [data-wedit]');
  await p.evaluate(() => { const el = document.querySelectorAll('.docx p.wp')[2], r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); el.focus(); });
  await p.keyboard.type(' Typed here.'); await p.click('.docx [data-wedit]'); await a.saved();
  // from another student's paper: Undo brings the Word paper up and takes its comment back there
  await a.student(DOV); await a.undo(); await p.waitForSelector('.docx .wnote'); await a.saved();
  assert.equal((await a.look()).cur, await a.index(CLEO));
  assert.deepEqual(await a.file(), ['words: First thought']); assert.deepEqual((await a.shown()).cards, ['First thought']);
  assert.match(await p.$eval('.docx .dpage', e => e.innerText), /Typed here\./);
  await a.undo(); await a.saved(); assert.deepEqual(await a.file(), []);
  assert.equal(await p.evaluate(k => window.__mark.state().batch.students.find(s => s.key === k).files[0].marks[0].length, ARIA), 1, 'the check on another paper is still there');
  // the Undo button with the box still open takes back that comment
  await a.words(4); await p.keyboard.type('Half typed'); await p.click('[data-undo]'); await wait(150); assert.deepEqual(await a.file(), []);
  await p.click('[data-redo]'); await wait(150); assert.deepEqual(await a.file(), ['words: Half typed']);
  await a.saved(); await p.reload(); await a.back(); assert.deepEqual((await a.shown()).cards, ['Half typed']);
  assert.match(await p.$eval('.docx .dpage', e => e.innerText), /Typed here\./);
  assert.deepEqual(a.errors, []); await a.close();
});

test('A PDF comment still being typed is kept by Close and Back too', async () => {
  const a = await openPapers(browser, srv, files), p = a.p;
  await a.student(ARIA); await a.tool('note'); await a.click(0, 200, 400); await p.waitForSelector('.pop textarea'); await p.keyboard.type('Then Close');
  await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForFunction(() => !document.querySelector('.mk-paper')); await wait(300);
  await p.goto(a.url); await a.ready(); await a.student(ARIA);
  assert.deepEqual((await a.marks()).map(m => m.text), ['Then Close']);
  assert.deepEqual(a.errors, []); await a.close();
});
