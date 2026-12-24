// Partners and videos, saved a second time and in the less usual ways round (mark/pairs.js): a video added to a pair that is saved
// already reaches both, a partner gets the video of a student with no paper, and Their own scores leaves each score and comment as it
// was, with Undo. Every student and file here is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { harness } = require('./e2harness.js');
const { zipOf, makePaper } = require('../../../test/helpers/fixtures.js');
const { gradingSeed } = require('../../../test/helpers/steady.js');
const h = harness(before, after);
let dir;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-partners-')); });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const A = 'Aria Testwell', B = 'Bram Sample', C = 'Cleo Fixture';
const LINK = 'https://www.youtube.com/watch?v=abcdefghijk';
const short = url => Buffer.from('[InternetShortcut]\r\nURL=' + url + '\r\n');
const seed = () => { const s = gradingSeed(), lib = JSON.parse(s.ls['gs.lib']); lib.classes[0].units[0].items.push({ id: 'i9', name: 'Speech', classId: 'c1', type: 'sum', due: '2026-11-20' }); s.ls['gs.lib'] = JSON.stringify(lib); return s; };
async function opened(files) {
  const s = seed(), p = await h.fresh(1440, s.idb || {}, s.ls);
  await p.evaluate(() => Promise.all([['grading-studio-added', 'files'], ['grading-studio-videos', 'v']].map(([n, s]) => new Promise(res => { const r = indexedDB.open(n, 1); r.onupgradeneeded = () => r.result.createObjectStore(s); r.onsuccess = () => { r.result.close(); res(); }; }))));
  const z = path.join(dir, Object.keys(files).length + '-' + Math.random().toString(36).slice(2) + '.zip'); fs.writeFileSync(z, zipOf(files));
  await h.open(p, 'class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]'); await p.click('[data-bring-for="i9"]');
  await p.waitForSelector('.pop [role="menuitem"]');
  const [pick] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]); await pick.accept([z]);
  await p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark?.ready && __mark.read, { timeout: 60000 });
  return p;
}
const box = async p => {
  await p.click('[data-setupopen]');
  await p.waitForFunction(() => { const it = [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.includes('Partners and videos')); if (it) it.click(); return !!it; });
  await p.waitForSelector('dialog[open] [data-pvgo]');
};
const row = k => `dialog[open] [data-pvrow="${k}"] `;
const pair = async (p, a, b) => { await p.click(row(a) + '[data-pvp]'); await p.click(row(a) + `[data-pvto="${b}"]`); await p.waitForSelector(row(a) + `[data-pvto="${b}"][aria-pressed=true]`); await p.click(row(a) + '[data-pvdone]'); };
const save = async p => { await p.waitForSelector('dialog[open] [data-pvgo]:not([disabled])'); await p.click('dialog[open] [data-pvgo]'); await p.waitForSelector('dialog[open]', { hidden: true }); await p.waitForFunction(() => __mark.ready); };
const has = (p, k) => p.evaluate(k => __mark.state().batch.students.find(s => s.key === k).files.map(f => f.kind).sort(), k);
const groups = p => p.evaluate(() => (__mark.state().batch.groups || []).map(g => [g.k.slice().sort(), g.own || 0]));
const papers = async () => ({ [A + '/Outline.pdf']: await makePaper({ title: 'An outline' }), [B + '/Outline.pdf']: await makePaper({ title: 'Another outline' }), [C + '/Outline.pdf']: await makePaper({ title: 'A third outline' }) });

test('a video added to a pair that is saved already reaches both of them, and a third who joins in the same save', async () => {
  const p = await opened(await papers());
  try {
    await box(p); await pair(p, A, B); await save(p);
    assert.deepEqual(await groups(p), [[[A, B], 0]]);
    const links = await Promise.all([A, B, C].map(k => has(p, k)));
    assert.ok(links.every(l => !l.includes('link')));
    await box(p); await p.type(row(A) + '[data-pvlink]', LINK); await save(p);
    for (const k of [A, B]) assert.equal((await has(p, k)).filter(x => x === 'link').length, 1, k + ' has the video once');
    assert.ok(!(await has(p, C)).includes('link'));
    await box(p); await pair(p, A, C); await save(p);
    for (const k of [A, B, C]) assert.equal((await has(p, k)).filter(x => x === 'link').length, 1, k + ' has the video once');
    assert.deepEqual(await groups(p), [[[A, B, C], 0]]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('a partner gets the video of a student who handed in nothing else, who gets the paper', async () => {
  const p = await opened({ [A + '/Speech.url']: short(LINK), [B + '/Essay.pdf']: await makePaper({ title: 'An essay' }) });
  try {
    await box(p); await pair(p, A, B);
    assert.match(await p.$eval(row(B) + '.pv-vid', e => e.textContent), /Aria/);
    await save(p);
    assert.deepEqual([await has(p, A), await has(p, B)], [['link', 'pdf'], ['link', 'pdf']]);
    assert.deepEqual(await groups(p), [[[A, B], 0]]);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});

test('Their own scores: each partner keeps the score and comment they had, through Undo and Redo', async () => {
  const p = await opened(await papers());
  const grades = () => p.evaluate(keys => keys.map(k => { const g = __mark.state().batch.students.find(s => s.key === k).grade; return [(g.rubric || [])[0] ?? null, g.comment || '']; }), [A, B, C]);
  const open = async k => { const i = await p.evaluate(k => __mark.state().batch.students.findIndex(s => s.key === k), k); await p.click(`[data-st="${i}"]`); await p.waitForFunction(i => __mark.state().cur === i && __mark.ready, {}, i); };
  const mark = async (k, v, say) => { await open(k); await p.click(`.mk-crit[data-row="0"] [data-v="${v}"]`); await p.click('.mk-cmt'); await p.keyboard.type(say); await p.keyboard.press('Escape'); };
  try {
    await mark(A, 4, 'Good, both of you'); await mark(B, 2, 'Slow down');
    const was = await grades();
    assert.deepEqual(was, [[4, 'Good, both of you'], [2, 'Slow down'], [null, '']]);
    await box(p);
    await p.evaluate(() => [...document.querySelectorAll('dialog[open] .pv-own button')].at(-1).click());
    await pair(p, A, B); await pair(p, A, C); await save(p);
    assert.deepEqual(await groups(p), [[[A, B, C], 1]]);
    assert.deepEqual(await grades(), was, 'no score or comment changed hands');
    await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
    await p.waitForFunction(() => !(__mark.state().batch.groups || []).length);
    assert.deepEqual(await grades(), was);
    await p.keyboard.down('Control'); await p.keyboard.press('y'); await p.keyboard.up('Control');
    await p.waitForFunction(() => (__mark.state().batch.groups || []).length === 1);
    assert.deepEqual(await grades(), was);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); }
});
