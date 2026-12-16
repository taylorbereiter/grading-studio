const { test } = require('node:test');
const assert = require('node:assert/strict');

test('paper display keeps device detail where it fits, including both rounded pixel dimensions', async () => {
  const { displayScale } = await import('../src/app/mark/canvas.js');
  assert.equal(displayScale(760, 792, 1.32, 2_500_000), 1.32);
  for (const value of [0, -1, NaN, Infinity]) {
    for (const i of [0, 1, 2, 3]) {
      const args = [760, 792, 1.32, 2_500_000];
      args[i] = value;
      assert.equal(displayScale(...args), 0);
    }
  }
  // These fractional sizes can land just above an integer when multiplied
  // back, costing another whole column. Include a long scan and its rotation.
  for (const [w, h] of [[591.25, 841.89], [590.77, 841.89], [612, 792], [144, 6000], [6000, 144]]) {
    for (const budget of [4_500_000, 4_000_000, 2_500_000, 1_250_000, 500_000]) {
      const k = displayScale(w, h, 6, budget);
      const width = Math.ceil(w * k), height = Math.ceil(h * k);
      assert.ok(k > 0 && k <= 6 && Math.max(width, height) <= 4096);
      assert.ok(width * height <= budget, [w, h, width, height, budget].join(', '));
    }
  }
});

test('a collapsed or detached preview cannot produce a saved box', async () => {
  const { pagePoint, validBox } = await import('../src/app/mark/canvas.js');
  const bounds = { left: 10, top: 20, width: 100, height: 200 };
  const c = { width: 300, height: 600, isConnected: true, getBoundingClientRect: () => bounds };
  const point = () => pagePoint(c, { clientX: 35, clientY: 120 });
  assert.deepEqual(point(), [0.25, 0.5]);
  for (const target of [c, bounds]) for (const dim of ['width', 'height']) {
    const old = target[dim];
    target[dim] = 0;
    assert.equal(point(), null);
    target[dim] = old;
  }
  c.isConnected = false;
  assert.equal(point(), null);
  for (const box of [[NaN, 0, 1, 1], [0, Infinity, 1, 1], [0, 0, 0, 1], [0, 0, 1, 0]]) {
    assert.equal(validBox(box), false);
  }
  assert.equal(validBox([0, 0, 0.5, 0.5]), true);
});

test('discarding a preview before or after the PDF task starts cancels it and frees both dimensions', async () => {
  const { previewRequest } = await import('../src/app/mark/previews.js');
  for (const early of [false, true]) {
    const request = previewRequest(), canvas = { width: 600, height: 900 };
    let count = 0;
    if (early) request.cancel();
    request.track({ cancel() { count++; } }, canvas);
    if (!early) request.cancel();
    assert.equal(count, 1);
    assert.deepEqual(canvas, { width: 0, height: 0 });
  }
});

test('Quick mark limits only display pictures, preserving Classic and automatic reading even on a long scan', async () => {
  const { previewWidth } = await import('../src/app/mark/previews.js');
  const { declarations } = require('../tools/lift');
  const { runInNewContext } = require('node:vm');
  // Run the shared page renderer with a stub PDF and the actual page sizes.
  const fn = declarations(['src/quiz.js']).get('qzPage').lines.join('\n');
  for (const [width, height] of [[612, 2448], [210 * 72 / 25.4, 297 * 72 / 25.4], [595.28, 841.89], [612, 792]]) {
    const page = { render: () => ({ promise: Promise.resolve() }), cleanup() {} };
    const qzPage = runInNewContext(fn + '\nqzPage', {
      quizPages: () => [['sample', 0]], fileByPath: () => ({}), workerReady: Promise.resolve(),
      qzDoc: () => ({ getPage: () => page }), vpRot: () => ({ width, height }), vpDraw: () => ({}),
      document: { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) },
      pdfjsLib: { AnnotationMode: {} }, qzSize: new Map(),
    });
    const size = async wide => {
      const { c } = await qzPage({}, 0, wide);
      return [c.width, c.height];
    };
    const original = w => [Math.ceil(width * (w / width)), Math.ceil(height * (w / width))];
    assert.deepEqual(await size(1224), original(1224), 'automatic bubble reader');
    assert.deepEqual(await size(), original(1600), 'Classic answer cards');
    const [w, h] = await size(previewWidth);
    if (height < 1000) assert.deepEqual([w, h], original(1600), 'ordinary cards keep their full detail');
    else assert.ok(w * h <= 4_000_000 && h <= 4096 && w > 0);
  }
});
