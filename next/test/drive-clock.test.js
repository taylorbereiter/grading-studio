const { test } = require('node:test');
const assert = require('node:assert/strict');

async function fixture(t) {
  const { driveClock } = await import('../src/whole/drive-clock.js');
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const calls = [], state = { visible: true, marking: true };
  const clock = driveClock({
    visible: () => state.visible, direct: () => state.direct, marking: () => state.marking, now: Date.now,
    poll() { calls.push('version'); clock.watch(); },
    send() { calls.push('sync'); clock.start(); },
  });
  clock.success();
  return { calls, state, clock, tick: n => t.mock.timers.tick(n) };
}

test('active checks slow down when both devices are quiet, wake on interaction and stop when hidden', async t => {
  const { calls, state, clock, tick } = await fixture(t);
  tick(1999); assert.deepEqual(calls, []);
  tick(1); assert.deepEqual(calls, ['version']);
  tick(90000); calls.length = 0;
  tick(9999); assert.deepEqual(calls, []);
  tick(1); assert.deepEqual(calls, ['version']);
  tick(300000); calls.length = 0;
  tick(59999); assert.deepEqual(calls, []);
  tick(1); assert.deepEqual(calls, ['version']);
  clock.activity(); tick(2000); assert.deepEqual(calls, ['version', 'version']);
  state.visible = false; tick(60000); assert.equal(calls.length, 2);
  state.visible = true; state.marking = false; clock.success();
  tick(9999); assert.equal(calls.length, 2);
  tick(1); assert.equal(calls.length, 3);
  clock.reset(); tick(300000); assert.equal(calls.length, 3);
});

test('a burst shares one upload and a continuous run cannot postpone it indefinitely', async t => {
  const { calls, clock, tick } = await fixture(t);
  clock.save(); tick(600); clock.save(); tick(899); assert.deepEqual(calls, []);
  tick(1); assert.deepEqual(calls, ['sync']);
  clock.success(); calls.length = 0;
  for (let i = 0; i < 5; i++) { clock.save(); tick(600); }
  assert.deepEqual(calls, ['version', 'sync']);
});

test('an isolated save starts earlier while successive batches stay two seconds apart', async t => {
  const { calls, clock, tick } = await fixture(t);
  clock.save(); tick(649); assert.deepEqual(calls, []);
  tick(1); assert.deepEqual(calls, ['sync']);
  clock.success(); calls.length = 0;
  tick(50); clock.save(); tick(1949); assert.deepEqual(calls, []);
  tick(1); assert.deepEqual(calls, ['sync']);
});

test('a quota pause covers new saves, retries get farther apart, and success resets the delay', async t => {
  const { calls, clock, tick } = await fixture(t);
  clock.backoff('8'); tick(2000); clock.save(); tick(5999); assert.deepEqual(calls, []);
  tick(1); assert.deepEqual(calls, ['sync']);
  clock.backoff(); tick(9999); assert.equal(calls.length, 1);
  tick(1001); assert.equal(calls.length, 2);
  clock.success(); clock.backoff('invalid'); tick(6000); assert.equal(calls.length, 3);
});

test('an idle screen makes a few checks a minute and a direct link never needs fast version checks', async t => {
  const { calls, state, clock, tick } = await fixture(t);
  const second = () => tick(1000);
  function minute() { calls.length = 0; for (let i = 0; i < 60; i++) second(); return calls.length; }
  for (let i = 0; i < 30; i++) second();
  assert.ok(minute() <= 4, 'lone tab idle rate');
  state.direct = true; clock.activity(); clock.watch();
  assert.ok(minute() <= 4, 'direct connection');
  for (let i = 0; i < 5; i++) minute();
  assert.ok(minute() <= 1, 'long-idle connection');
  state.direct = false; clock.activity();
  tick(2000);
  assert.equal(calls.at(-1), 'version');
});
