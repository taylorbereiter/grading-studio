// Unit tests for Calendar & Planner indexing and clock formatting cache (app/plan/lessons.js, app/screens/calendar.jsx):
// - periods() matches engine(p).meetingsOn() across weekdays, days off, unsorted/tied start times, invalid dow, and missing setup.
// - eventsOn() preserves exact saved order across interleaved single-day and multi-day events and boundary dates.
// - indexClasses() preserves first-match normalized class lookup (byNameKey) and first-match course colour (courseColor).
// - indexWork() groups due items and todos by day without mutating inputs.
// - clock() caches per (locale, time) and updates cleanly when the locale changes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild');

const SRC = path.join(__dirname, '..', 'src');
const tmpDirs = [];
process.on('exit', () => { for (const d of tmpDirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });

async function importBundled(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cal-idx-'));
  tmpDirs.push(dir);
  const out = path.join(dir, 'mod.mjs');
  await esbuild.build({
    stdin: { contents: code, resolveDir: SRC, loader: 'jsx' },
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    mainFields: ['module', 'main'],
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    loader: { '.json': 'json', '.webp': 'dataurl', '.woff2': 'dataurl' },
    plugins: [{
      name: 'test-virtuals',
      setup(b) {
        b.onResolve({ filter: /^pdfjs-worker-text$/ }, () => ({ path: 'pdfjs-worker-text', namespace: 'v' }));
        b.onLoad({ filter: /^pdfjs-worker-text$/, namespace: 'v' }, () => ({ contents: 'export default "";', loader: 'js' }));
        b.onResolve({ filter: /^pdfjs-dist(\/.*)?$/ }, () => ({ path: 'pdfjs-dist', namespace: 'v' }));
        b.onLoad({ filter: /^pdfjs-dist$/, namespace: 'v' }, () => ({ contents: 'export const getDocument = () => {}; export default { getDocument };', loader: 'js' }));
      },
    }],
    define: { __GS_LANGS_JSON__: '"[]"', __GS_DATA_V__: '1', __GS_APP_VERSION__: '"test"', __GS_GCID__: '""', __GS_MOVE__: 'null', __GS_CSS_MAP_JSON__: '"{\\"CSS_ORDER\\":[],\\"LAZY_CSS\\":[],\\"CSS_FILES\\":{},\\"CHUNK_CSS\\":{},\\"PART_CSS\\":{}}"' },
  });
  return import(pathToFileURL(out).href);
}

test('periods() matches engine(p).meetingsOn() across weekdays, ties, days off, invalid dow, and empty setup', async () => {
  const mod = await importBundled(`
    export { periods, dayOff, classOf, lessonsOn, plus } from './app/plan/lessons.js';
    export { engine } from './planning/engine.js';
  `);
  const p = {
    setup: {
      classes: [
        { id: 'c1', name: 'English 9A', color: '#1F6FB2', meets: [{ dow: 1, start: '10:30', end: '11:30' }, { dow: 1, start: '09:00', end: '10:00' }, { dow: 3, start: '09:00', end: '10:00' }] },
        { id: 'c2', name: 'English 9B', color: '#0E7C86', meets: [{ dow: 1, start: '09:00', end: '10:00' }, { dow: 5, start: '14:00', end: '15:00' }] },
        { id: 'c3', name: 'Weird Meet', color: '#7048C0', meets: [{ dow: 1.5, start: '08:00' }, { dow: 9, start: '08:00' }, { dow: -1, start: '08:00' }, { dow: 0, start: '11:00' }] },
      ],
      daysOff: [{ date: '2026-10-28', label: 'Staff day' }, { date: '2026-10-28', label: 'Duplicate ignored' }],
      events: [],
    },
    lessons: [],
  };
  const E = mod.engine(p);
  for (let i = 0; i < 7; i++) {
    const day = mod.plus('2026-10-25', i); // Sun..Sat covering day off 2026-10-28 (Wed)
    const got = mod.periods(p, day);
    const want = E.meetingsOn(day);
    assert.deepEqual(got, want, 'periods matches meetingsOn on ' + day);
  }
  assert.equal(mod.dayOff(p, '2026-10-28').label, 'Staff day', 'first-match dayOff preserved');
  assert.equal(mod.classOf(p, 'c2').name, 'English 9B');
  // Mutating returned array does not corrupt cached index
  const mon1 = mod.periods(p, '2026-10-26');
  const origLen = mon1.length;
  mon1.push({ c: { id: 'fake' }, m: { start: '23:59' }, date: '2026-10-26' });
  assert.equal(mod.periods(p, '2026-10-26').length, origLen);
  assert.deepEqual(mod.periods(null, '2026-10-26'), []);
  assert.deepEqual(mod.periods({}, '2026-10-26'), []);
  // Null entries in setup.classes or meets are tolerated cleanly without throwing
  const pSparse = { setup: { classes: [null, { id: 'c9', name: 'Sparse', meets: [null, { dow: 1, start: '09:00' }] }], daysOff: [], events: [] }, lessons: [] };
  assert.equal(mod.periods(pSparse, '2026-10-26').length, 1);
});

test('eventsOn() preserves saved order across interleaved single-day and multi-day events', async () => {
  const mod = await importBundled(`export { eventsOn } from './app/plan/lessons.js';`);
  const evs = [
    { id: 'e1', date: '2026-10-27', label: 'Single first' },
    { id: 'e2', date: '2026-10-26', to: '2026-10-28', label: 'Range second' },
    { id: 'e3', date: '2026-10-27', label: 'Single third' },
    { id: 'e4', date: '2026-10-27', to: '2026-10-29', label: 'Range starts today fourth' },
    { id: 'e5', date: '2026-10-25', to: '2026-10-27', label: 'Range ends today fifth' },
    { id: 'e6', date: '2026-10-27', label: 'Single sixth' },
    { id: 'e7', date: '2026-10-30', label: 'Other day' },
    null,
  ];
  const p = { setup: { classes: [], daysOff: [], events: evs }, lessons: [] };
  const linear = day => evs.filter(e => e && (e.date === day || (e.to && e.date <= day && day <= e.to)));
  for (const day of ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30']) {
    assert.deepEqual(mod.eventsOn(p, day), linear(day), 'exact saved order on ' + day);
  }
  assert.deepEqual(mod.eventsOn(p, '2026-10-27').map(e => e.id), ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']);
  // Single-day only fast path
  const pSingle = { setup: { classes: [], daysOff: [], events: [{ id: 's1', date: '2026-10-27' }, { id: 's2', date: '2026-10-27' }] }, lessons: [] };
  assert.deepEqual(mod.eventsOn(pSingle, '2026-10-27').map(e => e.id), ['s1', 's2']);
  assert.deepEqual(mod.eventsOn(pSingle, '2026-10-28'), []);
});

test('indexClasses(), indexWork(), and clock() preserve first-match lookup, grouping, and locale-aware formatting', async () => {
  const mod = await importBundled(`
    export { clock, indexClasses, indexWork } from './app/screens/calendar.jsx';
    export { useLanguage, date } from './i18n/t.js';
    export { toneOf } from './app/colors.js';
    export { nameKey } from './planning/plan.js';
  `);
  // First-match normalized class name & course color (matching Array.prototype.find)
  const classes = [
    { id: 'c1', name: 'Grade 9-A', course: 'Grade 9', color: '#1F6FB2' },
    { id: 'c2', name: 'Grade 9 A', course: 'Grade 9', color: '#0E7C86' },
    { id: 'c3', name: 'Grade 10', color: '#7048C0' },
  ];
  const ci = mod.indexClasses(classes);
  assert.equal(ci.byNameKey.get(mod.nameKey('grade 9 a')).id, 'c1', 'first-match class wins on normalized name collision');
  assert.equal(ci.courseColor.get('Grade 9'), mod.toneOf('#1F6FB2'), 'first-match course color wins');
  assert.deepEqual(ci.byCourse.get('Grade 9').map(c => c.id), ['c1', 'c2']);
  assert.deepEqual(ci.byCourse.get('Grade 10').map(c => c.id), ['c3']);

  // indexWork groups by day without mutating inputs
  const due = [{ name: 'Essay', cls: 'Grade 9-A', day: '2026-10-27' }, { name: 'Quiz', cls: 'Grade 10', day: '2026-10-27' }];
  const todos = [{ text: 'Print', day: '2026-10-27', done: false }];
  const wi = mod.indexWork({ due, todos });
  assert.equal(wi.dueByDay.get('2026-10-27').length, 2);
  assert.equal(wi.dueByDay.get('2026-10-27')[0]._nk, mod.nameKey('Grade 9-A'));
  assert.equal('_nk' in due[0], false, 'input due objects are not mutated');
  assert.deepEqual(wi.todoByDay.get('2026-10-27'), todos);

  // clock() matches direct date() formatting and respects locale changes
  mod.useLanguage('en');
  const enRef = mod.date(new Date(2000, 0, 1, 14, 30), { hour: 'numeric', minute: '2-digit' });
  assert.equal(mod.clock('14:30'), enRef);
  assert.equal(mod.clock('14:30'), enRef); // cache hit
  assert.equal(mod.clock(''), '');
  assert.equal(mod.clock('bad'), '');
  mod.useLanguage('de', { '@locale': 'de' });
  const deRef = mod.date(new Date(2000, 0, 1, 14, 30), { hour: 'numeric', minute: '2-digit' });
  assert.equal(mod.clock('14:30'), deRef);
  mod.useLanguage('en');
});
