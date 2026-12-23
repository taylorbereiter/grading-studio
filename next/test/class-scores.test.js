// The parts that keep a score with the right student, without a browser: a pasted column or list read line by line
// (app/class/scorepaste.js), a corrected name found and its whole record moved (students/rename.js), what is said after a score is
// typed (app/class/typing.js), and how a class list and a typed score are read (the lifted parseRosterRows and bkParse).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild');

const SRC = path.join(__dirname, '..', 'src'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-scores-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let M;
before(async () => {
  const out = path.join(dir, 'mod.mjs');
  await esbuild.build({ stdin: { contents: `export { readScores } from './app/class/scorepaste.js'; export * from './students/rename.js'; export { nowNamed } from './students/now-named.js'; export * as B from './engines/gbook.js'; export * as G from './engines/merge.js'; export { wasRounded, overMax, maxOf } from './app/class/typing.js';`, resolveDir: SRC, loader: 'js' },
    outfile: out, bundle: true, format: 'esm', platform: 'node', jsxFactory: 'h', jsxFragment: 'Fragment', mainFields: ['module', 'main'],
    loader: { '.json': 'json', '.webp': 'dataurl', '.woff2': 'dataurl', '.css': 'empty' },
    define: { __GS_LANGS_JSON__: '"[]"', __GS_DATA_V__: '1', __GS_APP_VERSION__: '"test"', __GS_GCID__: '""', __GS_MOVE__: 'null', __GS_CSS_MAP_JSON__: '"{}"' } });
  M = await import(pathToFileURL(out).href);
});

const NAMES = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', 'Dov Madeup', 'Esme Placeholder', 'Finn Example'];
const read = text => {
  const col = { type: 'ic', typed: { max: 20 } }, got = M.readScores(text, NAMES, v => M.B.bkParse(v, {}, col), l => new Map([...M.B.rosterPairs(NAMES, l)].map(([n, q]) => [q, n])));
  return { ...got, s: Object.fromEntries([...got.put].map(([n, r]) => [n, r.st && r.v == null ? r.st : r.v + (r.st ? ' ' + r.st : '')])) };
};

test('a pasted column keeps its blank rows: every score stays on its own row', () => {
  const g = read('18\n\n15\n14\n\n12\n');
  assert.deepEqual(g.s, { 'Aria Testwell': '18', 'Cleo Fixture': '15', 'Dov Madeup': '14', 'Finn Example': '12' });
  assert.equal(g.rows, 6); assert.equal(g.read, 4);
  // a first or last student with no score
  assert.deepEqual(read('\n16\n15\n14\n13\n').s, { 'Bram Sample': '16', 'Cleo Fixture': '15', 'Dov Madeup': '14', 'Esme Placeholder': '13' });
  assert.equal(read('\n16\n15\n14\n13\n\n').rows, 6);
  assert.equal(read('18\r\n17\r\n').rows, 2, 'one fewer is said by the count');
  // no score for the first student is no heading either: the rest stay on their own rows
  for (const w of ['absent', 'n/a', 'Not submitted']) assert.deepEqual(read(w + '\n17\n16\n15\n14\n13').s, { 'Bram Sample': '17', 'Cleo Fixture': '16', 'Dov Madeup': '15', 'Esme Placeholder': '14', 'Finn Example': '13' }, w);
  assert.deepEqual(read('Withdrawn\n17\nWithdrawn\n15').s, { 'Bram Sample': '17', 'Dov Madeup': '15' });
  // a column of IDs is never read as the scores
  const ids = read('20260001\t18\n20260002\t\n20260003\t15'); assert.deepEqual([ids.s, ids.left.length], [{}, 3]);
  assert.equal(read('Score\n18\n17\n16\n15\n14\n13').s['Finn Example'], '13', 'a heading is not a student');
});
test('a pasted list is read line by line: a heading, a blank, a name not on the roster and a status never spoil the rest', () => {
  const g = read('Name\tQuiz\nTestwell, Aria\t18\nBram Sample\tm\nCleo Fixture\tabsent\nDov Madeup\t\nEsme Placeholder\t16 late\nNia Elsewhere\t12\nFinn Example\te');
  assert.deepEqual(g.s, { 'Aria Testwell': '18', 'Bram Sample': 'missing', 'Esme Placeholder': '16 late', 'Finn Example': 'excused' });
  assert.deepEqual(g.left, ['Nia Elsewhere']); assert.deepEqual(g.none, ['Cleo Fixture', 'Dov Madeup']);
  assert.equal(g.total, 7); assert.equal(g.read, 4);
  assert.deepEqual(read('Aria\tTestwell\t18,5\nBram\tSample\t17').s, { 'Aria Testwell': '18.5', 'Bram Sample': '17' });
  assert.deepEqual(read('Aria Testwell, 18\nBram Sample, 17').s, { 'Aria Testwell': '18', 'Bram Sample': '17' });
  // a name that only holds a student's never takes their line, whichever comes first; an "out of" column isn't the score
  const two = read('Bram Lee Sample\t12\nBram Sample\t17'); assert.deepEqual([two.s, two.left], [{ 'Bram Sample': '17' }, ['Bram Lee Sample']]);
  assert.deepEqual(read('Name\tScore\tOut of\nAria Testwell\t18\t20\nBram Sample\t17\t20').s, { 'Aria Testwell': '18', 'Bram Sample': '17' });
  assert.deepEqual(read('Aria Testwell 18\nBram Sample 17').s, { 'Aria Testwell': '18', 'Bram Sample': '17' });
});

test('late is late: typed on a score it keeps the score, and e is still excused', () => {
  const col = { type: 'ic', typed: { max: 20 } }, P = (v, r = {}) => M.B.bkParse(v, r, col);
  for (const w of ['late', 'l', 'Late']) assert.deepEqual([P(w, { v: 14 }).v, P(w, { v: 14 }).st], [14, 'late'], w);
  assert.equal(P('late', {}), undefined, 'late with no score yet is not a score');
  assert.deepEqual([P('18 late').v, P('18 late').st], [18, 'late']);
  assert.equal(P('e', { v: 14 }).st, 'excused'); assert.equal(P('m', { v: 14 }).st, 'missing');
  assert.equal(P('leaf', { v: 14 }), undefined);
});

test('a rounded score is noticed, an exact one is not; a score above the total too', () => {
  const col = { type: 'ic', typed: { max: 20 } }, P = v => M.B.bkParse(v, {}, col);
  assert.equal(P('17.3').v, 17.5, 'the rule itself is as it was');
  for (const [v, w] of [['17.3', true], ['17,25', true], ['17.5', false], ['18', false], ['18+2', false], ['73%', false], ['m', false]]) assert.equal(M.wasRounded(v, P(v)), w, v);
  assert.equal(M.overMax(P('80'), 20), true); assert.equal(P('80').v, 80); assert.equal(M.overMax(P('20'), 20), false); assert.equal(M.overMax(P('80%'), 20), false);
});

test('a class list: names already there stay exactly as written, a new "Last, First" becomes First Last, IDs and emails come with it', () => {
  const P = (t, was) => M.B.parseRosterRows(t, was), N = (t, was) => P(t, was).map(r => r.name);
  assert.deepEqual(P('Student Name,Student ID,Email\n"Testwell, Aria",20260001,aria@example.com\n"Sample, Bram",20260002,bram@example.com'),
    [{ name: 'Aria Testwell', id: '20260001', email: 'aria@example.com' }, { name: 'Bram Sample', id: '20260002', email: 'bram@example.com' }]);
  assert.deepEqual(N('Last Name,First Name,ID\nTestwell,Aria,20260001'), ['Aria Testwell']);
  // a place in the list, a class or a homeroom beside the name is not part of it, and not an ID
  assert.deepEqual(P('No.\tName\tClass\tStudent ID\n1\tTestwell, Aria\t10A\t20260001\n2\tBram Sample\t10A\t'), [{ name: 'Aria Testwell', id: '20260001', email: '' }, { name: 'Bram Sample', id: '', email: '' }]);
  assert.deepEqual(P('No.,Name\n1,Aria Testwell'), [{ name: 'Aria Testwell', id: '', email: '' }]);
  assert.deepEqual(N('Name,ID\nTestwell, Aria,20260001'), ['Aria Testwell'], 'a comma the file did not quote');
  const odd = ['Elsewhere, Nia', 'Stand-in Omar', 'Pretend  Hal', 'Aria Testwell (Ari)', 'Nguyen Tan, Ivy, B'];
  assert.deepEqual(N(odd.join('\n'), odd), odd);
  assert.deepEqual(N('Testwell, Aria\n"Sample, Bram",20260002', NAMES), ['Aria Testwell', 'Bram Sample']);
});

test('who is who: the same ID or the same words is sure; a corrected name is asked about; a new list is not', () => {
  const W = (now, info) => M.whoIsWho(NAMES, now.map(n => (typeof n === 'string' ? { name: n } : n)), info), at = (i, n) => NAMES.map((x, j) => (j === i ? n : x));
  assert.deepEqual(W(NAMES), { sure: new Map(), ask: [] });
  assert.deepEqual(W(at(1, 'Bram Samplewell')).ask.map(x => x.slice(0, 2)), [['Bram Sample', 'Bram Samplewell']]);
  assert.deepEqual([...W(at(1, 'Sample, Bram')).sure], [['Bram Sample', 'Sample, Bram']]);
  assert.deepEqual([...W(at(1, { name: 'Bo Other', id: '20260002' }), { 'Bram Sample': { id: '20260002' } }).sure], [['Bram Sample', 'Bo Other']]);
  assert.deepEqual(W(at(1, { name: 'Bo Other', id: '2' }), { 'Bram Sample': { id: '2' } }).sure, new Map(), 'a place in the list is not an ID');
  assert.deepEqual(W(NAMES.slice(1)), { sure: new Map(), ask: [] }, 'one taken off');
  assert.deepEqual(W([...NAMES, 'Nia Elsewhere']), { sure: new Map(), ask: [] }, 'one added');
  assert.equal(W(['Gus Invented', 'Hal Pretend', 'Ivy Notreal', 'Jo Nobody', 'Kit Unreal', 'Lou Mockup']).ask.length, 0, 'a whole new list');
});

test('a renamed student takes everything kept under the name, and nobody else is touched', () => {
  const s = () => ({ 'Aria Testwell': { v: 18 }, 'Bram Sample': { v: 15.5, st: 'late', tries: [12], xc: 1, p: 77.7 } });
  const mk = () => ({ todo: { items: [{ id: 'x', c: 'c1', who: 'Bram Sample', text: 'Call home' }, { id: 'y', c: 'c2', who: 'Bram Sample', text: 'Other class' }] }, classes: [
    { id: 'c1', names: ['Aria Testwell', 'Bram Sample'], info: { 'Bram Sample': { id: '20260002', email: 'bram@example.com', note: 'Sits near the front', other: ['bsample'] } },
      att: { '2026-10-01': { m: { 'Bram Sample': 'a', 'Aria Testwell': 'l' }, n: { 'Bram Sample': 'Flu' } } }, seats: { desks: { d1: 'Bram Sample', d2: 'Aria Testwell' }, pins: ['Bram Sample'] },
      lv: { t1: { 'Bram Sample': { a: 5 } } }, pred: { t1: { 'Bram Sample': 6 } }, units: [{ id: 'u', items: [{ id: 'i', type: 'ic', typed: { max: 20, s: s() } }, { id: 'j', type: 'sum', batchId: 'gs.b.n1' }] }] },
    { id: 'c2', names: ['Bram Sample'], units: [{ id: 'v', items: [{ id: 'k', typed: { max: 20, s: s() } }] }] }] });
  const l = mk(), k = l.classes[0], NEW = 'Bram Samplewell'; M.renameStudents(l, k, new Map([['Bram Sample', NEW]]));
  assert.deepEqual(k.names, ['Aria Testwell', NEW]);
  const { t, ...mine } = k.units[0].items[0].typed.s[NEW]; assert.deepEqual(mine, s()['Bram Sample']);
  assert.deepEqual(k.units[0].items[0].typed.s['Aria Testwell'].v, 18); assert.ok(!('Bram Sample' in k.units[0].items[0].typed.s));
  assert.deepEqual(k.info[NEW], { id: '20260002', email: 'bram@example.com', note: 'Sits near the front', other: ['bsample', 'Bram Sample'] });
  assert.deepEqual(k.att['2026-10-01'], { m: { [NEW]: 'a', 'Aria Testwell': 'l' }, n: { [NEW]: 'Flu' } });
  assert.deepEqual(k.seats, { desks: { d1: NEW, d2: 'Aria Testwell' }, pins: [NEW] });
  assert.deepEqual([k.lv, k.pred], [{ t1: { [NEW]: { a: 5 } } }, { t1: { [NEW]: 6 } }]);
  assert.deepEqual(l.todo.items.map(x => x.who), [NEW, 'Bram Sample']);
  assert.deepEqual(l.classes[1], mk().classes[1], 'the other class');
  assert.equal(M.nowNamed(k, 'Bram Sample'), NEW);
  // two names swapped by a correction never land on each other
  const l2 = mk(); M.renameStudents(l2, l2.classes[0], new Map([['Bram Sample', 'Aria Testwell']])); assert.deepEqual(l2, mk(), 'never onto a student who is there');
});

test('a name corrected on one device survives a sync with the other: the scores stay with the new name', () => {
  const G = M.G, copy = x => JSON.parse(JSON.stringify(x)), NEW = 'Bram Samplewell', val = (l, n) => (l.classes[0].units[0].items[0].typed.s[n] || {}).v;
  const edit = (l, dev, now, fn) => { const o = copy(l), prev = G.libPrev(o); fn(o); G.stampLib(o, prev, dev, now); return o; };
  const start = edit({ classes: [], loose: { id: '', units: [] } }, 'lap', 1000, l => l.classes.push({ id: 'c1', name: 'Grade 9 English', names: ['Aria Testwell', 'Bram Sample'], info: { 'Bram Sample': { note: 'Front row' } },
    units: [{ id: 'u', name: 'Unit 1', items: [{ id: 'i', name: 'Quiz', type: 'ic', typed: { max: 20, s: { 'Aria Testwell': { v: 18, t: 900 }, 'Bram Sample': { v: 15, t: 900 } } } }] }] }));
  const lap = edit(start, 'lap', Date.now(), l => M.renameStudents(l, l.classes[0], new Map([['Bram Sample', NEW]])));
  for (const [a, b] of [[lap, start], [start, lap]]) {
    const m = G.mergeLib(a, b), k = m.lib.classes[0];
    assert.equal(m.asks.length, 0); assert.deepEqual(k.names, ['Aria Testwell', NEW]); assert.equal(val(m.lib, NEW), 15); assert.equal(val(m.lib, 'Bram Sample'), undefined); assert.equal(k.info[NEW].note, 'Front row');
  }
  // the other device typed another student's score meanwhile: both changes are kept
  const ph = edit(start, 'ph', Date.now() + 5, l => { l.classes[0].units[0].items[0].typed.s['Aria Testwell'] = { v: 19, t: Date.now() + 5 }; });
  for (const [a, b] of [[lap, ph], [ph, lap]]) { const m = G.mergeLib(a, b); assert.equal(m.asks.length, 0); assert.deepEqual([val(m.lib, 'Aria Testwell'), val(m.lib, NEW)], [19, 15]); }
  // it typed this very student's: asked about, never settled without her
  const ph2 = edit(start, 'ph', Date.now() + 5, l => { l.classes[0].units[0].items[0].typed.s['Bram Sample'] = { v: 17, t: Date.now() + 5 }; });
  for (const [a, b] of [[lap, ph2], [ph2, lap]]) { const m = G.mergeLib(a, b); assert.equal(m.asks.length, 1); assert.equal(m.asks[0].student, 'Bram Sample'); assert.equal(val(m.lib, NEW), 15); }
});

test('the term the gradebook opens on: the one today is in, else the last one that began, else the first', () => {
  const terms = [['q1', '2026-08-10', '2026-10-16'], ['q2', '2026-10-19', '2026-12-18'], ['q3', '2027-01-04', '2027-03-12'], ['q4', '2027-03-15', '2027-06-04']].map(([id, start, end]) => ({ id, name: id, start, end }));
  const real = Date.now, on = (d, l = terms) => { Date.now = () => new Date(d + 'T12:00:00').getTime(); try { return M.B.bkTermNow(l); } finally { Date.now = real; } };
  assert.deepEqual(['2026-08-10', '2026-10-16', '2026-10-17', '2026-12-23', '2027-01-04', '2027-07-15', '2026-07-01'].map(d => on(d)), ['q1', 'q1', 'q1', 'q2', 'q3', 'q4', 'q1']);
  assert.equal(on('2026-12-23', [...terms].reverse()), 'q2', 'whatever order they are kept in');
  assert.equal(on('2026-12-23', []), '');
});
