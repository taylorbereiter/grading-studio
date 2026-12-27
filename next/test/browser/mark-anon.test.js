// Hide names on the new marking screen: nothing on the page says who a paper is from. A teacher may have an assistant read the
// screen while she grades, so the test reads the page the way such an assistant would, every word on it and every attribute (labels,
// titles, values and the page's own data- markers), and finds no student's name and no part of a file name. File names here hold
// what covering names alone would miss: a username, a school email, a student number, a word of the title. Each paper is opened,
// and so is every file's ⋯ menu and the paper's More menu, with each of their dialogs.
// npm run next:browser. Every student here is made up.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs');
const { strToU8 } = require('fflate');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, appReady, openZip, settle } = require('../../../test/helpers/app.js');
const { zipOf, makePaper, makeDocx } = require('../../../test/helpers/fixtures.js');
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

// the students' names, and the words of their file names a reader could tell them apart by
const WORDS = ['Aria', 'Testwell', 'Bram', 'Sample', 'bsample42', 'Cleo', 'Fixture', 'Dov', 'Madeup', 'Reflection', 'Brainstorm', 'Essay_v2', 'school.example', '7654321'];
const files = async () => ({
  'Aria Testwell/Testwell_Aria_Essay_v2.pdf': await makePaper({ title: 'An essay', pages: 2 }),
  'Bram Sample/bsample42 - Brainstorm.pdf': await makePaper({ title: 'An essay' }),
  'Bram Sample/Reflection 7654321.pdf': await makePaper({ title: 'Some notes' }),
  'Cleo Fixture/cleo.fixture@school.example.pdf': await makePaper({ title: 'An essay' }),
  'Dov Madeup/Brainstorm by Dov.docx': makeDocx('A short essay in Word.'),
  'Dov Madeup/Reflection.txt': strToU8('Plain notes.\n'),
});
// every word on the page and every attribute that holds one of WORDS, with where it is
const READ = `W => {
  const hits = [], look = (where, s) => { if (s) for (const w of W) if (String(s).includes(w)) hits.push(where + ': ' + String(s).slice(0, 120)); };
  look('title', document.title);
  for (const e of document.querySelectorAll('body *')) {
    look('text in ' + e.tagName.toLowerCase() + '.' + e.className, [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''));
    for (const a of e.attributes) if (a.name !== 'class' && a.name !== 'style') look('@' + a.name + ' on ' + e.tagName.toLowerCase(), a.value);
    if (typeof e.value === 'string') look('value of ' + e.tagName.toLowerCase(), e.value);
  }
  return [...new Set(hits)];
}`;
const MENUS = '[data-fmenu], .mk-side .who [aria-haspopup]';
// menu items that change the work or leave the screen; the rest open a dialog or a panel and are read too
const SKIP = /^(Re.?move|Leave out|Turn|Mark late|Use as|Export|Download|Show beside|Convert|Copy|Print|Clear|Start over|Back to|Only this)/i;

for (const half of [0, 1]) test('with names hidden, no student name or file name is anywhere on the marking page, group ' + (half + 1), async () => {
  const ctx = await browser.createBrowserContext(), errors = [];
  const made = await ctx.newPage(); await made.evaluateOnNewDocument(STEADY); await made.setViewport({ width: 1440, height: 900 });
  await made.goto(srv.url + 'blank'); await plant(made, gradingSeed());
  await made.goto(srv.url); await appReady(made);
  await openZip(made, zipOf(await files()));
  await made.evaluate(() => window.__gs.saveNow()); await settle(made);
  const id = await made.evaluate(() => window.__gs.state().batch.id); await made.close();

  const p = await ctx.newPage(); await p.evaluateOnNewDocument(STEADY); await p.setViewport({ width: 1440, height: 900 });
  p.on('pageerror', e => errors.push(e.message));
  const open = () => p.goto(srv.url + 'next/#/mark/' + encodeURIComponent(id)).then(() => p.waitForFunction(() => window.__mark && window.__mark.ready, { timeout: 60000 }));
  await open();
  // the reading finds the names while they show, so finding none later means something
  assert.ok((await p.evaluate(`(${READ})(${JSON.stringify(WORDS)})`)).length > 0, 'names show before Hide names');
  await p.click('[data-anonsw]'); await p.waitForSelector('dialog[open] [data-hnstart]'); await p.click('dialog[open] [data-hnstart]');
  await p.waitForFunction(() => window.__mark.ready && window.__mark.state().batch.anon.on, { timeout: 30000 });
  await p.evaluate(() => window.__mark.saved());
  // Pick by stable student key. The displayed anonymous order is random on every run.
  const papers = await p.evaluate(() => window.__mark.state().batch.students.map((st, i) => [st.key, i]).sort());
  assert.ok(papers.length >= 4);
  const found = [];
  const read = async where => { for (const h of await p.evaluate(`(${READ})(${JSON.stringify(WORDS)})`)) found.push(where + ' | ' + h); };
  for (const [, k] of papers.filter((_, i) => i % 2 === half)) {
    await p.goto(srv.url + 'blank'); await open();   // a fresh page for each paper
    await p.waitForSelector(`.mk-rows [data-st="${k}"]`); await p.$eval(`.mk-rows [data-st="${k}"]`, b => b.click());
    await p.waitForFunction(k => window.__mark.ready && window.__mark.state().cur === k, { timeout: 30000 }, k);
    // its files drawn (a student on the class list who sent nothing has none)
    await p.waitForFunction(() => { const st = window.__mark.state().batch.students[window.__mark.state().cur]; return !st.files.length || document.querySelectorAll('.mk-paper .fhead, .mk-paper .fcard, .mk-paper .docx').length > 0; }, { timeout: 30000 });
    await read('paper ' + k);
    const nm = (await p.$$(MENUS)).length;
    for (let j = 0; j < nm; j++) {
      await (await p.$$(MENUS))[j].click(); await p.waitForSelector('[role=menu]', { timeout: 5000 });
      await read('paper ' + k + ', menu ' + j);
      const items = await p.$$eval('[role=menu] [role^=menuitem]', l => l.map(e => e.textContent.trim()));
      await p.keyboard.press('Escape');
      for (const it of items.filter(x => !SKIP.test(x))) {
        await (await p.$$(MENUS))[j].click(); await p.waitForSelector('[role=menu]', { timeout: 5000 });
        await p.evaluate(it => [...document.querySelectorAll('[role=menu] [role^=menuitem]')].find(x => x.textContent.trim() === it).click(), it);
        await new Promise(r => setTimeout(r, 700));
        await read('paper ' + k + ', ' + it);
        await p.keyboard.press('Escape'); await new Promise(r => setTimeout(r, 200));
        if (await p.$('dialog[open]')) { await p.goto(srv.url + 'blank'); await open(); await p.waitForSelector(`.mk-rows [data-st="${k}"]`); await p.$eval(`.mk-rows [data-st="${k}"]`, b => b.click()); await p.waitForFunction(k => window.__mark.ready && window.__mark.state().cur === k, { timeout: 30000 }, k); }
      }
    }
  }
  assert.deepEqual(found, []);
  assert.deepEqual(errors, []);
  await ctx.close();
});
