// Bringing in a class whose videos are together more than a computer's memory: the videos stay files on the computer until each is
// kept, a piece at a time, whether they come in a ZIP or one was added to a student. They come back whole, marks carry over from an
// older copy, and a file that can't be read any more leaves the kept copy as it was. Made-up students only.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { zipSync } = require('fflate');
const { start, ready, fresh } = require('./returnkit.js');

const MB = 1e6;
const film = (n, seed) => { const b = Buffer.alloc(n); b.write('\0\0\0\x18ftypmp42', 0, 'latin1'); for (let i = 24, x = seed; i + 4 <= n; i += 512) { x = (x * 1103515245 + 12345) >>> 0; b.writeUInt32LE(x, i); } return b; };
const go = async (p, key) => { const i = await p.evaluate(k => window.__mark.state().batch.students.findIndex(s => s.key === k), key); await p.click('[data-st="' + i + '"]'); await p.waitForFunction(i => window.__mark.state().cur === i, {}, i); };
const score = p => p.evaluate(() => { const b = window.__mark.state().batch; return [b.id, b.students.find(x => x.key === 'Zoe Zephyr').grade.rubric[0] ?? null]; });
// The videos of a kept download, put together from their pieces, by a sum of every byte.
const kept = (p, id) => p.evaluate(async id => {
  const db = await new Promise(r => { const q = indexedDB.open('grading-studio-keep'); q.onsuccess = () => r(q.result); }), get = k => new Promise(r => { const q = db.transaction('papers').objectStore('papers').get(k); q.onsuccess = () => r(q.result); });
  const rec = await get(id), out = {};
  for (let i = 0; rec && i < rec.entries.length; i++) {
    const e = rec.entries[i]; if (!/mp4$/.test(e.path)) continue;
    const parts = e.data ? [e.data] : []; for (let n = 0; n < (e.parts || 0); n++) parts.push(await get(id + '|' + i + '|' + n));
    let h = 0, size = 0; for (const d of parts) { size += d.length; for (let j = 0; j < d.length; j++) h = (h * 31 + d[j]) | 0; }
    out[e.path] = [size, h];
  }
  db.close(); return out;
}, id);
const sum = b => { let h = 0; for (let j = 0; j < b.length; j++) h = (h * 31 + b[j]) | 0; return [b.length, h]; };
// Every read of a file's bytes: the biggest, and the most being read at one time.
const watch = p => p.evaluate(() => {
  const was = Blob.prototype.arrayBuffer; window.__big = 0; window.__top = 0; let now = 0;
  Blob.prototype.arrayBuffer = async function () { const n = this.size; if (n < 1e6) return was.call(this); if (window.__fail && --window.__fail.left < 0) throw new DOMException('gone', 'NotReadableError'); now += n; window.__big = Math.max(window.__big, n); window.__top = Math.max(window.__top, now); try { return await was.call(this); } finally { now -= n; } };
});
async function bring(a, zip) {
  const { p } = a; await p.evaluate(() => { location.hash = '#/class/c1/work'; }); await p.waitForSelector('[data-again-for="i9"]'); await p.click('[data-again-for="i9"]'); await p.waitForSelector('.pop [role="menuitem"]');
  const again = await p.evaluateHandle(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.trim().startsWith('A newer copy, as files')));
  const [ch] = await Promise.all([p.waitForFileChooser(), again.click()]); await ch.accept([zip]);
}
const addDo = async (p, label) => {
  await p.waitForFunction(() => { if (document.querySelector('.pop [role="menuitem"]')) return true; const b = document.querySelector('[data-addmenu]'); if (b) b.click(); return false; }, { polling: 400 });
  await p.evaluate(l => [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.includes(l)).click(), label);
};
// The first ZIP again with more in it. level 0: the videos sit in it as they are; 6: packed small.
function more(a, name, files, level) {
  const { unzipSync } = require('fflate'), all = { ...unzipSync(fs.readFileSync(a.zip)), ...files }, z = path.join(path.dirname(a.zip), name);
  fs.writeFileSync(z, zipSync(all, { level, mtime: new Date(2026, 9, 1) })); return z;
}

for (const [how, level] of [['stored', 0], ['packed', 6]]) test('a class with 270 MB of videos comes in a piece at a time, whole, with its marks: ' + how, { timeout: 240000 }, async () => {
  const one = film(3 * MB, 1), a = await start({ files: { 'Zoe Zephyr/Talk.mp4': one } }), { p } = a;
  await p.evaluate(() => window.__mark.saved()); assert.equal((await score(p))[1], 4);
  const vids = { 'Omar Khalid/Film.mp4': film(130 * MB, 2), 'Ria Sample/Film.mp4': film(70 * MB, 3), 'Aria Testwell/Film.mp4': film(70 * MB, 4) };
  const z = more(a, 'Book review 2.zip', vids, level); await watch(p); await bring(a, z);
  await p.waitForFunction(id => { const b = window.__mark.state().batch; return /^#\/mark\//.test(location.hash) && b && b.id !== id && window.__mark.ready; }, {}, a.id); await ready(p);
  const [id, zoe] = await score(p); assert.equal(zoe, 4, 'the score came over');
  const [big, top] = await p.evaluate(() => [window.__big, window.__top]);
  assert.ok(big <= 64 * MB && top <= 64 * MB, 'no video is read whole, or two at once: ' + big + ', ' + top);
  const want = { 'Zoe Zephyr/Talk.mp4': one, ...vids };
  assert.deepEqual(await kept(p, id), Object.fromEntries(Object.keys(await kept(p, id)).map(k => [k, sum(want[k])]))); assert.equal(Object.keys(await kept(p, id)).length, 4);
  assert.ok(await p.evaluate(() => window.__mark.state().batch.students.every(s => s.files.every(f => f.kind !== 'media' || (f.data.length === 12288 && f.far.id)))), 'the papers hold only short pieces');
  assert.deepEqual(a.errors, []); await a.close();
});

test('a file that can’t be read any more leaves the kept copy as it was', { timeout: 240000 }, async () => {
  const one = film(110 * MB, 1), a = await start({ files: { 'Zoe Zephyr/Talk.mp4': one } }), { p } = a;
  await p.evaluate(() => window.__mark.saved()); assert.deepEqual((await kept(p, a.id))['Zoe Zephyr/Talk.mp4'], sum(one));
  // the same names and sizes, so the same download, but other bytes; reading stops working after the first piece
  const two = film(110 * MB, 9);
  const same = path.join(path.dirname(a.zip), 'again', 'Book review.zip'); fs.mkdirSync(path.dirname(same)); fs.renameSync(more(a, 'x.zip', { 'Zoe Zephyr/Talk.mp4': two }, 0), same);
  await watch(p); await p.evaluate(() => { window.__fail = { left: 2 }; }); await bring(a, same);   // the ZIP itself, then one piece
  await p.waitForFunction(() => window.__fail.left < 0); await new Promise(r => setTimeout(r, 1500));
  assert.deepEqual((await kept(p, a.id))['Zoe Zephyr/Talk.mp4'], sum(one));
  await a.close();
});

test('a video added to a student is not held in memory, and is whole after a reload', { timeout: 180000 }, async () => {
  const a = await start({ say: false }), { p } = a, one = film(20 * MB, 5), f = path.join(path.dirname(a.zip), 'Extra.mp4'); fs.writeFileSync(f, one);
  await go(p, 'Omar Khalid');
  const mine = () => p.evaluate(() => { const f = window.__mark.state().batch.students.find(s => s.key === 'Omar Khalid').files.find(f => /Extra/.test(f.name)); return f ? [f.data.length, f.size, !!(f.far && f.far.added)] : null; });
  const [ch] = await Promise.all([p.waitForFileChooser(), addDo(p, 'Add a file')]); await ch.accept([f]);
  await p.waitForFunction(() => window.__mark.state().batch.students.find(s => s.key === 'Omar Khalid').files.some(f => /Extra/.test(f.name) && f.far));
  assert.deepEqual(await mine(), [12288, 20 * MB, true]);
  await p.evaluate(() => window.__mark.saved()); await p.reload(); await ready(p);
  assert.deepEqual(await mine(), [12288, 20 * MB, true]);
  await go(p, 'Omar Khalid'); await p.waitForSelector('[data-mdl]');
  const got = await a.dl.next(() => p.click('[data-mdl]')); assert.ok(Buffer.from(got.bytes).equals(one));
  assert.deepEqual(a.errors, []); await a.close();
});
