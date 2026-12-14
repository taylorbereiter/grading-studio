// Static-graph and module-split tests for Time / Focus route budget (students/focus-write.js, app/focus/data.js):
// - Built dist/meta.json proves screens/time.jsx does not reach app/focus/aside.jsx, app/focus/start.jsx,
//   students/focus-write.js, students/undo.js, or planning/write.js, keeping >6,000 B of headroom under the 60,000 B route budget.
// - students/focus.js does not reach students/undo.js or planning/write.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..');
const BUDGETS = require('../budgets.json');
const gz = f => zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'dist', f)), { level: 9 }).length;

test('time.jsx route graph excludes focus-write, focus/aside, focus/start, students/undo, and planning/write', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'meta.json'), 'utf8'));
  const outs = Object.entries(meta.outputs).filter(([f]) => f.endsWith('.js')).map(([f, o]) => ({ f: path.basename(f), o }));
  const byF = Object.fromEntries(outs.map(x => [x.f, x.o]));
  const loads = entry => {
    const s = new Set([entry]);
    const add = o => { for (const i of o.imports || []) if (i.kind === 'import-statement') { const b = path.basename(i.path); if (!s.has(b)) { s.add(b); add(byF[b]); } } };
    add(byF[entry]);
    return s;
  };
  const first = loads('main.js');
  const heic = outs.find(x => Object.keys(x.o.inputs).some(i => /libheif-js\//.test(i))).f;
  const all = entry => {
    const s = new Set([entry]);
    const add = o => { for (const i of o.imports || []) { const b = path.basename(i.path); if (b.endsWith('.js') && b !== heic && !s.has(b) && !first.has(b)) { s.add(b); add(byF[b]); } } };
    add(byF[entry]);
    return s;
  };

  const timeEntry = outs.find(x => (x.o.entryPoint || '').endsWith('next/src/app/screens/time.jsx'));
  assert.ok(timeEntry, 'time.jsx entry chunk exists');
  const chunks = [...all(timeEntry.f)];
  const inputs = chunks.flatMap(f => Object.keys(byF[f].inputs || {}));
  for (const forbidden of [
    'next/src/app/focus/aside.jsx',
    'next/src/app/focus/start.jsx',
    'next/src/students/focus-write.js',
    'next/src/students/undo.js',
    'next/src/planning/write.js',
  ]) {
    assert.ok(!inputs.some(i => i.endsWith(forbidden)), 'time.jsx must not pull ' + forbidden);
  }
  const timeGz = chunks.reduce((n, f) => n + gz(f), 0);
  assert.ok(BUDGETS.route - timeGz >= 6000, `time.jsx headroom ${BUDGETS.route - timeGz} B (${timeGz}/${BUDGETS.route}) must be >= 6000 B`);
});

test('students/focus.js stays free of students/undo.js and planning/write.js imports', () => {
  const src = fs.readFileSync(path.join(ROOT, 'next', 'src', 'students', 'focus.js'), 'utf8');
  assert.ok(!/from\s+['"]\.\/undo\.js['"]/.test(src), 'students/focus.js must not import ./undo.js');
  assert.ok(!/from\s+['"]\.\.\/planning\/write\.js['"]/.test(src), 'students/focus.js must not import ../planning/write.js');
  const wr = fs.readFileSync(path.join(ROOT, 'next', 'src', 'students', 'focus-write.js'), 'utf8');
  assert.match(wr, /export async function focusConf\(/);
  assert.match(wr, /export async function lessonReady\(/);
});
