// Drawing near what is on the page already: strokes, highlights and checks start where they are pressed and leave the marks there alone,
// a still click picks a mark up, the next comment on a line opens, a click that puts a menu away leaves no dot, a dragged mark never
// leaves the pages, and a text box closed as it was is no step. Every student is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('./helpers/chrome');
const { openApp, openZip, waitPaper, goToStudent, pick, at, clickAt, drag, setTool } = require('./helpers/app');
const { makePaper, zipOf } = require('./helpers/fixtures');

let browser, zip;
before(async () => { browser = await launch(); zip = zipOf({ 'Aria Testwell/Essay.pdf': await makePaper({ pages: 2 }) }); });
after(async () => { await browser.close(); });

const wait = ms => new Promise(r => setTimeout(r, ms));
const marks = (page, k = 0) => page.evaluate(k => JSON.parse(JSON.stringify(window.__gs.state().pages[k].marks())), k);
const kinds = l => l.map(m => m.t);
const ui = page => page.evaluate(() => { const s = window.__gs.state(); return { tool: window.__gs.ui().tool, undo: s.undoStack ? s.undoStack.length : null, redo: s.redoStack ? s.redoStack.length : null }; });
const CHECK = (x, y) => ({ t: 'check', color: '#2E7D32', x, y, size: 22 });
async function open(...ms) {
  const { page, close } = await openApp(browser);
  await openZip(page, zip, 'Near.zip');
  await page.waitForFunction(() => { const p = window.__gs.state().pages[0]; return p && p.bmp; });
  await page.evaluate(ms => { window.__gs.state().pages[0].marks().push(...ms); }, ms);
  return { page, close };
}

test('strokes and checks started on a mark draw there and keep the tool; a still click picks the mark up', async () => {
  const { page, close } = await open(CHECK(300, 600), { t: 'text', color: '#D92D20', x: 200, y: 650, size: 14, text: 'Good hook here', bw: 200 });
  const first = await marks(page), kept = async what => assert.deepEqual((await marks(page)).slice(0, 2), first, what);
  await setTool(page, 'pen'); await drag(page, 0, [[300, 602], [330, 612], [356, 600]]); await kept('pen');
  await setTool(page, 'hl'); await drag(page, 0, [[250, 657], [290, 657], [330, 657]]); await kept('highlight');
  await setTool(page, 'oval'); await drag(page, 0, [[300, 602], [340, 640], [360, 660]]); await kept('circle');
  assert.equal((await ui(page)).tool, 'oval');
  await setTool(page, 'check'); await clickAt(page, 0, 312, 600); await clickAt(page, 0, 324, 600); await kept('checks');
  assert.deepEqual(kinds(await marks(page)), ['check', 'text', 'pen', 'hl', 'oval', 'check', 'check']); assert.equal((await ui(page)).tool, 'check');
  await clickAt(page, 0, 328, 599); assert.equal((await ui(page)).tool, 'select');
  await setTool(page, 'pen'); await clickAt(page, 0, 215, 657); await page.waitForSelector('textarea.ed'); await page.keyboard.press('Escape');
  assert.equal((await marks(page)).length, 7); await kept('clicks');
  await close();
});

test('a second comment on the same line opens; a drag up or down moves the line', async () => {
  const { page, close } = await open();
  await setTool(page, 'note'); await clickAt(page, 0, 90, 400); await page.waitForSelector('.pop textarea'); await page.keyboard.type('First'); await page.keyboard.press('Enter'); await wait(80);
  const line = () => page.evaluate(() => window.__gs.state().pages[0].boxes.find(b => b.n.text === 'First').ry), y = await line();
  await clickAt(page, 0, 300, y); await page.waitForSelector('.pop textarea', { timeout: 3000 }); await page.keyboard.type('Second'); await page.keyboard.press('Enter'); await wait(80);
  assert.deepEqual((await marks(page)).map(m => m.text), ['First', 'Second']);
  await drag(page, 0, [[200, y], [201, y + 12], [202, y + 24]]); await wait(60);
  assert.equal((await marks(page)).length, 2); assert.ok(Math.abs(await line() - y - 24) < 3, 'the line moved');
  await close();
});

test('a click that closes a menu or leaves a typing box draws nothing; a stroke does', async () => {
  const { page, close } = await open();
  await setTool(page, 'pen');
  const q = await at(page, 0, 300, 400); await page.mouse.click(q.x, q.y, { button: 'right' }); await page.waitForSelector('.stampmenu');
  await clickAt(page, 0, 120, 400); assert.equal(await page.$('.stampmenu'), null); assert.deepEqual(await marks(page), [], 'menu');
  await page.evaluate(() => { const e = [...document.querySelectorAll('textarea')].find(e => e.getClientRects().length); e.focus(); }); await page.keyboard.type('Nice work');
  await clickAt(page, 0, 120, 420); assert.deepEqual(await marks(page), [], 'typing box');
  await clickAt(page, 0, 120, 420); assert.deepEqual(kinds(await marks(page)), ['pen'], 'a dot meant as one');
  await page.evaluate(() => { const e = [...document.querySelectorAll('textarea')].find(e => e.getClientRects().length); e.focus(); });
  await drag(page, 0, [[200, 540], [240, 550], [280, 540]]); assert.deepEqual(kinds(await marks(page)), ['pen', 'pen']);
  await close();
});

test('a mark dragged onto the next page lands there, and one dragged off the side stops at the edge', async () => {
  const { page, close } = await open(CHECK(300, 740));
  await setTool(page, 'select');
  const move = async to => { const s = await at(page, 0, 299, 746), r = await page.evaluate(() => { const [a, b] = window.__gs.state().pages.map(q => q.canvas.getBoundingClientRect()); return { left: b.left, top: b.top, end: a.bottom, s: window.__gs.state().pages[1].s }; });
    await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(s.x, s.y + 10, { steps: 2 }); const [x, y] = to(r); await page.mouse.move(x, y, { steps: 6 }); await page.mouse.up(); await wait(60); };
  await move(r => [r.left + 200 * r.s, r.top + 60 * r.s]);
  assert.deepEqual(await marks(page), []); let m = (await marks(page, 1))[0]; assert.ok(Math.abs(m.x - 201) < 3 && Math.abs(m.y - 54) < 3, [m.x, m.y].join());
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await wait(80);
  assert.deepEqual([(await marks(page))[0].x, (await marks(page, 1)).length], [300, 0], 'one Undo puts it back');
  await move(r => [r.left - 40, r.end - 100]); m = (await marks(page))[0]; assert.ok(m.x >= 9.8 && m.x < 11, 'at the edge: ' + m.x);
  await close();
});

test('a text box closed as it was is no step', async () => {
  const { page, close } = await open({ t: 'text', color: '#D92D20', x: 200, y: 300, size: 14, text: 'Good hook', bw: 200 });
  const key = async k => { await page.keyboard.down('Control'); await page.keyboard.press(k); await page.keyboard.up('Control'); await wait(80); };
  await setTool(page, 'check'); await clickAt(page, 0, 400, 500); await key('z'); assert.equal((await marks(page)).length, 1);
  await setTool(page, 'text'); await clickAt(page, 0, 215, 306); await page.waitForSelector('textarea.ed'); await page.keyboard.press('Escape'); await wait(60);
  await key('y'); assert.deepEqual(kinds(await marks(page)), ['text', 'check'], 'Redo is still there'); await key('z');
  await setTool(page, 'text'); await clickAt(page, 0, 215, 306); await page.waitForSelector('textarea.ed'); await page.keyboard.press('End'); await page.keyboard.type('!'); await page.keyboard.press('Escape'); await wait(60);
  assert.equal((await marks(page))[0].text, 'Good hook!'); await key('z'); assert.equal((await marks(page))[0].text, 'Good hook');
  await close();
});

test('a shared mark dragged onto the next page while marks are just for one partner stays shared', async () => {
  const { page, close } = await openApp(browser);
  await openZip(page, zipOf({ 'Aria Testwell/Talk.pdf': await makePaper({ pages: 2 }), 'Bram Sample/Other.pdf': await makePaper({ pages: 1 }) }), 'Talk.zip'); await waitPaper(page);
  await pick(page, '#paper [data-shfile]'); await page.waitForSelector('#grpOwn'); await page.click('#grpOwn');
  const i = await page.evaluate(() => window.__gs.state().batch.students.findIndex(s => s.key === 'Bram Sample'));
  await page.click('#dlgBox [data-shto="' + i + '"]'); await page.waitForFunction(i => { const b = document.querySelector('#dlgBox [data-shto="' + i + '"]'); return b && /In the group/.test(b.textContent); }, {}, i);
  await page.click('#dlgBox .bf [data-cancel]'); await waitPaper(page);
  await goToStudent(page, i); await page.waitForSelector('#grpBand [data-grpjust="1"]');
  const k = await page.evaluate(() => window.__gs.state().pages.findIndex(g => g.file.name === 'Talk.pdf'));
  await setTool(page, 'check'); await clickAt(page, k, 300, 700);
  await page.click('#grpBand [data-grpjust="1"]'); await page.waitForFunction(() => document.querySelector('#grpBand [data-grpjust="1"]').getAttribute('aria-pressed') === 'true');
  await setTool(page, 'select');
  const s = await at(page, k, 299, 706), to = await page.evaluate(k => { const q = window.__gs.state().pages[k + 1], r = q.canvas.getBoundingClientRect(); return { x: r.left + 200 * q.s, y: r.top + 60 * q.s }; }, k);
  await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up(); await wait(80);
  assert.deepEqual((await marks(page, k + 1)).map(m => [m.t, m.o]), [['check', undefined]]); assert.deepEqual(await marks(page, k), []);
  await close();
});
