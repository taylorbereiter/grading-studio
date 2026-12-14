// Long, opt-in fold run on the built site. Use node next/test/browser/folds.js out/folds
// (optional fold count and then case names). Set GS_RECORD_ONLY=1 to collect
// the same measurements on the unfixed build. Chrome uses a fresh profile and real time.
// Keep each resize on the same page. The classic app only plants generated papers.
const assert = require('node:assert/strict');
const { freemem } = require('node:os');
const fs = require('node:fs'), path = require('node:path');
const { harness } = require('./e2harness');
const { plant, appReady, openZip, pickFile, settle } = require('../../../test/helpers/app');
const { gradingSeed } = require('../../../test/helpers/steady');
const { makePaper, makeDocx, zipOf } = require('../../../test/helpers/fixtures');
const { sizes, simulate } = require('./mark-touch');
const sleep = t => new Promise(r => setTimeout(r, t));
function freeMiB() {
  const available = Math.floor(freemem() / 1048576);
  if (available < Number(process.env.GS_MIN_FREE_MIB)) {
    throw Object.assign(new Error('Low memory, ' + available + ' MiB free'), { code: 'LOW_MEMORY' });
  }
  return available;
}
const resize = (p, [width, height]) => p.setViewport({ width, height, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
// Alternate folded and open. Change orientation every second fold.
const sequence = [sizes[0], sizes[2], sizes[1], sizes[3]];
async function burst(p, from, to) {
  for (const t of [.2, .55, .85, 1]) {
    await resize(p, [0, 1].map(i => Math.round(from[i] + (to[i] - from[i]) * t)));
    if (t < 1) await sleep(24);
  }
}
async function seed(p, url, kind) {
  await p.goto(url + 'blank');
  await plant(p, gradingSeed());
  if (kind === 'home' || kind === 'class') return kind === 'home' ? 'home' : 'class/c1/work';
  const word = kind === 'word', photo = kind === 'photo', quick = kind === 'quick' || kind === 'boxes';
  const pages = Number(kind) || ({ wide: 8, zoom: 2, boxes: 20, covers: 20, layers: 20, sheet: 20, reading: 20, example: 20 })[kind] || 3;
  const name = word ? 'Essay.docx' : photo ? 'Essay.jpg' : 'Essay.pdf';
  const data = word ? makeDocx(Array(36).fill('A river runs through the story.').join('</w:t></w:r></w:p><w:p><w:r><w:t>'))
    : photo ? Buffer.from(await p.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 2040; c.height = 2640;
      const x = c.getContext('2d'); x.fillStyle = 'white'; x.fillRect(0, 0, c.width, c.height);
      x.font = '56px sans-serif'; x.fillStyle = 'navy'; x.fillText('A river runs through the story.', 130, 220);
      return c.toDataURL('image/jpeg').split(',')[1];
    }), 'base64') : await makePaper({ pages, lines: kind === 'layers' ? ['https://example.com/lesson'] : [] });
  // At the start of a sentence these everyday words count as names only
  // on their owner's paper. A cover computed for the classmate is detectable.
  const archive = zipOf(kind === 'owners' ? {
    'Mark Testwell/Essay.pdf': await makePaper({ title: 'Mark', lines: ['Will it rain?'] }),
    'Will Sample/Essay.pdf': await makePaper({ title: 'Mark the answer', lines: ['Will'] }),
  } : { ['Aria Testwell/' + name]: data, ['Bram Sample/' + name]: data });
  await p.goto(url); await appReady(p);
  if (word) {
    const clean = await pickFile(p, '#fileIn', archive, 'Download.zip');
    try { await p.waitForSelector('#paper .docx'); } finally { clean(); }
  } else await openZip(p, archive);
  const id = await p.evaluate(async ({ quick, word, kind }) => {
    const g = window.__gs, { batch, setup } = g.state();
    if (!word) (batch.students[0].files[0].marks[0] ||= []).push({ t: 'pen', color: '#1F5FD1', w: 2,
      pts: [[60, 129], [86, 127], [133, 129], [167, 128], [192, 126], [200, 130]] });
    if (kind === 'reading') await g.addRefs([new File([batch.students[0].files[0].data], 'Prompt.pdf')]);
    if (kind === 'example') batch.share = { codes: {}, boxes: { [batch.students[0].files[0].path + '|19']: [[.1, .1, .2, .2]] } };
    if (kind === 'sheet') batch.students[0].files[0].marks[19] = [{ t: 'stamp', k: 'score', color: '#1F5FD1', x: 85, y: 380, size: 36, text: '9.5/12 = 79%' }];
    if (kind === 'layers') {
      batch.light = { '*': { b: 8, c: 0, d: 0, s: 0, g: 0 } };
      batch.lightOpt = { on: true };
      for (const y of [113, 137]) batch.students[0].files[0].marks[0].push({ t: 'hl', x: 60, y, w: 165, h: 10, color: '#ffff66' });
    }
    if (quick) {
      Object.assign(setup, { mode: 'points', outOf: 3 });
      batch.quiz = { qs: [0, 1, 2].map(n => ({ id: 'q' + n, lab: '', n, x: .1, y: .1, w: .5, h: .12, pts: 1, how: 'x' })),
        how: 'x', side: 'left', total: null, shift: {} };
    }
    await g.saveNow(); return batch.id;
  }, { quick, word, kind });
  await settle(p);
  return 'mark/' + encodeURIComponent(id);
}
async function open(h, p, kind, probe) {
  const route = await seed(p, h.srv.url, kind);
  await p.goto(h.srv.url + 'blank');
  if (kind === 'wide' || kind === 'zoom') await p.evaluate(k => {
    localStorage.setItem('gs.panels', JSON.stringify({ R: true }));
    if (k === 'zoom') sessionStorage.setItem('gsn.mark.zoom', '2');
  }, kind);
  await resize(p, sequence[0]);
  if (probe) await p.evaluateOnNewDocument(probe);
  else await p.evaluateOnNewDocument(simulate);
  await h.open(p, route);
  if (route.startsWith('mark/')) {
    await p.waitForFunction(() => window.__mark?.ready && __mark.read);
    if (await p.$('[data-repx]')) await p.click('[data-repx]');
    if (kind === 'word') await p.waitForSelector('.wdoc .wp');
    else if (kind === 'reading') await p.waitForFunction(() => document.querySelector('.rd-pages canvas')?.width > 0);
    else await p.waitForFunction(() => __mark.state().pages[0]?.bmp);
    if (kind === 'quick' || kind === 'boxes') {
      await p.$eval('[data-quicktop]', b => b.click());
      await p.waitForSelector('[data-qm] .qmc img');
      if (kind === 'boxes') {
        await p.click('[data-qm] [data-boxes]');
        await p.waitForSelector('[data-qbpg="0"] canvas');
      }
    }
    if (kind === 'covers') {
      await p.$eval('[data-anonsw]', b => b.click());
      await p.waitForFunction(() => /checked/.test(document.querySelector('[data-hncount]')?.textContent || ''));
      await p.$eval('[data-hncheck]', b => b.click());
      await p.waitForSelector('[data-cc] canvas[data-ccpage],.cc-bad', { timeout: 5000 });
      if (await p.$('.cc-bad')) throw new Error('Cover preview failed at ' + await p.$eval('.cc-body', e => e.clientWidth));
    }
  }
  await sleep(330);
}

// Count each backing store once, even if pg.canvas is also in the DOM. Watch the
// parsed-student cache without keeping it alive. Include a PDF.js canvas from
// render() until its promise settles, even before it's assigned to pg.bmp.
function instrument() {
  const entries = new Set(), active = new Set(), seen = new WeakSet();
  let stats, scratch;
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (src, ...args) {
    if (this.canvas.matches('[data-page]') && src instanceof OffscreenCanvas) {
      scratch = new WeakRef(src);
      read();
    }
    return draw.call(this, src, ...args);
  };
  const set = Map.prototype.set;
  Map.prototype.set = function (key, value) {
    if (value?.docMap instanceof Map && Array.isArray(value.pages) && Array.isArray(value.cards)) entries.add(new WeakRef(value));
    return set.call(this, key, value);
  };
  function read(extra) {
    const pages = new Set(window.__mark?.state().pages || []);
    for (const ref of entries) {
      const e = ref.deref();
      if (e) for (const pg of e.pages) pages.add(pg);
      else entries.delete(ref);
    }
    const canvases = new Set(document.querySelectorAll('canvas'));
    if (scratch) canvases.add(scratch.deref());
    if (extra) canvases.add(extra);
    for (const task of active) canvases.add(task.canvas);
    for (const pg of pages) {
      for (const key of ['canvas', 'bmp', 'target', 'adj', 'adjSrc']) if (pg[key]) canvases.add(pg[key]);
      const proto = Object.getPrototypeOf(pg.page);
      if (seen.has(proto)) continue;
      seen.add(proto);
      const render = proto.render;
      proto.render = function (arg) {
        const record = { canvas: arg.canvasContext.canvas };
        active.add(record); stats.renders++; read();
        const task = render.call(this, arg);
        const finish = () => active.delete(record);
        task.promise.then(finish, finish);
        return task;
      };
    }
    let pixels = 0, count = 0;
    for (const c of canvases) if (c?.width && c.height) { pixels += c.width * c.height; count++; }
    stats.peakPixels = Math.max(stats.peakPixels, pixels);
    stats.peakCount = Math.max(stats.peakCount, count);
    stats.peakTasks = Math.max(stats.peakTasks, active.size);
    return { pixels, count, tasks: active.size };
  }
  // A synchronous allocation can be over by the next frame. Track dimension
  // changes too. Keep allocation traffic separate from live pixels.
  for (const key of ['width', 'height']) {
    const proto = HTMLCanvasElement.prototype, d = Object.getOwnPropertyDescriptor(proto, key);
    Object.defineProperty(proto, key, { ...d, set(n) {
      d.set.call(this, n);
      if (key === 'height' && n && this.width) stats.sizedPixels += this.width * this.height;
      if (!n) stats.zeros++;
      read(this);
    } });
  }
  const reset = () => {
    stats = { peakPixels: 0, peakCount: 0, peakTasks: 0, renders: 0, sizedPixels: 0, zeros: 0, longTasks: [], errors: [], resizes: 0 };
    read();
  };
  reset();
  new PerformanceObserver(list => { for (const e of list.getEntries()) stats.longTasks.push(e.duration); }).observe({ type: 'longtask' });
  addEventListener('unhandledrejection', e => stats.errors.push('unhandledrejection ' + String(e.reason)));
  addEventListener('error', e => stats.errors.push(e.message));
  addEventListener('resize', () => { stats.resizes++; read(); });
  window.foldStats = () => {
    const now = read(), first = window.__mark?.state().pages?.[0];
    const data = { ...now, ...stats, viewport: [innerWidth, innerHeight, devicePixelRatio],
      paper: first?.canvas && [first.canvas.width, first.canvas.height, first.canvas.clientWidth, first.canvas.clientHeight],
      shown: !!document.querySelector('.markscreen, main') && !document.querySelector('body > main[role=alert]') && !!document.body.innerText.trim() };
    reset(); return data;
  };
}
async function run(h, kind, dir, folds) {
  const ctx = await h.browser.createBrowserContext(), p = await ctx.newPage(), errors = [], rows = [];
  p.on('pageerror', e => errors.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text() + ' ' + m.location().url); });
  try {
    await open(h, p, kind, instrument);
    const session = await p.createCDPSession();
    for (let n = 0; n <= folds; n++) {
      const target = sequence[n % sequence.length];
      if (n) {
        await burst(p, sequence[(n - 1) % sequence.length], target);
        await sleep(310);
      }
      const row = await p.evaluate(() => foldStats());
      const { usedSize } = await session.send('Runtime.getHeapUsage');
      rows.push({ n, ...row, jsHeap: usedSize, freeMiB: freeMiB(), browserErrors: errors.splice(0) });
      assert.deepEqual(row.viewport, [...target.slice(0, 2), 3]);
      if (['2', 'wide', 'zoom'].includes(kind) && n < 2) await p.screenshot({ path: path.join(dir, (kind === '2' ? 'paper' : kind) + '-' + target[0] + '.png') });
      if (n % 10 === 0) {
        fs.writeFileSync(path.join(dir, kind + '.json'), JSON.stringify(rows, null, 2));
        console.log(kind, n, row.pixels, row.peakPixels, row.peakTasks, row.renders, row.shown, rows.at(-1).browserErrors);
      }
    }
    if (!process.env.GS_RECORD_ONLY) for (const row of rows) {
      const where = kind + ' fold ' + row.n;
      assert.deepEqual(row.errors.concat(row.browserErrors.filter(e => !e.endsWith('/favicon.ico'))), [], where);
      assert.ok(row.shown && row.peakPixels <= 24_000_000, where + ' peak ' + row.peakPixels);
      if (/^\d+$/.test(kind) || ['wide', 'zoom', 'photo'].includes(kind)) {
        assert.ok(row.paper?.[0] && row.peakTasks <= 2, where + ' paper ' + row.paper + ', tasks ' + row.peakTasks);
      }
    }
  } finally {
    fs.writeFileSync(path.join(dir, kind + '.json'), JSON.stringify(rows, null, 2));
    await ctx.close();
  }
}

// Desktop control. Time the first frame after drawing real page content,
// then scroll a 20-page paper from top to bottom 56 CSS px per frame.
async function desktop(h, dir) {
  const results = [];
  for (let n = 0; n < 5; n++) {
    const ctx = await h.browser.createBrowserContext(), p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text() + ' ' + m.location().url); });
    try {
      await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
      const route = await seed(p, h.srv.url, '20');
      await p.evaluateOnNewDocument(() => {
        const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage;
        proto.drawImage = function (...args) {
          draw.apply(this, args);
          if (this.canvas.matches('[data-page]')) {
            proto.drawImage = draw;
            requestAnimationFrame(() => { window.firstPaper = performance.now(); });
          }
        };
      });
      await h.open(p, route);
      await p.waitForFunction(() => window.firstPaper && window.__mark?.ready && __mark.read);
      if (await p.$('[data-repx]')) await p.click('[data-repx]');
      await sleep(350);
      const stats = await p.evaluate(async () => {
        const el = document.querySelector('.mk-paper'), pages = __mark.state().pages;
        const intervals = [], area = el.getBoundingClientRect(), seen = new Set();
        let last = await new Promise(requestAnimationFrame), misses = 0;
        for (let i = 0; i < 800 && el.scrollTop + el.clientHeight < el.scrollHeight - 1; i++) {
          el.scrollTop += 56;
          const frame = await new Promise(requestAnimationFrame);
          intervals.push(frame - last); last = frame;
          for (const pg of pages) {
            const r = pg.canvas.getBoundingClientRect();
            if (r.top >= area.bottom || r.bottom <= area.top) continue;
            seen.add(pg.idx);
            if (!pg.bmp?.width || !pg.canvas.width) misses++;
          }
        }
        intervals.sort((a, b) => a - b);
        return { firstMs: firstPaper, frames: intervals.length, p95: intervals[Math.floor(intervals.length * .95)],
          slow: intervals.filter(t => t > 33.5).length, scrollMs: intervals.reduce((a, b) => a + b, 0), pages: seen.size, misses };
      });
      results.push({ ...stats, freeMiB: freeMiB(), errors }); console.log('desktop', n, stats, errors);
      fs.writeFileSync(path.join(dir, 'desktop.json'), JSON.stringify(results, null, 2));
      assert.equal(stats.pages, 20);
      assert.deepEqual(errors.filter(e => !e.endsWith('/favicon.ico')), []);
    } finally { await ctx.close(); }
  }
}
async function main() {
  const [dir = 'out/folds', count = '60', ...kinds] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  let start, stop;
  const h = harness(f => { start = f; }, f => { stop = f; });
  freeMiB();
  await start();
  try {
    console.log(await h.browser.version());
    for (const k of kinds.length ? kinds : ['2', '8', '20', 'word', 'photo', 'quick', 'home', 'class']) {
      try { freeMiB(); if (k === 'desktop') await desktop(h, dir); else await run(h, k, dir, Number(count)); }
      catch (e) {
        console.error(k, e);
        if (e.code === 'LOW_MEMORY') { process.exitCode = 75; break; }
        process.exitCode = 1;
      }
    }
  } finally { await stop(); }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { open, burst, sequence, resize, sleep, instrument };
