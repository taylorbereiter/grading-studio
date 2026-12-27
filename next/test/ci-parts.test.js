// Test the same parts GitHub asks for, including gaps, duplicates and failures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const { runInNewContext } = require('node:vm');
const { parsePart, plan, screenPlan, taskEnv } = require('../../test/tools/ci-parts');
const root = path.join(__dirname, '../..');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/checks.yml'), 'utf8').replace(/\r/g, '');

function matrix(id) {
  const job = workflow.split('\n  ' + id + ':\n')[1].split(/\n  [\w-]+:\n/)[0];
  const parts = JSON.parse(job.match(/part: (\[[\d, ]+\])/)[1]);
  assert.deepEqual(parts, parts.map((_, i) => i + 1));
  assert.match(job, /--part \$\{\{ matrix.part \}\}\/\$\{\{ strategy.job-total \}\}/);
  return parts;
}

for (const [suite, id, dir] of [['classic', 'tests', 'test'], ['browser', 'next-browser', 'next/test/browser']]) {
  test(suite + ': every discovered file and every part is assigned exactly once', () => {
    const here = path.join(root, dir);
    const files = fs.readdirSync(here).filter(f => f.endsWith('.test.js')).sort().map(f => path.join(here, f));
    files.push('new-file-without-a-time.test.js');
    const parts = matrix(id), groups = plan(suite, files, parts.length);
    assert.equal(groups.length, parts.length);
    assert.ok(groups.every(group => group.length));
    if (suite === 'browser') {
      assert.deepEqual(groups.at(-1).map(t => path.basename(t.file)), ['drive-live.test.js', 'live-link.test.js', 'update-check.test.js']);
      assert.equal(groups.at(-1).at(-1).slice, '', 'both update checks stay together');
      assert.ok(groups.at(-1).every(t => t.timed));
      assert.ok(groups.slice(0, -1).flat().every(t => !t.timed));
    }
    const tasks = groups.flat();
    const ordinaryGroups = groups.filter(group => !group[0].timed);
    assert.deepEqual([...new Set(tasks.map(t => t.file))].sort(), files.sort());
    for (const file of files) {
      const slices = tasks.filter(t => t.file === file).map(t => t.slice || '1/1');
      assert.deepEqual(slices.sort(), slices.map((_, i) => (i + 1) + '/' + slices.length).sort(), file);
      const ordinary = tasks.filter(t => t.file === file && !t.timed);
      const workers = ordinaryGroups.filter(g => g.some(t => t.file === file));
      assert.equal(workers.length, Math.min(ordinary.length, ordinaryGroups.length), file);
    }
    // Local runs with fewer workers still get all of the cases.
    assert.equal(plan(suite, files, 1)[0].length, tasks.length);
  });
}

test('slicing a file runs each case once with its hooks, and a failing case fails its part', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ci-parts-'));
  t.after(() => fs.rmSync(folder, { force: true, recursive: true }));
  const file = path.join(folder, 'cases.test.js');
  const helper = require.resolve('../../test/helpers/ci-cases');
  fs.writeFileSync(file, `
    const { test, timed, before, after } = require(${JSON.stringify(helper)});
    let ready = false;
    before(() => { ready = true; });
    after(() => console.log('finished hooks'));
    for (let i = 0; i < 13; i++) (i === 3 || i === 10 ? timed : test)('number ' + i, () => {
      if (!ready) throw Error('missing before');
      console.log('visited ' + i);
      if (i === 5) throw Error('intentional failure');
    });
  `);
  for (const separate of [false, true]) {
    const seen = [];
    for (let i = 1; i <= 4; i++) {
      const run = spawnSync(process.execPath, ['--test', '--test-reporter=spec', file],
        { env: taskEnv({ slice: i + '/4', separate }), encoding: 'utf8' });
      assert.equal(run.status, i === (separate ? 3 : 2) ? 1 : 0, run.stdout + run.stderr);
      assert.match(run.stdout, /finished hooks/);
      const visited = Array.from(run.stdout.matchAll(/visited (\d+)/g), m => +m[1]);
      if (separate && i === 4) assert.deepEqual(visited, [3, 10]);
      seen.push(...visited);
    }
    assert.deepEqual(seen.sort((a, b) => a - b), Array.from({ length: 13 }, (_, i) => i));
  }
  for (const invalid of ['0/2', '1/0', '3/2', '', 'wrong']) assert.throws(() => parsePart(invalid));
});

test('all screen, size and theme combinations appear exactly once, even with uneven groups', () => {
  const parts = matrix('screens'), screens = Array.from({ length: 49 }, (_, i) => 'screen-' + i);
  const sizes = ['small', 'laptop', 'desktop'], themes = ['light', 'dark'];
  const expected = screens.flatMap(s => sizes.flatMap(z => themes.map(t => [s, z, t].join('.'))));
  for (const count of new Set([parts.length, 1, 3, 6, 12])) for (const jobs of [1, 4, 5, 8]) {
    const seen = [];
    for (let part = 1; part <= count; part++) {
      const { groups, views } = screenPlan(screens, sizes, themes, [part, count], jobs);
      if (count === 3) assert.equal(views.reduce((n, v) => n + sizes.indexOf(v.size), 0), 2);
      for (const view of groups.flat()) for (const s of view.screens) seen.push([s, view.size, view.theme].join('.'));
    }
    assert.deepEqual(seen.sort(), expected.sort());
  }
  assert.throws(() => screenPlan(screens, sizes, themes, [1, 7], 1), /multiple/);
  assert.throws(() => screenPlan(screens, sizes, themes, [1, 3], 0), /invalid/);
});

test('All checks requires every job and both pairs of checks still run in order', () => {
  const jobs = [...workflow.matchAll(/^  ([\w-]+):\n    name: /gm)].map(m => m[1]).filter(id => id !== 'all');
  const all = workflow.split('\n  all:\n')[1];
  assert.match(all, /name: All checks\n    if: always\(\)/);
  assert.deepEqual(all.match(/needs: \[(.+)\]/)[1].split(', ').sort(), jobs.sort());
  for (const id of jobs) assert.ok(all.includes('[ "${{ needs.' + id + '.result }}" = success ]'), id);
  const saved = workflow.split('\n  saved-work:\n')[1].split('\n  next:\n')[0];
  assert.match(saved, /node test\/tools\/saved-work\.js --against "\$AGAINST"[\s\S]+node test\/tools\/speed\.js/);
  const next = workflow.split('\n  next:\n')[1].split('\n  next-browser:\n')[0];
  assert.match(next, /node test\/tools\/rehearsal\.js --from "\$SINCE"[\s\S]+npm run next:test[\s\S]+npm run next:shots/);
  assert.doesNotMatch(workflow, /continue-on-error/);
});

test('All checks rejects a missing browser worker and enforces the retry limit across workers', () => {
  const parts = matrix('next-browser');
  const declared = Array.from(workflow.matchAll(/^      part(\d+): \$\{\{ steps\.browser\.outputs\.part(\d+) \}\}$/gm), m => [+m[1], +m[2]]);
  assert.deepEqual(declared, parts.map(i => [i, i]));
  const gate = workflow.match(/node <<'NODE'\n([\s\S]+?)\n +NODE/)[1];
  function check(retries, ids = parts) {
    const reports = ids.map((part, i) => JSON.stringify({ part, total: parts.length, retried: retries[i] || [] }));
    runInNewContext(gate, { process: { env: { PARTS: JSON.stringify(reports) } } });
  }
  check([]);
  check([[0], [0], [3], [1], [4], [2], [5]]);  // repeats of one file count once
  assert.throws(() => check([[0], [3], [6]]), /Too many/);
  assert.throws(() => check([], parts.slice(1)), /Missing/);
  assert.throws(() => check([], [2, ...parts.slice(1)]), /Missing/);
  assert.throws(() => check([], [0, ...parts.slice(1)]), /Missing/);
  assert.throws(() => check([], [parts.length + 1, ...parts.slice(1)]), /Missing/);
});
