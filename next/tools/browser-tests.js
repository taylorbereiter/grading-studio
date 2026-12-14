// Runs the new app's browser tests for GitHub (.github/workflows/checks.yml), one file at a time as `npm run next:browser`
// does, and gives a file that failed one more try. GitHub's computers are slow enough that a test now and then runs out
// of time with nothing wrong; one such test used to block a change and cost a twenty-minute run.
//   passes the second time   the change is not blocked, and the test is listed as unsteady (a warning on the run and a
//                            table in its summary), so it still gets looked at: some unsteady tests are real faults
//   fails twice              blocked, as before
//   many files fail          blocked without a second try: that is a broken change, not a slow computer
// node next/tools/browser-tests.js [--max 4] [--part 2/3] [file ...]     (no files: every next/test/browser/*.test.js)
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..'), DIR = path.join(ROOT, 'next', 'test', 'browser');
const args = process.argv.slice(2);
let max = 4;
const at = args.indexOf('--max');
if (at >= 0) { max = Number(args[at + 1]); args.splice(at, 2); }
if (!Number.isInteger(max) || max < 0) { console.error('--max takes a whole number'); process.exit(2); }
// --part 2/3: every third file, starting with the second, so three computers can share the files between them. Taking
// them in turn spreads the long families (mark-*, drive-*) across the parts.
let part = null;
const pt = args.indexOf('--part');
if (pt >= 0) {
  const m = /^(\d+)\/(\d+)$/.exec(args[pt + 1] || ''); args.splice(pt, 2);
  if (!m || +m[1] < 1 || +m[1] > +m[2]) { console.error('--part takes a share such as 2/3'); process.exit(2); }
  part = [+m[1], +m[2]];
}
let files = args.length ? args.map(f => path.resolve(f)) : fs.readdirSync(DIR).filter(f => f.endsWith('.test.js')).sort().map(f => path.join(DIR, f));
if (part) files = files.filter((f, i) => i % part[1] === part[0] - 1);
if (!files.length) { console.error('No browser test files found.'); process.exit(2); }

const shown = f => path.relative(ROOT, f).split(path.sep).join('/');
// A test run started from inside another test run does nothing, so this must not look like one.
const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-browser-tests-'));

// One file, as `node --test` runs it. The words go to the log as they come; the names of the tests that failed are read
// from a second, plain report.
function run(file, n) {
  const tap = path.join(tmp, 'try' + n + '-' + path.basename(file) + '.tap');
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=tap', '--test-reporter-destination=' + tap, file], { cwd: ROOT, env, stdio: 'inherit' });
  let tests = [];
  try { tests = fs.readFileSync(tap, 'utf8').split(/\r?\n/).filter(l => /^not ok \d+/.test(l)).map(l => l.replace(/^not ok \d+ - /, '').replace(/ # (TODO|SKIP).*$/, '')); } catch {}
  return { ok: r.status === 0, tests };
}

const first = [];
for (const f of files) { const r = run(f, 1); if (!r.ok) first.push({ file: f, tests: r.tests }); }

const names = x => (x.tests.length ? x.tests : ['(the file did not finish)']);
const say = (kind, title, x) => { for (const t of names(x)) console.log('::' + kind + ' file=' + shown(x.file) + ',title=' + title + '::' + t.replace(/\r?\n/g, ' ')); };
const done = code => { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(code); };

if (!first.length) { console.log('\nBrowser tests: all ' + files.length + ' files passed.'); done(0); }
if (first.length > max) {
  console.log('\nBrowser tests: ' + first.length + ' files failed. That is too many to be slow tests, so none is tried again.');
  for (const x of first) say('error', 'Failed', x);
  done(1);
}

console.log('\nBrowser tests: ' + first.length + ' of ' + files.length + ' files failed. Trying ' + (first.length === 1 ? 'it' : 'each') + ' once more.\n');
const unsteady = [], failed = [];
for (const x of first) {
  const r = run(x.file, 2);
  if (r.ok) unsteady.push(x); else failed.push({ file: x.file, tests: r.tests.length ? r.tests : x.tests });
}

for (const x of unsteady) say('warning', 'Unsteady test (passed on the second try)', x);
for (const x of failed) say('error', 'Failed twice', x);
if (process.env.GITHUB_STEP_SUMMARY) {
  const cell = s => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const table = (head, list) => (list.length ? ['### ' + head, '', '| File | Test |', '| --- | --- |', ...list.flatMap(x => names(x).map(t => '| `' + shown(x.file) + '` | ' + cell(t) + ' |')), ''] : []);
  const lines = [...table('Browser tests that failed twice', failed), ...table('Unsteady browser tests: failed once, passed on the second try', unsteady)];
  if (unsteady.length) lines.push('An unsteady test did not block this change. It is worth a look all the same: it may be a slow computer, or a real fault that only shows now and then.', '');
  try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n'); } catch (e) { console.error(e.message); }
}
console.log('\nBrowser tests: ' + (failed.length ? failed.length + ' file' + (failed.length === 1 ? '' : 's') + ' failed twice' : 'every file passed by the second try')
  + (unsteady.length ? '; unsteady: ' + unsteady.map(x => shown(x.file)).join(', ') : '') + '.');
done(failed.length ? 1 : 0);
