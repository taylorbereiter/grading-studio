// GS_MARK_BENCH=1 node --test --test-name-pattern="marking latency|late join" next/test/browser/drive-live.test.js
// The same synthetic papers, two isolated browser stores and real UI edits
// for both runs. Only Drive is simulated (200 ms per request). The direct
// run uses Chromium's own RTCDataChannel, including the Drive handshake.
const assert = require('node:assert/strict');

const STROKES = 192;
const round = n => Math.round(n * 10) / 10;

// Count every Drive request, including signaling, across a real minute
// of viewing a paper without edits. Do not count CORS preflights.
async function requestMinute(t, D, pages, pause, mode = 'Linked') {
  for (const p of pages) await p.mouse.wheel({ deltaY: 1 });
  const start = Date.now();
  await pause(60000);
  for (const [i, p] of pages.entries()) {
    const calls = D.calls.filter(c => c.page === p && c.at >= start && c.at < start + 60000);
    const checks = calls.filter(c => c.paired).length;
    const label = pages.length === 1 ? 'One laptop' : mode + (i ? ' phone' : ' laptop');
    t.diagnostic(label + ': ' + calls.length + ' Drive requests/min, ' + checks + ' paired checks, ' +
      calls.filter(c => c.method !== 'GET').length + ' writes');
    assert.ok(calls.every(c => c.method === 'GET'), 'no idle writes');
    assert.ok(checks > 20 && checks <= 30, 'active checks at most once every two seconds');
    const probing = pages.length === 1 || mode === 'Drive only';
    assert.ok(calls.length - checks <= (probing ? 4 : 0), 'bounded handshake traffic');
  }
}

// Compare the same 60 clicks against two builds. Count failed attempts
// too, and report the tail after the minute so delaying an upload past
// the end of the measurement cannot make a build look cheaper.
async function steadyMinute(t, { a, b, D, point, pause, until, ink, count }) {
  await a.click('.mk-tools [data-tool="check"]');
  const first = D.writes, start = Date.now();
  let late = 0;
  for (let i = 0; i < 60; i++) {
    const target = start + 1000 * i;
    const xy = await point(a, 0, 70 + i % 10 * 48, 270 + Math.floor(i / 10) * 44);
    await pause(Math.max(0, target - Date.now()));
    late = Math.max(late, Date.now() - target);
    await a.mouse.click(...xy);
  }
  await pause(Math.max(0, start + 60000 - Date.now()));
  assert.equal(await ink(a), 60, 'every click made a mark');
  assert.ok(late < 750, 'one mark per second, worst delay ' + late + ' ms');
  await until(async () => count() === 60 && await ink(b) === 60, 'all 60 marks arrived and became durable', 15000);
  await pause(3000);
  assert.equal(count(), 60);
  assert.equal(await ink(b), 60);
  const minute = D.calls.filter(c => c.at >= start && c.at < start + 60000);
  const report = list => list.filter(c => c.written).length + ' grading writes, ' +
    list.filter(c => c.method !== 'GET').length + ' write attempts, ' + list.filter(c => c.method === 'GET').length + ' reads';
  for (const [p, label] of [[a, 'Laptop'], [b, 'Phone']]) t.diagnostic(label + ': ' + report(minute.filter(c => c.page === p)));
  t.diagnostic('Both devices in 60 s: ' + report(minute) + '. Including final catch-up: ' + (D.writes - first) + ' grading writes.');
}

// A short record for the first student. For the second, fill a page with
// pen strokes, leaving a strip in the middle for the teacher's new marks.
// The complete page travels with every new check on it.
function withInk(source, student, file) {
  const stores = structuredClone(source);
  const work = stores['grading-studio-keep'].stores.work[0][1];
  const marks = Array.from({ length: STROKES }, (_, i) => {
    const row = Math.floor(i / 8), top = (row < 12 ? 48 : 525) + (row % 12) * 18;
    const pts = Array.from({ length: 80 }, (_, j) => [
      round(50 + (i % 8) * 64 + j * 0.65),
      round(top + Math.sin((j + i) / 3) * 4 + Math.sin(j / 8) * 1.7),
    ]);
    return { t: 'pen', w: 1.4, color: '#b21e27', pts };
  });
  work.s[student] = { f: { [file]: { 0: marks } }, g: { rubric: [], points: '', comment: '' }, h: {}, v: { fixture: 1 } };
  return stores;
}

function stats(t, label, bytes, samples) {
  const sorted = [...samples].sort((a, b) => a - b), n = sorted.length;
  assert.ok(sorted.every(v => v >= 0), 'browser clocks agree');
  const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2;
  const p95 = sorted[Math.ceil(n * 0.95) - 1];
  t.diagnostic(label + ': ' + n + (n === 1 ? ' edit, ' : ' edits, ') + bytes + ' bytes, median ' + round(median) +
    ' ms, p95 ' + round(p95) + ' ms, max ' + round(sorted[n - 1]) + ' ms');
}

// Measure inside the two pages using the shared high-resolution epoch,
// up to the first rendering frame with the new score or changed pixels.
// Puppeteer's own polling and the subsequent save are outside the timing.
async function score(a, b, value, timeout) {
  const selector = '.mk-crit[data-row="0"] [data-v="' + value + '"]';
  await b.evaluate(selector => {
    window.sawScore = 0;
    function frame() {
      const button = document.querySelector(selector);
      if (button?.getAttribute('aria-pressed') === 'true') {
        window.sawScore = performance.timeOrigin + performance.now();
      } else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, selector);
  const start = await a.$eval(selector, el => {
    const at = performance.timeOrigin + performance.now();
    el.click();
    return at;
  });
  await b.waitForFunction(() => window.sawScore, { timeout });
  return (await b.evaluate(() => window.sawScore)) - start;
}

async function measure(t, { a, b, D, until, pick, point, watchInk, pause, id, keys, paths, n }) {
  const direct = D.real, mode = direct ? 'WebRTC' : 'Drive', scores = [], ink = [];
  const timeout = direct ? 1000 : 10000;
  const onDrive = i => D.file()?.work[id]?.s[keys[i]];
  const bytes = i => Buffer.byteLength(JSON.stringify(onDrive(i)));
  const onPage = async p => p.evaluate(() => __mark.state().pages[0].marks().length);
  const live = async () => (await Promise.all([a, b].map(p => p.evaluate(() => !!document.querySelector('[data-live=direct]'))))).every(Boolean);
  if (direct) await until(live, 'the two real channels connected', 40000);
  else assert.equal(await live(), false);
  const writes = D.writes;
  await a.evaluate(direct => {
    window.addEventListener('pointerdown', e => {
      if (e.target.matches('canvas')) window.edited = performance.timeOrigin + performance.now();
    }, true);
    if (!direct) return;
    // Let the transport take the message and then cut the channel at the
    // actual native send. No simulated receipt and no explicit sync call.
    const send = RTCDataChannel.prototype.send;
    window.transfers = 0;
    RTCDataChannel.prototype.send = function (data) {
      if ((data.byteLength || data.size || data.length) > 128) {
        window.transfers++;
        if (window.cut) { window.cut = false; window.dropped = true; this.close(); return; }
      }
      return send.call(this, data);
    };
  }, direct);
  for (let i = 0; i < n; i++) scores.push(await score(a, b, i % 2 ? 2 : 3, timeout));
  await until(() => onDrive(0)?.g.rubric[0] === (n % 2 ? 3 : 2), 'scores became durable');
  stats(t, mode + ' score', bytes(0), scores);
  await Promise.all([pick(a, 1), pick(b, 1)]);
  assert.equal(await onPage(b), STROKES);
  await a.click('.mk-tools [data-tool="check"]');
  async function add(i, limit) {
    const x = 105 + (i % 5) * 75, y = 300 + Math.floor(i / 5) * 45;
    const xy = await point(a, 0, x, y);
    await watchInk(b, 0, x, y);
    await a.mouse.click(...xy);
    try { await b.waitForFunction(() => window.sawInk, { timeout: limit }); }
    catch (e) {
      t.diagnostic('Miss at edit ' + (i + 1) + ', sender ' + await onPage(a) + ', receiver ' + await onPage(b) +
        ' marks, direct ' + await live() + ', frames sent ' + await a.evaluate(() => window.transfers));
      throw e;
    }
    return await b.evaluate(() => window.sawInk) - await a.evaluate(() => window.edited);
  }
  for (let i = 0; i < n; i++) ink.push(await add(i, timeout));
  const count = () => onDrive(1).f[paths[1]][0].length;
  await until(() => count() === STROKES + n, 'ink became durable');
  assert.equal(await onPage(b), STROKES + n);
  stats(t, mode + ' page of ink', bytes(1), ink);
  t.diagnostic(mode + ': ' + (D.writes - writes) + ' grading file writes for ' + (2 * n) + ' edits');
  if (!direct) return;
  assert.ok(await live());
  assert.ok(await a.evaluate(() => window.transfers) >= 2 * n, 'edits used native data-channel sends');
  assert.ok(Math.max(...scores, ...ink) < 1000, 'all direct edits under one second');
  const before = D.calls.length;
  await a.evaluate(() => { window.cut = true; });
  const fallback = await add(n, 10000);
  assert.ok(await a.evaluate(() => window.dropped), 'the link dropped at send');
  assert.ok(D.calls.slice(before).some(c => c.page === b && c.op === 'read'), 'Drive supplied the missed record');
  await pause(2300);
  assert.equal(count(), STROKES + n + 1);
  assert.equal(await onPage(a), count());
  assert.equal(await onPage(b), count(), 'the dropped edit arrived exactly once');
  t.diagnostic('Drop at native send to visible ink via Drive ' + round(fallback) + ' ms');
  await until(live, 'the real channel reconnected after the drop', 30000);
  const next = await add(n + 1, 1000);
  await until(() => count() === STROKES + n + 2, 'the first edit after reconnect also reached Drive');
  assert.equal(await onPage(b), count(), 'reconnection did not replay the dropped mark');
  t.diagnostic('Next edit after reconnect ' + round(next) + ' ms');
}

module.exports = { withInk, measure, requestMinute, steadyMinute };
