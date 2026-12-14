// Chrome with real touch events and a synthetic visual viewport. The layout viewport never shrinks
// to simulate a keyboard. The heights and offsets below are stress cases, not phone measurements.
const { appReady, openZip, settle } = require('../../../test/helpers/app.js');
const { makePaper, makeDocx, zipOf } = require('../../../test/helpers/fixtures.js');
const assert = require('node:assert/strict');
const sizes = [[382, 580, 264, 91], [594, 368, 144, 74], [669, 867, 412, 126], [951, 585, 246, 102]];
const frames = p => p.evaluate(async () => {
  await document.fonts.ready;
  for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
});
async function still(p, selectors, afterMs = 100) {
  await p.evaluate((sels, minMs) => new Promise((resolve, reject) => {
    const t0 = performance.now(), limit = t0 + 4000;
    let prev = null, same = 0;
    const snap = () => {
      const out = [];
      for (const s of sels) {
        const e = document.querySelector(s);
        if (!e) return null;
        const r = e.getBoundingClientRect();
        out.push([Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(','));
      }
      return out.join('|');
    };
    const step = () => {
      const now = performance.now();
      if (now > limit) return reject(new Error('Layout did not settle for ' + sels.join(', ')));
      if (now - t0 >= minMs) {
        const cur = snap();
        same = cur && cur === prev ? same + 1 : 0;
        prev = cur;
        if (same >= 3) return resolve();
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), selectors, afterMs);
}
async function resize(p, [width, height]) {
  await p.setViewport({ width, height, isMobile: true, hasTouch: true });
  await frames(p);
}
async function keyboard(p, size) {
  await p.evaluate(s => {
    window.keyboard = s;
    visualViewport.dispatchEvent(new Event('resize'));
    visualViewport.dispatchEvent(new Event('scroll'));
  }, size || null);
  await frames(p);
  if (size) assert.deepEqual(await p.evaluate(() => [innerWidth, innerHeight, visualViewport.height, visualViewport.offsetTop]), size);
}
function simulate() {
  Object.defineProperties(visualViewport, {
    height: { get: () => window.keyboard?.[2] ?? innerHeight },
    offsetTop: { get: () => window.keyboard?.[3] ?? 0 },
  });
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { window.say = words => { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: words }], { isFinal: true })] }); this.stop(); }; }
    stop() { this.onend?.(); delete window.say; }
    abort() { this.stop(); }
  };
}
async function paper(h, size, quiz = false) {
  const p = await h.fresh(1366, {}, { 'gs.bank': ['Check this', 'Read again', 'Try a new ending', 'Explain why'] });
  p.setDefaultTimeout(6000);
  const picture = await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 420; c.height = 600;
    const ctx = c.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 420, 600);
    ctx.fillStyle = 'navy'; ctx.fillText('A drawing', 40, 60);
    return c.toDataURL().split(',')[1];
  });
  await p.goto(h.srv.url); await appReady(p);
  const files = { 'Aria Testwell/Essay.pdf': await makePaper({ pages: 3, lines: ['https://example.com/lesson'] }) };
  if (!quiz) Object.assign(files, {
    // A single top-level folder is a download wrapper. Use two so the four files stay together.
    'Bram Sample/Essay.pdf': await makePaper(),
    'Aria Testwell/Sketch.png': Buffer.from(picture, 'base64'),
    'Aria Testwell/Words.docx': makeDocx(Array(32).fill('Look at this part of the story.').join('</w:t></w:r></w:p><w:p><w:r><w:t>')),
    'Aria Testwell/Plain.txt': Buffer.from('The first line of a poem.\nThe next line.'),
  });
  await openZip(p, zipOf(files));
  const id = await p.evaluate(async q => {
    const g = window.__gs, { batch, setup } = g.state();
    if (q) {
      Object.assign(setup, { mode: 'points', outOf: 3 });
      batch.quiz = { qs: [0, 1, 2].map((i) => ({ id: 'q' + i, lab: '', n: i, x: .1, y: .1 + i * .35, w: .5, h: .12, pts: 1, how: 'x' })), how: 'x', side: 'left', total: null, shift: {} };
    }
    await g.saveNow(); return batch.id;
  }, quiz);
  await settle(p); await p.goto(h.srv.url + 'blank');
  await p.evaluateOnNewDocument(simulate);
  if (size) await resize(p, size);
  await h.open(p, 'mark/' + encodeURIComponent(id));
  await p.waitForFunction(() => window.__mark?.ready && window.__mark.read && document.querySelector('canvas[data-page]'));
  if (await p.$('[data-repx]')) await p.click('[data-repx]');
  await p.waitForSelector(quiz ? '[data-quicktop]' : '[data-wnote]');
  await frames(p);
  return p;
}
async function point(p, fraction = 0.5, match = 'Essay.pdf|1') {
  const pt = await p.evaluate((f, suffix) => {
    const canvas = document.querySelector('canvas[data-page$="' + suffix + '"]'), area = canvas.closest('.mk-paper');
    const r = area.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    area.scrollTop += c.top + c.height * f - r.top - r.height / 2;
    const b = canvas.getBoundingClientRect();
    const x = b.left + b.width * .36, y = b.top + b.height * f;
    return { x, y, hit: document.elementFromPoint(x, y) === canvas, scroll: area.scrollTop };
  }, fraction, match);
  await frames(p); // let the scroll event (which dismisses menus) arrive before the tap
  assert.ok(pt.hit, 'point on the visible canvas at ' + JSON.stringify(pt));
  return pt;
}
async function say(p, button, words = 'Well done') {
  await p.tap(button);
  await p.waitForFunction(() => window.say, { timeout: 3000 });
  await p.evaluate(w => window.say(w), words); await frames(p);
}
async function choose(p, trigger, label) {
  const items = '.pop [role=menuitem]';
  for (let attempt = 0; attempt < 2; attempt++) {
    await p.tap(trigger);
    await p.waitForSelector(items);
    const n = await p.$$eval(items, (a, words) => a.findIndex(e => e.textContent.includes(words)), label);
    if (n < 0) {
      if (attempt === 0 && !(await p.$(items))) { await frames(p); continue; }
      assert.ok(n >= 0, label);
    }
    const el = (await p.$$(items))[n];
    if (!el) {
      if (attempt === 0) { await frames(p); continue; }
      assert.fail(`Menu "${label}" closed between locating item #${n} and tapping it (failed twice)`);
    }
    try {
      await el.tap();
    } catch (err) {
      if (attempt === 0 && !(await p.$(items))) { await frames(p); continue; }
      throw new Error(`Menu "${label}" item #${n} could not be tapped: ${err.message}`);
    }
    await frames(p);
    return;
  }
}
async function selectWords(p, f = .5) {
  await p.$$eval('.wdoc .wp [data-ri]', (runs, f) => {
    const el = runs[Math.round(f * (runs.length - 1))];
    el.scrollIntoView({ block: 'center' });
    const range = document.createRange(); range.selectNodeContents(el);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  }, f);
}
module.exports = { frames, still, sizes, resize, keyboard, simulate, paper, point, say, choose, selectWords };
