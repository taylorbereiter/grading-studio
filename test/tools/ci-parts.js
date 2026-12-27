// CI only. Discover files on disk as usual. Times are scheduling weights
// in seconds on GitHub. A new file always runs, even if absent
// from ci-times.json. Only files using helpers/ci-cases can be subdivided.
// During a solo retry one test occupies the whole four-slot worker.
// Reserve that time for Classic video (18 + 4 × 13) and the second
// class-units group (19 + 4 × 9). Both still have to pass.
const fs = require('node:fs'), path = require('node:path');
const times = require('./ci-times.json');

function parsePart(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value || '');
  if (!match || +match[1] < 1 || +match[1] > +match[2] || !Number.isSafeInteger(+match[2]))
    throw new Error('Expected a part such as 2/3, got ' + value);
  return [+match[1], +match[2]];
}
const casePart = (index, count) => index % count + 1;

function plan(suite, files, count) {
  if (!Number.isSafeInteger(count) || count <= 0 || count > files.length) throw new Error('Invalid number of parts: ' + count);
  const tasks = [], timings = [];
  for (const file of files) {
    const key = path.basename(file, '.test.js');
    // A number estimates a whole file. An array lists the estimates of its
    // independent groups, in order. Every entry makes exactly one task.
    const estimate = Object.hasOwn(times[suite], key) ? times[suite][key] : 30;
    const weights = [].concat(estimate);
    if (!weights.length || weights.some(w => !Number.isSafeInteger(w) || w <= 0))
      throw new Error('Invalid time estimate for ' + key);
    if (weights.length > 1 && !fs.readFileSync(file, 'utf8').includes("helpers/ci-cases')"))
      throw new Error('This file has no separate case runner: ' + file);
    const sensitive = suite === 'browser' && times.timing.includes(key);
    const separate = sensitive && weights.length > 1;
    for (const [i, weight] of weights.entries()) {
      const timed = sensitive && i === weights.length - 1;
      (timed ? timings : tasks).push({ file, slice: weights.length === 1 ? '' : (i + 1) + '/' + weights.length, weight, separate, timed });
    }
  }
  // Start long files first. Put the next one on the computer with the least
  // work booked so far. Ties use discovery order, identical on every runner.
  // Connection and update checks have wall-clock limits. Reserve one machine
  // alone so unrelated PDF, video and browser work can't consume that time.
  const dedicated = timings.length && count > 1;
  const parts = Array.from({ length: dedicated ? count - 1 : count }, () => ({ total: 0, tasks: [] }));
  for (const task of tasks.sort((a, b) => b.weight - a.weight)) {
    // Slow imports and other expensive setup affect every slice of a file.
    // Spread that cost over different machines while there is a choice.
    const fresh = parts.filter(p => !p.tasks.some(t => t.file === task.file));
    const part = (fresh.length ? fresh : parts).reduce((a, b) => a.total <= b.total ? a : b);
    part.tasks.push(task);
    part.total += task.weight;
  }
  if (dedicated) parts.push({ tasks: timings });
  else parts[0].tasks.push(...timings);
  return parts.map(p => p.tasks);
}

function taskEnv(task) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  if (task.slice) env.GS_CASE_PART = task.slice;
  else delete env.GS_CASE_PART;
  if (task.separate) env.GS_TIMING_GROUP = '1';
  else delete env.GS_TIMING_GROUP;
  return env;
}
// Assign whole views first. If there are more workers than views, share the
// screens of each view evenly. Each old/new pair stays on the same worker.
function screenPlan(screens, sizes, themes, [part, count], jobs) {
  // Large desktop pictures take longest. Pair them with the smallest ones.
  const all = themes.flatMap((theme, i) => (i % 2 ? [...sizes].reverse() : sizes).map(size => ({ theme, size })));
  const views = all.filter((_, i) => i % count === (part - 1) % all.length);
  if (count > all.length) {
    if (count % all.length) throw new Error('Use a multiple of the number of views');
    screens = screens.filter((_, i) => i % (count / all.length) === Math.floor((part - 1) / all.length));
  }
  if (!screens.length || !views.length || !Number.isSafeInteger(jobs) || jobs < 1)
    throw new Error('No matching screens or invalid --part/--jobs');
  const nJobs = Math.min(jobs, screens.length);
  const groups = Array.from({ length: nJobs }, (_, j) => views.map(view => ({
    ...view, screens: screens.filter((_, i) => i % nJobs === j),
  })));
  return { views, groups, screens };
}
const label = task => path.basename(task.file) + (task.slice ? ' [' + task.slice + ']' : '');
module.exports = { parsePart, casePart, plan, taskEnv, label, screenPlan };
