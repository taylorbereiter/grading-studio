// A class's videos from Google Drive (the owner's report: a folder of student videos asked to be downloaded, and one whose name says
// nothing could not be watched to see whose it is). Videos picked in Drive come in as links and are never downloaded; each goes to the
// student named in its file name; Watch plays the others so she can choose. They are added to an assignment that has papers, never in
// place of them. Partners and videos keeps the ones no name matches in its own list. Then the app's real service worker plays them,
// also after a hard refresh, and Drive's own player opens for one the page can't play. Google is played by this test, so no real
// account is reached. Every student and file here is made up.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { makePaper, zipOf } = require('../../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const onDisk = require('./site-path');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/next/') p = '/next/index.html';
    // dist/ at the root is what the app's own worker keeps and answers from
    const ok = /^\/(index|planner)\.html$|^\/(sw\.js|version\.json|manifest\.webmanifest)$|^\/icons\/[\w-]+\.png$|^\/lang\/[\w-]+\.js$|^\/dist\/[\w-]+\.(js|css|woff2|webp)$|^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p);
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
        build() {
          // __draw: drawn in the page as Google's is, over everything but the browser's own top layer, with the keyboard on its box in
          // this page, and it waits for a real press. It says 'loaded' once its page has come (__draw 'stuck': it never does)
          let box = null;
          const drawn = docs => {
            const say = r => { box.remove(); box = null; this.cb(r); }, btn = (cls, text, r) => { const b = document.createElement('button'); b.className = cls; b.textContent = text; b.style.cssText = 'padding:20px;margin:20px'; b.onclick = () => say(r); return b; };
            box = document.createElement('div'); const bg = document.createElement('div'), dlg = document.createElement('div');
            bg.className = 'picker-dialog-bg'; bg.style.cssText = 'position:fixed;inset:0;z-index:1000;background:#fff;opacity:.75';
            dlg.className = 'picker-dialog'; dlg.style.cssText = 'position:fixed;inset:50px 60px;z-index:1001;background:#fff;border:1px solid #acacac'; dlg.tabIndex = 0;
            dlg.append(btn('gp-select', 'Select', { action: 'picked', docs }), btn('gp-cancel', 'Cancel', { action: 'cancel' })); box.append(bg, dlg); document.body.append(box); dlg.focus();
            if (window.__draw !== 'stuck') setTimeout(() => this.cb({ action: 'loaded' }), 20);
            window.__gone = () => { box.remove(); box = null; };
          };
          return { isVisible: () => !!box, setVisible: on => {
            if (!on) { if (box) box.remove(); box = null; return; }
            window.__pickerSeen.push(this.o);
            if (document.querySelector('dialog:modal')) setTimeout(() => { throw new Error('Google’s chooser is behind a box of the app’s own'); });
            const docs = window.__picks.shift() || [];
            if (window.__draw) return drawn(docs);
            setTimeout(() => this.cb(docs.length ? { action: 'picked', docs } : { action: 'cancel' }), 20);
          } };
        }
      },
    };
    window.google = { picker: P, accounts: { oauth2: { initTokenClient: o => ({ requestAccessToken: () => setTimeout(() => o.callback({ access_token: window.__tok || 'tok', expires_in: 3600, scope: o.scope }), 10) }), revoke: () => {} } } };
    window.gapi = { load: (n, o) => setTimeout(o.callback, 0) };
  });
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = r.url();
    if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u) || /^(data|blob|about):/.test(u)) return r.continue();
    D.asked.push(r.method() + ' ' + u);
    if (D.down) return r.abort('internetdisconnected');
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
    if (m && D.videos[m[1]]) return Promise.resolve(D.hold).then(() => r.respond({ status: 200, headers: { ...cors, 'Content-Length': String(D.videos[m[1]].length) }, contentType: 'video/webm', body: D.videos[m[1]] }));
    if (m && D.papers[m[1]]) return r.respond({ status: 200, headers: cors, contentType: 'application/pdf', body: D.papers[m[1]] });
    if (m) return json({ error: { message: 'File not found' } }, 404);
    if (/appDataFolder/.test(u)) return json({ files: [] });   // the sync's own file: not part of this test
    json({ error: { message: 'not in this test' } }, 404);
  });
}
async function page(ctx, errors, D, worker) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  // with no worker the page must never find one: it can come in a moment after the page, and then a video would play from Drive here
  if (!worker) { await p.setBypassServiceWorker(true); await p.evaluateOnNewDocument(() => { const C = window.ServiceWorkerContainer && ServiceWorkerContainer.prototype; if (C) { Object.defineProperty(C, 'controller', { get: () => null }); C.getRegistration = async () => undefined; } }); }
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

const stores = p => p.evaluate(() => Promise.all([['grading-studio-added', 'files'], ['grading-studio-videos', 'v']].map(([n, s]) => new Promise(res => { const r = indexedDB.open(n, 1); r.onupgradeneeded = () => r.result.createObjectStore(s); r.onsuccess = () => { r.result.close(); res(); }; }))));
const opened = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && window.__mark.read, { timeout: 60000 });
const keys = p => p.evaluate(() => window.__mark.state().batch.students.filter(s => s.files.length).map(s => s.key).sort());
const menu = async p => { await p.waitForSelector('.pop [role="menuitem"]', { visible: true }); return p.$$eval('.pop [role="menuitem"] b', l => l.map(e => e.textContent)); };

const FOLDER = 'application/vnd.google-apps.folder', DIR = '1FolderSpeechFolderSpeechFolder001';
const vid = (id, name, more) => ({ id, name, mimeType: 'video/quicktime', sizeBytes: '90000000', parentId: DIR, ...more });
const ARIA = vid('1VideoAriaVideoAriaVideoAria00001', 'Aria Testwell speech.MOV'), BRAM = vid('1VideoBramVideoBramVideoBram00002', 'speech - bram sample.mp4', { mimeType: 'video/mp4' });
// a phone's own name, and no kind Drive knows: still a video, and no student's name in it
const PHONE = vid('1VideoPhoneVideoPhoneVideoP00003', 'IMG_4032.MOV', { mimeType: 'application/octet-stream' });
const fresh = () => ({ asked: [], folders: [], sent: [], videos: {}, papers: {} });
const picks = (p, ...l) => p.evaluate(l => { window.__picks.length = 0; window.__picks.push(...l); }, l);
const folder = [{ id: DIR, name: 'Speech videos', mimeType: FOLDER, parentId: 'root' }];
const downloads = D => D.asked.filter(u => /^GET .*alt=media/.test(u));
const links = p => p.evaluate(() => Object.fromEntries(window.__mark.state().batch.students.filter(s => s.files.length).map(s => [s.key, s.files.map(f => (f.kind === 'link' ? (/GsDrive=(\S+)/.exec(new TextDecoder().decode(f.data)) || [])[1] : f.name))])));
const rowOf = (p, name) => p.$$eval('[data-mrrow], [data-bfrow]', (l, name) => l.findIndex(r => r.textContent.includes(name)), name);
const give = (p, sel, label) => p.evaluate((sel, label) => { const s = document.querySelector(sel), o = [...s.options].find(o => o.textContent.includes(label)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }, sel, label);

test('a folder of videos on an assignment: matched by name, the unnamed one watched and given to its student, nothing downloaded', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh(), p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await picks(p, folder, [ARIA, BRAM, PHONE]);
  await p.click('[data-bring-for="i9"]'); await menu(p); await menuPick(p, 'A folder from Google Drive');
  await p.waitForSelector('[data-mr] [data-mrrow="2"]', { timeout: 60000 });
  assert.match(await p.$eval('[data-stay]', e => e.textContent), /stay in your Google Drive/);
  const shown = await p.$$eval('[data-mrrow]', l => l.map(r => [r.querySelector('.bf-path [data-raw]').textContent, r.querySelector('select').selectedOptions[0].textContent]));
  assert.deepEqual(shown, [['Aria Testwell speech.MOV', 'Aria Testwell'], ['speech - bram sample.mp4', 'Bram Sample'], ['IMG_4032.MOV', 'Choose a student…']], 'the videos by their own names, each beside its student');
  // Watch, on the one whose name says nothing: with no worker in this test it is Drive's own player
  await p.click('[data-peek="' + PHONE.id + '"]');
  await p.waitForSelector('[data-peeking="drive"] iframe', { timeout: 30000 });
  assert.equal(await p.$eval('[data-peeking] iframe', e => e.src), 'https://drive.google.com/file/d/' + PHONE.id + '/preview');
  await p.click('[data-peek="' + ARIA.id + '"]');
  await p.waitForFunction(id => { const l = document.querySelectorAll('[data-peeking] iframe'); return l.length === 1 && l[0].src.includes(id); }, { timeout: 30000 }, ARIA.id);
  await p.click('[data-peek="' + ARIA.id + '"]');
  await p.waitForFunction(() => !document.querySelector('[data-peeking]'), { timeout: 15000 });
  await give(p, '[data-mrto="2"]', 'Cleo');
  await p.waitForFunction(() => /3 students/.test(document.querySelector('[data-mrgo]').textContent), { timeout: 15000 });
  await p.click('[data-mrgo]');
  await opened(p);
  const got = await links(p), cleo = Object.keys(got).find(k => /^Cleo/.test(k));
  assert.deepEqual(got, { 'Aria Testwell': [ARIA.id], 'Bram Sample': [BRAM.id], [cleo]: [PHONE.id] });
  assert.deepEqual(await p.evaluate(() => window.__mark.state().batch.drive), { id: DIR, name: 'Speech videos', kind: 'folder' }, 'Return can save beside them');
  // the card offers to watch first, and a download only after
  await goTo(p, cleo);
  await p.waitForSelector('.vdrv [data-drvweb]', { timeout: 30000 });
  assert.deepEqual(await p.$$eval('.vdrv .mctl button', l => l.map(b => Object.keys(b.dataset)[0])), ['drvweb', 'drvget']);
  await p.click('.vdrv [data-drvweb]');
  await p.waitForFunction(id => { const f = document.querySelector('.vlink iframe'); return f && f.src.includes(id); }, { timeout: 30000 }, PHONE.id);
  assert.ok(await p.$('.vlink [data-drvget]'), 'a download is still there for a day without internet');
  assert.deepEqual(downloads(D), [], 'no video was downloaded');
  assert.ok(!D.asked.some(u => /files\?q=|files\?spaces=drive/.test(u)), 'the app never lists her Drive');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('videos for an assignment that has papers are added to its students, and its papers stay', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh();
  D.papers = { '1PaperAriaPaperAriaPaperAria00001': await makePaper({ title: 'Aria speech' }), '1PaperBramPaperBramPaperBram00002': await makePaper({ title: 'Bram speech' }) };
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await picks(p, [{ id: '1PaperAriaPaperAriaPaperAria00001', name: 'Aria Testwell.pdf', mimeType: 'application/pdf', sizeBytes: '900' }, { id: '1PaperBramPaperBramPaperBram00002', name: 'Bram Sample.pdf', mimeType: 'application/pdf', sizeBytes: '900' }]);
  await p.click('[data-bring-for="i9"]'); await menu(p); await menuPick(p, 'From Google Drive');
  await opened(p);
  await p.evaluate(() => { location.hash = '#/class/c1/work'; });
  await p.waitForSelector('[data-again-for="i9"]', { timeout: 60000 });
  await picks(p, [ARIA, PHONE]);
  await p.click('[data-again-for="i9"]'); await menu(p); await menuPick(p, 'From Google Drive');
  await p.waitForSelector('[data-bf] [data-bfrow="1"]', { timeout: 60000 });
  assert.match(await p.$eval('[data-bfrow="0"] select', s => s.selectedOptions[0].textContent), /Aria Testwell/);
  await p.click('[data-peek="' + PHONE.id + '"]');
  await p.waitForSelector('[data-peeking="drive"] iframe', { timeout: 30000 });
  await give(p, '[data-bfto="1"]', 'Bram Sample');
  await p.click('[data-bfgo]');
  await p.waitForFunction(() => window.__mark.state().batch.students.filter(s => s.files.length === 2).length === 2, { timeout: 60000 });
  assert.deepEqual(await links(p), { 'Aria Testwell': ['Aria Testwell.pdf', ARIA.id], 'Bram Sample': ['Bram Sample.pdf', PHONE.id] });
  assert.equal(downloads(D).length, 2, 'the two papers, and no video');
  // the same video picked again, since renamed in Drive, is known by the video itself and left out
  await p.evaluate(() => { location.hash = '#/class/c1/work'; }); await p.waitForSelector('[data-again-for="i9"]', { timeout: 60000 });
  await picks(p, [{ ...ARIA, name: 'Aria Testwell speech (final).MOV' }, BRAM]);
  await p.click('[data-again-for="i9"]'); await menu(p); await menuPick(p, 'From Google Drive');
  await p.waitForSelector('[data-bf] [data-bfrow="0"]', { timeout: 60000 });
  assert.deepEqual(await p.$$eval('[data-bfrow] .bf-path [data-raw]', l => l.map(e => e.textContent)), [BRAM.name]);
  await p.click('[data-bfcancel]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 15000 });
  // Files to match to a roster…, then Add them: whose each video is stays as she chose, whoever its name says
  const late = [vid('1VideoLateOneVideoLateOneVideo021', 'bram sample.mov'), vid('1VideoLateTwoVideoLateTwoVideo022', 'cleo fixture.mov')];
  await p.evaluate(() => { location.hash = '#/class/c1/work'; }); await p.waitForSelector('[data-again-for="i9"]', { timeout: 60000 });
  await picks(p, late); await p.click('[data-again-for="i9"]'); await menu(p); await menuPick(p, 'Files to match to a roster');
  await p.waitForSelector('[data-pg]', { timeout: 60000 }); await p.click('[data-pg]');
  await p.waitForSelector('[data-mr] [data-mrrow="1"]', { timeout: 60000 });
  for (const k of [0, 1]) await give(p, '[data-mrto="' + k + '"]', 'Aria');
  await p.waitForFunction(() => /1 student\b/.test(document.querySelector('[data-mrgo]').textContent), { timeout: 15000 });
  await p.click('[data-mrgo]'); await p.waitForSelector('[data-armore]', { timeout: 60000 }); await tap(p, '[data-aradd]');
  await p.waitForSelector('[data-bf] [data-bfrow="1"]', { timeout: 60000 });
  assert.deepEqual(await p.$$eval('[data-bfrow]', l => l.map(e => [/Aria Testwell/.test(e.querySelector('select').selectedOptions[0].textContent), e.querySelector('[data-bftag]').textContent.includes('Chosen by you')])), [[true, true], [true, true]]);
  await p.click('[data-bfcancel]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 15000 });
  // Bring in files… on the marking screen, and one student's + Add, take a video from Drive the same way
  const addMenu = async text => p.waitForFunction(l => { const it = [...document.querySelectorAll('.pop [role="menuitem"]')].find(e => e.textContent.includes(l)); if (it) { it.click(); return true; } const b = document.querySelector('[data-addmenu]'); if (b && !document.querySelector('.pop')) b.click(); return false; }, { timeout: 30000, polling: 500 }, text);
  await goTo(p, 'Aria Testwell');
  await picks(p, [BRAM]);
  await addMenu('From Google Drive');
  await p.waitForFunction(id => window.__mark.state().batch.students.some(s => s.key === 'Aria Testwell' && s.files.some(f => f.kind === 'link' && new TextDecoder().decode(f.data).includes(id))), { timeout: 60000 }, BRAM.id);
  assert.equal(downloads(D).length, 2, 'still no video downloaded');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('videos added to papers in folders named another way round go to those students, not to new ones', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh(), pdf = await makePaper({ title: 'A speech' });
  D.papers = { '1ZipOfPapersZipOfPapersZipOf00031': Buffer.from(zipOf({ 'Testwell, Aria/speech.pdf': pdf, 'Sample, Bram/speech.pdf': pdf, 'Fixture, Cleo/speech.pdf': pdf })) };
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await picks(p, [{ id: '1ZipOfPapersZipOfPapersZipOf00031', name: 'Speech.zip', mimeType: 'application/zip', sizeBytes: '9000' }]);
  await p.click('[data-bring-for="i9"]'); await menu(p); await menuPick(p, 'From Google Drive'); await opened(p);
  assert.deepEqual(await keys(p), ['Fixture, Cleo', 'Sample, Bram', 'Testwell, Aria']);
  await p.evaluate(() => { location.hash = '#/class/c1/work'; }); await p.waitForSelector('[data-again-for="i9"]', { timeout: 60000 });
  await picks(p, [PHONE, BRAM]); await p.click('[data-again-for="i9"]'); await menu(p); await menuPick(p, 'Files to match to a roster');
  await p.waitForSelector('[data-pg]', { timeout: 60000 }); await p.click('[data-pg]');
  await p.waitForSelector('[data-mr] [data-mrrow="1"]', { timeout: 60000 });
  await give(p, '[data-mrto="0"]', 'Aria');
  await p.waitForFunction(() => /2 students/.test(document.querySelector('[data-mrgo]').textContent), { timeout: 15000 });
  await p.click('[data-mrgo]'); await p.waitForSelector('[data-armore]', { timeout: 60000 }); await tap(p, '[data-aradd]');
  await p.waitForSelector('[data-bf] [data-bfrow="1"]', { timeout: 60000 });
  assert.deepEqual((await p.$$eval('[data-bfrow] select', l => l.map(s => s.value))).filter(v => +v < 0), [], 'no new student, and nobody left to choose');
  await p.click('[data-bfgo]');
  await p.waitForFunction(() => window.__mark.state().batch.students.filter(s => s.files.length === 2).length === 2, { timeout: 60000 });
  assert.deepEqual(await links(p), { 'Testwell, Aria': ['speech.pdf', PHONE.id], 'Sample, Bram': ['speech.pdf', BRAM.id], 'Fixture, Cleo': ['speech.pdf'] });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Google’s chooser opens over the app’s own boxes, which come back just as they were', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh(), names = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture'], pid = i => '1PaperNumberPaperNumberPaper0000' + i;
  for (let i = 0; i < 3; i++) D.papers[pid(i)] = await makePaper({ title: 'Speech ' + i });
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await picks(p, names.map((n, i) => ({ id: pid(i), name: n + '.pdf', mimeType: 'application/pdf', sizeBytes: '900' })));
  await p.click('[data-bring-for="i9"]'); await menu(p); await menuPick(p, 'From Google Drive'); await opened(p);
  await p.setViewport({ width: 1100, height: 420 });   // short, so the box has to scroll
  await tap(p, '[data-setupopen]'); await menuPick(p, 'Partners and videos'); await p.waitForSelector('dialog[open] [data-pvmany]', { timeout: 30000 });
  await p.evaluate(() => { window.__draw = true; });
  // Google's chooser is up, and what is under the mouse in the middle of it is the chooser: pressed as she would, with the mouse
  const press = async sel => {
    await p.waitForSelector(sel, { timeout: 15000 });
    const at = await p.$eval(sel, e => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, top: document.elementFromPoint(x, y) === e }; });
    assert.ok(at.top, sel + ' can be pressed'); assert.equal(await p.$('dialog:modal'), null, 'none of the app’s boxes is over it');
    await p.mouse.click(at.x, at.y);
  };
  const back = () => p.waitForFunction(() => !document.querySelector('.picker-dialog') && !!document.querySelector('dialog:modal [data-pv]'), { timeout: 15000 });
  const scrolled = () => p.$eval('dialog[open]>.body', e => e.scrollTop);
  await p.type('[data-pvlink="0"]', 'https://example.com/speech');
  await p.$eval('dialog[open]>.body', e => { e.scrollTop = 9999; });
  const was = await scrolled(); assert.ok(was > 0, 'the box is scrolled');
  // one student's own button, closed without choosing: the box as it was, with the keyboard on the button pressed
  await picks(p, [PHONE]); await p.click('[data-pvdrive="2"]'); await press('.gp-cancel'); await back();
  assert.equal(await p.$eval('[data-pvlink="0"]', e => e.value), 'https://example.com/speech'); assert.equal(await scrolled(), was);
  assert.ok(await p.evaluate(() => document.activeElement === document.querySelector('[data-pvdrive="2"]')));
  // and again, with one chosen
  await picks(p, [PHONE]); await p.click('[data-pvdrive="2"]'); await press('.gp-select'); await back();
  await p.waitForFunction(() => /IMG_4032\.MOV/.test(document.querySelector('[data-pvrow="Cleo Fixture"]').textContent), { timeout: 15000 });
  assert.equal(await p.$eval('[data-pvlink="0"]', e => e.value), 'https://example.com/speech');
  // keys pressed on the chooser do nothing to the paper behind it, nor open anything
  const paper = () => p.evaluate(() => { const s = window.__mark.state(); return [s.cur, JSON.stringify(s.batch.students.map(x => x.grade)), document.querySelectorAll('dialog').length]; });
  await p.click('[data-pvmany]'); await p.waitForSelector('.picker-dialog'); const before = await paper();
  assert.ok(await p.evaluate(() => document.activeElement.className === 'picker-dialog'));
  for (const k of ['3', '4', 'ArrowDown', 'ArrowRight', 'n', 'f']) await p.keyboard.press(k);
  await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control');
  await new Promise(r => setTimeout(r, 200)); assert.deepEqual(await paper(), before);
  // Back closes the chooser, and not the box
  await p.evaluate(() => history.back()); await back();
  await new Promise(r => setTimeout(r, 300)); assert.equal(await p.$eval('[data-pvlink="0"]', e => e.value), 'https://example.com/speech');
  // one whose page never comes has a Cancel of the app's own, clear of Google's box; one that came has none
  const cancel = 'dialog[data-choosing] button';
  await p.click('[data-pvmany]'); await p.waitForSelector('.picker-dialog'); await new Promise(r => setTimeout(r, 4300)); assert.equal(await p.$(cancel), null);
  await press('.gp-cancel'); await back();
  await p.evaluate(() => { window.__draw = 'stuck'; }); await p.click('[data-pvmany]'); await p.waitForSelector(cancel, { timeout: 15000 });
  await press(cancel); await back(); assert.equal(await p.$('dialog[data-choosing]'), null);
  await p.evaluate(() => { window.__draw = true; });
  // with no internet it does not open at all, and says so; a video playing in the box stops when it does open
  const n = await p.evaluate(() => window.__pickerSeen.length);
  await p.setOfflineMode(true); await p.click('[data-pvmany]'); await p.waitForFunction(() => /Couldn’t reach Google/.test(document.querySelector('.toasts').textContent), { timeout: 15000 });
  assert.ok((await p.$('dialog:modal [data-pv]')) && (await p.evaluate(() => window.__pickerSeen.length)) === n); await p.setOfflineMode(false);
  await p.evaluate(() => { const a = document.createElement('audio'); a.pause = () => { window.__paused = true; a.remove(); }; document.querySelector('[data-pv]').append(a); });
  await p.click('[data-pvmany]'); await press('.gp-cancel'); await back(); assert.ok(await p.evaluate(() => window.__paused));
  // a folder, whose videos are chosen in a second chooser. One with only a first name in it is given, to be checked
  await picks(p, folder, [{ ...BRAM, name: 'bram.mov' }]); await p.click('[data-pvmany]'); await press('.gp-select');
  await p.waitForFunction(() => window.__pickerSeen.at(-1).views[0].parent && window.__pickerSeen.at(-1).views[0].label === 'Speech videos', { timeout: 15000 });
  await press('.gp-select'); await back();
  await p.waitForFunction(() => /bram\.mov.*Check/.test(document.querySelector('[data-pvrow="Bram Sample"]').textContent), { timeout: 15000 });
  // a chooser that goes from the screen without a word leaves nothing hidden
  await p.click('[data-pvmany]'); await p.waitForSelector('.picker-dialog'); await p.evaluate(() => window.__gone()); await back();
  // and the box still closes as it did: Escape asks nothing here
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 15000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Home, and Files to match to a roster…: videos from Drive are matched to the class before they open', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh(), p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/home');
  await p.waitForSelector('[data-hbring]', { timeout: 60000 });
  // the matcher has From Google Drive beside Files and Whole folder; closing Google's chooser says nothing and brings nothing
  await picks(p);
  await p.click('[data-hbring]'); await menu(p); await menuPick(p, 'Files to match to a roster');
  await p.waitForSelector('[data-pg]', { timeout: 60000 }); await p.click('[data-pg]');
  await p.waitForFunction(() => window.__pickerSeen.length === 1 && !document.querySelector('dialog[open]'), { timeout: 30000 });
  await picks(p, [ARIA, BRAM]);
  await p.click('[data-hbring]'); await menu(p); await menuPick(p, 'Files to match to a roster');
  await p.waitForSelector('[data-pg]', { timeout: 60000 }); await p.click('[data-pg]');
  await p.waitForSelector('[data-mr] [data-mrrow="1"]', { timeout: 60000 });
  await p.click('[data-mrcancel]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 15000 });
  // and A folder from Google Drive… goes there by itself when there are videos in it
  await picks(p, folder, [ARIA, BRAM]);
  await p.click('[data-hbring]'); await menu(p); await menuPick(p, 'A folder from Google Drive');
  await p.waitForSelector('[data-mr] [data-mrrow="1"]', { timeout: 60000 });
  assert.equal(await p.$eval('[data-mrcls]', s => s.value), 'c1', 'the class whose names these are');
  await p.click('[data-mrgo]');
  // then which of the class's assignments they are for, as with any papers brought in from Home
  await p.waitForSelector('[data-arrive] [data-arcard]', { timeout: 60000 }); await tap(p, '[data-argo]');
  await opened(p);
  assert.deepEqual(await links(p), { 'Aria Testwell': [ARIA.id], 'Bram Sample': [BRAM.id] });
  assert.deepEqual(downloads(D), []);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Home: papers and a video for a class with no roster open as they came', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh(), s = seed(), lib = JSON.parse(s.ls['gs.lib']);
  lib.classes.push({ id: 'c9', name: 'Drama club', names: [], units: [] }); s.ls['gs.lib'] = JSON.stringify(lib);
  D.papers = { '1PaperZedPaperZedPaperZedPape00031': await makePaper({ title: 'A script' }) };
  const p = await page(ctx, errors, D), tape = vid('1VideoYanVideoYanVideoYanVide00032', 'Yan Invented scene.mov');
  await p.goto(srv.url + 'blank'); await plant(p, s); await stores(p);
  await p.goto(srv.url + 'next/#/home'); await p.waitForSelector('[data-hbring]', { timeout: 60000 });
  await picks(p, [{ id: '1PaperZedPaperZedPaperZedPape00031', name: 'Zed Imagined.pdf', mimeType: 'application/pdf', sizeBytes: '900' }, tape]);
  await p.click('[data-hbring]'); await menu(p); await menuPick(p, 'From Google Drive');
  await p.waitForSelector('[data-mr] [data-mrcls]', { timeout: 60000 }); await give(p, '[data-mrcls]', 'Drama club');
  await p.waitForSelector('[data-mrnone]', { timeout: 15000 }); assert.ok(await p.$eval('[data-mrgo]', b => b.disabled));
  await p.click('[data-mrasis]'); await opened(p);
  assert.deepEqual(await links(p), { 'Yan Invented scene': [tape.id], 'Zed Imagined': ['Zed Imagined.pdf'] });
  assert.equal(await p.evaluate(() => window.__mark.state().batch.classId), 'c9');
  assert.equal(downloads(D).length, 1, 'the paper once, and no video'); assert.deepEqual(errors, []);
  await ctx.close();
});

test('Partners and videos: videos no name matches wait in a list, to watch and give to a student', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh();
  D.papers = { '1PaperAriaPaperAriaPaperAria00001': await makePaper({ title: 'Aria speech' }), '1PaperBramPaperBramPaperBram00002': await makePaper({ title: 'Bram speech' }) };
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await picks(p, [{ id: '1PaperAriaPaperAriaPaperAria00001', name: 'Aria Testwell.pdf', mimeType: 'application/pdf', sizeBytes: '900' }, { id: '1PaperBramPaperBramPaperBram00002', name: 'Bram Sample.pdf', mimeType: 'application/pdf', sizeBytes: '900' }]);
  await p.click('[data-bring-for="i9"]'); await menu(p); await menuPick(p, 'From Google Drive');
  await opened(p);
  await tap(p, '[data-setupopen]'); await menuPick(p, 'Partners and videos');
  await p.waitForSelector('dialog[open] [data-pvmany]');
  // a second video with Aria's name doesn't push out her first
  const again = vid('1VideoAriaAgainVideoAriaAgain0004', 'Aria Testwell take 2.mov');
  // Cleo has handed nothing in, so has no row: a video with Cleo's name is not Bram Sample's for the one word they share
  const other = vid('1VideoCleoPoemVideoCleoPoem000006', 'Cleo Fixture, sample poem.mov');
  await picks(p, [ARIA, again, PHONE, other]);
  await p.click('dialog[open] [data-pvmany]');
  await p.waitForSelector('[data-pvtray]', { timeout: 30000 });
  assert.match(await p.$eval('[data-pvrow="Aria Testwell"]', e => e.textContent), /Aria Testwell speech\.MOV/);
  assert.deepEqual(await p.$$eval('[data-pvtrayrow]', l => l.map(e => e.dataset.pvtrayrow)), [again.id, PHONE.id, other.id]);
  await p.click('[data-pvleave="' + other.id + '"]');
  const seen = await p.evaluate(() => window.__pickerSeen.at(-1));
  assert.ok(seen.features.includes('multi') && seen.views.at(-1).label === 'All videos' && seen.title, 'one chooser, with every video in its own tab');
  await p.click('[data-pvtrayrow="' + PHONE.id + '"] [data-peek]');
  await p.waitForFunction(id => (document.querySelector('[data-pvtrayrow="' + id + '"] iframe') || { src: '' }).src.includes(id), { timeout: 30000 }, PHONE.id);
  assert.ok(!(await p.$$eval('[data-pvgive="' + PHONE.id + '"] option', l => l.map(o => o.textContent))).includes('Aria Testwell'), 'only students with no video yet');
  await give(p, '[data-pvgive="' + PHONE.id + '"]', 'Bram Sample');
  await p.waitForFunction(() => /IMG_4032\.MOV/.test(document.querySelector('[data-pvrow="Bram Sample"]').textContent) && document.querySelectorAll('[data-pvtrayrow]').length === 1, { timeout: 15000 });
  await p.click('[data-pvleave="' + again.id + '"]');
  await p.waitForFunction(() => !document.querySelector('[data-pvtray]'), { timeout: 15000 });
  await tap(p, '[data-pvgo]');
  await p.waitForFunction(() => ['Aria Testwell', 'Bram Sample'].every(k => window.__mark.state().batch.students.find(s => s.key === k).files.some(f => f.kind === 'link')), { timeout: 60000 });
  const got = await links(p);
  assert.ok(got['Aria Testwell'].includes(ARIA.id) && got['Bram Sample'].includes(PHONE.id));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('two assignments whose videos are named alike keep their own marks; a video given by hand stays with that student', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh(), p = await page(ctx, errors, D), s = seed(), lib = JSON.parse(s.ls['gs.lib']);
  lib.classes[0].units[0].items.push({ id: 'i10', name: 'Second speech', classId: 'c1', type: 'sum', due: '2026-12-02' }, { id: 'i11', name: 'Third speech', classId: 'c1', type: 'sum', due: '2026-12-09' }); s.ls['gs.lib'] = JSON.stringify(lib);
  await p.goto(srv.url + 'blank'); await plant(p, s); await stores(p);
  const bring = async (it, ...list) => {
    await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="' + it + '"]', { timeout: 60000 });
    await picks(p, folder, list); await p.click('[data-bring-for="' + it + '"]'); await menu(p); await menuPick(p, 'A folder from Google Drive');
    await p.waitForSelector('[data-mr] [data-mrrow="' + (list.filter(x => /^video|octet/.test(x.mimeType)).length - 1) + '"]', { timeout: 60000 });
  };
  const id = () => p.evaluate(() => window.__mark.state().batch.id);
  await bring('i9', ARIA, BRAM); await p.click('[data-mrgo]'); await opened(p);
  const first = await id();
  // the second assignment: the same two names, other videos, and a paper Drive won't hand over, which stops nothing
  const a2 = { ...ARIA, id: '1VideoAriaSecondVideoAriaSec00011' }, b2 = { ...BRAM, id: '1VideoBramSecondVideoBramSec00012' };
  await bring('i10', a2, b2, { id: '1PaperGonePaperGonePaperGone00013', name: 'Notes for the speech.pdf', mimeType: 'application/pdf', sizeBytes: '900' });
  await p.waitForFunction(() => /wouldn’t hand over 1 file.*Notes for the speech\.pdf/.test(document.body.textContent), { timeout: 15000 });
  const next = was => p.waitForFunction(was => window.__mark && window.__mark.state().batch && !was.includes(window.__mark.state().batch.id) && window.__mark.ready, { timeout: 60000 }, was);
  await p.click('[data-mrgo]'); await next([first]).catch(() => assert.fail('the second assignment opened as the first'));
  const second = await id();
  assert.deepEqual(await links(p), { 'Aria Testwell': [a2.id], 'Bram Sample': [b2.id] });
  // the third: both given to Aria by hand, though one has Bram's name in it
  await bring('i11', a2, b2);
  await give(p, '[data-mrto="1"]', 'Aria'); await p.waitForFunction(() => /1 student\b/.test(document.querySelector('[data-mrgo]').textContent), { timeout: 15000 });
  await p.click('[data-mrgo]'); await next([first, second]);
  const got = await links(p); assert.deepEqual(Object.keys(got), ['Aria Testwell']); assert.deepEqual(got['Aria Testwell'].sort(), [a2.id, b2.id].sort());
  // each assignment has papers of its own
  const cards = await p.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem('gs.lib')).classes[0].units.flatMap(u => u.items).filter(x => /^i(9|1[01])$/.test(x.id)).map(x => [x.id, x.batchId])));
  assert.deepEqual(cards, { i9: first, i10: second, i11: await id() });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Partners and videos: picked again, joined with a partner, and with names hidden', async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh();
  const names = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture'], pid = i => '1PaperNumberPaperNumberPaper0000' + i;
  for (let i = 0; i < 3; i++) D.papers[pid(i)] = await makePaper({ title: 'Speech ' + i });
  const p = await page(ctx, errors, D);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await picks(p, names.map((n, i) => ({ id: pid(i), name: n + '.pdf', mimeType: 'application/pdf', sizeBytes: '900' })));
  await p.click('[data-bring-for="i9"]'); await menu(p); await menuPick(p, 'From Google Drive');
  await opened(p);
  const box = async () => { await tap(p, '[data-setupopen]'); await menuPick(p, 'Partners and videos'); await p.waitForSelector('dialog[open] [data-pvmany]', { timeout: 30000 }); };
  const many = async (...l) => { const n = await p.evaluate(() => window.__pickerSeen.length); await picks(p, l); await p.click('dialog[open] [data-pvmany]'); await p.waitForFunction(n => window.__pickerSeen.length > n, { timeout: 15000 }, n); };
  const row = k => p.$eval('[data-pvrow="' + k + '"]', e => e.textContent), waiting = () => p.$$eval('[data-pvtrayrow]', l => l.map(e => e.dataset.pvtrayrow));
  await box(); await many(ARIA, BRAM);
  await p.waitForFunction(() => /bram sample\.mp4/.test(document.querySelector('[data-pvrow="Bram Sample"]').textContent), { timeout: 15000 });
  // Cleo's partner Bram has the video: it stays Bram's while they are together, and after, if that was a slip
  await p.click('[data-pvrow="Cleo Fixture"] [data-pvp]'); await p.click('[data-pvrow="Cleo Fixture"] [data-pvto="Bram Sample"]');
  await p.waitForFunction(() => /Bram Sample/.test(document.querySelector('[data-pvrow="Cleo Fixture"] .pv-vid').textContent), { timeout: 15000 });
  await p.click('[data-pvrow="Cleo Fixture"] [data-pvto="Bram Sample"]'); await p.click('[data-pvrow="Cleo Fixture"] [data-pvdone]');
  await p.waitForFunction(() => /bram sample\.mp4/.test(document.querySelector('[data-pvrow="Bram Sample"]').textContent) && !!document.querySelector('[data-pvrow="Cleo Fixture"] [data-pvlink]'), { timeout: 15000 });
  // taken off a student and picked again: on the row, and no longer waiting as well
  await p.click('[data-pvrow="Bram Sample"] [data-pvunfile]'); await p.waitForSelector('[data-pvtrayrow="' + BRAM.id + '"]', { timeout: 15000 });
  await many(BRAM); await p.waitForFunction(() => /bram sample\.mp4/.test(document.querySelector('[data-pvrow="Bram Sample"]').textContent) && !document.querySelector('[data-pvtray]'), { timeout: 15000 });
  // the same two again: nobody's to give out
  await many(ARIA, BRAM, PHONE); await p.waitForSelector('[data-pvtray]', { timeout: 15000 });
  assert.deepEqual(await waiting(), [PHONE.id]);
  // files from the computer dropped for Bram, who has one: none takes its place without a word
  const dropped = name => p.evaluate(n => { const d = new DataTransfer(); d.items.add(new File(['x'], n, { type: 'video/mp4' })); document.querySelector('[data-pv]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); }, name);
  await dropped('bram sample, second go.mp4');
  await p.waitForFunction(() => /Use File… on the right row/.test(document.body.textContent) && /bram sample, second go\.mp4/.test(document.querySelector('.toasts').textContent), { timeout: 15000 });
  assert.match(await row('Bram Sample'), /speech - bram sample/); assert.doesNotMatch(await row('Bram Sample'), /Check/); assert.deepEqual(await waiting(), [PHONE.id]);
  // Aria and Bram work together: one video for both, and the other is not lost
  await p.click('[data-pvrow="Aria Testwell"] [data-pvp]'); await p.click('[data-pvrow="Aria Testwell"] [data-pvto="Bram Sample"]');
  await p.waitForFunction(() => document.querySelectorAll('[data-pvtrayrow]').length === 2, { timeout: 15000 });
  assert.deepEqual(await waiting(), [PHONE.id, BRAM.id]); assert.match(await row('Bram Sample'), /Aria Testwell/);
  await p.click('[data-pvrow="Aria Testwell"] [data-pvdone]');
  for (const v of [PHONE, BRAM]) await p.click('[data-pvleave="' + v.id + '"]');
  await tap(p, '[data-pvgo]');
  await p.waitForFunction(() => ['Aria Testwell', 'Bram Sample'].every(k => window.__mark.state().batch.students.find(s => s.key === k).files.some(f => f.kind === 'link')) && !document.querySelector('dialog[open]'), { timeout: 60000 });
  // Aria has a saved video now. A partner ticked on Aria's own row, with a video picked for them: it waits, and is not lost
  const cleo = vid('1VideoCleoVideoCleoVideoCleo00005', 'fixture_cleo (1).mov');
  await box(); await many(cleo);
  await p.waitForFunction(() => /fixture_cleo/.test(document.querySelector('[data-pvrow="Cleo Fixture"]').textContent), { timeout: 15000 });
  await p.click('[data-pvrow="Aria Testwell"] [data-pvp]'); await p.click('[data-pvrow="Aria Testwell"] [data-pvto="Cleo Fixture"]');
  await p.waitForSelector('[data-pvtrayrow="' + cleo.id + '"]', { timeout: 15000 });
  await p.click('[data-pvcancel]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 15000 });
  // names hidden: a file is matched by the name in it all the same, and the box shows no student's name. Aria's own is not offered again,
  // and one with Bram's name waits, because Bram has the video they share
  await tap(p, '[data-anonsw]'); await tap(p, '[data-hnstart]');
  await p.waitForFunction(() => window.__mark.state().batch.anon && window.__mark.state().batch.anon.on, { timeout: 15000 });
  await box(); await many(ARIA, BRAM, cleo);
  await p.waitForFunction(() => { const l = [...document.querySelectorAll('[data-pvrow]')].filter(e => /File\.mov/.test(e.textContent)); return l.length === 1 && l[0].textContent.includes('Paper ' + (window.__mark.state().batch.anon.order.indexOf('Cleo Fixture') + 1)); }, { timeout: 15000 });
  assert.deepEqual(await waiting(), [BRAM.id]);
  await p.click('[data-pvrow] [data-pvp]');
  // one dropped from the computer that is nobody's to have: said without its name
  await dropped('Bram Sample take 2.mp4');
  await p.waitForFunction(() => /File\.mp4/.test(document.body.textContent), { timeout: 15000 });
  assert.ok(!(await p.evaluate(() => document.body.textContent)).includes('Bram Sample take 2'));
  // every word and every attribute in the box, but for the made-up Drive ids, which have names in them (real ones don't)
  const said = [ARIA, BRAM, cleo].reduce((x, v) => x.split(v.id).join(''), await p.$eval('dialog[open]', e => e.outerHTML));
  assert.deepEqual(said.match(/.{0,40}(aria testwell|bram|cleo|fixture).{0,40}/gi), null);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('every way to bring files in can be pressed, in all nine languages, wide and narrow', { timeout: 240000 }, async () => {
  const A = require('../../tools/lang-areas.js'), en = JSON.parse(fs.readFileSync(path.join(A.LANG, 'mark.en.json'), 'utf8')), errors = [];
  const D = fresh(); D.papers = { '1PaperAriaPaperAriaPaperAria00001': await makePaper({ title: 'Aria speech' }) };
  // each button of the open box: its middle is the button itself, not something over it or the page behind
  const out = p => p.evaluate(() => { const d = document.querySelector('dialog[open]'), l = [...d.querySelectorAll('footer button')]; return [l.length, l.filter(b => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2), w = d.getBoundingClientRect(); return !b.contains(e) || r.left < w.left || r.right > w.right; }).map(b => b.textContent)]; });
  for (const lang of ['', ...A.CODES]) {
    const ctx = await browser.createBrowserContext(), p = await page(ctx, errors, D), s = seed(); if (lang) s.ls['gs.lang'] = JSON.stringify(lang);
    const word = k => (lang ? A.readLang(lang) : en)[k], widths = async (n, where) => { for (const w of [1440, 820, 390]) { await p.setViewport({ width: w, height: 900 }); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); assert.deepEqual(await out(p), [n, []], where + ' ' + (lang || 'en') + ' at ' + w); } await p.setViewport({ width: 1440, height: 900 }); };
    await p.goto(srv.url + 'blank'); await plant(p, s); await stores(p);
    await p.goto(srv.url + 'next/#/home'); await p.waitForSelector('[data-hbring]', { timeout: 60000 });
    await p.click('[data-hbring]'); await menu(p);
    await p.$$eval('.pop [role="menuitem"]', l => l.at(-1).click());
    await p.waitForSelector('dialog[open] [data-fof="match"]', { timeout: 60000 }); await p.waitForSelector('dialog[open] [data-pg]');
    await widths(4, 'match');
    await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
    await picks(p, [{ id: '1PaperAriaPaperAriaPaperAria00001', name: 'Aria Testwell.pdf', mimeType: 'application/pdf', sizeBytes: '900' }]);
    await p.click('[data-bring-for="i9"]'); await menu(p);
    await p.waitForFunction(() => { const l = [...document.querySelectorAll('.pop [role="menuitem"]')].filter(b => /Google/.test(b.textContent)); if (l[0]) l[0].click(); return !!l[0]; }, { timeout: 15000 });
    await opened(p); await tap(p, '[data-setupopen]'); await menuPick(p, word('mark.bf_menu'));
    await p.waitForSelector('dialog[open] [data-scanin]', { timeout: 30000 }); await p.waitForSelector('dialog[open] [data-pg]');
    await widths(5, 'bring');
    await ctx.close();
  }
  assert.deepEqual(errors, []);
});

// Two made-up recordings, made in the page: a moving square, and a tone with no picture (as an iPhone video is where the browser
// can't show its picture).
const record = (p, sound) => p.evaluate(async sound => {
  let stream, iv = 0;
  if (sound) { const a = new AudioContext(), o = a.createOscillator(), d = a.createMediaStreamDestination(); o.connect(d); o.start(); await a.resume(); stream = d.stream; }
  else { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); let i = 0; iv = setInterval(() => { g.fillStyle = '#1F6FB2'; g.fillRect(0, 0, 160, 90); g.fillStyle = '#fff'; g.fillRect((i++ * 4) % 140, 30, 20, 20); }, 60); stream = c.captureStream(15); }
  const rec = new MediaRecorder(stream, { mimeType: sound ? 'audio/webm' : 'video/webm' }), parts = [];
  // on a busy computer the first moments can hold no picture at all (a file of 110 bytes, which plays nowhere): it runs until there is one
  let size = 0; rec.ondataavailable = e => { parts.push(e.data); size += e.data.size; }; rec.start(100);
  for (let n = 0; n < 200 && (n < 12 || size < 1500); n++) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => { rec.onstop = r; rec.stop(); }); clearInterval(iv);
  const b = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
}, !!sound);

test('the app’s own worker plays them from Drive, also after a hard refresh; one the page can’t play opens in Drive’s player', { timeout: 180000 }, async () => {
  const errors = [], ctx = await browser.createBrowserContext(), D = fresh(), p = await page(ctx, errors, D, true);
  await p.goto(srv.url + 'blank'); await plant(p, seed()); await stores(p);
  const movie = Buffer.from(await record(p), 'base64'), tone = Buffer.from(await record(p, true), 'base64');
  assert.ok(movie.length > 1500 && tone.length > 1500, 'the made-up recordings hold something: ' + movie.length + ', ' + tone.length);
  // what the page itself asks: only whether the video is still there
  for (const v of [ARIA, BRAM, PHONE]) D.videos[v.id] = movie;
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 60000 });
  // Drive as the worker sees it: Aria's plays, the phone's has no picture, Bram's is refused. This test's own worker (ctx), not one
  // still closing from the test before.
  const sw = await ctx.waitForTarget(x => x.type() === 'service_worker' && x.url().startsWith(srv.url)), cdp = await sw.createCDPSession(), asked = [];
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*googleapis.com*' }] });
  // the worker on the page's own (steady) clock, or every key would look out of date to it and be asked for again
  await cdp.send('Runtime.evaluate', { expression: '{ const n = Date.now, d = n() - ' + await p.evaluate(() => Date.now()) + '; Date.now = () => n() - d; }' });
  cdp.on('Fetch.requestPaused', ev => {
    const h = ev.request.headers, rg = h.Range || h.range || '', id = (/files\/([\w-]+)/.exec(ev.request.url) || [])[1], cors = [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: 'Authorization, Range' }];
    const send = (code, headers, body) => cdp.send('Fetch.fulfillRequest', { requestId: ev.requestId, responseCode: code, responseHeaders: [...cors, ...headers], body: body ? body.toString('base64') : '' }).catch(() => {});
    if (D.down) return cdp.send('Fetch.failRequest', { requestId: ev.requestId, errorReason: 'InternetDisconnected' }).catch(() => {});
    if (ev.request.method === 'OPTIONS') return send(204, []);
    asked.push([id, rg, h.Authorization || h.authorization]);
    if (id === BRAM.id) return send(500, []);
    if (D.only && (h.Authorization || h.authorization) !== 'Bearer ' + D.only) return send(404, []);
    const bytes = id === PHONE.id ? tone : movie, m = /bytes=(\d+)-(\d*)/.exec(rg), a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], bytes.length - 1) : bytes.length - 1;
    send(m ? 206 : 200, [{ name: 'Content-Type', value: 'video/webm' }, { name: 'Content-Length', value: String(b + 1 - a) }, ...(m ? [{ name: 'Content-Range', value: 'bytes ' + a + '-' + b + '/' + bytes.length }] : [])], bytes.subarray(a, b + 1));
  });
  await p.waitForSelector('[data-bring-for="i9"]', { timeout: 60000 });
  await picks(p, folder, [ARIA, BRAM, PHONE]);
  await p.click('[data-bring-for="i9"]'); await menu(p); await menuPick(p, 'A folder from Google Drive');
  await p.waitForSelector('[data-mr] [data-mrrow="2"]', { timeout: 60000 });
  // Watch plays here, a piece at a time, signed with her key; no picture, or refused: Drive's player instead
  await p.click('[data-peek="' + ARIA.id + '"]');
  await p.waitForFunction(() => { const v = document.querySelector('[data-peeking="here"] video'); return v && v.readyState >= 1 && v.videoWidth === 160; }, { timeout: 30000 });
  assert.ok(asked.some(a => a[0] === ARIA.id && /^bytes=/.test(a[1]) && a[2] === 'Bearer tok'), JSON.stringify(asked));
  for (const v of [PHONE, BRAM]) { await p.click('[data-peek="' + v.id + '"]'); await p.waitForFunction(id => (document.querySelector('[data-peeking="drive"] iframe') || { src: '' }).src.includes(id), { timeout: 30000 }, v.id); }
  await give(p, '[data-mrto="2"]', 'Cleo');
  await p.click('[data-mrgo]');
  await opened(p);
  const cleo = await p.evaluate(() => window.__mark.state().batch.students.find(s => /^Cleo/.test(s.key)).key);
  const plays = () => p.waitForFunction(() => { const v = document.querySelector('.media video'); return v && /gs-drive\//.test(v.src) && v.readyState >= 1 && v.videoWidth === 160; }, { timeout: 30000 });
  await goTo(p, 'Aria Testwell'); await plays();
  assert.deepEqual(downloads(D), [], 'the page itself downloaded no video');
  // the two the page can't play: Drive's own player, already open, saying so, with nothing to download first
  for (const [k, v] of [['Bram Sample', BRAM], [cleo, PHONE]]) {
    await goTo(p, k);
    await p.waitForFunction(id => (document.querySelector('.vlink iframe') || { src: '' }).src.includes(id), { timeout: 30000 }, v.id);
    assert.match(await p.$eval('.vlink [data-drvwhy]', e => e.textContent), /open in Drive’s own player/);
  }
  // Bram's is downloaded while Drive's player is open: that stays, since she may be watching, until she presses Play here. She may go to
  // another student and back while it comes down, and it comes down once
  const press = async sel => { await p.waitForSelector(sel, { timeout: 30000 }); await tap(p, sel); };
  let go; D.hold = new Promise(r => { go = r; });
  await goTo(p, 'Bram Sample'); await press('.vlink [data-drvget]');
  await goTo(p, 'Aria Testwell'); await plays(); await goTo(p, 'Bram Sample');
  await p.waitForFunction(() => /Downloading from Drive/.test((document.querySelector('.vlink') || {}).textContent || '') && document.querySelector('.vlink [data-drvget]').disabled, { timeout: 30000 });
  await p.$eval('.vlink iframe', e => { e.__same = true; }); D.hold = null; go();
  await p.waitForSelector('.vlink [data-drvhere]', { timeout: 30000 });
  assert.ok(await p.$eval('.vlink iframe', e => e.__same), 'Drive’s player was left as it was');
  assert.equal(downloads(D).length, 1);
  // Drive's player closed: its button names it, so only the download's says Play here
  await press('.vlink [data-vplay]'); await p.waitForFunction(() => !document.querySelector('.vlink iframe'), { timeout: 15000 });
  assert.deepEqual(await p.$$eval('.vlink .mctl button', l => l.filter(b => /Play|Watch/.test(b.textContent)).map(b => [Object.keys(b.dataset)[0], b.textContent])), [['vplay', 'Watch in Drive’s player'], ['drvhere', 'Play here']]);
  await press('.vlink [data-drvhere]');
  await p.waitForFunction(() => { const v = document.querySelector('.media video'); return v && /^blob:/.test(v.src) && v.videoWidth === 160 && !!document.querySelector('[data-drvdrop]'); }, { timeout: 30000 });
  // the phone's, downloaded, still has no picture: Drive's player again, with Remove download, and Download is back after it
  D.videos[PHONE.id] = tone;
  await goTo(p, cleo); await press('.vlink [data-drvget]'); await press('.vlink [data-drvhere]');
  await p.waitForFunction(() => !!document.querySelector('.vlink iframe') && !!document.querySelector('.vlink [data-drvdrop]') && !document.querySelector('.vlink [data-drvhere]'), { timeout: 30000 });
  await press('.vlink [data-drvdrop]'); await p.waitForSelector('.vlink [data-drvget]', { timeout: 30000 });
  assert.ok((await p.$('.vlink iframe')) && !(await p.$('.media video')), 'still in Drive’s player');
  // a download Drive refuses says so and leaves the video playing; one that comes takes over where the video was
  await goTo(p, 'Aria Testwell'); await plays();
  await p.$eval('.media video', v => new Promise(r => { v.addEventListener('seeked', r, { once: true }); v.currentTime = 0.5; v.__same = true; }));
  delete D.videos[ARIA.id];
  await press('.media [data-drvget]');
  await p.waitForFunction(() => /isn’t there for you now/.test(document.querySelector('.media').textContent), { timeout: 30000 });
  const same = () => p.$eval('.media video', v => !!v.__same && /gs-drive\//.test(v.src)).catch(() => false);
  assert.ok(await same(), 'the same player, still there');
  // nor does her hour with Google running out stop it, when something is marked meanwhile
  await p.evaluate(() => { const now = Date.now; window.__now = now; Date.now = () => now.call(Date) + 7200000; });
  await tap(p, '.media [data-stamp]'); await p.waitForFunction(() => /\[0:0/.test(window.__mark.state().batch.students.find(s => s.key === 'Aria Testwell').grade.comment || ''), { timeout: 15000 });
  await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); assert.ok(await same(), 'playing on');
  await p.evaluate(() => { Date.now = window.__now; });
  D.videos[ARIA.id] = movie;
  await press('.media [data-drvget]');
  await p.waitForFunction(() => { const v = document.querySelector('.media video'); return v && /^blob:/.test(v.src) && v.currentTime > 0.3; }, { timeout: 30000 });
  await press('.media [data-drvdrop]'); await plays();
  const had = downloads(D).length;
  // a player made smaller fits in its box, and the buttons under it stay in reach
  await p.evaluate(() => localStorage.setItem('gs.vidH', '200'));
  // a hard refresh (Ctrl+Shift+R) leaves the page without its worker: it is asked back. With no internet just then it says so, and
  // Play from Drive plays it once there is
  D.down = true;
  await goTo(p, 'Aria Testwell'); await plays();
  const cd = await p.target().createCDPSession();
  await Promise.all([p.waitForNavigation({ timeout: 60000 }), cd.send('Page.reload', { ignoreCache: true })]);
  await opened(p); await goTo(p, 'Aria Testwell');
  await p.waitForFunction(() => /Couldn’t reach Google/.test((document.querySelector('.vdrv [data-drvwhy]') || {}).textContent || ''), { timeout: 30000 });
  // then Drive says it isn't there for this account. Signed in with the one it is there for, the same button plays it: the worker asks for
  // the new key rather than keep the old account's
  D.down = false; D.only = 'tok2'; delete D.videos[ARIA.id];
  await press('.vdrv [data-drvplay]');
  await p.waitForFunction(() => /isn’t there for you now/.test((document.querySelector('.vdrv [data-drvwhy]') || {}).textContent || '') && !!document.querySelector('.vdrv [data-drvplay]'), { timeout: 30000 });
  // (Drive's own player, chosen meanwhile, has the way back too)
  await press('.vdrv [data-drvweb]'); await p.waitForSelector('.vlink [data-drvplay]', { timeout: 30000 });
  D.videos[ARIA.id] = movie;
  await p.evaluate(() => { window.__tok = 'tok2'; navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'gs-drive-token', fresh: true }, ports: [new MessageChannel().port1] })); });
  await new Promise(r => setTimeout(r, 100)); await press('.vlink [data-drvplay]'); await plays();
  // Drive's player chosen by hand, and back
  assert.ok(await p.$eval('.media .vrot', b => b.offsetHeight === 200 && b.querySelector('video').offsetHeight <= 200));
  assert.equal(downloads(D).length, had, 'and nothing downloaded that she did not ask for');
  assert.deepEqual(errors, []);
  await ctx.close();
});
