// Unit tests for live-link wire framing/reassembly and lazy-chunk budget check.
// All payloads are synthetic made-up data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..', '..');
const NEXT = path.join(__dirname, '..');

test('wire framing: small, medium and large JSON payloads round-trip whole', async () => {
  const wire = await import('../src/whole/live-link-wire.js');
  const rx = wire.createReassembler();

  const cases = [
    { kind: 'score', student: 'Avery Sample', score: 18.5, note: 'Clear thesis — nice!' },
    { kind: 'record', strokes: Array.from({ length: 400 }, (_, i) => [i, (i * 7) % 500, 0.5, '✓']) },
    { kind: 'big', data: 'x'.repeat(520 * 1024), nested: { ok: true, n: 42 } },
    null,
    [1, 'two', true, false, { u: '日本語テスト' }],
  ];

  for (let i = 0; i < cases.length; i++) {
    const frames = wire.encodeMessage(i + 1, cases[i], 16384);
    assert.ok(Array.isArray(frames) && frames.length >= 1);
    let delivered = null;
    for (let k = 0; k < frames.length; k++) {
      const res = rx.push(frames[k], 1000 + k);
      if (k < frames.length - 1) assert.equal(res, null, 'no partial delivery before last chunk');
      else delivered = res;
    }
    assert.ok(delivered && delivered.kind === 'message');
    assert.deepEqual(delivered.value, cases[i]);
  }
  assert.equal(rx.pendingCount(), 0);
});

test('wire framing: out-of-order reassembly, duplicate suppression and partial expiry', async () => {
  const wire = await import('../src/whole/live-link-wire.js');
  const rx = wire.createReassembler({ maxPartialAgeMs: 500 });

  const big = { kind: 'ink', pts: 'abcd'.repeat(12000) };
  const frames = wire.encodeMessage(7, big, 16384);
  assert.ok(frames.length >= 3);

  // Deliver out of order with a duplicated middle chunk.
  assert.equal(rx.push(frames[2], 100), null);
  assert.equal(rx.push(frames[0], 110), null);
  assert.equal(rx.push(frames[0], 120), null);
  const res = rx.push(frames[1], 130);
  assert.deepEqual(res.value, big);

  // Replaying the whole message must not duplicate delivery.
  for (const f of frames) assert.equal(rx.push(f, 200), null);

  // An incomplete message expires cleanly without ever delivering partially.
  const partialFrames = wire.encodeMessage(8, big, 16384);
  assert.equal(rx.push(partialFrames[0], 1000), null);
  assert.equal(rx.pendingCount(), 1);
  // Trigger prune with a new message arriving after maxPartialAgeMs.
  const partialFrames2 = wire.encodeMessage(9, big, 16384);
  assert.equal(rx.push(partialFrames2[0], 2000), null);
  assert.equal(rx.pendingCount(), 1, 'expired partial was dropped');
  // Late chunks of expired message 8 start fresh and cannot complete without chunk 0.
  assert.equal(rx.push(partialFrames[1], 2010), null);
  assert.equal(rx.push(partialFrames[2], 2020), null);
  rx.clear();
  assert.equal(rx.pendingCount(), 0);
});

test('wire framing: control frames, unknown versions and unserialisable inputs', async () => {
  const wire = await import('../src/whole/live-link-wire.js');
  const rx = wire.createReassembler();

  assert.equal(wire.WIRE_VERSION, 1);
  assert.deepEqual(rx.push(wire.encodeControl(wire.FRAME_PING, 99)), { kind: 'ping', id: 99 });
  assert.deepEqual(rx.push(wire.encodeControl(wire.FRAME_PONG, 99)), { kind: 'pong', id: 99 });

  // Frames with an unknown protocol version byte must be ignored cleanly.
  const valid = wire.encodeMessage(55, { ok: true })[0];
  const future = new Uint8Array(valid);
  future[0] = wire.WIRE_VERSION + 1;
  assert.equal(rx.push(future), null);
  const zeroVer = new Uint8Array(valid);
  zeroVer[0] = 0;
  assert.equal(rx.push(zeroVer), null);
  // Original valid version still delivers cleanly afterwards.
  assert.deepEqual(rx.push(valid).value, { ok: true });

  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(wire.encodeMessage(1, cyclic), null);
  assert.equal(wire.encodeMessage(2, undefined), null);
});

test('live-link exports the public seam including poke()', async () => {
  const ll = await import('../src/whole/live-link.js');
  for (const name of ['start', 'stop', 'poke', 'send', 'onMessage', 'state', 'onState', 'createLiveLink']) {
    assert.equal(typeof ll[name], 'function', 'exports ' + name);
  }
  assert.equal(ll.SIGNAL_VERSION, 1);
  assert.equal(ll.WIRE_VERSION, 1);
  // Calling poke() while stopped ('off') is a safe no-op returning false.
  assert.equal(ll.state(), 'off');
  assert.equal(ll.poke(), false);
});

test('live-link builds as a separate lazy chunk with zero growth to first load', async () => {
  const budgets = require('../budgets.json');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-livelink-budget-'));
  const gz = buf => zlib.gzipSync(buf, { level: 9 }).length;

  try {
    const outDir = path.join(tmpDir, 'out');
    const wrapper = path.join(tmpDir, 'entry-with-lazy.js');
    fs.writeFileSync(
      wrapper,
      `export * from ${JSON.stringify(path.join(NEXT, 'src/main.js'))};\n` +
      `export const loadLiveLink = () => import(${JSON.stringify(path.join(NEXT, 'src/whole/live-link.js'))});\n`,
    );

    const buildRes = await esbuild.build({
      entryPoints: { main: wrapper },
      outdir: outDir,
      bundle: true,
      splitting: true,
      format: 'esm',
      target: ['chrome109', 'safari16'],
      minify: true,
      metafile: true,
      absWorkingDir: ROOT,
      legalComments: 'none',
      logLevel: 'warning',
      loader: { '.woff2': 'file', '.json': 'json', '.webp': 'file' },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [{
        name: 'stub-lang-and-pdf',
        setup(b) {
          b.onResolve({ filter: /^pdfjs-worker-text$/ }, () => ({ path: 'stub', namespace: 'stub' }));
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: '', loader: 'text' }));
        },
      }],
      define: {
        __GS_LANGS_JSON__: '"[]"',
        __GS_DATA_V__: '1',
        __GS_APP_VERSION__: '"2.0.0"',
        __GS_GCID__: '""',
        __GS_MOVE__: 'null',
      },
    });

    const outs = Object.entries(buildRes.metafile.outputs)
      .filter(([f]) => f.endsWith('.js'))
      .map(([f, o]) => ({ f: path.basename(f), full: path.resolve(ROOT, f), o }));

    const loads = entry => {
      const s = new Set([entry]);
      const add = o => {
        for (const i of o.imports || []) {
          if (i.kind === 'import-statement') {
            const b = path.basename(i.path);
            if (!s.has(b)) {
              s.add(b);
              add(outs.find(x => x.f === b).o);
            }
          }
        }
      };
      add(outs.find(x => x.f === entry).o);
      return s;
    };

    const first = loads('main.js');
    const liveChunks = outs.filter(x => Object.keys(x.o.inputs).some(i => i.endsWith('next/src/whole/live-link.js')));
    assert.equal(liveChunks.length, 1, 'live-link emits one lazy chunk');
    assert.ok(!first.has(liveChunks[0].f), 'live-link chunk is NOT part of first load');
    const liveGz = gz(fs.readFileSync(liveChunks[0].full));
    assert.ok(liveGz <= budgets.anyChunk, `live-link chunk ${liveGz} > anyChunk ${budgets.anyChunk}`);
    assert.ok(liveGz < 15000, `live-link chunk unexpectedly large: ${liveGz} gzip bytes`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
