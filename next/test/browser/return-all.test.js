// What goes back to students, as a teacher would check it: nobody she has graded is left out and the counts say the same; No names
// and covered anchor papers show no name on the pages as they are drawn; a folder she picks keeps its own files; an assignment she
// returned reads Returned; a file that couldn't be made is named; the options stay as she set them. Made-up students only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { unzipSync } = require('fflate');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, idbRead, catchDownloads } = require('../../../test/helpers/app.js');
const { makePaper, makeDocx, zipOf } = require('../../../test/helpers/fixtures.js');
const { STEADY } = require('../../../test/helpers/steady.js');

const onDisk = require('./site-path');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/next/') p = '/next/index.html';
    const ok = /^\/(index|planner)\.html$|^\/(sw\.js|version\.json|manifest\.webmanifest)$|^\/icons\/[\w-]+\.png$|^\/lang\/[\w-]+\.js$|^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p);
    const f = onDisk(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}
let browser, srv, dir;
before(async () => { srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'return-')); });
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

// Zoe: a score and a comment, nothing on her paper. Aria: marks with names in them, a score and a comment. Dov: a Word paper only.
// Ria: a comment only. Omar: nothing said. Nora: on the roster, no paper.
const ROSTER = ['Zoe Zephyr', 'Aria Testwell', 'Dov Madeup', 'Ria Sample', 'Omar Khalid', 'Nora Blank'];
const WORDS = ['Zoe', 'Zephyr', 'Aria', 'Testwell', 'Dov', 'Madeup', 'Ria Sample', 'Omar', 'Khalid'];
let n = 0;
async function start({ files = {}, say = true, ls = {} } = {}) {
  const all = {
    'Zoe Zephyr/Essay.pdf': await makePaper({ title: 'Zoe Zephyr essay' }),
    'Aria Testwell/Essay.pdf': await makePaper({ title: 'Aria Testwell essay', pages: 2 }),
    'Dov Madeup/Essay.docx': makeDocx('Dov Madeup wrote this short essay in Word.'),
    'Ria Sample/Essay.pdf': await makePaper({ title: 'Ria Sample essay' }),
    'Omar Khalid/Essay.pdf': await makePaper({ title: 'Omar Khalid essay' }),
    ...files,
  };
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.evaluateOnNewDocument(STEADY); await p.setViewport({ width: 1440, height: 900 }); p.setDefaultTimeout(60000);
  const lib = { classes: [{ id: 'c1', name: 'Grade 9 English', names: ROSTER, units: [{ id: 'u1', name: 'Unit 1', items: [{ id: 'i9', name: 'Book review', classId: 'c1', type: 'sum', due: '2026-10-27' }] }] }], loose: { id: '', units: [] }, seed2627: true };
  await p.goto(srv.url + 'blank'); await plant(p, { ls: { 'gs.lib': JSON.stringify(lib), 'gs.dataV': '1', ...ls } });
  const d = path.join(dir, String(++n)), z = path.join(d, 'Book review.zip'); fs.mkdirSync(d); fs.writeFileSync(z, zipOf(all));
  await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="i9"]'); await p.click('[data-bring-for="i9"]');
  await p.waitForSelector('.pop [role="menuitem"]');
  const [ch] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]); await ch.accept([z]);
  await ready(p);
  const id = await p.evaluate(() => window.__mark.state().batch.id);
  if (say) {
    await p.evaluate(() => {
      const s = window.__mark.state(), S = k => s.batch.students.find(x => x.key === k), rub = (st, v) => { st.grade.rubric = s.setup.criteria.map(() => v); };
      rub(S('Zoe Zephyr'), 4); S('Zoe Zephyr').grade.comment = 'Wonderful work, Zoe.';
      const a = S('Aria Testwell'); rub(a, 3); a.grade.comment = 'Clear ideas, Aria. Zoe Zephyr can help you with commas.';
      a.files[0].marks[0] = [{ t: 'text', color: '#D7263D', x: 100, y: 560, size: 14, text: 'Nice start, Aria' }, { t: 'note', color: '#D7263D', ax: 300, ay: 200, text: 'Say more here, Aria.' }];
      rub(S('Dov Madeup'), 3); S('Ria Sample').grade.comment = 'Come and see me about this one.';
    });
    await save(p);
  }
  const dl = await catchDownloads(p);
  return { p, ctx, errors, id, dl, close: async () => { await dl.close(); await ctx.close(); } };
}
const ready = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && document.querySelector('.mk-cmt:not([disabled])'));
// typing in the comment box saves everything, as it does for her
async function save(p) { await p.click('.mk-cmt'); await p.keyboard.type(' '); await p.evaluate(() => window.__mark.saved()); }
const say = (p, k, v) => p.evaluate((k, v) => { const s = window.__mark.state(); s.batch.students.find(x => x.key === k).grade.rubric = v && s.setup.criteria.map(() => v); }, k, v);
async function ret(a) { await a.p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id) + '/return'; }, a.id); await a.p.waitForSelector('[data-go="zip"]'); await a.p.waitForSelector('[data-xoptssay]'); await a.p.waitForFunction(() => document.querySelector('#xCheck')); }
async function fresh(a, hash, sel) { await a.p.goto(srv.url + 'blank'); await a.p.goto(srv.url + 'next/#/' + hash); await a.p.waitForSelector(sel); }
const text = (p, sel) => p.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim());
const opt = (p, label, on) => p.evaluate((label, on) => { document.querySelector('.xopts').open = true; const i = [...document.querySelectorAll('.mk-ret label.cb')].find(e => e.textContent.trim().startsWith(label)).querySelector('input'); if (i.checked !== on) i.click(); }, label, on);
const isOn = (p, label) => p.evaluate(label => [...document.querySelectorAll('.mk-ret label.cb')].find(e => e.textContent.trim().startsWith(label)).querySelector('input').checked, label);
const zipped = async a => unzipSync((await a.dl.next(() => a.p.click('[data-go="zip"]'))).bytes);
const row = async (p, name) => { await p.evaluate(name => [...document.querySelectorAll('.mk-row')].find(e => e.textContent.includes(name)).click(), name); };
// Each page as it is drawn: its size, and how much of the title's line (where the student typed their name) is black.
const drawn = (p, bytes) => p.evaluate(async b64 => {
  const lib = window.__mark.state().pdfjsLib, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const doc = await lib.getDocument({ data: u, isEvalSupported: false }).promise, out = [];
  for (let k = 1; k <= doc.numPages; k++) {
    const g = await doc.getPage(k), v = g.getViewport({ scale: 1 }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height;
    const x = c.getContext('2d', { willReadFrequently: true }); await g.render({ canvasContext: x, viewport: v }).promise;
    const d = x.getImageData(54, 54, 90, 18).data; let black = 0, ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 120) black++;
    const all = x.getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < all.length; i += 4) if (all[i] + all[i + 1] + all[i + 2] < 600) ink++;
    out.push({ w: c.width, black: black / (d.length / 4), ink, text: (await g.getTextContent()).items.map(i => i.str).join(' ') });
  }
  doc.destroy(); return out;
}, Buffer.from(bytes).toString('base64'));
// Every word the app itself draws from here on (the feedback page, margin comments and typed marks are drawn as pictures).
const listen = p => p.evaluate(() => {
  window.__drew = []; for (const C of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D].filter(Boolean)) for (const k of ['fillText', 'strokeText']) { const f = C.prototype[k]; C.prototype[k] = function (s, ...r) { if (this.canvas.isConnected !== true) window.__drew.push(String(s)); return f.call(this, s, ...r); }; }
});
const drew = p => p.evaluate(() => window.__drew.join(' ').replace(/\s+/g, ' '));

test('a score, a rubric row or a comment is enough to get a paper back, and only a student with none is left out, by name', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await ret(a);
  assert.equal(await text(p, '#rtReady'), '4 files ready');
  assert.equal(await text(p, '[data-xskipped]'), '2 students have no score, comment or marks, so they’re left out: Omar Khalid, Nora Blank.');
  const z = await zipped(a), papers = Object.keys(z).filter(k => !/^Grade sheet/.test(k)).sort();
  assert.deepEqual(papers, ['Aria Testwell/Aria Testwell - Book review - Graded.pdf', 'Dov Madeup/Dov Madeup - Book review - Graded.pdf', 'Ria Sample/Ria Sample - Book review - Feedback.pdf', 'Zoe Zephyr/Zoe Zephyr - Book review - Graded.pdf']);
  // the feedback page, then their paper: a Word paper as pages too
  assert.deepEqual((await drawn(p, z[papers[3]])).length, 2, 'Zoe: the feedback page and her page');
  assert.equal((await drawn(p, z[papers[1]])).length, 2, 'Dov: the feedback page and his Word paper');
  assert.equal((await drawn(p, z[papers[2]])).length, 2, 'Ria: the feedback page with the comment, and her page');
  // a student with no paper at all, scored: a talk still gets its feedback page
  await row0(a, 'Nora Blank');
  await say(p, 'Nora Blank', 3); await save(p); await ret(a);
  assert.equal(await text(p, '#rtReady'), '5 files ready');
  assert.equal(await text(p, '[data-xskipped]'), '1 student has no score, comment or marks, so they’re left out: Omar Khalid.');
  const one = await a.dl.next(() => p.click('[data-rtone]'));
  assert.equal(one.name, 'Nora Blank - Book review - Graded.pdf');
  const f = await drawn(p, one.bytes); assert.equal(f.length, 1); assert.ok(f[0].ink > 500, 'the feedback page has something on it');
  assert.deepEqual(a.errors, []); await a.close();
});
// back to the marking screen at one student
async function row0(a, name) { await a.p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, a.id); await ready(a.p); await row(a.p, name); await a.p.waitForFunction(n => { const s = window.__mark.state(); return s.batch.students[s.cur].key === n; }, {}, name); }

test('one student’s export gives a scored paper with nothing drawn on it, from Return and from the ⋯ under the score', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await row0(a, 'Zoe Zephyr'); await ret(a);
  const one = await a.dl.next(() => p.click('[data-rtone]'));
  assert.equal(one.name, 'Zoe Zephyr - Book review - Graded.pdf'); assert.equal((await drawn(p, one.bytes)).length, 2);
  await row0(a, 'Dov Madeup'); await p.click('[data-pmore]'); await p.waitForSelector('.pop [role^="menuitem"]');
  const two = await a.dl.next(() => p.evaluate(() => [...document.querySelectorAll('.pop [role^="menuitem"]')].find(e => /Export/.test(e.textContent)).click()));
  assert.equal(two.name, 'Dov Madeup - Book review - Graded.pdf'); assert.equal((await drawn(p, two.bytes)).length, 2);
  assert.deepEqual(a.errors, []); await a.close();
});

test('No names: the drawn pages have black boxes where a name was typed, and no name in the feedback, notes or marks', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.nameFind')), null, 'the name finder is as it comes: off');
  await ret(a); await opt(p, 'No names', true); await listen(p);
  const z = await zipped(a), names = Object.keys(z).sort();
  assert.deepEqual(names, ['01 - Book review - Graded.pdf', '02 - Book review - Graded.pdf', '03 - Book review - Graded.pdf', '04 - Book review - Feedback.pdf']);
  const said = await drew(p);
  assert.match(said, /Clear ideas, \[name\]/); assert.match(said, /Say more here, \[name\]/);
  // the pages' own typed names go through the same drawing, one glyph run at a time, under the boxes: checked by the boxes below
  for (const w of ['Clear ideas, Aria', 'Say more here, Aria', 'Nice start, Aria', 'work, Zoe']) assert.ok(!said.includes(w), w);
  const aria = await drawn(p, z[names[1]]), covered = aria.filter(x => x.black > 0.8);
  assert.equal(covered.length, 2, 'the typed name is a black box on both pages of the paper: ' + JSON.stringify(aria.map(x => x.black)));
  const dov = await drawn(p, z[names[2]]); assert.equal(dov.length, 2, 'the Word paper is pages');
  for (const k of names) for (const pg of await drawn(p, z[k])) for (const w of WORDS) assert.ok(!pg.text.includes(w), k + ' says ' + w);
  assert.deepEqual(a.errors, []); await a.close();
});

test('covered anchor papers have the typed name blacked out on every page', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await p.evaluate(() => { window.__mark.state().batch.students.find(s => s.key === 'Aria Testwell').grade.anchor = 'high'; });
  await ret(a); assert.match(await text(p, '#rtAnchors'), /Typed names and your own cover boxes are blacked out/);
  const f = await a.dl.next(() => p.click('[data-anchout]')), pages = await drawn(p, f.bytes);
  assert.equal(pages.length, 2); for (const x of pages) { assert.ok(x.black > 0.8, 'black over the name: ' + x.black); assert.ok(!/Aria|Testwell/.test(x.text)); }
  assert.deepEqual(a.errors, []); await a.close();
});

test('Save into a folder never writes over what is there: each time a new folder inside it', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await ret(a); await opt(p, 'Name each file', false); await opt(p, 'Keep student folders', true);
  // the browser's own private folder stands in for the one she picks, holding the originals
  await p.evaluate(async () => {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('Papers', { create: true });
    for (const st of window.__mark.state().batch.students) for (const f of st.files) { const q = f.path.split('/'); let h = d; for (const x of q.slice(0, -1)) h = await h.getDirectoryHandle(x, { create: true }); const w = await (await h.getFileHandle(q.at(-1), { create: true })).createWritable(); await w.write(f.data); await w.close(); }
    window.__d = d; window.showDirectoryPicker = async () => d;
  });
  const look = () => p.evaluate(async () => { const o = {}; const go = async (h, at) => { for await (const [k, v] of h.entries()) { if (v.kind === 'directory') await go(v, at + k + '/'); else { const b = await crypto.subtle.digest('SHA-256', await (await v.getFile()).arrayBuffer()); o[at + k] = [...new Uint8Array(b)].join(''); } } }; await go(window.__d, ''); return o; });
  const was = await look(), done = () => p.waitForFunction(() => /Done/.test(document.querySelector('#xStatus').textContent) && !document.querySelector('[data-go="dir"]').disabled);
  assert.equal(Object.keys(was).length, 5);
  await p.click('[data-go="dir"]'); await done();
  assert.match(await text(p, '#xStatus'), /^Done\. 4 files saved into “Papers”, in the folder “Marked - Book review”\./);
  const one = await look(); for (const k of Object.keys(was)) assert.equal(one[k], was[k], k + ' is as it was');
  assert.ok(one['Marked - Book review/Aria Testwell/Essay.pdf'], Object.keys(one).join());
  await p.click('[data-go="dir"]'); await p.waitForFunction(() => /\(2\)/.test(document.querySelector('#xStatus').textContent));
  const two = await look(); for (const k of Object.keys(one)) assert.equal(two[k], one[k], k + ' is as it was after the second time');
  assert.ok(two['Marked - Book review (2)/Aria Testwell/Essay.pdf']);
  assert.deepEqual(a.errors, []); await a.close();
});

test('a student with no paper isn’t waited for, and an assignment she returned reads Returned everywhere', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await say(p, 'Ria Sample', 3); await save(p);
  // Omar isn't scored; Nora handed nothing in, and isn't counted anywhere
  assert.match(await text(p, 'body'), /4 of 5 marked/);
  await fresh(a, 'class/c1/work', '.wst'); await p.waitForFunction(() => /left/.test(document.querySelector('.wst').textContent));
  assert.equal(await text(p, '.wst'), 'Scoring · 1 of 5 left');
  await fresh(a, 'home', 'main'); await p.waitForFunction(() => /1 of 5 left/.test(document.querySelector('main').innerText));
  await fresh(a, 'mark/' + encodeURIComponent(a.id) + '/return', '[data-doreturn]'); await p.click('[data-doreturn]'); await p.waitForSelector('[data-unreturn]'); await p.evaluate(() => window.__mark.saved());
  await fresh(a, 'class/c1/work', '.wst.ret');
  assert.match(await text(p, '.wst'), /^Returned \w+ \d+ · 1 not scored$/);
  await fresh(a, 'home', '[data-raw]'); await p.waitForFunction(() => /Nothing to mark, hand back or plan/.test(document.querySelector('main').innerText));
  assert.doesNotMatch(await text(p, 'main'), /\d of 5 left|Finish marking/);
  // scored, it's Returned and nothing more; work kept before the no-paper names were on its row gets them as it opens
  const row = async f => p.evaluate(async (id, f) => { const db = await new Promise(r => { const q = indexedDB.open('grading-studio-keep'); q.onsuccess = () => r(q.result); }); const o = db.transaction('meta', 'readwrite').objectStore('meta'), m = await new Promise(r => { o.get(id).onsuccess = e => r(e.target.result); }); if (f) { delete m.np; delete m.none; await new Promise(r => { o.put(m, id).onsuccess = r; }); } db.close(); return { n: m.n, np: m.np, none: m.none }; }, a.id, f);
  assert.deepEqual(await row(), { n: 6, np: ['Nora Blank'], none: 1 }); await row(true);
  await fresh(a, 'mark/' + encodeURIComponent(a.id), '.mk-cmt:not([disabled])'); await ready(p);
  let m; for (let i = 0; i < 40 && !(m = await row()).none; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(m, { n: 6, np: ['Nora Blank'], none: 1 });
  await say(p, 'Omar Khalid', 2); await save(p); await fresh(a, 'class/c1/work', '.wst.ret');
  assert.match(await text(p, '.wst'), /^Returned \w+ \d+$/);
  assert.deepEqual(a.errors, []); await a.close();
});

test('one student’s export names a file that couldn’t be made, and doesn’t say they have theirs', { timeout: 120000 }, async () => {
  const good = await makePaper({ title: 'Zoe Zephyr plan' });
  const a = await start({ files: { 'Zoe Zephyr/Plan.pdf': good } }), { p } = a;
  await row0(a, 'Zoe Zephyr'); await ret(a); await opt(p, 'One PDF', false);
  await p.evaluate(() => { const st = window.__mark.state().batch.students.find(s => s.key === 'Zoe Zephyr'); for (const f of st.files) f.marks[0] = [{ t: 'stamp', k: 'check', x: 200, y: 500, size: 20, color: '#1F8A4C' }]; const f = st.files.find(f => /Plan/.test(f.name)); f.data = f.data.slice(0, 40); f.pdf = null; });
  const one = await a.dl.next(() => p.click('[data-rtone]'));
  assert.match(one.name, /Zoe Zephyr/);
  await p.waitForSelector('#xOneFails');
  assert.match(await text(p, '#xOneFails'), /1 file isn’t in this export: .*Plan\.pdf: /);
  assert.equal(await p.evaluate(() => window.__mark.state().batch.students.find(s => s.key === 'Zoe Zephyr').grade.sent || 0), 0);
  assert.doesNotMatch(await text(p, '#rtOne'), /exported/);
  await a.close();
});

test('the grade sheet says Nothing turned in only for a student who turned nothing in', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await say(p, 'Nora Blank', 3); await save(p); await ret(a); await listen(p);
  const z = await zipped(a), sheet = Object.keys(z).find(k => /^Grade sheet/.test(k));
  const said = (await drawn(p, z[sheet])).map(x => x.text).join(' ') + ' ' + await drew(p);
  assert.equal(said.split('Nothing turned in').length - 1, 1, 'Nora only'); assert.match(said, /No marks on this paper/);
  assert.deepEqual(a.errors, []); await a.close();
});

test('student folders, the grade sheet and the sharpness stay as she set them', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await ret(a);
  assert.equal(await isOn(p, 'Keep student folders'), true); assert.equal(await isOn(p, 'Add the grade sheet'), true);
  await opt(p, 'Keep student folders', false); await opt(p, 'Add the grade sheet', false);
  await p.evaluate(() => [...document.querySelectorAll('.sharp button,.sharp [role=radio],.sharp label')].find(e => /Extra sharp/.test(e.textContent)).click());
  const kept = async why => { assert.equal(await isOn(p, 'Keep student folders'), false, why); assert.equal(await isOn(p, 'Add the grade sheet'), false, why); assert.match(await text(p, '[data-xoptssay]'), /extra sharp/i, why); };
  await kept('as set');
  await p.evaluate(() => { location.hash = location.hash.replace('/return', '/grades'); }); await p.waitForFunction(() => !document.querySelector('.mk-ret'));
  await ret(a); await kept('after the Grades tab');
  await fresh(a, 'mark/' + encodeURIComponent(a.id) + '/return', '[data-xoptssay]'); await p.waitForFunction(() => document.querySelector('#xCheck')); await kept('after opening it again');
  assert.deepEqual(Object.keys(await zipped(a)).filter(k => /\/|^Grade sheet/.test(k)), []);
  assert.deepEqual(a.errors, []); await a.close();
});

test('with names hidden, exporting one paper says the paper’s number and never the name', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await row0(a, 'Aria Testwell');
  await p.evaluate(() => { window.__mark.state().batch.anon = { on: true, order: [5, 4, 3, 2, 1, 0] }; });
  await ret(a); const who = /Export (Paper \d)/.exec(await text(p, '[data-rtone]'))[1];
  await a.dl.next(() => p.click('[data-rtone]')); await p.waitForSelector('.toast');
  assert.deepEqual(await p.$$eval('.toast', l => l.map(e => e.textContent.trim())), ['Saved the file for ' + who + '.']);
  const all = await text(p, 'body'); for (const w of WORDS) assert.ok(!all.includes(w), w);
  assert.match(await text(p, '[data-xskipped]'), /left out: Paper \d, Paper \d\.$/);
  assert.deepEqual(a.errors, []); await a.close();
});
