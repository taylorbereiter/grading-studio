// Check the covers: every box drawn stays, also one drawn straight after going to another paper, and the paper stays where it is.
// Rubric setup: Add to every paper again puts the rubric back where its page or its file was taken off. Made-up students only.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { start } = require('./returnkit.js');
const { makePaper, makeDocx } = require('../../../test/helpers/fixtures.js');

test('a cover drawn at once on the next paper stays, and one on a lower page leaves the paper where it is', { timeout: 120000 }, async () => {
  const a = await start({ say: false, files: { 'Aria Testwell/Essay.pdf': await makePaper({ title: 'Aria long', pages: 4 }) } }), { p } = a;
  await p.click('[data-anonsw]'); await p.waitForSelector('[data-hncheck]'); await p.click('[data-hncheck]');
  await p.waitForSelector('[data-cc] canvas[data-ccpage]');
  const boxes = () => p.evaluate(() => Object.fromEntries(Object.entries((window.__mark.state().batch.share || {}).boxes || {}).filter(([, l]) => l.length).map(([k, l]) => [k, l.length])));
  const drag = async r => { await p.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.28); await p.mouse.down(); await p.mouse.move(r.x + r.width * 0.6, r.y + r.height * 0.32, { steps: 4 }); await p.mouse.move(r.x + r.width * 0.75, r.y + r.height * 0.36, { steps: 4 }); await p.mouse.up(); };
  const black = n => p.waitForFunction(n => { const c = document.querySelector(`canvas[data-ccpage="${n}"]`); return c && c.width && c.getContext('2d').getImageData(c.width * 0.62, c.height * 0.32, 1, 1).data[0] < 30; }, {}, n);
  // the page is not drawn yet: its blank place takes the box
  await p.evaluate(() => { const g = CanvasRenderingContext2D.prototype, f = window.IntersectionObserver.prototype.observe; window.__io = []; window.IntersectionObserver.prototype.observe = function (e) { window.__io.push([this, e]); }; window.__go = () => { window.IntersectionObserver.prototype.observe = f; for (const [o, e] of window.__io) f.call(o, e); }; });
  await p.evaluate(() => [...document.querySelectorAll('[data-ccgo]')].find(e => /Aria/.test(e.textContent)).click());
  await p.waitForFunction(() => document.querySelectorAll('.cc-body > div').length === 4 && !document.querySelector('.cc-body canvas'));
  await drag(await (await p.$('.cc-body > div')).boundingBox());
  assert.deepEqual(await boxes(), { 'Aria Testwell/Essay.pdf|0': 1 });
  await p.evaluate(() => window.__go()); await black(0);
  // a lower page
  const top = await p.evaluate(() => { const b = document.querySelector('.cc-body'); b.scrollTop = b.children[2].offsetTop - b.children[0].offsetTop; return b.scrollTop; });
  await p.waitForSelector('canvas[data-ccpage="2"]');
  await p.evaluate(() => { window.__gone = 0; new MutationObserver(l => { for (const m of l) if (m.removedNodes.length && m.target.classList.contains('cc-body')) window.__gone++; }).observe(document.querySelector('.cc-body'), { childList: true }); });
  await drag(await (await p.$('canvas[data-ccpage="2"]')).boundingBox()); await black(2);
  const now = () => p.$eval('.cc-body', b => b.scrollTop);
  assert.equal(await now(), top); assert.equal(await p.evaluate(() => window.__gone), 0, 'no page is taken away');
  assert.deepEqual(await boxes(), { 'Aria Testwell/Essay.pdf|0': 1, 'Aria Testwell/Essay.pdf|2': 1 });
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  await p.waitForFunction(() => { const c = document.querySelector('canvas[data-ccpage="2"]'); return c && c.getContext('2d').getImageData(c.width * 0.62, c.height * 0.32, 1, 1).data[0] > 200; });
  assert.equal(await now(), top); assert.deepEqual(await boxes(), { 'Aria Testwell/Essay.pdf|0': 1 });
  assert.deepEqual(a.errors, []); await a.close();
});

test('Add to every paper again puts the rubric back after the work, where its page or its file was taken off, with Undo', { timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-again-'));
  const files = { 'My rubric.pdf': Buffer.from(await makePaper({ title: 'My rubric' })), 'My rubric.docx': Buffer.from(makeDocx('My rubric')) };
  for (const [name, bytes] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), bytes);
    const a = await start({ say: false }), { p } = a;
    const setup = async () => { await p.evaluate(() => [...document.querySelectorAll('button')].find(b => /^Setup/.test(b.textContent.trim())).click()); await p.waitForSelector('.pop [role="menuitem"]'); await p.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => /Rubric setup/.test(e.textContent)).click()); await p.waitForSelector('[data-supage]'); };
    const shut = () => p.waitForFunction(() => !document.querySelector('[data-supage]'));
    await setup(); assert.equal(await p.$('[data-suagain]'), null, 'nothing to add yet');
    await (await p.$('[data-sufile]')).uploadFile(path.join(dir, name)); await p.waitForSelector('[data-suagain]:not([disabled])');
    await p.evaluate(() => [...document.querySelectorAll('[data-supage] button,[data-supage] [role="radio"]')].find(e => e.textContent.trim() === 'After their work').click());
    await p.click('[data-susave]'); await shut();
    const has = () => p.evaluate(() => window.__mark.state().batch.students.filter(st => st.files.length).map(st => { const v = st.files.find(f => f.virtual); return !!v && (v.kind === 'docx' || !st.layout || st.layout.some(d => d.pages.length && d.pages[d.pages.length - 1][0] === v.path)); }));
    assert.ok((await has()).every(Boolean), name + ': on every paper');
    // Opened again after a refresh, where nothing else on the papers needs the PDF library: the rubric was said to be missing.
    await p.evaluate(() => window.__mark.saved()); await p.reload();
    await p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && document.querySelector('.mk-cmt:not([disabled])'));
    assert.ok((await has()).every(Boolean), name + ': still on every paper after a refresh');
    // taken off two papers, as her × and Remove do
    await p.evaluate(() => { const s = window.__mark.state(), v = st => st.files.find(f => f.virtual); for (const st of s.batch.students.filter(st => st.files.length).slice(0, 2)) { const f = v(st); if (f.kind === 'docx') { st.files.splice(st.files.indexOf(f), 1); (st.gone ||= []).push(f); (s.batch.removed ||= {})[f.path] = { t: Date.now() }; } else st.layout = [{ name: 'Essay.pdf', file: st.files[0].path, pages: [[st.files[0].path, 0]] }]; } });
    assert.equal((await has()).filter(x => !x).length, 2, name);
    await setup(); await p.click('[data-suagain]'); await shut();
    assert.ok((await has()).every(Boolean), name + ': back on every paper');
    await p.waitForFunction(() => /Your rubric is on every paper/.test(document.body.textContent));
    await p.evaluate(() => [...document.querySelectorAll('.toast button, [role="status"] button')].find(b => /Undo/.test(b.textContent)).click());
    await p.waitForFunction(() => window.__mark.state().batch.students.filter(st => st.files.length).filter(st => { const v = st.files.find(f => f.virtual); return !v || (v.kind !== 'docx' && st.layout && !st.layout.some(d => d.pages.some(x => x[0] === v.path))); }).length === 2);
    assert.deepEqual(a.errors, []); await a.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
