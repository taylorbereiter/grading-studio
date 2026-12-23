// Papers open on the marking screen for mark-word-notes.test.js and mark-near.test.js: brought in through the previous version (as
// kept papers are), then opened in the new app, with real presses on the page. Every student here is made up.
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, appReady, openZip, settle } = require('../../../test/helpers/app.js');
const { zipOf } = require('../../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');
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
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) })));
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const ready = p => p.waitForFunction(() => { const M = window.__mark; if (!(M && M.ready && M.state().batch && document.querySelector('.mk-tools'))) return false; const s = M.state(); return !s.pages.length || (s.pages[0].s > 0 && !!s.pages[0].bmp); }, { timeout: 60000 });

// files: { 'Name/file': bytes }. Resolves the page on the marking screen, and what the tests press it with.
async function openPapers(browser, srv, files) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.accept().catch(() => {}); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url || '')) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY);
  await p.setViewport({ width: 1440, height: 900 });
  await p.goto(srv.url + 'blank'); await plant(p, gradingSeed());
  await p.goto(srv.url); await appReady(p);
  await openZip(p, zipOf(files)); await settle(p);
  const id = await p.evaluate(async () => { const g = window.__gs; await g.saveNow(); return g.state().batch.id; });
  const url = srv.url + 'next/#/mark/' + encodeURIComponent(id);
  await p.goto(srv.url + 'blank'); await p.goto(url); await ready(p);
  const index = key => p.evaluate(k => window.__mark.state().batch.students.findIndex(s => s.key === k), key);
  const student = async key => { const i = await index(key); await p.click('[data-st="' + i + '"]');
    await p.waitForFunction(i => { const M = window.__mark, s = M.state(); return s.cur === i && M.ready && (!s.pages.length || (s.pages[0].bmp && s.batch.students[i].files.includes(s.pages[0].file))); }, { timeout: 20000 }, i); };
  const tool = k => p.click('[data-tool="' + k + '"]');
  // where a point of a page is on screen, brought near the middle first
  const at = async (k, x, y, scroll = true) => {
    if (scroll) { await p.evaluate((k, x, y) => { const pg = window.__mark.state().pages[k], c = pg.canvas, box = c.closest('.mk-paper'), b = box.getBoundingClientRect(), r = c.getBoundingClientRect(); box.scrollTop += r.top + y * pg.s - (b.top + b.height / 2); }, k, x, y); await wait(120); }
    return p.evaluate((k, x, y) => { const pg = window.__mark.state().pages[k], r = pg.canvas.getBoundingClientRect(); return { x: r.left + x * pg.s, y: r.top + y * pg.s }; }, k, x, y);
  };
  const click = async (k, x, y) => { const q = await at(k, x, y); await p.mouse.click(q.x, q.y); await wait(60); };
  const drag = async (k, pts, steps = 6) => { const a = await at(k, ...pts[0]); await p.mouse.move(a.x, a.y); await p.mouse.down(); for (const q of pts.slice(1)) { const b = await at(k, ...q, false); await p.mouse.move(b.x, b.y, { steps }); } await p.mouse.up(); await wait(60); };
  const marks = (k = 0) => p.evaluate(k => JSON.parse(JSON.stringify(window.__mark.state().pages[k].marks())), k);
  const look = () => p.evaluate(() => { const s = window.__mark.state(); return { tool: s.tool, cur: s.cur, undo: s.undoStack.length, redo: s.redoStack.length, open: !!s.activeEditor, picked: s.selected ? s.selected.mark.t : null }; });
  const keys = async (k, shift) => { await p.keyboard.down('Control'); if (shift) await p.keyboard.down('Shift'); await p.keyboard.press(k); if (shift) await p.keyboard.up('Shift'); await p.keyboard.up('Control'); await wait(80); };
  const saved = () => p.evaluate(() => window.__mark.saved());
  return { p, ctx, errors, id, url, index, student, tool, at, click, drag, marks, look, undo: () => keys('z'), redo: () => keys('y'), saved, ready: () => ready(p), close: () => ctx.close() };
}
module.exports = { serveSite, openPapers, wait, launch };
