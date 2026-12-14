const { test } = require('node:test');
const assert = require('node:assert/strict');

test('paper display keeps device detail where it fits, including both rounded pixel dimensions', async () => {
  const { displayScale } = await import('../src/app/mark/canvas.js');
  assert.equal(displayScale(760, 792, 1.32, 2_500_000), 1.32);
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
