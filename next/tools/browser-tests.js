// Runs the new app's browser tests for GitHub (.github/workflows/checks.yml), in separate processes and profiles,
// and gives a failing file one more try on its own. GitHub's computers are slow enough that a test now and then runs out
// of time with nothing wrong; one such test used to block a change and cost a twenty-minute run.
//   passes the second time   the change is not blocked, and the test is listed as unsteady (a warning on the run and a
//                            table in its summary), so it still gets looked at: some unsteady tests are real faults
//   fails twice              blocked, as before
//   many files fail          blocked without a second try: that is a broken change, not a slow computer
// node next/tools/browser-tests.js [--max 4] [--part 2/3] [--balanced] [--jobs 3] [file ...]
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const { parsePart, plan, taskEnv, label } = require('../../test/tools/ci-parts');

const ROOT = path.join(__dirname, '..', '..'), DIR = path.join(ROOT, 'next', 'test', 'browser');
const args = process.argv.slice(2);
let max = 4;
const at = args.indexOf('--max');
if (at >= 0) { max = Number(args[at + 1]); args.splice(at, 2); }
if (!Number.isInteger(max) || max < 0) { console.error('--max takes a whole number'); process.exit(2); }
let jobs = 1;
const jt = args.indexOf('--jobs');
if (jt >= 0) { jobs = Number(args[jt + 1]); args.splice(jt, 2); }
if (!Number.isSafeInteger(jobs) || jobs < 1) { console.error('--jobs takes a positive whole number'); process.exit(2); }
const balanced = args.includes('--balanced');
if (balanced) args.splice(args.indexOf('--balanced'), 1);
let part = [1, 1];
const pt = args.indexOf('--part');
if (pt >= 0) {
  try { part = parsePart(args[pt + 1]); } catch (e) { console.error(e.message); process.exit(2); }
  args.splice(pt, 2);
}
const all = args.length ? args.map(f => path.resolve(f)) : fs.readdirSync(DIR).filter(f => f.endsWith('.test.js')).sort().map(f => path.join(DIR, f));
const files = balanced ? plan('browser', all, part[1])[part[0] - 1]
  : all.filter((f, i) => i % part[1] === part[0] - 1).map(file => ({ file }));
if (!files.length) { console.error('No browser test files found.'); process.exit(2); }

const shown = f => path.relative(ROOT, f).split(path.sep).join('/');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-browser-tests-'));

// Keep each file's output together even when several finish at once. The
// separate TAP report gives us the names of failed tests for the summary.
let sequence = 0;
async function run(task) {
  const start = Date.now(), stem = path.join(tmp, String(++sequence)), tap = stem + '.tap', log = stem + '.log';
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=spec', '--test-reporter-destination=' + log,
      '--test-reporter=tap', '--test-reporter-destination=' + tap, task.file], { cwd: ROOT, env: taskEnv(task), stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', resolve);
  });
  console.log('\n' + label(task) + '  ' + Math.round((Date.now() - start) / 1000) + 's');
  if (fs.existsSync(log)) console.log(fs.readFileSync(log, 'utf8'));
  let tests = [];
  try { tests = fs.readFileSync(tap, 'utf8').split(/\r?\n/).filter(l => /^not ok \d+/.test(l)).map(l => l.replace(/^not ok \d+ - /, '').replace(/ # (TODO|SKIP).*$/, '')); } catch {}
  return { ok: code === 0, tests };
}

async function main() {
  const first = [];
  const queue = files.filter(task => !task.timed);
  async function check(task) {
    const r = await run(task);
    if (!r.ok) first.push({ ...task, tests: r.tests });
  }
  await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, async () => {
    for (let task; (task = queue.shift());) await check(task);
  }));
  for (const task of files.filter(task => task.timed)) await check(task);

  // Preserve the limit across the original three groups too. Only the file's
  // sorted index travels to the final job. A second failing slice counts once.
  if (balanced && process.env.GITHUB_OUTPUT) {
    const summary = { part: part[0], total: part[1], retried: first.map(x => all.indexOf(x.file)) };
    fs.appendFileSync(process.env.GITHUB_OUTPUT, 'part' + part[0] + '=' + JSON.stringify(summary) + '\n');
  }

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
    const r = await run(x);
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
}
main().catch(e => { console.error(e); process.exitCode = 1; });
