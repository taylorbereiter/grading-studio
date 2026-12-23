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

test('rows of one rubric scored on two devices both stay on their rows; the same row, or anything beside the rows, is a question', () => {
  const base = edit(null, 'a', r => { r.g.rubric = [4]; r.g.comment = 'Earlier'; });
  const row = (i, v) => r => { while (r.g.rubric.length < i) r.g.rubric.push(null); r.g.rubric[i] = v; };
  const r = join(base, edit(base, 'a', row(1, 3)), edit(base, 'b', row(3, 1)));
  assert.deepEqual(r.g.rubric, [4, 3, null, 1], 'and a row nobody scored has no score');
  assert.equal(r.g.comment, 'Earlier'); assert.equal(r.g.points, '');
  // a score taken away on one device, another given on the other
  assert.deepEqual(join(base, edit(base, 'a', row(0, null)), edit(base, 'b', row(1, 2))).g.rubric, [null, 2]);
  // the same score on both is no question
  assert.deepEqual(join(base, edit(base, 'a', r => { row(1, 3)(r); row(2, 2)(r); }), edit(base, 'b', row(1, 3))).g.rubric, [4, 3, 2]);
  const both = (x, y) => [edit(base, 'a', x), edit(base, 'b', y)];
  for (const [a, b] of [
    both(row(1, 3), row(1, 2)),                                     // the same row, two scores
    both(row(0, 3), row(0, null)),                                  // changed on one, taken away on the other
    both(row(1, 3), r => { r.g.points = '7'; }),                    // a score by hand beside a row
    both(row(1, 3), r => { row(2, 2)(r); r.g.status = 'late'; }),   // a mark that can change what the rows come to
    both(r => { row(1, 3)(r); r.g.comment = 'Here'; }, r => { row(2, 2)(r); r.g.comment = 'There'; }),
  ]) {
    assert.equal(live.joinStudent(a, b, [base]), null);
    assert.equal(merge.mergeWork({ s: { fixture: a } }, { s: { fixture: b } }).ask.length, 1);
  }
  assert.equal(live.joinStudent(...both(row(1, 3), row(2, 2)), []), null, 'and without the copy both started from, any two are a question');
});

test('a question about one student leaves the rest of the merge done, with this device’s own side of it, until it is answered', () => {
  const base = blank(); base.g.points = '5';
  const side = (dev, one, two) => {
    const data = { t: dev === 'a' ? 10 : 20, setup: { mode: 'points', outOf: 10 }, s: { One: structuredClone(base), Two: structuredClone(base) } };
    const was = merge.revsOf(structuredClone(data));
    if (one) data.s.One.g.points = one;
    if (two) data.s.Two.g.points = two;
    merge.stampData(was, data, dev, 100);
    return { work: { w1: data }, meta: { w1: { id: 'w1', name: 'Draft', t: data.t, n: 2 } }, tomb: {}, added: {}, edits: {}, ls: {}, lib: { classes: [], loose: { id: '', units: [] } } };
  };
  const lib = () => ({ classes: [], loose: { id: '', units: [] } });
  const A = side('a', '7'), B = side('b', '9', '6');
  const m = merge.driveMerge(structuredClone(A), structuredClone(B), lib(), 'a', 200, null), row = m.plan.rows[0];
  assert.deepEqual([m.asks.length, m.left.lib.length, m.left.work.map(q => q.id + ' ' + q.key)], [1, 0, ['w1 One']]);
  assert.deepEqual([row.work.s.One.g.points, row.work.s.Two.g.points], ['7', '6']);
  // answered: nothing is left, and the pick is taken
  const answered = { asks: m.asks, picked: { 'w1|One': 'b' } }, done = merge.driveMerge(structuredClone(A), structuredClone(B), lib(), 'a', 200, answered);
  assert.equal(done.asks, undefined); assert.deepEqual(done.left.work, []);
  assert.deepEqual(Object.values(done.plan.rows[0].work.s).map(r => r.g.points), ['9', '6']);
  // an answer to other scores than these answers nothing
  const later = side('b', '8', '6');
  assert.equal(merge.driveMerge(structuredClone(A), later, lib(), 'a', 200, answered).left.work.length, 1);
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

test('the first edit of a legacy score is never treated as a fork from blank', () => {
  const legacy = blank(); legacy.g.points = '5';
  const a = edit(legacy, 'desk', r => { r.g.points = ''; r.g.comment = 'Cleared the score'; });
  const b = edit(null, 'phone', r => { r.g.points = '5'; });
  for (const [x, y] of [[a, b], [b, a]]) {
    assert.equal(live.joinStudent(x, y, [undefined]), null);
    assert.equal(live.joinStudent(x, y, [{ ...blank(), v: {}, g: { at: 1 } }]), null,
      'an older record with no vector is not evidence of blank ancestry');
    assert.equal(merge.mergeWork({ s: { fixture: x } }, { s: { fixture: y } }).ask.length, 1);
  }
});

test('undo and redo snapshots keep remote criteria and their timestamps independently', () => {
  const st = {}, step = () => ({ grade: st, before: JSON.stringify({ rubric: [1], atR: { 0: 1 } }) });
  const state = { undoStack: [step()], redoStack: [step()] };
  rebase(state, st, null, { rubric: [3], atR: { 0: 2 } }, { rubric: [3, 2], atR: { 0: 2, 1: 3 } });
  for (const [u] of [state.undoStack, state.redoStack])
    assert.deepEqual(JSON.parse(u.before), { rubric: [1, 2], atR: { 0: 1, 1: 3 } });
});

test('undoing a page turn carries the other device’s ink into the original page coordinates', () => {
  const file = { rot: { 0: 90 } }, step = { file, idx: 0, rot: 0, before: '[]' };
  const stacks = { undoStack: [step], redoStack: [], pages: [{ file, idx: 0, W: 800, H: 600 }] };
  const remote = { t: 'check', x: 440, y: 160 };
  const turn = (marks, w, h, dir) => {
    for (const p of marks) [p.x, p.y] = dir > 0 ? [h - p.y, p.x] : [p.y, w - p.x];
  };
  rebase(stacks, file, 0, [], [remote], turn);
  assert.deepEqual(JSON.parse(step.before), [{ t: 'check', x: 160, y: 360 }]);
  assert.equal(remote.x, 440, 'the record on the wire was untouched');
});

test('undo or redo of a straighten waits for closing, even on a page with dimensions', async () => {
  const { canRebase } = await import('../src/app/mark/rebase.js');
  const file = { skew: { 0: 3 } };
  for (const stack of ['undoStack', 'redoStack']) {
    const state = { undoStack: [], redoStack: [], pages: [{ file, idx: 0, W: 800, H: 600 }] };
    const step = { file, idx: 0, rot: 0, skew: 0, before: '[]' };
    state[stack].push({ group: [step] });
    assert.equal(canRebase(state, file, 0), false);
    assert.equal(canRebase(state, file, 1), true);
    step.skew = 3;
    assert.equal(canRebase(state, file, 0), true, 'a plain turn still rebases');
    state.pages = [];
    assert.equal(canRebase(state, file, 0), false);
  }
});
