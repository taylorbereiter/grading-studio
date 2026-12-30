// The Return tab's browser tests share this: the built app on a port of its own, a class of made-up students with their papers brought in
// and some of them marked, and ways to look at the files as they are drawn. Requiring it opens a browser for that test file.
const { before, after } = require('node:test');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { unzipSync } = require('fflate');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, idbRead, catchDownloads } = require('../../../test/helpers/app.js');
const { makePaper, makeDocx, zipOf } = require('../../../test/helpers/fixtures.js');
const { STEADY } = require('../../../test/helpers/steady.js');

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
let browser, srv, dir;
before(async () => { srv = await serveSite(); browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'return-')); });
after(async () => { await browser.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

// Zoe: a score and a comment, nothing on her paper. Aria: marks with names in them, a score and a comment. Dov: a Word paper only.
// Ria: a comment only. Omar: nothing said. Nora: on the roster, no paper.
const ROSTER = ['Zoe Zephyr', 'Aria Testwell', 'Dov Madeup', 'Ria Sample', 'Omar Khalid', 'Nora Blank'];
const WORDS = ['Zoe', 'Zephyr', 'Aria', 'Testwell', 'Dov', 'Madeup', 'Ria Sample', 'Omar', 'Khalid'];
let n = 0;
async function start({ files = {}, say = true, ls = {} } = {}) {
  const all = {
    'Zoe Zephyr/Essay.pdf': await makePaper({ title: 'Zoe Zephyr essay' }),
    'Aria Testwell/Essay.pdf': await makePaper({ title: 'Aria Testwell essay', pages: 2 }),
    'Dov Madeup/Essay.docx': makeDocx('Dov Madeup wrote this short essay in Word.'),
    'Ria Sample/Essay.pdf': await makePaper({ title: 'Ria Sample essay' }),
    'Omar Khalid/Essay.pdf': await makePaper({ title: 'Omar Khalid essay' }),
    ...files,
  };
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.evaluateOnNewDocument(STEADY); await p.setViewport({ width: 1440, height: 900 }); p.setDefaultTimeout(60000);
  const lib = { classes: [{ id: 'c1', name: 'Grade 9 English', names: ROSTER, units: [{ id: 'u1', name: 'Unit 1', items: [{ id: 'i9', name: 'Book review', classId: 'c1', type: 'sum', due: '2026-10-27' }] }] }], loose: { id: '', units: [] }, seed2627: true };
  await p.goto(srv.url + 'blank'); await plant(p, { ls: { 'gs.lib': JSON.stringify(lib), 'gs.dataV': '1', ...ls } });
  const d = path.join(dir, String(++n)), z = path.join(d, 'Book review.zip'); fs.mkdirSync(d); fs.writeFileSync(z, zipOf(all));
  await p.goto(srv.url + 'next/#/class/c1/work'); await p.waitForSelector('[data-bring-for="i9"]'); await p.click('[data-bring-for="i9"]');
  await p.waitForSelector('.pop [role="menuitem"]');
  const [ch] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]); await ch.accept([z]);
  await ready(p);
  const id = await p.evaluate(() => window.__mark.state().batch.id);
  if (say) {
    await p.evaluate(() => {
      const s = window.__mark.state(), S = k => s.batch.students.find(x => x.key === k), rub = (st, v) => { st.grade.rubric = s.setup.criteria.map(() => v); };
      rub(S('Zoe Zephyr'), 4); S('Zoe Zephyr').grade.comment = 'Wonderful work, Zoe.';
      const a = S('Aria Testwell'); rub(a, 3); a.grade.comment = 'Clear ideas, Aria. Zoe Zephyr can help you with commas.';
      a.files[0].marks[0] = [{ t: 'text', color: '#D7263D', x: 100, y: 560, size: 14, text: 'Nice start, Aria' }, { t: 'note', color: '#D7263D', ax: 300, ay: 200, text: 'Say more here, Aria.' }];
      rub(S('Dov Madeup'), 3); S('Ria Sample').grade.comment = 'Come and see me about this one.';
    });
    await save(p);
  }
  const dl = await catchDownloads(p);
  return { p, ctx, errors, id, dl, zip: z, url: srv.url, close: async () => { await dl.close(); await ctx.close(); } };
}
const ready = p => p.waitForFunction(() => /^#\/mark\//.test(location.hash) && window.__mark && window.__mark.ready && document.querySelector('.mk-cmt:not([disabled])'));
// typing in the comment box saves everything, as it does for her
async function save(p) { await p.waitForSelector('.mk-cmt:not([disabled])'); await p.click('.mk-cmt'); await p.keyboard.type(' '); await p.evaluate(() => window.__mark.saved()); }
const say = (p, k, v) => p.evaluate((k, v) => { const s = window.__mark.state(); s.batch.students.find(x => x.key === k).grade.rubric = v && s.setup.criteria.map(() => v); }, k, v);
async function ret(a) { await a.p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id) + '/return'; }, a.id); await a.p.waitForSelector('[data-go="zip"]'); await a.p.waitForSelector('[data-xoptssay]'); await a.p.waitForFunction(() => document.querySelector('#xCheck')); }
async function fresh(a, hash, sel) { await a.p.goto(srv.url + 'blank'); await a.p.goto(srv.url + 'next/#/' + hash); await a.p.waitForSelector(sel); }
// one student at a time, anchor papers and the assistant are under Other ways to use these papers, closed until asked for
const ways = p => p.$eval('[data-rtways]', e => { e.open = true; });
const text = (p, sel) => p.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim());
const opt = (p, label, on) => p.evaluate((label, on) => { document.querySelector('.xopts').open = true; const i = [...document.querySelectorAll('.mk-ret label.cb')].find(e => e.textContent.trim().startsWith(label)).querySelector('input'); if (i.checked !== on) i.click(); }, label, on);
const isOn = (p, label) => p.evaluate(label => [...document.querySelectorAll('.mk-ret label.cb')].find(e => e.textContent.trim().startsWith(label)).querySelector('input').checked, label);
const zipped = async a => unzipSync((await a.dl.next(() => a.p.click('[data-go="zip"]'))).bytes);
const row = async (p, name) => { await p.evaluate(name => [...document.querySelectorAll('.mk-row')].find(e => e.textContent.includes(name)).click(), name); };
// Each page as it is drawn: its size, and how much of the title's line (where the student typed their name) is black.
const drawn = (p, bytes) => p.evaluate(async b64 => {
  const lib = window.__mark.state().pdfjsLib, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const doc = await lib.getDocument({ data: u, isEvalSupported: false }).promise, out = [];
  for (let k = 1; k <= doc.numPages; k++) {
    const g = await doc.getPage(k), v = g.getViewport({ scale: 1 }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height;
    const x = c.getContext('2d', { willReadFrequently: true }); await g.render({ canvasContext: x, viewport: v }).promise;
    const d = x.getImageData(54, 54, 90, 18).data; let black = 0, ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 120) black++;
    const all = x.getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < all.length; i += 4) if (all[i] + all[i + 1] + all[i + 2] < 600) ink++;
    out.push({ w: c.width, black: black / (d.length / 4), ink, text: (await g.getTextContent()).items.map(i => i.str).join(' ') });
  }
  doc.destroy(); return out;
}, Buffer.from(bytes).toString('base64'));
// Every word the app itself draws from here on (the feedback page, margin comments and typed marks are drawn as pictures).
const listen = p => p.evaluate(() => {
  window.__drew = []; for (const C of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D].filter(Boolean)) for (const k of ['fillText', 'strokeText']) { const f = C.prototype[k]; C.prototype[k] = function (s, ...r) { if (this.canvas.isConnected !== true) window.__drew.push(String(s)); return f.call(this, s, ...r); }; }
});
// The same words with where each line went: the canvas it is on and that canvas's width, its place and size in points, and its direction.
const inked = p => p.evaluate(() => {
  window.__ink = []; const on = new Map(), f = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (s, x, y, ...r) {
    const m = this.getTransform(), c = this.canvas; if (!on.has(c)) on.set(c, on.size);
    window.__ink.push({ s: String(s), c: on.get(c), w: c.width / m.a, x, y, size: parseFloat(/([\d.]+)px/.exec(this.font)[1]), dir: this.direction, align: this.textAlign, wide: this.measureText(s).width }); return f.call(this, s, x, y, ...r);
  };
});
const ink = p => p.evaluate(() => window.__ink.splice(0));
const drew = p => p.evaluate(() => window.__drew.join(' ').replace(/\s+/g, ' '));
// back to the marking screen at one student
async function row0(a, name) { await a.p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, a.id); await ready(a.p); await row(a.p, name); await a.p.waitForFunction(n => { const s = window.__mark.state(); return s.batch.students[s.cur].key === n; }, {}, name); }

module.exports = { srv: () => srv, ROSTER, WORDS, start, ready, save, say, ret, ways, fresh, text, opt, isOn, zipped, row, row0, drawn, listen, drew, inked, ink };
