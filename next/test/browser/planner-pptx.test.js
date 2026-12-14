// Chrome E2E tests for lazy planpptx.js split:
// 1. Cold Home and Calendar open without fetching planpptx.js or fflate when no custom slide template is set.
// 2. Cold open directly to Present with a custom .pptx template updates the slide background once async template extraction finishes (R5).
// 3. Blocking planpptx.js during Calendar "Download this week" aborts the ZIP download and shows the error toast (R6).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { zipOf } = require('../../../test/helpers/fixtures.js');
const onDisk = require('./site-path');

const ROOT = path.join(__dirname, '..', '..', '..');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
function serve() {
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
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

function findChunks(predicate) {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'meta.json'), 'utf8'));
  return Object.entries(meta.outputs)
    .filter(([, o]) => Object.keys(o.inputs || {}).some(predicate))
    .map(([f]) => path.basename(f));
}

test('cold Home and Calendar load without requesting planpptx or fflate when no template is set', async () => {
  const pptxChunks = findChunks(i => i.endsWith('next/src/engines/planpptx.js'));
  const fflateChunks = findChunks(i => i.endsWith('node_modules/fflate/esm/browser.js'));
  assert.ok(pptxChunks.length >= 1 && fflateChunks.length >= 1, 'planpptx and fflate chunks exist');

  const ctx = await browser.createBrowserContext();
  try {
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    const reqs = [];
    page.on('request', req => reqs.push(req.url()));
    await page.setViewport({ width: 1366, height: 900 });
    await page.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      localStorage.clear();
      localStorage.setItem('gs.dataV', '1');
      localStorage.setItem('gs.lib', JSON.stringify({ classes: [{ id: 'c1', name: 'English 9', names: ['Ada Madeup'], units: [] }], loose: { id: '', units: [] }, me: {} }));
    });
    reqs.length = 0;
    await page.goto(srv.url + 'next/#/home', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-shell-nav]', { timeout: 20000 });
    await page.waitForSelector('[data-home="say"]', { timeout: 20000 });
    await page.goto(srv.url + 'next/#/calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.cal, .ph', { timeout: 20000 });
    await new Promise(r => setTimeout(r, 250));

    const hitPptx = reqs.filter(u => pptxChunks.some(f => u.includes(f)));
    const hitFflate = reqs.filter(u => fflateChunks.some(f => u.includes(f)));
    assert.deepEqual(hitPptx, [], 'planpptx chunk must not be fetched on Home/Calendar without a template');
    assert.deepEqual(hitFflate, [], 'fflate chunk must not be fetched on Home/Calendar without a template');
    assert.deepEqual(pageErrors, []);
    await page.close();
  } finally {
    await ctx.close();
  }
});

test('Present on a cold load updates slide background when async template extraction finishes', async () => {
  const ctx = await browser.createBrowserContext();
  try {
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await page.setViewport({ width: 1366, height: 900 });
    await page.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });

    const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const tplZip = zipOf({
      'ppt/slideMasters/_rels/slideMaster1.xml.rels': Buffer.from('<Relationships><Relationship Target="../media/bg1.png"/></Relationships>'),
      'ppt/media/bg1.png': png1x1,
    });
    const tplB64 = Buffer.from(tplZip).toString('base64');

    await page.evaluate(async b64 => {
      localStorage.clear();
      localStorage.setItem('gs.dataV', '1');
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('gs-lessons', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
          if (!db.objectStoreNames.contains('lessons')) db.createObjectStore('lessons', { keyPath: 'id' });
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result, tx = db.transaction(['kv', 'lessons'], 'readwrite');
          tx.objectStore('kv').put({
            classes: [{ id: 'c1', name: 'Science 7', meets: [{ dow: 1, start: '09:00', end: '10:00' }] }],
            daysOff: [],
            events: [],
            template: b64,
          }, 'setup');
          tx.objectStore('lessons').put({
            id: 'les-tpl',
            title: 'Cells and Microscopes',
            slots: [{ classId: 'c1', date: '2026-10-05' }],
            slides: [
              { id: 's1', layout: 'title', title: 'Cells and Microscopes', body: '', fmt: 2 },
              { id: 's2', layout: 'content', title: 'Parts of a Cell', body: 'Nucleus\nMembrane', fmt: 2 },
            ],
            updated: Date.now(),
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    }, tplB64);

    const p2 = await ctx.newPage();
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.goto(srv.url + 'next/#/lesson/les-tpl/present', { waitUntil: 'domcontentloaded' });

    await p2.waitForFunction(() => {
      const w = document.querySelector('.ls-slide .ls-wood');
      return !!w && /url\(["']?blob:/.test(w.style.backgroundImage || '');
    }, { timeout: 20000 });

    const bg = await p2.$eval('.ls-slide .ls-wood', el => el.style.backgroundImage);
    assert.match(bg, /blob:/, 'Present slide 1 shows extracted template background image: ' + bg);
    assert.deepEqual(pageErrors, []);
    await p2.close();
  } finally {
    await ctx.close();
  }
});

test('weekly export with PPTX chunk blocked aborts download and shows error toast', async () => {
  const ctx = await browser.createBrowserContext();
  try {
    const pptxChunk = findChunks(i => i.endsWith('next/src/engines/planpptx.js'));
    assert.ok(pptxChunk.length >= 1, 'located planpptx chunk in dist/meta.json');

    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await page.setViewport({ width: 1366, height: 900 });
    await page.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });

    await page.evaluate(async () => {
      const now = new Date();
      const day = now.getDay(), diff = (day + 6) % 7;
      now.setDate(now.getDate() - diff);
      const iso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
      localStorage.clear();
      localStorage.setItem('gs.dataV', '1');
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('gs-lessons', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
          if (!db.objectStoreNames.contains('lessons')) db.createObjectStore('lessons', { keyPath: 'id' });
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result, tx = db.transaction(['kv', 'lessons'], 'readwrite');
          tx.objectStore('kv').put({
            classes: [{ id: 'c1', name: 'History 8', meets: [{ dow: 1, start: '09:00', end: '10:00' }] }],
            daysOff: [],
            events: [],
          }, 'setup');
          tx.objectStore('lessons').put({
            id: 'les-r6',
            title: 'Industrial Revolution',
            slots: [{ classId: 'c1', date: iso }],
            slides: [{ id: 's1', layout: 'title', title: 'Industrial Revolution', body: '', fmt: 2 }],
            updated: Date.now(),
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });
    await page.close();

    const p2 = await ctx.newPage();
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setRequestInterception(true);
    p2.on('request', req => {
      if (pptxChunk.some(f => req.url().includes(f))) req.abort('failed');
      else req.continue();
    });
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.goto(srv.url + 'next/#/calendar', { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector('[data-lesson="les-r6"]', { timeout: 20000 });

    await p2.evaluate(() => {
      window.__zipDownloads = 0;
      const orig = URL.createObjectURL.bind(URL);
      URL.createObjectURL = b => { if (b instanceof Blob && /zip/i.test(b.type || '')) window.__zipDownloads++; return orig(b); };
    });

    await p2.evaluate(() => {
      const btns = [...document.querySelectorAll('.ph button, .cal-head button, button[aria-haspopup="menu"]')];
      const more = btns.find(b => b.getAttribute('aria-haspopup') === 'menu' && !b.hasAttribute('data-cardmenu') && !b.hasAttribute('data-slotmenu'));
      if (more) more.click();
    });
    await p2.waitForSelector('[role="menuitem"]', { timeout: 10000 });
    await p2.evaluate(() => {
      const items = [...document.querySelectorAll('[role="menuitem"]')];
      const dl = items.find(el => /download/i.test(el.textContent || ''));
      if (dl) dl.click();
    });

    await p2.waitForFunction(() => /PowerPoint|couldn't be made/i.test(document.body.innerText), { timeout: 15000 });
    await new Promise(r => setTimeout(r, 300));
    const check = await p2.evaluate(() => ({
      zipDownloads: window.__zipDownloads,
      toastText: [...document.querySelectorAll('[role="status"], .toast')].map(el => el.textContent).join(' | '),
    }));
    assert.equal(check.zipDownloads, 0, 'blocked PPTX chunk must NOT download a deck-less zip');
    assert.match(check.toastText, /PowerPoint|couldn't be made/i, 'error toast surfaced to teacher: ' + check.toastText);
    assert.ok(!/1 lesson|week_done/i.test(check.toastText), 'no misleading success toast');
    await p2.close();
  } finally {
    await ctx.close();
  }
});
