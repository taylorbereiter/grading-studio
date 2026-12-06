// Which version this device opens at the main address (Settings, About and updates: On this device, Grading Studio opens in), in a
// real browser: the choice in the new app, the root page and planner.html following it (next/build.js rootHead, PLANNER_PAGE), the
// previous version's addresses going along, ?new, a Google sign-in coming back, storage that throws, and the same with no internet
// once both workers have kept their pages. The choice is gsc.opensIn, this device's alone. The previous version's own control is
// test/opens-in.test.js's. Served the way the web address serves the repo: the new app at the root, the previous version at classic/.
// Made-up saved work only (test/helpers/steady.js).
// node --test next/test/browser/opens-in.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { gradingSeed } = require('../../../test/helpers/steady.js');

const ROOT = path.join(__dirname, '..', '..', '..'), KEY = 'gsc.opensIn';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
// down: no internet (every request is dropped), as in test/safe.test.js.
const site = { down: false };
function serveSite() {
  const srv = http.createServer((req, res) => {
    if (site.down) return req.socket.destroy();
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/classic/') p = '/classic/index.html';
    const ok = /^\/(index|planner)\.html$|^\/(sw\.js|version\.json|manifest\.webmanifest)$|^\/icons\/[\w-]+\.png$|^\/dist\/[\w-]+\.(js|css|woff2|webp)$|^\/classic\/(index\.html|planner\.html|sw\.js|version\.json|sample\.js|lang\/[\w-]+\.js)$/.test(p);
    const f = path.join(ROOT, p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}

let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

// A page in a fresh profile with the made-up saved work, and the choice kept when opensIn is given.
async function fresh(opensIn) {
  const ctx = await browser.createBrowserContext(), p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  // GS_THROTTLE=6 runs the page that many times slower (CDP), to find what depends on timing before CI does
  if (+process.env.GS_THROTTLE > 1) await (await p.target().createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: +process.env.GS_THROTTLE });
  await p.setViewport({ width: 1280, height: 900 });
  // Every page that opens in this tab, by its address as it arrived (a page may change its own address afterwards: the Planner takes
  // its hash away, the previous version goes Home from a download this browser does not keep).
  await p.evaluateOnNewDocument(() => { try { if (location.pathname !== '/blank') { const a = JSON.parse(sessionStorage.getItem('t.docs') || '[]'); a.push(location.pathname + location.search + location.hash); sessionStorage.setItem('t.docs', JSON.stringify(a)); } } catch {} });
  await p.goto(srv.url + 'blank');
  const seed = gradingSeed(); if (opensIn) seed.ls = { ...seed.ls, [KEY]: opensIn };
  await plant(p, seed);
  p.errors = errors; p.ctx = ctx; return p;
}
const shellUp = p => p.waitForSelector('[data-shell-nav], nav.tabbar', { timeout: 30000 });
const classicUp = p => p.waitForSelector('#rail', { timeout: 30000 });
const kept = p => p.evaluate(k => localStorage.getItem(k), KEY);
const where = p => p.evaluate(() => location.pathname + location.search + location.hash);
// Opens an address (from another page, so a hash is never only a jump within the page) and waits for the page it ends on, by the
// address that page arrived at.
const lastDoc = () => { const a = JSON.parse(sessionStorage.getItem('t.docs') || '[]'); return a[a.length - 1] || ''; };
async function lands(p, url, want) {
  await p.goto(srv.url + 'blank'); await p.evaluate(() => sessionStorage.removeItem('t.docs'));
  await p.goto(srv.url + url).catch(() => {});
  await p.waitForFunction((w, f) => document.readyState !== 'loading' && eval(f)() === w, { timeout: 20000, polling: 100 }, want, '(' + lastDoc + ')').catch(() => {});
  assert.equal(await p.evaluate(f => eval(f)(), '(' + lastDoc + ')'), want, url);
}
const choice = p => p.$$eval('[data-opens-in] [role="radio"]', bs => Object.fromEntries(bs.map(b => [b.dataset.v, b.getAttribute('aria-checked')])));

test('About: the new version is chosen until she chooses; Previous version keeps the choice and opens classic/', async () => {
  const p = await fresh();
  await p.goto(srv.url + '#/settings/about'); await shellUp(p);
  await p.waitForSelector('[data-opens-in] [role="radio"]', { timeout: 20000 });
  assert.deepEqual(await choice(p), { new: 'true', classic: 'false' });
  assert.equal(await p.$eval('[data-opens-in] [role="radiogroup"]', g => g.getAttribute('aria-label')), 'On this device, Grading Studio opens in', 'the choice has a name, and says it is about this device');
  assert.match(await p.$eval('[data-opens-in]', e => e.textContent), /Both use the same saved work\. You can change back any time\./);
  assert.equal(await kept(p), null, 'showing it keeps nothing');
  // By keyboard: the chosen one is the one Tab reaches, and an arrow chooses the other.
  await p.focus('[data-opens-in] [role="radio"][aria-checked="true"]');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.v), 'new');
  assert.equal(await p.$eval('[data-opens-in] [role="radio"][data-v="new"]', b => b.tabIndex), 0);
  await p.keyboard.press('ArrowRight');
  await p.waitForFunction(() => location.pathname === '/classic/', { timeout: 20000 });
  await classicUp(p);
  assert.equal(await kept(p), 'classic');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('with Previous version chosen, the main address opens classic/: its own addresses go along, the new app’s open its Home', async () => {
  const p = await fresh('classic');
  await lands(p, '', '/classic/'); await classicUp(p);
  assert.equal(await p.evaluate(() => !document.querySelector('script[src*="dist/"]') && !!window.__gs), true, 'the previous version, and none of the new app');
  await lands(p, '#/class/c1/gradebook', '/classic/#/class/c1/gradebook');   // a bookmark of the previous version's
  await lands(p, '#/a/b123/grades', '/classic/#/a/b123/grades');
  await lands(p, '#/settings/about', '/classic/#/settings/about');
  await lands(p, '#/', '/classic/#/');
  await lands(p, '#/mark/gs.b.b123', '/classic/');   // only the new app knows these: the previous version's Home
  await lands(p, '#/calendar', '/classic/');
  await lands(p, '#/home', '/classic/');
  await lands(p, '#/marks', '/classic/');   // a name that only starts like one of the previous version's
  await classicUp(p);
  assert.equal(await kept(p), 'classic', 'nothing on the way changed the choice');
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('?new opens the new app once and leaves the choice; its About shows what is kept, and New version takes it away', async () => {
  const p = await fresh('classic');
  await lands(p, '?new#/home', '/?new#/home'); await shellUp(p);
  assert.equal(await kept(p), 'classic', '?new changes nothing');
  await lands(p, '?new#/settings/about', '/?new#/settings/about'); await shellUp(p);
  await p.waitForSelector('[data-opens-in] [role="radio"]', { timeout: 20000 });
  assert.deepEqual(await choice(p), { new: 'false', classic: 'true' }, 'the control says what this device opens');
  await p.click('[data-opens-in] [role="radio"][data-v="new"]');
  await p.waitForFunction(() => document.querySelector('[data-opens-in] [role="radio"][data-v="new"]').getAttribute('aria-checked') === 'true', { timeout: 10000 });
  assert.equal(await kept(p), null, 'New version takes the choice away');
  assert.equal(await where(p), '/?new#/settings/about', 'and stays in the new app');
  await lands(p, '#/home', '/#/home'); await shellUp(p);
  assert.deepEqual(p.errors, []); await p.ctx.close();
});

test('a Google sign-in coming back is never sent on by the choice, and storage that throws opens the new app', async () => {
  const p = await fresh('classic');
  // No note from classic/ (gs.gBack): the new app's own sign-in. The root's sign-in lines own these addresses; this choice leaves them.
  for (const h of ['#access_token=abc&expires_in=3600&state=1', '#error=access_denied&state=1']) {
    await p.goto(srv.url + 'blank'); await p.goto(srv.url + h); await shellUp(p);
    assert.equal(await p.evaluate(() => location.pathname), '/', h);
    assert.equal(await p.evaluate(() => !!document.querySelector('script[src*="dist/"]') && !document.querySelector('plaintext')), true, h + ': the new app runs');
  }
  await p.ctx.close();
  // Storage the browser will not open (a locked-down profile): the choice cannot be read, so the new app opens.
  const q = await fresh('classic');
  await q.evaluateOnNewDocument(() => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } }); });
  await q.goto(srv.url + 'blank'); await q.goto(srv.url + '#/home');
  await q.waitForFunction(() => document.readyState === 'complete', { timeout: 20000 });
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(await q.evaluate(() => location.pathname), '/');
  assert.equal(await q.evaluate(() => !!document.querySelector('script[src*="dist/"]') && !document.querySelector('plaintext')), true, 'the new app’s page is whole and runs');
  await q.ctx.close();
});

test('planner.html follows the choice: into the new app, or into the previous version’s Planner with the same address', async () => {
  const p = await fresh();
  await lands(p, 'planner.html#lesson/L1', '/#/lesson/L1');
  await lands(p, 'planner.html', '/#/week');
  await p.evaluate(k => localStorage.setItem(k, 'classic'), KEY);
  await lands(p, 'planner.html#lesson/L1', '/classic/planner.html#lesson/L1');
  await lands(p, 'planner.html#week', '/classic/planner.html#week');
  await lands(p, 'planner.html', '/classic/planner.html');
  await p.waitForSelector('#railSaved', { timeout: 30000 });   // the previous version's Planner, drawn
  await lands(p, 'planner.html?new#timetable', '/?new#/timetable');   // ?new goes on to the new app, which maps the address
  await p.waitForFunction(() => location.hash === '#/settings/timetable', { timeout: 20000 });
  assert.equal(await kept(p), 'classic');
  await p.ctx.close();
});

test('with no internet, once both workers keep their pages, the main address opens a working previous version', async () => {
  const p = await fresh();
  const whole = (name, at) => p.waitForFunction(async (name, at) => (await caches.keys()).includes(name) && !!(await (await caches.open(name)).match(new URL(at, location.origin).href)), { timeout: 60000, polling: 300 }, name, at);
  await p.goto(srv.url + '#/home'); await shellUp(p);
  await whole('gs-app-2', '/version.json');
  await p.goto(srv.url + 'classic/?sw=1#/'); await classicUp(p);   // ?sw=1 turns the previous version's worker on away from https
  await whole('gsc-app-1', '/classic/version.json');
  await p.evaluate(k => localStorage.setItem(k, 'classic'), KEY);
  await p.goto(srv.url + 'blank');
  site.down = true;
  try {
    await p.goto(srv.url).catch(() => {});
    await p.waitForFunction(() => location.pathname === '/classic/', { timeout: 20000 });
    await classicUp(p);
    await p.waitForFunction(() => !!window.__gs && !!window.__gs.state, { timeout: 30000 });
    assert.equal(await p.evaluate(() => new URL(navigator.serviceWorker.controller.scriptURL).pathname), '/classic/sw.js', 'answered by the previous version’s own worker');
  } finally { site.down = false; }
  await p.ctx.close();
});
