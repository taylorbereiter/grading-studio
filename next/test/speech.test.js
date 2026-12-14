const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let listen;
before(async () => { ({ listen } = await import('../src/services/speech.js')); });

function fake(extra = {}) {
  const text = [], ends = [], pauses = [];
  let r;
  global.window = { webkitSpeechRecognition: class {
    constructor() { r = this; if (extra.available) Object.assign(this, { processLocally: false, quality: 'command', unspokenPunctuation: false }); }
    start() { this.started = true; }
    stop() { this.onend(); }
    abort() { this.aborted = true; this.onend(); }
  } };
  Object.assign(window.webkitSpeechRecognition, extra);
  const mic = listen({ lang: 'en-US', onText: (...a) => text.push(a), onEnd: e => ends.push(e), onPause: () => pauses.push(text.length) });
  const send = (resultIndex, ...results) => r.onresult({ resultIndex, results: results.map(([transcript, isFinal = false]) => ({ 0: { transcript }, isFinal })) });
  return { mic, r, send, text, ends, pauses };
}

test('a revised interim tail keeps its unchanged beginning and a final is emitted only once', () => {
  const { mic, send, text } = fake();
  send(0, ['we'], [' can']);
  send(1, ['we'], [' could']);
  send(0, ['we could', true], [' compare']);
  send(1, ['we could', true]);
  send(1, ['we could', true], [' compare', true], [' this', true]);
  mic.stop();
  assert.deepEqual(text, [['', 'we can'], ['', 'we could'], ['we could', ' compare'], ['', ''], [' compare', ''], [' this', '']]);
});
test('a recognition error followed by end closes the mic exactly once', () => {
  const { r, ends } = fake();
  r.onerror({ error: 'not-allowed' });
  r.onend();
  assert.deepEqual(ends, ['not-allowed']);
});
const tick = () => new Promise(resolve => setImmediate(resolve));
test('only use an available pack, without requesting one', async () => {
  for (const status of ['available', 'downloadable', 'downloading', 'unavailable', 'reject', 'throw']) {
    let request, installs = 0;
    const { r, mic } = fake({ available(o) {
      request ||= o;
      if (status === 'throw') throw Error();
      if (status === 'reject') return Promise.reject(Error());
      return Promise.resolve(status);
    }, install() { installs++; } });
    await tick();
    assert.deepEqual(request, { langs: ['en-US'], processLocally: true, quality: 'dictation' });
    assert.equal(r.started, true);
    assert.equal(r.processLocally, status === 'available');
    assert.equal(r.unspokenPunctuation, r.processLocally);
    assert.equal(r.quality, r.processLocally ? 'dictation' : 'command');
    assert.equal(installs, 0);
    mic.stop();
  }
});
test('a stalled check falls back, and a stopped pending mic never starts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const extra = { available: () => new Promise(() => {}) };
  const a = fake(extra), b = fake(extra);
  b.mic.stop();
  t.mock.timers.tick(400); await tick();
  assert.equal(a.r.started, true);
  assert.equal(a.r.processLocally, false);
  assert.ok(!b.r.started);
  a.mic.stop();
});
test('no audio, or audio with no results, times out and shuts down once', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const audio of [false, true]) {
    const { r, ends } = fake();
    if (audio) r.onaudiostart();
    t.mock.timers.tick(audio ? 16000 : 9000);
    assert.equal(r.aborted, true);
    assert.deepEqual(ends, ['no-speech']);
  }
});
test('stop accepts one last result and ignores late events', () => {
  const { r, mic, send, text, ends } = fake();
  r.stop = () => {};
  mic.stop();
  send(0, ['done', true]); r.onend();
  send(1, ['done', true], ['late', true]); r.onend();
  assert.deepEqual(text, [['done', '']]);
  assert.deepEqual(ends, [null]);
});
test('an already available standard pack still works if dictation quality is unsupported', async () => {
  const { r, mic } = fake({ available: o => o.quality ? 'unavailable' : 'available' });
  await tick();
  assert.equal(r.processLocally, true);
  assert.equal(r.quality, 'command');
  assert.equal(r.unspokenPunctuation, true);
  mic.stop();
});
test('recognition fragments are not pauses and renewed speech cancels the pending boundary', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { mic, r, send, pauses } = fake();
  send(0, ['a small', true]);
  t.mock.timers.tick(3000);
  assert.deepEqual(pauses, []);
  r.onspeechend(); t.mock.timers.tick(600); r.onspeechstart();
  send(1, ['a small', true], [' change', true]);
  t.mock.timers.tick(2000);
  assert.deepEqual(pauses, []);
  r.onspeechend(); t.mock.timers.tick(2000);
  assert.deepEqual(pauses, [2]);
  mic.stop();
});
test('a recognizer with only the old interface still starts normally', () => {
  const { r, mic } = fake();
  assert.ok(r.started && r.continuous && r.interimResults);
  assert.equal(r.lang, 'en-US');
  assert.ok(!('processLocally' in r) && !('unspokenPunctuation' in r));
  mic.stop();
});
