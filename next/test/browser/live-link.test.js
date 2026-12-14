// Browser regression tests and benchmark thresholds for next/src/whole/live-link.js.
// Covers connect/message/burst/reconnect latency thresholds, simultaneous start,
// 3-device pairwise mesh, stale peer pruning, sample/signed-out silence, light polling
// when connected, and back-off to 'none' when alone.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { fakeDrive } = require('./fakedrive.js');
const { createHarness, runBenchmark, formatBenchTable, checkThresholds, waitDirect } = require('./live-link-bench.js');

let harness;
before(async () => { harness = await createHarness(); });
after(async () => { if (harness) await harness.close(); });

test('benchmark meets connect, message, burst and reconnect latency thresholds', async () => {
  const res = await runBenchmark(harness, { connectTrials: 3, reconnectTrials: 3, driveLatencyMs: 200 });
  console.log(formatBenchTable(res));
  const failures = checkThresholds(res);
  assert.deepEqual(failures, [], 'Benchmark threshold failures:\n' + failures.join('\n'));
});

test('three devices form pairwise direct links and deliver messages without duplicates', async () => {
  const D = fakeDrive({ signalLatencyMs: 40 });
  const a = await harness.openDevice(D, { devId: 'd100000000001' });
  const b = await harness.openDevice(D, { devId: 'd200000000002' });
  const c = await harness.openDevice(D, { devId: 'd300000000003' });
  try {
    await Promise.all([
      a.page.evaluate(() => window.__link.start()),
      b.page.evaluate(() => window.__link.start()),
      c.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(a.page, 12000), waitDirect(b.page, 12000), waitDirect(c.page, 12000)]);
    // Wait until all 3 devices each have 2 open peer channels.
    await Promise.all([a, b, c].map(dev =>
      dev.page.waitForFunction(() => window.__link.stats().openPeers === 2, { polling: 30, timeout: 12000 }),
    ));
    const ok = await a.page.evaluate(() => window.__link.send({ kind: 'ping3', note: 'hello mesh' }));
    assert.equal(ok, true);
    await Promise.all([b, c].map(dev =>
      dev.page.waitForFunction(() => window.__inbox.some(x => x.msg && x.msg.kind === 'ping3'), { polling: 20, timeout: 5000 }),
    ));
    assert.equal(await b.page.evaluate(() => window.__inbox.filter(x => x.msg && x.msg.kind === 'ping3').length), 1);
    assert.equal(await c.page.evaluate(() => window.__inbox.filter(x => x.msg && x.msg.kind === 'ping3').length), 1);
    assert.deepEqual([a.errors, b.errors, c.errors], [[], [], []]);
  } finally {
    await Promise.all([a.close(), b.close(), c.close()]);
  }
});

test('stale handshakes from a gone device are ignored and pruned without blocking live peers', async () => {
  const D = fakeDrive({ signalLatencyMs: 20 });
  const staleAt = Date.now() - 5 * 60 * 1000;
  D.signals.push({
    id: 's1',
    version: 1,
    body: JSON.stringify({
      app: 'Grading Studio live-link',
      v: 1,
      peers: { d000000000000: { at: staleAt, gen: 'ghost1' } },
      sig: { 'd000000000000>d200000000002': { gen: 'ghost1', kind: 'offer', sdp: 'v=0\r\nbad', at: staleAt } },
    }),
  });
  D.signalN = 1;

  const laptop = await harness.openDevice(D, { devId: 'd100000000001' });
  const phone = await harness.openDevice(D, { devId: 'd200000000002' });
  try {
    await Promise.all([
      laptop.page.evaluate(() => window.__link.start()),
      phone.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(laptop.page, 10000), waitDirect(phone.page, 10000)]);
    const doc = D.signalFile();
    assert.equal(doc.peers.d000000000000, undefined, 'stale peer was pruned');
    assert.equal(doc.sig['d000000000000>d200000000002'], undefined, 'stale signal was pruned');
    assert.deepEqual([laptop.errors, phone.errors], [[], []]);
  } finally {
    await Promise.all([laptop.close(), phone.close()]);
  }
});

test('polling drops to zero while direct; stays off in sample mode and when signed out; backs off when alone', async () => {
  // 1. Sample mode: stays off, 0 Drive calls.
  const Dsample = fakeDrive();
  const samp = await harness.openDevice(Dsample, { signedIn: true, sample: true });
  try {
    await samp.page.evaluate(() => window.__link.start());
    await new Promise(r => setTimeout(r, 300));
    assert.equal(await samp.page.evaluate(() => window.__link.state()), 'off');
    assert.equal(await samp.page.evaluate(() => window.__link.send({ a: 1 })), false);
    assert.equal(Dsample.signalReqs, 0);
  } finally {
    await samp.close();
  }

  // 2. Signed out: stays off, 0 Drive calls.
  const Dout = fakeDrive();
  const out = await harness.openDevice(Dout, { signedIn: false });
  try {
    await out.page.evaluate(() => window.__link.start());
    await new Promise(r => setTimeout(r, 300));
    assert.equal(await out.page.evaluate(() => window.__link.state()), 'off');
    assert.equal(Dout.signalReqs, 0);
  } finally {
    await out.close();
  }

  // 3. Alone on Drive: gives up to 'none' with back-off rather than spinning.
  const Dalone = fakeDrive({ signalLatencyMs: 20 });
  const alone = await harness.openDevice(Dalone, {
    devId: 'd100000000001',
    linkOpts: { connectWindowMs: 500, pollConnectingMs: 120, backoffStepsMs: [5000, 10000] },
  });
  try {
    await alone.page.evaluate(() => window.__link.start());
    await alone.page.waitForFunction(() => window.__link.state() === 'none', { polling: 20, timeout: 4000 });
    const reqsAtNone = Dalone.signalReqs;
    await new Promise(r => setTimeout(r, 800));
    assert.equal(Dalone.signalReqs, reqsAtNone, 'backed off cleanly without spinning');
  } finally {
    await alone.close();
  }

  // 4. Connected direct: near-zero polling while connected, and signing out tears down to 'off'.
  const Dlive = fakeDrive({ signalLatencyMs: 20 });
  const a = await harness.openDevice(Dlive, { devId: 'd100000000001' });
  const b = await harness.openDevice(Dlive, { devId: 'd200000000002' });
  try {
    await Promise.all([
      a.page.evaluate(() => window.__link.start()),
      b.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(a.page, 10000), waitDirect(b.page, 10000)]);
    // Allow any in-flight handshake write to finish, then confirm 0 requests for 1.5s.
    await new Promise(r => setTimeout(r, 150));
    const reqsAfterConnect = Dlive.signalReqs;
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(Dlive.signalReqs, reqsAfterConnect, 'zero Drive polling while direct');

    // Sign out tears down to 'off'.
    await a.page.evaluate(() => window.__ll.signOut());
    await a.page.waitForFunction(() => window.__link.state() === 'off', { polling: 20, timeout: 3000 });
    assert.equal(await a.page.evaluate(() => window.__link.send({ afterOut: true })), false);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});
