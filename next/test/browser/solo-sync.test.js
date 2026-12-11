// Only this student and Google Drive sync (11/23): a copy of the flag that came through sync kept switching the mode back on for an
// old assignment, on every sync, even after that assignment was deleted. The fix (#274) keeps the flag on the computer where it was
// turned on: it never goes up to Drive, a copy in Drive is never taken in, and a flag with no time or older than three hours is let
// go. This checks all of it in the new app against a stand-in for Google (no real account, nothing leaves the test), with a fresh
// copy planted in Drive so the three-hour rule can't be what saves it. Every student here is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { zipOf, makePaper } = require('../../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');
const { fakeDrive } = require('./fakedrive.js');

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

let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

async function page(ctx, errors, D) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text() + (m.location().url || ''))) errors.push(m.text()); });
  await p.setBypassServiceWorker(true);
  await p.evaluateOnNewDocument(STEADY);
  await p.setViewport({ width: 1440, height: 900 });
  if (D) await D.hook(p);
  return p;
}
const ls = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem(k)), k);
const until = async (f, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t0 > ms) return v; await new Promise(r => setTimeout(r, 150)); } };
const signedIn = { 'gs.gEmail': JSON.stringify('teacher@example.com') };
async function syncNew(p, D) {
  if (!/#\/settings\/saving/.test(p.url())) { await p.goto(srv.url + 'next/#/settings/saving'); }
  await p.waitForSelector('[data-svsync]:not([disabled])', { timeout: 30000 });
  const n = D.reads || 0;
  await p.evaluate(() => localStorage.removeItem('gs.syncAt'));
  await p.click('[data-svsync]');
  assert.ok(await until(() => (D.reads || 0) > n), 'the sync read the file');
  await p.waitForFunction(() => localStorage.getItem('gs.syncAt') && /synced/.test((document.querySelector('[data-svstate]') || {}).textContent || ''));
}
const stores = p => p.evaluate(() => Promise.all([['grading-studio-added', 'files'], ['grading-studio-videos', 'v']].map(([n, s]) => new Promise(res => { const r = indexedDB.open(n, 1); r.onupgradeneeded = () => r.result.createObjectStore(s); r.onsuccess = () => { r.result.close(); res(); }; }))));
async function openMark(p, id) {
  await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/mark/' + encodeURIComponent(id));
  await p.waitForFunction(() => window.__mark && window.__mark.ready && window.__mark.read && window.__mark.state().batch, { timeout: 60000 });
  await new Promise(r => setTimeout(r, 400));
}
const soloShown = p => p.evaluate(() => !!document.querySelector('.mk-solo'));
// Somewhere else in the app, after a sync and a return to the window: still there, not pulled back to the marking screen.
async function staysAt(p, D, at) {
  await p.goto(srv.url + 'next/#/' + at); await p.waitForSelector('main', { timeout: 30000 });
  await p.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  await new Promise(r => setTimeout(r, 2500));
  return p.evaluate(() => location.hash);
}

test('Only this student stays on the computer where it was turned on: never sent to Drive, never taken in from it, and an old one lets go', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-solo-'));
  const errors = [], D = fakeDrive();
  const seed = () => { const s = gradingSeed(), lib = JSON.parse(s.ls['gs.lib']); lib.classes[0].units[0].items.push({ id: 'i9', name: 'Poster', classId: 'c1', type: 'sum', due: '2026-11-20' }); s.ls['gs.lib'] = JSON.stringify(lib); Object.assign(s.ls, signedIn); return s; };

  // the first computer: a made-up poster download, opened and marked, with Only this student turned on for one student
  const c1 = await browser.createBrowserContext(), a = await page(c1, errors, D);
  await a.goto(srv.url + 'blank'); await plant(a, seed()); await stores(a);
  const z = path.join(dir, 'Poster.zip'); fs.writeFileSync(z, zipOf({ 'Aria Testwell/Poster.pdf': await makePaper({ title: 'A poster' }), 'Bram Sample/Poster.pdf': await makePaper({ title: 'Another poster' }) }));
  await a.goto(srv.url + 'next/#/class/c1/work');
  await a.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await a.click('[data-bring-for="i9"]');
  await a.waitForSelector('.pop [role="menuitem"]');
  const [chooser] = await Promise.all([a.waitForFileChooser(), a.click('.pop [role="menuitem"]')]);
  await chooser.accept([z]);
  await a.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 });
  const id = await a.evaluate(() => window.__mark.state().batch.id), key = await a.evaluate(() => window.__mark.state().batch.students[1].key);
  assert.ok(await until(() => Object.keys(D.blobs).length >= 2 && D.body && (JSON.parse(D.body).files || {})[id], 60000), 'the download and its papers went up');
  await a.evaluate((id, key) => localStorage.setItem('gs.solo', JSON.stringify({ id, key, at: Date.now() })), id, key);
  await openMark(a, id);
  assert.ok(await soloShown(a), 'on the computer where it was turned on, the mode shows (so this check can see it)');
  await syncNew(a, D);
  assert.ok(!('gs.solo' in D.file().ls), 'the flag was not sent to Drive');

  // Drive as it was on 11/23: a copy of the flag in the sync file. A fresh one, so the three-hour rule can't be what lets it go.
  const now = await a.evaluate(() => Date.now()), f = D.file();
  f.ls['gs.solo'] = JSON.stringify({ id, key, at: now }); D.body = JSON.stringify(f); D.etag++;

  // the second computer signs in and syncs: the flag stays out, the marking screen shows everyone, and other screens stay put
  const c2 = await browser.createBrowserContext(), b = await page(c2, errors, D);
  await b.goto(srv.url + 'blank'); await plant(b, { ls: signedIn }); await stores(b);
  await syncNew(b, D);
  assert.ok(await until(async () => ((await ls(b, 'gs.lib')) || { classes: [] }).classes.length === 2), 'the sync brought the classes across');
  assert.ok(await until(async () => !!(await ls(b, 'gs.cloudP') || {})[id]), 'and the poster download');
  assert.equal(await ls(b, 'gs.solo'), null, 'the copy in Drive was not taken in');
  await openMark(b, id);
  assert.equal(await soloShown(b), false, 'the marking screen shows everyone');
  assert.ok(await b.$('.mk-list'), 'with the student list');
  for (const at of ['home', 'class/c1/work', 'settings/saving']) assert.equal(await staysAt(b, D, at), '#/' + at, 'not pulled back from ' + at);
  await syncNew(b, D);
  assert.equal(await ls(b, 'gs.solo'), null, 'nor on the next sync');
  for (const at of ['home', 'class/c1/work']) assert.equal(await staysAt(b, D, at), '#/' + at, 'still not pulled back from ' + at + ' after another sync');

  // the first computer syncs again with that copy in Drive: its own flag is still its own, and nothing else changes it
  await syncNew(a, D);
  assert.equal((await ls(a, 'gs.solo') || {}).key, key, 'the first computer keeps its own flag');

  // a flag left in a browser from before (no time), or one older than three hours, is let go the moment the screen opens
  for (const [what, flag] of [['no time', { id, key }], ['four hours old', { id, key, at: now - 4 * 3600e3 }]]) {
    await b.evaluate(v => localStorage.setItem('gs.solo', v), JSON.stringify(flag));
    await openMark(b, id);
    assert.equal(await soloShown(b), false, 'a flag with ' + what + ' does not take over the screen');
    assert.equal(await ls(b, 'gs.solo'), null, 'and is cleared');
  }
  // and the check can see the mode on this computer when it is really on here
  await b.evaluate((id, key) => localStorage.setItem('gs.solo', JSON.stringify({ id, key, at: Date.now() })), id, key);
  await openMark(b, id);
  assert.ok(await soloShown(b), 'turned on here, it shows here');

  assert.deepEqual(errors, []);
  await c1.close(); await c2.close(); fs.rmSync(dir, { recursive: true, force: true });
});
