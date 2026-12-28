// A class's videos stay in the browser's database while its papers are open, and come out whole when one is played or downloaded: just
// after they are brought in, after a refresh, and from a download big enough to be kept in pieces. Leaving the papers lets go of
// their PDFs. Made-up students only.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { start, ready, save } = require('./returnkit.js');

// a low tone with a video's name (it plays, with no picture, and so offers Download), made up to n bytes
function clip(n, seed) {
  const len = 16000, b = Buffer.alloc(n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + len, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(len, 40);
  for (let i = 0; i < len / 2; i++) b.writeInt16LE(Math.round(Math.sin(i / 8000 * 2 * Math.PI * 220) * 6000), 44 + i * 2);
  for (let i = 44 + len, x = seed; i + 4 <= n; i += 1024) { x = (x * 1103515245 + 12345) >>> 0; b.writeUInt32LE(x, i); }
  return b;
}
const held = p => p.evaluate(() => window.__mark.state().batch.students.flatMap(st => st.files.filter(f => f.kind === 'media').map(f => [st.key, f.data.length, f.size])).sort());
const go = async (p, key) => {
  const i = await p.evaluate(k => window.__mark.state().batch.students.findIndex(s => s.key === k), key);
  await p.click('[data-st="' + i + '"]'); await p.waitForFunction(i => window.__mark.state().cur === i, {}, i);
};
async function whole(a, key, bytes) {
  const { p } = a; await go(p, key);
  await p.waitForFunction(() => { const v = document.querySelector('.media video'); return v && v.readyState >= 1 && Math.abs(v.duration - 1) < 0.1; });
  await p.waitForSelector('[data-mdl]');
  const got = await a.dl.next(() => p.click('[data-mdl]'));
  assert.equal(got.bytes.length, bytes.length); assert.ok(Buffer.from(got.bytes).equals(bytes), key + ': the same file back');
}

for (const [name, big, small] of [['one record', 3e6, 2e6], ['kept in pieces', 70e6, 40e6]]) test('videos are read only when used, and are whole: ' + name, { timeout: 180000 }, async () => {
  const one = clip(big, 1), two = clip(small, 2), a = await start({ files: { 'Zoe Zephyr/Talk.mp4': one, 'Omar Khalid/IMG_1.MOV': two } }), { p } = a;
  const want = [['Omar Khalid', 12288, small], ['Zoe Zephyr', 12288, big]];
  assert.deepEqual(await held(p), want, 'just brought in');
  await whole(a, 'Zoe Zephyr', one);
  await p.evaluate(() => window.__mark.saved()); await p.reload(); await ready(p);
  assert.deepEqual(await held(p), want, 'after a refresh');
  await whole(a, 'Omar Khalid', two); await whole(a, 'Zoe Zephyr', one);
  assert.equal(await p.evaluate(() => window.__mark.state().batch.id), a.id, 'the same download');
  assert.deepEqual(a.errors, []); await a.close();
});

test('leaving the papers lets go of their PDFs, and they open again with the score just given', { timeout: 120000 }, async () => {
  const a = await start({ say: false }), { p } = a, score = () => p.evaluate(() => window.__mark.state().batch.students.find(s => s.key === 'Zoe Zephyr').grade.rubric[0] ?? null);
  await go(p, 'Zoe Zephyr'); await p.waitForFunction(() => window.__mark.state().docs.length > 0);
  await p.click('.mk-crit[data-row="0"] .sticks button[data-v="3"]');
  await p.evaluate(() => { location.hash = '#/home'; });
  await p.waitForFunction(() => { const s = window.__mark.state(); return !s.docs.length && !s.pages.length; });
  await p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, a.id); await ready(p);
  await go(p, 'Aria Testwell'); await go(p, 'Zoe Zephyr'); await p.waitForFunction(() => { const s = window.__mark.state(); return s.pages[0] && s.pages[0].bmp; });
  assert.equal(await score(), 3);
  assert.deepEqual(a.errors, []); await a.close();
});
