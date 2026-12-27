// npm test: runs every test file, a few at a time, and says plainly what failed.
//   node test/tools/run.js                 every file in test/
//   node test/tools/run.js marking shell   only the files whose names contain one of these words
//   JOBS=1 node test/tools/run.js          one file at a time (the default is one fewer than the processors, up to 4)
//   node test/tools/run.js --base classic  the current app's pages from that folder (classic/, the default since the switch)
// Each file gets its own Chrome with a throwaway profile, so files can't disturb each other. A file that fails while
// others were running is run once more on its own: if it passes then, it is listed under "passed on a second try"
// so a test that depends on timing is seen, and the run still counts as failed if it fails alone.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { parsePart, plan, classicPart, taskEnv, label } = require('./ci-parts');
const ROOT = path.join(__dirname, '..', '..'), DIR = path.join(ROOT, 'test');
// --base <folder>: where the current app's built pages are (classic/ since the switch, test/helpers/base.js).
{ const i = process.argv.indexOf('--base'); if (i > 0 && process.argv[i + 1]) process.env.GS_BASE = process.argv[i + 1]; }
const words = process.argv.slice(2).filter((a, i, l) => !a.startsWith('-') && l[i - 1] !== '--part' && l[i - 1] !== '--base');
// --part 2/3 runs every third file, starting with the second: for sharing the files between computers that run at once.
const part = parsePart(process.argv.includes('--part') ? process.argv[process.argv.indexOf('--part') + 1] : '1/1');
const all = fs.readdirSync(DIR).filter(f => f.endsWith('.test.js')).sort();
const balanced = process.argv.includes('--balanced');
const share = process.argv.find(a => /^--(screen|test)-workers=/.test(a));
function assign() {
  if (!balanced) return all.filter((f, i) => i % part[1] === part[0] - 1).map(file => ({ file: path.join(DIR, file) }));
  const paths = all.map(f => path.join(DIR, f));
  if (!share) return plan('classic', paths, part[1])[part[0] - 1];
  const screens = share.startsWith('--test-workers='), other = Number(share.split('=')[1]);
  // Check committed content, just as the screenshot job does. A missing
  // comparison revision is a failure. Every worker reports its choice.
  const against = process.env.AGAINST || 'origin/main';
  const diff = require('node:child_process').execFileSync('git',
    ['diff', '--name-only', against, 'HEAD', '--', 'classic/index.html', 'classic/planner.html'], { cwd: ROOT });
  const { report, tasks } = classicPart(paths, part, other, screens, !diff.length);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'part' + part[0] + '=' + JSON.stringify(report) + '\n');
  if (screens && !report.same) {
    console.log('Classic changed. The build and test workers cover all test groups while these workers compare both builds.');
    process.exit(0);
  }
  return tasks;
}
const assigned = assign();
const files = assigned.filter(t => !words.length || words.some(w => path.basename(t.file).includes(w)));
// Each file drives a Chrome of its own, which takes more than one processor at busy moments. One fewer at a time than
// there are processors keeps tests that depend on timing steady.
const JOBS = process.env.JOBS === undefined ? Math.max(1, Math.min(4, os.cpus().length - 1)) : Number(process.env.JOBS);
if (!Number.isSafeInteger(JOBS) || JOBS < 1) throw new Error('JOBS takes a positive whole number');
const LOGS = path.join(ROOT, 'out', 'test-logs');
fs.rmSync(LOGS, { recursive: true, force: true }); fs.mkdirSync(LOGS, { recursive: true });

function runFile(task, tag = '') {
  return new Promise(resolve => {
    const f = label(task), stem = path.basename(task.file, '.test.js') + (task.slice ? '-' + task.slice.replace('/', '-') : '');
    const t0 = Date.now(), log = path.join(LOGS, stem + tag + '.log'), out = fs.createWriteStream(log);
    const p = spawn(process.execPath, ['--test', '--test-reporter=spec', '--test-concurrency=1', '--test-timeout=300000', task.file], { cwd: ROOT, env: taskEnv(task), stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.pipe(out, { end: false }); p.stderr.pipe(out, { end: false });
    p.on('close', code => out.end(() => resolve({ f, task, ok: code === 0, secs: Math.round((Date.now() - t0) / 1000), log })));
  });
}
// The names of the tests that failed in a file's log, for the summary.
function failedNames(log) {
  const t = fs.readFileSync(log, 'utf8'), names = [];
  for (const m of t.matchAll(/^✖ (.+?)(?: \([\d.]+ms\))?$/gm)) if (!names.includes(m[1])) names.push(m[1]);
  return names.filter(n => !/\.test\.js$/.test(n) && n !== 'failing tests:');
}
// What the first failed test in a log said, for the summary: enough to see why without opening the log.
function firstError(log) {
  const t = fs.readFileSync(log, 'utf8'), i = t.indexOf('✖ failing tests:');
  if (i < 0) return '';
  return t.slice(i).split('\n').slice(2, 30).filter(l => !/node:internal|^\s*$/.test(l)).map(l => '      ' + l.trimEnd().slice(0, 300)).join('\n');
}
(async () => {
  if (!files.length) { console.error('No test files match ' + words.join(', ')); process.exit(1); }
  const t0 = Date.now(), queue = files.slice(), done = [];
  console.log('Running ' + files.length + (balanced ? ' test groups' : ' test file' + (files.length === 1 ? '' : 's')) + ', ' + JOBS + ' at a time.');
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    for (let task; (task = queue.shift());) { const r = await runFile(task); done.push(r); console.log((r.ok ? '  ok    ' : '  FAIL  ') + r.f + '  ' + r.secs + 's'); }
  }));
  const again = [], failed = [];
  for (const r of done.filter(r => !r.ok).sort((a, b) => a.f.localeCompare(b.f))) {
    if (JOBS === 1 || files.length === 1) { failed.push(r); continue; }
    console.log(firstError(r.log));
    console.log('  again ' + r.f + ' on its own…');
    const r2 = await runFile(r.task, '.again');
    (r2.ok ? again : failed).push(Object.assign(r2, { first: failedNames(r.log) }));
  }
  const mins = ((Date.now() - t0) / 60000).toFixed(1);
  let sum = '';
  if (again.length) sum += '\nPassed on a second try, on their own (timing under load):\n' + again.map(r => '  ' + r.f + (r.first.length ? ': ' + r.first.join('; ') : '')).join('\n') + '\n';
  if (failed.length) sum += '\nFAILED:\n' + failed.map(r => '  ' + r.f + '\n' + failedNames(r.log).map(n => '    ✖ ' + n).join('\n') + '\n' + firstError(r.log) + '\n    log: ' + path.relative(ROOT, r.log)).join('\n') + '\n';
  const unit = balanced ? ' groups' : ' files';
  sum += '\n' + (failed.length ? failed.length + ' of ' + files.length + unit + ' failed' : 'All ' + files.length + unit + ' passed') + ' in ' + mins + ' min.';
  console.log(sum);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Tests\n```\n' + sum.trim() + '\n```\n');
  process.exit(failed.length ? 1 : 0);
})();
