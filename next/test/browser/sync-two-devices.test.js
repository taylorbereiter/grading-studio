// What a teacher marking on a laptop and a phone can count on (whole/drive.js, whole/live-work.js, app/mark/live.js): a request Google
// never answers doesn't stop the sync, one disagreement holds back one student, a setting changed on one device doesn't stop the marks,
// a caret left in a box keeps nothing out, and the marking screen says so when the sync has stopped. Every student here is made up.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const T = require('./two-devices');
const { until, device, pair, onDrive, pause, keys, paths } = T;
T.start();

test('a request that is never answered is given up on coming back, and the scores given meanwhile go up', { timeout: 60000 }, async t => {
  const D = T.fakeDrive(), a = await device(t, D);
  await until(() => D.file()?.files?.[T.id], 'the first sync is done');
  let stuck = 0;
  D.intercept = () => { if (!D.hang) return; stuck++; return new Promise(() => {}); };   // the phone went to sleep mid-request
  D.hang = true;
  await until(() => stuck, 'a request is out');
  await T.hide(a, true);
  D.hang = false;
  await pause(8000);   // longer than anything normally takes, and well inside a request's own limit
  await T.hide(a, false);
  await T.score(a, 3);
  await until(() => onDrive(D)?.g.rubric[0] === 3, 'the score reached Drive', 6000);
});

test('Sync now gets past a request that is never answered, and one nobody comes back for ends by itself', { timeout: 90000 }, async t => {
  const D = T.fakeDrive(), a = await device(t, D);
  await until(() => D.file()?.files?.[T.id], 'the first sync is done');
  let stuck = 0;
  D.intercept = call => { if (call.op !== 'read' || !D.hang) return; stuck++; return new Promise(() => {}); };
  await a.evaluate(() => { location.hash = '#/settings/saving'; });
  await a.waitForSelector('[data-svsync]:not([disabled])');
  D.hang = true;
  await a.click('[data-svsync]');
  await until(() => stuck, 'the sync is waiting for the file');
  D.hang = false;
  await pause(7500);
  await a.evaluate(() => localStorage.removeItem('gs.syncAt'));
  await a.waitForSelector('[data-svsync]:not([disabled])', { timeout: 3000 });
  await a.click('[data-svsync]');
  await a.waitForFunction(() => localStorage.getItem('gs.syncAt'), { timeout: 5000 });
  // nobody presses anything
  D.hang = true;
  const n = stuck;
  await a.evaluate(() => { localStorage.removeItem('gs.syncAt'); window.dispatchEvent(new Event('focus')); });
  await until(() => stuck > n, 'another request is out');
  D.hang = false;
  await a.waitForFunction(() => localStorage.getItem('gs.syncAt'), { timeout: 40000 });
});

test('one student scored differently on two devices waits for an answer, and every other student goes on crossing', { timeout: 90000 }, async t => {
  const { a, b, D } = await pair(t);
  for (const p of [a, b]) await T.observe(p);
  await Promise.all([T.score(a, 3), T.score(b, 1)]);
  await until(async () => await T.asks(a) || await T.asks(b), 'the two scores are a question');
  // the one whose score went up first has nothing to ask
  const [mine, other] = await T.asks(b) ? [b, a] : [a, b], here = mine === b ? 1 : 3, there = 4 - here;
  assert.deepEqual([(await T.grade(mine))[0], (await T.grade(other))[0], onDrive(D).g.rubric[0]], [here, there, there], 'each device keeps what was pressed on it');
  // she marks on, on both
  await T.pick(mine, 1); await T.score(mine, 4); await T.comment(mine, 'Clear example');
  await T.pick(other, 2); await T.score(other, 2);
  await until(async () => (await T.grade(other, 1)).join() === '4,,Clear example', 'the next student crossed from the device with the question');
  await until(async () => (await T.grade(mine, 2))[0] === 2, 'and another came to it');
  await T.score(other, 1, 1);
  await until(async () => (await T.grade(mine, 2))[1] === 1, 'and more');
  assert.deepEqual([(await T.grade(mine))[0], (await T.grade(other))[0], onDrive(D).g.rubric[0]], [here, there, there], 'the question is still open, with both scores');
  const stored = (await T.stored(mine)).s[keys[0]];
  assert.equal(stored.g.rubric[0], here);
  // the screen names the student and settles it
  await mine.waitForSelector('.sync-chip[data-synct=choose] button', { timeout: 8000 });
  assert.match((await T.chip(mine))[1], /Alpha Fixture/);
  assert.equal(await T.chip(other), null);
  await mine.click('.sync-chip button');
  await mine.waitForSelector('.cf-row');
  assert.equal(await mine.$$eval('.cf-row', x => x.length), 1);
  assert.match(await mine.$eval('.cf-row', x => x.textContent), /Alpha Fixture/);
  assert.equal((await T.stored(mine)).s[keys[0]].g.rubric[0], here, 'and opening it chooses nothing');
  await mine.click('.cf-row input[value=a]');
  await mine.click('[data-cfok]');
  await until(() => onDrive(D).g.rubric[0] === here, 'the chosen score went up');
  await until(async () => (await T.grade(other))[0] === here, 'and reached the other device');
  await until(async () => !await T.asks(mine) && await T.state(mine) !== 'not', 'nothing is left to ask');
  await until(async () => !await T.chip(mine), 'the screen is quiet again');
  assert.deepEqual([onDrive(D, 1).g.rubric[0], onDrive(D, 2).g.rubric.slice(0, 2)], [4, [2, 1]]);
});

test('the rubric itself changed on both devices holds that assignment, and its scores never go up under rows they weren’t given on', { timeout: 90000 }, async t => {
  const { a, b, D } = await pair(t);
  await T.observe(b);
  const name = (p, v) => p.evaluate(v => { const s = __mark.state(); s.setup.criteria[0] = v; s.saveSoon(); }, v), rows = () => D.file().work[T.id].setup.criteria[0];
  await b.setOfflineMode(true);
  await name(a, 'Reading'); await T.pick(a, 2); await T.score(a, 1);
  await until(() => onDrive(D, 2)?.g.rubric[0] === 1 && rows() === 'Reading', 'the laptop’s rubric is in Drive');
  await name(b, 'Writing'); await T.pick(b, 1); await T.score(b, 3);
  await b.evaluate(() => __mark.saved());
  await b.setOfflineMode(false);
  await until(() => T.asks(b), 'the two rubrics are a question');
  await pause(3000);
  assert.deepEqual([rows(), onDrive(D, 1) ?? null, onDrive(D, 2).g.rubric[0]], ['Reading', null, 1], 'Drive keeps the laptop’s, whole');
  const mine = await T.stored(b);
  assert.deepEqual([mine.setup.criteria[0], mine.s[keys[1]].g.rubric[0]], ['Writing', 3], 'and the phone its own');
  await b.waitForSelector('.sync-chip[data-synct=choose] button', { timeout: 8000 });
  await b.click('.sync-chip button'); await b.waitForSelector('.cf-row input[value=b]');
  await b.click('.cf-row input[value=b]'); await b.click('[data-cfok]');
  // the open paper takes another rubric only by being closed
  await b.waitForSelector('.sync-chip[data-synct=close] button', { timeout: 12000 });
  await b.click('.sync-chip button');
  await until(() => onDrive(D, 1)?.g.rubric[0] === 3, 'the phone’s score went up');
  assert.deepEqual([rows(), onDrive(D, 2).g.rubric[0]], ['Reading', 1]);
  await until(async () => (await T.grade(a, 1))[0] === 3, 'and reached the laptop');
  await T.go(b);
  assert.deepEqual([(await T.grade(b, 1))[0], (await T.grade(b, 2))[0]], [3, 1]);
});

test('the rubric changed on one device while the other scored: the question stays until it is answered, with every score as it was given', { timeout: 90000 }, async t => {
  const { a, b, D } = await pair(t);
  for (const p of [a, b]) await T.observe(p);
  const home = async p => { await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForSelector('.hello'); };
  const names = l => a.evaluate(l => { const s = __mark.state(); s.setup.criteria.splice(0, 99, ...l); s.saveSoon(); }, l), rows = () => D.file().work[T.id].setup.criteria.join();
  await home(b);
  await names(['Ideas', 'Evidence', 'Style']);
  await until(() => rows() === 'Ideas,Evidence,Style', 'the rubric is in Drive');
  await T.sync(b); await until(async () => (await T.stored(b)).setup.criteria.join() === 'Ideas,Evidence,Style', 'and on the phone');
  await T.go(b);
  await b.setOfflineMode(true);
  for (const [row, v] of [4, 1, 3].entries()) await T.score(b, v, row);
  await b.evaluate(() => __mark.saved());
  await home(b);
  await names(['Ideas', 'Sources', 'Grammar', 'Style']);
  await until(() => rows() === 'Ideas,Sources,Grammar,Style', 'the laptop’s new rubric is in Drive');
  await b.setOfflineMode(false);
  const same = async say => { const w = await T.stored(b); assert.deepEqual([w.setup.criteria.join(), w.s[keys[0]].g.rubric.slice(0, 3).join()], ['Ideas,Evidence,Style', '4,1,3'], say); };
  await until(async () => { await T.sync(b); return T.asks(b); }, 'the phone asks');
  await same('nothing moved while it asks');
  for (let i = 0; i < 2; i++) { await T.sync(b); assert.ok(await T.asks(b), 'the question is still there'); await same('and so is every score'); }
  assert.equal(onDrive(D)?.g?.rubric?.[0] ?? null, null, 'and none has gone up under other rows');
});

test('words added to a text box and taken out again, with a save in between, are not left in the saved copy', { timeout: 60000 }, async t => {
  const D = T.fakeDrive(), a = await device(t, D);
  const box = async () => { const [x, y] = await a.evaluate(() => { const r = __mark.state().pages[0].canvas.getBoundingClientRect(); return [r.left + 96, r.top + 206]; }); await a.click('.mk-tools [data-tool="text"]'); await a.mouse.click(x, y); await a.waitForFunction(() => __mark.state().activeEditor); };
  const text = () => onDrive(D)?.f?.[paths[0]]?.[0]?.map(m => m.text).join('|');
  await box(); await a.keyboard.type('Why this one'); await a.keyboard.press('Escape');
  await until(() => text() === 'Why this one', 'the box is saved');
  await box(); await a.keyboard.press('End'); await a.keyboard.type(' xyz');
  await T.hide(a, true); await a.evaluate(() => __mark.saved()); await T.hide(a, false);
  await until(() => text() === 'Why this one xyz', 'the words in the open box are kept');
  for (let i = 0; i < 4; i++) await a.keyboard.press('Backspace');
  await a.keyboard.press('Escape');
  await until(() => text() === 'Why this one', 'and what she took out is out of the saved copy');
});

test('two rows of one rubric, one scored on each device at the same moment, both stay', { timeout: 60000 }, async t => {
  const { a, b, D } = await pair(t);
  for (const p of [a, b]) await T.observe(p);
  await Promise.all([T.score(a, 3, 0), T.score(b, 2, 1)]);
  await until(async () => (await T.grade(a)).slice(0, 2).join() === '3,2' && (await T.grade(b)).slice(0, 2).join() === '3,2', 'both rows on both screens');
  await until(() => onDrive(D).g.rubric.slice(0, 2).join() === '3,2', 'and in Drive');
  assert.deepEqual([await T.asks(a), await T.asks(b)], [0, 0]);
});

test('names hidden, lighting and marked as returned come to a paper that is open, and the scores go on crossing', { timeout: 110000 }, async t => {
  const { a, b, D } = await pair(t);
  await T.observe(b);
  const work = () => D.file().work[T.id], onPhone = k => b.evaluate(k => __mark.state().batch[k] ?? null, k);
  await a.click('[data-anonsw]');
  await a.waitForSelector('dialog[open] [data-hnstart]'); await a.click('dialog[open] [data-hnstart]');
  await a.waitForFunction(() => __mark.ready && __mark.state().batch.anon?.on);
  await until(async () => (await onPhone('anon'))?.on, 'names are hidden on the phone too');
  assert.deepEqual(await onPhone('anon'), await a.evaluate(() => __mark.state().batch.anon), 'in the same order');
  assert.equal(await b.evaluate(() => /Alpha|Beta|Gamma/.test(document.querySelector('.markscreen').innerText)), false);
  await b.waitForFunction(() => { const pg = __mark.state().pages[0]; return pg.covers && pg.bmp; });   // drawn again, with what covers a name
  // scores cross both ways, with the phone's paper never closed
  await T.pick(b, 1); await T.score(b, 3);
  await until(async () => (await T.grade(a, 1))[0] === 3, 'the phone’s score on the laptop');
  await T.pick(a, 2); await T.score(a, 4);
  await until(async () => (await T.grade(b, 2))[0] === 4, 'the laptop’s score on the phone');
  assert.equal(work().anon.on, true, 'a save on the phone didn’t show the names again');
  // the lighting
  await a.evaluate(() => [...document.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === 'Lighting').click());
  await a.waitForSelector('.mk-light input[type=range]');
  await a.evaluate(() => { const i = document.querySelector('.mk-light input[type=range]'); i.value = +i.max * .8; for (const e of ['input', 'change']) i.dispatchEvent(new Event(e, { bubbles: true })); });
  await a.keyboard.press('Escape');
  await until(async () => await onPhone('light') && JSON.stringify(await onPhone('light')) === JSON.stringify(work().light), 'the lighting on the phone');
  // returned
  await a.evaluate(() => { location.hash += '/return'; });
  await a.waitForSelector('[data-doreturn]'); await a.click('[data-doreturn]');
  await until(async () => (await onPhone('returned'))?.ok, 'returned on the phone');
  await T.score(b, 2, 1);
  await until(() => onDrive(D, 1).g.rubric.slice(0, 2).join() === '3,2', 'and the phone still sends');
  assert.ok(work().returned.ok && work().light && work().anon.on, 'with every setting as the laptop left it');
  assert.equal(await T.chip(b), null);
  assert.equal(await T.asks(b), 0);
  // a question about a student says no name while names are hidden
  await b.setOfflineMode(true);
  await a.evaluate(() => { location.hash = location.hash.replace('/return', ''); }); await a.waitForSelector('.mk-row');
  await T.pick(a, 1); await T.score(a, 1);
  await until(() => onDrive(D, 1).g.rubric[0] === 1, 'the laptop changed it');
  await T.score(b, 4);
  await b.setOfflineMode(false);
  await b.waitForSelector('.sync-chip[data-synct=choose]', { timeout: 15000 });
  assert.doesNotMatch(await b.evaluate(() => document.querySelector('.sync-chip').outerHTML), /Alpha|Beta|Gamma/);
  await b.click('.sync-chip button'); await b.waitForSelector('.cf-row');
  assert.doesNotMatch(await b.$eval('.cf-row', x => x.textContent), /Alpha|Beta|Gamma/);
});

test('a rubric changed on the other device asks for the paper to be closed, meanwhile sends what is scored here, and the press does it', { timeout: 90000 }, async t => {
  const { a, b, D } = await pair(t);
  await T.observe(b);
  await a.evaluate(() => { const s = __mark.state(); s.setup.criteria.push('Criterion 4'); s.saveSoon(); });
  await b.waitForSelector('.sync-chip[data-synct=close] button', { timeout: 12000 });
  await T.pick(b, 1); await T.score(b, 3);
  await T.pick(a, 2); await T.score(a, 1);
  await until(() => onDrive(D, 2)?.g.rubric[0] === 1, 'the laptop goes on');
  await until(async () => (await T.stored(b)).s[keys[1]]?.g.rubric[0] === 3, 'the phone’s score is kept on the phone');
  assert.equal((await T.grade(b, 1))[0], 3);
  await b.click('.sync-chip button');
  await b.waitForFunction(() => !location.hash.startsWith('#/mark/'));
  await until(() => onDrive(D, 1)?.g.rubric[0] === 3 && D.file().work[T.id].setup.criteria.length === 4, 'closing sends the score, beside the change');
  await until(async () => (await T.grade(a, 1))[0] === 3, 'which reaches the laptop');
  await T.go(b);
  assert.deepEqual([(await T.grade(b, 1))[0], (await T.grade(b, 2))[0]], [3, 1]);
  assert.equal(await b.$$eval('.mk-crit', x => x.length), 4);
});

test('the marking screen says so when the sync has stopped, after a few seconds, and stops saying so when it works again', { timeout: 100000 }, async t => {
  const D = T.fakeDrive(), a = await device(t, D);
  await until(() => D.file()?.files?.[T.id], 'the first sync is done');
  const gone = () => a.waitForFunction(() => !document.querySelector('.sync-chip'), { timeout: 15000 });
  // offline
  await a.evaluate(() => { window.seen = null; const t0 = performance.now(); new MutationObserver(() => { if (!window.seen && document.querySelector('.sync-chip')) window.seen = performance.now() - t0; }).observe(document.body, { childList: true, subtree: true }); });
  await a.setOfflineMode(true);
  await a.waitForSelector('.sync-chip[data-synct=offline]', { timeout: 8000 });
  assert.ok(await a.evaluate(() => window.seen) > 2500, 'not for a moment without a network');
  assert.equal(await a.$('.sync-chip button'), null, 'nothing to press');
  await T.score(a, 2);
  await a.setOfflineMode(false);
  await gone();
  await until(() => onDrive(D)?.g.rubric[0] === 2, 'the score given offline went up');
  // Google answers with an error
  D.intercept = () => D.bad && { status: 500 };
  D.bad = true;
  await T.score(a, 3);
  await a.waitForSelector('.sync-chip[data-synct=not]', { timeout: 15000 });
  assert.notEqual(onDrive(D).g.rubric[0], 3);
  await pause(4000);
  assert.ok(await T.chip(a), 'it doesn’t come and go with every try');
  D.bad = false;
  await gone();
  await until(() => onDrive(D).g.rubric[0] === 3, 'the score went up');
  // Google says nothing at all
  D.intercept = call => D.hang && call.op !== 'other' ? new Promise(() => {}) : undefined;
  D.hang = true;
  await T.score(a, 1);
  await a.waitForSelector('.sync-chip[data-synct=not]', { timeout: 20000 });
  D.hang = false;
  await a.evaluate(() => window.dispatchEvent(new Event('focus')));
  await gone();
  await until(() => onDrive(D).g.rubric[0] === 1, 'and the last one');
});

test('the line about the sync covers nothing and moves nothing she may be about to press, on a phone, a phone unfolded, a small laptop and a big one', { timeout: 100000 }, async t => {
  const D = T.fakeDrive(), a = await device(t, D, { phone: true });
  const look = () => a.evaluate(() => {
    const at = {}, hidden = [];
    [...document.querySelectorAll('.markscreen button, .markscreen input, .markscreen textarea')].forEach((e, i) => {
      if (e.closest('.sync-chip')) return;
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, name = (e.getAttribute('aria-label') || e.innerText || e.className) + ' ' + (e.dataset.v ?? '') + (e.closest('.mk-crit')?.dataset.row ?? '');
      if (r.width < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight || getComputedStyle(e).visibility === 'hidden') return;
      const top = document.elementFromPoint(x, y);
      if (top?.closest('.sync-chip')) hidden.push(name);
      if (!e.closest('.mk-top .tabs')) at[name] = [r.x, r.y, r.width, r.height].map(Math.round).join();
    });
    const c = document.querySelector('.sync-chip')?.getBoundingClientRect();
    return { at, hidden, chip: c && [c.left, c.right, c.top, c.bottom, c.width], wide: document.documentElement.scrollWidth > innerWidth };
  });
  for (const [width, height, phone] of [[390, 844, true], [844, 390, true], [980, 860, true], [1100, 720, false], [1280, 720, false], [1440, 900, false]]) {
    await a.setViewport({ width, height, isMobile: phone, hasTouch: true });
    await T.open(a); await pause(700);
    const before = await look();
    assert.equal(before.chip, undefined);
    await a.setOfflineMode(true);
    await a.waitForSelector('.sync-chip');
    await pause(300);
    const after = await look(), at = width + ' by ' + height;
    assert.deepEqual(after.hidden, [], at + ': covers nothing');
    assert.deepEqual(after.at, before.at, at + ': everything to press is where it was');
    assert.ok(Object.keys(before.at).length > 20);
    assert.ok(after.chip[0] >= 0 && after.chip[1] <= width && after.chip[2] >= 0 && after.chip[3] <= height && after.chip[4] > 60, at + ': on the screen');
    assert.equal(after.wide, false);
    await a.setOfflineMode(false);
    await a.waitForFunction(() => !document.querySelector('.sync-chip'), { timeout: 15000 });
  }
});

test('a caret left in the comment box or in Find a student keeps nothing out, and typing is never interrupted', { timeout: 90000 }, async t => {
  const { a, b, D } = await pair(t);
  await T.observe(a);
  await a.focus('.mk-cmt'); await a.keyboard.type('First thought');
  await until(() => onDrive(D)?.g.comment === 'First thought', 'her own comment went up with the caret still in the box');
  // nobody touches the laptop: it waits with the caret where it was
  await T.pick(b, 1); await T.score(b, 3);
  await until(async () => (await T.grade(a, 1))[0] === 3, 'a score for another student arrived');
  await T.pick(b, 0); await T.score(b, 2, 1);
  await until(async () => (await T.grade(a))[1] === 2, 'and one for the student she is on');
  assert.deepEqual(await a.evaluate(() => [document.activeElement.matches('.mk-cmt'), document.activeElement.value, document.activeElement.selectionStart]), [true, 'First thought', 13]);
  await a.keyboard.type(', and more');
  // the phone scores the same student while she types on
  await T.score(b, 1, 0);
  for (const c of ' in the second paragraph') { await a.keyboard.type(c); await pause(90); }
  assert.equal(await a.$eval('.mk-cmt', x => x.value), 'First thought, and more in the second paragraph');
  await until(async () => (await T.grade(a)).join() === '1,2,First thought, and more in the second paragraph', 'both are on the laptop');
  await until(async () => (await T.grade(b)).join() === '1,2,First thought, and more in the second paragraph', 'and on the phone');
  // looking for a student
  await a.click('.mk-find input'); await a.keyboard.type('Ga');
  await T.pick(b, 2); await T.score(b, 4);
  await until(async () => (await T.grade(a, 2))[0] === 4, 'a score arrived while she looks for a student');
  assert.deepEqual(await a.evaluate(() => [!!document.activeElement.closest('.mk-find'), document.activeElement.value]), [true, 'Ga']);
});

test('what is being typed is saved every few seconds, and at once when the phone puts the app away', { timeout: 60000 }, async t => {
  const D = T.fakeDrive(), b = await device(t, D, { phone: true });
  const kept = () => b.evaluate((id, k) => JSON.parse(localStorage.getItem(id) || '{}').s?.[k]?.g?.comment || '', T.id, keys[0]);
  await b.focus('.mk-cmt');
  let first = 0, said = '';
  const start = Date.now();
  while (Date.now() - start < 6000 && !first) { said += 'a'; await b.keyboard.type('a'); if (await kept()) first = Date.now() - start; await pause(60); }
  assert.ok(first && first < 4000, 'saved while she goes on typing: ' + first);
  await b.evaluate(() => { const box = document.querySelector('.mk-cmt'); box.setSelectionRange(0, box.value.length); });
  await b.keyboard.type('Say more about the evidence');
  await T.hide(b, true);
  assert.equal(await kept(), 'Say more about the evidence', 'kept before the phone can do anything else');
  await T.hide(b, false);
  assert.equal(await b.evaluate(() => document.activeElement.matches('.mk-cmt')), true);
  await b.keyboard.type(' here');
  await until(async () => (await T.stored(b))?.s[keys[0]]?.g.comment === 'Say more about the evidence here', 'and typing goes on');
  await until(() => onDrive(D)?.g.comment === 'Say more about the evidence here', 'and goes up');
});

test('another tab looked at in the middle of a text box: the box stays open, and what was marked is kept', { timeout: 60000 }, async t => {
  const D = T.fakeDrive(), a = await device(t, D);
  await T.score(a, 2);
  await a.click('.mk-tools [data-tool="text"]');
  const [x, y] = await a.evaluate(() => { const r = __mark.state().pages[0].canvas.getBoundingClientRect(); return [r.left + 90, r.top + 200]; });
  await a.mouse.click(x, y);
  await a.waitForFunction(() => __mark.state().activeEditor);
  await a.keyboard.type('Where is');
  await T.hide(a, true);
  assert.equal(await a.evaluate((id, k) => JSON.parse(localStorage.getItem(id) || '{}').s?.[k]?.g?.rubric[0], T.id, keys[0]), 2);
  await T.hide(a, false);
  await a.keyboard.type(' the evidence?'); await a.keyboard.press('Escape');
  await until(() => onDrive(D)?.f?.[paths[0]]?.[0]?.[0]?.text === 'Where is the evidence?', 'the whole of it is on the paper');
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
test('an iPhone whose Google key runs out stays on the paper, asks for one press, and comes back to the same student', { timeout: 110000 }, async t => {
  const D = T.fakeDrive(), trips = [];
  let life = 76;   // the app counts a key as run out a minute early
  D.serve = u => {
    if (!/accounts\.google\.com\/o\/oauth2/.test(u)) return;
    const q = new URL(u).searchParams;
    trips.push({ at: Date.now(), quiet: q.get('prompt') === 'none' });
    const back = q.get('redirect_uri') + '#' + new URLSearchParams({ access_token: 'tok' + trips.length, expires_in: String(life), state: q.get('state') });
    life = 3600;
    return { status: 302, headers: { Location: back }, body: '' };
  };
  const b = await device(t, D, { phone: true, before: p => p.setUserAgent(IPHONE) });   // opened on the paper itself
  assert.equal(trips.length, 1);
  assert.ok((await b.evaluate(() => location.hash)).startsWith('#/mark/'), 'the quiet trip on opening came back to the paper');
  assert.equal(await b.evaluate(() => /access_token|state=/.test(location.href)), false);
  await T.pick(b, 2); await T.score(b, 3);
  await until(() => onDrive(D, 2)?.g.rubric[0] === 3, 'marking while the key lasts');
  await pause(Math.max(0, 17000 - (Date.now() - trips[0].at)));
  await T.score(b, 2, 1); await T.comment(b, 'Keep going');
  await b.waitForSelector('.sync-chip[data-synct=signin] button', { timeout: 10000 });
  assert.equal(trips.length, 1, 'she wasn’t taken to Google');
  assert.equal(await T.cur(b), 2);
  assert.equal(onDrive(D, 2).g.rubric[1] ?? null, null);
  await Promise.all([b.waitForNavigation(), b.click('.sync-chip button')]);
  await T.open(b);
  assert.deepEqual(trips.map(x => x.quiet), [true, false], 'one trip, at the press');
  assert.equal(await T.cur(b), 2, 'back on the same student');
  assert.deepEqual(await T.grade(b, 2), [3, 2, 'Keep going']);
  await until(() => onDrive(D, 2)?.g.rubric[1] === 2 && onDrive(D, 2).g.comment === 'Keep going', 'and what she did meanwhile went up');
  assert.equal(await T.chip(b), null);
});
