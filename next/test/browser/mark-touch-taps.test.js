// A highlight can consume the browser's next compatibility click even though
// the next finger press landed on the right control. A later tap must still
// invoke the control just once, including when Chrome supplies a native click.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { frames, sizes, paper, point } = require('./mark-touch.js');
const h = harness(before, after);
const card = '.mk-paper .pop';
const actions = { mic: '.mic', chip: '.chip:last-child span', done: '[data-a=ok]', save: '[data-a=star]' };

async function highlight(p, move) {
  const { x, y } = await point(p, .5, 'Essay.pdf|2');
  await p.touchscreen.touchStart(x, y);
  await p.touchscreen.touchMove(x + 38, y + 10);
  await p.touchscreen.touchEnd();
  await p.waitForSelector(card + ' [data-nh]');
  await frames(p);
  if (move) {
    const [left, start, to] = await p.$eval(card + ' .edgrip', grip => {
      const g = grip.getBoundingClientRect(), area = grip.closest('.mk-paper').getBoundingClientRect();
      return [g.left + g.width / 2, g.top + g.height / 2, g.top < area.top + 40 ? area.bottom - 6 : area.top + 6];
    });
    await p.touchscreen.touchStart(left, start);
    await p.touchscreen.touchMove(left, (start + to) / 2);
    await p.touchscreen.touchMove(left, to);
    await p.touchscreen.touchEnd();
    await frames(p);
  }
}

for (const size of [...sizes, [360, 520]]) test('touch ' + size[0] + ' | Move switches edges once on a tap and follows a short drag', async () => {
  const p = await paper(h, size);
  try {
    await p.tap('[data-tool=note]');
    for (const [delay, motion] of [[0, 0], [480, 0], [0, 3], [0, 6]]) {
      await highlight(p, false);
      const start = await p.$eval(card + ' .edgrip', grip => {
        const g = grip.getBoundingClientRect(), paper = grip.closest('.mk-paper').getBoundingClientRect();
        const box = grip.closest('.pop').getBoundingClientRect();
        window.moveClicks = 0;
        grip.addEventListener('click', () => window.moveClicks++);
        return {
          x: Math.round(g.left + g.width / 2), y: Math.round(g.top + g.height / 2), top: box.top,
          down: box.top + box.bottom < paper.top + paper.bottom, high: paper.top + 3, low: paper.bottom - 3
        };
      });
      const direction = start.down ? 1 : -1;
      if (delay) await new Promise(r => setTimeout(r, delay));
      await p.touchscreen.touchStart(start.x, start.y);
      if (motion) await p.touchscreen.touchMove(start.x, start.y + direction * motion);
      await p.touchscreen.touchEnd();
      await frames(p);
      const end = await p.$eval(card, c => {
        const { top, bottom } = c.getBoundingClientRect();
        return { top, bottom, clicks: window.moveClicks, focused: document.activeElement === c.querySelector('textarea') };
      });
      const label = 'after ' + delay + ' ms with ' + motion + ' px movement';
      assert.equal(end.focused, false, label);
      if (motion === 6) assert.ok(Math.abs(end.top - start.top - direction * motion) < 1, label + ' moved by six pixels');
      else {
        assert.equal(end.clicks, 1, label);
        assert.ok(Math.abs(start.down ? end.bottom - start.low : end.top - start.high) < 1, label + ' at opposite edge');
      }
      await p.$eval(card + ' textarea', e => e.focus({ preventScroll: true }));
      await p.keyboard.press('Escape');
      await p.waitForSelector(card, { hidden: true });
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

for (const size of [sizes[0], sizes[2]]) test('touch ' + size[0] + ' | one tap after highlighting or moving a card runs its action once', async () => {
  const p = await paper(h, size);
  try {
    await p.tap('[data-tool=note]');
    for (const move of [false, true]) for (const late of [false, true]) {
      for (const [action, selector] of Object.entries(actions)) {
        const label = [action, move ? 'after Move' : 'after highlight', late ? 'later' : 'immediate'].join(' ');
        await highlight(p, move);
        const pt = await p.$eval(card, (c, action, selector, label) => {
          const field = c.querySelector('textarea'), choices = c.querySelector('.choices');
          if (field.value) throw Error('Lifting the finger acted on the card');
          if (action === 'chip') choices.scrollTop = choices.scrollHeight;
          if (action === 'save') field.value = label;
          const e = c.querySelector(selector), r = e.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          if (!e.contains(document.elementFromPoint(x, y))) throw Error(label + ' target not visible');
          window.cardClicks = 0;
          c.addEventListener('click', () => window.cardClicks++, true);
          return { x, y };
        }, action, selector, label);
        if (late) await new Promise(r => setTimeout(r, 480)); // beyond the 430 ms reproduction
        await p.touchscreen.tap(pt.x, pt.y);
        await frames(p);
        assert.equal(await p.evaluate(() => window.cardClicks), 1, label);
        if (action === 'done') await p.waitForSelector(card, { hidden: true });
        else {
          if (action === 'mic') await p.waitForFunction(() => window.say);
          if (action === 'chip') assert.equal(await p.$eval(card + ' textarea', e => e.value), 'Explain why');
          if (action === 'save') await p.waitForFunction(txt => __mark.state().bank.includes(txt), {}, label);
          // Escape keeps a new comment that has words, so empty it: the next highlight needs the same place free.
          await p.$eval(card + ' textarea', e => { e.value = ''; e.focus({ preventScroll: true }); });
          await p.keyboard.press('Escape');
          await p.waitForSelector(card, { hidden: true });
        }
      }
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
