// For next/test/browser-tests.test.js: a test file that fails every time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
test('is really broken', () => assert.equal(1, 2));
