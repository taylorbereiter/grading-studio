const { test } = require('node:test');
const assert = require('node:assert/strict');
test('review accepts mechanical suggestions and discards rewrites', async () => {
  const { mechanical } = await import('../src/services/dictation-review.js');
  for (const [a, b] of [
    ['These is clear.', 'These are clear.'], ['Check the the ending.', 'Check the ending.'],
    ['Read last line.', 'Read the last line.'], ['Its clear.', "It's clear."],
    ['Their is a reason.', 'There is a reason.'], ['It seem clear.', 'It seems clear.']
  ]) assert.ok(mechanical(a, b), a);
  for (const [a, b] of [
    ['Good.', 'Excellent.'], ['Try again.', 'Please try again.'], ['Try again.', 'Try again!'],
    ['Use 2 examples.', 'Use 3 examples.'], ['Good.', 'Good.'], ['Good.', '']
  ]) assert.ok(!mechanical(a, b), a);
});
test('no proofreader is created without an already available model and a supported language', async () => {
  const { suggestion } = await import('../src/services/dictation-review.js');
  let calls = 0, closed = 0;
  const api = { async create() { calls++; return { proofread: s => ({ correctedInput: s.replace('is', 'are') }), destroy: () => closed++ }; } };
  for (const status of ['unavailable', 'downloadable', 'downloading', 'available']) {
    api.availability = async () => status;
    assert.equal(await suggestion(api, 'These is good.', 'fr'), undefined);
    assert.equal(await suggestion(api, 'These is good.', 'en-US'), status === 'available' ? 'These are good.' : undefined);
  }
  assert.equal(calls, 1);
  assert.equal(closed, 1);
});
