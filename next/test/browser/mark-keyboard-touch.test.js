// The Home Screen keyboard moves and shrinks the visible rectangle, not the page's layout viewport.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { frames, still, sizes, resize, keyboard, paper, point, selectWords, choose } = require('./mark-touch.js');
const h = harness(before, after);
const positions = [.08, .5, .9];
const pop = '.mk-paper .pop', ed = '.mk-paper .ed', quick = '.qmned';

// Test rects as well as hit targets. A button can be inside the viewport and clipped by its own parent.
async function inspect(p, selectors) {
  return p.evaluate(list => {
    const { height, offsetTop: top, width } = visualViewport, errors = [];
    for (const selector of list) {
      const e = document.querySelector(selector), r = e?.getBoundingClientRect();
      if (!r?.width || !r.height || r.top < top - 1 || r.bottom > top + height + 1 || r.left < -1 || r.right > width + 1 ||
          !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))
        errors.push(selector + ' outside or covered ' + (r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : 'missing'));
    }
    const field = document.activeElement;
    if (field !== window.draft || !field.value?.endsWith('last line')) errors.push('lost focus or draft');
    else {
      const s = getComputedStyle(field);
      // The space after the last line is padding and need not be scrolled into view.
      if (field.selectionEnd !== field.value.length || field.scrollHeight - parseFloat(s.paddingBottom) > field.clientHeight + field.scrollTop + 2 ||
          field.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) < parseFloat(s.lineHeight) - 1)
        errors.push('last line outside field ' + [field.scrollHeight, field.clientHeight, field.scrollTop]);
    }
    return errors;
  }, selectors);
}
async function type(p, selector, size, controls, checkMic = false) {
  await p.waitForSelector(selector, { visible: true });
  await p.tap(selector);
  await p.$eval(selector, e => { window.draft = e; e.setSelectionRange(0, e.value.length); });
  await keyboard(p, size);
  await p.keyboard.sendCharacter('A long sentence. '.repeat(90) + 'last line');
  await frames(p);
  const all = [selector, ...controls], errors = await inspect(p, all);
  if (checkMic) {
    const mic = controls.find(s => s.endsWith(' .mic'));
    await p.tap(mic); await p.waitForSelector(mic + '.on'); await frames(p);
    errors.push(...(await inspect(p, all)).map(e => 'listening ' + e));
    await p.tap(mic); await p.waitForSelector(mic + '.on', { hidden: true });
  }
  return errors;
}
async function close(p, area, scroll) {
  await p.keyboard.press('Escape');
  await keyboard(p, null);
  const pos = await p.$eval(area, el => [el.scrollTop, scrollY]);
  return Math.abs(pos[0] - scroll) > 2 || pos[1] ? ['reading position ' + [scroll, ...pos]] : [];
}
async function word(p, f) {
  await selectWords(p, f);
  await p.tap('[data-wnote]');
}

test('a page comment, Word comment and text box fit above a panned keyboard at the top, middle and bottom of a page', async () => {
  const p = await paper(h, sizes[0]), failures = [];
  try {
    for (const size of sizes) {
      await resize(p, size);
      for (const tool of ['note', 'text', 'word']) {
        if (tool !== 'word') await p.tap('.mk-tools [data-tool=' + tool + ']');
        for (const f of positions) {
          let scroll;
          if (tool === 'word') {
            await word(p, f);
            scroll = await p.$eval('.mk-paper', e => e.scrollTop);
          } else {
            const q = await point(p, f); scroll = q.scroll;
            await p.touchscreen.tap(q.x, q.y);
          }
          const errors = tool === 'text' ? await type(p, ed, size, ['.edbar', '.edbar [data-sz="1"]'])
            : await type(p, pop + ' textarea', size, [pop, pop + ' .mic', pop + ' [data-a=ok]'], f === .5);
          errors.push(...await close(p, '.mk-paper', scroll));
          if (errors.length) failures.push([tool, size[0], f, ...errors]);
          if (tool === 'text') await p.tap('[data-undo]');
        }
      }
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Quick mark keeps its comment, microphone and save action above the keyboard for each answer', async () => {
  const p = await paper(h, sizes[0], true), failures = [];
  try {
    await p.tap('[data-quicktop]');
    await p.waitForSelector('[data-qnote]');
    await p.tap('.qmhd [data-v=s]');
    await p.waitForSelector('[data-q=q2]');
    // Answer pictures load asynchronously and change the cards' heights.
    await p.waitForFunction(() => [0, 1, 2].every(i => document.querySelector('[data-q=q' + i + '] img')?.naturalWidth));
    for (const size of sizes) {
      await resize(p, size);
      for (let i = 0; i < 3; i++) {
        const add = '[data-q=q' + i + '] [data-qnote]';
        await p.$eval(add, e => e.scrollIntoView({ block: 'center' }));
        await frames(p);
        await p.tap(add);
        await p.waitForSelector(quick);
        await still(p, [quick, quick + ' textarea', quick + ' .mic', '[data-nsave]']);
        const idle = await p.$eval(quick, box => ['textarea', '.mic', '[data-nsave]'].filter(s => {
          const e = box.querySelector(s), r = e.getBoundingClientRect(), b = box.closest('.qmbody').getBoundingClientRect();
          return r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1 ||
            !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }));
        if (idle.length) failures.push([size[0], i, 'before typing', ...idle]);
        const scroll = await p.$eval('.qmbody', e => e.scrollTop);
        const errors = await type(p, quick + ' textarea', size, [quick, quick + ' .mic', '[data-nsave]'], i === 1);
        // Hide the keyboard without closing the note. Then collapse the card.
        // The last answer can no longer scroll as far once its editor is gone.
        await keyboard(p, null);
        const where = await p.$eval('.qmbody', e => [e.scrollTop, scrollY]);
        if (Math.abs(where[0] - scroll) > 2 || where[1]) errors.push('reading position ' + [scroll, ...where]);
        await p.keyboard.press('Escape'); await frames(p);
        const [top, end] = await p.$eval('.qmbody', e => [e.scrollTop, e.scrollHeight - e.clientHeight]);
        if (Math.abs(top - Math.min(scroll, end)) > 2) errors.push('collapsed ' + [top, scroll, end]);
        if (errors.length) failures.push([size[0], i, ...errors]);
      }
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('a live fold with the keyboard up keeps the same editor, draft and insertion point', async () => {
  const p = await paper(h, sizes[0]);
  try {
    await p.tap('.mk-tools [data-tool=note]');
    const q = await point(p);
    await p.touchscreen.tap(q.x, q.y);
    const field = pop + ' textarea', controls = [pop, pop + ' .mic', pop + ' [data-a=ok]'];
    assert.deepEqual(await type(p, field, sizes[0], controls), []);
    for (const size of [sizes[2], sizes[3], sizes[1], sizes[0]]) {
      await resize(p, size); await keyboard(p, size);
      assert.deepEqual(await inspect(p, [field, ...controls]), []);
    }
    await p.tap(pop + ' [data-a=ok]'); await keyboard(p, null);
    const note = await p.evaluate(() => window.__mark.state().pages.find(pg => pg.canvas.dataset.page.endsWith('Essay.pdf|1')).marks().at(-1));
    assert.equal(note.t, 'note');
    assert.ok(note.text.endsWith('last line'));
    assert.ok(Math.abs(note.ay - 396) < 5);
  } finally { await p.ctx.close(); }
});

test('hiding the keyboard restores the reading position even after the browser scrolled the page', async () => {
  const p = await paper(h, sizes[0]);
  try {
    await p.tap('.mk-tools [data-tool=note]');
    const q = await point(p, .77);
    await p.touchscreen.tap(q.x, q.y);
    const field = pop + ' textarea';
    await p.tap(field);
    // Allow a layout pan, then imitate the scroll WebKit sometimes leaves behind.
    const pan = await p.evaluate(() => {
      const tail = document.createElement('div');
      tail.style.cssText = 'position:absolute;top:100vh;height:100px;width:1px';
      document.body.append(tail);
      scrollTo(0, 54);
      return scrollY;
    });
    assert.ok(pan > 0);
    await keyboard(p, sizes[0]);
    await p.keyboard.sendCharacter('Another thought');
    await p.tap(pop + ' [data-a=ok]');
    await keyboard(p, [382, 580, 580, 54]); // last visual resize can still carry the old pan
    assert.equal(await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--view-top')) || 0), 0);
    await keyboard(p, null);
    assert.deepEqual(await p.$eval('.mk-paper', e => [scrollY, e.scrollTop]), [0, q.scroll]);
  } finally { await p.ctx.close(); }
});

test('overall comment, score entry and the typed notes caret stay in reach in either orientation', async () => {
  const p = await paper(h, sizes[0]), failures = [];
  try {
    for (const size of sizes) {
      await resize(p, size);
      const errors = await type(p, '.mk-cmt', size, ['.mk-cbox .mic'], true);
      if (errors.length) failures.push([size[0], ...errors]);
      await p.keyboard.press('Escape'); await keyboard(p, null);
      await choose(p, '[data-smmenu]', 'Extra credit');
      await keyboard(p, size);
      const visible = await p.$eval('[data-smxc]', e => {
        const r = e.getBoundingClientRect(), v = visualViewport;
        return e === document.activeElement && r.top >= v.offsetTop && r.bottom <= v.offsetTop + v.height &&
          e === document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      });
      if (!visible) failures.push([size[0], 'extra credit']);
      await p.keyboard.press('Enter'); await keyboard(p, null);
    }
    await choose(p, '[data-pmore]', 'Typed notes');
    await p.waitForSelector('.mk-tn .tned');
    for (const size of sizes) {
      await resize(p, size);
      await p.tap('.mk-tn .tned');
      await keyboard(p, size);
      await p.keyboard.sendCharacter('A sentence. '.repeat(60));
      await frames(p);
      const errors = await p.evaluate(() => {
        const v = visualViewport, errors = [];
        const caret = getSelection().getRangeAt(0).getBoundingClientRect();
        const mic = document.querySelector('.mk-tnmic .mic').getBoundingClientRect();
        for (const [label, r] of [['caret', caret], ['mic', mic]]) {
          if (!r.height || r.top < v.offsetTop - 1 || r.bottom > v.offsetTop + v.height + 1 ||
              !document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.mk-tn .tned,.mk-tnmic'))
            errors.push(label + ' outside or hidden ' + [r.top, r.bottom]);
        }
        return errors;
      });
      if (errors.length) failures.push([size[0], ...errors]);
      await p.keyboard.press('Escape'); await keyboard(p, null);
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
