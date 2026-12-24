// A Drive video kept as a link (next/src/shared/drvlink.js). Papers are told apart by their paths and lengths only (gopen.js batchIdOf),
// so links to different videos must not be the same length: two assignments with videos named alike would share one set of marks.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let L; before(async () => { L = await import('../src/shared/drvlink.js'); });
const id = n => '1' + Array.from({ length: 32 }, (_, k) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[(n * (k * k + 7) + k * 13 + (n >> (k % 9))) % 64]).join('');
const len = d => L.drvBytes(d).length, video = (n, more) => ({ id: id(n), name: 'Aria Testwell speech.MOV', size: 90000000, mime: 'video/quicktime', ...more });

test('the same video always makes the same link, and other videos named alike make links of other lengths', () => {
  assert.deepEqual(L.drvBytes(video(1)), L.drvBytes(video(1)));
  const all = Array.from({ length: 400 }, (_, n) => len(video(n + 1))), pairs = 400 * 399 / 2;
  let same = 0; for (let a = 0; a < 400; a++) for (let b = a + 1; b < 400; b++) if (all[a] === all[b]) same++;
  assert.ok(same / pairs < 1 / 1000, same + ' of ' + pairs + ' pairs were the same length');
});
test('a link is still read as one: under 4,000 bytes with the longest name, its id on a line of its own', () => {
  for (let n = 1; n < 400; n++) assert.ok(len(video(n, { name: '影'.repeat(200) + '.mov' })) <= 4000);
  const text = new TextDecoder().decode(L.drvBytes(video(5, { name: 'a\r\nGsDrive=other' })));
  assert.equal(/^\s*GsDrive\s*=\s*([\w-]{10,120})\s*$/mi.exec(text)[1], id(5));
  assert.match(text, /^\[InternetShortcut\]\r\nURL=https:\/\/drive\.google\.com\/file\/d\//);
});
test('a video is known by its kind, or by its name where Drive has no kind for it', () => {
  assert.ok(L.isVideo({ mime: 'video/quicktime', name: 'x' })); assert.ok(L.isVideo({ mime: 'application/octet-stream', name: 'IMG_1.MOV' })); assert.ok(L.isVideo({ mime: '', name: 'a.3gp' }));
  assert.ok(!L.isVideo({ mime: 'application/pdf', name: 'speech.mp4.pdf' })); assert.ok(!L.isVideo({ mime: 'application/octet-stream', name: 'essay.pages' }));
  const f = L.videoFile({ id: id(3), name: 'a/b speech.MOV', size: 5 }); assert.equal(f.name, 'a-b speech.url'); assert.deepEqual(f.drv, { id: id(3), name: 'a/b speech.MOV', size: 5 });
});
