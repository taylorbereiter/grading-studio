// Build-graph test for the Time / Focus module split (students/focus-write.js, app/focus/data.js):
// Built dist/meta.json proves screens/time.jsx stays on the read-only Focus modules and does not reach
// app/focus/aside.jsx, app/focus/start.jsx, students/focus-write.js, students/undo.js, or planning/write.js,
// and screens/home.jsx does not reach the Focus write/editor modules either.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..', '..');

test('time.jsx and home.jsx route graphs stay free of Focus write/editor modules', () => {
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
  const inputsOf = screen => {
    const entry = outs.find(x => (x.o.entryPoint || '').endsWith(screen));
    assert.ok(entry, screen + ' entry chunk exists');
    return [...all(entry.f)].flatMap(f => Object.keys(byF[f].inputs || {}));
  };

  const timeInputs = inputsOf('next/src/app/screens/time.jsx');
  assert.ok(timeInputs.some(i => i.endsWith('next/src/students/focus.js')), 'time.jsx uses students/focus.js');
  assert.ok(timeInputs.some(i => i.endsWith('next/src/app/focus/data.js')), 'time.jsx uses app/focus/data.js');
  for (const forbidden of [
    'next/src/app/focus/aside.jsx',
    'next/src/app/focus/start.jsx',
    'next/src/students/focus-write.js',
    'next/src/students/undo.js',
    'next/src/planning/write.js',
  ]) {
    assert.ok(!timeInputs.some(i => i.endsWith(forbidden)), 'time.jsx must not pull ' + forbidden);
  }

  const homeInputs = inputsOf('next/src/app/screens/home.jsx');
  for (const forbidden of [
    'next/src/app/focus/aside.jsx',
    'next/src/app/focus/start.jsx',
    'next/src/students/focus-write.js',
    'next/src/students/undo.js',
  ]) {
    assert.ok(!homeInputs.some(i => i.endsWith(forbidden)), 'home.jsx must not pull ' + forbidden);
  }
});
