// "A folder…" under Bring in papers, on Home and on an assignment of a class's work, opens a folder picker: the hidden input's
// webkitdirectory must be true as a DOM property (Preact sets it as one, and an empty string there is false). Made-up classes only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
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
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}

let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

async function open(hash, sel) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY); await p.setViewport({ width: 1440, height: 900 });
  await p.goto(srv.url + 'blank'); await plant(p, gradingSeed());
  await p.goto(srv.url + 'next/#/' + hash); await p.waitForSelector(sel, { timeout: 60000 });
  return { p, ctx, errors };
}
const picker = (p, sel) => p.$eval(sel, i => ({ dir: i.webkitdirectory, multiple: i.multiple, type: i.type }));

test('Home: Bring in papers > A folder… opens a folder picker (webkitdirectory is true)', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring-in="folder"]');
  assert.deepEqual(await picker(p, '[data-hbring-in="folder"]'), { dir: true, multiple: true, type: 'file' });
  assert.equal(await p.$eval('[data-hbring-in="files"]', i => i.webkitdirectory), false, 'the files picker stays a files picker');
  assert.deepEqual(errors, []); await ctx.close();
});

test("a class's work: an assignment's bring-in folder opens a folder picker (webkitdirectory is true)", async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring="folder"]');
  assert.deepEqual(await picker(p, '[data-bring="folder"]'), { dir: true, multiple: true, type: 'file' });
  assert.equal(await p.$eval('[data-bring="files"]', i => i.webkitdirectory), false, 'the files picker stays a files picker');
  assert.deepEqual(errors, []); await ctx.close();
});
