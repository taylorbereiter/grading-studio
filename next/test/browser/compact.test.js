// Published CSS viewport sizes with Safari's bars shown and retracted. Chrome with touch checks
// the geometry and live changes of size, not the iOS keyboard, Pencil or browser chrome.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { appReady, openZip, settle } = require('../../../test/helpers/app.js');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures.js');

const h = harness(before, after);
const sizes = [[382, 580, 618], [594, 368, 406], [669, 867, 902], [951, 585, 620], [385, 571, 609]];
async function resize(p, width, height) {
  await p.setViewport({ width, height, isMobile: true, hasTouch: true });
  await p.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
  });
}

// The shell scrolls main, so a document width check alone would miss a sideways page.
// Tables, tab strips and the zoomed paper may scroll inside their own bounds.
async function check(p, ...controls) {
  const result = await p.evaluate(selectors => {
    const w = document.documentElement.clientWidth, h = innerHeight, issues = [];
    for (const e of [document.documentElement, document.body, document.querySelector('main')]) {
      if (e.scrollWidth > e.clientWidth + 1) issues.push(e.tagName + ' wider by ' + (e.scrollWidth - e.clientWidth));
    }
    for (const s of selectors) {
      const e = document.querySelector(s), r = e?.getBoundingClientRect();
      if (!r?.width || !r.height || r.left < -1 || r.right > w + 1 || r.top < -1 || r.bottom > h + 1 ||
          !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) issues.push(s + ' unreachable');
    }
    return { where: location.hash + ' ' + w + 'x' + h, issues };
  }, controls);
  assert.deepEqual(result.issues, [], result.where + ' ' + result.issues.join(', '));
}

// A download made and kept in a throwaway profile, like the marking tests.
async function paper() {
  const p = await h.fresh();
  await p.goto(h.srv.url); await appReady(p);
  await openZip(p, zipOf({ 'Aria Testwell/Essay.pdf': await makePaper({ pages: 2 }), 'Bram Sample/Essay.pdf': await makePaper() }));
  await p.evaluate(() => window.__gs.saveNow()); await settle(p);
  const id = await p.evaluate(() => window.__gs.state().batch.id);
  await p.goto(h.srv.url + 'blank');
  await resize(p, ...sizes[0]);
  await h.open(p, 'mark/' + encodeURIComponent(id));
  await p.waitForFunction(() => window.__mark?.ready && window.__mark.read && document.querySelector('.mk-paper canvas[data-page]'));
  if (await p.$('[data-repx]')) await p.tap('[data-repx]');
  return p;
}

test('compact marking keeps the student, paper position and open rubric draft across live folds', async () => {
  const p = await paper();
  try {
    for (const [w, small, large] of sizes) for (const height of [small, large]) {
      await resize(p, w, height);
      await check(p, '[data-setupopen]', '[data-next]', '[data-next-plain]', '[data-zoom0]', '[data-tool="pen"]',
        w < 880 ? '[data-fstab]' : '.mk-row.on');
      assert.ok(await p.evaluate(() => ['.mk-paper', '.mk-sbody'].every(s => document.querySelector(s).clientHeight >= 125)));
      assert.ok(await p.$eval('[data-tool="pen"]', b => b.offsetHeight >= 40));
    }
    await p.tap('[data-fstab]');
    await p.waitForSelector('.mk-row.on', { visible: true });
    await check(p, '.mk-find input', '.mk-row.on');
    await p.tap('.mk-row.on');
    await p.waitForSelector('.mk-row.on', { hidden: true });
    const area = await p.$eval('.mk-paper', e => e.getBoundingClientRect().toJSON());
    const x = Math.round(area.x + area.width / 2), y = Math.round(area.bottom - 20);
    await p.touchscreen.touchStart(x, y);
    for (let i = 1; i <= 6; i++) await p.touchscreen.touchMove(x, y - i * 14);
    await new Promise(r => setTimeout(r, 100)); // End the gesture without a fling.
    await p.touchscreen.touchEnd();
    assert.ok(await p.$eval('.mk-paper', e => e.scrollTop > 30), 'dragging with Select should scroll the paper');
    const step = '.mk-crit[data-row="0"] [data-v="2.5"]';
    await p.$eval(step, b => b.scrollIntoView({ block: 'center' }));
    await check(p, step);
    await p.tap(step);
    await p.waitForFunction(() => window.__mark.state().batch.students[0].grade.rubric[0] === 2.5);
    await p.evaluate(() => {
      const area = document.querySelector('.mk-paper'), c = area.querySelector('canvas[data-page]');
      window.firstPage = c;
      area.scrollTop += c.getBoundingClientRect().top - area.getBoundingClientRect().top + c.clientHeight * 0.35;
    });
    await p.tap('[data-setupopen]');
    await p.waitForSelector('.pop [role=menuitem]');
    await p.tap('.pop [role=menuitem]');
    const input = 'dialog[open] input[data-suname="0"]';
    await p.waitForSelector(input);
    await p.$eval(input, e => { window.draft = e; e.select(); });
    await p.keyboard.type('Draft criterion');
    for (const w of [669, 951, 382]) {
      await resize(p, ...sizes.find(s => s[0] === w));
      const got = await p.evaluate(() => {
        const a = document.querySelector('.mk-paper'), r = window.firstPage.getBoundingClientRect();
        return { current: window.__mark.state().cur, same: a.contains(window.firstPage), focus: document.activeElement === window.draft,
          draft: window.draft.value, position: (a.getBoundingClientRect().top - r.top) / r.height,
          end: a.scrollTop + a.clientHeight === a.scrollHeight };
      });
      // Both pages nearly fit when open upright. The intended line must come back on closing.
      if (w === 669) assert.ok(got.end && got.position <= 0.35);
      else assert.ok(Math.abs(got.position - 0.35) < 0.02, w + ' moved to ' + got.position);
      assert.equal(got.current, 0); assert.ok(got.same && got.focus);
      assert.equal(got.draft, 'Draft criterion');
      await check(p, '[data-susave]');
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
