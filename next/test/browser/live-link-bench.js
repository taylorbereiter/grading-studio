// Browser benchmark & test harness for next/src/whole/live-link.js.
// Runs two isolated Chrome browser contexts (laptop + phone) connected only via a fake
// Google Drive appDataFolder (with realistic 200 ms latency) and WebRTC data channels.
//
// Runnable directly as one command:
//   node next/test/browser/live-link-bench.js
// Or imported by next/test/browser/live-link.test.js.
const http = require('http');
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const { launch } = require('../../../test/helpers/chrome.js');
const { fakeDrive } = require('./fakedrive.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const NEXT = path.join(ROOT, 'next');

const THRESHOLDS = {
  smallMedianMs: 50,
  smallP95Ms: 150,
  mediumMedianMs: 50,
  mediumP95Ms: 150,
  connectMs: 3000,
  reconnectMs: 2000,
};

function statsOf(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return { median: 0, p95: 0, worst: 0, min: 0, n: 0 };
  const pct = p => {
    const idx = Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
    return sorted[idx];
  };
  const mid = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  return {
    min: sorted[0],
    median: mid,
    p95: pct(0.95),
    worst: sorted[n - 1],
    n,
  };
}

function fmt(ms) {
  return ms < 10 ? ms.toFixed(2) + ' ms' : ms.toFixed(1) + ' ms';
}

async function buildBundle() {
  const site = require(path.join(ROOT, 'site.json'));
  const entrySrc = `
    export * from ${JSON.stringify(path.join(NEXT, 'src/whole/live-link.js'))};
    export { G, setEmail, signOut, changed as googleChanged } from ${JSON.stringify(path.join(NEXT, 'src/whole/google.js'))};
    export { start as startLock } from ${JSON.stringify(path.join(NEXT, 'src/shared/lock.js'))};
    export { devId } from ${JSON.stringify(path.join(NEXT, 'src/shared/tabs.js'))};
    export { sampleOn } from ${JSON.stringify(path.join(NEXT, 'src/app/sample.js'))};
  `;
  const res = await esbuild.build({
    stdin: { contents: entrySrc, resolveDir: ROOT, loader: 'js' },
    bundle: true,
    write: false,
    format: 'esm',
    target: ['chrome109', 'safari16'],
    define: {
      __GS_GCID__: JSON.stringify(site.googleClientId || 'test.apps.googleusercontent.com'),
    },
    logLevel: 'warning',
  });
  return res.outputFiles[0].text;
}

async function createHarness() {
  const bundleJs = await buildBundle();
  const sampleJs = fs.readFileSync(path.join(ROOT, 'src/samplemode.js'), 'utf8');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Live Link Harness</title>
<script>${sampleJs}</script>
</head><body>
<script type="module">
import * as LL from '/live-link-bundle.js';
window.__ll = LL;
window.__llReady = true;
</script>
</body></html>`;

  const srv = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    if (p === '/blank') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><title>blank</title>');
    }
    if (p === '/harness.html' || p === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    if (p === '/live-link-bundle.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(bundleJs);
    }
    res.writeHead(404);
    res.end();
  });

  const url = await new Promise(resolve => {
    srv.listen(0, '127.0.0.1', () => {
      srv.unref();
      resolve('http://localhost:' + srv.address().port + '/');
    });
  });

  // chrome.js maps non-localhost hostnames to ~NOTFOUND, which blocks *.local mDNS resolution
  // in headless loopback tests; disable mDNS IP hiding so the two isolated contexts connect locally.
  const browser = await launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });

  async function openPageInContext(ctx, D, { signedIn = true, devId = null, sample = false, linkOpts = {}, initScript = null } = {}) {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text() + (m.location().url || ''))) errors.push(m.text());
    });
    await page.setBypassServiceWorker(true);
    if (initScript) await page.evaluateOnNewDocument(initScript);
    await D.hook(page);
    await page.goto(url + 'blank');
    await page.evaluate((signedInVal, devIdVal, sampleVal) => {
      if (sampleVal) {
        localStorage.setItem('gs.sampleOn', '1');
        localStorage.setItem('sample:gs.sampleBuilt', '1');
      }
      if (signedInVal) {
        localStorage.setItem('gs.gEmail', JSON.stringify('teacher@example.com'));
        sessionStorage.setItem('gs.gTok', JSON.stringify({
          t: 'tok-live-bench',
          exp: Date.now() + 3600 * 1000,
          scope: 'https://www.googleapis.com/auth/drive.appdata',
        }));
      }
      if (devIdVal) localStorage.setItem('gsc.dev', devIdVal);
    }, signedIn, devId, sample);
    await page.goto(url + 'harness.html');
    await page.waitForFunction(() => window.__llReady === true);
    await page.evaluate(async opts => {
      await window.__ll.startLock().catch(() => {});
      window.__states = [];
      window.__inbox = [];
      window.__link = window.__ll.createLiveLink(opts);
      window.__link.onState(s => window.__states.push({ s, t: performance.timeOrigin + performance.now() }));
      window.__link.onMessage((msg, meta) => {
        const at = performance.timeOrigin + performance.now();
        if (msg && msg.__bench === 'cal') {
          window.__link.send({ __bench: 'calAck', id: msg.id, peerRecvAt: at });
          return;
        }
        if (msg && msg.__bench === 'calAck') {
          const cb = window.__calWaiters && window.__calWaiters.get(msg.id);
          if (cb) {
            window.__calWaiters.delete(msg.id);
            cb({ peerRecvAt: msg.peerRecvAt, ackAt: at });
          }
          return;
        }
        if (msg && msg.__bench === 'payload') {
          window.__rxMap = window.__rxMap || new Map();
          const prev = window.__rxMap.get(msg.id);
          window.__rxMap.set(msg.id, {
            at,
            len: typeof msg.body === 'string' ? msg.body.length : JSON.stringify(msg.body).length,
            checksum: msg.checksum,
            actualChecksum: computeCheck(msg.body),
            dups: (prev ? prev.dups + 1 : 0),
          });
          if (msg.ack) window.__link.send({ __bench: 'ack', id: msg.id, peerRecvAt: at });
          return;
        }
        if (msg && msg.__bench === 'ack') {
          const cb = window.__ackWaiters && window.__ackWaiters.get(msg.id);
          if (cb) {
            window.__ackWaiters.delete(msg.id);
            cb({ peerRecvAt: msg.peerRecvAt, ackAt: at });
          }
          return;
        }
        window.__inbox.push({ msg, meta, at });
      });

      function computeCheck(body) {
        if (typeof body === 'string') return body.length + ':' + body.charCodeAt(0) + ':' + body.charCodeAt(body.length - 1);
        const s = JSON.stringify(body);
        return s.length + ':' + s.charCodeAt(0) + ':' + s.charCodeAt(s.length - 1);
      }
      window.__computeCheck = computeCheck;
    }, linkOpts);

    return {
      ctx,
      page,
      errors,
      async closePage() {
        try { await page.evaluate(() => window.__link && window.__link.stop()); } catch {}
        await page.close();
      },
      async close() {
        try { await page.evaluate(() => window.__link && window.__link.stop()); } catch {}
        await ctx.close();
      },
    };
  }

  async function openDevice(D, opts = {}) {
    const ctx = await browser.createBrowserContext();
    return openPageInContext(ctx, D, opts);
  }

  async function close() {
    await browser.close();
    await new Promise(r => { srv.closeAllConnections(); srv.close(r); });
  }

  return { url, browser, openDevice, openPageInContext, close };
}

async function waitDirect(page, timeoutMs = 15000) {
  await page.waitForFunction(() => window.__link && window.__link.state() === 'direct', { polling: 10, timeout: timeoutMs });
}

async function calibrateClock(laptop, phone, rounds = 12) {
  return laptop.evaluate(async n => {
    window.__calWaiters = new Map();
    const offsets = [];
    for (let i = 1; i <= n; i++) {
      const p = new Promise(resolve => window.__calWaiters.set(i, resolve));
      const t0 = performance.timeOrigin + performance.now();
      window.__link.send({ __bench: 'cal', id: i });
      const { peerRecvAt, ackAt } = await p;
      const mid = (t0 + ackAt) / 2;
      offsets.push(peerRecvAt - mid);
    }
    offsets.sort((a, b) => a - b);
    const k = offsets.length;
    return k % 2 ? offsets[(k - 1) / 2] : (offsets[k / 2 - 1] + offsets[k / 2]) / 2;
  }, rounds);
}

// Generate synthetic student-record-shaped payloads of approximate target byte size.
function makePayloadSpec(kind) {
  if (kind === 'small') return { kind: 'small', targetBytes: 1024 };
  if (kind === 'medium') return { kind: 'medium', targetBytes: 50 * 1024 };
  return { kind: 'large', targetBytes: 500 * 1024 };
}

async function measureSequential(laptop, phone, kind, count, clockOffset, idBase) {
  const spec = makePayloadSpec(kind);
  const res = await laptop.evaluate(async (specIn, n, baseId) => {
    window.__ackWaiters = new Map();

    // Build realistic made-up grading record payload of target size.
    function makeBody(k, target, idx) {
      if (k === 'small') {
        const pad = 'x'.repeat(Math.max(0, target - 160));
        return { student: 'Student ' + idx, score: 17.5, comment: 'Clear argument and evidence.', pad };
      }
      // Medium / large: made-up ink strokes on a paper.
      const strokes = [];
      let approx = 80;
      let s = 0;
      while (approx < target) {
        const pts = [];
        for (let j = 0; j < 20; j++) pts.push([(s * 13 + j * 7) % 800, (s * 17 + j * 5) % 1000, 0.65]);
        strokes.push({ c: 'red', w: 2, p: 0, pts });
        approx += 340;
        s++;
      }
      return { student: 'Student ' + idx, score: 18, strokes };
    }

    const body = makeBody(specIn.kind, specIn.targetBytes, 0);
    const bytes = new TextEncoder().encode(JSON.stringify(body)).byteLength;
    const checksum = window.__computeCheck(body);

    // Warmup 3 messages.
    for (let w = 0; w < 3; w++) {
      const id = baseId + w;
      const done = new Promise(resolve => window.__ackWaiters.set(id, resolve));
      window.__link.send({ __bench: 'payload', id, ack: true, checksum, body });
      await done;
    }

    const samples = [];
    for (let i = 0; i < n; i++) {
      const id = baseId + 100 + i;
      const done = new Promise(resolve => window.__ackWaiters.set(id, resolve));
      const tSend = performance.timeOrigin + performance.now();
      const ok = window.__link.send({ __bench: 'payload', id, ack: true, checksum, body });
      if (!ok) throw new Error('send returned false during sequential benchmark');
      const { peerRecvAt, ackAt } = await done;
      samples.push({ id, tSend, peerRecvAt, rtt: ackAt - tSend });
    }
    return { bytes, samples };
  }, spec, count, idBase);

  const rxCheck = await phone.evaluate((baseId, n) => {
    let bad = 0;
    let dups = 0;
    let missing = 0;
    for (let i = 0; i < n; i++) {
      const rec = window.__rxMap && window.__rxMap.get(baseId + 100 + i);
      if (!rec) { missing++; continue; }
      if (rec.checksum !== rec.actualChecksum) bad++;
      dups += rec.dups;
    }
    return { bad, dups, missing };
  }, idBase, count);

  const oneWay = res.samples.map(s => Math.max(0, (s.peerRecvAt - clockOffset) - s.tSend));
  const rtts = res.samples.map(s => s.rtt);
  return {
    kind,
    bytes: res.bytes,
    oneWay: statsOf(oneWay),
    rtt: statsOf(rtts),
    integrity: rxCheck,
  };
}

async function measureBurst(laptop, phone, clockOffset, idBase) {
  const count = 20;
  const intervalMs = 50; // 20 messages in 1 second

  const sent = await laptop.evaluate(async (n, gapMs, baseId) => {
    const smallBody = { student: 'Burst Small', score: 19, comment: 'Strong work.', pad: 'a'.repeat(850) };
    const medBody = {
      student: 'Burst Ink',
      strokes: Array.from({ length: 70 }, (_, s) => ({
        c: 'red',
        w: 2,
        pts: Array.from({ length: 20 }, (__, j) => [(s * 11 + j * 5) % 800, (s * 19 + j * 3) % 1000, 0.7]),
      })),
    };
    const smallCheck = window.__computeCheck(smallBody);
    const medCheck = window.__computeCheck(medBody);

    const tStart = performance.now();
    const out = [];
    for (let i = 0; i < n; i++) {
      const target = tStart + i * gapMs;
      while (performance.now() < target) {
        const rem = target - performance.now();
        if (rem > 4) await new Promise(r => setTimeout(r, Math.floor(rem - 2)));
      }
      const id = baseId + i;
      const isMed = i % 2 === 1;
      const body = isMed ? medBody : smallBody;
      const checksum = isMed ? medCheck : smallCheck;
      const tSend = performance.timeOrigin + performance.now();
      const ok = window.__link.send({ __bench: 'payload', id, ack: false, checksum, body });
      if (!ok) throw new Error('send returned false during burst at ' + i);
      out.push({ id, tSend });
    }
    return out;
  }, count, intervalMs, idBase);

  // Wait for all 20 to arrive on phone.
  await phone.waitForFunction(
    (baseId, n) => {
      if (!window.__rxMap) return false;
      for (let i = 0; i < n; i++) if (!window.__rxMap.has(baseId + i)) return false;
      return true;
    },
    { polling: 10, timeout: 10000 },
    idBase,
    count,
  );

  const rx = await phone.evaluate((baseId, n) => {
    const rows = [];
    let bad = 0;
    let dups = 0;
    for (let i = 0; i < n; i++) {
      const r = window.__rxMap.get(baseId + i);
      rows.push(r.at);
      if (r.checksum !== r.actualChecksum) bad++;
      dups += r.dups;
    }
    return { rows, bad, dups, missing: 0 };
  }, idBase, count);

  const latencies = sent.map((s, i) => Math.max(0, (rx.rows[i] - clockOffset) - s.tSend));
  return {
    oneWay: statsOf(latencies),
    integrity: { bad: rx.bad, dups: rx.dups, missing: rx.missing },
  };
}

async function runBenchmark(harness, { connectTrials = 3, reconnectTrials = 3, driveLatencyMs = 200 } = {}) {
  const connectTimes = [];
  const connectDriveReqs = [];
  const reconnectTimes = [];
  const reconnectDriveReqs = [];
  let smallRes, mediumRes, largeRes, burstRes;

  let maxConcurrentDrivePerPage = 0;

  for (let trial = 0; trial < connectTrials; trial++) {
    const D = fakeDrive({ signalLatencyMs: driveLatencyMs });
    const laptop = await harness.openDevice(D, { devId: 'd100000000001' });
    const phone = await harness.openDevice(D, { devId: 'd200000000002' });
    try {
      const t0 = performance.now();
      await Promise.all([
        laptop.page.evaluate(() => window.__link.start()),
        phone.page.evaluate(() => window.__link.start()),
      ]);
      await Promise.all([waitDirect(laptop.page, 15000), waitDirect(phone.page, 15000)]);
      const elapsed = performance.now() - t0;
      connectTimes.push(elapsed);
      connectDriveReqs.push(D.signalReqs);

      // Run payload & burst & reconnect benchmarks on the last connect trial.
      if (trial === connectTrials - 1) {
        const offset = await calibrateClock(laptop.page, phone.page, 12);
        smallRes = await measureSequential(laptop.page, phone.page, 'small', 40, offset, 1000);
        mediumRes = await measureSequential(laptop.page, phone.page, 'medium', 30, offset, 2000);
        largeRes = await measureSequential(laptop.page, phone.page, 'large', 15, offset, 3000);
        burstRes = await measureBurst(laptop.page, phone.page, offset, 4000);

        // Reconnect trials after dropping the channel on one side.
        for (let rt = 0; rt < reconnectTrials; rt++) {
          const reqsBefore = D.signalReqs;
          const tDrop = performance.now();
          await phone.page.evaluate(() => window.__link._dropPeers());
          // Wait for phone to leave direct (or immediately start reconnecting), then both back to direct.
          await Promise.all([
            laptop.page.waitForFunction(
              () => window.__states.filter(x => x.s === 'direct').length >= 2 + (window.__reconnDone || 0),
              { polling: 10, timeout: 15000 },
            ),
            phone.page.waitForFunction(
              () => window.__states.filter(x => x.s === 'direct').length >= 2 + (window.__reconnDone || 0),
              { polling: 10, timeout: 15000 },
            ),
          ]);
          // Confirm a message actually gets through post-recovery.
          const probeId = 9000 + rt;
          await laptop.page.evaluate(async id => {
            window.__ackWaiters = window.__ackWaiters || new Map();
            const p = new Promise(resolve => window.__ackWaiters.set(id, resolve));
            const ok = window.__link.send({ __bench: 'payload', id, ack: true, checksum: window.__computeCheck('ok'), body: 'ok' });
            if (!ok) throw new Error('post-recovery send returned false');
            await p;
            window.__reconnDone = (window.__reconnDone || 0) + 1;
          }, probeId);
          await phone.page.evaluate(() => { window.__reconnDone = (window.__reconnDone || 0) + 1; });
          reconnectTimes.push(performance.now() - tDrop);
          reconnectDriveReqs.push(D.signalReqs - reqsBefore);
        }
      }
      if (D.signalMaxConcurrentPerPage > maxConcurrentDrivePerPage) {
        maxConcurrentDrivePerPage = D.signalMaxConcurrentPerPage;
      }
      if (laptop.errors.length || phone.errors.length) {
        throw new Error('Page errors: ' + JSON.stringify({ laptop: laptop.errors, phone: phone.errors }));
      }
    } finally {
      await laptop.close();
      await phone.close();
    }
  }

  return {
    driveLatencyMs,
    connect: statsOf(connectTimes),
    connectTrials: connectTimes,
    connectDriveReqs,
    small: smallRes,
    medium: mediumRes,
    large: largeRes,
    burst: burstRes,
    reconnect: statsOf(reconnectTimes),
    reconnectTrials: reconnectTimes,
    reconnectDriveReqs,
    maxConcurrentDrivePerPage,
  };
}

function formatBenchTable(r) {
  const lines = [
    '',
    `Live-Link Benchmark (fake Drive latency: ${r.driveLatencyMs} ms)`,
    '----------------------------------------------------------------------------',
    `Metric                              Median        p95           Worst`,
    '----------------------------------------------------------------------------',
    `Connect (both start -> direct)      ${fmt(r.connect.median).padEnd(14)}${fmt(r.connect.p95).padEnd(14)}${fmt(r.connect.worst)}  (Drive reqs: ${r.connectDriveReqs.join(',')})`,
    `Small (~${(r.small.bytes / 1024).toFixed(1)} KB, n=${r.small.oneWay.n})              ${fmt(r.small.oneWay.median).padEnd(14)}${fmt(r.small.oneWay.p95).padEnd(14)}${fmt(r.small.oneWay.worst)}`,
    `Medium (~${(r.medium.bytes / 1024).toFixed(0)} KB, n=${r.medium.oneWay.n})             ${fmt(r.medium.oneWay.median).padEnd(14)}${fmt(r.medium.oneWay.p95).padEnd(14)}${fmt(r.medium.oneWay.worst)}`,
    `Large (~${(r.large.bytes / 1024).toFixed(0)} KB, n=${r.large.oneWay.n})             ${fmt(r.large.oneWay.median).padEnd(14)}${fmt(r.large.oneWay.p95).padEnd(14)}${fmt(r.large.oneWay.worst)}`,
    `Burst (20 msgs/1s)                  ${fmt(r.burst.oneWay.median).padEnd(14)}${fmt(r.burst.oneWay.p95).padEnd(14)}${fmt(r.burst.oneWay.worst)}`,
    `Reconnect (drop -> direct + msg)    ${fmt(r.reconnect.median).padEnd(14)}${fmt(r.reconnect.p95).padEnd(14)}${fmt(r.reconnect.worst)}  (Drive reqs: ${r.reconnectDriveReqs.join(',')})`,
    '----------------------------------------------------------------------------',
  ];
  return lines.join('\n');
}

function checkThresholds(r) {
  const failures = [];
  if (r.connect.median >= THRESHOLDS.connectMs) failures.push(`connect median ${r.connect.median.toFixed(1)}ms >= ${THRESHOLDS.connectMs}ms`);
  if (r.reconnect.median >= THRESHOLDS.reconnectMs) failures.push(`reconnect median ${r.reconnect.median.toFixed(1)}ms >= ${THRESHOLDS.reconnectMs}ms`);
  if (r.small.oneWay.median >= THRESHOLDS.smallMedianMs) failures.push(`small median ${r.small.oneWay.median.toFixed(2)}ms >= ${THRESHOLDS.smallMedianMs}ms`);
  if (r.small.oneWay.p95 >= THRESHOLDS.smallP95Ms) failures.push(`small p95 ${r.small.oneWay.p95.toFixed(2)}ms >= ${THRESHOLDS.smallP95Ms}ms`);
  if (r.medium.oneWay.median >= THRESHOLDS.mediumMedianMs) failures.push(`medium median ${r.medium.oneWay.median.toFixed(2)}ms >= ${THRESHOLDS.mediumMedianMs}ms`);
  if (r.medium.oneWay.p95 >= THRESHOLDS.mediumP95Ms) failures.push(`medium p95 ${r.medium.oneWay.p95.toFixed(2)}ms >= ${THRESHOLDS.mediumP95Ms}ms`);
  for (const [name, m] of [['small', r.small], ['medium', r.medium], ['large', r.large], ['burst', r.burst]]) {
    if (m.integrity.bad || m.integrity.dups || m.integrity.missing) {
      failures.push(`${name} integrity error: ${JSON.stringify(m.integrity)}`);
    }
  }
  return failures;
}

if (require.main === module) {
  (async () => {
    const harness = await createHarness();
    try {
      const r = await runBenchmark(harness);
      console.log(formatBenchTable(r));
      const fails = checkThresholds(r);
      if (fails.length) {
        console.error('THRESHOLD FAILURES:\n  - ' + fails.join('\n  - '));
        process.exitCode = 1;
      } else {
        console.log('All benchmark thresholds passed.');
      }
    } finally {
      await harness.close();
    }
  })().catch(e => {
    console.error(e);
    process.exitCode = 1;
  });
}

module.exports = { createHarness, runBenchmark, formatBenchTable, checkThresholds, waitDirect, THRESHOLDS };
