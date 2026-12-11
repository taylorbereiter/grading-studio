// Pictures of the app at the iPhone Duo's two screens, folded (outer, 466 by 678) and open (inner, about 669 by 951), upright and on
// its side, with a finger: Home, To do, School, Settings > Saving and sync and the phone's More on the sample, then Mark and Grades on
// a made-up download. For each picture it also notes a page that scrolls sideways or a line cut off at the edge.
// node next/tools/duo-shots.js [--out dir]. Fails on any error on the page. Made-up students only.
const fs = require('fs'), path = require('path'), http = require('http');
const { launch } = require('../../test/helpers/chrome.js');
const { plant, appReady, openZip, markPage, settle, goToStudent } = require('../../test/helpers/app.js');
const { zipOf, makePaper } = require('../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../test/helpers/steady.js');
const ROOT = path.join(__dirname, '..', '..');
const onDisk = require('../test/browser/site-path');
const OUT = path.resolve(process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : path.join(ROOT, 'out', 'duo-shots'));
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/next/') p = '/next/index.html';
    const ok = /^\/(index|planner)\.html$|^\/(sw\.js|sample\.js|version\.json|manifest\.webmanifest)$|^\/icons\/[\w-]+\.png$|^\/lang\/[\w-]+\.js$|^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p);
    const f = onDisk(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}
// What doesn't fit: the page scrolling sideways, a label or button cut short, or text past the right edge.
const misfits = p => p.evaluate(() => {
  const out = []; if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page scrolls sideways');
  for (const e of document.querySelectorAll('button, a, label, th, h1, h2, h3, .chip, [role=tab]')) { const s = getComputedStyle(e); if (e.offsetParent && e.scrollWidth > e.clientWidth + 2 && (s.overflow === 'hidden' || s.textOverflow === 'ellipsis' || s.whiteSpace === 'nowrap')) out.push('cut short: ' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 50)); }
  for (const e of document.querySelectorAll('main button, main a, main label, main span, main p, main h1, main h2, main h3')) { const r = e.getBoundingClientRect(); if (r.width && r.right > innerWidth + 1 && !e.closest('[aria-hidden=true], .hscroll, [data-scroll]') && e.children.length === 0) out.push('off the edge: ' + (e.textContent || '').trim().slice(0, 50)); }
  return out.slice(0, 12);
});
// The Duo in points, as a web page sees it. The outer screen's size is Apple's own; the inner one is worked out from its panel.
const SIZES = [['outer', 466, 678], ['outer-side', 678, 466], ['inner', 669, 951], ['inner-side', 951, 669]];
const FLAGS = ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'];
const FINGER = '--blink-settings=primaryHoverType=1,availableHoverTypes=1,primaryPointerType=2,availablePointerTypes=2';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1';
const SCREENS = [['home', 'home', '[data-home="needs"]'], ['todo', 'todo', '[data-td-adder]'], ['school', 'school', '[data-school-page]'],
  ['settings-saving', 'settings/saving', '.setnav, [data-settings], main h1'], ['more', 'more', 'main']];
(async () => {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const srv = await serveSite(), errors = [], notes = [];
  const watch = p => { p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url || '')) errors.push(m.text()); }); };
  const shoot = async (p, name) => { await p.evaluate(() => document.fonts.ready); await new Promise(r => setTimeout(r, 600)); await p.screenshot({ path: path.join(OUT, name + '.png') });
    const m = await misfits(p); notes.push(name + ': ' + (m.length ? m.join(' | ') : 'fits')); };
  const zip = await zipOf({ 'Aria Testwell/Essay.pdf': await makePaper({ title: 'My summer essay', pages: 2 }), 'Bram Sample/Essay.pdf': await makePaper({ title: 'A day at the lake' }), 'Cleo Fixture/Essay.pdf': await makePaper({ title: 'The storm' }) });
  for (const [wn, w, h] of SIZES) {
    const browser = await launch({ args: [...FLAGS, FINGER] });
    const duo = async ctx => { const p = await ctx.newPage(); watch(p); await p.evaluateOnNewDocument(STEADY); await p.setUserAgent(UA);
      await p.setViewport({ width: w, height: h, deviceScaleFactor: 3, isMobile: true, hasTouch: true }); return p; };
    // the sample's classes, as the app builds them
    const a = await browser.createBrowserContext(), p = await duo(a);
    await p.goto(srv.url + 'blank'); await p.evaluate(() => localStorage.setItem('gs.sampleOn', '1'));
    await p.goto(srv.url + 'next/#/home');
    await p.waitForFunction(() => localStorage.getItem('gs.sampleBuilt'), { timeout: 180000, polling: 300 });
    await p.waitForSelector('[data-shell-nav], nav.tabbar', { timeout: 60000 });
    for (const [name, at, ready] of SCREENS) {
      await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/' + at);
      try { await p.waitForSelector(ready, { timeout: 30000 }); } catch (e) { notes.push(wn + '-' + name + ': did not open (' + e.message.split('\n')[0] + ')'); continue; }
      await shoot(p, wn + '-' + name);
    }
    await a.close();
    // the marking screen on a made-up download, opened on a computer-sized page, then looked at on the Duo
    const b = await browser.createBrowserContext(), m = await b.newPage(); watch(m); await m.evaluateOnNewDocument(STEADY); await m.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await m.goto(srv.url + 'blank'); await plant(m, gradingSeed());
    await m.goto(srv.url); await appReady(m); await openZip(m, zip); await markPage(m, 0);
    await m.evaluate(() => { const G = window.__gs, s = G.state(), [x, y] = s.batch.students; x.grade.comment = 'Your reading of the ending is the strongest part.'; G.saveNow(); });
    await goToStudent(m, 1); await goToStudent(m, 0); await settle(m);
    const id = await m.evaluate(() => window.__gs.state().batch.id); await m.close();
    const q = await duo(b);
    for (const tab of ['mark', 'grades']) {
      await q.goto(srv.url + 'next/#/mark/' + encodeURIComponent(id) + (tab === 'mark' ? '' : '/' + tab));
      try {
        await q.waitForFunction(t => { const s = document.querySelector('.markscreen'); return s && s.dataset.tab === t && window.__mark && window.__mark.ready; }, { timeout: 60000 }, tab);
        if (tab === 'mark') await q.waitForFunction(() => window.__mark.read && window.__mark.state().pages.every(pg => pg.canvas && pg.bmp), { timeout: 60000 });
      } catch (e) { notes.push(wn + '-' + tab + ': did not open (' + e.message.split('\n')[0] + ')'); await q.screenshot({ path: path.join(OUT, 'failed-' + wn + '-' + tab + '.png') }); continue; }
      await shoot(q, wn + '-' + tab);
    }
    await browser.close();
  }
  await srv.close();
  fs.writeFileSync(path.join(OUT, 'fit.txt'), notes.join('\n') + '\n'); console.log(notes.join('\n'));
  if (errors.length) { fs.writeFileSync(path.join(OUT, 'errors.txt'), errors.join('\n') + '\n'); console.error(errors.join('\n')); process.exit(1); }
  console.log('Pictures in ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
