// The previous version's half of the switch that sticks: at classic/, Settings, About and updates shows which version this device
// opens at the main address (On this device, Grading Studio opens in: New version, Previous version), as kept in gsc.opensIn.
// Opening classic/ by itself keeps nothing; only the control does. New version takes the choice away and opens the new app at the
// root. The root page and the new app's half are next/test/browser/opens-in.test.js's. Every name here is made up.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('./helpers/chrome');
const { ROOT, builtHtml, openApp, goTo } = require('./helpers/app');
const BASE = require('./helpers/base');   // the current app's pages: classic/ since the switch

const KEY = 'gsc.opensIn';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', webmanifest: 'application/manifest+json' };
// The site as the web address serves it: the new app at the root, the previous version at classic/. url is classic/'s, so openApp
// plants the saved work at classic/blank and opens classic/.
function site() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (/^\/(classic\/)?blank$/.test(p)) { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/') p = '/index.html'; if (p === '/classic/') p = '/classic/index.html';
    const f = p.startsWith('/classic/') ? path.join(BASE, p.slice('/classic/'.length)) : path.join(ROOT, p);
    const ok = /^\/(index|planner)\.html$|^\/(manifest\.webmanifest)$|^\/icons\/[\w-]+\.png$|^\/dist\/[\w-]+\.(js|css|woff2|webp)$|^\/classic\/(index\.html|planner\.html|sample\.js|lang\/[\w-]+\.js)$/.test(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); const root = 'http://localhost:' + srv.address().port + '/'; r({ root, url: root + 'classic/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}

let browser, srv;
before(async () => { builtHtml(); browser = await launch(); srv = await site(); });
after(async () => { await browser.close(); await srv.close(); });

const about = async page => { await goTo(page, '#/settings/about'); await page.waitForSelector('#setAbout [data-opensin]', { timeout: 30000 }); };
const pressed = page => page.$$eval('#setAbout [data-opensin]', bs => Object.fromEntries(bs.map(b => [b.dataset.opensin, b.getAttribute('aria-pressed')])));
const kept = page => page.evaluate(k => localStorage.getItem(k), KEY);

test('at classic/ with nothing chosen, About shows New version; opening the previous version keeps nothing', async () => {
  const { page, close } = await openApp(browser, { server: srv });
  assert.equal(await kept(page), null, 'opening classic/ keeps no choice');
  await about(page);
  assert.deepEqual(await pressed(page), { new: 'true', classic: 'false' }, 'the control says what this device opens');
  assert.equal(await page.$eval('#setAbout .updopens .seg', e => e.getAttribute('aria-label')), 'On this device, Grading Studio opens in');
  assert.match(await page.$eval('#setAbout .updopens', e => e.innerText), /On this device, Grading Studio opens in[\s\S]*Both use the same saved work\. You can change back any time\./);
  assert.equal(await kept(page), null, 'nor does showing it');
  // Previous version keeps the choice and stays here.
  await page.click('#setAbout [data-opensin="classic"]');
  await page.waitForFunction(() => document.querySelector('#setAbout [data-opensin="classic"]').getAttribute('aria-pressed') === 'true');
  assert.equal(await kept(page), 'classic');
  assert.equal(await page.evaluate(() => location.pathname), '/classic/');
  assert.deepEqual(page.errors, []);
  await close();
});

test('with Previous version chosen, About shows it; New version takes the choice away and opens the new app at the main address', async () => {
  const { page, close } = await openApp(browser, { server: srv, seed: { ls: { [KEY]: 'classic' } } });
  await about(page);
  assert.deepEqual(await pressed(page), { new: 'false', classic: 'true' });
  // By keyboard: the buttons are reached with Tab and pressed with Enter.
  await page.focus('#setAbout [data-opensin="new"]');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/' && !!document.querySelector('[data-shell-nav], nav.tabbar'), { timeout: 30000 });
  assert.equal(await kept(page), null, 'the choice is gone, so the main address opens the new app from now on');
  assert.deepEqual(page.errors, []);
  await close();
});

test('the control is in the chosen language', async () => {
  const { page, close } = await openApp(browser, { server: srv, seed: { ls: { 'gs.lang': JSON.stringify('es') } } });
  await about(page);
  await page.waitForFunction(() => /Versión anterior/.test(document.querySelector('#setAbout .updopens').innerText), { timeout: 20000 });
  const text = await page.$eval('#setAbout .updopens', e => e.innerText);
  for (const w of ['En este dispositivo, Grading Studio abre', 'Versión nueva', 'Versión anterior', 'Las dos usan el mismo trabajo guardado.']) assert.ok(text.includes(w), w + ' in ' + text);
  assert.equal(await page.$eval('#setAbout .updopens .seg', e => e.getAttribute('aria-label')), 'En este dispositivo, Grading Studio abre');
  assert.deepEqual(page.errors, []);
  await close();
});

test('the control is only at classic/: the copy served elsewhere has none', async () => {
  const { page, close } = await openApp(browser);   // test/helpers/serve.js: the previous version at the root of its own address
  await goTo(page, '#/settings/about');
  await page.waitForFunction(() => !!document.querySelector('#setAbout .lhead'));
  assert.equal(await page.$('#setAbout [data-opensin]'), null);
  await close();
});
