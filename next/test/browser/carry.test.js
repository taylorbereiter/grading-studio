// Carrying work in the new app (stage 6, item 4): the take-home file made and brought in, a new school year and opening the
// archived one, and Remove from this computer. The save box and the folder are the browser's own private folder (OPFS), so
// nothing on the computer is touched. Every student here is made up.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, catchDownloads, pickFile, idbRead } = require('../../../test/helpers/app.js');
const { gradingSeed } = require('../../../test/helpers/steady.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const onDisk = require('./site-path');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png' };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/next/') p = '/next/index.html';
    const ok = /^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p);
    const f = onDisk(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}
let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

const until = async (f, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t0 > ms) return v; await new Promise(r => setTimeout(r, 100)); } };
// "Choose a folder…" gets a folder called Mine in the browser's private folder.
// The save box gets a file of that name in the browser's private folder; the folder box a folder called Mine.
const chooser = async p => { await p.setBypassServiceWorker(true); await p.evaluateOnNewDocument(() => {
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Mine', { create: true });
  // (headless Chrome dies on a private-folder file named with a dash like the one in 2026–27, so the test's names are plain)
  window.showSaveFilePicker = async o => (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName.replace(/[^\x20-\x7e]/g, '-'), { create: true });
}); };
// A private browser context dies reading a stored folder back (headless Chrome), so each test uses the main one, emptied first.
const clean = p => p.evaluate(async () => {
  localStorage.clear();
  for (const d of await indexedDB.databases()) await new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r; });
  const root = await navigator.storage.getDirectory(); for await (const [n] of root.entries()) await root.removeEntry(n, { recursive: true });
});
async function open() { const p = await browser.newPage(); if (process.env.SHOW) { p.on('console', m => console.log('PAGE', m.type(), m.text())); p.on('pageerror', e => console.log('PAGEERR', e.message)); p.on('error', e => console.log('CRASH', e.message)); p.on('framenavigated', f => f === p.mainFrame() && console.log('NAV', f.url())); p.on('close', () => console.log('CLOSED')); } await chooser(p); await p.goto(srv.url + 'blank'); await clean(p); await plant(p, gradingSeed()); return p; }
const say = p => p.$eval('[data-svsay]', e => e.dataset.svsay).catch(() => '');
const inFolder = (p, sub) => p.evaluate(async sub => {
  let d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Mine')).getDirectoryHandle('Grading Studio');
  if (sub) d = await d.getDirectoryHandle(sub);
  const o = []; for await (const [n] of d.entries()) o.push(n); return o.sort();
}, sub);
const workOf = (p, id) => p.evaluate(id => new Promise(res => { const r = indexedDB.open('grading-studio-keep'); r.onupgradeneeded = () => r.transaction.abort(); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('work')) return res(null); const q = db.transaction('work').objectStore('work').get(id); q.onsuccess = () => { db.close(); res(q.result || null); }; }; r.onerror = () => res(null); }), id);
const toasts = p => p.$$eval('.toast', l => l.map(e => e.textContent).join(' | ')).catch(() => '');

const os = require('os');
// A file made in the page's private folder, written to disk so it can be handed to a file box.
async function fileOut(p, name) {
  const b64 = await p.evaluate(async n => { const f = await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile(), u = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }, name);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-carry-')), name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f;
}
const files = p => p.evaluate(async () => { const o = []; for await (const [n, h] of (await navigator.storage.getDirectory()).entries()) if (h.kind === 'file') o.push(n); return o.sort(); });
const libOf = p => p.evaluate(() => JSON.parse(localStorage.getItem('gs.lib') || 'null'));
// A box opened a moment ago can still be taking the focus: type, and type again until the box says it.
const typeIn = async (p, sel, v) => {
  for (let n = 0; n < 4; n++) {
    // the box from a step before can still be closing, so wait for the box each time and try again if it went away under us
    try {
      await p.waitForSelector(sel, { timeout: 10000 });
      await p.focus(sel); await p.keyboard.down('Control'); await p.keyboard.press('KeyA'); await p.keyboard.up('Control'); await p.keyboard.press('Backspace'); await p.type(sel, v);
      if (await p.$eval(sel, e => e.value) === v) return;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('could not type into ' + sel);
};
const settings = async p => { await p.goto(srv.url + 'next/#/settings/saving'); await p.waitForSelector('[data-svcarry]', { timeout: 30000 }); };
const PASS = 'three plain words';

// A press that ends in the page being loaded again. Closing a dialog steps the browser's history too, so a navigation alone says nothing.
const loadedAgain = async (p, press) => { await p.evaluate(() => { window.stillHere = 1; }); await press(); await p.waitForFunction(() => !window.stillHere, { timeout: 90000 }); };

test('take my work with me: a protected file, the wrong passphrase turned away, and brought in on an empty browser', async () => {
  const p = await open();
  await settings(p);
  await until(() => workOf(p, 'gs.b.n1'));
  await p.click('[data-svtake]');
  await p.waitForSelector('dialog[open] [data-svp1]');
  await p.waitForSelector('[data-svlack]');
  assert.match(await p.$eval('[data-svlack]', e => e.textContent), /Narrative essay/, 'says which downloads have no papers here');
  await typeIn(p, 'dialog[open] [data-svp1]', 'short'); await typeIn(p, 'dialog[open] [data-svp2]', 'short'); await p.click('dialog[open] [data-ok]');
  assert.match(await p.$eval('.sv-err', e => e.textContent), /at least 8/);
  await typeIn(p, 'dialog[open] [data-svp1]', PASS); await typeIn(p, 'dialog[open] [data-svp2]', PASS); await p.click('dialog[open] [data-ok]');
  await p.waitForSelector('[data-svsaid]', { timeout: 60000 });
  assert.match(await p.$eval('[data-svsaid]', e => e.textContent), /^Done: Grading Studio work \d{4}-\d\d-\d\d\.gswork/);
  const name = (await files(p)).find(n => n.endsWith('.gswork'));
  assert.ok(name, 'the file was written');
  const file = await fileOut(p, name);
  await p.click('dialog[open] [data-ok]');
  // an empty browser brings it in
  await p.goto(srv.url + 'blank'); await clean(p);
  await settings(p);
  assert.equal(await workOf(p, 'gs.b.n1'), null);
  await (await p.$('[data-svbringin]')).uploadFile(file);
  await p.waitForSelector('dialog[open] [data-svp1]');
  await typeIn(p, 'dialog[open] [data-svp1]', 'not the passphrase'); await p.click('dialog[open] [data-ok]');
  await p.waitForSelector('.sv-err', { timeout: 60000 });
  assert.match(await p.$eval('.sv-err', e => e.textContent), /doesn’t open this file/);
  await typeIn(p, 'dialog[open] [data-svp1]', PASS); await p.click('dialog[open] [data-ok]');
  await p.waitForSelector('[data-svpreview]', { timeout: 60000 });
  const pv = await p.$eval('[data-svpreview]', e => e.textContent);
  assert.match(pv, /2 new downloads/); assert.match(pv, /Narrative essay/); assert.match(pv, /Poetry analysis/);
  await loadedAgain(p, () => p.click('[data-svbringgo]'));
  await p.waitForSelector('[data-svcarry]', { timeout: 30000 });
  const w = await until(() => workOf(p, 'gs.b.n1'));
  assert.ok(w && Object.keys(w.s).length === 6, 'every student’s work came in');
  assert.equal((await libOf(p)).classes.length, 2, 'the classes came in');
  // bringing the same file in again finds nothing to do
  await (await p.$('[data-svbringin]')).uploadFile(file);
  await p.waitForSelector('dialog[open] [data-svp1]'); await typeIn(p, 'dialog[open] [data-svp1]', PASS); await p.click('dialog[open] [data-ok]');
  await p.waitForSelector('[data-svnothing]', { timeout: 60000 });
  await p.close();
});

test('a video taken out to free room keeps its place and size in a take-home file, so the download is still the same one', { timeout: 120000 }, async t => {
  const p = await open(); t.after(() => p.close());
  const box = (mode, id, v) => p.evaluate((mode, id, v) => new Promise((res, rej) => { const r = indexedDB.open('grading-studio-keep'); r.onerror = () => rej(r.error); r.onsuccess = () => { const tx = r.result.transaction(['papers', 'meta'], mode), o = tx.objectStore('papers'); let q;
    if (v) { o.put(v, id); const g = tx.objectStore('meta').get(id); g.onsuccess = () => tx.objectStore('meta').put({ ...(g.result || { id, name: 'Narrative essay', n: 1, t: 1 }), papers: true }, id); } else q = o.get(id); tx.oncomplete = () => { r.result.close(); res(q ? q.result && q.result.entries.map(e => [e.path, e.data ? e.data.length : null, e.size ?? null, !!e.off]) : 1); }; }; }), mode, id, v);
  await box('readwrite', 'gs.b.n1', { id: 'gs.b.n1', label: 'Narrative essay', entries: [{ path: 'Made Up/Talk.mp4', data: null, size: 7654321, off: true }, { path: 'Made Up/Notes.txt', data: null }] });
  await settings(p); await p.click('[data-svtake]');
  await typeIn(p, 'dialog[open] [data-svp1]', PASS); await typeIn(p, 'dialog[open] [data-svp2]', PASS); await p.click('dialog[open] [data-ok]');
  await p.waitForSelector('[data-svsaid]', { timeout: 60000 });
  const file = await fileOut(p, (await files(p)).find(n => n.endsWith('.gswork')));
  await p.goto(srv.url + 'blank'); await clean(p); await settings(p);
  await (await p.$('[data-svbringin]')).uploadFile(file); await typeIn(p, 'dialog[open] [data-svp1]', PASS); await p.click('dialog[open] [data-ok]');
  await p.waitForSelector('[data-svpreview]', { timeout: 60000 }); await loadedAgain(p, () => p.click('[data-svbringgo]')); await p.waitForSelector('[data-svcarry]', { timeout: 30000 });
  assert.deepEqual(await box('readonly', 'gs.b.n1'), [['Made Up/Talk.mp4', null, 7654321, true], ['Made Up/Notes.txt', null, null, false]]);
});

test('a take-home file with only a new term grade still offers the transfer and keeps a zero on reload', async t => {
  const p = await open();
  t.after(() => p.close());
  await p.evaluate(() => {
    const l = JSON.parse(localStorage.getItem('gs.lib')), c = l.classes[0];
    c.way = 'myp'; c.ib = { group: 'sci' }; c.lv = { t1: { [c.names[0]]: { A: 3, B: 4, t: 1 } } };
    localStorage.setItem('gs.lib', JSON.stringify(l));
  });
  await p.goto(srv.url + 'next/#/class/c1/grades');
  await p.waitForSelector('table.book[data-myp][data-term="t1"] [data-fit="0:A"]');
  const before = await libOf(p), who = before.classes[0].names[0];
  const grades = async () => (await libOf(p)).classes[0].lv.t1[who];
  await p.click('[data-fit="0:A"]');
  await p.waitForSelector('dialog[open] [data-lv="A:0"]'); await p.click('dialog[open] [data-lv="A:0"]');
  assert.ok(await until(async () => (await grades()).A === 0));
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await settings(p); await p.click('[data-svtake]');
  await p.waitForSelector('dialog[open] [data-svp1]');
  await typeIn(p, 'dialog[open] [data-svp1]', PASS); await typeIn(p, 'dialog[open] [data-svp2]', PASS);
  await p.click('dialog[open] [data-ok]'); await p.waitForSelector('[data-svsaid]', { timeout: 60000 });
  const file = await fileOut(p, (await files(p)).find(n => n.endsWith('.gswork')));
  // The receiving computer has the same classes, downloads and settings, with the old grade.
  await p.goto(srv.url + 'blank');
  await p.evaluate(lib => localStorage.setItem('gs.lib', JSON.stringify(lib)), before);
  await settings(p);
  assert.equal((await grades()).A, 3);
  const preview = async () => {
    await (await p.$('[data-svbringin]')).uploadFile(file);
    await p.waitForSelector('dialog[open] [data-svp1]'); await typeIn(p, 'dialog[open] [data-svp1]', PASS);
    await p.click('dialog[open] [data-ok]'); await p.waitForSelector('[data-svpreview]', { timeout: 60000 });
  };
  await preview();
  assert.ok(await p.$('[data-svbringgo]'));
  await loadedAgain(p, () => p.click('[data-svbringgo]'));
  await p.waitForSelector('[data-svcarry]');
  const r = await grades();
  assert.deepEqual([r.A, r.B], [0, 4]);
  await preview();
  assert.ok(await p.$('[data-svnothing]'));
});

test('a plain take-home download counts as a backup only after the file is checked', async t => {
  const p = await open(); t.after(() => p.close());
  await settings(p);
  await p.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.setItem('gs.lastBackup', '123'); });
  const dl = await catchDownloads(p); t.after(() => dl.close());
  const download = async () => {
    await p.click('[data-svtake]');
    await p.waitForSelector('dialog[open] [data-svp1]');
    await typeIn(p, 'dialog[open] [data-svp1]', PASS); await typeIn(p, 'dialog[open] [data-svp2]', PASS);
    const copy = await dl.next(() => p.click('dialog[open] [data-ok]'));
    await p.waitForSelector('[data-svdownload]');
    assert.equal(await p.evaluate(() => localStorage.getItem('gs.lastBackup')), '123');
    return copy.bytes;
  };
  await download(); await p.click('[data-svdownloadcancel]');
  await p.waitForSelector('dialog[open]', { hidden: true });
  const bytes = await download();
  t.after(await pickFile(p, '[data-svdownload]', bytes, 'checked.gswork'));
  await p.waitForSelector('[data-svsaid]');
  assert.match(await p.$eval('[data-svsaid]', e => e.textContent), /checked\.gswork/);
  assert.ok(await p.evaluate(() => +localStorage.getItem('gs.lastBackup') > 123));
});

test('Take my work with me waits for the missing-papers check before opening so its button never shifts under a click', async t => {
  const p = await open(); t.after(() => p.close());
  await p.evaluateOnNewDocument(() => {
    window.__delayKeepOpen = false;
    window.__takeMount = null;
    // where it is laid out: the box slides a few pixels as it opens, and that is not the button moving in it
    window.__topOf = el => { let y = 0; for (let e = el; e; e = e.offsetParent) y += e.offsetTop; return y; };
    const origOpen = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function(name, ...rest) {
      const req = origOpen.call(this, name, ...rest);
      if (window.__delayKeepOpen && name === 'grading-studio-keep') {
        const desc = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess');
        let userFn = null;
        Object.defineProperty(req, 'onsuccess', {
          get: () => userFn,
          set(fn) {
            userFn = fn;
            desc.set.call(req, function(ev) { setTimeout(() => fn && fn.call(this, ev), 80); });
          },
          configurable: true,
        });
      }
      return req;
    };
    const mo = new MutationObserver(() => {
      const ok = document.querySelector('dialog[open] [data-ok]');
      if (ok && !window.__takeMount) {
        window.__takeMount = {
          lackPresent: !!document.querySelector('[data-svlack]'),
          okTop: window.__topOf(ok),
        };
      }
    });
    document.addEventListener('DOMContentLoaded', () => mo.observe(document.documentElement, { childList: true, subtree: true }));
  });
  await settings(p);
  await p.evaluate(() => { window.__delayKeepOpen = true; });
  await p.click('[data-svtake]');
  await p.waitForSelector('dialog[open] [data-svp1]');
  await p.waitForSelector('[data-svlack]');
  const got = await p.evaluate(() => ({
    mount: window.__takeMount,
    okTopAfter: window.__topOf(document.querySelector('dialog[open] [data-ok]')),
  }));
  assert.equal(got.mount && got.mount.lackPresent, true, 'missing-papers warning must be present when the dialog first opens');
  assert.equal(got.okTopAfter, got.mount.okTop, 'Take dialog OK button must not shift vertically after opening');
});

test('a canceled year download keeps the original grades and backup date', async t => {
  const p = await open(); t.after(() => p.close());
  await settings(p); await p.waitForSelector('[data-svyearnew]');
  const read = async () => await p.evaluate(() => JSON.parse(localStorage.getItem('gs.b.n1'))) || await workOf(p, 'gs.b.n1');
  const work = await read(), lib = await libOf(p);
  assert.ok(work && Object.keys(work.s).length);
  // Simulate a browser without a save box, and a blocked download.
  await p.evaluate(() => {
    localStorage.setItem('gs.lastBackup', '123');
    window.showSaveFilePicker = undefined;
    window.addEventListener('click', e => {
      if (e.target.matches('a[download]')) { e.preventDefault(); window.blockedYear = true; }
    }, true);
  });
  await p.click('[data-svyearnew]'); await p.waitForSelector('[data-svnewyear]');
  await typeIn(p, '[data-svyfrom]', '2026–27'); await typeIn(p, '[data-svyto]', '2027–28');
  await typeIn(p, 'dialog[open] [data-svp1]', PASS); await typeIn(p, 'dialog[open] [data-svp2]', PASS);
  await p.click('[data-svyeargo]');
  await p.waitForSelector('[data-svdownload], [data-svsaid]', { timeout: 60000 });
  assert.equal(await p.evaluate(() => window.blockedYear), true);
  assert.ok(await read(), 'never clear the old year just because the browser was handed a download');
  await p.click('[data-svdownloadcancel]'); await p.waitForSelector('[data-svnewyear]');
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.lastBackup')), '123');
  assert.deepEqual(await libOf(p), lib);
  assert.deepEqual(await read(), work);
});

test('the downloaded year must match before a switch in either direction', async t => {
  const p = await open(); t.after(() => p.close());
  await settings(p); await p.waitForSelector('[data-svyearnew]');
  await p.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.setItem('gs.lastBackup', '123'); });
  const dl = await catchDownloads(p); t.after(() => dl.close());
  // The automatic count update of legacy rows is itself a real edit and
  // would correctly block a year change if it happened during the check.
  assert.ok(await until(async () => (await idbRead(p, 'grading-studio-keep', 'meta')).v.every(m => m.marked != null)));
  const before = await libOf(p);
  const save = async () => {
    await p.click('[data-svyearnew]'); await p.waitForSelector('[data-svnewyear]');
    await typeIn(p, '[data-svyfrom]', '2026–27'); await typeIn(p, '[data-svyto]', '2027–28');
    await typeIn(p, 'dialog[open] [data-svp1]', PASS); await typeIn(p, 'dialog[open] [data-svp2]', PASS);
    const copy = await dl.next(() => p.click('[data-svyeargo]'));
    await p.waitForSelector('[data-svdownload]'); return copy;
  };
  // Same name and length, different bytes. A file name cannot prove this download finished.
  const wrong = await save();
  wrong.bytes[wrong.bytes.length - 1] ^= 1;
  t.after(await pickFile(p, '[data-svdownload]', wrong.bytes, 'year.gswork'));
  await p.waitForSelector('[data-svsaid]');
  assert.match(await p.$eval('[data-svsaid]', e => e.textContent), /doesn’t match/);
  assert.deepEqual(await libOf(p), before);
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.lastBackup')), '123');
  await p.click('dialog[open] [data-ok]'); await p.waitForSelector('[data-svsaid]', { hidden: true });
  // Matching bytes under a renamed file are fine. Record the actual name.
  const ok = await save();
  t.after(await pickFile(p, '[data-svdownload]', ok.bytes, 'restorable.gswork'));
  await p.waitForSelector('[data-svsaid]');
  assert.match(await p.$eval('[data-svsaid]', e => e.textContent), /restorable\.gswork/);
  const current = await libOf(p);
  assert.equal(current.year, '2027–28');
  assert.equal(current.years[0].file, 'restorable.gswork');
  await loadedAgain(p, () => p.click('dialog[open] [data-ok]'));
  await p.waitForSelector('[data-svyear]');
  await p.evaluate(() => { window.showSaveFilePicker = undefined; });
  const last = await p.evaluate(() => localStorage.getItem('gs.lastBackup'));
  assert.ok(+last > 123);
  t.after(await pickFile(p, '[data-svyearin]', ok.bytes, 'restorable.gswork'));
  await p.waitForSelector('dialog[open] [data-svp1]'); await typeIn(p, 'dialog[open] [data-svp1]', PASS);
  await p.click('dialog[open] [data-ok]'); await p.waitForSelector('[data-svyopengo]');
  await dl.next(() => p.click('[data-svyopengo]')); await p.waitForSelector('[data-svdownload]');
  await p.click('[data-svdownloadcancel]'); await p.waitForSelector('[data-svyopengo]');
  assert.equal((await libOf(p)).year, '2027–28');
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.lastBackup')), last);
});

test('a new school year: the year goes into a checked file, the classes carry on empty, and the archived year opens again', async () => {
  const p = await open();
  await settings(p);
  await until(() => workOf(p, 'gs.b.n1'));
  await p.waitForSelector('[data-svyear]');
  assert.match(await p.$eval('[data-svyearline]', e => e.textContent), /This year: 2026–27/);
  await p.click('[data-svyearnew]');
  await p.waitForSelector('[data-svnewyear]');
  await typeIn(p, '[data-svyto]', '2026–27');
  await typeIn(p, '[data-svyfrom]', '2026–27');
  await typeIn(p, 'dialog[open] [data-svp1]', PASS); await typeIn(p, 'dialog[open] [data-svp2]', PASS);
  await p.click('[data-svyeargo]');
  await p.waitForSelector('.sv-err', { timeout: 5000 });
  assert.match(await p.$eval('.sv-err', e => e.textContent), /different name/);
  await typeIn(p, '[data-svyto]', '2027–28');
  await p.$eval('[data-svyeargo]', e => e.click());
  await p.waitForSelector('[data-svsaid]', { timeout: 90000 });
  assert.match(await p.$eval('[data-svsaid]', e => e.textContent), /Everything from 2026–27 is in Grading Studio 2026-27\.gswork/);
  const name = (await files(p)).find(n => n.endsWith('.gswork'));
  assert.equal(name, 'Grading Studio 2026-27.gswork');
  const L = await libOf(p);
  assert.equal(L.year, '2027–28'); assert.equal(L.years[0].name, '2026–27');
  assert.deepEqual(L.classes.map(c => c.names), [[], []], 'empty class lists');
  assert.equal(L.classes[0].units[0].items.length, 4, 'the cards carry');
  assert.equal(L.classes[0].units[0].items.some(i => i.batchId), false, 'no card points at last year’s download');
  assert.equal(await workOf(p, 'gs.b.n1'), null, 'last year’s work left this browser');
  await loadedAgain(p, () => p.click('dialog[open] [data-ok]'));
  await p.waitForSelector('[data-svyear]', { timeout: 30000 });
  assert.match(await p.$eval('[data-svyear]', e => e.textContent), /This year: 2027–28.*Archived: 2026–27 in Grading Studio 2026-27\.gswork/);
  // open the archived year: this one is saved first, then last year comes back
  const file = await fileOut(p, name);
  await (await p.$('[data-svyearin]')).uploadFile(file);
  await p.waitForSelector('dialog[open] [data-svp1]'); await typeIn(p, 'dialog[open] [data-svp1]', PASS); await p.click('dialog[open] [data-ok]');
  await p.waitForSelector('[data-svyopengo]', { timeout: 60000 });
  assert.match(await p.$eval('[data-svyopengo]', e => e.textContent), /Save 2027–28 and open 2026–27/);
  await loadedAgain(p, () => p.click('[data-svyopengo]'));
  await p.waitForSelector('[data-svyear]', { timeout: 30000 });
  assert.ok((await files(p)).includes('Grading Studio 2027-28.gswork'), 'the year that was here went to its own file first');
  const w = await until(() => workOf(p, 'gs.b.n1'));
  assert.ok(w && Object.keys(w.s).length === 6, 'last year’s work is back');
  const L2 = await libOf(p);
  assert.equal(L2.year, '2026–27'); assert.equal(L2.classes[0].names.length, 6);
  assert.deepEqual(L2.years.map(y => y.name), ['2027–28']);
  await p.close();
});

test('remove from this computer: only after typing REMOVE, and the planning and the look stay', async () => {
  const p = await open();
  await settings(p);
  await until(() => workOf(p, 'gs.b.n1'));
  await p.evaluate(() => { localStorage.setItem('gs.theme', 'midnight'); localStorage.setItem('gsp.keepme', '1'); });
  await p.click('[data-svremove]');
  await p.waitForSelector('dialog[open] [data-svrmtype]');
  assert.match(await p.$eval('dialog[open]', e => e.textContent), /2 downloads.*haven’t made a take-home file/);
  assert.equal(await p.$eval('dialog[open] [data-ok]', e => e.disabled), true, 'not until REMOVE is typed');
  await typeIn(p, '[data-svrmtype]', 'remove');
  await loadedAgain(p, () => p.click('dialog[open] [data-ok]'));
  await p.waitForSelector('[data-svcarry]', { timeout: 30000 });
  assert.equal(await workOf(p, 'gs.b.n1'), null);
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.lib')), null);
  assert.equal(await p.evaluate(() => localStorage.getItem('gs.theme')), 'midnight');
  assert.equal(await p.evaluate(() => localStorage.getItem('gsp.keepme')), '1');
  await p.close();
});
