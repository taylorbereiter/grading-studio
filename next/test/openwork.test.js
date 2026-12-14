const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');

let work;
before(async () => { work = await import('../src/app/openwork.js'); });
afterEach(() => work.setOpenWork(null));

test('leaving keeps the hold until the last save resolves', async () => {
  const paper = { id: 'draft' }, save = Promise.withResolvers();
  let writes = 0, reads = 0;
  const leave = work.setOpenWork(paper, () => { writes++; return save.promise; });
  const closing = leave(), sync = work.flushOpen().then(() => reads++), reopen = work.flushOpen().then(() => reads++);
  await Promise.resolve();
  assert.equal(work.openHold(), paper);
  assert.equal(work.openWork(), paper.id);
  assert.equal(work.closingWork(), true);
  assert.equal(writes, 1);
  assert.equal(reads, 0);
  save.resolve();
  await Promise.all([closing, sync, reopen]);
  assert.equal(writes, 1);
  assert.equal(reads, 2);
  assert.equal(work.openHold(), null);
  assert.equal(work.openWork(), null);
  assert.equal(work.closingWork(), false);
});

test('an earlier save or teardown cannot release a new screen, even for the same download', async () => {
  for (const id of ['draft', 'another']) {
    const old = { id: 'draft' }, next = { id }, save = Promise.withResolvers();
    const leave = work.setOpenWork(old, () => save.promise);
    const closing = leave();
    let writes = 0;
    const done = work.setOpenWork(next, async () => { writes++; });
    const sync = work.flushOpen();
    assert.equal(writes, 0, 'the older write still has to finish');
    save.resolve();
    await Promise.all([closing, sync]);
    await leave();
    assert.equal(work.openHold(), next);
    assert.equal(work.closingWork(), false);
    assert.equal(writes, 1);
    await done();
    assert.equal(work.openWork(), null);
  }
});

test('a completed write reporting failure cannot release the hold or let a sync read', async () => {
  let stored = false, unlocked = 0;
  const leave = work.setOpenWork({ id: 'draft' }, async () => stored, () => ++unlocked);
  await assert.rejects(leave(), /not saved/);
  assert.equal(work.openWork(), 'draft');
  await assert.rejects(work.flushOpen(), /not saved/);
  assert.equal(unlocked, 0, 'a sibling tab still cannot delete the unsaved work');
  stored = true;
  await work.flushOpen();
  assert.equal(work.openWork(), null);
  assert.equal(unlocked, 1);
});

test('a rejected final save leaves a retryable hold and cannot let a reader past', async () => {
  const save = Promise.withResolvers();
  let writes = 0;
  const leave = work.setOpenWork({ id: 'draft' }, () => ++writes === 1 ? save.promise : Promise.resolve());
  const closing = leave(), sync = work.flushOpen();
  save.reject(new Error('Save failed'));
  await assert.rejects(closing, /Save failed/);
  await assert.rejects(sync, /Save failed/);
  assert.equal(work.openWork(), 'draft');
  assert.equal(work.closingWork(), true);
  await work.flushOpen();
  assert.equal(work.openWork(), null);
  assert.equal(writes, 2);
});

test('the last paper can supply an example only while its saved copy is unchanged', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = { 'gsc.saved.draft': 'local:1:full' };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => values[key] || null } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage; });
  const leave = work.setOpenWork({ id: 'draft', opened: 1, seen: values['gsc.saved.draft'] }, async () => {});
  await leave();
  assert.equal(work.openWork(), null);
  assert.equal(work.exampleWork(), 'draft');
  values['gsc.saved.draft'] = 'other:2:full';
  assert.equal(work.exampleWork(), null);
  values['gsc.saved.draft'] = 'local:1:full';
  values['gsc.forgot.draft'] = '3';
  assert.equal(work.exampleWork(), null);
});

test('an unsaved paper reopened from memory gives up each view lock exactly once', async () => {
  const batch = { id: 'draft' }, released = [];
  const leave = work.setOpenWork(batch, async () => false, () => released.push(1));
  await assert.rejects(leave(), /not saved/);
  assert.deepEqual(released, []);
  const close = work.setOpenWork(batch, async () => true, () => released.push(2));
  assert.deepEqual(released, [1]);
  await close();
  await leave();
  assert.deepEqual(released, [1, 2]);
});
