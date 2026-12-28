// Videos never go back with the papers: not a student's own, not one the teacher added, and not with "Also send back files with no
// marks" on. A student graded on a video still gets the feedback page, and the other files still go. Made-up students only.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { start, save, ret, opt, zipped, row0, ways } = require('./returnkit.js');

const clip = Buffer.alloc(200000, 7);
const files = { 'Zoe Zephyr/Talk.mp4': clip, 'Nora Blank/IMG_4032.MOV': clip, 'Omar Khalid/Speech.avi': clip, 'Omar Khalid/Voice.mp3': Buffer.alloc(5000, 7) };
const videos = z => Object.keys(z).filter(k => /\.(mp4|mov|avi)$/i.test(k));

test('no video is in the ZIP, even added ones with everything else sent back, and its student still gets feedback', { timeout: 120000 }, async () => {
  const a = await start({ files }), { p } = a;
  await p.evaluate(() => {
    const s = window.__mark.state(), S = k => s.batch.students.find(x => x.key === k);
    S('Nora Blank').grade.rubric = s.setup.criteria.map(() => 3); S('Nora Blank').grade.comment = 'A clear talk.';
    for (const st of s.batch.students) for (const f of st.files) if (/\.(mp4|mov|avi)$/i.test(f.name)) f.added = Date.now();
  });
  await save(p); await ret(a);
  const z = await zipped(a), names = Object.keys(z);
  assert.deepEqual(videos(z), []);
  assert.ok(names.some(k => /^Nora Blank\/.*\.pdf$/.test(k)), 'the feedback page: ' + names.join());
  await opt(p, 'Also send back', true);
  const all = await zipped(a);
  assert.deepEqual(videos(all), []);
  assert.ok(Object.keys(all).some(k => /^Omar Khalid\/.*\.mp3$/.test(k)), 'other files still go: ' + Object.keys(all).join());
  assert.ok(Object.keys(all).some(k => /^Omar Khalid\/.*\.pdf$/.test(k)));
  assert.deepEqual(a.errors, []); await a.close();
});

test('one student’s download has no video in it', { timeout: 120000 }, async () => {
  const a = await start({ files, ls: { 'gs.xall': 'true' } }), { p } = a;
  await row0(a, 'Zoe Zephyr'); await ret(a); await ways(p);
  const one = await a.dl.next(() => p.click('[data-rtone]'));
  assert.equal(one.name, 'Zoe Zephyr - Book review - Graded.pdf', 'the paper alone, not a ZIP');
  assert.deepEqual(a.errors, []); await a.close();
});
