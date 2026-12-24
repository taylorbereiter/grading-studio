// A scan and a folder from Google Drive (the owner's request: both, when bringing papers in). Google's chooser hands the app only what
// is picked in it (drive.file), never what is inside a picked folder, so "A folder from Google Drive…" takes the papers she selects
// in it, many at once, and a folder picked as it is opens in a second chooser inside it. "A scan from Google Drive…" sends one PDF
// into the same split as a scan from the computer. Offered on Home's Bring in papers and on an assignment. Google is played by this
// test (its chooser and Drive's answers), so no real account is reached. Every student and file here is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { makePaper } = require('../../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const onDisk = require('./site-path');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/next/') p = '/next/index.html';
    // the current app too, which opens what the new app saved (C-086 to C-089)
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

// Google, as far as the app uses it: the sign-in script, the chooser (window.__picks: what it hands back next, in order), and Drive's
// answers from D (papers and videos by id; folders it makes; files it is sent).
async function fakeGoogle(page, D) {
  await page.evaluateOnNewDocument(() => {
    window.__picks = []; window.__pickerSeen = [];
    const P = {
      ViewId: { DOCS: 'docs' }, DocsViewMode: { LIST: 'list' }, Feature: { MULTISELECT_ENABLED: 'multi', SUPPORT_DRIVES: 'drives' },
      Action: { PICKED: 'picked', CANCEL: 'cancel' }, Response: { ACTION: 'action', DOCUMENTS: 'docs' },
      DocsView: class { constructor() { this.o = {}; } setIncludeFolders() { return this; } setMode() { return this; } setSelectFolderEnabled(v) { this.o.pickFolder = v; return this; } setMimeTypes(v) { this.o.mimes = v; return this; } setParent(v) { this.o.parent = v; return this; } setLabel(v) { this.o.label = v; return this; } setOwnedByMe() { return this; } setEnableDrives() { return this; } },
      PickerBuilder: class {
        constructor() { this.o = { features: [], views: [] }; }
        setOAuthToken(t) { this.o.token = t; return this; } setAppId() { return this; } setOrigin() { return this; } setTitle(v) { this.o.title = v; return this; }
        addView(v) { this.o.views.push(v.o); return this; } enableFeature(f) { this.o.features.push(f); return this; } setCallback(cb) { this.cb = cb; return this; }
        build() { return { setVisible: () => { window.__pickerSeen.push(this.o); if (document.querySelector('dialog:modal')) setTimeout(() => { throw new Error('Google’s chooser is behind a box of the app’s own'); }); const docs = window.__picks.shift() || []; setTimeout(() => this.cb(docs.length ? { action: 'picked', docs } : { action: 'cancel' }), 20); } }; }
      },
    };
    window.google = { picker: P, accounts: { oauth2: { initTokenClient: o => ({ requestAccessToken: () => setTimeout(() => o.callback({ access_token: 'tok', expires_in: 3600, scope: o.scope }), 10) }), revoke: () => {} } } };
    window.gapi = { load: (n, o) => setTimeout(o.callback, 0) };
  });
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = r.url();
    if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u) || /^(data|blob|about):/.test(u)) return r.continue();
    D.asked.push(r.method() + ' ' + u);
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Expose-Headers': 'Content-Length, Content-Type' };
    const json = (o, status = 200) => r.respond({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
    if (r.method() === 'OPTIONS') return r.respond({ status: 204, headers: cors, body: '' });
    if (/\/about\?/.test(u)) return json({ user: { emailAddress: 'teacher@example.com' } });
    if (/googleapis\.com\/drive\/v3\/files\?/.test(u) && r.method() === 'POST') {   // a folder: only under one it made, or My Drive (drive.file)
      const pd = r.postData() || '', parent = (/"parents":\["([^"]+)"/.exec(pd) || [])[1], name = (/"name":"([^"]+)"/.exec(pd) || [])[1];
      if (parent && parent !== 'root' && !parent.startsWith('made')) return json({ error: { message: 'File not found' } }, 404);
      const id = 'made' + (D.folders.length + 1); D.folders.push({ id, name, parent }); return json({ id });
    }
    if (/upload\/drive\/v3\/files\?uploadType=multipart/.test(u)) return (async () => { const pd = r.postData() || await r.fetchPostData() || ''; D.sent.push({ name: (/"name":"([^"]+)"/.exec(pd) || [])[1], parent: (/"parents":\["([^"]+)"/.exec(pd) || [])[1] }); return json({ id: 'up' + D.sent.length }); })();
    if (/drive\/v3\/files\/[\w-]+\?fields=parents/.test(u)) return json({ parents: ['1ParentNotOursParentNotOurs000000'] });
    const fm = /drive\/v3\/files\/([\w-]+)\?fields=id/.exec(u);
    if (fm) return D.videos[fm[1]] ? json({ id: fm[1] }) : json({ error: { message: 'File not found' } }, 404);
    const m = /drive\/v3\/files\/([\w-]+)\?alt=media/.exec(u);
    if (m && D.videos[m[1]]) return r.respond({ status: 200, headers: { ...cors, 'Content-Length': String(D.videos[m[1]].length) }, contentType: 'video/webm', body: D.videos[m[1]] });
    if (m && D.papers[m[1]]) return r.respond({ status: 200, headers: cors, contentType: 'application/pdf', body: D.papers[m[1]] });
    if (m) return json({ error: { message: 'File not found' } }, 404);
    if (/appDataFolder/.test(u)) return json({ files: [] });   // the sync's own file: not part of this test
    json({ error: { message: 'not in this test' } }, 404);
  });
}
async function page(ctx, errors, D) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.setBypassServiceWorker(true);
  await p.evaluateOnNewDocument(STEADY);
  // GS_THROTTLE=6 runs the page that many times slower (CDP), to find what depends on timing before CI does
  if (+process.env.GS_THROTTLE > 1) await (await p.target().createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: +process.env.GS_THROTTLE });
  await p.setViewport({ width: 1440, height: 900 });
  await fakeGoogle(p, D);
  return p;
}
const seed = () => { const s = gradingSeed(), lib = JSON.parse(s.ls['gs.lib']); lib.classes[0].units[0].items.push({ id: 'i9', name: 'Speech', classId: 'c1', type: 'sum', due: '2026-11-20' }); s.ls['gs.lib'] = JSON.stringify(lib); s.ls['gs.gEmail'] = JSON.stringify('teacher@example.com'); return s; };
const menuPick = (p, text) => p.waitForFunction(l => { const it = [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.includes(l)); if (it) it.click(); return !!it; }, { timeout: 30000 }, text);
const tap = (p, sel) => p.waitForFunction(s => { const e = document.querySelector(s); if (e && !e.disabled) e.click(); return !!e && !e.disabled; }, { timeout: 30000 }, sel);
const goTo = async (p, key) => {
  const i = await p.evaluate(k => window.__mark.state().batch.students.findIndex(s => s.key === k), key);
  await p.click('[data-st="' + i + '"]');
  await p.waitForFunction(i => window.__mark.state().cur === i && window.__mark.ready, { timeout: 60000 }, i);
};

const FOLDER = 'application/vnd.google-apps.folder', DIR = '1FolderSpeechFolderSpeechFolder001';
const papers = async () => ({ '1PaperAriaPaperAriaPaperAria00001': await makePaper({ title: 'Aria speech' }), '1PaperBramPaperBramPaperBram00002': await makePaper({ title: 'Bram speech' }) });
const TWO = [{ id: '1PaperAriaPaperAriaPaperAria00001', name: 'Aria Testwell.pdf', mimeType: 'application/pdf', sizeBytes: '900', parentId: DIR },
  { id: '1PaperBramPaperBramPaperBram00002', name: 'Bram Sample.pdf', mimeType: 'application/pdf', sizeBytes: '900', parentId: DIR }];
const stores = p => p.evaluate(() => Promise.all([['grading-studio-added', 'files'], ['grading-studio-videos', 'v']].map(([n, s]) => new Promise(res => { const r = indexedDB.open(n, 1); r.onupgradeneeded = () => r.result.createObjectStore(s); r.onsuccess = () => { r.result.close(); res(); }; }))));
const opened = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 });
const keys = p => p.evaluate(() => window.__mark.state().batch.students.filter(s => s.files.length).map(s => s.key).sort());
const menu = async p => { await p.waitForSelector('.pop [role="menuitem"]', { visible: true }); return p.$$eval('.pop [role="menuitem"] b', l => l.map(e => e.textContent)); };

test('an assignment: A folder from Google Drive… opens the picked folder in a second chooser and brings in the papers selected there', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const D = { asked: [], folders: [], sent: [], videos: {}, papers: await papers() };
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  // first the folder itself (picking it hands over nothing inside it), then the papers selected inside it
  await p.evaluate((dir, two) => { window.__picks.push([{ id: dir, name: 'Speech papers', mimeType: 'application/vnd.google-apps.folder', parentId: 'root' }], two); }, DIR, TWO);
  await p.click('[data-bring-for="i9"]');
  const items = await menu(p);
  assert.deepEqual(items.slice(0, 7), ['Files or a ZIP…', 'A folder…', 'From Google Drive', 'A folder from Google Drive…', 'A scan to split…', 'A scan from Google Drive…', 'Files to match to a roster…']);
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('.pop [role="menuitem"]')].some(e => /Videos stay in Drive, with nothing to download\. Folders inside it aren’t read\./.test(e.textContent))), 'the hint says videos aren’t downloaded, and what can’t be read');
  await menuPick(p, 'A folder from Google Drive');
  await opened(p);
  const seen = await p.evaluate(() => window.__pickerSeen);
  assert.equal(seen.length, 2, 'two choosers: the folder, then its papers');
  assert.equal(seen[0].title, 'Pick the folder, or open it and select what’s in it');
  assert.ok(seen[0].features.includes('multi') && seen[0].views.slice(0, -1).every(v => v.pickFolder) && seen[0].views.at(-1).label === 'All videos', 'the first takes a folder, or many papers at once');
  assert.equal(seen[1].views[0].parent, DIR, 'the second opens inside the folder');
  assert.equal(seen[1].views[0].label, 'Speech papers');
  assert.equal(seen[1].title, 'Select everything in Speech papers (Ctrl+A or ⌘A), then press Select');
  assert.ok(seen[1].features.includes('multi') && !seen[1].views.some(v => v.pickFolder), 'many papers, no folders');
  assert.deepEqual(await keys(p), ['Aria Testwell', 'Bram Sample']);
  assert.deepEqual(await p.evaluate(() => window.__mark.state().batch.drive), { id: DIR, name: 'Speech papers', kind: 'folder' }, 'Return can save next to them, in the folder she picked');
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('gs.gPaperDir'))), DIR, 'the chooser opens there next time');
  assert.ok(!D.asked.some(u => /files\?q=|files\?spaces=drive/.test(u)), 'the app never lists her Drive or the folder');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Home: A folder from Google Drive… with the papers selected straight away; A scan from Google Drive… reaches the split', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const D = { asked: [], folders: [], sent: [], videos: {}, papers: await papers() };
  D.papers['1ScanEveryoneScanEveryoneScan0003'] = await makePaper({ title: 'Everyone', pages: 2 });
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/home');
  await p.waitForSelector('[data-hbring]', { timeout: 60000 });
  // A scan from Google Drive…: one PDF, into the same split as a scan from the computer
  await p.evaluate(() => { window.__picks.push([{ id: '1ScanEveryoneScanEveryoneScan0003', name: 'Everyone.pdf', mimeType: 'application/pdf', sizeBytes: '900' }]); });
  await p.click('[data-hbring]');
  assert.deepEqual(await menu(p), ['Files or a ZIP…', 'A folder…', 'From Google Drive', 'A folder from Google Drive…', 'A scan to split…', 'A scan from Google Drive…', 'Files to match to a roster…']);
  await menuPick(p, 'A scan from Google Drive');
  await p.waitForSelector('.mk-split', { timeout: 60000 });
  await p.waitForFunction(() => window.__split && window.__split() && window.__split().thumbs.filter(Boolean).length === 2, { timeout: 90000 });
  const scanSeen = await p.evaluate(() => window.__pickerSeen[0]);
  assert.ok(!scanSeen.features.includes('multi'), 'one scan');
  assert.ok(scanSeen.views[0].mimes.split(',').includes('application/pdf') && !scanSeen.views[0].mimes.includes('image/'), 'PDFs only');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.mk-split'), { timeout: 15000 });

  // A folder from Google Drive…: she opens the folder and selects its papers in the first chooser; they come in as a download
  await p.evaluate(two => { window.__picks.length = 0; window.__picks.push(two); }, TWO);
  await p.click('[data-hbring]'); await menu(p);
  await menuPick(p, 'A folder from Google Drive');
  // her class knows both names, so she is asked which of its assignments these are for
  await p.waitForSelector('[data-arrive] [data-arcard]', { timeout: 60000 }); await p.click('[data-argo]');
  await opened(p);
  assert.equal(await p.evaluate(() => window.__pickerSeen.length), 2, 'no second chooser when the papers were picked');
  assert.deepEqual(await keys(p), ['Aria Testwell', 'Bram Sample']);
  assert.equal(await p.evaluate(() => window.__mark.state().batch.drive.kind), 'files');
  assert.ok(!D.asked.some(u => /files\?q=|files\?spaces=drive/.test(u)), 'the app never lists her Drive');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('an assignment: A scan from Google Drive… splits the picked PDF onto the class, for that assignment', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const D = { asked: [], folders: [], sent: [], videos: {}, papers: { '1ScanEveryoneScanEveryoneScan0003': await makePaper({ title: 'Everyone', pages: 3 }) } };
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await p.evaluate(() => { window.__picks.push([{ id: '1ScanEveryoneScanEveryoneScan0003', name: 'Everyone.pdf', mimeType: 'application/pdf', sizeBytes: '900' }]); });
  await p.click('[data-bring-for="i9"]'); await menu(p);
  await menuPick(p, 'A scan from Google Drive');
  await p.waitForSelector('.mk-split', { timeout: 60000 });
  await p.waitForFunction(() => window.__split && window.__split() && window.__split().thumbs.filter(Boolean).length === 3, { timeout: 90000 });
  assert.ok(await p.$('[data-spn]'), 'the class’s names to give pages to');
  assert.deepEqual(errors, []);
  await ctx.close();
});
