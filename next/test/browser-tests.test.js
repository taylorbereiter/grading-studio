// The runner GitHub uses for the browser tests (next/tools/browser-tests.js): a file that fails is tried once more.
// Passing the second time must not block a change but must be listed; failing twice, or many files failing, must block.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');

const TOOL = path.join(__dirname, '..', 'tools', 'browser-tests.js'), FIX = path.join(__dirname, 'fixtures', 'browser-tests');
const fix = name => path.join(FIX, name + '.fixture.js');
function run(names, extra = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-runner-test-')), summary = path.join(dir, 'summary.md');
  const env = { ...process.env, GS_FIXTURE_MARK: path.join(dir, 'mark'), GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: path.join(dir, 'output') };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [TOOL, ...extra, ...names.map(fix)], { env, encoding: 'utf8' });
  const out = { code: r.status, text: r.stdout + r.stderr, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '' };
  if (fs.existsSync(env.GITHUB_OUTPUT)) out.report = fs.readFileSync(env.GITHUB_OUTPUT, 'utf8').trim();
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

test('every file passing is a pass with nothing listed', () => {
  const r = run(['steady']);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /all 1 files passed/);
  assert.equal(r.summary, '');
});

test('a test that passes on the second try does not block, and is listed as unsteady by name', () => {
  const r = run(['steady', 'unsteady']);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /::warning file=next\/test\/fixtures\/browser-tests\/unsteady\.fixture\.js,title=Unsteady test \(passed on the second try\)::times out once \| then passes/);
  assert.doesNotMatch(r.text, /::error/);
  assert.match(r.summary, /Unsteady browser tests/);
  assert.match(r.summary, /times out once \\\| then passes/);
  assert.doesNotMatch(r.summary, /passes beside it|failed twice/);
});

test('a test that fails twice blocks, even beside an unsteady one', () => {
  const r = run(['unsteady', 'broken', 'steady']);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /::error file=next\/test\/fixtures\/browser-tests\/broken\.fixture\.js,title=Failed twice::is really broken/);
  assert.match(r.text, /::warning file=[^:]*unsteady\.fixture\.js/);
  assert.match(r.summary, /Browser tests that failed twice/);
  assert.match(r.summary, /is really broken/);
});

test('parallel parts report the original file index, and still block a persistent failure', () => {
  const options = ['--balanced', '--part', '1/2', '--jobs', '2'];
  const a = run(['steady', 'steady', 'unsteady'], options);
  assert.equal(a.code, 0, a.text);
  assert.equal(a.report, 'part1=' + JSON.stringify({ part: 1, total: 2, retried: [2] }));
  assert.match(a.summary, /Unsteady browser tests/);
  const b = run(['steady', 'steady', 'broken'], options);
  assert.equal(b.code, 1, b.text);
  assert.match(b.text, /Failed twice/);
  assert.equal(run(['steady'], ['--jobs', '0']).code, 2);
});

test('the parts share the files between them: each file is in exactly one part', () => {
  // steady, steady, broken: part 1/2 takes the first and third, part 2/2 the second
  const one = run(['steady', 'steady', 'broken'], ['--part', '1/2']), two = run(['steady', 'steady', 'broken'], ['--part', '2/2']);
  assert.equal(one.code, 1, one.text);
  assert.match(one.text, /1 of 2 files failed/);
  assert.equal(two.code, 0, two.text);
  assert.match(two.text, /all 1 files passed/);
  assert.equal(run(['steady'], ['--part', '3/2']).code, 2);
});

test('more failing files than the limit block at once, with no second try', () => {
  const r = run(['unsteady', 'broken'], ['--max', '1']);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /too many to be slow tests/);
  assert.doesNotMatch(r.text, /second try|Trying/);
  // the unsteady file was not run again, so it is reported as failed, not waved through
  assert.match(r.text, /::error file=[^:]*unsteady\.fixture\.js,title=Failed::times out once/);
});
