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
  await esbuild.build({ stdin: { contents: `export { readScores } from './app/class/scorepaste.js'; export * from './students/rename.js'; export { nowNamed } from './students/now-named.js'; export * as B from './engines/gbook.js'; export { wasRounded, overMax, maxOf } from './app/class/typing.js';`, resolveDir: SRC, loader: 'js' },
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
