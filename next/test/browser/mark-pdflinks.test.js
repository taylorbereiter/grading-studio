// Clickable links inside student PDFs (annotations + plain-text URLs + inline YouTube preview + right-click actions),
// plus marking UX fixes (scroll reset, outside-click menu close, LRU student cache). Made-up students only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { PDFDocument, PDFName, PDFString, StandardFonts } = require('pdf-lib');
const { launch } = require('../../../test/helpers/chrome.js');
const { zipOf } = require('../../../test/helpers/fixtures.js');
const { serveNext } = require('../../tools/serve-next.js');

async function makeLinkedPdf(title, extraLines = []) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([612, 792]);
  p1.drawText(title, { x: 60, y: 720, size: 18, font });
  p1.drawText('Watch the linked analysis video here', { x: 60, y: 660, size: 13, font });
  p1.drawText('Plain text YouTube: https://youtu.be/abcdefghijk.', { x: 60, y: 610, size: 12, font });
  p1.drawText('Reference article: https://example.org/ai-eval', { x: 60, y: 580, size: 12, font });
  for (let i = 0; i < extraLines.length; i++) p1.drawText(extraLines[i], { x: 60, y: 530 - i * 24, size: 11, font });

  // Embedded PDF Link annotation (YouTube) + an unsafe javascript: link that must be ignored
  const okAnnot = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [60, 652, 290, 676], Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://www.youtube.com/watch?v=dQw4w9WgXcQ') },
  }));
  const badAnnot = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [60, 500, 200, 520], Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('javascript:alert(1)') },
  }));
  p1.node.set(PDFName.of('Annots'), doc.context.obj([okAnnot, badAnnot]));

  const p2 = doc.addPage([612, 792]);
  p2.drawText(title + ' — Page 2', { x: 60, y: 720, size: 16, font });
  return Buffer.from(await doc.save());
}

let browser, srv, tmpZip;
before(async () => {
  srv = await serveNext(0);
  browser = await launch();
  const pdfA = await makeLinkedPdf('Aria Testwell — AI Video Review');
  const pdfB = await makeLinkedPdf('Bram Sample — Second Essay');
  const zip = zipOf({ 'Aria Testwell/Review.pdf': pdfA, 'Bram Sample/Review.pdf': pdfB });
  tmpZip = path.join(os.tmpdir(), 'gs-pdflinks-test.zip');
  fs.writeFileSync(tmpZip, zip);
});
after(async () => {
  try { fs.unlinkSync(tmpZip); } catch {}
  await browser.close();
  await srv.close();
});

test('PDF links (annotations & plain URLs), inline YouTube preview, right-click menu, and UX fixes', async () => {
  const errors = [];
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_NAME_NOT_RESOLVED|youtube\.com|youtu\.be/.test(m.text())) errors.push(m.text()); });
  await page.setViewport({ width: 1440, height: 900 });

  // Seed library so Home loads directly
  await page.goto(srv.url, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('gs.lib', JSON.stringify({ classes: [{ id: 'c1', name: 'Media Studies', names: [], units: [] }], loose: { id: '', units: [] } }));
    localStorage.setItem('gs.dataV', '1');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.goto(srv.url + '#/home', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[data-hbring-in="files"]', { timeout: 15000 });
  await (await page.$('input[data-hbring-in="files"]')).uploadFile(tmpZip);

  // Wait for first student's PDF & extracted links to appear
  await page.waitForSelector('.pg-link[data-pdflink]', { timeout: 30000 });
  await page.waitForSelector('[data-pdflinks-bar]', { timeout: 15000 });

  const hrefs = await page.$$eval('.pg-link[data-pdflink]', els => els.map(e => ({ href: e.getAttribute('href'), target: e.getAttribute('target'), rel: e.getAttribute('rel') })));
  const urls = hrefs.map(x => x.href);
  assert.ok(urls.includes('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'embedded PDF Link annotation extracted: ' + urls);
  assert.ok(urls.includes('https://youtu.be/abcdefghijk'), 'plain-text YouTube URL extracted: ' + urls);
  assert.ok(urls.includes('https://example.org/ai-eval'), 'plain-text web URL extracted: ' + urls);
  assert.ok(!urls.some(u => /^javascript:/i.test(u)), 'unsafe javascript: link rejected');
  for (const h of hrefs) {
    assert.equal(h.target, '_blank');
    assert.match(h.rel, /noopener/);
    assert.match(h.rel, /noreferrer/);
  }

  // Document link bar has YouTube "Play here" button -> opens inline video player & closes cleanly
  await page.waitForSelector('[data-pdflink-play="https://www.youtube.com/watch?v=dQw4w9WgXcQ"]');
  await page.click('[data-pdflink-play="https://www.youtube.com/watch?v=dQw4w9WgXcQ"]');
  await page.waitForSelector('[data-pdfplayer] iframe');
  const iframeSrc = await page.$eval('[data-pdfplayer] iframe', e => e.src);
  assert.match(iframeSrc, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ|youtube\.com\/embed\/dQw4w9WgXcQ/);
  await page.click('[data-pdfplayer-close]');
  assert.equal(await page.$('[data-pdfplayer]'), null, 'inline player closed');

  // Pointer-events: disabled in Pen mode (so drawing works), enabled when Ctrl held or in Select mode
  await page.waitForSelector('.mk-tools [data-tool="pen"]');
  await page.click('.mk-tools [data-tool="pen"]');
  assert.equal(await page.$eval('.pg-link', e => getComputedStyle(e).pointerEvents), 'none', 'pen mode does not intercept clicks');
  await page.keyboard.down('Control');
  assert.equal(await page.$eval('.pg-link', e => getComputedStyle(e).pointerEvents), 'auto', 'Ctrl+hover enables link clicks in Pen mode');
  await page.keyboard.up('Control');
  await page.click('.mk-tools [data-tool="select"]');
  assert.equal(await page.$eval('.pg-link', e => getComputedStyle(e).pointerEvents), 'auto', 'Select mode enables link clicks');

  // Right-click on a PDF link shows Open link & Copy link in context menu
  const box = await page.$eval('.pg-link[data-pdflink="https://www.youtube.com/watch?v=dQw4w9WgXcQ"]', e => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y, { button: 'right' });
  await page.waitForSelector('.mk-menu [data-act="openLink"]');
  await page.waitForSelector('.mk-menu [data-act="copyLink"]');
  await page.keyboard.press('Escape');

  // UX: filter menu closes on outside click
  await page.click('[data-lf-open]');
  await page.waitForSelector('.mk-lfmenu');
  await page.click('.mk-paper');
  assert.equal(await page.$('.mk-lfmenu'), null, 'filter menu closed on outside click');

  // UX: switching students resets .mk-paper scrollTop to 0 and clears inline player
  await page.evaluate(() => { document.querySelector('.mk-paper').scrollTop = 350; });
  assert.ok(await page.$eval('.mk-paper', e => e.scrollTop) > 100);
  await page.click('[data-st="1"]');
  await page.waitForFunction(() => window.__mark.state().cur === 1 && window.__mark.state().pages.length > 0 && window.__mark.state().pages[0].bmp, { timeout: 15000 });
  assert.equal(await page.$eval('.mk-paper', e => e.scrollTop), 0, 'paper scroll resets to top on student switch');

  // Switching back to student 0 hits LRU cache cleanly and keeps links
  await page.click('[data-st="0"]');
  await page.waitForFunction(() => window.__mark.state().cur === 0 && window.__mark.state().pages.length > 0 && window.__mark.state().pages[0].bmp, { timeout: 15000 });
  await page.waitForSelector('.pg-link[data-pdflink="https://www.youtube.com/watch?v=dQw4w9WgXcQ"]');

  assert.deepEqual(errors, [], 'no console or page errors: ' + errors.join('; '));
  await ctx.close();
});
