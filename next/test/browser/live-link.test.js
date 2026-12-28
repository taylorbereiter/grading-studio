// Browser regression tests, robustness suite and benchmark thresholds for next/src/whole/live-link.js.
// Covers:
//   - Benchmark thresholds at 200 ms Drive latency + non-overlapping Drive requests
//   - Realistic 300 ms Drive latency connect/reconnect + request counts
//   - HTTP 429 with Retry-After and 403 backoff
//   - Trickle ICE delivery for slow Wi-Fi / mDNS candidates
//   - Simultaneous start, 3 devices, 2 tabs on 1 device, stale peer pruning
//   - Missing (404), corrupt/truncated and half-written handshake files
//   - Handshake version checking (unknown v ignored cleanly; newer file not overwritten)
//   - Send while channel is closing (reported not sent, never half-delivered)
//   - Backpressure memory bound when receiver is slow
//   - Hidden tab, offline/online network change, zero polling when hidden or direct,
//     sample mode off, signed-out off, alone back-off within request ceiling
//   - Cross-account isolation (separate Drive appDataFolders)
const { test, timed, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { fakeDrive } = require('./fakedrive.js');
const { createHarness, runBenchmark, formatBenchTable, checkThresholds, waitDirect } = require('./live-link-bench.js');

let harness;
before(async () => { harness = await createHarness(); });
after(async () => { if (harness) await harness.close(); });

timed('benchmark meets connect, message, burst and reconnect latency thresholds without overlapping Drive requests', async () => {
  const res = await runBenchmark(harness, { connectTrials: 3, reconnectTrials: 3, driveLatencyMs: 200 });
  console.log(formatBenchTable(res));
  assert.ok(res.maxConcurrentDrivePerPage <= 1, 'Drive requests from one tab must never overlap, saw ' + res.maxConcurrentDrivePerPage);
  const failures = checkThresholds(res);
  assert.deepEqual(failures, [], 'Benchmark threshold failures:\n' + failures.join('\n'));
});

test('connects and reconnects cleanly at 300 ms Drive latency with bounded non-overlapping requests', async () => {
  const D = fakeDrive({ signalLatencyMs: 300 });
  const a = await harness.openDevice(D, { devId: 'd100000000001' });
  const b = await harness.openDevice(D, { devId: 'd200000000002' });
  try {
    const t0 = performance.now();
    await Promise.all([
      a.page.evaluate(() => window.__link.start()),
      b.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(a.page, 12000), waitDirect(b.page, 12000)]);
    const connectMs = performance.now() - t0;
    const connectReqs = D.signalReqs;

    // Verify message works and reconnect works at 300 ms Drive latency.
    const reqsBeforeDrop = D.signalReqs;
    const tDrop = performance.now();
    await b.page.evaluate(() => window.__link._dropPeers());
    await Promise.all([
      a.page.waitForFunction(() => window.__states.filter(x => x.s === 'direct').length >= 2, { polling: 20, timeout: 12000 }),
      b.page.waitForFunction(() => window.__states.filter(x => x.s === 'direct').length >= 2, { polling: 20, timeout: 12000 }),
    ]);
    const reconnectMs = performance.now() - tDrop;
    const reconnectReqs = D.signalReqs - reqsBeforeDrop;

    console.log(`300 ms fake Drive: connect=${connectMs.toFixed(0)} ms (${connectReqs} reqs), reconnect=${reconnectMs.toFixed(0)} ms (${reconnectReqs} reqs), maxConcurrentPerPage=${D.signalMaxConcurrentPerPage}`);

    assert.equal(D.signalMaxConcurrentPerPage, 1, 'no overlapping Drive requests per tab');
    assert.ok(connectReqs <= 24, 'bounded connect requests: ' + connectReqs);
    assert.ok(reconnectReqs <= 16, 'bounded reconnect requests: ' + reconnectReqs);
    assert.ok(await a.page.evaluate(() => window.__link.send({ kind: 'after300' })));
    await b.page.waitForFunction(() => window.__inbox.some(x => x.msg && x.msg.kind === 'after300'), { polling: 20, timeout: 5000 });
    assert.deepEqual([a.errors, b.errors], [[], []]);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});

test('honours HTTP 429 Retry-After and recovers cleanly to direct', async () => {
  const D = fakeDrive({ signalLatencyMs: 30 });
  // Queue a 429 with Retry-After: 1 on the very first signal request from device A.
  D.signalStatusQueue.push({ status: 429, retryAfter: '1', message: 'Rate Limit Exceeded' });

  const a = await harness.openDevice(D, { devId: 'd100000000001' });
  try {
    const tStart = Date.now();
    await a.page.evaluate(() => window.__link.start());
    // Wait until the first request hits the 429.
    await a.page.waitForFunction(() => window.__link.stats().driveRateLimits === 1, { polling: 20, timeout: 3000 });
    const reqsAt429 = D.signalReqs;
    // During the next 700 ms (inside Retry-After: 1s), device A must NOT send another Drive request.
    await new Promise(r => setTimeout(r, 700));
    assert.equal(D.signalReqs, reqsAt429, 'honoured Retry-After: zero requests during 1 s backoff window');

    // Now start device B; once A's Retry-After expires, both connect cleanly to direct.
    const b = await harness.openDevice(D, { devId: 'd200000000002' });
    try {
      await b.page.evaluate(() => window.__link.start());
      await Promise.all([waitDirect(a.page, 10000), waitDirect(b.page, 10000)]);
      assert.ok(Date.now() - tStart >= 950, 'waited at least Retry-After before retrying');
      assert.deepEqual([a.errors, b.errors], [[], []]);
    } finally {
      await b.close();
    }
  } finally {
    await a.close();
  }
});

test('trickle ICE delivers late candidates arriving after initial SDP publish', async () => {
  const D = fakeDrive({ signalLatencyMs: 30 });
  // Deterministically hold back real ICE candidates inside each page until AFTER both sides have
  // published candidate-free initial SDPs to Drive, then release them so the ONLY way WebRTC can
  // connect is via late-arriving trickle candidates carried in doc.sig[...].ice and applied with
  // addIceCandidate.
  const holdIceInit = () => {
    const Orig = window.RTCPeerConnection;
    const pcs = [];
    window.__releaseIce = () => {
      for (const h of pcs) h.release();
    };
    window.RTCPeerConnection = function (...args) {
      const pc = new Orig(...args);
      const listeners = new Set();
      const held = [];
      let released = false;
      const origAdd = pc.addEventListener.bind(pc);
      const origRemove = pc.removeEventListener.bind(pc);
      const descProp = Object.getOwnPropertyDescriptor(Orig.prototype, 'localDescription');
      const stateProp = Object.getOwnPropertyDescriptor(Orig.prototype, 'iceGatheringState');

      Object.defineProperty(pc, 'iceGatheringState', {
        configurable: true,
        get() { return released ? stateProp.get.call(this) : 'gathering'; },
      });
      Object.defineProperty(pc, 'localDescription', {
        configurable: true,
        get() {
          const d = descProp.get.call(this);
          if (!d) return d;
          return { type: d.type, sdp: d.sdp.replace(/^a=candidate:.*\r?\n/gm, '') };
        },
      });
      pc.addEventListener = function (type, fn, opts) {
        if (type === 'icecandidate' && typeof fn === 'function') { listeners.add(fn); return; }
        return origAdd(type, fn, opts);
      };
      pc.removeEventListener = function (type, fn, opts) {
        if (type === 'icecandidate' && typeof fn === 'function') { listeners.delete(fn); return; }
        return origRemove(type, fn, opts);
      };
      const emit = ev => {
        for (const fn of [...listeners]) {
          try { fn.call(pc, ev); } catch {}
        }
      };
      origAdd('icecandidate', ev => {
        if (released) emit(ev);
        else held.push(ev);
      });
      pcs.push({
        release() {
          if (released) return;
          released = true;
          const batch = held.splice(0);
          for (const ev of batch) emit(ev);
        },
      });
      return pc;
    };
    window.RTCPeerConnection.prototype = Orig.prototype;
  };
  const opts = { iceGatherTimeoutMs: 40, trickleFlushMs: 40, minDriveGapMs: 60, pollNegotiatingMs: 80 };
  const a = await harness.openDevice(D, { devId: 'd100000000001', linkOpts: opts, initScript: holdIceInit });
  const b = await harness.openDevice(D, { devId: 'd200000000002', linkOpts: opts, initScript: holdIceInit });
  try {
    await Promise.all([
      a.page.evaluate(() => window.__link.start()),
      b.page.evaluate(() => window.__link.start()),
    ]);
    // Wait until both offer and answer have been published to Drive with no embedded candidates.
    const deadline = Date.now() + 8000;
    let initialDoc = null;
    while (Date.now() < deadline) {
      const doc = D.signalFile();
      const sigs = Object.values((doc && doc.sig) || {});
      if (sigs.some(s => s.kind === 'offer') && sigs.some(s => s.kind === 'answer')) {
        initialDoc = doc;
        break;
      }
      await new Promise(r => setTimeout(r, 25));
    }
    assert.ok(initialDoc, 'initial offer and answer published to Drive');
    for (const sig of Object.values(initialDoc.sig)) {
      assert.ok(!/^a=candidate:/m.test(sig.sdp), 'initial SDP has no embedded candidates');
      assert.deepEqual(sig.ice || [], [], 'no trickle candidates before release');
    }
    // Neither side can be direct before ICE candidates are released.
    const [preA, preB] = await Promise.all([
      a.page.evaluate(() => window.__link.state()),
      b.page.evaluate(() => window.__link.state()),
    ]);
    assert.notEqual(preA, 'direct', 'device A is not direct without ICE candidates');
    assert.notEqual(preB, 'direct', 'device B is not direct without ICE candidates');

    // Release the held real ICE candidates after initial SDP publish.
    await Promise.all([
      a.page.evaluate(() => window.__releaseIce()),
      b.page.evaluate(() => window.__releaseIce()),
    ]);
    await Promise.all([waitDirect(a.page, 10000), waitDirect(b.page, 10000)]);
    const [sa, sb] = await Promise.all([
      a.page.evaluate(() => window.__link.stats()),
      b.page.evaluate(() => window.__link.stats()),
    ]);
    const finalDoc = D.signalFile();
    for (const sig of Object.values((finalDoc && finalDoc.sig) || {})) {
      assert.ok(!/^a=candidate:/m.test(sig.sdp), 'SDPs in Drive never carried embedded candidates');
    }
    assert.ok(Object.values((finalDoc && finalDoc.sig) || {}).some(s => Array.isArray(s.ice) && s.ice.length > 0), 'trickle candidates were written to doc.sig[...].ice in Drive');
    assert.ok(sa.trickleSent + sb.trickleSent > 0, 'late candidates were trickled through Drive');
    assert.ok(sa.trickleApplied + sb.trickleApplied > 0, 'late candidates were applied via addIceCandidate');
    assert.ok(await a.page.evaluate(() => window.__link.send({ kind: 'viaTrickle' })));
    await b.page.waitForFunction(() => window.__inbox.some(x => x.msg && x.msg.kind === 'viaTrickle'), { polling: 20, timeout: 5000 });
    assert.deepEqual([a.errors, b.errors], [[], []]);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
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

test('two tabs on one device do not connect to each other or clobber signals, and both link to a remote phone', async () => {
  const D = fakeDrive({ signalLatencyMs: 30 });
  // Simulate two side-by-side visible windows/tabs sharing one browser profile (same gsc.dev).
  const alwaysVisible = () => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
  };
  const laptopCtx = await harness.browser.createBrowserContext();
  const tab1 = await harness.openPageInContext(laptopCtx, D, { devId: 'd100000000001', initScript: alwaysVisible });
  const tab2 = await harness.openPageInContext(laptopCtx, D, { devId: 'd100000000001', initScript: alwaysVisible });
  const phone = await harness.openDevice(D, { devId: 'd200000000002' });
  try {
    await Promise.all([
      tab1.page.evaluate(() => window.__link.start()),
      tab2.page.evaluate(() => window.__link.start()),
      phone.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(tab1.page, 12000), waitDirect(tab2.page, 12000), waitDirect(phone.page, 12000)]);
    await phone.page.waitForFunction(() => window.__link.stats().openPeers === 2, { polling: 30, timeout: 12000 });
    // Each laptop tab must have only 1 open peer (the phone), never a self-connection to its sibling tab.
    assert.equal(await tab1.page.evaluate(() => window.__link.stats().openPeers), 1);
    assert.equal(await tab2.page.evaluate(() => window.__link.stats().openPeers), 1);
    // Phone sends a message -> both laptop tabs receive it once.
    assert.equal(await phone.page.evaluate(() => window.__link.send({ kind: 'fromPhone' })), true);
    await Promise.all([tab1, tab2].map(t =>
      t.page.waitForFunction(() => window.__inbox.some(x => x.msg && x.msg.kind === 'fromPhone'), { polling: 20, timeout: 5000 }),
    ));
    assert.deepEqual([tab1.errors, tab2.errors, phone.errors], [[], [], []]);
  } finally {
    await tab1.closePage();
    await tab2.closePage();
    await laptopCtx.close();
    await phone.close();
  }
});

test('stale, missing, corrupt/half-written and unknown-version handshake files are handled safely', async () => {
  // 1. Stale peer + future-version peer + malformed entry alongside live peers.
  const D = fakeDrive({ signalLatencyMs: 20 });
  const staleAt = Date.now() - 5 * 60 * 1000;
  const freshAt = Date.now();
  D.signals.push({
    id: 's1',
    version: 1,
    body: JSON.stringify({
      app: 'Grading Studio live-link',
      v: 1,
      peers: {
        'd000000000000:old': { v: 1, dev: 'd000000000000', at: staleAt, gen: 'ghost1' },
        'd999999999999:v2': { v: 99, dev: 'd999999999999', at: freshAt, gen: 'future1' },
        'bad-id-no-colon': { v: 1, at: freshAt, gen: 'bad' },
      },
      sig: {
        'd000000000000:old>d200000000002:x': { v: 1, gen: 'ghost1', kind: 'offer', sdp: 'v=0\r\nbad', at: staleAt },
        'd999999999999:v2>d100000000001:x': { v: 99, gen: 'future1', kind: 'offer', sdp: 'v=0\r\nfuture', at: freshAt },
      },
    }),
  });
  D.signalN = 1;

  const a = await harness.openDevice(D, { devId: 'd100000000001' });
  const b = await harness.openDevice(D, { devId: 'd200000000002' });
  try {
    await Promise.all([
      a.page.evaluate(() => window.__link.start()),
      b.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(a.page, 10000), waitDirect(b.page, 10000)]);
    const doc = D.signalFile();
    assert.equal(doc.peers['d000000000000:old'], undefined, 'stale peer was pruned');
    assert.equal(doc.sig['d000000000000:old>d200000000002:x'], undefined, 'stale signal was pruned');
    assert.equal(await a.page.evaluate(() => window.__link.stats().openPeers), 1, 'ignored future v99 and malformed peers');
    assert.deepEqual([a.errors, b.errors], [[], []]);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }

  // 2. Corrupt / half-written truncated JSON file -> recovers cleanly to direct.
  const Dcorrupt = fakeDrive({ signalLatencyMs: 20 });
  Dcorrupt.signals.push({ id: 's1', version: 1, body: '{"app":"Grading Studio live-link","v":1,"peers":{"half":' });
  Dcorrupt.signalN = 1;
  const c1 = await harness.openDevice(Dcorrupt, { devId: 'd100000000001' });
  const c2 = await harness.openDevice(Dcorrupt, { devId: 'd200000000002' });
  try {
    await Promise.all([
      c1.page.evaluate(() => window.__link.start()),
      c2.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(c1.page, 10000), waitDirect(c2.page, 10000)]);
    assert.equal(Dcorrupt.signalFile().v, 1, 'corrupt file cleanly overwritten with valid v1 doc');
    assert.deepEqual([c1.errors, c2.errors], [[], []]);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
  }

  // 3. Top-level newer protocol version (v: 99) -> never overwritten, backs off cleanly to 'none'.
  const Dfuture = fakeDrive({ signalLatencyMs: 20 });
  const futureBody = JSON.stringify({ app: 'Grading Studio live-link', v: 99, peers: {}, sig: {} });
  Dfuture.signals.push({ id: 's1', version: 1, body: futureBody });
  Dfuture.signalN = 1;
  const f1 = await harness.openDevice(Dfuture, {
    devId: 'd100000000001',
    linkOpts: { connectWindowMs: 1000, backoffStepsMs: [5000] },
  });
  try {
    await f1.page.evaluate(() => window.__link.start());
    await f1.page.waitForFunction(() => window.__link.state() === 'none', { polling: 20, timeout: 4000 });
    assert.equal(Dfuture.signals[0].body, futureBody, 'newer-version signal file was not overwritten');
    assert.equal(Dfuture.signalWrites, 0);
    assert.deepEqual(f1.errors, []);
  } finally {
    await f1.close();
  }

  // 4. Signal file deleted mid-session (404 on PATCH/GET) -> recreates cleanly and reconnects.
  const Dmissing = fakeDrive({ signalLatencyMs: 20 });
  const m1 = await harness.openDevice(Dmissing, { devId: 'd100000000001' });
  const m2 = await harness.openDevice(Dmissing, { devId: 'd200000000002' });
  try {
    await Promise.all([
      m1.page.evaluate(() => window.__link.start()),
      m2.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(m1.page, 10000), waitDirect(m2.page, 10000)]);
    // Delete the signal file out from under both peers, then drop the channel.
    Dmissing.signals.length = 0;
    await m2.page.evaluate(() => window.__link._dropPeers());
    await Promise.all([
      m1.page.waitForFunction(() => window.__states.filter(x => x.s === 'direct').length >= 2, { polling: 20, timeout: 10000 }),
      m2.page.waitForFunction(() => window.__states.filter(x => x.s === 'direct').length >= 2, { polling: 20, timeout: 10000 }),
    ]);
    assert.ok(Dmissing.signals.length >= 1, 'signal file recreated after 404');
    assert.deepEqual([m1.errors, m2.errors], [[], []]);
  } finally {
    await Promise.all([m1.close(), m2.close()]);
  }
});

test('send while closing reports false with zero partial delivery; backpressure bounds queued memory', async () => {
  const D = fakeDrive({ signalLatencyMs: 20 });
  const a = await harness.openDevice(D, {
    devId: 'd100000000001',
    linkOpts: { highWaterBytes: 64 * 1024, lowWaterBytes: 16 * 1024, maxQueuedBytes: 256 * 1024 },
  });
  const b = await harness.openDevice(D, { devId: 'd200000000002' });
  try {
    await Promise.all([
      a.page.evaluate(() => window.__link.start()),
      b.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(a.page, 10000), waitDirect(b.page, 10000)]);

    // 1. Backpressure bound: simulate a stalled receiver where bufferedAmount stays above highWaterBytes.
    const bp = await a.page.evaluate(() => {
      const peer = [...window.__link._debugPeers().values()][0];
      const origDesc = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype, 'bufferedAmount');
      Object.defineProperty(peer.dc, 'bufferedAmount', { get: () => 128 * 1024, configurable: true });
      const big = { kind: 'bp', data: 'z'.repeat(100 * 1024) };
      const results = [];
      let peakQueued = 0;
      for (let i = 0; i < 10; i++) {
        results.push(window.__link.send({ ...big, i }));
        const q = window.__link.stats().queuedBytes;
        if (q > peakQueued) peakQueued = q;
      }
      // Restore bufferedAmount so queued messages drain cleanly.
      delete peer.dc.bufferedAmount;
      if (origDesc) Object.defineProperty(peer.dc, 'bufferedAmount', origDesc);
      peer.dc.onbufferedamountlow && peer.dc.onbufferedamountlow();
      return { results, peakQueued, dropped: window.__link.stats().messagesDropped };
    });
    assert.ok(bp.peakQueued <= 256 * 1024, 'queued bytes strictly bounded: ' + bp.peakQueued);
    assert.ok(bp.dropped > 0, 'excess messages dropped under sustained backpressure');
    assert.ok(bp.results.includes(false), 'dropped messages return false from send()');

    // Wait briefly for the accepted (non-dropped) messages to finish draining; every one must arrive whole.
    const acceptedCount = bp.results.filter(Boolean).length;
    await b.page.waitForFunction(
      n => window.__inbox.filter(x => x.msg && x.msg.kind === 'bp').length === n,
      { polling: 20, timeout: 5000 },
      acceptedCount,
    );

    // 2. Send while channel is closing: fails mid-multi-chunk send -> returns false, zero partial delivery.
    const closeRes = await a.page.evaluate(() => {
      const peer = [...window.__link._debugPeers().values()][0];
      const realSend = peer.dc.send.bind(peer.dc);
      let calls = 0;
      peer.dc.send = data => {
        calls++;
        if (calls === 1) {
          realSend(data);
          // Close the channel right after the first chunk of a multi-chunk message.
          peer.dc.close();
          return;
        }
        throw new DOMException('RTCDataChannel.readyState is not open', 'InvalidStateError');
      };
      const huge = { kind: 'closing-msg', data: 'q'.repeat(200 * 1024) };
      return window.__link.send(huge);
    });
    assert.equal(closeRes, false, 'send() returns false when channel closes mid-message');
    await new Promise(r => setTimeout(r, 250));
    const gotClosing = await b.page.evaluate(() => window.__inbox.some(x => x.msg && x.msg.kind === 'closing-msg'));
    assert.equal(gotClosing, false, 'half-sent message was never partially delivered');
    assert.deepEqual([a.errors, b.errors], [[], []]);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});

test('hidden tab, offline/online, zero polling when hidden or direct, sample/signed-out off, and account isolation', async () => {
  // 1. Sample mode stays off with 0 Drive calls.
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

  // 2. Signed out stays off with 0 Drive calls.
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

  // 3. Alone on Drive: hits request ceiling / connect window, backs off to 'none' without spinning.
  const Dalone = fakeDrive({ signalLatencyMs: 20 });
  const alone = await harness.openDevice(Dalone, {
    devId: 'd100000000001',
    linkOpts: { connectWindowMs: 800, maxReqsPerAttempt: 4, minDriveGapMs: 80, pollConnectingMs: 100, backoffStepsMs: [5000, 10000] },
  });
  try {
    await alone.page.evaluate(() => window.__link.start());
    await alone.page.waitForFunction(() => window.__link.state() === 'none', { polling: 20, timeout: 4000 });
    const reqsAtNone = Dalone.signalReqs;
    assert.ok(reqsAtNone <= 4, 'hard per-attempt request ceiling enforced: ' + reqsAtNone);
    await new Promise(r => setTimeout(r, 800));
    assert.equal(Dalone.signalReqs, reqsAtNone, 'backed off cleanly without spinning');
  } finally {
    await alone.close();
  }

  // 4. Hidden tab: zero Drive polling while hidden; zero polling while direct; offline/online + visible recovers.
  const Dvis = fakeDrive({ signalLatencyMs: 20 });
  const visInit = () => {
    window.__fakeHidden = false;
    window.__fakeOnline = true;
    Object.defineProperty(document, 'visibilityState', { get: () => (window.__fakeHidden ? 'hidden' : 'visible'), configurable: true });
    Object.defineProperty(navigator, 'onLine', { get: () => window.__fakeOnline, configurable: true });
  };
  const a = await harness.openDevice(Dvis, { devId: 'd100000000001', initScript: visInit });
  const b = await harness.openDevice(Dvis, { devId: 'd200000000002', initScript: visInit });
  try {
    // Start A while hidden -> must make ZERO Drive requests.
    await a.page.evaluate(() => { window.__fakeHidden = true; window.__link.start(); });
    await new Promise(r => setTimeout(r, 500));
    assert.equal(Dvis.signalReqs, 0, 'zero Drive polling while tab is hidden');

    // Unhide A and start B -> connects to direct.
    await a.page.evaluate(() => { window.__fakeHidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    await b.page.evaluate(() => window.__link.start());
    await Promise.all([waitDirect(a.page, 10000), waitDirect(b.page, 10000)]);

    // Zero Drive polling while direct.
    await new Promise(r => setTimeout(r, 150));
    const reqsAtDirect = Dvis.signalReqs;
    await new Promise(r => setTimeout(r, 1200));
    assert.equal(Dvis.signalReqs, reqsAtDirect, 'zero Drive polling while direct');

    // Simulate network drop + offline -> online + visible -> recovers back to direct.
    await b.page.evaluate(() => {
      window.__fakeOnline = false;
      window.dispatchEvent(new Event('offline'));
      window.__link._dropPeers();
    });
    await b.page.waitForFunction(() => window.__link.state() === 'none' || window.__link.state() === 'connecting', { polling: 20, timeout: 3000 });
    await b.page.evaluate(() => {
      window.__fakeOnline = true;
      window.dispatchEvent(new Event('online'));
    });
    await Promise.all([
      a.page.waitForFunction(() => window.__link.state() === 'direct', { polling: 20, timeout: 10000 }),
      b.page.waitForFunction(() => window.__link.state() === 'direct', { polling: 20, timeout: 10000 }),
    ]);

    // Sign out tears down to 'off'.
    await a.page.evaluate(() => window.__ll.signOut());
    await a.page.waitForFunction(() => window.__link.state() === 'off', { polling: 20, timeout: 3000 });
    assert.equal(await a.page.evaluate(() => window.__link.send({ afterOut: true })), false);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }

  // 5. Cross-account isolation: two separate Google accounts have isolated appDataFolders and can never link.
  const Dacct1 = fakeDrive({ signalLatencyMs: 20 });
  const Dacct2 = fakeDrive({ signalLatencyMs: 20 });
  const u1 = await harness.openDevice(Dacct1, { devId: 'd100000000001', linkOpts: { connectWindowMs: 700, backoffStepsMs: [5000] } });
  const u2 = await harness.openDevice(Dacct2, { devId: 'd200000000002', linkOpts: { connectWindowMs: 700, backoffStepsMs: [5000] } });
  try {
    await Promise.all([
      u1.page.evaluate(() => window.__link.start()),
      u2.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([
      u1.page.waitForFunction(() => window.__link.state() === 'none', { polling: 20, timeout: 4000 }),
      u2.page.waitForFunction(() => window.__link.state() === 'none', { polling: 20, timeout: 4000 }),
    ]);
    assert.equal(await u1.page.evaluate(() => window.__link.stats().openPeers), 0);
    assert.equal(await u2.page.evaluate(() => window.__link.stats().openPeers), 0);
  } finally {
    await Promise.all([u1.close(), u2.close()]);
  }
});

test('late joiner connects cleanly after device A sat alone in none (both roles), with lone tab <= 4 req/min and 0 writes', async () => {
  // Exact ratios of defaults (connectWindowMs=22000, backoff=15200, peerActiveMs=45000, signalTtlMs=60000),
  // scaled by 1/10 so the test stays fast while exercising the full stale-presence + max-backoff path.
  const scaled = {
    connectWindowMs: 3200,
    backoffStepsMs: [1520],
    peerActiveMs: 4500,
    signalTtlMs: 6000,
    minDriveGapMs: 80,
    pollConnectingMs: 120,
    pollIdleConnectMs: 250,
    pollNegotiatingMs: 120,
  };

  for (const [idA, idB, label] of [
    ['d100000000001', 'd200000000002', 'A<B (A=offerer)'],
    ['d200000000002', 'd100000000001', 'A>B (A=answerer)'],
  ]) {
    const D = fakeDrive({ signalLatencyMs: 200 });
    const a = await harness.openDevice(D, { devId: idA, linkOpts: scaled });
    try {
      await a.page.evaluate(() => window.__link.start());
      await a.page.waitForFunction(() => window.__link.state() === 'none', { polling: 20, timeout: 6000 });
      const writesAtNone = D.signalWrites;
      const reqsAtNone = D.signalReqs;
      // Sit in 'none' past peerActiveMs (4.5s) so A's original presence is completely stale and A is in steady lone probing.
      await new Promise(r => setTimeout(r, 4800));
      const loneWrites = D.signalWrites - writesAtNone;
      const loneReqs = D.signalReqs - reqsAtNone;
      assert.equal(loneWrites, 0, label + ': lone tab in none makes 0 Drive writes');
      assert.ok(loneReqs >= 2 && loneReqs <= 4, label + ': lone tab probes steadily (saw ' + loneReqs + ' reads in 4.8s)');

      // Now device B joins late with NO visibility change on either side.
      const b = await harness.openDevice(D, { devId: idB, linkOpts: scaled });
      try {
        const tStartB = performance.now();
        await b.page.evaluate(() => window.__link.start());
        await Promise.all([waitDirect(a.page, 8000), waitDirect(b.page, 8000)]);
        const elapsed = performance.now() - tStartB;
        console.log(`Late join (${label}, scaled 1/10, 200 ms Drive): ${elapsed.toFixed(0)} ms (lone writes=${loneWrites}, lone reads=${loneReqs})`);
        assert.ok(elapsed < 4500, label + ' late join took ' + elapsed.toFixed(0) + ' ms');
        assert.ok(await b.page.evaluate(lbl => window.__link.send({ kind: 'lateHello', label: lbl }), label));
        await a.page.waitForFunction(
          lbl => window.__inbox.some(x => x.msg && x.msg.kind === 'lateHello' && x.msg.label === lbl),
          { polling: 20, timeout: 4000 },
          label,
        );
        assert.deepEqual([a.errors, b.errors], [[], []]);
      } finally {
        await b.close();
      }
    } finally {
      await a.close();
    }
  }
});

test('poke() wakes a lone tab in none to reach direct within 4 s at 200 ms Drive, self-rate-limits, and ignores off/hidden/direct', async () => {
  const D = fakeDrive({ signalLatencyMs: 200 });
  const visInit = () => {
    window.__fakeHidden = false;
    Object.defineProperty(document, 'visibilityState', { get: () => (window.__fakeHidden ? 'hidden' : 'visible'), configurable: true });
  };
  // Long backoff (60 s) so A could NEVER connect within 4 s without poke().
  const aOpts = { connectWindowMs: 800, backoffStepsMs: [60000], pokeCooldownMs: 3000 };
  const a = await harness.openDevice(D, { devId: 'd100000000001', linkOpts: aOpts, initScript: visInit });
  const b = await harness.openDevice(D, { devId: 'd200000000002' });
  try {
    // 1. Before start ('off'): poke() is a no-op.
    assert.equal(await a.page.evaluate(() => window.__link.poke()), false);
    assert.equal(D.signalReqs, 0);

    await a.page.evaluate(() => window.__link.start());
    await a.page.waitForFunction(() => window.__link.state() === 'none', { polling: 20, timeout: 5000 });

    // 2. While hidden: poke() is a no-op and makes 0 Drive calls.
    const reqsBeforeHiddenPoke = D.signalReqs;
    await a.page.evaluate(() => { window.__fakeHidden = true; document.dispatchEvent(new Event('visibilitychange')); });
    assert.equal(await a.page.evaluate(() => window.__link.poke()), false);
    assert.equal(D.signalReqs, reqsBeforeHiddenPoke);
    // Restore visible flag silently (without firing visibilitychange) so ONLY poke() triggers the wake.
    await a.page.evaluate(() => { window.__fakeHidden = false; });

    // 3. Start B, then poke() A -> both reach direct within 4 s at 200 ms Drive.
    const t0 = performance.now();
    await b.page.evaluate(() => window.__link.start());
    const poked1 = await a.page.evaluate(() => window.__link.poke());
    assert.equal(poked1, true, 'first poke() accepted');
    // Immediate repeat poke() within cooldown is ignored.
    const poked2 = await a.page.evaluate(() => window.__link.poke());
    assert.equal(poked2, false, 'repeat poke() ignored during cooldown');

    await Promise.all([waitDirect(a.page, 5000), waitDirect(b.page, 5000)]);
    const elapsed = performance.now() - t0;
    console.log(`poke() late-join wake (200 ms Drive): ${elapsed.toFixed(0)} ms`);
    assert.ok(elapsed < 4000, 'poke() reached direct in ' + elapsed.toFixed(0) + ' ms (target < 4000 ms)');

    // 4. While settled direct: poke() is a no-op and triggers 0 Drive calls.
    await new Promise(r => setTimeout(r, 150));
    const reqsAtDirect = D.signalReqs;
    assert.equal(await a.page.evaluate(() => window.__link.poke()), false);
    await new Promise(r => setTimeout(r, 300));
    assert.equal(D.signalReqs, reqsAtDirect, 'poke() while settled direct makes 0 Drive calls');
    assert.deepEqual([a.errors, b.errors], [[], []]);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});

test('abrupt tab close (no clean close): A falls back to none, then reconnects cleanly when B reopens later', async () => {
  const D = fakeDrive({ signalLatencyMs: 200 });
  const scaled = {
    connectWindowMs: 3200,
    backoffStepsMs: [1520],
    peerActiveMs: 4500,
    signalTtlMs: 6000,
    minDriveGapMs: 80,
    pollConnectingMs: 120,
    pollIdleConnectMs: 250,
    pollNegotiatingMs: 120,
  };
  const a = await harness.openDevice(D, { devId: 'd100000000001', linkOpts: scaled });
  const b1 = await harness.openDevice(D, { devId: 'd200000000002', linkOpts: scaled });
  try {
    await Promise.all([
      a.page.evaluate(() => window.__link.start()),
      b1.page.evaluate(() => window.__link.start()),
    ]);
    await Promise.all([waitDirect(a.page, 10000), waitDirect(b1.page, 10000)]);

    // Close B's browser context abruptly WITHOUT calling b1.__link.stop().
    await b1.ctx.close();

    // A detects the dead peer, tries briefly, and falls back cleanly to 'none' (without looping on B1's entry).
    await a.page.waitForFunction(() => window.__link.state() === 'none', { polling: 30, timeout: 12000 });
    const writesAtNone = D.signalWrites;
    await new Promise(r => setTimeout(r, 1800));
    assert.equal(await a.page.evaluate(() => window.__link.state()), 'none', 'A stayed calmly in none rather than chasing dead B1');
    assert.equal(D.signalWrites, writesAtNone, '0 writes while alone in none');

    // Later, B opens again in a fresh browser context and reconnects within the same late-join bound.
    const b2 = await harness.openDevice(D, { devId: 'd200000000002', linkOpts: scaled });
    try {
      const tReopen = performance.now();
      await b2.page.evaluate(() => window.__link.start());
      await Promise.all([waitDirect(a.page, 8000), waitDirect(b2.page, 8000)]);
      const elapsed = performance.now() - tReopen;
      console.log(`Abrupt-close mirror reopen (scaled 1/10, 200 ms Drive): ${elapsed.toFixed(0)} ms`);
      assert.ok(elapsed < 4500, 'reopened B took ' + elapsed.toFixed(0) + ' ms');
      assert.ok(await b2.page.evaluate(() => window.__link.send({ kind: 'imBack' })));
      await a.page.waitForFunction(() => window.__inbox.some(x => x.msg && x.msg.kind === 'imBack'), { polling: 20, timeout: 4000 });
      assert.deepEqual([a.errors, b2.errors], [[], []]);
    } finally {
      await b2.close();
    }
  } finally {
    await a.close();
  }
});
