// Days off in Settings > Timetable (app/plan/daysoff.js): entries kept one a day are shown as one row a break and come back the same;
// and the spacing names in ui/tokens.js never share a name with a theme's colour (a space named as a colour is dropped by the browser).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path'), { pathToFileURL } = require('url');
const src = f => import(pathToFileURL(path.join(__dirname, '..', 'src', f)).href);
const off = (label, ...dates) => dates.map(date => ({ date, label }));

test('every stored day off comes back as it was, whatever its order, names and weekends', async () => {
  const { breaksOf, daysOf } = await src('app/plan/daysoff.js');
  const list = [...off('Autumn break', '2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-19'), ...off('Staff day', '2026-10-20'), ...off('Long weekend', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09'), ...off('Staff day', '2026-10-21'), ...off('', '2026-12-01', '2026-12-03')];
  const rows = breaksOf(list);
  assert.deepEqual(rows.map(r => [r.date, r.to || '', r.label]), [['2026-10-12', '2026-10-19', 'Autumn break'], ['2026-10-20', '', 'Staff day'], ['2026-11-06', '2026-11-09', 'Long weekend'], ['2026-10-21', '', 'Staff day'], ['2026-12-01', '', ''], ['2026-12-03', '', '']]);
  assert.deepEqual(daysOf(rows, []), list);
  assert.deepEqual(breaksOf(undefined), []); assert.deepEqual(daysOf(undefined), []);
});
test('a break typed with a last day is one entry a weekday, and a weekend day only where a class meets', async () => {
  const { daysOf } = await src('app/plan/daysoff.js');
  const r = [{ date: '2026-12-24', to: '2026-12-29', label: ' Winter break ' }];
  assert.deepEqual(daysOf(r, []), off('Winter break', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29'));
  assert.deepEqual(daysOf(r, [{ meets: [{ dow: 0 }] }]).map(x => x.date), ['2026-12-24', '2026-12-25', '2026-12-27', '2026-12-28', '2026-12-29']);
  assert.deepEqual(daysOf([{ date: '2026-12-26', to: '2026-12-01', label: 'x' }, { date: '', to: '2026-12-01', label: 'no first day' }, { date: '2026-12-26', label: 'again' }], []), off('x', '2026-12-26'));
});
test('a new time takes the last one’s hours on the next free weekday', async () => {
  const { nextMeet } = await src('app/plan/daysoff.js'), m = (dow, start = '10:00') => ({ dow, start, end: '11:00', label: 'P2' });
  assert.deepEqual(nextMeet([]), { dow: 1, start: '08:00', end: '09:00', label: '' });
  assert.deepEqual(nextMeet([m(1)]), { dow: 2, start: '10:00', end: '11:00', label: '' });
  assert.equal(nextMeet([m(1), m(5)]).dow, 2); assert.equal(nextMeet([m(1, '08:00'), m(5)]).dow, 1); assert.equal(nextMeet([1, 2, 3, 4, 5].map(d => m(d))).dow, 1);
});
test('no space, type size or radius is named as a theme’s colour', async () => {
  const { SCALE, THEMES } = await src('ui/tokens.js');
  for (const [n, th] of Object.entries(THEMES)) assert.deepEqual(Object.keys(SCALE).filter(k => k in th), [], n);
});
