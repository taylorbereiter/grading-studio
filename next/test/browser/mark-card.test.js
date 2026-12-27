// A centred hit test misses a card tucked under the top bar or hanging over
// the scores. Keep all four edges inside the paper, also when the keyboard pans.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { frames, sizes, resize, keyboard, paper } = require('./mark-touch.js');
const h = harness(before, after);
const small = [360, 520, 225, 77]; // another toolbar height, not a device measurement

// Put the same part of the document at each height in the scroller, independently of zoom.
function target(kind, fraction) {
  const area = document.querySelector('.mk-paper'), r = area.getBoundingClientRect(), strip = kind === 'text' && document.querySelector('.mk-tset');
  // the strip with the ink colours is over the foot of the paper: the taps are above it
  const p = { left: r.left, top: r.top, width: r.width, height: strip ? Math.min(r.bottom, strip.getBoundingClientRect().top - 12) - r.top : r.height };
  const word = kind === 'word';
  const el = word ? area.querySelectorAll('.wdoc .wp')[16].querySelector('[data-ri]')
    : area.querySelector('canvas[data-page$="Essay.pdf|2"]');
  const spot = () => {
    const rect = el.getClientRects()[0];
    return [rect.left + rect.width * .36, rect.top + rect.height / 2];
  };
  const [left, top] = spot();
  area.scrollTop += top - p.top - p.height * fraction;
  area.scrollLeft += left - p.left - p.width * .3;
  const [x, y] = spot().map(Math.round);
  if (!el.contains(document.elementFromPoint(x, y)) || Math.abs(y - p.top - p.height * fraction) > 2)
    throw Error('Expected a visible ' + kind + ' anchor at ' + fraction);
  return { kind, x, y, left: area.scrollLeft, top: area.scrollTop };
}

function edges(at, typing) {
  const area = document.querySelector('.mk-paper'), p = area.getBoundingClientRect();
  const z = document.querySelector('.mk-zoom').getBoundingClientRect();
  const top = Math.max(visualViewport.offsetTop, p.top, document.querySelector('.mk-top').getBoundingClientRect().bottom);
  const bottom = Math.min(p.bottom, visualViewport.offsetTop + visualViewport.height, z.height ? z.top : Infinity);
  const errors = [], text = at.kind === 'text';
  for (const sel of text ? ['.ed', '.edbar'] : ['.pop', '.pop textarea', '.pop .mic', '.pop [data-a=ok]']) {
    const e = area.querySelector(sel), r = e?.getBoundingClientRect();
    if (!r?.width || !r.height || r.left < p.left - 1 || r.right > p.right + 1 || r.top < top - 1 || r.bottom > bottom + 1 ||
        !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
      errors.push([sel, r && [r.left, r.top, r.right, r.bottom], 'paper', [p.left, top, p.right, bottom]]);
  }
  const dx = area.scrollLeft - at.left, dy = area.scrollTop - at.top;
  if (scrollX || scrollY || dx || (!typing && dy)) errors.push(['jumped', dx, dy, scrollX, scrollY]);
  if (!text) {
    const field = area.querySelector('.pop textarea');
    if (!field.value && field.scrollTop) errors.push(['placeholder scrolled', field.scrollTop]);
    const choices = area.querySelector('.pop .choices, .wpop .chips');
    if (choices.clientHeight < 30) errors.push(['too little space to tap a saved comment', choices.clientHeight]);
  }
  if (!text || typing) {
    const x = at.x + (at.kind === 'note' ? 19 : 0), y = at.y + (at.kind === 'note' ? 5 : 0) - dy;
    const over = document.elementFromPoint(x, y);
    if (y < top || y > bottom || !over?.closest(at.kind === 'word' ? '.wp' : 'canvas[data-page]')) errors.push(['hidden anchor', x, y]);
  }
  return errors;
}

for (const zoom of [1.37, 1, 2]) test('touch cards stay on the paper at ' + Math.round(100 * zoom) + '%', async () => {
  const p = await paper(h, sizes[3], false, zoom);
  try {
    assert.ok((await p.$eval('[data-zoom0]', el => el.textContent)).includes(String(Math.round(100 * zoom))));
    for (const size of [sizes[3], ...sizes.slice(0, 3), small]) {
      await resize(p, size);
      // Below 880 px the list is a drawer that closes on a paper tap.
      for (const folded of (size[0] >= 880 ? [false, true] : [true])) {
        if (size[0] >= 880 && folded) { await p.keyboard.press('['); await frames(p); }
        for (const kind of ['note', 'word', 'text']) {
          if (kind !== 'word') {   // scrolled to first, clear of the Undo that stays at the foot of short tools
            await p.$eval('.mk-tools [data-tool=' + kind + ']', e => e.scrollIntoView({ block: 'nearest' })); await frames(p);
            await p.tap('.mk-tools [data-tool=' + kind + ']');
          }
          for (const fraction of [.9, .5, .08]) {
            const at = await p.evaluate(target, kind, fraction);
            await frames(p);
            if (kind === 'note') {
              await p.touchscreen.touchStart(at.x, at.y);
              await p.touchscreen.touchMove(at.x + 38, at.y + 10);
              await p.touchscreen.touchEnd();
              await p.waitForSelector('.mk-paper [data-nh]');
            } else await p.touchscreen.tap(at.x, at.y);
            const field = kind === 'text' ? '.mk-paper .ed' : '.mk-paper .pop textarea';
            await p.waitForSelector(field);
            await frames(p);
            const label = [size[0], kind, fraction, folded ? 'folded' : 'open'].join(' ');
            assert.deepEqual(await p.evaluate(edges, at, false), [], label);
            assert.equal(await p.$eval(field, e => document.activeElement === e), kind === 'text', label + ' before tap');
            await p.tap(field);
            assert.ok(await p.$eval(field, e => document.activeElement === e), label + ' one tap starts typing');
            await keyboard(p, size);
            assert.deepEqual(await p.evaluate(edges, at, true), [], label + ' with keyboard');
            if (zoom === 1.37 && size === small && fraction === .5 && kind !== 'text') {
              const chip = await p.$eval('.mk-paper .pop', card => {
                const choices = card.querySelector('.choices, .chips');
                choices.scrollTop = choices.scrollHeight;
                const r = choices.querySelector('.chip:last-child span').getBoundingClientRect();
                return [r.left + r.width / 2, r.top + r.height / 2];
              });
              await p.touchscreen.tap(...chip);
              assert.equal(await p.$eval(field, e => e.value), 'Explain why');
              assert.deepEqual(await p.evaluate(edges, at, true), [], label + ' after scrolling saved comments');
              // Escape keeps a new comment that has words, so empty it: the next one needs the same place free.
              await p.$eval(field, e => { e.value = ''; e.focus({ preventScroll: true }); });
            }
            await p.keyboard.press('Escape');
            await keyboard(p, null);
            assert.equal(await p.$(field), null, label + ' closed');
            assert.deepEqual(await p.$eval('.mk-paper', e => [e.scrollLeft, e.scrollTop, scrollX, scrollY]),
              [at.left, at.top, 0, 0], label + ' reading position');
          }
        }
      }
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
