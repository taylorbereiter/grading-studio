// The layout viewport can be wider than a phone's reported screen. These are synthetic
// screen values on opposite sides of the existing sync threshold, not device measurements.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./e2harness.js');
const { LESSONS } = require('./planseed.js');
const h = harness(before, after);
const key = 'L2|A1|2026-10-27', other = 'L4|B1|2026-10-27';
const waiting = { slide: 2, of: 5, x: 'Continue in pairs', t: 1792000000000 };
const inbox = async p => JSON.parse(await h.local(p, 'gsp.taughtIn')).items;
const size = (p, width, height) => p.setViewport({ width, height, isMobile: true, hasTouch: true });

async function setup(width, height, screenWidth, lite, items) {
  const lessons = LESSONS.map(l => l.id === 'L2' && lite ? { ...l, _lite: 1 } : l);
  const p = await h.fresh(width, { lessons }, { 'gsp.taughtIn': { items } });
  await size(p, width, height);
  await p.evaluateOnNewDocument(w => {
    Object.defineProperties(screen, { width: { value: w }, height: { value: 844 } });
  }, screenWidth);
  return p;
}
async function typeNote(p, text) {
  await p.focus('.after textarea');
  await p.keyboard.type(text);
  await p.$eval('.after textarea', el => el.blur());
}

for (const [w, height, lite] of [[669, 867, true], [951, 585, false]]) {
  test('an open phone at ' + w + ' keeps after-class notes waiting across a fold and Present', async () => {
    const p = await setup(w, height, 390, lite, { [other]: waiting });
    try {
      const before = await h.lessonInDb(p, 'L2'), prior = await h.lessonInDb(p, 'L4');
      await h.open(p, 'lesson/L2');
      assert.equal(await p.evaluate(() => innerWidth), w);
      assert.deepEqual((await inbox(p))[other], waiting, 'a note from the closed phone stays unacknowledged');
      await typeNote(p, 'Read together');
      assert.equal((await inbox(p))[key].x, 'Read together');
      await size(p, 382, 580);
      await p.select('[data-focus="got-to"]', '3');
      assert.equal((await inbox(p))[key].slide, 3);
      await size(p, w, height);
      await p.evaluate(() => window.dispatchEvent(new StorageEvent('storage', {
        key: 'gsp.taughtIn', newValue: localStorage.getItem('gsp.taughtIn')
      })));
      await h.open(p, 'lesson/L2/slides');
      await p.keyboard.press('F5');
      await p.waitForSelector('.present:focus');
      await p.evaluate(() => { const end = Date.now() + 120000; Date.now = () => end; });
      await p.keyboard.press('Escape');
      await p.waitForSelector('[data-gt="note"]');
      assert.equal(await p.$eval('[data-gt="note"]', e => e.value), 'Read together');
      await p.select('[data-gt="slide"]', '4');
      await p.click('[data-gt="save"]');
      await p.waitForSelector('[data-gt="save"]', { hidden: true });
      const saved = await inbox(p);
      assert.deepEqual(saved[other], waiting);
      assert.deepEqual(saved[key], { ...waiting, x: 'Read together', slide: 4, t: await p.evaluate(() => Date.now()) });
      assert.deepEqual(await h.lessonInDb(p, 'L2'), before);
      assert.deepEqual(await h.lessonInDb(p, 'L4'), prior);
      assert.deepEqual(p.errors, []);
    } finally { await p.ctx.close(); }
  });
}

test('a computer folds a full lesson, but a lite copy cannot consume or strand a phone note', async () => {
  const p = await setup(951, 585, 768, true, { [key]: waiting, [other]: waiting });
  try {
    const before = await h.lessonInDb(p, 'L2');
    await h.open(p, 'lesson/L2');
    await p.waitForFunction(k => JSON.parse(localStorage.getItem('gsp.taughtIn')).items[k].f === 1, {}, other);
    assert.deepEqual((await inbox(p))[key], waiting);
    assert.equal((await h.lessonInDb(p, 'L4')).taught[0].note, waiting.x);
    await typeNote(p, ' again');
    assert.equal((await inbox(p))[key].x, waiting.x + ' again');
    assert.equal((await inbox(p))[key].f, undefined);
    assert.deepEqual(await h.lessonInDb(p, 'L2'), before);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('turning off phone layout changes note handling only on the next load', async () => {
  const p = await setup(669, 867, 390, false, {});
  try {
    const before = await h.lessonInDb(p, 'L2');
    await h.open(p, 'settings/display');
    await p.click('[data-stphone] [role="switch"]');
    await p.waitForFunction(() => localStorage.getItem('gs.phone') === '0');
    await h.open(p, 'lesson/L2');
    await typeNote(p, 'For next time');
    assert.equal((await inbox(p))[key].x, 'For next time');
    assert.deepEqual(await h.lessonInDb(p, 'L2'), before);
    await p.reload();
    await p.waitForFunction(k => JSON.parse(localStorage.getItem('gsp.taughtIn')).items[k].f === 1, {}, key);
    assert.equal((await h.lessonInDb(p, 'L2')).taught[0].note, 'For next time');
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
