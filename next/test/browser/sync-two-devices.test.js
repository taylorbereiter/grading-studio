// What a teacher marking on a laptop and a phone can count on (whole/drive.js, whole/live-work.js, app/mark/live.js): a request Google
// never answers doesn't stop the sync, one disagreement holds back one student, a setting changed on one device doesn't stop the marks,
// a caret left in a box keeps nothing out, and the marking screen says so when the sync has stopped. Every student here is made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const T = require('./two-devices');
const { until, device, pair, onDrive, calls, pause, id, keys, paths } = T;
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
