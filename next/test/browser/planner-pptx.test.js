// Chrome E2E tests for lazy planpptx.js split and template-user UX:
// 1. Cold Home and Calendar load without fetching planpptx.js or fflate when no custom template is set.
// 2. With a template set and planpptx delayed ~800 ms, no slide ever shows the default wood background, and each shows hers afterwards.
// 3. Changing the template in Settings never passes through a frame with no background.
// 4. Present's very first visible slide has her template background even with planpptx delayed ~800 ms.
// 5. With planpptx failing, typing in the lesson editor does not re-render every slide or log per keystroke, and the background appears once the chunk becomes available.
// 6. Blocking planpptx.js during Calendar "Download this week" aborts the ZIP download and shows the error toast.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { zipOf } = require('../../../test/helpers/fixtures.js');
const onDisk = require('./site-path');

const ROOT = path.join(__dirname, '..', '..', '..');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
let pptxDelayMs = 0;
let pptxHold = null; // when non-null: array of deferred send callbacks held until released
function releasePptx() { const q = pptxHold; pptxHold = null; if (q) for (const fn of q) fn(); }
function serve() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/next/') p = '/next/index.html';
    const ok = /^\/(index|planner)\.html$|^\/(sw\.js|version\.json|manifest\.webmanifest)$|^\/icons\/[\w-]+\.png$|^\/lang\/[\w-]+\.js$|^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p);
    const f = onDisk(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const send = () => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(f));
    };
    const isPptx = pptxChunks.some(c => p.endsWith('/' + c));
    if (isPptx && pptxHold) pptxHold.push(send);
    else if (isPptx && pptxDelayMs > 0) setTimeout(send, pptxDelayMs);
    else send();
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}

function findChunks(predicate) {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'meta.json'), 'utf8'));
  return Object.entries(meta.outputs)
    .filter(([, o]) => Object.keys(o.inputs || {}).some(predicate))
    .map(([f]) => path.basename(f));
}
const pptxChunks = findChunks(i => i.endsWith('next/src/engines/planpptx.js'));
const fflateChunks = findChunks(i => i.endsWith('node_modules/fflate/esm/browser.js'));

const PNG_A = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PNG_B = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
function makeTplZip(pngBuf, tag) {
  return Buffer.from(zipOf({
    'ppt/presentation.xml': Buffer.from('<p:presentation><!-- ' + tag + ' --></p:presentation>'),
    'ppt/slideLayouts/slideLayout1.xml': Buffer.from('<p:sldLayout><p:cSld name="Title Slide"/></p:sldLayout>'),
    'ppt/slideLayouts/slideLayout2.xml': Buffer.from('<p:sldLayout><p:cSld name="Title and Content"/></p:sldLayout>'),
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': Buffer.from('<Relationships><Relationship Target="../media/bg1.png"/></Relationships>'),
    'ppt/media/bg1.png': pngBuf,
  }));
}
const TPL_A_ZIP = makeTplZip(PNG_A, 'tpl-a');
const TPL_B_ZIP = makeTplZip(PNG_B, 'tpl-b');
const TPL_A_B64 = TPL_A_ZIP.toString('base64');

async function seedLessonWithTemplate(page, b64) {
  await page.evaluate(async tpl => {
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
          classes: [{ id: 'c1', name: 'Science 7', color: '#1F6FB2', meets: [{ dow: 1, start: '09:00', end: '10:00' }] }],
          daysOff: [],
          events: [],
          template: tpl,
          tplName: 'Deck A',
        }, 'setup');
        tx.objectStore('lessons').put({
          id: 'les-tpl',
          title: 'Cells and Microscopes',
          slots: [{ classId: 'c1', date: '2026-10-05' }],
          slides: [
            { id: 's1', layout: 'title', title: 'Cells and Microscopes', body: '', fmt: 2 },
            { id: 's2', layout: 'content', title: 'Parts of a Cell', body: 'Nucleus\nMembrane', fmt: 2 },
            { id: 's3', layout: 'content', title: 'Exit Ticket', body: 'Name two organelles.', fmt: 2 },
          ],
          updated: Date.now(),
        });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, b64);
}

let browser, srv, tmpDir;
before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pptx-e2e-'));
  srv = await serve();
  browser = await launch();
});
after(async () => {
  pptxDelayMs = 0;
  releasePptx();
  await browser.close();
  await srv.close();
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});

test('cold Home and Calendar load without requesting planpptx or fflate when no template is set', async () => {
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
    await page.evaluate(() => {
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

    assert.deepEqual(reqs.filter(u => pptxChunks.some(f => u.includes(f))), [], 'planpptx chunk must not be fetched without a template');
    assert.deepEqual(reqs.filter(u => fflateChunks.some(f => u.includes(f))), [], 'fflate chunk must not be fetched without a template');
    assert.deepEqual(pageErrors, []);
    await page.close();
  } finally {
    await ctx.close();
  }
});

test('delayed planpptx (~800 ms): no slide ever shows the default wood background, and each shows hers afterwards', async () => {
  const ctx = await browser.createBrowserContext();
  pptxDelayMs = 800;
  try {
    const p1 = await ctx.newPage();
    await p1.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(p1, TPL_A_B64);
    await p1.close();

    const p2 = await ctx.newPage();
    const pageErrors = [];
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.evaluateOnNewDocument(() => {
      window.__obs = { sawDefaultWood: false, sawPlainWait: false, framesChecked: 0 };
      const sample = () => {
        const slides = document.querySelectorAll('.ls-slide');
        if (slides.length) window.__obs.framesChecked++;
        for (const sl of slides) {
          const w = sl.querySelector('.ls-wood');
          if (!w) continue;
          const disp = getComputedStyle(w).display;
          const hasBlob = /url\(["']?blob:/.test(w.style.backgroundImage || '');
          if (disp === 'none' && !hasBlob) window.__obs.sawPlainWait = true;
          if (disp !== 'none' && !hasBlob) window.__obs.sawDefaultWood = true;
        }
      };
      new MutationObserver(sample).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
      const loop = () => { sample(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });

    await p2.goto(srv.url + 'next/#/lesson/les-tpl', { waitUntil: 'domcontentloaded' });
    await p2.waitForFunction(() => {
      const ws = [...document.querySelectorAll('.ls-slide .ls-wood')];
      return ws.length >= 2 && ws.every(w => getComputedStyle(w).display !== 'none' && /url\(["']?blob:/.test(w.style.backgroundImage || ''));
    }, { timeout: 20000 });

    const obs = await p2.evaluate(() => window.__obs);
    assert.equal(obs.sawDefaultWood, false, 'no slide may ever show the built-in default wood background while planpptx is delayed');
    assert.equal(obs.sawPlainWait, true, 'slides rendered cleanly with .ls-wood hidden during the 800 ms delay');
    assert.deepEqual(pageErrors, []);
    await p2.close();
  } finally {
    pptxDelayMs = 0;
    await ctx.close();
  }
});

test('changing the template in Settings never passes through a frame with no background', async () => {
  const ctx = await browser.createBrowserContext();
  try {
    const pLesson = await ctx.newPage();
    const pageErrors = [];
    pLesson.on('pageerror', e => pageErrors.push(e.message));
    await pLesson.setViewport({ width: 1366, height: 900 });
    await pLesson.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(pLesson, TPL_A_B64);

    // Open Lesson and wait until Template A background is painted.
    await pLesson.goto(srv.url + 'next/#/lesson/les-tpl', { waitUntil: 'domcontentloaded' });
    await pLesson.waitForFunction(() => {
      const w = document.querySelector('.ls-slide .ls-wood');
      return !!w && getComputedStyle(w).display !== 'none' && /url\(["']?blob:/.test(w.style.backgroundImage || '');
    }, { timeout: 20000 });
    const bgA = await pLesson.$eval('.ls-slide .ls-wood', el => el.style.backgroundImage);

    // Start observing every DOM mutation on the live Lesson tab before changing template in Settings.
    // MutationObserver runs even while pLesson is backgrounded behind pSet (unlike rAF, which Chrome pauses on hidden tabs).
    await pLesson.evaluate(() => {
      window.__swap = { sawBlank: false, seenBgs: [] };
      const check = () => {
        const ws = [...document.querySelectorAll('.ls-slide .ls-wood')];
        for (const w of ws) {
          const disp = getComputedStyle(w).display;
          const bg = w.style.backgroundImage || '';
          if (disp === 'none' || !/url\(["']?blob:/.test(bg)) window.__swap.sawBlank = true;
          else if (!window.__swap.seenBgs.includes(bg)) window.__swap.seenBgs.push(bg);
        }
      };
      window.__swapCheck = check;
      check();
      new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
    });

    // Open Settings > Timetable in a second tab and upload Template B, then Save.
    const tplBFile = path.join(tmpDir, 'Deck B.pptx');
    fs.writeFileSync(tplBFile, TPL_B_ZIP);
    const pSet = await ctx.newPage();
    pSet.on('pageerror', e => pageErrors.push(e.message));
    await pSet.setViewport({ width: 1366, height: 900 });
    await pSet.goto(srv.url + 'next/#/settings/timetable', { waitUntil: 'domcontentloaded' });
    await pSet.waitForSelector('input[data-tpl]', { timeout: 20000 });
    await (await pSet.$('input[data-tpl]')).uploadFile(tplBFile);
    await pSet.waitForFunction(() => /Deck B/.test(document.body.innerText), { timeout: 15000 });
    await pSet.click('[data-focus="save-timetable"]');

    // Wait for the live Lesson tab to switch to Template B's new blob URL.
    // Use interval polling (not default 'raf') because pLesson is hidden while pSet is in front.
    await pLesson.waitForFunction(oldBg => {
      const w = document.querySelector('.ls-slide .ls-wood');
      const bg = w && w.style.backgroundImage || '';
      return /url\(["']?blob:/.test(bg) && bg !== oldBg;
    }, { polling: 100, timeout: 20000 }, bgA);
    // Bring Lesson back to front and verify painted frames stay non-blank.
    await pLesson.bringToFront();
    await pLesson.evaluate(() => new Promise(res => requestAnimationFrame(() => { window.__swapCheck(); requestAnimationFrame(() => { window.__swapCheck(); res(); }); })));
    await new Promise(r => setTimeout(r, 150));

    const swap = await pLesson.evaluate(() => window.__swap);
    assert.equal(swap.sawBlank, false, 'changing template in Settings must never pass through a blank/no-background frame');
    assert.ok(swap.seenBgs.length >= 2, 'saw both Template A and Template B backgrounds: ' + JSON.stringify(swap.seenBgs));
    assert.deepEqual(pageErrors, []);
    await pSet.close();
    await pLesson.close();
  } finally {
    await ctx.close();
  }
});

test('Present on a cold load with delayed planpptx (~800 ms) shows her template background on its very first visible slide', async () => {
  const ctx = await browser.createBrowserContext();
  pptxDelayMs = 800;
  try {
    const p1 = await ctx.newPage();
    await p1.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(p1, TPL_A_B64);
    await p1.close();

    const p2 = await ctx.newPage();
    const pageErrors = [];
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.evaluateOnNewDocument(() => {
      window.__pres = { firstSeenHasBg: null, sawSlideWithoutBg: false };
      const check = () => {
        const slides = document.querySelectorAll('.present .ls-slide');
        for (const sl of slides) {
          const w = sl.querySelector('.ls-wood');
          const hasBg = !!w && getComputedStyle(w).display !== 'none' && /url\(["']?blob:/.test(w.style.backgroundImage || '');
          if (window.__pres.firstSeenHasBg === null) window.__pres.firstSeenHasBg = hasBg;
          if (!hasBg) window.__pres.sawSlideWithoutBg = true;
        }
      };
      new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
      const tick = () => { check(); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });

    await p2.goto(srv.url + 'next/#/lesson/les-tpl/present', { waitUntil: 'domcontentloaded' });
    await p2.waitForFunction(() => {
      const w = document.querySelector('.present .ls-slide .ls-wood');
      return !!w && getComputedStyle(w).display !== 'none' && /url\(["']?blob:/.test(w.style.backgroundImage || '');
    }, { timeout: 20000 });

    const pres = await p2.evaluate(() => window.__pres);
    assert.equal(pres.firstSeenHasBg, true, 'Present very first visible slide must already have the template background');
    assert.equal(pres.sawSlideWithoutBg, false, 'Present must never render a slide frame without the template background');
    assert.deepEqual(pageErrors, []);
    await p2.close();
  } finally {
    pptxDelayMs = 0;
    await ctx.close();
  }
});

test('with planpptx failing, typing in the lesson editor does not re-render every slide or log per keystroke, and recovers once available', async () => {
  const ctx = await browser.createBrowserContext();
  try {
    const p1 = await ctx.newPage();
    await p1.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(p1, TPL_A_B64);
    await p1.close();

    let blockPptx = true;
    let pptxAttempts = 0;
    const p2 = await ctx.newPage();
    const consoleErrors = [];
    p2.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    await p2.setRequestInterception(true);
    p2.on('request', req => {
      if (pptxChunks.some(f => req.url().includes(f))) {
        pptxAttempts++;
        if (blockPptx) req.abort('failed');
        else req.continue();
      } else req.continue();
    });
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.goto(srv.url + 'next/#/lesson/les-tpl/edit', { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector('.ed-form [data-box="title"]', { timeout: 20000 });
    await p2.waitForSelector('.ed-list [data-slide-i="1"] .ls-slide', { timeout: 20000 });
    await new Promise(r => setTimeout(r, 300));

    const errorsBefore = consoleErrors.length;
    const attemptsBefore = pptxAttempts;

    // Watch slide 2 and slide 3 thumbnails for any DOM mutations while typing into slide 1's title.
    await p2.evaluate(() => {
      window.__thumbMuts = 0;
      const targets = [
        document.querySelector('.ed-list [data-slide-i="1"] .ls-slide'),
        document.querySelector('.ed-list [data-slide-i="2"] .ls-slide'),
      ].filter(Boolean);
      for (const el of targets) {
        new MutationObserver(() => { window.__thumbMuts++; }).observe(el, { subtree: true, childList: true, attributes: true });
      }
    });

    await p2.click('.ed-form [data-box="title"]');
    await p2.keyboard.type(' Extra', { delay: 40 });
    await new Promise(r => setTimeout(r, 250));

    const errorsDuringTyping = consoleErrors.length - errorsBefore;
    const attemptsDuringTyping = pptxAttempts - attemptsBefore;
    const thumbMuts = await p2.evaluate(() => window.__thumbMuts);
    assert.equal(attemptsDuringTyping, 0, 'typing in editor must not retry failed planpptx chunk per keystroke');
    assert.equal(errorsDuringTyping, 0, 'typing in editor must not log console errors per keystroke');
    assert.equal(thumbMuts, 0, 'typing into slide 1 must not re-render untouched slides 2 and 3');

    // Now chunk becomes available and browser comes back online -> background appears cleanly!
    blockPptx = false;
    await p2.evaluate(() => window.dispatchEvent(new Event('online')));
    await p2.waitForFunction(() => {
      const ws = [...document.querySelectorAll('.ls-slide .ls-wood')];
      return ws.length >= 3 && ws.every(w => getComputedStyle(w).display !== 'none' && /url\(["']?blob:/.test(w.style.backgroundImage || ''));
    }, { timeout: 20000 });
    await p2.close();
  } finally {
    await ctx.close();
  }
});

test('stalled planpptx: Present shows first slide words within cap in pending look and repaints when chunk arrives', async () => {
  const ctx = await browser.createBrowserContext();
  pptxHold = [];
  try {
    const p1 = await ctx.newPage();
    await p1.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(p1, TPL_A_B64);
    await p1.close();

    const p2 = await ctx.newPage();
    const pageErrors = [];
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.goto(srv.url + 'next/#/lesson/les-tpl/present', { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector('.present', { timeout: 10000 });
    const tWait = Date.now();
    // Must NOT hang on blank screen: slide words must appear within cap (~1200 ms) + modest slack.
    await p2.waitForFunction(() => {
      const sl = document.querySelector('.present .ls-slide');
      return !!sl && /Cells and Microscopes/i.test(sl.textContent || '');
    }, { timeout: 2500 });
    const elapsed = Date.now() - tWait;
    assert.ok(elapsed < 2200, 'Present showed first slide within wait cap (' + elapsed + ' ms)');

    const pendingState = await p2.evaluate(() => {
      const sl = document.querySelector('.present .ls-slide'), w = sl && sl.querySelector('.ls-wood');
      return {
        hasWait: !!sl && sl.classList.contains('tpl-wait'),
        woodDisplay: w ? getComputedStyle(w).display : null,
        hasBlob: !!w && /url\(["']?blob:/.test(w.style.backgroundImage || ''),
      };
    });
    assert.equal(pendingState.hasWait, true, 'stalled Present slide renders in tpl-wait pending look');
    assert.equal(pendingState.woodDisplay, 'none', 'built-in wood layer stays hidden while stalled');
    assert.equal(pendingState.hasBlob, false, 'background not yet arrived while stalled');

    // Now answer the stalled request -> Present must repaint with her template background.
    releasePptx();
    await p2.waitForFunction(() => {
      const w = document.querySelector('.present .ls-slide .ls-wood');
      return !!w && getComputedStyle(w).display !== 'none' && /url\(["']?blob:/.test(w.style.backgroundImage || '');
    }, { timeout: 15000 });
    assert.deepEqual(pageErrors, []);
    await p2.close();
  } finally {
    releasePptx();
    await ctx.close();
  }
});

test('stalled planpptx: Escape closes Present during the waiting state', async () => {
  const ctx = await browser.createBrowserContext();
  pptxHold = [];
  try {
    const p1 = await ctx.newPage();
    await p1.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(p1, TPL_A_B64);
    await p1.close();

    const p2 = await ctx.newPage();
    const pageErrors = [];
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.goto(srv.url + 'next/#/lesson/les-tpl/present', { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector('.present[aria-busy="true"]', { timeout: 10000 });

    // Press Escape while still waiting -> Present closes immediately.
    await p2.keyboard.press('Escape');
    await p2.waitForFunction(() => !document.querySelector('.present'), { timeout: 2000 });
    assert.deepEqual(pageErrors, []);
    await p2.close();
  } finally {
    releasePptx();
    await ctx.close();
  }
});

test('stalled planpptx: Escape pressed on the mount microtask closes Present before post-paint effects run', async () => {
  const ctx = await browser.createBrowserContext();
  pptxHold = [];
  try {
    const p1 = await ctx.newPage();
    await p1.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(p1, TPL_A_B64);
    await p1.close();

    const p2 = await ctx.newPage();
    const pageErrors = [];
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.evaluateOnNewDocument(() => {
      window.__escPrevented = null;
      const mo = new MutationObserver(() => {
        if (document.querySelector('.present[aria-busy="true"]') && !window.__escSent) {
          window.__escSent = true;
          const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
          window.dispatchEvent(ev);
          window.__escPrevented = ev.defaultPrevented;
        }
      });
      document.addEventListener('DOMContentLoaded', () => mo.observe(document.documentElement, { childList: true, subtree: true }));
    });
    await p2.goto(srv.url + 'next/#/lesson/les-tpl/present', { waitUntil: 'domcontentloaded' });
    await p2.waitForFunction(() => window.__escSent === true, { timeout: 10000 });
    await p2.waitForFunction(() => !document.querySelector('.present'), { timeout: 2000 });
    assert.equal(await p2.evaluate(() => window.__escPrevented), true, 'waiting-state Escape handler must be attached synchronously in useLayoutEffect');
    assert.deepEqual(pageErrors, []);
    await p2.close();
  } finally {
    releasePptx();
    await ctx.close();
  }
});

test('stalled planpptx: pop-out class window shows slide within cap in pending look and repaints when chunk arrives', async () => {
  const ctx = await browser.createBrowserContext();
  pptxHold = [];
  try {
    const p1 = await ctx.newPage();
    await p1.goto(srv.url + 'blank', { waitUntil: 'domcontentloaded' });
    await seedLessonWithTemplate(p1, TPL_A_B64);
    await p1.close();

    const p2 = await ctx.newPage();
    const pageErrors = [];
    p2.on('pageerror', e => pageErrors.push(e.message));
    await p2.setViewport({ width: 1366, height: 900 });
    await p2.goto(srv.url + 'next/#/lesson/les-tpl/present', { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector('.present .ls-slide', { timeout: 3000 });

    const popP = new Promise(res => ctx.on('targetcreated', async t => { if (t.type() === 'page') res(await t.page()); }));   // the service worker starting is a target too, and no page
    await p2.click('[data-pb="out"]');
    const pop = await popP;
    const tOpen = Date.now();
    await pop.waitForFunction(() => {
      const sl = document.querySelector('#fit .ls-slide');
      return !!sl && /Cells and Microscopes/i.test(sl.textContent || '');
    }, { polling: 50, timeout: 2500 });
    const elapsed = Date.now() - tOpen;
    assert.ok(elapsed < 2200, 'pop-out class window showed slide within wait cap (' + elapsed + ' ms)');

    const popPending = await pop.evaluate(() => {
      const sl = document.querySelector('#fit .ls-slide'), w = sl && sl.querySelector('.ls-wood');
      return {
        hasWait: !!sl && sl.classList.contains('tpl-wait'),
        woodDisplay: w ? getComputedStyle(w).display : null,
        hasBlob: !!w && /url\(["']?blob:/.test(w.style.backgroundImage || ''),
      };
    });
    assert.equal(popPending.hasWait, true, 'stalled pop-out slide renders in tpl-wait pending look');
    assert.equal(popPending.woodDisplay, 'none', 'pop-out hides default wood layer while stalled');
    assert.equal(popPending.hasBlob, false);

    // Answer the stalled request -> pop-out repaints with her template background.
    releasePptx();
    await pop.waitForFunction(() => {
      const w = document.querySelector('#fit .ls-slide .ls-wood');
      return !!w && getComputedStyle(w).display !== 'none' && /url\(["']?blob:/.test(w.style.backgroundImage || '');
    }, { polling: 100, timeout: 15000 });
    assert.deepEqual(pageErrors, []);
    await p2.close();
  } finally {
    releasePptx();
    await ctx.close();
  }
});

test('weekly export with PPTX chunk blocked aborts download and shows error toast', async () => {
  const ctx = await browser.createBrowserContext();
  try {
    assert.ok(pptxChunks.length >= 1, 'located planpptx chunk in dist/meta.json');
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
      if (pptxChunks.some(f => req.url().includes(f))) req.abort('failed');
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
