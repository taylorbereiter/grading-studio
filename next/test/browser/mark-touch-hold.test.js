// A slow touch is still the start of a stroke. Only Stamp opens the stamps menu on touch.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { frames, sizes, paper, point, resize } = require('./mark-touch.js');
const h = harness(before, after);
const pause = () => new Promise(r => setTimeout(r, 660));
const stamp = '.mk-tools [data-tool=stamp]';
const tools = ['select', 'pen', 'hl', 'text', 'erase', 'note', 'oval', 'check', 'stamp'];
const marks = (p, page) => p.evaluate(page => __mark.state().pages.find(pg => pg.canvas.dataset.page.endsWith(page)).marks().map(m => m.t), page);
async function chooseTool(p, tool) {
  const selector = '.mk-tools [data-tool=' + tool + ']';
  if (tool !== 'stamp') await p.$eval(selector, b => b.scrollIntoView({ block: 'center' }));
  await p.tap(selector); await frames(p);
  assert.equal(await p.$eval(selector, b => b.getAttribute('aria-pressed')), 'true', tool);
}
// CDP doesn't create WebKit's native callout. Deliver that event separately while the pointer is down.
async function context(p, q, kind) {
  return p.evaluate(({ x, y }, pointerType) => {
    const target = document.elementFromPoint(x, y);
    const options = { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y };
    const event = pointerType ? new PointerEvent('contextmenu', { ...options, pointerType }) : new MouseEvent('contextmenu', options);
    return target.dispatchEvent(event);
  }, q, kind);
}
async function hold(p, page, tool, index, pen) {
  const q = await point(p, (.1 + .09 * (tool === 'erase' ? 1 : index)), page);
  const before = await marks(p, page);
  const pointer = (type, d = 0) => pen.send('Input.dispatchMouseEvent', { type, pointerType: 'pen', button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1, x: q.x + d, y: q.y + d / 4, clickCount: 1, force: .55 });
  const draw = ['pen', 'hl', 'oval'].includes(tool);
  if (pen) await pointer('mousePressed'); else await p.touchscreen.touchStart(q.x, q.y);
  await pause();
  assert.equal(!!await p.$('.mk-menu'), tool === 'stamp', page + ' ' + tool);
  if (tool !== 'stamp') {
    assert.equal(await context(p, q, pen ? 'pen' : 'touch'), false);
    await frames(p);
    assert.equal(!!await p.$('.mk-menu'), false, 'native contextmenu interrupted ' + tool);
  }
  if (draw) {
    if (pen) await pointer('mouseMoved', 46);
    else await p.touchscreen.touchMove(q.x + 46, q.y + 12);
  }
  if (pen) await pointer('mouseReleased', draw ? 46 : 0); else await p.touchscreen.touchEnd();
  await frames(p);
  if (tool === 'stamp') {
    assert.ok(await p.$('.mk-menu'), 'the release did not choose a menu item');
    assert.deepEqual(await marks(p, page), before);
    await p.tap('.mk-menu [data-sub=stick]'); await p.tap('.mk-fly [data-mark=star]');
    await frames(p);
    assert.equal((await marks(p, page)).length, before.length + 1);
  } else if (tool === 'text') {
    assert.equal(await p.evaluate(() => document.activeElement.matches('textarea.ed')), true);
    await p.keyboard.press('Escape');
  } else if (tool === 'note') {
    assert.ok(await p.$('.mk-paper .pop'));
    assert.equal(await p.evaluate(() => document.activeElement.matches('textarea')), false);
    await p.tap('.mk-paper .pop [data-a=ok]');
  } else if (draw || tool === 'check') assert.deepEqual(await marks(p, page), [...before, tool], 'kept ' + tool);
  else if (tool === 'erase') assert.ok((await marks(p, page)).length < before.length, 'erased the stroke');
  else assert.deepEqual(await marks(p, page), before);
}

for (const size of [sizes[0], sizes[2]]) {
  test('touch ' + size[0] + ' | hold on PDF, drawing and quiz page stays with the active tool', async () => {
    for (const quiz of [false, true]) {
      const p = await paper(h, size, quiz);
      try {
        const pages = quiz ? ['Essay.pdf|1'] : ['Essay.pdf|1', 'Sketch.png|0'];
        for (const [i, tool] of tools.entries()) {
          await chooseTool(p, tool);
          for (const page of pages) await hold(p, page, tool, i);
        }
        if (!quiz) {
          const pen = await p.createCDPSession();
          for (const [i, tool] of ['pen', 'hl'].entries()) {
            await chooseTool(p, tool);
            await hold(p, 'Essay.pdf|0', tool, i + 4, pen);
          }
          await pen.detach(); await pause(); // Let the palm-rejection interval expire.
          // The app now remembers a pencil and normally pans with one finger.
          await chooseTool(p, 'stamp');
          const q = await point(p);
          await p.touchscreen.tap(q.x, q.y); await frames(p);
          assert.ok(await p.$('.mk-menu'), 'Stamp still works with a finger after a pencil');
        }
        assert.deepEqual(p.errors, []);
      } finally { await p.ctx.close(); }
    }
  });

  test('touch ' + size[0] + ' | Word and plain text selections keep their native menu with every tool', async () => {
    const p = await paper(h, size);
    try {
      for (const tool of tools) {
        await chooseTool(p, tool);
        for (const selector of ['.wdoc [data-ri]', '.ftext']) {
          const q = await p.$eval(selector, e => {
            e.scrollIntoView({ block: 'center' });
            const t = document.createTreeWalker(e, NodeFilter.SHOW_TEXT).nextNode();
            const range = new Range(); range.setStart(t, 1); range.setEnd(t, 3);
            const b = range.getBoundingClientRect();
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          });
          await frames(p);
          await p.touchscreen.touchStart(q.x, q.y);
          await p.$eval(selector, e => {
            const r = new Range(); r.selectNodeContents(e);
            const s = getSelection(); s.removeAllRanges(); s.addRange(r);
          });
          assert.equal(await context(p, q, 'touch'), true, selector + ' ' + tool);
          await p.touchscreen.touchEnd(); await frames(p);
          assert.equal(!!await p.$('.wpop,.mk-menu'), false, 'no automatic comment or stamps');
        }
      }
      assert.deepEqual(p.errors, []);
    } finally { await p.ctx.close(); }
  });

  test('touch ' + size[0] + ' | Stamp reaches PDF words, links, ink and mark actions, then mouse right-click still works', async () => {
    const p = await paper(h, size);
    try {
      await chooseTool(p, 'stamp');
      await point(p, .15);
      const q = await p.evaluate(() => {
        const pg = __mark.state().pages[1], s = pg.tl[1], w = s.words[0], r = pg.canvas.getBoundingClientRect();
        return { x: r.x + (w[0] + w[1]) / 2 * pg.s, y: r.y + (s.top + s.bot) / 2 * pg.s };
      });
      await p.touchscreen.tap(q.x, q.y); await frames(p);
      for (const a of ['note', 'check', 'circleWord', 'oval', 'hlWord', 'hl', 'text', 'pen'])
        assert.ok(await p.$('.mk-menu [data-act=' + a + ']'), a);
      for (const s of ['[data-ink-pick]', '[data-hl-pick]', '[data-sub=stick]', '[data-sub=proof]', '[data-sub=punct]'])
        assert.ok(await p.$('.mk-menu ' + s), s);
      await p.tap('.mk-menu [data-act=hlWord]');
      assert.deepEqual(await marks(p, 'Essay.pdf|1'), ['hl']);
      await p.touchscreen.tap(q.x, q.y); await frames(p);
      await p.tap('.mk-menu [data-act=circleWord]');
      assert.deepEqual(await marks(p, 'Essay.pdf|1'), ['hl', 'oval']);
      await p.touchscreen.tap(q.x, q.y); await frames(p);
      assert.ok(await p.$('.mk-menu [data-act=del]'));
      await p.keyboard.press('Escape');
      await p.waitForSelector('.pg-link');
      const link = await p.$eval('.pg-link', a => {
        a.addEventListener('click', e => e.preventDefault()); // Never navigate out of the test.
        a.scrollIntoView({ block: 'center' });
        const r = a.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      await frames(p);
      await p.touchscreen.tap(link.x, link.y); await frames(p);
      for (const a of ['openLink', 'copyLink']) assert.ok(await p.$('.mk-menu [data-act=' + a + ']'));
      await p.keyboard.press('Escape');
      await chooseTool(p, 'select');
      const spot = await point(p);
      await p.touchscreen.tap(spot.x, spot.y);
      assert.equal(await context(p, spot, ''), false);
      await frames(p); assert.equal(!!await p.$('.mk-menu'), false);
      await p.mouse.click(spot.x, spot.y, { button: 'right' });
      await p.waitForSelector('.mk-menu');
      for (const key of ['ContextMenu', 'F10']) {
        await p.waitForFunction(() => document.activeElement.matches('.mk-menu'));
        await p.keyboard.press('Escape');
        await p.waitForSelector('.mk-menu', { hidden: true });
        const canvas = await point(p, key === 'F10' ? .69 : .32);
        await p.touchscreen.tap(canvas.x, canvas.y); await frames(p);
        if (key === 'F10') await p.keyboard.down('Shift');
        await p.keyboard.press(key);
        if (key === 'F10') await p.keyboard.up('Shift');
        await frames(p);
        // Chrome doesn't send a keyboard contextmenu to a non-focusable
        // canvas, so deliver the browser's pointerless event there as well.
        if (!await p.$('.mk-menu')) assert.equal(await context(p, canvas, ''), false, key);
        await p.waitForSelector('.mk-menu');
      }
      assert.deepEqual(p.errors, []);
    } finally { await p.ctx.close(); }
  });
}

test('the Stamp button stays visible while scrolling the tools at every phone size', async () => {
  const p = await paper(h, sizes[0]);
  try {
    for (const size of sizes) {
      await resize(p, size);
      for (const y of [0, 999]) {
        await p.$eval('.mk-tools', (e, y) => { e.scrollTop = y; }, y);
        await frames(p);
        assert.ok(await p.$eval(stamp, b => {
          const r = b.getBoundingClientRect();
          return r.y >= 0 && r.bottom <= innerHeight && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), size[0] + ' scroll ' + y);
      }
    }
  } finally { await p.ctx.close(); }
});
