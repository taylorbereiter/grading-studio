// For next/test/browser-tests.test.js: fails the first time it is run and passes after that (GS_FIXTURE_MARK names a
// file that is made on the first run).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
test('passes beside it', () => {});
test('times out once | then passes', () => {
  const mark = process.env.GS_FIXTURE_MARK;
  if (fs.existsSync(mark)) return;
  fs.writeFileSync(mark, '1');
  assert.fail('Waiting failed: 10000ms exceeded');
});
