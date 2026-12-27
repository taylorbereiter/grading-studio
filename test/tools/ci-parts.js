// CI only. Discover files on disk as usual. Times are scheduling weights
// in seconds on GitHub. A new file always runs, even if absent
// from ci-times.json. Only files using helpers/ci-cases can be subdivided.
// During a solo retry one test occupies the whole four-slot worker.
// Reserve that time for Classic video (18 + 4 × 13), class-units group 2
// (19 + 4 × 9) and drive-live group 4 (48 + 4 × 21). All still have to pass.
const fs = require('node:fs'), path = require('node:path');
const times = require('./ci-times.json');

function parsePart(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value || '');
  if (!match || +match[1] < 1 || +match[1] > +match[2] || !Number.isSafeInteger(+match[2]))
    throw new Error('Expected a part such as 2/3, got ' + value);
  return [+match[1], +match[2]];
}
const casePart = (index, count) => index % count + 1;

function plan(suite, files, count, screenWorkers = 0) {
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
      const extra = times.reserve[suite][key + '.' + (i + 1)] || 0;
      (timed ? timings : tasks).push({ file, extra, slice: weights.length === 1 ? '' : (i + 1) + '/' + weights.length, weight, separate, timed });
    }
  }
  // Start long files first. Put the next one on the computer with the least
  // work booked so far. Ties use discovery order, identical on every runner.
  // Connection and update checks have wall-clock limits. Reserve one machine
  // alone so unrelated PDF, video and browser work can't consume that time.
  const dedicated = timings.length && count > 1;
  // When Classic's pages are unchanged the four screenshot workers take
  // one set of pictures. Allow 54% (about 43 of 80 seconds), so only
  // shorter groups are assigned to them after the pictures finish.
  const full = count - screenWorkers;
  const photoShare = 0.54;
  const capacity = full + (1 - photoShare) * screenWorkers;
  const reserve = screenWorkers ? Math.round(photoShare * tasks.reduce((n, t) => n + t.weight, 0) / capacity) : 0;
  const parts = Array.from({ length: dedicated ? count - 1 : count }, (_, i) => ({ total: i < full ? 0 : reserve, extra: 0, tasks: [] }));
  for (const task of tasks.sort((a, b) => b.weight - a.weight)) {
    // Slow imports and other expensive setup affect every slice of a file.
    // Spread that cost over different machines while there is a choice.
    const fresh = parts.filter(p => !p.tasks.some(t => t.file === task.file));
    // The longer tests set the running order. When filling the gaps with
    // short tests, leave room for contention and solo retries measured on
    // those workers. The reserve only affects placement, never a timeout.
    const load = p => p.total + (task.weight <= 24 ? p.extra : 0);
    const part = (fresh.length ? fresh : parts).reduce((a, b) => load(a) <= load(b) ? a : b);
    part.tasks.push(task);
    part.total += task.weight;
    part.extra += task.extra;
  }
  if (dedicated) parts.push({ tasks: timings });
  else parts[0].tasks.push(...timings);
  return parts.map(p => p.tasks);
}

// Group numbers for the two matrices are local to each matrix. All workers
// must agree on one schedule, including those taking two sets of pictures.
function classicPart(files, [part, count], other, screens, same) {
  if (!Number.isSafeInteger(other) || other < 1) throw Error('Invalid worker count');
  const tests = screens ? other : count, shots = screens ? count : other;
  const number = screens ? tests + part : part;
  const groups = plan('classic', files, tests + (same ? shots : 0), same ? shots : 0);
  const report = { part: number, total: tests + shots, tests, same };
  const tasks = screens && !same ? [] : groups[number - 1];
  return { report, tasks };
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
  // With four workers each pair takes alternating sizes (one small,
  // one laptop, one desktop), and each member takes half the screens.
  const pairs = count === 4 && all.length === 6;
  const views = pairs ? all.filter((_, i) => i % 2 === (part - 1) % 2)
    : all.filter((_, i) => i % count === (part - 1) % all.length);
  if (pairs) screens = screens.filter((_, i) => i % 2 === Math.floor((part - 1) / 2));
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
module.exports = { parsePart, casePart, plan, classicPart, taskEnv, label, screenPlan };
