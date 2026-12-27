// A tap on a control must not start OR end a typing session, even briefly.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { frames, still, sizes, paper, point, say, choose, selectWords } = require('./mark-touch.js');
const h = harness(before, after);
const note = '.mk-paper .pop ', quick = '.qmned ';
const tap = async (p, s) => { await p.tap(s); await frames(p); };
const text = (p, s) => p.$eval(s, e => e.value ?? e.innerText);
const focused = (p, s) => p.evaluate(s => document.activeElement.matches(s), s);

async function watch(p) {
  await p.evaluate(() => {
    window.changes = [];
    for (const k of ['focusin', 'focusout']) document.addEventListener(k, e => {
      if (e.target.matches('textarea,[contenteditable=true],input:not([type=range])')) changes.push(k + ':' + e.target.tagName);
    }, true);
  });
}
async function stays(p, field, action) {
  await p.evaluate(() => { window.changes = []; });
  if (typeof action === 'string') await p.tap(action); else await action();
  await frames(p);
  const changes = await p.evaluate(() => window.changes);
  assert.deepEqual(changes, [], String(action));
  assert.equal(await focused(p, field || 'textarea,[contenteditable=true],input:not([type=range])'), !!field, String(action));
}
async function place(p, tool, f = .5) {
  await tap(p, '.mk-tools [data-tool=' + tool + ']');
  const { x, y } = await point(p, f);
  await p.touchscreen.tap(x, y);
  await frames(p);
}
async function exercise(p, prefix, extra) {
  const field = prefix + 'textarea', mic = prefix + '.mic', chip = prefix + '.chip span';
  await p.waitForSelector(field);
  const color = extra ? [prefix + '[data-nc=blue]'] : [];
  for (const s of [chip, ...color]) await stays(p, null, s);
  assert.equal(await text(p, field), 'Check this');
  await p.$eval(field, e => e.setSelectionRange(5, 10));
  await stays(p, null, () => say(p, mic, 'that'));
  assert.equal(await text(p, field), 'Check that');
  await stays(p, null, prefix + '[data-a=star]');
  await p.waitForSelector(prefix + '.chip span[title="Check that"]');
  await stays(p, null, prefix + '.chip [data-x]');
  await p.waitForSelector(prefix + '.chip span[title="Check that"]', { hidden: true });
  await tap(p, field);
  for (const s of [chip, ...color, prefix + '.chip:last-child [data-x]', () => say(p, mic)]) await stays(p, field, s);
  const result = await text(p, field);
  assert.ok(result.includes('Check this') && result.includes('Well done'), result);
  await tap(p, prefix + '[data-a=ok]');
  return result;
}

for (const size of [sizes[0], sizes[2]]) {
  test('touch ' + size[0] + ' | margin and Word comments can be dictated, reused, saved and edited without typing', async () => {
    const p = await paper(h, size);
    try {
      await watch(p);
      await stays(p, null, () => place(p, 'note'));
      assert.equal(await text(p, note + 'textarea'), '', 'lifting over a chip does not insert it');
      const result = await exercise(p, note, true);
      const last = () => p.evaluate(() => __mark.state().pages.find(pg => pg.canvas.dataset.page.endsWith('Essay.pdf|1')).marks().at(-1)?.text);
      assert.equal(await last(), result);
      await stays(p, null, () => place(p, 'note'));
      assert.equal(await text(p, note + 'textarea'), result);
      await tap(p, note + '[data-a=ok]');
      await stays(p, null, () => place(p, 'stamp'));
      await stays(p, null, '.mk-menu [data-act=edit]');
      assert.equal(await text(p, note + 'textarea'), result);
      await tap(p, note + '[data-a=ok]');
      await tap(p, '[data-undo]');
      assert.equal(await last(), undefined, 'undo the comment');
      await tap(p, '.mk-tools [data-tool=select]');
      await selectWords(p);
      await stays(p, null, '[data-wnote]');
      const word = await exercise(p, '.wpop ', false);
      await p.waitForSelector('.wnote');
      assert.equal(await p.$eval('.wnote span', e => e.firstChild.textContent), word);
      await stays(p, null, '.wnote');
      assert.equal(await text(p, '.wpop textarea'), word);
      await tap(p, '.wpop [data-a=ok]');
      assert.deepEqual(p.errors, []);
    } finally { await p.ctx.close(); }
  });

  test('touch ' + size[0] + ' | Quick mark keeps focus for the mic, colours and Comment/Text switch', async () => {
    const p = await paper(h, size, true);
    try {
      await watch(p);
      await tap(p, '[data-quicktop]');
      await p.waitForSelector('[data-qnote]');
      await stays(p, null, '.qmbtns .qmb:not([data-qnote])');
      await p.waitForSelector('.qmc.wrong');
      await p.$eval('[data-qnote]', e => e.scrollIntoView({ block: 'center' }));
      await frames(p);
      await stays(p, null, '[data-qnote]');
      await p.waitForSelector(quick + 'textarea');
      const field = quick + 'textarea', speak = () => say(p, quick + '.mic');
      for (const s of [quick + '[data-qnc=blue]', quick + '[data-v=text]', speak]) await stays(p, null, s);
      assert.equal(await text(p, field), 'Well done.');
      await tap(p, field);
      for (const s of [quick + '[data-qnc=red]', quick + '[data-v=note]', speak]) await stays(p, field, s);
      const result = await text(p, field);
      await tap(p, '[data-nsave]');
      await p.waitForSelector('[data-qnoteline]');
      await stays(p, null, '[data-qnoteline]');
      assert.equal(await text(p, field), result);
      assert.deepEqual(p.errors, []);
    } finally { await p.ctx.close(); }
  });

  test('touch ' + size[0] + ' | text box and numeric entry intentionally focus, other controls leave typing alone', async () => {
    const p = await paper(h, size);
    try {
      await watch(p);
      await place(p, 'text');
      assert.equal(await focused(p, '.ed'), true);
      await p.keyboard.sendCharacter('A line');
      for (const s of ['[data-sz="1"]', '[data-tc=blue]', '[data-full]', '[data-grip]', '.edh'])
        await stays(p, '.ed', '.mk-paper ' + s);
      await p.keyboard.press('Enter');
      await p.waitForSelector('.ed', { hidden: true });
      await place(p, 'text');
      assert.equal(await focused(p, '.ed'), true);
      assert.equal(await text(p, '.ed'), 'A line');
      await p.keyboard.press('Enter');
      await p.waitForSelector('.ed', { hidden: true });
      const mic = () => say(p, '.mk-cbox .mic');
      await stays(p, null, mic);
      await stays(p, null, '[data-cbank]');
      await tap(p, '.mk-cmt');
      for (const s of [mic, '[data-cbank]', '[data-cbmore]', '.mk-cbm [role=menuitem][title]']) await stays(p, '.mk-cmt', s);
      // The overall comment is still open while the teacher marks the paper.
      await stays(p, '.mk-cmt', () => place(p, 'stamp', .75));
      await stays(p, '.mk-cmt', '.mk-menu [data-sub=stick]');
      await stays(p, '.mk-cmt', '.mk-fly [data-mark=star]');
      await p.keyboard.press('Escape');
      for (const [name, input] of [['Extra credit', '[data-smxc]'], ['as a percent', '[data-smpk]']]) {
        await choose(p, '[data-smmenu]', name);
        assert.equal(await focused(p, input), true);
        await p.keyboard.press('Enter');
      }
      await stays(p, null, () => choose(p, '[data-setupopen]', 'Calculator'));
      await p.waitForSelector('[data-calcin]');
      for (const s of ['[data-ck="3"]', '[data-ck="+"]', '[data-ck="1"]', '[data-ck="="]', '.mk-calc .cphi']) await stays(p, null, s);
      assert.equal(await text(p, '[data-calcin]'), '4');
      await tap(p, '[data-calcin]');
      await stays(p, '[data-calcin]', '[data-ck="5"]');
      await stays(p, '[data-calcin]', '.mk-calc .cphi');
      assert.deepEqual(p.errors, []);
    } finally { await p.ctx.close(); }
  });

  test('touch ' + size[0] + ' | typed notes preserve the insertion point with or without a keyboard', async () => {
    const p = await paper(h, size);
    try {
      await watch(p);
      const field = '.mk-tn .tned';
      await stays(p, null, () => choose(p, '[data-pmore]', 'Typed notes'));
      await p.waitForSelector(field);
      await still(p, [field, '[data-tnbank]'], 100);
      await frames(p);
      assert.equal(await focused(p, field), false);
      const chip = () => choose(p, '[data-tnbank]', 'Check this');
      await stays(p, null, chip);
      await stays(p, null, () => say(p, '.mk-tnmic .mic'));
      assert.match(await text(p, field), /Check this Well done/);
      for (const action of ['.tnsty', '[data-tns=h]', '[data-tnl=ul]']) await stays(p, null, '.mk-tn ' + action);
      assert.equal(await p.$eval('.tned .tnp', e => e.dataset.y), 'ul');
      await tap(p, field);
      await stays(p, field, '.mk-tn [data-tnl=ul]');
      for (const s of ['.tnsty', '[data-tns=h2]', '.tnsty', '[data-tns=""]', '[data-tnf=bold]', '[data-tnf=bold]']) await stays(p, field, '.mk-tn ' + s);
      await p.keyboard.press('Home');
      await stays(p, field, chip);
      await stays(p, field, () => say(p, '.mk-tnmic .mic', 'again'));
      const line = () => p.evaluate(() => __mark.state().batch.students[0].grade.tn?.l[0]?.s || '');
      assert.match(await line(), /^Check this again Check this Well done/);
      await p.keyboard.press('Escape');
      await tap(p, '[data-undo]');
      assert.doesNotMatch(await line(), /again/);
      await tap(p, '[data-redo]');
      assert.match(await line(), /^Check this again Check this Well done/);
      await p.evaluate(() => window.__mark.saved());
      await p.reload();
      await p.waitForFunction(() => window.__mark?.ready && document.querySelector('.tned'));
      assert.match(await line(), /^Check this again Check this Well done/);
      assert.deepEqual(p.errors, []);
    } finally { await p.ctx.close(); }
  });
}

test('a mouse still opens the context menu and returns to the comment after a chip or dictation', async () => {
  const p = await paper(h, null);
  try {
    for (const size of [null, sizes[2]]) {
      if (size) {
        await p.setViewport({ width: size[0], height: size[1], hasTouch: true, isMobile: true });
        await p.waitForFunction(() => window.__mark?.ready && window.__mark.read);
        await p.waitForSelector('.mk-tools [data-tool=select]');
        await frames(p);
      }
      if (size) await p.tap('.mk-tools [data-tool=select]');
      const { x, y } = await point(p, size ? .25 : .5);
      await p.mouse.click(x, y, { button: 'right' });
      await p.waitForSelector('.mk-menu');
      await p.click('.mk-menu [data-act=note]');
      const field = note + 'textarea';
      for (const s of [null, note + '.chip span', note + '.mic']) {
        if (s) {
          await p.$eval(field, e => e.blur());
          await p.click(s);
          if (s.endsWith('.mic')) {
            await p.waitForFunction(() => window.say);
            await p.evaluate(() => window.say('Good work'));
          }
        }
        await frames(p);
        assert.equal(await focused(p, field), true);
      }
      await p.keyboard.press('Escape');
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
