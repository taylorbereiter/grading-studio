// A comment's Move grip is temporary. Only the text box's original Move grip
// moves a mark on the paper. The browser supplies real touch pointer capture.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { frames, sizes, resize, keyboard, paper, point, say, selectWords } = require('./mark-touch.js');
const h = harness(before, after);
const poses = [...sizes, [360, 520, 225, 77]];
const card = '.mk-paper .pop', done = card + ' [data-a=ok]';

function watch() {
  for (const name of ['focusin', 'focusout', 'selectstart', 'contextmenu'])
    addEventListener(name, () => window.eventsDuringDrag?.push(name), true);
  for (const [proto, names] of [[Storage.prototype, ['setItem', 'removeItem', 'clear']], [IDBObjectStore.prototype, ['add', 'put', 'delete', 'clear']]]) {
    for (const name of names) {
      const fn = proto[name];
      proto[name] = function (...args) {
        // The seed's two older downloads receive their missing counts in the background.
        const counts = this.name === 'meta' && name === 'put' && ['gs.b.n1', 'gs.b.n2'].includes(args[1]) && args[0].marked != null;
        if (!counts) window.eventsDuringDrag?.push([name, this.name || args[0]]);
        return fn.apply(this, args);
      };
    }
  }
}

function inspect(text) {
  const paper = document.querySelector('.mk-paper'), area = paper.getBoundingClientRect();
  const field = paper.querySelector(text ? '.ed' : '.pop textarea'), grip = paper.querySelector('.edgrip');
  const view = visualViewport, outside = [];
  const top = Math.max(area.top, view.offsetTop), bottom = Math.min(area.bottom, view.offsetTop + view.height);
  for (const e of [grip, field, ...paper.querySelectorAll('.pop,.pop [data-a=ok],.pop .mic,.edbar')]) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || r.left < area.left - 1 || r.right > area.right + 1 || r.top < top - 1 || r.bottom > bottom + 1 ||
        !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))
      outside.push([e.className, r.left, r.top, r.right, r.bottom, top, bottom]);
  }
  const r = grip.getBoundingClientRect();
  const fieldState = [field.value, field.selectionStart, field.selectionEnd, document.activeElement === field, window.say === window.listening];
  const pageState = [paper.scrollLeft, paper.scrollTop, scrollX, scrollY, getSelection().isCollapsed, !!document.querySelector('.mk-menu')];
  const position = text ? __mark.state().pages.find(pg => pg.editing).editing.y : r.top;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, top, bottom, position, fieldState, pageState, outside };
}

async function drag(p, text, delta, label, hold = false) {
  const start = await p.evaluate(inspect, text);
  assert.deepEqual(start.outside, [], label + ' before');
  await p.evaluate(async () => {
    await __mark.saved(); // drain edits from creating and reopening the fixture
    window.eventsDuringDrag = [];
  });
  const endY = text ? start.y + delta : (delta < 0 ? start.top + 1 : start.bottom - 1);
  await p.touchscreen.touchStart(start.x, start.y);
  if (hold) await new Promise(resolve => setTimeout(resolve, 660));
  for (const step of [.4, 1]) await p.touchscreen.touchMove(start.x, start.y + (endY - start.y) * step);
  await p.touchscreen.touchEnd();
  await frames(p);
  const end = await p.evaluate(inspect, text);
  const events = await p.evaluate(async () => {
    await __mark.saved(); // catch any write scheduled by moving, including a deferred save
    const e = window.eventsDuringDrag; delete window.eventsDuringDrag; return e;
  });
  assert.deepEqual(events, [], label + ' focus, selection, menu and storage');
  assert.deepEqual(end.fieldState, start.fieldState, label + ' draft, mic and caret');
  assert.deepEqual(end.pageState, start.pageState, label + ' reading position, selection and menu');
  assert.deepEqual(end.outside, [], label + ' after');
  return end.position;
}

function anchors() {
  const s = __mark.state(), file = s.batch.students[s.cur].files.find(f => f.kind === 'docx');
  const doc = new TextDecoder().decode(s.fflate.unzipSync(file.data)['word/document.xml']);
  const { ax, ay, hl, ly } = s.pages.find(pg => pg.canvas.dataset.page.endsWith('Essay.pdf|2')).marks()[0];
  return { ax, ay, hl, ly, doc };
}

async function open(p, word) {
  if (word) {
    await p.$eval('.wcm', e => e.scrollIntoView({ block: 'center', inline: 'center' }));
    await frames(p);
    await p.tap('.wcm');
  } else {
    const pt = await point(p, .5, 'Essay.pdf|2');
    await p.touchscreen.tap(pt.x + 19, pt.y + 5);
  }
  await p.waitForSelector(card + ' [data-a=del]');
  await frames(p);
}

test('pull a page or Word comment down and back without moving its saved anchor', async () => {
  const p = await paper(h, sizes[0]);
  try {
    await p.tap('[data-tool=note]');
    const pt = await point(p, .5, 'Essay.pdf|2');
    await p.touchscreen.touchStart(pt.x, pt.y);
    await p.touchscreen.touchMove(pt.x + 38, pt.y + 10);
    await p.touchscreen.touchEnd();
    await p.waitForSelector(card + ' [data-nh]');
    await frames(p);
    await p.tap(card + ' textarea');
    await p.keyboard.sendCharacter('A saved note');
    await p.tap(done);
    await selectWords(p);
    await p.tap('[data-wnote]');
    await p.waitForSelector('.wpop');
    await say(p, card + ' .mic');
    await p.tap(done);
    await p.waitForSelector('.wcm');
    await p.evaluate(() => __mark.saved());
    const original = await p.evaluate(anchors);
    assert.ok(original.hl && original.doc.includes('commentRangeStart'));
    await p.evaluate(watch);
    for (const size of poses) {
      await resize(p, size);
      for (const word of [false, true]) {
        const label = size[0] + (word ? ' Word' : ' page');
        await open(p, word);
        const auto = (await p.evaluate(inspect)).position;
        if (size === sizes[0]) {
          const grip = await p.$('aria/Move[role="button"]');
          assert.ok(grip && await grip.evaluate(e => e.matches('.pop .edgrip')), 'named Move control');
        }
        // Leave an unsaved phrase in the box, then listen again with "draft" selected.
        await p.$eval(card + ' textarea', field => field.setSelectionRange(0, field.value.length));
        await say(p, card + ' .mic', 'A draft note');
        const draft = await p.$eval(card + ' textarea', field => { field.setSelectionRange(2, 7); return field.value; });
        assert.equal(draft.slice(2, 7), 'draft');
        await p.tap(card + ' .mic');
        await p.waitForFunction(() => window.say);
        await p.evaluate(() => { window.listening = window.say; });
        for (const typing of [false, true]) {
          if (typing) { await p.tap(card + ' textarea'); await keyboard(p, size); }
          await p.$eval(card + ' textarea', field => field.setSelectionRange(2, 7));
          const check = await p.evaluate(inspect);
          assert.deepEqual(check.fieldState, [draft, 2, 7, typing, true], label);
          const up = await drag(p, false, -1, label);
          const down = await drag(p, false, 1, label, size === sizes[0] && !typing);
          assert.ok(down - up >= 10, label + ' travel ' + [up, down]);
          assert.equal(await drag(p, false, -1, label), up, label + ' back');
          await keyboard(p, typing ? size : null);
          assert.equal((await p.evaluate(inspect)).position, up, label + ' holds after viewport event');
        }
        if (size === sizes[0]) {
          // Keep the same draft, selection and live mic through a fold and a rotation.
          for (const next of [sizes[2], sizes[1], size]) {
            await resize(p, next);
            await keyboard(p, next);
            const folded = await p.evaluate(inspect);
            assert.deepEqual(folded.outside, [], label + ' folded to ' + next[0]);
            assert.deepEqual(folded.fieldState, [draft, 2, 7, true, true], label + ' kept editing');
          }
          const before = await p.evaluate(inspect);
          await p.$eval(card + ' .edgrip', grip => grip.click()); // activation without dragging
          await frames(p);
          const after = await p.evaluate(inspect);
          assert.notEqual(after.position, before.position);
          assert.deepEqual(after.fieldState, before.fieldState);
          assert.deepEqual(after.outside, []);
        }
        await p.evaluate(() => window.say('final'));
        await frames(p);
        assert.match(await p.$eval(card + ' textarea', field => field.value), /^A final note/, label + ' dictated at the same caret');
        await p.tap(done);
        await p.waitForSelector(card, { hidden: true });
        await keyboard(p, null);
        await p.evaluate(() => __mark.saved());
        assert.deepEqual(await p.evaluate(anchors), original, label + ' unchanged marks');
        await open(p, word);
        assert.equal((await p.evaluate(inspect)).position, auto, label + ' back to automatic');
        await p.tap(done);
        await p.waitForSelector(card, { hidden: true });
        await p.evaluate(() => __mark.saved());
      }
    }
    await p.reload();
    await p.waitForFunction(() => window.__mark?.ready && __mark.read && document.querySelector('.wcm'));
    assert.deepEqual(await p.evaluate(anchors), original, 'reopened from storage');
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Move on a typed box still moves the box itself by finger', async () => {
  const p = await paper(h, sizes[0]);
  try {
    await p.tap('[data-tool=text]');
    await p.evaluate(watch);
    for (const size of poses) {
      await resize(p, size);
      const pt = await point(p, .5, 'Essay.pdf|2');
      await p.touchscreen.tap(pt.x, pt.y);
      await p.waitForSelector('.mk-paper .ed');
      await p.keyboard.sendCharacter('A line');
      await frames(p);
      for (const typing of [false, true]) {
        if (typing) await keyboard(p, size);
        const label = size[0] + ' text ' + typing;
        const start = (await p.evaluate(inspect, true)).position;
        assert.ok(await drag(p, true, 16, label) > start, label);
        assert.ok(Math.abs(await drag(p, true, -16, label) - start) < .2, label + ' back');
      }
      await p.keyboard.down('Control'); await p.keyboard.press('a'); await p.keyboard.up('Control');
      await p.keyboard.press('Backspace');
      await p.keyboard.press('Enter');
      await keyboard(p, null);
      await p.evaluate(() => __mark.saved());
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('a mouse keeps the original card and its textarea resize corner', async () => {
  const p = await paper(h, null);
  try {
    await p.click('[data-tool=note]');
    const pt = await point(p);
    await p.mouse.click(pt.x, pt.y);
    const field = card + ' textarea';
    await p.waitForSelector(field);
    assert.equal(await p.$(card + ' .edgrip'), null);
    assert.equal(await p.$eval(field, e => e === document.activeElement && getComputedStyle(e).resize), 'vertical');
    const rect = await p.$eval(field, e => e.getBoundingClientRect().toJSON());
    await p.mouse.move(rect.right - 5, rect.bottom - 5);
    await p.mouse.down();
    await p.mouse.move(rect.right - 5, rect.bottom + 25, { steps: 5 });
    await p.mouse.up();
    assert.ok(await p.$eval(field, e => e.offsetHeight) > rect.height + 20);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
