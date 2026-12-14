const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let merge, live, rebase;
before(async () => {
  merge = await import('../src/engines/merge.js');
  live = await import('../src/engines/live-merge.js');
  ({ rebase } = await import('../src/app/mark/rebase.js'));
});
const mark = x => ({ t: 'check', x, y: 25 });
const blank = () => ({ g: { rubric: [], points: '', comment: '' }, h: {}, f: {} });
function edit(r, device, change) {
  const data = { s: { fixture: structuredClone(r || blank()) } };
  change(data.s.fixture);
  merge.stampData(merge.revsOf({ s: r ? { fixture: r } : {} }), data, device, 100);
  return data.s.fixture;
}
const draw = (page, x) => r => { ((r.f.draft ||= {})[page] ||= []).push(mark(x)); };
function join(base, a, b) {
  const r = live.joinStudent(a, b, [base]);
  assert.ok(r);
  assert.deepEqual(live.joinStudent(b, a, [base]), r, 'commutative');
  for (const prior of [a, b]) {
    const m = merge.mergeWork({ s: { fixture: prior } }, { s: { fixture: r } });
    assert.equal(m.ask.length, 0); assert.deepEqual(m.work.s.fixture, r, 'an older client takes the result');
  }
  return r;
}

test('independent pages and unambiguous appends on one page converge, including a first mark on each', () => {
  const a = edit(null, 'a', draw(0, 15)), b = edit(null, 'b', draw(2, 30));
  const base = join(undefined, a, b);
  assert.deepEqual(base.f.draft, { 0: [mark(15)], 2: [mark(30)] });
  const x = edit(base, 'a', draw(0, 20)), y = edit(base, 'b', draw(0, 10));
  const r = join(base, x, y);
  assert.deepEqual(r.f.draft[0], [mark(15), mark(10), mark(20)]);
  assert.deepEqual(r.v, { a: 101, b: 101 });
  assert.equal(live.joinStudent(x, r, [base]), null, 'ordered records use the normal merge');
});
test('a deletion stays deleted alongside a new mark or a comment and a score can arrive independently', () => {
  const base = edit(null, 'a', draw(0, 15));
  const a = edit(base, 'a', r => { r.f = {}; r.g.comment = 'Example'; });
  const b = edit(base, 'b', r => { draw(2, 30)(r); r.g.points = '8'; r.g.atR = { points: 70 }; });
  const result = join(base, a, b);
  assert.deepEqual(result.f.draft, { 2: [mark(30)] });
  assert.equal(result.g.points, '8'); assert.equal(result.g.comment, 'Example');
  assert.equal(result.g.atR.points, 70);
});
test('legacy records use their original content as the exact base on the first edit', () => {
  const base = blank(); base.g.comment = 'Earlier';
  const a = edit(base, 'a', draw(0, 22)), b = edit(base, 'b', draw(2, 35));
  assert.equal(join(base, a, b).g.comment, 'Earlier');
  assert.equal(live.joinStudent(a, b, [undefined]), null);
});
test('unknown or stale ancestors, competing scores and edits of an existing mark stay choices', () => {
  const base = edit(null, 'a', draw(0, 15)), a = edit(base, 'a', draw(1, 60)), b = edit(base, 'b', draw(2, 30));
  assert.equal(live.joinStudent(a, b, []), null);
  assert.equal(live.joinStudent(a, b, [undefined]), null);
  for (const [x, y] of [
    [r => { r.g.points = '5'; }, r => { r.g.points = '8'; }],
    [r => { r.g.comment = 'Here'; }, r => { r.g.comment = 'There'; }],
    [r => { r.f = {}; }, r => { r.f.draft[0][0].x = 29; }],
    [r => { r.r = { draft: { 0: 90 } }; }, draw(1, 25)],
    [r => { draw(0, 29)(r); draw(0, 33)(r); }, draw(0, 29)],
  ]) {
    const one = edit(base, 'a', x), two = edit(base, 'b', y);
    assert.equal(live.joinStudent(one, two, [base]), null);
    assert.equal(merge.mergeWork({ s: { fixture: one } }, { s: { fixture: two } }).ask.length, 1);
  }
});

test('a remembered copy belongs to one paper, rubric and student and cannot outlive the session', () => {
  const history = live.liveHistory(), batch = 'fixture', setup = { mode: 'points' };
  const work = record => ({ setup, s: { fixture: record } });
  const base = edit(null, 'origin', draw(0, 10));
  const a = work(edit(base, 'a', draw(0, 20))), b = work(edit(base, 'b', draw(1, 30)));
  const original = structuredClone([a, b]);
  const message = { batch, shape: live.paperShape(a), student: 'fixture', record: base };
  const combine = () => history.combine(batch, a, b);
  history.remember(batch, { setup, s: {} });
  history.note({ ...message, student: 'someone else' });
  history.note({ ...message, shape: live.paperShape({ setup: { mode: 'rubric' } }) });
  history.note({ ...message, batch: 'another paper' });
  assert.equal(combine(), undefined, 'only an older whole copy and unrelated messages are known');
  history.note(message);
  assert.deepEqual(combine().s.fixture.f.draft, { 0: [mark(10), mark(20)], 1: [mark(30)] });
  assert.deepEqual([a, b], original, 'the copies used for a later conflict are untouched');
  history.clear();
  assert.equal(combine(), undefined);
  history.remember(batch, work(base));
  assert.ok(combine(), 'a whole sync can supply the same ancestor');
  history.remember('another paper', work(base));
  assert.equal(combine(), undefined);
});

test('carrying ink through both stacks keeps drawing order, group steps and a remote deletion', () => {
  const file = {}, step = a => ({ file, idx: 0, before: JSON.stringify(a) });
  const [x, y, z, incoming] = [1, 2, 3, 4].map(mark);
  const group = { group: [step([x, y, z])] }, future = step([x, z, mark(5)]);
  const stacks = { undoStack: [group], redoStack: [future] };
  rebase(stacks, file, 0, [x, z], [x, incoming]);
  assert.deepEqual(JSON.parse(group.group[0].before), [x, y, incoming]);
  assert.deepEqual(JSON.parse(future.before), [x, mark(5), incoming]);
  const moved = step([x, y]), local = mark(9);
  rebase({ undoStack: [moved], redoStack: [] }, file, 0, [x, local], [x]);
  assert.deepEqual(JSON.parse(moved.before), [x], 'undo cannot resurrect a remotely deleted mark');
});

test('undoing one of two identical stamps keeps the other copy and a new remote mark', () => {
  const file = {}, step = { file, idx: 0, before: JSON.stringify([mark(10)]) };
  rebase({ undoStack: [step], redoStack: [] }, file, 0, [mark(10), mark(10)], [mark(10), mark(10), mark(20)]);
  assert.deepEqual(JSON.parse(step.before), [mark(10), mark(20)]);
});

test('a grade undo cannot undo a received comment', () => {
  const student = {}, before = { points: '', comment: '' };
  const step = { grade: student, before: JSON.stringify(before) };
  rebase({ undoStack: [step], redoStack: [] }, student, null, { ...before, points: '8' }, { points: '8', comment: 'Example' });
  assert.deepEqual(JSON.parse(step.before), { points: '', comment: 'Example' });
});

test('broken grades, vectors and pages cannot stand in for an empty record', () => {
  assert.ok(live.validStudent(blank()));
  assert.ok(live.validStudent({ g: { comment: 'Earlier' } }));
  assert.ok(live.validStudent(edit(null, 'desk', draw(0, 30))));
  for (const r of [null, { v: { phone: -1 } }, { g: { rubric: {} } }, { f: { draft: { 1: null } } },
    { f: { draft: { 0: [{ t: 'pen', pts: [[3, null]] }] } } }]) assert.equal(live.validStudent(r), false);
});
