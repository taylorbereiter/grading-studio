// Published CSS viewport sizes with Safari's bars shown and retracted. Chrome with touch checks
// the geometry and live changes of size, not the iOS keyboard, Pencil or browser chrome.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { bookSeed } = require('./classseed.js');
const { appReady, openZip, settle } = require('../../../test/helpers/app.js');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures.js');

const h = harness(before, after);
// Include nearby widths and heights for different toolbar sizes and split windows.
const sizes = [[382, 580, 618], [594, 368, 406], [669, 867, 902], [951, 585, 620],
  [360, 520], [412, 640], [640, 800], [700, 820], [900, 540], [1000, 600], [385, 571, 609]];
async function phone() {
  const p = await h.fresh(382, {}, bookSeed().ls);
  await p.emulateTimezone('UTC'); // The fixture's morning lesson is next at the frozen time.
  await p.evaluateOnNewDocument(() => { delete window.showDirectoryPicker; });
  await resize(p, ...sizes[0]);
  return p;
}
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
    for (const e of document.querySelectorAll('html,body,main,dialog[open],dialog[open]>.body')) {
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

// Lower rows may need a normal vertical scroll. An action outside a clipped card still fails the hit test.
async function reach(p, selector) {
  await p.$eval(selector, e => e.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await check(p, selector);
}

test('Today, To do, class list and supporting pages fit both bar heights, with working navigation', async () => {
  const p = await phone();
  try {
    for (const [route, ...buttons] of [
      ['home', '[data-hbring]'], ['todo', '[data-td-new]', '[data-td-view]'], ['todo/week', '[data-td-view]'],
      ['classes', 'main a[href="#/class/c1"]'], ['more', 'main .seg button'], ['school', '[data-schadd]'],
      ['time', '[data-tk-prev]'], ['help', '.hlpfind input'], ['help/keys', 'main h1'],
      ['library', 'main [role=tab][aria-selected=true]']
    ]) {
      await h.open(p, route);
      for (const [w, ...heights] of sizes) for (const height of heights) {
        await resize(p, w, height);
        await p.$eval('main', e => { e.scrollTop = 0; });
        await check(p, ...buttons, w > 800 ? '.side .find' : '.tabbar button.tb');
        if (route === 'home') {
          if (w > 800) {
            await p.waitForSelector('.side .fcnav', { visible: true });
            assert.ok(await p.evaluate(() => {
              const at = s => document.querySelector('.side ' + s).getBoundingClientRect(), focus = at('.fcnav');
              return focus.top >= at('a[href="#/todo"]').bottom - 1 && at('a[href="#/class/c1"]').top >= focus.bottom + 10;
            }), 'Focus sits under To do and clears the classes below it');
          }
          if (w === 594) assert.ok(await p.$eval('.tabbar', e => e.clientHeight <= 46));
          await reach(p, '[data-now-present]');
          await check(p, '[data-now-edit]', '.now .acts a:nth-of-type(2)');
        }
      }
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('without folder upload or linking, files, ZIPs and manual backups remain available', async () => {
  const p = await phone();
  try {
    await h.open(p, 'home');
    await p.tap('[data-hbring]');
    await p.waitForSelector('[role=menuitem]');
    assert.ok(await p.$$eval('[role=menuitem] b', all => all.some(b => b.textContent === 'A folder…')),
      'one-time folder uploads work independently of the directory picker');
    await p.goto('about:blank');
    await p.evaluateOnNewDocument(() => { delete HTMLInputElement.prototype.webkitdirectory; });
    await h.open(p, 'home');
    await p.tap('[data-hbring]');
    await p.waitForSelector('[role=menuitem]');
    const labels = await p.$$eval('[role=menuitem] b', all => all.map(b => b.textContent));
    assert.ok(labels.includes('Files or a ZIP…'));
    assert.ok(!labels.includes('A folder…'));
    await p.tap('[role=menuitem]:last-child');
    await p.waitForSelector('dialog[open] [data-fof=match]');
    await check(p, '[data-pf]');
    assert.equal(await p.$('[data-pd]'), null);
    await p.keyboard.press('Escape');
    await p.waitForSelector('dialog[open]', { hidden: true });
    await h.open(p, 'settings/saving');
    await p.waitForSelector('[data-svwhere]');
    assert.equal(await p.$('[data-svpick], [data-svhistpick]'), null);
    await resize(p, 1024, 768);
    assert.ok(await p.$('[data-svwhere] > p.mute'), 'keep the desktop folder explanation');
    for (const [w, height] of sizes) {
      await resize(p, w, height);
      assert.equal(await p.$('[data-svwhere] > p.mute'), null);
      await p.$eval('main', e => { e.scrollTop = 0; });
      await check(p, w <= 640 ? '[data-setback]' : '.setnav [aria-current=page]');   // a phone's way back to the list of groups
      await reach(p, '[data-svtake]');
      await reach(p, '[data-svbring]');
    }
    await h.open(p, 'settings/ai');
    await p.waitForSelector('[data-pfolder] .hint');
    assert.equal(await p.$('[data-pflink]'), null);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('calendar views keep a full week readable on the inner display and the last column reachable on the cover', async () => {
  const p = await phone();
  try {
    for (const view of ['class', 'time', 'month', 'semester']) {
      await h.open(p, 'calendar/' + view);
      const semester = view === 'semester';
      for (const [w, height] of sizes) {
        await resize(p, w, height);
        await reach(p, '.calnav [aria-checked=true]');
        if (semester) {
          await reach(p, '[data-gap-plan]');
          await reach(p, '[data-open-week]');
          await reach(p, '.sem [data-wk]:last-child [data-open-week]');
        } else {
          await reach(p, '[data-focus=cal-next]');
          await reach(p, '[data-cardmenu=L2]');
          if (view !== 'month') await reach(p, '[data-plan$="|2026-10-30"]');
          if (w === 669 || w === 951) assert.ok(await p.$eval('.cal', e => e.scrollWidth <= e.clientWidth + 1));
        }
        assert.ok(await p.$$eval('.cal .cc,.cal .md,.cal .due,.sem .wkc', all => all.every(e => e.scrollWidth <= e.clientWidth + 1)));
      }
      if (view === 'class') {
        await reach(p, '[data-cardmenu=L2]');
        await p.tap('[data-cardmenu=L2]');
        await p.waitForSelector('.pop [role=menuitem]');
        await check(p, '.pop [role=menuitem]');
        await p.keyboard.press('Escape');
      }
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('lesson, slides and editor fit with a selected slide and a focused side-panel draft across folds', async () => {
  const p = await phone();
  try {
    for (const [route, target] of [['lesson/L2', '[data-step]'], ['lesson/L2/slides', '.sv .stage .slidebox'],
      ['lesson/L2/edit', '.ed-stagewrap .slidebox']]) {
      await h.open(p, route);
      for (const [w, height] of sizes) {
        await resize(p, w, height);
        await reach(p, '[data-focus=present]');
        await check(p, '[data-focus=edit-lesson]');
        await reach(p, target);
        if (w === 669 && route === 'lesson/L2') assert.ok(await p.evaluate(() =>
          document.querySelector('.lmain').getBoundingClientRect().right < document.querySelector('.lside').getBoundingClientRect().left));
      }
    }
    const selected = '.ed-list [data-slide-i="2"]';
    await reach(p, selected);
    await p.tap(selected);
    await p.waitForSelector(selected + '[aria-current=true]');
    await reach(p, '[data-focus=beside]');
    await p.tap('[data-focus=beside]');
    await p.waitForSelector('.beside #tab-video');
    await p.tap('.beside #tab-video');
    const field = '[data-focus=video-find]';
    await p.waitForSelector(field);
    await p.type(field, 'A lesson draft');
    for (const [w, height] of sizes) {
      await resize(p, w, height);
      await check(p, field, '[data-focus=beside-close]');
      assert.ok(await p.$eval(field, e => e.value === 'A lesson draft' && e === document.activeElement));
      assert.equal(await p.$eval(selected, b => b.getAttribute('aria-current')), 'true');
    }
    await p.tap('[data-focus=beside-close]');
    await p.waitForSelector('.beside', { hidden: true });
    await reach(p, '.ed-notes textarea');
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Present fits the slide above every control, including when the toolbar wraps', async () => {
  const p = await phone();
  try {
    await p.evaluateOnNewDocument(() => { delete Element.prototype.requestFullscreen; });
    await h.open(p, 'lesson/L2');
    await p.tap('[data-focus=present]');
    await p.waitForSelector('.prstage.on .slidebox');
    assert.equal(await p.$('[data-pb=full]'), null);
    await p.tap('.prbar button[aria-label="Next slide"]');
    const slide = '.prstage.on .slidebox', label = await p.$eval(slide, e => e.getAttribute('aria-label'));
    const controls = await p.$$eval('.prbar button', all => all.map(b => '.prbar button[aria-label=' + JSON.stringify(b.ariaLabel) + ']'));
    assert.ok(controls.length >= 10);
    for (const [w, ...heights] of sizes) for (const height of heights) {
      await resize(p, w, height);
      await check(p, slide, ...controls);
      assert.ok(await p.$eval(slide, (e, label) => {
        const s = e.getBoundingClientRect(), bar = document.querySelector('.prbar');
        return e.getAttribute('aria-label') === label && s.bottom <= bar.getBoundingClientRect().top + 1 &&
          s.width >= Math.min(innerWidth, (innerHeight - bar.offsetHeight) * 16 / 9) - 2 &&
          +getComputedStyle(bar).opacity === 1;
      }, label), 'the same slide fills the space above the controls at ' + w + 'x' + height);
    }
    await p.tap('[data-pb=timer]');
    await p.waitForSelector('[data-own=m]');
    await p.type('[data-own=m]', '3');
    for (const [w, height] of sizes) {
      await resize(p, w, height);
      await reach(p, '[data-tp=own]');
      await check(p, '[data-pb=timer]', '[data-own=m]');
      assert.ok(await p.$eval('[data-own=m]', e => e === document.activeElement && e.value === '3'));
    }
    await p.tap('[data-pb=overview]');
    await p.waitForSelector('[data-ov="4"]');
    await resize(p, 594, 368);
    await reach(p, '[data-ov="4"]');
    await p.tap('[data-ov="4"]');
    await p.waitForSelector('.pr-overview', { hidden: true });
    assert.notEqual(await p.$eval(slide, e => e.getAttribute('aria-label')), label);
    await p.tap('.prbar button[aria-label="Stop presenting"]');
    await p.waitForSelector('.present', { hidden: true });
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('a menu, a score sheet and Find stay reachable in short views and above a simulated keyboard', async () => {
  const p = await phone();
  try {
    await h.open(p, 'class/c1/grades');
    await p.tap('[data-book-more]');
    const menu = '.pop[role=menu]';
    await p.waitForSelector(menu);
    for (const [w, h] of sizes) {
      await resize(p, w, h);
      await check(p, menu);
      const last = menu + ' button:last-of-type';
      await p.$eval(last, b => b.scrollIntoView({ block: 'nearest' }));
      await check(p, last);
    }
    await p.keyboard.press('Escape');
    await p.tap('[data-book-add]');
    await p.waitForSelector('[data-add-name]');
    await p.type('[data-add-name]', 'Draft score column');
    for (const [w, h] of sizes) {
      await resize(p, w, h);
      await check(p, '[data-add-name]', '[data-add-save]');
      assert.equal(await p.$eval('[data-add-name]', e => e.value), 'Draft score column');
    }
    // a name was typed, so it asks before it goes
    await p.keyboard.press('Escape');
    await p.waitForSelector('[data-leave]');
    for (const [w, h] of sizes) {
      await resize(p, w, h);
      await check(p, '[data-keep-typing]', '[data-leave]');
    }
    await p.tap('[data-leave]');
    await p.waitForSelector('dialog[open]', { hidden: true });
    await resize(p, ...sizes[1]);
    await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control');
    await p.waitForSelector('dialog.cmd[open] input');
    await p.keyboard.type('grade');
    // A change to the visual viewport alone, without changing innerHeight or reloading.
    await p.evaluate(() => {
      Object.defineProperties(visualViewport, { height: { value: 188 }, offsetTop: { value: 40 } });
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await p.waitForSelector('html[data-covered]');
    await check(p, 'dialog.cmd input', 'dialog.cmd .res');
    assert.ok(await p.$eval('dialog.cmd', d => {
      const r = d.getBoundingClientRect(), input = d.querySelector('input');
      return r.top >= 40 && r.bottom <= 228 && input.value === 'grade' && input === document.activeElement &&
        parseFloat(getComputedStyle(input).fontSize) >= 16;
    }));
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('the class roster, student actions and every attendance choice are reachable', async () => {
  const p = await phone();
  try {
    for (const [route, button] of [['class/c1', '[data-pick-name]'], ['class/c1/work', '[data-pick-name]'],
      ['class/c1/people', '[data-roster-find]'], ['class/c1/grades', '[data-book-more]']]) {
      await h.open(p, route);
      for (const [w, ...heights] of sizes) for (const height of heights) {
        await resize(p, w, height);
        await reach(p, button);
        if (route.endsWith('/people')) {
          await reach(p, '[data-att-open]');
          await check(p, '[data-seat-open]', '[data-pss-open]', '[data-stu-menu]');
        }
        if (route.endsWith('/grades')) {
          await check(p, '[data-book-add]');
          await reach(p, w <= 640 ? '[data-ph-col]' : 'td[data-bked]');
        }
      }
    }
    await h.open(p, 'class/c1/people/attendance');
    await p.waitForSelector('[data-att-row]');
    for (const [w, small] of sizes) {
      await resize(p, w, small);
      await reach(p, w === sizes[0][0] ? '[data-att-all]' : '[data-att-copy]');
      for (const row of ['first-child', 'last-child']) {
        const sel = '[data-att-row]:' + row;
        await reach(p, sel);
        // narrow: P, L and A, with the reason under the student once A is chosen; wider: the four choices in words
        await check(p, ...(w < 560 ? ['p', 'l', 'a'] : ['p', 'l', 'a', 'e']).map(k => sel + ' [data-att-s=' + k + ']'));
        if (w < 560) {
          await p.tap(sel + ' [data-att-s=a]');
          await p.waitForSelector(sel + ' [data-att-why=e]');
          await p.$eval(sel + ' [data-att-why=e]', e => e.scrollIntoView({ block: 'center' }));
          await check(p, ...['a', 'e'].map(k => sel + ' [data-att-why=' + k + ']'));
          await reach(p, sel + ' [data-att-s=p]');
          await p.tap(sel + ' [data-att-s=p]');
          await p.waitForSelector(sel + ' [data-att-why]', { hidden: true });
        }
      }
      assert.ok(await p.$$eval('[data-att-s]', bs => bs.every(b => {
        const r = b.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.height >= 40;
      })));
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Grades switches layout when idle and preserves an open score in both directions', async () => {
  const p = await phone();
  try {
    await h.open(p, 'class/c1/grades');
    const col = '[data-ph-col="i4"]';   // in the term now, as the list is
    await reach(p, col);
    await p.tap(col);
    await p.waitForSelector('[data-ph-in]');
    for (const [input, w, height] of [['[data-ph-in]', 951, 585], ['[data-cin]', 382, 580]]) {
      if (input === '[data-cin]') {
        const cell = 'td[data-bked="i4"]';
        await p.waitForSelector(cell);
        await reach(p, cell);
        await p.tap(cell);
        await p.waitForSelector(input);
      }
      await p.$eval(input, e => { window.editing = e; e.focus(); e.select(); });
      await p.keyboard.type('8.5');
      await resize(p, w, height);
      assert.ok(await p.$eval(input, e => e === window.editing && e === document.activeElement && e.value === '8.5'));
      await check(p, input);
      if (input === '[data-ph-in]') await p.tap('[data-ph-back]');
      else await p.keyboard.press('Escape');
    }
    await p.waitForSelector('[data-phone-scores]');
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

// A download made and kept in a throwaway profile, like the marking tests.
async function importedPapers() {
  const p = await h.fresh();
  await p.goto(h.srv.url); await appReady(p);
  await openZip(p, zipOf({ 'Aria Testwell/Essay.pdf': await makePaper({ pages: 2 }), 'Bram Sample/Essay.pdf': await makePaper() }));
  await p.evaluate(() => window.__gs.saveNow()); await settle(p);
  const id = await p.evaluate(() => window.__gs.state().batch.id);
  await p.goto(h.srv.url + 'blank');
  return { p, route: 'mark/' + encodeURIComponent(id) };
}
async function paper(keepReport = false) {
  const { p, route } = await importedPapers();
  await resize(p, ...sizes[0]);
  await h.open(p, route);
  await p.waitForFunction(() => window.__mark?.ready && window.__mark.read && document.querySelector('.mk-paper canvas[data-page]'));
  // This class has six students and only two papers. The missing-work report checks
  // the files separately, so the canvases can be ready before its close button exists.
  await p.waitForSelector('[data-repx]', { visible: true });
  if (!keepReport) {
    await p.tap('[data-repx]');
    await p.waitForSelector('.mk-opened', { hidden: true });
  }
  return p;
}

test('Focus, a blocked entry window and a typed calendar comment fit after a fold', async () => {
  const p = await phone();
  const menuItem = async label => {
    await p.waitForSelector('.pop [role=menuitem]');
    const items = await p.$$('.pop [role=menuitem]');
    for (const item of items) if ((await item.evaluate(b => b.textContent)).startsWith(label)) return item.tap();
    assert.fail('Missing ' + label);
  };
  try {
    await resize(p, 951, 585);
    await h.open(p, 'home');
    await p.waitForSelector('.side .fcnav', { visible: true });
    await p.tap('.side .fcnav');
    await p.waitForSelector('[data-fc-close]');
    await resize(p, 594, 368);
    await check(p, '.fcpanel', '[data-fc-close]');
    await p.tap('[data-fc-close]');

    await resize(p, 951, 585);
    await h.open(p, 'class/c1/grades');
    await p.evaluate(() => { window.open = () => null; });
    await p.tap('[data-book-more]');
    await menuItem('Entry list');
    await p.waitForSelector('[data-mb-close]');
    await resize(p, 360, 520);
    await check(p, '.mbpanel', '[data-mb-task]', '[data-mb-close]');
    await p.tap('[data-mb-close]');

    await resize(p, 951, 585);
    await h.open(p, 'calendar/class');
    await reach(p, '[data-cardmenu=L2]');
    await p.tap('[data-cardmenu=L2]');
    await menuItem('Comment for');
    const input = '[data-ctx=note] textarea';
    await p.waitForSelector(input);
    await p.type(input, 'Explain the first line');
    for (const [w, height] of sizes) {
      await resize(p, w, height);
      await check(p, input, '[data-focus=ctx-note-ok]');
      assert.equal(await p.$eval(input, e => e === document.activeElement && e.value), 'Explain the first line');
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('the open roster filter follows the drawer, and a stamp submenu tap places no mark', async () => {
  const p = await paper();
  try {
    await resize(p, 951, 585);
    await p.tap('[data-lf-open]');
    await p.waitForSelector('.mk-lfmenu');
    await p.evaluate(() => document.activeElement.blur()); // Tapping a button need not focus it.
    await resize(p, 382, 580);
    await check(p, '.mk-lfmenu', '[data-lf=all]');
    await p.tap('[data-lf=all]');
    await p.tap('[data-fstab]');
    await p.waitForSelector('.mk-row.on', { hidden: true });
    await p.tap('[data-tool=stamp]');
    const [x, y] = await p.$eval('.mk-paper canvas[data-page]', e => {
      const r = e.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + 60];
    });
    await p.touchscreen.tap(x, y);
    await p.waitForSelector('.mk-menu [data-sub=proof]', { timeout: 5000 });
    await p.tap('.mk-menu [data-sub=proof]');
    await p.waitForSelector('.mk-fly [data-mark=sp]', { timeout: 5000 });
    assert.equal(await p.evaluate(() => window.__mark.state().pages[0].marks().length), 0);
    await resize(p, 594, 368);
    await reach(p, '.mk-fly [data-mark=sp]');
    await p.tap('.mk-fly [data-mark=sp]');
    await p.waitForSelector('.mk-menu', { hidden: true });
    assert.equal(await p.evaluate(() => window.__mark.state().pages[0].marks().length), 1);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

// Hold the report module back until a real finger is on More. The final
// gs.openSeen read means the asynchronous file checks have actually finished.
for (const [width, height] of sizes.slice(0, 5)) test('a late opening report cannot take a tap from More at ' + width + '×' + height, async () => {
  const { p, route } = await importedPapers();
  const [chunk] = Object.entries(require('../../../dist/meta.json').outputs)
    .find(([, asset]) => asset.entryPoint === 'next/src/app/mark/report.jsx');
  const report = req => req.url().endsWith('/' + chunk);
  const rect = () => p.$eval('[data-pmore]', e => {
    const r = e.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height];
  });
  const frames = () => p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  try {
    await p.setBypassServiceWorker(true);
    await p.setRequestInterception(true);
    p.on('request', req => { if (!report(req)) req.continue().catch(() => {}); });
    const label = width + '×' + height;
    await resize(p, width, height);
    const waiting = p.waitForRequest(report);
    await h.open(p, route);
    const request = await waiting;
    await p.waitForSelector(width < 880 ? ':root[data-mkfs=compact] [data-pmore]' : '.mk-row.on', { visible: true });
    await p.waitForFunction(() => window.__mark?.ready && window.__mark.read && document.querySelector('[data-pmore]'));
    await p.evaluate(async () => {
      await document.fonts.ready;
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        const value = get.apply(this, arguments);
        if (key === 'gs.openSeen') { window.reportRead = true; Storage.prototype.getItem = get; }
        return value;
      };
    });
    await frames();
    const before = await rect();
    const down = () => p.touchscreen.touchStart(before[0] + before[2] / 2, before[1] + before[3] / 2);
    await down();
    await request.continue();
    await p.waitForFunction(() => window.reportRead);
    await frames();
    assert.deepEqual(await rect(), before, label + ' during the press');
    assert.equal(await p.$('.mk-opened'), null, label + ' waiting for release');
    await p.touchscreen.touchEnd();
    await p.waitForSelector('[data-pmore][aria-expanded=true]');
    await p.waitForSelector('.mk-opened[role=status]', { visible: true });
    assert.equal(await p.$$eval('.mk-opened', boxes => boxes.length), 1, label);
    assert.deepEqual(await rect(), before, label + ' after the report arrives');

    // Use the existing proof entry point to make a real saving notification
    // in this throwaway profile, without reaching Drive or tapping away.
    const menu = await p.waitForSelector('.pop[role=menu]');
    assert.ok(await p.evaluate(async () => {
      await import('/next/dist/proof.js');
      const s = window.__next.saving(), before = s.google().auto;
      s.setAuto(!before);
      return s.google().auto !== before;
    }));
    await frames();
    assert.ok(await menu.evaluate(el => el.isConnected), label + ' same menu after saving');
    await p.keyboard.press('Escape');
    await p.waitForSelector('.pop[role=menu]', { hidden: true });

    // Even a separate dismissal must not move the button during another tap.
    await down();
    await p.$eval('[data-repx]', b => b.click());
    await frames();
    assert.ok(await p.$('.mk-opened'), label + ' still visible');
    assert.deepEqual(await rect(), before, label + ' during dismissal');
    await p.touchscreen.touchEnd();
    await p.waitForSelector('[data-pmore][aria-expanded=true]');
    await p.waitForSelector('.mk-opened', { hidden: true });
    assert.deepEqual(await rect(), before, label + ' after dismissal');
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('compact marking leaves room to read and score while the opening report is visible', async () => {
  const p = await paper(true), failures = [];
  try {
    for (const [w, ...heights] of sizes) for (const height of heights) {
      await resize(p, w, height);
      await check(p, '[data-rep]', '[data-repx]', '[data-setupopen]', '[data-next]', '[data-next-plain]', '[data-tool="pen"]',
        w < 640 && height <= 640 ? '.mk-view' : '[data-zoom0]', w < 880 ? '[data-fstab]' : '.mk-row.on');
      const [paperHeight, scoreHeight] = await p.evaluate(() =>
        ['.mk-paper', '.mk-sbody'].map(s => document.querySelector(s).clientHeight));
      if (paperHeight < 215 || scoreHeight < 165) failures.push({ w, height, paperHeight, scoreHeight });
      if (w === 594 || w === 360 || w === 382 || w === 385) {
        const inside = await p.$eval('.mk-opened', e => !!e.closest('.mk-sbody'));
        assert.equal(inside, w !== 594 && height === heights[0], 'report placement at ' + w + '×' + height);
      }
    }
    assert.deepEqual(failures, [], 'the paper needs 215 px and scoring needs 165 px with the report open');
    await resize(p, 382, 580);
    await resize(p, 594, 368);
    await check(p, '.markscreen > .mk-opened [data-rep]', '[data-repx]');
    await resize(p, 360, 520);
    await p.tap('[aria-label="Fold away the score panel"]');
    await p.waitForSelector('.markscreen.nor > .mk-opened');
    await check(p, '[data-rep]', '[data-repx]', '[data-rtab]');
    await p.tap('[data-rtab]');
    await p.waitForSelector('.mk-sbody .mk-opened');
    await p.tap('[data-rep]');
    await p.waitForSelector('dialog[open] #openRepBox');
    await p.keyboard.press('Escape');
    await p.waitForSelector('dialog[open]', { hidden: true });
    await resize(p, 594, 368);
    await resize(p, 382, 580);
    assert.equal(await p.$('.mk-opened'), null, 'reading the list clears the notice through another fold');
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('compact marking keeps the student, paper position and open rubric draft across live folds', async () => {
  const p = await paper();
  try {
    for (const [w, ...heights] of sizes) for (const height of heights) {
      await resize(p, w, height);
      assert.equal(await p.$('.mk-opened'), null, 'the dismissed report stays closed');
      const cover = w < 640 && height <= 640;
      await check(p, '[data-setupopen]', '[data-next]', '[data-next-plain]', cover ? '.mk-view' : '[data-zoom0]', '[data-tool="pen"]',
        w < 880 ? '[data-fstab]' : '.mk-row.on');
      assert.ok(await p.$eval('.mk-paper', e => e.clientHeight >= 215));
      assert.ok(await p.$eval('.mk-sbody', e => e.clientHeight >= 165));
      assert.ok(await p.$eval('[data-tool="pen"]', b => b.offsetHeight >= 40));
      assert.ok(await p.$$eval('.mk-paper .rchip', bars => bars.length && bars.every(b =>
        b.getBoundingClientRect().top >= b.closest('.pg').querySelector('canvas').getBoundingClientRect().bottom)));
      if (cover && height === heights[0]) {
        await p.tap('.mk-view');
        await check(p, '[data-zoom0]');
        await p.tap('.mk-view');
      }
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
      area.scrollTop += c.getBoundingClientRect().top - area.getBoundingClientRect().top + c.clientHeight * 0.68;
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
      if (w === 669) assert.ok(Math.abs(got.position - 0.68) < 0.02 || (got.end && got.position <= 0.68), JSON.stringify(got));
      else assert.ok(Math.abs(got.position - 0.68) < 0.02, w + ' moved to ' + got.position);
      assert.equal(got.current, 0); assert.ok(got.same && got.focus);
      assert.equal(got.draft, 'Draft criterion');
      await check(p, '[data-susave]');
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
