// Build-graph test for the Mark Tools / Pure Drawing module split (engines/gpaint.js):
// Built dist/meta.json proves screens/mark-tools.jsx and screens/settings-grading.jsx use engines/gpaint.js
// and do not reach engines/gdraw.js, and engines/gpaint.js and engines/gmark.js stay free of engines/gdraw.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..', '..');

test('mark-tools.jsx and settings-grading.jsx route graphs use gpaint.js and exclude gdraw.js', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'meta.json'), 'utf8'));
  const outs = Object.entries(meta.outputs).filter(([f]) => f.endsWith('.js')).map(([f, o]) => ({ f: path.basename(f), o }));
  const byF = Object.fromEntries(outs.map(x => [x.f, x.o]));
  const loads = entry => {
    const s = new Set([entry]);
    const add = o => { for (const i of o.imports || []) if (i.kind === 'import-statement') { const b = path.basename(i.path); if (byF[b] && !s.has(b)) { s.add(b); add(byF[b]); } } };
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

  for (const screen of ['next/src/app/screens/mark-tools.jsx', 'next/src/app/screens/settings-grading.jsx']) {
    const entry = outs.find(x => (x.o.entryPoint || '').endsWith(screen));
    assert.ok(entry, screen + ' entry chunk exists');
    const inputs = [...all(entry.f)].flatMap(f => Object.keys(byF[f].inputs || {}));
    assert.ok(inputs.some(i => i.endsWith('next/src/engines/gpaint.js')), screen + ' uses engines/gpaint.js');
    assert.ok(!inputs.some(i => i.endsWith('next/src/engines/gdraw.js')), screen + ' must not pull engines/gdraw.js');
  }

  for (const engine of ['next/src/engines/gpaint.js', 'next/src/engines/gmark.js']) {
    const chunk = outs.find(x => Object.keys(x.o.inputs || {}).some(i => i.endsWith(engine)));
    assert.ok(chunk, engine + ' chunk exists');
    const inputs = [...loads(chunk.f)].flatMap(f => Object.keys(byF[f].inputs || {}));
    assert.ok(!inputs.some(i => i.endsWith('next/src/engines/gdraw.js')), engine + ' must not pull engines/gdraw.js');
  }
});
