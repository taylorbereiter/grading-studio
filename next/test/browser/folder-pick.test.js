// "A folder…" under Bring in papers, on Home and on an assignment of a class's work, opens a folder picker: the hidden input's
// webkitdirectory must be true as a DOM property (Preact sets it as one, and an empty string there is false). Made-up classes only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant, appReady, classPage, idbRead } = require('../../../test/helpers/app.js');
const { makePaper } = require('../../../test/helpers/fixtures.js');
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

let browser, srv, paper;
before(async () => { srv = await serveSite(); browser = await launch(); paper = [...await makePaper()]; });
after(async () => { await browser.close(); await srv.close(); });

async function open(hash, sel, seed = gradingSeed()) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.evaluateOnNewDocument(STEADY); await p.setViewport({ width: 1440, height: 900 });
  await p.goto(srv.url + 'blank'); await plant(p, seed);
  if (hash) { await p.goto(srv.url + 'next/#/' + hash); await p.waitForSelector(sel, { timeout: 60000 }); }
  else { await p.goto(srv.url); await appReady(p); await classPage(p, 'c1'); await p.waitForSelector('[data-open-asg="i9"]'); }
  return { p, ctx, errors };
}
const picker = (p, sel) => p.$eval(sel, i => ({ dir: i.webkitdirectory, multiple: i.multiple, type: i.type }));

test('Home: Bring in papers > A folder… opens a folder picker (webkitdirectory is true)', async () => {
  const { p, ctx, errors } = await open('home', '[data-hbring-in="folder"]');
  assert.deepEqual(await picker(p, '[data-hbring-in="folder"]'), { dir: true, multiple: true, type: 'file' });
  assert.equal(await p.$eval('[data-hbring-in="files"]', i => i.webkitdirectory), false, 'the files picker stays a files picker');
  assert.deepEqual(errors, []); await ctx.close();
});

const card = '[data-bring-for="i9"]', again = '[data-again-for="i9"]', home = '[data-hbring]';
function withCard(names) {
  const seed = gradingSeed(), lib = JSON.parse(seed.ls['gs.lib']), c = lib.classes[0];
  c.names = names;
  c.units[0].items.push({ id: 'i9', name: 'Essay', classId: c.id, type: 'sum', due: '2026-10-27' });
  seed.ls['gs.lib'] = JSON.stringify(lib);
  return seed;
}
async function menu(p, button, label) {
  await p.click(button);
  await p.waitForFunction(s => [...document.querySelectorAll('.pop [role=menuitem]')].some(e => e.textContent.startsWith(s)), {}, label);
  await p.evaluate(s => [...document.querySelectorAll('.pop [role=menuitem]')].find(e => e.textContent.startsWith(s)).click(), label);
}
async function pick(p, paths, button = card, box = null) {
  const classic = button === 'classic';
  if (classic) {
    await p.click('[data-open-asg="i9"]');
    await p.waitForSelector('#dlgBox [data-dir]');
    await p.click('#dlgBox [data-dir]');
  } else await menu(p, button, button === again ? 'A newer copy, as a folder' : 'A folder');
  const sel = classic ? '#asgDirIn' : button === home ? '[data-hbring-in="folder"]' : '[data-bring="folder"]';
  await p.$eval(sel, (input, paths, bytes) => {
    const dt = new DataTransfer();
    for (const path of paths) {
      const file = new File([new Uint8Array(bytes)], path.split('/').pop(), { type: 'application/pdf' });
      Object.defineProperty(file, 'webkitRelativePath', { value: 'Folder/' + path });
      dt.items.add(file);
    }
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, paths, paper);
  if (box) await box();
  await p.waitForFunction(old => {
    if (!old) return window.__mark?.ready && window.__mark.read;
    const b = window.__gs.state().batch;
    return b && b.assignment?.batchId === b.id;
  }, { timeout: 60000 }, classic);
  return p.evaluate(old => {
    const b = (old ? window.__gs : window.__mark).state().batch;
    return { name: b.name, students: b.students.map(s => [s.key, s.files.map(f => f.path)]) };
  }, classic);
}
// Deliberately out of alphabetical order: a match fills its roster slot, keeping the original folder/file key.
const pair = ['Student Two', 'Student One'], papers = pair.map(n => n + '/essay.pdf');
const roster = [...pair, 'Echo Example', 'River Fixture', 'Blue Sample', '測試丁 Kite', 'Star Madeup', 'Moon Fiction'];
const labels = [...pair, '測試甲 Echo Example', 'River Fixture (測試乙)', 'Sample Ceshi Blue', '測試丁Kite', '80937 測試戊 Star Madeup Essay', '測試己Moon'];
for (const flat of [false, true]) {
  // Classic keeps each name as the folder or file has it, and leaves a gap for the one it can't match. The new app files everyone under
  // the roster's own names and asks about that one (mark/arrive.js).
  test('assignment picker: ' + (flat ? 'flat papers' : 'student folders') + ', classic and the new app', async t => {
    const keys = labels.map((n, i) => flat && i < 2 ? 'essay - ' + n : n);
    const paths = keys.map(n => n + (flat ? '.pdf' : '/essay.pdf'));
    const students = keys.map((n, i) => [n, [paths[i]]]);
    // A given name alone beside the Chinese name lacks the English surname. Classic leaves a gap; the new app asks, and here she says it's someone new.
    const last = labels.length - 1, filed = roster.slice(0, last).map((n, i) => [n, [n + '/' + (flat ? paths[i] : 'essay.pdf')]]);
    students.splice(-1, 0, ['Moon Fiction', []]);
    filed.push(['Moon Fiction', []], [labels[last], [labels[last] + '/' + (flat ? paths[last] : 'essay.pdf')]]);
    for (const classic of [true, false]) {
      const { p, ctx, errors } = await open(classic ? null : 'class/c1/work', card, withCard(roster));
      t.after(() => ctx.close());
      const got = await pick(p, paths, classic ? 'classic' : card, classic ? null : async () => {
        await p.waitForSelector('[data-arto]');
        assert.deepEqual(await p.$$eval('[data-arrive] > table select', l => l.map(s => s.value)), ['Moon Fiction'], 'only the unsure one is asked about, with the likely name picked');
        await p.select('[data-arrive] > table select', labels[last]); await p.click('[data-argo]');
      });
      assert.deepEqual(got, { name: 'Essay', students: classic ? students : filed }, classic ? 'classic' : 'new app');
      if (!classic && !flat) {
        if (await p.$('[data-repx]')) await p.click('[data-repx]');
        await p.click('[data-st="' + roster.length + '"]');
        await p.waitForFunction(i => window.__mark.state().cur === i && window.__mark.ready && document.querySelector('[data-pmore]'), {}, roster.length);
        await menu(p, '[data-pmore]', 'Student details');
        await p.waitForSelector('[data-stpick]');
        await p.select('[data-stpick]', 'Moon Fiction');
        await p.click('[data-stlink]');
        await p.waitForFunction(n => window.__mark.state().batch.students.length === n, {}, roster.length);
        assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage['gs.lib']).classes[0].info['Moon Fiction'].other), ['測試己Moon']);
      }
      assert.deepEqual(errors, []);
    }
  });
}

test('Home keeps the picked folder name as the download name without a card', async t => {
  const { p, ctx, errors } = await open('home', home, withCard(pair));
  t.after(() => ctx.close());
  // Home asks which of the class's assignments they are for; here, none yet
  const none = async () => { await p.waitForSelector('[data-arcard]'); await p.select('[data-arcard]', ''); await p.click('[data-argo]'); };
  assert.deepEqual(await pick(p, papers, home, none), { name: 'Folder', students: pair.map((n, i) => [n, [papers[i]]]) });
  assert.deepEqual(errors, []);
});

const workPage = async (p, sel) => {
  await p.goto(srv.url + 'blank');
  await p.goto(srv.url + 'next/#/class/c1/work');
  await p.waitForSelector(sel);
};
const kept = async (p, store, id) => {
  const { k, v } = await idbRead(p, 'grading-studio-keep', store);
  return v[k.indexOf(id)];
};
for (const forget of [false, true]) {
  test('repair an old folder import via ' + (forget ? 'Forget these papers' : 'A newer copy'), async t => {
    // No names on the class yet, so an extra wrapper recreates exactly the paths the buggy picker saved (with names, mark/arrive.js sorts them).
    const { p, ctx, errors } = await open('class/c1/work', card, withCard([]));
    t.after(() => ctx.close());
    const wrong = papers.map(path => 'Folder/' + path);
    const bad = await pick(p, wrong);
    assert.deepEqual(bad.students.filter(([, files]) => files.length), [['Folder', wrong.slice().sort()]]);
    if (await p.$('[data-repx]')) await p.click('[data-repx]');
    await p.waitForFunction(() => window.__mark.state().cur === 0 && window.__mark.ready);
    const old = await p.evaluate(() => {
      const b = window.__mark.state().batch, st = b.students[0];
      st.files[0].marks[0] = [{ t: 'stamp', k: 'sp', x: 420, y: 300, size: 16, color: '#D7263D' }];
      return b.id;
    });
    await p.waitForSelector('.mk-cmt:not([disabled])');
    await p.type('.mk-cmt', 'Test feedback');
    await p.evaluate(() => window.__mark.saved());
    const saved = (await kept(p, 'work', old)).s.Folder;
    assert.equal(saved.g.comment, 'Test feedback');
    assert.equal(saved.f[wrong.slice().sort()[0]][0].length, 1);
    await p.goto(srv.url + 'blank');
    await p.evaluate(names => { const l = JSON.parse(localStorage['gs.lib']); l.classes[0].names = names; localStorage['gs.lib'] = JSON.stringify(l); }, pair);
    await workPage(p, again);
    if (forget) {
      await menu(p, again, 'Forget these papers');
      await p.waitForSelector('[data-fgok]');
      await p.click('[data-fgok]');
      await p.waitForSelector(card);
    }
    // No carry prompt to answer. The wrong student's marks must never land on either paper.
    const repaired = await pick(p, papers, forget ? card : again);
    assert.deepEqual(repaired, { name: 'Essay', students: pair.map((n, i) => [n, [papers[i]]]) });
    const id = await p.evaluate(() => window.__mark.state().batch.id);
    assert.notEqual(id, old);
    assert.equal(await p.evaluate(() => window.__mark.state().batch.students.some(s => s.grade.comment || s.files.some(f => f.marks[0]?.length))), false);
    assert.deepEqual((await kept(p, 'work', old))?.s.Folder, forget ? undefined : saved);
    assert.equal(!!await kept(p, 'papers', old), !forget);
    await workPage(p, again);
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage['gs.lib']).classes[0].names), pair);
    assert.equal(await p.$eval('[data-wname="i9"]', a => a.hash), '#/mark/' + id);
    if (!forget) {
      assert.deepEqual(await pick(p, papers, again), repaired);
      assert.equal(await p.evaluate(() => window.__mark.state().batch.id), id, 'same folder reopens the corrected download');
    }
    await p.goto(srv.url + 'next/#/class/c1/grades');
    await p.waitForSelector('table.book tbody tr');
    assert.deepEqual(await p.$$eval('table.book tbody a.stu span:last-child', ns => ns.map(n => n.textContent)), pair);
    assert.deepEqual(errors, []);
  });
}

test("a class's work: an assignment's bring-in folder opens a folder picker (webkitdirectory is true)", async () => {
  const { p, ctx, errors } = await open('class/c1/work', '[data-bring="folder"]');
  assert.deepEqual(await picker(p, '[data-bring="folder"]'), { dir: true, multiple: true, type: 'file' });
  assert.equal(await p.$eval('[data-bring="files"]', i => i.webkitdirectory), false, 'the files picker stays a files picker');
  assert.deepEqual(errors, []); await ctx.close();
});
