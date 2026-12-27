// Real viewport resizes of one running document. All papers and work are synthetic.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness');
const { open, burst, sequence, resize, sleep, instrument } = require('./folds');
const { frames, point, keyboard } = require('./mark-touch');
const h = harness(before, after);
const capture = (page, name) => process.env.GS_FOLD_SHOTS
  ? page.screenshot({ path: process.env.GS_FOLD_SHOTS + '/' + name + '.png' }) : null;
async function visit(kind, check, probe = instrument) {
  const ctx = await h.browser.createBrowserContext(), p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(String(e)));
  p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url)) errors.push(m.text()); });
  try {
    await open(h, p, kind, probe);
    assert.deepEqual(errors, []);
    await check(p, errors);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
}
const shown = (p, i) => p.waitForFunction(i => {
  const pg = __mark.state().pages[i];
  return pg?.bmp?.width && pg.canvas.width && !pg._task;
}, { timeout: 5000 }, i);
const saved = p => p.waitForFunction(() => document.querySelector('.mk-save')?.dataset.save === 'saved');
const pick = async (p, i) => {
  await p.$eval('.mk-row[data-st="' + i + '"]', b => b.click());
  await p.waitForFunction(i => __mark.ready && __mark.state().cur === i, {}, i);
  await shown(p, 0);
};
test('a long paper keeps full detail on screen, releases distant pages and bounds the live peak', () => visit('20', async p => {
  await p.evaluate(() => { window.first = __mark.state().pages[0]; window.old = first.bmp; foldStats(); });
  await burst(p, sequence[0], sequence[1]);
  await sleep(400);
  const peak = await p.evaluate(() => foldStats());
  assert.ok(peak.peakPixels <= 24_000_000, JSON.stringify(peak));
  assert.ok(Math.abs(peak.paper[0] - 3 * peak.paper[2]) <= 2, 'full DPR for normal portrait');
  assert.deepEqual(await p.evaluate(() => [old.width, old.height]), [0, 0]);
  // A mouse press on the margin that ends elsewhere isn't an active stroke.
  // It mustn't keep this page in memory as the reader scrolls away.
  await p.tap('.mk-tools [data-tool=pen]');
  const margin = await p.evaluate(() => {
    const r = first.canvas.getBoundingClientRect();
    return { x: r.left + r.width * .94, y: r.top + r.height * .25 };
  });
  await p.mouse.move(margin.x, margin.y); await p.mouse.down();
  await p.mouse.move(1, 1); await p.mouse.up();
  await p.evaluate(() => __mark.state().pages[16].canvas.scrollIntoView({ block: 'center' }));
  await shown(p, 16);
  assert.deepEqual(await p.evaluate(() => [first.canvas.width, first.canvas.height, !!first.bmp]), [0, 0, false]);
  await p.evaluate(() => { window.previous = __mark.state().pages[16].bmp; });
  await pick(p, 1);
  assert.deepEqual(await p.evaluate(() => [previous.width, previous.height]), [0, 0]);
  await pick(p, 0);
  assert.equal(await p.evaluate(() => __mark.state().pages[0].marks()[0].t), 'pen');
}));
async function hideNames(p) {
  // The sample roster also has students with no paper. Use a known order so
  // the two submitted papers are always first when names are hidden.
  await p.evaluate(() => {
    const { batch } = __mark.state();
    batch.anon = { on: false, order: batch.students.map(s => s.key) };
  });
  await p.$eval('[data-anonsw]', b => b.click());
  await p.waitForSelector('[data-hnstart]');
  await p.$eval('[data-hnstart]', b => b.click());
  // Starting can open the paper a second time a moment later, so wait for saving to finish and for the last opening.
  await p.waitForFunction(() => __mark.state().pages[0]?.covers && __mark.state().pages[0].bmp, { timeout: 5000 });
  await saved(p);
  await p.waitForFunction(() => __mark.ready && __mark.state().pages[0]?.covers && __mark.state().pages[0].bmp, { timeout: 5000 });
}
test('a cached anonymous paper paints the current covers before it comes back into view', () => visit('8', async p => {
  await hideNames(p);
  const key = await p.evaluate(() => __mark.state().pages[0].file.path + '|0');
  await pick(p, 1);
  // Check the covers can put a new box in the same place on every paper,
  // including the previous student's cached pages.
  await p.evaluate(key => { __mark.state().batch.share.boxes[key] = [[.6, .6, .1, .1]]; }, key);
  await pick(p, 0);
  const color = await p.evaluate(() => {
    const { canvas, W, side } = __mark.state().pages[0];
    return canvas.getContext('2d').getImageData(canvas.width * .65 * W / (W + side), canvas.height * .65, 1, 1).data[0];
  });
  assert.ok(color < 32, 'the new cover is opaque on the returning page');
}));

test('a late name lookup cannot put the first student’s covers on the second paper', t => visit('owners', async p => {
  await hideNames(p);
  await saved(p);
  await p.evaluate(() => {
    const { pages, batch } = __mark.state(), page = pages[0].page, read = page.getTextContent;
    window.pendingSheet = pages[0];
    page.getTextContent = function (...args) {
      page.getTextContent = read;
      return new Promise(resolve => { window.finishLookup = () => resolve(read.apply(this, args)); });
    };
    localStorage.setItem('gs.nameFind', 'true');
    dispatchEvent(new StorageEvent('storage', { key: 'gs.nameFind' }));
    // With names hidden a page's marker is the paper's number and the file's place, never its path.
    const ids = batch.students.slice(0, 2).map(st => 'p' + (batch.anon.order.indexOf(st.key) + 1) + '-file-1|0');
    const samples = [], draw = CanvasRenderingContext2D.prototype.drawImage;
    const sample = c => {
      const i = ids.indexOf(c?.dataset?.page);
      if (i < 0 || !c.isConnected || !c.height) return;
      const k = c.height / 792, ctx = c.getContext('2d');
      // Only count real content. A cleared canvas or placeholder is safe.
      const ink = ctx.getImageData(60 * k, 109 * k, 50 * k, 14 * k).data;
      if (!ink.some((v, j) => !(j % 4) && v < 150)) return;
      const row = [i, ...[64, 706].map(y => ctx.getImageData(58 * k, y * k, 1, 1).data[0])];
      if (String(row) !== String(samples.at(-1))) samples.push(row);
    };
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      draw.apply(this, args);
      if (this.canvas.dataset?.page) queueMicrotask(() => sample(this.canvas));
    };
    const tick = () => { document.querySelectorAll('.pg canvas').forEach(sample); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    window.lookupSamples = samples;
  });
  await p.waitForFunction(() => window.finishLookup && pendingSheet.painting, { timeout: 5000 });
  await pick(p, 1);
  await p.evaluate(() => finishLookup());
  await p.waitForFunction(() => !pendingSheet.painting, { timeout: 5000 });
  await frames(p);
  await pick(p, 0); await frames(p);
  await pick(p, 1); await frames(p);
  const samples = await p.evaluate(() => lookupSamples);
  t.diagnostic(JSON.stringify(samples));
  assert.deepEqual(samples, [[1, 255, 17], [0, 17, 255], [1, 255, 17]]);
}));

// Observe the very first composite as well as every frame the browser can
// display. A blank placeholder doesn't count as the paper. The blue pen line
// on page one identifies real content without relying on any cache flags.
function watchCovers() {
  const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage;
  const { batch } = __mark.state(), key = 'p' + (batch.anon.order.indexOf(batch.students[0].key) + 1) + '-file-1|0';
  let frame, samples = [];
  function read(canvas) {
    if (!canvas?.isConnected || !canvas.width || canvas.dataset.page !== key) return;
    const s = __mark.state(), pg = s.pages[0];
    if (!s.batch.anon?.on || s.cur || pg?.canvas !== canvas) return;
    const ctx = canvas.getContext('2d'), k = canvas.width / (pg.W + pg.side);
    const data = ctx.getImageData(72 * k, 120 * k, 110 * k, 16 * k).data;
    let ink = false;
    for (let i = 0; i < data.length; i += 4) if (data[i + 2] - data[i] > 50) { ink = true; break; }
    if (!ink) return;
    const colors = [.65, .80].map(x => ctx.getImageData(x * pg.W * k, .15 * canvas.height, 1, 1).data[0]);
    if (samples.at(-1)?.join() !== colors.join()) samples.push(colors);
  }
  proto.drawImage = function (...args) {
    draw.apply(this, args);
    // draw() paints the PDF, covers and ink synchronously, in that order.
    if (this.canvas.dataset?.page === key) queueMicrotask(() => read(this.canvas));
  };
  function tick() { read(__mark.state().pages[0]?.canvas); frame = requestAnimationFrame(tick); }
  frame = requestAnimationFrame(tick);
  window.coverPixels = stop => {
    if (stop) { cancelAnimationFrame(frame); proto.drawImage = draw; }
    return samples.splice(0);
  };
}

test('a class-wide cover, a moved cover and a removed cover are right from the first frame, including across a fold', t => visit('2', async p => {
  await hideNames(p);
  const observed = [], preview = '[data-cc] canvas[data-ccpage="0"]';
  const click = sel => p.$eval(sel, b => b.click());
  const picture = async () => {
    await p.waitForSelector(preview);
    const c = await p.$(preview);
    await c.evaluate(el => { window.oldCover = el; });
    return c.boundingBox();
  };
  const changed = () => p.waitForFunction(sel => !oldCover.isConnected && document.querySelector(sel)?.width, { timeout: 6000 }, preview);
  for (const action of ['add', 'move', 'remove']) {
    // Leave the first paper in the cache. Reopen Check the covers while the
    // second paper is selected, then return to anonymous marking.
    await pick(p, 1);
    const id = await p.evaluate(() => __mark.state().pages[0]._id);
    await click('[data-anonsw]');
    await p.waitForFunction(id => __mark.ready && __mark.state().pages[0]?._id !== id && __mark.state().pages[0]?.bmp, { timeout: 5000 }, id);
    await click('[data-anonsw]');
    await p.waitForSelector('[data-hncheck]');
    await click('[data-hncheck]');
    await picture();
    const paper = '[data-ccgo="' + (action === 'add' ? 1 : 0) + '"]';
    if (!await p.$(paper + '[aria-current]')) { await click(paper); await changed(); }
    if (action !== 'add') {
      const r = await picture();
      await p.mouse.click(r.x + (action === 'move' ? .65 : .80) * r.width, r.y + .15 * r.height);
      await changed();
    }
    if (action !== 'remove') {
      const r = await picture(), x = action === 'add' ? .65 : .80;
      await p.mouse.move(r.x + (x - .05) * r.width, r.y + .10 * r.height); await p.mouse.down();
      await p.mouse.move(r.x + (x + .05) * r.width, r.y + .20 * r.height, { steps: 3 }); await p.mouse.up();
      await changed();
      if (action === 'add') {
        await picture(); await click('[data-ccevery]'); await changed();
      }
    }
    const boxes = await p.evaluate(() => {
      const { students, share } = __mark.state().batch;
      return students.slice(0, 2).map(s => (share.boxes[s.files[0].path + '|0'] || []).map(box => Math.round(100 * (box[0] + box[2] / 2))));
    });
    assert.deepEqual(boxes, [action === 'remove' ? [] : [action === 'add' ? 65 : 80], [65]], action + ' stored');
    await p.keyboard.press('Escape');
    await p.waitForSelector('[data-hnstart]');
    await p.evaluate(watchCovers);
    await click('[data-hnstart]');
    await p.waitForFunction(() => __mark.ready && __mark.state().cur === 0 && __mark.state().pages[0]?.bmp);
    await frames(p);
    const shown = await p.evaluate(() => coverPixels());
    await capture(p, 'anonymous-' + action);
    const from = action === 'move' ? 1 : 0;
    await burst(p, sequence[from], sequence[1 - from]); await sleep(350);
    observed.push({ action, shown, folded: await p.evaluate(() => coverPixels(true)) });
  }
  t.diagnostic(JSON.stringify(observed));
  for (const { action, shown, folded } of observed) {
    const expected = [action === 'add' ? 17 : 255, action === 'move' ? 17 : 255];
    assert.deepEqual(shown, [expected], action + ' from the first painted frame');
    assert.deepEqual(folded, [expected], action + ' through the fold');
  }
}));

const button = (p, sel) => p.$eval(sel, b => b.click());
async function menu(p, sel, label) {
  await p.waitForSelector(sel);
  await button(p, sel);
  await p.waitForSelector('.pop [role^=menuitem]');
  await p.$$eval('.pop [role^=menuitem]', (items, label) => items.find(b => b.textContent.includes(label)).click(), label);
}
async function manualCover(p, scan = false) {
  await p.evaluate(scan => {
    const { batch, pages } = __mark.state(), f = pages[0].file;
    batch.share = { codes: {}, boxes: { [f.path + '|0']: [[.6, .1, .1, .1]] } };
    if (scan) f.sc = { 0: { skew: 1 } };
  }, scan);
  await hideNames(p);
}

test('straightening and undo during a fold cannot redraw a name while the covers are unknown', () => visit('2', async p => {
  await manualCover(p, true);
  await p.waitForSelector('[data-sc=skew]');
  await p.evaluate(watchCovers);
  for (let i = 0; i < 2; i++) {
    // Execute the scan action in the first frame at the new scale, inside
    // the settle timer. The pen tool then requests an immediate redrawAll.
    await p.evaluate(selector => {
      const pg = __mark.state().pages[0], old = pg.bmp, s = pg.s;
      window.afterAction = null;
      const frame = () => {
        if (s === pg.s) return requestAnimationFrame(frame);
        document.querySelector(selector).click();
        document.querySelector('.mk-tools [data-tool=pen]').click();
        window.afterAction = [old.width, old.height, !!pg.bmp, !!pg.covers];
      };
      requestAnimationFrame(frame);
    }, i ? '[data-undo]' : '[data-sc=skew]');
    await resize(p, sequence[1 - i]);
    await p.waitForFunction(() => window.afterAction, { timeout: 4000 });
    await shown(p, 0);
    await frames(p);
    assert.deepEqual(await p.evaluate(() => afterAction), [0, 0, false, false]);
    assert.deepEqual(await p.evaluate(stop => coverPixels(stop), !!i), [[17, 255]]);
  }
}));

for (const source of ['Share', 'Use as an example']) {
  test(source + ' updates the open anonymous paper from the first frame on add and removal', () => visit('2', async p => {
    await hideNames(p);
    const share = source === 'Share';
    const sel = share ? '[data-cc] canvas[data-ccpage="0"]' : '[data-espg="0"] canvas';
    for (const remove of [false, true]) {
      if (share) {
        await menu(p, '[data-setupopen]', 'Share with');
        await p.waitForSelector('dialog[open] [data-check]:not([disabled])', { timeout: 7000 });
        await button(p, 'dialog[open] [data-check]');
      } else await menu(p, '[data-fmenu]', source);
      await p.waitForSelector(sel, { timeout: 7000 });
      if (share) assert.ok(await p.evaluate(() => __mark.state().pages.every(pg => !pg.canvas.width && !pg.bmp)));
      const rect = await p.$eval(sel, c => {
        window.oldPreview = c;
        return c.getBoundingClientRect().toJSON();
      });
      if (remove) await p.mouse.click(rect.x + .65 * rect.width, rect.y + .15 * rect.height);
      else {
        await p.mouse.move(rect.x + .60 * rect.width, rect.y + .10 * rect.height);
        await p.mouse.down();
        await p.mouse.move(rect.x + .70 * rect.width, rect.y + .20 * rect.height, { steps: 3 });
        await p.mouse.up();
      }
      await p.waitForFunction(s => !oldPreview.isConnected && document.querySelector(s)?.width, { timeout: 5000 }, sel);
      assert.equal(await p.evaluate(() => {
        const { batch, pages } = __mark.state();
        return batch.share.boxes[pages[0].file.path + '|0']?.length || 0;
      }), remove ? 0 : 1);
      if (share) {
        await p.keyboard.press('Escape');
        await p.waitForSelector('dialog[open] [data-share]');
      }
      await p.evaluate(watchCovers);
      // Close the returned Share sheet with its own Close button. Two Escapes
      // in quick succession needn't cancel two different native dialogs.
      if (share) await button(p, 'dialog[open]:has([data-share]) > header button');
      else await p.keyboard.press('Escape');
      await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 5000 });
      await shown(p, 0); await frames(p);
      const expected = [[remove ? 255 : 17, 255]];
      assert.deepEqual(await p.evaluate(() => coverPixels()), expected);
      const i = remove ? 1 : 0;
      await burst(p, sequence[i], sequence[1 - i]); await sleep(350);
      assert.deepEqual(await p.evaluate(() => coverPixels(true)), expected);
    }
  }));
}

test('Arrange keeps both cached thumbnails and the big picture hidden with Hide names on', () => visit('2', async p => {
  await p.waitForSelector('[data-arrange]');
  await button(p, '[data-arrange]');
  await p.waitForSelector('.mk-arr [data-apg] img');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('.mk-arr'));
  await hideNames(p);
  await button(p, '[data-arrange]');
  await p.waitForSelector('.mk-arr [data-apg] .ph');
  await p.$eval('.mk-arr [data-apg]', b => b.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await sleep(300);
  assert.equal(await p.$('.mk-arr [data-apg] img, .arr-big img'), null);
}));

// Keep intentional failures visible to Chrome and distinguish console.error
// from an accidental unhandled rejection or a broken component tree.
function observeFailures() {
  window.rejected = [];
  addEventListener('unhandledrejection', e => rejected.push(String(e.reason)));
  const log = console.error;
  console.error = (...args) => log(...args.map(String));
}
for (const source of ['PDF render', 'cover lookup']) {
  test('a failed ' + source + ' leaves only that page blank, logs the error and keeps names hidden', () => visit('2', async (p, errors) => {
    await manualCover(p);
    await saved(p);
    await p.evaluate(observeFailures);
    await p.evaluate(watchCovers);
    await p.evaluate(source => {
      const { page } = __mark.state().pages[0];
      const key = source === 'PDF render' ? 'render' : 'getTextContent', original = page[key];
      window.attempts = 0;
      window.restorePage = () => { page[key] = original; };
      page[key] = () => {
        attempts++;
        const promise = new Promise((_, reject) => setTimeout(() => reject(new Error('intentional page fault')), 120));
        return key === 'render' ? { promise, cancel() {} } : promise;
      };
      localStorage.setItem('gs.nameFind', 'true');
      dispatchEvent(new StorageEvent('storage', { key: 'gs.nameFind' }));
    }, source);
    const status = await p.waitForSelector('.pg [role=status]', { timeout: 5000 });
    await sleep(5000); // Neither the status update nor releasing the canvas should start a retry.
    assert.equal(await p.evaluate(() => attempts), 1);
    assert.equal(errors.length, 1);
    assert.ok((await p.evaluate(() => coverPixels())).every(([a]) => a === 17));
    const r = await (await p.$('.mk-paper')).boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    for (const deltaY of [1600, -1600]) {
      const before = await p.evaluate(() => attempts);
      await p.mouse.wheel({ deltaY });
      await p.waitForFunction(n => attempts > n && !__mark.state().pages[0].wanted, { timeout: 5000 }, before);
      if (deltaY > 0) await shown(p, 1);
      await frames(p);
      // Reusing the same line means no flash of an empty sheet during a retry.
      assert.ok(await status.evaluate(el => el.isConnected));
    }
    assert.deepEqual(await p.evaluate(() => {
      const pg = __mark.state().pages[0];
      return [!!pg.bmp, !!pg.target, !!pg._task, pg.canvas.width, pg.canvas.height, rejected, coverPixels()];
    }), [false, false, false, 0, 0, [], []]);
    assert.equal(errors.length, await p.evaluate(() => attempts));
    assert.ok(errors.every(s => s.includes('intentional page fault')), JSON.stringify(errors));
    await p.evaluate(() => restorePage());
    errors.length = 0;
    await resize(p, sequence[1]);
    await shown(p, 0);
    await frames(p);
    assert.deepEqual(await p.evaluate(() => coverPixels(true)), [[17, 255]]);
    assert.equal(await p.$('.pg [role=status]'), null);
    assert.equal(await p.$('body > main[role=alert]'), null);
  }));
}

test('a copied area keeps its current name cover when the paper moves during the copy', { timeout: 45000 }, () => visit('8', async p => {
  await burst(p, sequence[0], sequence[1]); await sleep(350);
  await hideNames(p);
  await p.$eval('[data-snip]', b => b.click());
  await p.waitForSelector('[data-snipmk]');
  const pt = await p.evaluate(() => {
    const { pages, batch } = __mark.state(), pg = pages[0], c = pg.canvas, next = pages[1].canvas;
    batch.share.boxes[pg.file.path + '|0'] = [[.6, .1, .1, .1]];
    const paper = c.closest('.mk-paper'), r = c.getBoundingClientRect(), ctx = c.getContext('2d');
    const x = Math.round(r.left + .65 * r.width * pg.W / (pg.W + pg.side)), y = Math.round(r.top + .15 * r.height);
    // A sentinel only on the display, where the new cover belongs.
    ctx.save(); ctx.resetTransform(); ctx.fillStyle = '#1ed597';
    ctx.fillRect((x - r.left) * c.width / r.width - 16, (y - r.top) * c.height / r.height - 16, 32, 32); ctx.restore();
    Object.defineProperty(navigator.clipboard, 'write', { value: items => {
      // Clipboard permission belongs to the gesture. The actual screenshot
      // can take much longer to finish, especially with CPU throttling.
      window.copiedPng = items[0].getType('image/png');
      return copiedPng.then(() => {});
    } });
    addEventListener('pointerup', () => { window.submitted = !!window.copiedPng; }, { once: true });
    // The screenshot helper has just cloned the page. Move the space
    // between pages under the selection before the output is composited.
    const observer = new MutationObserver(() => {
      if (!document.querySelector('iframe.html2canvas-container')) return;
      observer.disconnect();
      paper.scrollTop += (c.getBoundingClientRect().bottom + next.getBoundingClientRect().top) / 2 - y;
      window.overGap = c.getBoundingClientRect().bottom < y && next.getBoundingClientRect().top > y;
    });
    observer.observe(document.body, { childList: true });
    return { x, y };
  });
  await p.mouse.move(pt.x - 19, pt.y - 19); await p.mouse.down();
  await p.mouse.move(pt.x + 19, pt.y + 19, { steps: 4 }); await p.mouse.up();
  assert.ok(await p.evaluate(() => window.submitted), 'pointer-up submitted a PNG to the clipboard');
  const pixel = await p.evaluate(async () => {
    const image = await createImageBitmap(await copiedPng);
    const cx = new OffscreenCanvas(image.width, image.height).getContext('2d');
    cx.drawImage(image, 0, 0);
    image.close();
    return [...cx.getImageData(cx.canvas.width / 2, cx.canvas.height / 2, 1, 1).data];
  });
  assert.ok(await p.evaluate(() => window.overGap));
  assert.deepEqual(pixel, [17, 17, 17, 255]);
}));

test('lighting, overlapping highlights, text and links survive paging out', () => visit('layers', async p => {
  await p.waitForSelector('[data-pdflink="https://example.com/lesson"]', { timeout: 4000 });
  const before = await p.evaluate(() => {
    const pages = __mark.state().pages;
    window.adjusted = pages[0].adj;
    return [!!adjusted, !!pages[19].bmp, pages[19].tl?.length, pages[0].canvas.toDataURL()];
  });
  assert.ok(before[0] && !before[1] && before[2] > 0);
  await p.evaluate(() => __mark.state().pages[19].canvas.scrollIntoView({ block: 'center' }));
  await shown(p, 19);
  assert.deepEqual(await p.evaluate(() => [adjusted.width, adjusted.height]), [0, 0]);
  await p.waitForSelector('[data-pdflink="https://example.com/lesson"]', { visible: true, timeout: 2000 });
  await p.$eval('.mk-paper', el => { el.scrollTop = 0; });
  await shown(p, 0);
  assert.ok(await p.evaluate(data => __mark.state().pages[0].canvas.toDataURL() === data, before[3]), 'the same pixels on return');
  const stats = await p.evaluate(() => foldStats());
  assert.ok(stats.peakPixels <= 24_000_000 && stats.peakTasks <= 2, JSON.stringify(stats));
}));
test('a burst sharpens at its settled size once and frees cancelled render targets', () => visit('2', async p => {
  await p.evaluate(() => {
    const pg = __mark.state().pages[0], render = pg.page.render.bind(pg.page);
    window.changes = [];
    pg.page.render = options => { changes.push(options.canvasContext.canvas.width); return render(options); };
  });
  await burst(p, sequence[0], sequence[1]);
  await sleep(400);
  const renders = await p.evaluate(() => changes.length);
  await p.evaluate(() => {
    const pg = __mark.state().pages[0], render = pg.page.render;
    pg.page.render = args => {
      pg.page.render = render; window.target = args.canvasContext.canvas;
      let reject;
      const promise = new Promise((_, no) => { reject = no; });
      return { promise, cancel() { window.stopped = true; reject(new DOMException('cancel', 'RenderingCancelledException')); } };
    };
  });
  await resize(p, sequence[0]);
  await p.waitForFunction(() => window.target?.width, { timeout: 4000 });
  await resize(p, sequence[1]);
  await sleep(350);
  const result = await p.evaluate(() => [!!window.stopped, target.width, target.height, !!__mark.state().pages[0]._task]);
  assert.deepEqual([renders, ...result], [1, true, 0, 0, false], 'one redraw, then cancellation frees the target even when the previous size returns');
}));

test('Quick mark frees each answer crop as soon as the JPEG is ready', () => visit('quick', async p => {
  // toBlob starts before the JPEG is ready. The first image can be complete
  // while the second answer still has no image element to check.
  await p.waitForFunction(() => {
    const images = [...document.querySelectorAll('[data-qm] .qmc img')];
    return crops.length >= 2 && images.length >= 2 && images.every(i => i.naturalWidth);
  });
  assert.deepEqual(await p.evaluate(() => crops.filter(c => c.width || c.height).map(c => [c.width, c.height])), []);
}, () => {
  window.crops = [];
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, type, quality) {
    if (type === 'image/jpeg' && quality === .86) crops.push(this);
    return toBlob.call(this, cb, type, quality);
  };
}));

for (const kind of ['boxes', 'covers']) {
  test(kind + ' shows distant pages on demand and releases previews on close', () => visit(kind, async p => {
    const boxes = kind === 'boxes', host = boxes ? '[data-qbpages]' : '.cc-body';
    await p.waitForFunction(sel => {
      const pages = document.querySelector(sel);
      return pages?.children.length === 20 && pages.scrollHeight > 3000;
    }, { timeout: 8000 }, host);
    const end = boxes ? '[data-qbpg="19"] canvas' : 'canvas[data-ccpage="19"]';
    const start = await p.evaluate(() => foldStats());
    assert.ok(start.peakPixels <= 24_000_000, JSON.stringify(start));
    await p.$eval(host, e => {
      window.oldPreview = e.querySelector('canvas');
      const proto = Object.getPrototypeOf(__mark.state().pages[0].page), render = proto.render;
      proto.render = function (args) {
        if (this.pageNumber !== 10) return render.call(this, args);
        proto.render = render;
        window.paused = args.canvasContext.canvas;
        let reject;
        const promise = new Promise((_, no) => { reject = no; });
        return { promise, cancel() { window.cancelled = true; reject(new DOMException('cancel', 'RenderingCancelledException')); } };
      };
      e.children[9].scrollIntoView({ block: 'center' });
    });
    await p.waitForFunction(() => window.paused?.width, { timeout: 4000 });
    await p.$eval(host, e => { e.scrollTop = e.scrollHeight; });
    await p.waitForFunction(() => window.cancelled, { timeout: 2000 });
    assert.deepEqual(await p.evaluate(() => [paused.width, paused.height]), [0, 0]);
    await p.waitForFunction(sel => document.querySelector(sel)?.width > 0, { timeout: 8000 }, end);
    assert.deepEqual(await p.evaluate(() => [oldPreview.width, oldPreview.height]), [0, 0]);
    await p.$eval(end, c => { window.lastPreview = c; });
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !lastPreview.isConnected, { timeout: 4000 });
    assert.deepEqual(await p.evaluate(() => [lastPreview.width, lastPreview.height]), [0, 0]);
  }));
}

test('a failed cover preview can be skipped without approving an unseen page', () => visit('2', async (p, errors) => {
  await button(p, '[data-anonsw]');
  await p.waitForFunction(() => /checked/.test(document.querySelector('[data-hncount]')?.textContent || ''));
  await p.evaluate(observeFailures);
  await p.evaluate(() => {
    const proto = Object.getPrototypeOf(__mark.state().pages[0].page), render = proto.render;
    proto.render = function (args) {
      proto.render = render;
      return { promise: Promise.reject(new Error('intentional preview fault')), cancel() {} };
    };
  });
  await button(p, '[data-hncheck]');
  await p.waitForSelector('.cc-bad', { timeout: 5000 });
  assert.match(await p.$eval('[data-ccnext]', b => b.textContent), /Skip this paper/);
  await button(p, '[data-ccnext]');
  await p.waitForSelector('[data-ccgo="1"][aria-current]');
  await p.waitForSelector('canvas[data-ccpage="0"]');
  assert.match(await p.$eval('[data-ccnext]', b => b.textContent), /Covers look right/);
  assert.deepEqual(await p.evaluate(() => Object.keys(__mark.state().batch.share.checked || {})), []);
  assert.deepEqual(await p.evaluate(() => rejected), []);
  assert.ok(errors.length && errors.every(s => s.includes('intentional preview fault')), JSON.stringify(errors));
  errors.length = 0;
}));

for (const kind of ['covers', 'sheet']) {
  test(kind + ' keeps a captured drag across a fold and saves finite box coordinates on the original page', () => visit(kind, async p => {
    const sheet = kind === 'sheet', host = sheet ? '.bxpages' : '.cc-body';
    const canvas = sheet ? 'canvas[data-boxpage="0"]' : 'canvas[data-ccpage="0"]';
    const last = sheet ? 'canvas[data-boxpage="19"]' : 'canvas[data-ccpage="19"]';
    if (sheet) {
      await p.evaluate(() => { location.hash += '/grades/sheet'; });
      await p.waitForSelector('[data-each]');
      await button(p, '[data-each]');
    }
    await p.waitForSelector(canvas);
    await p.waitForFunction(sel => document.querySelector(sel).children.length === 20, { timeout: 6000 }, host);
    const start = await p.$eval(canvas, c => {
      window.heldBox = c;
      c.addEventListener('pointerdown', e => { window.heldPointer = e.pointerId; }, { once: true });
      return c.getBoundingClientRect().toJSON();
    });
    await p.mouse.move(start.x + start.width * .3, start.y + start.height * .15);
    await p.mouse.down();
    await p.mouse.move(start.x + start.width * .35, start.y + start.height * .2);
    assert.ok(await p.evaluate(() => heldBox.hasPointerCapture(heldPointer)));
    await burst(p, sequence[0], sequence[1]);
    // Force eviction pressure while the original canvas still has capture.
    await p.$eval(host, el => { el.scrollTop = el.scrollHeight; });
    await p.waitForSelector(last, { timeout: 5000 });
    assert.ok(await p.evaluate(() => heldBox.isConnected && heldBox.width && heldBox.hasPointerCapture(heldPointer)));
    await p.$eval(host, el => { el.scrollTop = 0; });
    await frames(p);
    const end = await p.evaluate(() => heldBox.getBoundingClientRect().toJSON());
    await p.mouse.move(end.x + end.width * .55, end.y + end.height * .28);
    await p.mouse.up();
    const box = await p.evaluate(sheet => {
      const { batch } = __mark.state(), f = batch.students[0].files[0];
      if (!sheet) return batch.share.boxes[f.path + '|0']?.[0];
      return f.hand && f.hand.page === 0 && [f.hand.x, f.hand.y, f.hand.w, f.hand.h];
    }, sheet);
    assert.ok(Array.isArray(box) && box.every(Number.isFinite), JSON.stringify(box));
    for (const [i, value] of [.3, .15, .25, .13].entries()) assert.ok(Math.abs(value - box[i]) < .015, JSON.stringify(box));
    assert.ok(await p.evaluate(() => foldStats().peakPixels <= 24_000_000));
  }));
}

test('a PDF reading remains usable without ResizeObserver', () => visit('reading', async p => {
  const first = '.rd-pages canvas';
  const width = await p.$eval(first, c => c.getBoundingClientRect().width);
  await resize(p, sequence[1]);
  await p.waitForFunction(old => {
    const c = document.querySelector('.rd-pages canvas');
    return c?.width && c.getBoundingClientRect().width !== old;
  }, { timeout: 4500 }, width);
  await button(p, '[data-rz="+"]');
  await p.waitForFunction(() => document.querySelector('[data-rz="1"]').textContent === '125%' && document.querySelector('.rd-pages canvas').width);
}, () => { delete window.ResizeObserver; }));

test('a long attached reading draws only nearby pages and a closed card gives back its pixels', () => visit('reading', async p => {
  const last = '.rd-pages canvas:last-child';
  await p.waitForFunction(() => document.querySelectorAll('.rd-pages canvas').length === 20);
  await p.$eval('.rd-scroll', el => { window.start = el.querySelector('canvas'); el.scrollTop = el.scrollHeight; });
  await p.waitForFunction(sel => document.querySelector(sel).width > 0, { timeout: 4000 }, last);
  assert.deepEqual(await p.evaluate(() => [start.width, start.height]), [0, 0]);
  await p.$eval('[data-rdcard] [data-rz="+"]', b => b.click());
  await p.waitForFunction(sel => document.querySelector(sel).width > 0, { timeout: 4000 }, last);
  const peak = await p.evaluate(() => foldStats().peakPixels);
  assert.ok(peak <= 24_000_000, peak);
  await p.$eval('[data-rdcard] summary', e => e.click());
  await p.waitForFunction(() => [...document.querySelectorAll('.rd-pages canvas')].every(c => !c.width && !c.height), { timeout: 4000 });
  await shown(p, 0);
}));

test('an example releases distant previews and still saves every page at full resolution', () => visit('example', async p => {
  await burst(p, sequence[0], sequence[1]);
  await p.waitForSelector('[data-fmenu]');
  await p.$eval('[data-fmenu]', b => b.click());
  await p.waitForSelector('.pop [role^=menuitem]');
  await p.$$eval('.pop [role^=menuitem]', items => items.find(b => b.textContent.includes('Use as an example')).click());
  await p.waitForSelector('[data-espg="0"] canvas', { timeout: 5000 });
  await p.waitForFunction(() => document.querySelector('[data-esnames] b'), { timeout: 10000 });
  assert.match(await p.$eval('[data-esnames] b', b => b.textContent), /[1-9]/, 'the unseen last page contributes a cover');
  assert.equal(await p.$('[data-espg="19"] canvas'), null);
  await p.$eval('.espv', el => { window.firstPreview = el.querySelector('canvas'); el.scrollTop = el.scrollHeight; });
  await p.waitForSelector('[data-espg="19"] canvas', { timeout: 5000 });
  const peak = await p.evaluate(() => foldStats().peakPixels);
  assert.ok(peak <= 24_000_000, 'peak pixels ' + peak);
  assert.deepEqual(await p.evaluate(() => [firstPreview.width, firstPreview.height]), [0, 0]);
  await p.$eval('[data-espg="19"] canvas', c => { window.lastPreview = c; });
  await p.$eval('[data-essave]', b => b.click());
  await p.waitForSelector('[data-esuse]', { hidden: true, timeout: 15000 });
  // Dialog visibility can change before the component actually unmounts.
  // The preview watcher releases its canvas at unmount.
  await p.waitForFunction(() => !lastPreview.isConnected && !document.querySelector('[data-esuse]'), { timeout: 5000 });
  assert.deepEqual(await p.evaluate(() => [lastPreview.width, lastPreview.height]), [0, 0]);
  const { pages, last } = await p.evaluate(async () => {
    const read = q => new Promise((resolve, reject) => {
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    const db = await read(indexedDB.open('grading-studio-examples'));
    try {
      const [r] = await read(db.transaction('ex').objectStore('ex').getAll());
      const jpg = await read(db.transaction('pix').objectStore('pix').get(r.id + '|19'));
      const img = await createImageBitmap(jpg), ctx = new OffscreenCanvas(1, 1).getContext('2d');
      ctx.drawImage(img, img.width * .2, img.height * .2, 1, 1, 0, 0, 1, 1);
      const last = [img.width, img.height, ctx.getImageData(0, 0, 1, 1).data[0]];
      img.close();
      return { pages: r.pages, last };
    } finally { db.close(); }
  });
  assert.equal(pages.length, 20);
  const h = Math.ceil(792 * (1600 / 612));
  for (const page of pages) assert.deepEqual(page, { w: 1600, h });
  assert.deepEqual(last.slice(0, 2), [1600, h]);
  assert.ok(last[2] < 32, 'cover on the actual saved JPEG');
  await shown(p, 0);
}));

test('Return keeps the print resolution of a marked page after its display pixels are freed', () => visit('20', async p => {
  await p.evaluate(() => __mark.state().pages[19].canvas.scrollIntoView({ block: 'center' }));
  await shown(p, 19);
  assert.equal(await p.evaluate(() => __mark.state().pages[0].canvas.width), 0);
  await p.evaluate(() => { location.hash += '/grades'; });
  await p.waitForFunction(() => __mark.out && document.querySelector('#glTable'));
  const dpi = 300;
  const size = await p.evaluate(async dpi => {
    const bytes = await __mark.out.flattenFirst(0, dpi), pdf = __mark.state().pdfjsLib;
    const doc = await pdf.getDocument({ data: bytes, isEvalSupported: false }).promise;
    try {
      // The marked page follows any feedback pages. Check the image actually
      // embedded in the PDF, independent of the zoom used to view or print it.
      const page = await doc.getPage(doc.numPages - 19), ops = await page.getOperatorList();
      const image = ops.argsArray[ops.fnArray.indexOf(pdf.OPS.paintImageXObject)];
      return image?.slice(1, 3);
    } finally { await doc.destroy(); }
  }, dpi);
  assert.deepEqual(size, [612, 792].map(pt => Math.ceil(pt * (dpi / 72))));
}, null));

test('the Grade sheet reads a score sticker on an undrawn page and can box that page', () => visit('sheet', async p => {
  assert.equal(await p.evaluate(() => __mark.state().pages[19].canvas.width), 0);
  await p.evaluate(() => { location.hash += '/grades/sheet'; });
  await p.waitForFunction(() => /9\.5/.test(document.querySelector('[data-sheet] .gs-tbl .gs-r')?.textContent), { timeout: 7000 });
  await p.$eval('[data-each]', b => b.click());
  await p.waitForSelector('[data-boxpage="0"]');
  // The first picture can finish while the PDF is still supplying sizes for
  // the last few slots. Scroll to the end once it is really page twenty.
  await p.waitForFunction(() => document.querySelector('.bxpages').children.length === 20);
  await p.$eval('.bxpages', el => { window.start = el.querySelector('canvas'); el.scrollTop = el.scrollHeight; });
  await p.waitForSelector('[data-boxpage="19"]', { timeout: 4000 });
  assert.deepEqual(await p.evaluate(() => [start.width, start.height]), [0, 0]);
  const peak = await p.evaluate(() => foldStats().peakPixels);
  assert.ok(peak <= 24_000_000, peak);
}));

test('a render failure focuses one manual reload button and never reloads on its own', () => visit('2', async (p, errors) => {
  const url = p.url(), fail = 'intentional fold failure', control = 'body > main[role=alert] button';
  const id = await p.evaluate(() => __mark.state().batch.id);
  const before = await p.evaluate(key => localStorage.getItem(key), id);
  assert.ok(before && JSON.parse(before).s, 'the saved work used for comparison is present');
  let loads = 0;
  p.on('framenavigated', f => { if (f === p.mainFrame()) loads++; });
  // Throw in the page component's render. Repeat just after a manual reload
  // to prove that a second failure cannot start an automatic reload loop.
  for (let i = 0; i < 2; i++) {
    await p.evaluate(msg => {
      const pg = __mark.state().pages[0], out = pg.out;
      Object.defineProperty(pg, 'out', { configurable: true, get() {
        Object.defineProperty(pg, 'out', { configurable: true, value: out, writable: true });
        throw new Error(msg);
      } });
    }, fail);
    await resize(p, sequence[1 - i]);
    await p.waitForSelector(control, { visible: true, timeout: 2500 });
    await sleep(350);
    if (!i) await capture(p, 'recovery');
    assert.equal(await p.$$eval(control, a => a.length), 1);
    assert.equal(await p.$eval(control, b => b === document.activeElement), true);
    assert.equal(p.url(), url); assert.equal(loads, i);
    assert.ok(errors.length && errors.every(s => s.includes(fail)), JSON.stringify(errors));
    errors.length = 0;
    assert.equal(await p.evaluate(key => localStorage.getItem(key), id), before);
    if (!i) {
      await Promise.all([p.waitForNavigation(), p.tap(control)]);
      await p.waitForFunction(() => window.__mark?.ready && __mark.read);
      await shown(p, 0);
    }
  }
}));

for (const kind of ['cancelled picker', 'event handler error']) {
  test('an unhandled ' + kind + ' leaves the open comment and its draft usable', () => visit('2', async (p, errors) => {
    await p.tap('.mk-tools [data-tool=note]');
    const q = await point(p, .45, 'Essay.pdf|0');
    await p.touchscreen.tap(q.x, q.y);
    const box = '.mk-paper .pop textarea', text = 'A careful reading';
    await p.tap(box); await p.keyboard.sendCharacter(text);
    await p.$eval(box, f => { window.draft = f; });
    // The native picker cannot be driven from headless Chrome. Reject in the
    // document (not DevTools) so this goes through a real unhandledrejection.
    const cancel = kind === 'cancelled picker';
    await p.addScriptTag({ content: cancel ? `
      addEventListener('unhandledrejection', e => window.observed = e.reason.name, { once: true });
      Promise.reject(new DOMException('intentional picker cancellation', 'AbortError'));
    ` : `
      addEventListener('error', e => window.observed = e.error.name, { once: true });
      const button = document.createElement('button');
      button.addEventListener('click', () => { throw new Error('intentional handler error'); });
      button.click();
    ` });
    await p.waitForFunction(() => window.observed, { timeout: 2500 });
    await frames(p);
    assert.equal(await p.evaluate(() => observed), cancel ? 'AbortError' : 'Error');
    assert.equal(await p.$('body > main[role=alert]'), null);
    assert.deepEqual(await p.evaluate(() => [draft.isConnected, document.activeElement === draft, draft.value]), [true, true, text]);
    await p.keyboard.sendCharacter('!');
    assert.equal(await p.$eval(box, f => f.value), text + '!');
    assert.ok(errors.length && errors.every(s => /intentional|AbortError/.test(s)), JSON.stringify(errors));
    errors.length = 0;
  }));
}

const cycles = Number(process.env.GS_FOLDS || 4);
const pageAt = (p, index) => p.evaluate(i => {
  const c = __mark.state().pages[i].canvas, r = c.getBoundingClientRect();
  return (c.closest('.mk-paper').getBoundingClientRect().top - r.top) / r.height;
}, index);
test('a held pen stays visible through folds and commits once on the same page', () => visit('8', async p => {
  await pick(p, 1);
  await p.tap('.mk-tools [data-tool=pen]');
  const q = await point(p, .59, 'Essay.pdf|3'), cdp = await p.createCDPSession();
  await shown(p, 3);
  const at = await pageAt(p, 3);
  const pen = (type, d) => cdp.send('Input.dispatchMouseEvent', { type, pointerType: 'pen', button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1, x: q.x + d, y: q.y + d / 4, clickCount: 1, force: .55 });
  const hasInk = () => p.evaluate(() => {
    const c = __mark.state().pages[3].canvas;
    if (!c.width || !c.height) return false;
    const bytes = c.getContext('2d').getImageData(c.width * .34, c.height * .56, c.width * .24, c.height * .13).data;
    for (let i = 0; i < bytes.length; i += 4) if (bytes[i + 3] && Math.min(bytes[i], bytes[i + 1], bytes[i + 2]) < 150) return true;
    return false;
  });
  assert.equal(await hasInk(), false);
  await pen('mousePressed', 0); await pen('mouseMoved', 22); await pen('mouseMoved', 44);
  assert.equal(await hasInk(), true);
  const top = await p.$eval('.mk-paper', el => {
    const top = el.scrollTop;
    el.scrollTop = el.scrollHeight;
    return top;
  });
  await shown(p, 7);
  assert.equal(await hasInk(), true, 'live ink on a page outside the viewport');
  await p.$eval('.mk-paper', (el, top) => { el.scrollTop = top; }, top);
  await frames(p);
  for (let i = 0; i < cycles; i++) {
    await burst(p, sequence[i % 4], sequence[(i + 1) % 4]);
    await sleep(300);
    assert.equal(await hasInk(), true, 'in-progress stroke after resize ' + i);
    assert.ok(Math.abs(await pageAt(p, 3) - at) < .02, 'same line after resize ' + i);
    assert.deepEqual(await p.evaluate(() => [__mark.state().cur, __mark.state().pages[3].marks().length]), [1, 0]);
  }
  await pen('mouseReleased', 44);
  await saved(p);
  const marks = await p.evaluate(() => __mark.state().pages[3].marks());
  assert.equal(marks.length, 1); assert.equal(marks[0].t, 'pen'); assert.ok(marks[0].pts.length > 1);
  await p.reload(); await p.waitForFunction(() => window.__mark?.read && __mark.ready);
  assert.equal(await p.evaluate(() => __mark.state().cur), 1);
  assert.deepEqual(await p.evaluate(() => __mark.state().pages[3].marks()), marks);
}, null));
test('a folded paper keeps the same open comment, caret, keyboard, microphone and student', () => visit('8', async p => {
  await pick(p, 1);
  await p.tap('.mk-tools [data-tool=note]');
  const q = await point(p, .54, 'Essay.pdf|3');
  await shown(p, 3);
  const at = await pageAt(p, 3);
  await p.touchscreen.tap(q.x, q.y);
  const box = '.mk-paper .pop textarea', text = 'A careful reading';
  await p.tap(box); await keyboard(p, sequence[0]); await p.keyboard.sendCharacter(text);
  // An idle recognizer that never reports sound is meant to stop after
  // eight seconds. Model a live interim phrase while the phone folds.
  await p.evaluate(() => {
    const proto = SpeechRecognition.prototype, start = proto.start;
    proto.start = function () {
      start.call(this);
      this.onaudiostart(); this.onspeechstart();
      this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'of the text' }], { isFinal: false })] });
    };
  });
  await p.tap('.mk-paper .pop .mic');
  await p.waitForFunction(() => window.say, { timeout: 3000 });
  await p.$eval(box, f => { window.listening = window.say; window.draft = f; f.setSelectionRange(4, 4); });
  for (let i = 0; i < cycles; i++) {
    const size = sequence[(i + 1) % 4];
    await burst(p, sequence[i % 4], size); await keyboard(p, size);
    assert.deepEqual(await p.evaluate(() => [__mark.state().cur, document.activeElement === draft, draft.value,
      draft.selectionStart, draft.selectionEnd, document.documentElement.hasAttribute('data-mark-edit'),
      window.say === listening && !!document.querySelector('.mk-paper .pop .mic.on'),
      document.querySelector('.mk-paper .pop .dictation-preview')?.textContent]), [1, true, text, 4, 4, true, true, 'of the text']);
    assert.ok(await p.$eval('.mk-paper .pop [data-a=ok]', b => {
      const r = b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), 'Done receives the tap at ' + size[0]);
  }
  await capture(p, 'editor');
  await p.tap('.mk-paper .pop .mic');
  await p.waitForFunction(() => !window.say, { timeout: 3000 });
  await p.tap('.mk-paper .pop [data-a=ok]'); await keyboard(p, null);
  await p.waitForFunction(() => !draft.isConnected, { timeout: 2000 });
  await saved(p);
  const note = await p.evaluate(() => __mark.state().pages[3].marks().at(-1));
  assert.equal(note.text, text); assert.ok(Math.abs(note.ay / 792 - .54) < .01);
  await frames(p);
  assert.ok(Math.abs(await pageAt(p, 3) - at) < .02, 'the same line after closing the keyboard');
}, null));

test('backgrounding keeps the page alive and a fresh tab restores the saved grade, ink and name covers', t => visit('8', async (p, errors) => {
  await p.evaluate(() => {
    const { batch } = __mark.state(), key = batch.students[1].files[0].path + '|3';
    batch.share = { codes: {}, boxes: { [key]: [[.6, .1, .1, .1]] } };
  });
  await hideNames(p);
  await pick(p, 1);
  await p.tap('.mk-tools [data-tool=pen]');
  const q = await point(p, .5, '-file-1|3');
  await shown(p, 3);
  await p.mouse.move(q.x, q.y);
  await p.mouse.down();
  await p.mouse.move(q.x + 52, q.y + 8, { steps: 8 });
  await p.mouse.up();
  await p.waitForFunction(() => __mark.state().pages[3].marks().length === 1);
  await p.$eval('.mk-crit[data-row="0"] .sticks button[data-v="3"]', b => b.click());
  await saved(p);
  const read = () => {
    const { batch, cur, pages } = __mark.state();
    return [batch.id, cur, batch.students[cur].key, batch.students[cur].grade, pages.map(pg => pg.marks())];
  };
  const cover = () => {
    const { batch, pages } = __mark.state(), { canvas, W, side } = pages[3];
    const pixel = x => canvas.getContext('2d').getImageData(x * canvas.width * W / (W + side), .15 * canvas.height, 1, 1).data[0];
    return [batch.anon.on, pixel(.65), pixel(.80)];
  };
  const before = await p.evaluate(read), address = p.url(), ctx = p.browserContext();
  assert.equal(before[3].rubric[0], 3);
  assert.deepEqual(await p.evaluate(cover), [true, 17, 255]);
  const cdp = await p.createCDPSession();
  await p.evaluate(() => { window.events = []; for (const k of ['freeze', 'resume', 'visibilitychange']) {
    document.addEventListener(k, () => events.push(k));
  } });
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await burst(p, sequence[0], sequence[1]);
  await sleep(400);
  const events = await p.evaluate(() => window.events);
  for (const k of ['freeze', 'resume', 'visibilitychange']) assert.ok(events.includes(k), events);
  assert.deepEqual(await p.evaluate(read), before);
  await shown(p, 3);
  assert.deepEqual(await p.evaluate(cover), [true, 17, 255]);
  assert.equal(p.url(), address);

  // Reopen from storage in a different tab in this same, disposable profile.
  // The separate crash probe is opt-in because it can also stop the worker.
  const target = p.target();
  if (process.env.GS_CRASH_RENDERER === '1') await require('./duo-crash')(p, cdp, t);
  if (!p.isClosed()) await p.close();
  assert.ok(p.isClosed() && !ctx.targets().includes(target));
  const again = await ctx.newPage();
  assert.notEqual(again.target(), target);
  again.on('pageerror', e => errors.push(String(e)));
  again.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url)) errors.push(m.text()); });
  await resize(again, sequence[0]);
  await again.goto(address);
  await again.waitForFunction(() => window.__mark?.read && __mark.ready);
  assert.deepEqual(await again.evaluate(read), before);
  await again.evaluate(() => __mark.state().pages[3].canvas.scrollIntoView({ block: 'center' }));
  await shown(again, 3);
  assert.deepEqual(await again.evaluate(cover), [true, 17, 255]);
}, null));
