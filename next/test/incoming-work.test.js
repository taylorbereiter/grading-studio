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

for (const gone of [false, true]) test('a quick copy changed by the last read blocks an incoming ' + (gone ? 'deletion' : 'write'), async t => {
  globalThis.__GS_DATA_V__ = 1;
  const id = 'gs.b.race', values = new Map();
  globalThis.localStorage = {
    getItem: k => values.get(k) || null,
    setItem(k) { assert.fail('unexpected write to ' + k); },
  };
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  const lock = await import('../src/shared/lock.js');
  await lock.start();
  t.after(() => lock.stop());
  const { work, quick } = await import('../src/students/index.js');
  const { takeWork, takeGone } = await import('../src/students/incoming.js');
  const initial = { s: {} }, closing = JSON.stringify({ t: 5, s: { example: { g: { points: '3' } } } });
  t.mock.method(work, 'get', async () => initial);
  t.mock.method(quick, 'json', () => {
    const before = values.get(id);
    values.set(id, closing);
    values.set('gsc.saved.' + id, 'closing:5');
    return before && JSON.parse(before);
  });
  navigator.locks = { request: (name, options, fn) => (fn || options)({}) };
  const take = gone ? takeGone : takeWork;
  await assert.rejects(take(id, { t: 10, s: {} }, 'sync', prev => prev === initial), { status: 412 });
  assert.equal(values.get(id), closing);
});
