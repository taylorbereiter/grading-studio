// Settings, Stored videos: a class's videos are taken out of this browser to free room, asked twice. The download is still known by
// its files, so its marks and scores stay with it after a reload and in the previous version; the video says why it won't play; and
// bringing the same files in again brings it back. Made-up students only.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { start, ready, fresh } = require('./returnkit.js');

const film = (n, seed) => { const b = Buffer.alloc(n); b.write('\0\0\0\x18ftypmp42', 0, 'latin1'); for (let i = 24, x = seed; i + 4 <= n; i += 512) { x = (x * 1103515245 + 12345) >>> 0; b.writeUInt32LE(x, i); } return b; };
const rec = (p, id) => p.evaluate(id => new Promise((res, rej) => { const r = indexedDB.open('grading-studio-keep'); r.onerror = () => rej(r.error); r.onsuccess = () => { const o = r.result.transaction('papers').objectStore('papers'), a = o.get(id), k = o.getAllKeys(); k.onsuccess = () => { r.result.close(); res({ entries: a.result.entries.map(e => [e.path, e.data ? e.data.length : null, e.size ?? null, !!e.off]).sort(), pieces: k.result.filter(x => x.startsWith(id + '|')).length }); }; }; }), id);
const score = p => p.evaluate(() => { const b = window.__mark.state().batch, s = b.students.find(x => x.key === 'Zoe Zephyr'); return [b.id, s.grade.rubric[0] ?? null, s.grade.comment]; });
const go = async (p, key) => { const i = await p.evaluate(k => window.__mark.state().batch.students.findIndex(s => s.key === k), key); await p.click('[data-st="' + i + '"]'); await p.waitForFunction(i => window.__mark.state().cur === i, {}, i); };

for (const [name, big] of [['one record', 3e6], ['kept in pieces', 105e6]]) test('stored videos can be removed and everything else stays: ' + name, { timeout: 180000 }, async () => {
  const files = { 'Zoe Zephyr/Talk.mp4': film(big, 1), 'Omar Khalid/Small.mp4': film(5e5, 2) }, a = await start({ files }), { p } = a;
  await p.evaluate(() => window.__mark.saved()); const was = await score(p); assert.equal(was[1], 4);
  const n0 = (await rec(p, a.id)).entries.length;
  await fresh(a, 'settings/saving', '[data-vropen]'); await p.click('[data-vropen]'); await p.waitForSelector('[data-vrrow]');
  assert.match((await p.$$eval('[data-vrrow]', l => l.map(e => e.textContent).join('|'))), /^Book review · Grade 9 English1 video, [^|]*$/); assert.ok(await p.$eval('[data-vrgo]', b => b.disabled), 'nothing is chosen for her');
  await p.click('[data-vrrow] .cb'); await p.click('[data-vrgo]'); await p.waitForSelector('[data-vrsure]');
  assert.ok((await rec(p, a.id)).entries.every(e => !e[3]), 'nothing goes before the second yes');
  await p.click('[data-vrsure]'); await p.waitForFunction(() => !document.querySelector('[data-vrsure]'));
  const r = await rec(p, a.id); assert.equal(r.entries.length, n0);
  assert.deepEqual(r.entries.filter(e => /mp4$/.test(e[0])).map(e => [e[0], e[1] == null && e[3], e[2]]), [['Omar Khalid/Small.mp4', false, big > 1e8 ? 5e5 : null], ['Zoe Zephyr/Talk.mp4', true, big]]);
  // the same download, with its marks, and the video says why
  await fresh(a, 'mark/' + encodeURIComponent(a.id), 'main'); await ready(p);
  assert.deepEqual(await score(p), was); await go(p, 'Zoe Zephyr'); await p.waitForSelector('[data-mbad="off"]');
  // the previous version opens the same download, not an unmarked one
  await p.evaluate(() => window.__mark.saved()); await p.goto(a.url + 'blank'); await p.goto(a.url + 'index.html'); await p.waitForFunction(() => window.__gs && window.__gs.state);
  await p.evaluate(id => window.__gs.reopenKept(id), a.id);
  await p.waitForFunction(() => { const s = window.__gs.state(); return s.batch && s.batch.students.length > 1; });
  assert.deepEqual(await p.evaluate(() => { const b = window.__gs.state().batch; return [b.id, b.students.find(s => s.key === 'Zoe Zephyr').grade.rubric[0]]; }), [a.id, 4]);
  // the same files again: the video is back, and the score is still there
  await fresh(a, 'class/c1/work', '[data-again-for="i9"]'); await p.click('[data-again-for="i9"]'); await p.waitForSelector('.pop [role="menuitem"]');
  const again = await p.evaluateHandle(() => [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.trim().startsWith('A newer copy, as files')));
  const [ch] = await Promise.all([p.waitForFileChooser(), again.click()]); await ch.accept([a.zip]); await ready(p);
  assert.deepEqual(await score(p), was);
  const back = await rec(p, a.id); assert.ok(back.entries.every(e => !e[3])); if (big > 1e8) assert.ok(back.pieces > 0); else assert.equal(back.entries.find(e => /Talk/.test(e[0]))[1], big);
  assert.deepEqual(a.errors, []); await a.close();
});
