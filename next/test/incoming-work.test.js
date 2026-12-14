// A deletion must pass exactly the same fresh-read check as incoming work.
// Leave the write lock, storage read and ordering observable independently
// of the browser's scheduling of storage events in other tabs.
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('a stale deletion re-reads under gs-save before writing even its tombstone', async t => {
  globalThis.__GS_DATA_V__ = 1;
  globalThis.localStorage = {
    getItem: () => null,
    setItem(key) { assert.fail('unexpected write to ' + key); },
  };
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  const lock = await import('../src/shared/lock.js');
  await lock.start();
  t.after(() => lock.stop());
  const { work } = await import('../src/students/index.js');
  const { applyRow } = await import('../src/whole/apply.js');
  const id = 'gs.b.test', newer = { s: { example: { g: { points: '3' } } } };
  const calls = [];
  let held = false;
  navigator.locks = { async request(name, options, fn) {
    if (name !== 'gs-save') return fn({});
    held = true; calls.push(name);
    try { return await options({}); } finally { held = false; }
  } };
  t.mock.method(work, 'get', async key => {
    assert.equal(key, id);
    assert.ok(held);
    calls.push('read');
    return newer;
  });
  const current = prev => {
    assert.ok(held);
    assert.equal(prev, newer);
    calls.push('check');
    return false;
  };
  await assert.rejects(applyRow({ id, kind: 'gone', onA: true, t: 1 }, {}, 'sync', null, current), e => {
    assert.equal(e.status, 412, e.message);
    return true;
  });
  assert.deepEqual(calls, ['gs-save', 'read', 'check']);
});
