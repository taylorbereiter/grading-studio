// Dictation in the new app (stage 6, new in the design): a stand-in for the browser's speech recogniser hears "words said aloud", and
// the mic beside each long box puts them where the cursor is and the box saves them as typed words: the comment for the student on the
// marking screen, a to-do and a student's notes. npm run next:browser. Every student here is made up.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, appReady, openZip } = require('../../../test/helpers/app.js');
const { zipOf, makePaper, makeDocx } = require('../../../test/helpers/fixtures.js');
const { gradingSeed, STEADY } = require('../../../test/helpers/steady.js');

const ROOT = path.join(__dirname, '..', '..', '..');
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
before(async () => { srv = await serveSite(); browser = await launch({ args: ['--disable-gpu'] }); });
after(async () => { await browser.close(); await srv.close(); });

async function page(ctx, errors, width = 1440) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url || '')) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY);
  await p.setViewport({ width, height: 900 });
  return p;
}
// The stand-in: each start() hears one phrase, then stops, as the browser's own does when the teacher stops talking.
const FAKE_SPEECH = `window.webkitSpeechRecognition = window.SpeechRecognition = class { start() { setTimeout(() => { const r = [{ 0: { transcript: 'words said aloud' }, isFinal: true, length: 1 }]; this.onresult && this.onresult({ resultIndex: 0, results: r }); setTimeout(() => this.onend && this.onend(), 30); }, 60); } stop() { this.onend && this.onend(); } abort() { this.stop(); } };`;
const { plantPlan, LESSONS } = require('./planseed.js');
const { kit, until } = require('./e1kit.js');

test('dictation: the comment for the student, a to-do and a student\'s notes each take words said aloud, saved as typed words', async () => {
  const errors = [], ctx = await browser.createBrowserContext();
  const m = await page(ctx, errors);
  await m.goto(srv.url + 'blank'); await plant(m, gradingSeed());
  await m.goto(srv.url); await appReady(m);
  await openZip(m, await zipOf({ 'Aria Testwell/Essay.pdf': await makePaper({ title: 'My summer essay' }), 'Bram Sample/Essay.pdf': await makePaper({ title: 'A day at the lake' }) }));
  const id = await m.evaluate(() => window.__gs.state().batch.id); await m.close();

  const p = await page(ctx, errors); await p.evaluateOnNewDocument(FAKE_SPEECH);
  await p.goto(srv.url + 'next/#/mark/' + id);
  await p.waitForSelector('.mk-cbox .mic', { timeout: 60000 });
  await p.click('.mk-cmt'); await p.keyboard.type('Good start.');
  await p.click('.mk-cbox .mic');
  await p.waitForFunction(() => document.querySelector('.mk-cmt').value === 'Good start. Words said aloud.', { timeout: 10000 });
  await p.waitForFunction(() => window.__mark.state().batch.students.some(s => (s.grade.comment || '') === 'Good start. Words said aloud.'), { timeout: 10000, polling: 100 });

  await p.goto(srv.url + 'next/#/todo');
  await p.waitForSelector('[data-td-adder] .mic', { timeout: 30000 });
  await p.click('[data-td-adder] .mic');
  await p.waitForFunction(() => [...document.querySelectorAll('[data-td-adder] input, [data-td-adder] textarea')].some(e => e.value.includes('Words said aloud.')), { timeout: 10000 });

  await p.goto(srv.url + 'next/#/class/c1/people/1');
  await p.waitForSelector('[data-stu-note]', { timeout: 30000 });
  await p.locator('.sp-sec .sp-h .mic').click();
  await p.waitForFunction(() => document.querySelector('[data-stu-note]').value === 'Words said aloud.', { timeout: 10000 });
  await p.waitForFunction(() => { const c = JSON.parse(localStorage.getItem('gs.lib')).classes[0]; return Object.values(c.info || {}).some(i => i && i.note === 'Words said aloud.'); }, { timeout: 10000, polling: 100 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('one Library undo restores a student note after separate saves', async t => {
  const p = await paper(t);
  await p.goto(srv.url + 'next/#/class/c1/people/1');
  await p.waitForSelector('[data-stu-note]');
  const saved = v => p.waitForFunction(w => Object.values(JSON.parse(localStorage.getItem('gs.lib')).classes[0].info || {}).some(i => i?.note === w), {}, v);
  await p.type('[data-stu-note]', 'Original.');
  await saved('Original.');
  await openMic(p, '.sp-sec .sp-h .mic');
  await p.evaluate(() => rec.say('compare'));
  await saved('Original. Compare');
  await p.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 5000;
    rec.say('the examples');
    rec.onend();
  });
  await saved('Original. Compare the examples.');
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  await saved('Original.');
});

function controlled() {
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { window.rec = this; this.finals = []; }
    say(transcript, isFinal = true) {
      const next = { 0: { transcript }, isFinal, length: 1 };
      this.onresult({ resultIndex: this.finals.length, results: [...this.finals, next] });
      if (isFinal) this.finals.push(next);
    }
    stop() { this.onend(); }
    abort() { this.onend(); }
  };
}
async function openMic(p, selector, touch = false) {
  await p.evaluate(() => { window.rec = null; });
  await p.waitForSelector(selector, { visible: true });
  if (touch) await p.tap(selector); else await p.click(selector);
  await p.waitForFunction(() => !!window.rec, { timeout: 5000 });
}
async function paper(t) {
  const errors = [], ctx = await browser.createBrowserContext();
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  const p = await page(ctx, errors);
  await p.goto(srv.url + 'blank'); await plant(p, gradingSeed());
  await p.goto(srv.url); await appReady(p);
  await openZip(p, zipOf({ 'Aria Testwell/Essay.pdf': await makePaper(), 'Dov Madeup/Essay.docx': makeDocx('A short essay.') }));
  const id = await p.evaluate(async () => { await window.__gs.saveNow(); return window.__gs.state().batch.id; });
  await p.evaluateOnNewDocument(controlled);
  await p.goto(srv.url + 'next/#/mark/' + encodeURIComponent(id));
  await p.waitForFunction(() => window.__mark?.ready && document.querySelector('.mk-cbox .mic'), { timeout: 60000 });
  if (await p.$('[data-repx]')) await p.click('[data-repx]');
  p.setDefaultTimeout(8000);
  return p;
}
const overall = '.mk-cbox .mic';
const comment = p => p.$eval('.mk-cmt', e => e.value);
const steps = p => p.evaluate(() => window.__mark.state().undoStack.length);

test('two final phrases are one overall comment undo, and the typing before them is another', async t => {
  const p = await paper(t), n = await steps(p);
  await p.type('.mk-cmt', 'Good start.');
  assert.equal(await steps(p), n + 1, 'one step for one visit to the box');
  await openMic(p, overall);
  await p.evaluate(() => { rec.say('i see progress comma'); rec.say(' keep going'); rec.onend(); });
  assert.equal(await steps(p), n + 2, 'one app-level undo snapshot for both phrases');
  await p.waitForSelector('.mk-cbox [aria-pressed="false"][aria-label="Dictate"]');
  assert.equal(await p.$('.dictation-preview'), null);
  assert.equal(await comment(p), 'Good start. I see progress, keep going.');
  await p.evaluate(() => window.__mark.saved());
  await p.click('[data-undo]');
  await p.waitForFunction(() => document.querySelector('.mk-cmt').value === 'Good start.');
  await p.evaluate(() => window.__mark.saved());
  await p.reload();
  await p.waitForFunction(() => document.querySelector('.mk-cmt')?.value === 'Good start.');
  await openMic(p, overall);
  await p.evaluate(() => { rec.say('check the evidence'); rec.onend(); });
  assert.equal(await comment(p), 'Good start. Check the evidence.', 'never focused after reload');
});

test('stored caret, selection, simultaneous edits, and keyboard dictation', async t => {
  const p = await paper(t);
  await p.type('.mk-cmt', 'A fine point.');
  await p.$eval('.mk-cmt', e => { e.setSelectionRange(2, 6); e.blur(); });
  await openMic(p, overall);
  await p.evaluate(() => { rec.say('strong'); });
  await p.click(overall);
  assert.equal(await comment(p), 'A strong point.');
  assert.equal(await p.$eval('.mk-cmt', e => e.selectionStart), 8);
  await openMic(p, overall);
  await p.evaluate(() => rec.say('tempt', false));
  assert.equal(await p.$eval('.mk-cbox .dictation-preview', e => e.textContent), 'tempt');
  assert.equal(await comment(p), 'A strong point.');
  await p.click('.mk-cmt'); await p.keyboard.press('End'); await p.keyboard.type(' Keep this.');
  await p.evaluate(() => { rec.say('supporting'); rec.onend(); });
  assert.equal(await comment(p), 'A strong supporting point. Keep this.');
  await p.$eval('.mk-cmt', e => {
    e.value = 'My  exact words, already set!'; e.setSelectionRange(5, 5);
    e.dispatchEvent(new InputEvent('input', { inputType: 'insertFromDictation', bubbles: true }));
  });
  assert.equal(await comment(p), 'My  exact words, already set!');
  assert.equal(await p.$eval('.mk-cmt', e => e.selectionStart), 5);
});

test('a pause waits for the next final before deciding whether to end a sentence', async t => {
  const p = await paper(t);
  await openMic(p, overall);
  await p.evaluate(() => { rec.say('your claim is clear'); rec.onspeechend(); });
  await new Promise(resolve => setTimeout(resolve, 1900));
  assert.equal(await comment(p), 'Your claim is clear');
  await p.evaluate(() => { rec.onspeechstart(); rec.say('because you used evidence'); rec.onspeechend(); });
  await new Promise(resolve => setTimeout(resolve, 1900));
  await p.evaluate(() => { rec.onspeechstart(); rec.say('now explain the graph'); rec.onend(); });
  assert.equal(await comment(p), 'Your claim is clear because you used evidence. Now explain the graph.');
});

test('a saved comment inserted between phrases is kept', async t => {
  const p = await paper(t);
  await p.evaluate(() => {
    localStorage.setItem('gs.bank', JSON.stringify(['Look again.']));
    dispatchEvent(new StorageEvent('storage', { key: 'gs.bank' }));
  });
  await p.waitForSelector('[data-cbank]');
  await openMic(p, overall);
  await p.evaluate(() => rec.say('good work full stop'));
  await p.click('[data-cbank]');
  await p.waitForFunction(() => document.querySelector('.mk-cmt').value === 'Good work. Look again.');
  await p.evaluate(() => { rec.say('compare both'); rec.onend(); });
  assert.equal(await comment(p), 'Good work. Look again. Compare both.');
});

test('margin and Word comments commit the same formatted text through Done', async t => {
  const p = await paper(t);
  await p.waitForFunction(() => window.__mark.state().pages[0]?.s > 0);
  await p.keyboard.press('c');
  const [x, y] = await p.evaluate(() => {
    const pg = window.__mark.state().pages[0];
    pg.canvas.scrollIntoView({ block: 'center' });
    const r = pg.canvas.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
  await p.mouse.click(x, y);
  const use = async s => {
    const position = () => p.$eval(s, e => [e.offsetHeight, e.querySelector('textarea').offsetTop, e.querySelector('[data-a="ok"]').offsetTop]);
    const initial = await position();
    await openMic(p, s + ' .mic');
    await p.evaluate(() => rec.say('a long interim phrase to check the position of the controls', false));
    assert.deepEqual(await position(), initial, 'tentative words leave Done and the line being edited in place');
    await p.evaluate(() => { rec.say('why question mark show me'); rec.onend(); });
    assert.equal(await p.$eval(s + ' textarea', e => e.value), 'Why? Show me.');
    await p.click(s + ' [data-a="ok"]');
  };
  await use('.mk-paper .pop');
  assert.ok(await p.evaluate(() => window.__mark.state().pages[0].marks().some(m => m.text === 'Why? Show me.')));
  const i = await p.evaluate(() => window.__mark.state().batch.students.findIndex(s => s.key === 'Dov Madeup'));
  assert.ok(i >= 0);
  await p.locator('[data-st="' + i + '"]').click();
  await p.waitForFunction(i => window.__mark.state().cur === i, {}, i);
  await p.waitForSelector('.docx [data-ri]');
  await p.evaluate(() => {
    const span = [...document.querySelectorAll('.docx [data-ri]')].find(s => s.textContent.includes('short'));
    const r = document.createRange(), node = span.firstChild, k = node.textContent.indexOf('short');
    r.setStart(node, k); r.setEnd(node, k + 5);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await p.click('.docx [data-wnote]');
  await use('.wdoc .pop');
  await p.waitForSelector('.wnote');
  assert.match(await p.$eval('.wnote', e => e.textContent), /Why\? Show me\./);
  await p.evaluate(() => window.__mark.saved());
});

test('a box language overrides the interface, with only an already available local pack', async t => {
  const p = await paper(t);
  await p.evaluate(() => {
    const C = window.SpeechRecognition;
    Object.assign(C.prototype, { processLocally: false, quality: 'command', unspokenPunctuation: false });
    window.checked = []; window.downloads = 0;
    C.available = opts => { checked.push(opts); return opts.quality ? 'unavailable' : 'available'; };
    C.install = () => { downloads++; };
    document.querySelector('.mk-cmt').lang = 'fr-FR';
  });
  await openMic(p, overall);
  const opts = await p.evaluate(() => {
    rec.say('bravo! pourquoi?'); rec.onend();
    return [rec.lang, rec.processLocally, rec.unspokenPunctuation, rec.quality, checked, downloads];
  });
  assert.deepEqual(opts, ['fr-FR', true, true, 'command', [
    { langs: ['fr-FR'], processLocally: true, quality: 'dictation' },
    { langs: ['fr-FR'], processLocally: true }
  ], 0]);
  assert.equal(await comment(p), 'Bravo\u00a0! Pourquoi\u00a0?');
});

test('a to-do with the native selection active can undo dictated text through the browser', async t => {
  const p = await paper(t);
  await p.goto(srv.url + 'next/#/todo');
  await p.waitForSelector('[data-td-new]');
  await p.type('[data-td-new]', 'Prepare.');
  await openMic(p, '[data-td-adder] .mic');
  await p.click('[data-td-new]');
  await p.keyboard.press('End');
  await p.evaluate(() => { rec.say('add dates full stop'); rec.onend(); });
  assert.equal(await p.$eval('[data-td-new]', e => e.value), 'Prepare. Add dates.');
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  assert.equal(await p.$eval('[data-td-new]', e => e.value), 'Prepare.');
});

test('a failed start and an error followed by end each give just one keyboard fallback', async t => {
  const p = await paper(t);
  await openMic(p, overall);
  await p.evaluate(() => { rec.onerror({ error: 'not-allowed' }); rec.onend(); });
  await p.waitForSelector('.mk-cbox .mic[aria-pressed="false"]');
  const notices = () => p.$$eval('.toast', a => a.filter(e => e.textContent.includes('microphone on your keyboard')).length);
  assert.equal(await notices(), 1);
  await p.evaluate(() => { window.SpeechRecognition.prototype.start = () => { throw Error(); }; });
  await p.click(overall);
  await p.waitForSelector('.mk-cbox .mic[aria-pressed="false"]');
  assert.equal(await notices(), 2);
});

async function reach(p, mic, ta) {
  const good = await p.evaluate((s, t) => {
    const b = document.querySelector(s), el = document.querySelector(t), r = b.getBoundingClientRect(), a = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const clear = r.left >= a.right - parseFloat(style.paddingRight) || r.top >= a.bottom - parseFloat(style.paddingBottom);
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && clear &&
      b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  }, mic, ta);
  assert.ok(good, mic + ' visible, hit-testable and clear of the text');
}

for (const [width, height] of [[382, 580], [669, 867]]) {
  test('touch dictation stays clear of overall comments and saved lesson notes at ' + width + 'x' + height, async t => {
    const p = await paper(t);
    await p.setViewport({ width, height, isMobile: true, hasTouch: true });
    await p.waitForSelector(overall);
    await p.$eval(overall, b => b.scrollIntoView({ block: 'center' }));
    await reach(p, overall, '.mk-cmt');
    const heightBefore = await p.$eval('.mk-cmt', e => e.offsetHeight);
    await openMic(p, overall, true);
    await p.evaluate(() => rec.say('good start', false));
    assert.equal(await p.$eval('.mk-cmt', e => e.offsetHeight), heightBefore);
    await reach(p, overall, '.mk-cmt');
    assert.ok(await p.$eval('.mk-cbox .dictation-preview', e => {
      const a = e.getBoundingClientRect(), b = e.parentElement.querySelector('textarea').getBoundingClientRect();
      return a.width > 0 && a.height > 0 && a.top >= b.bottom - 44 && a.bottom <= b.bottom && a.left >= b.left && a.right < b.right - 44;
    }), 'interim words in the editor padding');
    await p.evaluate(() => { rec.say('good start'); rec.onend(); });
    assert.equal(await comment(p), 'Good start.');
    const k = kit(); k.srv = srv;
    await p.goto(srv.url + 'blank'); await plantPlan(p, { lessons: LESSONS });
    await k.edit(p, 'L3');
    const mic = '.ed-notes .mic';
    await p.$eval(mic, b => b.scrollIntoView({ block: 'center' }));
    await reach(p, mic, '.ed-notes textarea');
    const notesHeight = await p.$eval('.ed-notes textarea', e => e.offsetHeight);
    await openMic(p, mic, true);
    await p.evaluate(() => rec.say('the next words are provisional and should stay inside the editor', false));
    assert.equal(await p.$eval('.ed-notes textarea', e => e.offsetHeight), notesHeight);
    await reach(p, mic, '.ed-notes textarea');
    await p.evaluate(() => { rec.say('discuss the example'); rec.onend(); });
    assert.ok(await until(async () => (await k.lessonInDb(p, 'L3'))?.slides[0].notes === 'Discuss the example.'));
  });
}

test('unfocused slide text saves spoken paragraph breaks and undoes the session as one edit', async t => {
  const p = await paper(t), k = kit(); k.srv = srv;
  const lessons = structuredClone(LESSONS);
  lessons.find(l => l.id === 'L3').slides[2].body = 'First idea.';
  await p.goto(srv.url + 'blank'); await plantPlan(p, { lessons });
  await k.edit(p, 'L3', 2);
  await openMic(p, 'main .rtfield:has([data-box="body"]) .mic');
  await p.evaluate(() => { rec.say('show the data new paragraph discuss'); rec.say('the trend'); rec.onend(); });
  const body = async () => (await k.lessonInDb(p, 'L3'))?.slides[2].body;
  assert.ok(await until(async () => await body() === 'First idea. Show the data.\n\nDiscuss the trend.'), await body());
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
  assert.ok(await until(async () => await body() === 'First idea.'), await body());
});

for (const exit of ['next student', 'close editor', 'route change', 'pagehide']) {
  test('confirmed phrases survive ' + exit + ' while still listening', async t => {
    const p = await paper(t);
    const [id, key] = await p.evaluate(() => { const s = window.__mark.state(); return [s.batch.id, s.batch.students[s.cur].key]; });
    await openMic(p, overall);
    await p.evaluate(() => rec.say('check the source'));
    assert.equal(await comment(p), 'Check the source');
    await p.waitForFunction((id, key) => JSON.parse(localStorage.getItem(id))?.s[key]?.g.comment === 'Check the source', { timeout: 8000 }, id, key);
    await p.evaluate(() => { rec.say(' and add a date'); rec.say('tentative only', false); });
    assert.equal(await comment(p), 'Check the source and add a date');
    assert.equal(await p.$eval('.dictation-preview', e => e.textContent), 'tentative only');
    if (exit === 'next student') {
      await p.click('[data-next-plain]');
      await p.waitForFunction(() => window.__mark.state().cur === 1);
    } else if (exit === 'close editor') {
      await p.keyboard.press(']');
      await p.waitForSelector('.mk-cmt', { hidden: true, timeout: 4000 });
    } else if (exit === 'route change') {
      await p.evaluate(() => { location.hash = '#/todo'; });
      await p.waitForSelector('[data-td-adder]');
    } else await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await p.waitForFunction((id, key) => /^Check the source and add a date\.?$/.test(JSON.parse(localStorage.getItem(id))?.s[key]?.g.comment), { timeout: 8000 }, id, key);
    await p.evaluate(() => { rec.say('late result'); rec.onend(); });
    if (exit === 'next student') assert.equal(await comment(p), '');
    assert.equal(await p.$('.dictation-preview'), null);
  });
}

test('rich-text notes keep one step for a long dictation', async t => {
  const p = await paper(t);
  await p.waitForSelector('[data-pmore]'); await p.click('[data-pmore]');
  await p.waitForSelector('[role^="menuitem"]');
  await kit().item(p, 'Typed notes');
  await p.waitForSelector('.mk-tn .tned');
  const mic = '.mk-tnmic .mic', box = '.mk-tn .tned', n = await steps(p);
  await openMic(p, mic);
  await p.evaluate(() => {
    rec.say('first thought');
    const now = Date.now;
    Date.now = () => now() + 5000;
    rec.say(' and another');
    rec.onend();
  });
  assert.equal(await p.$eval(box, e => e.textContent.trim()), 'First thought and another.');
  assert.equal(await steps(p), n + 1);
  await p.click('[data-undo]');
  await p.waitForFunction(s => !document.querySelector(s)?.textContent.trim(), {}, box);
});
