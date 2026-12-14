// Build-graph test for the Mark Out / Name-hiding module split (engines/ganon.js):
// Built dist/meta.json proves screens/mark-out.jsx uses engines/ganon.js and does not reach
// engines/gdraw.js or engines/stickers.js, and engines/ganon.js itself stays free of gdraw.js/stickers.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..', '..');

test('mark-out.jsx route graph uses ganon.js and excludes gdraw.js and stickers.js', () => {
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

  const outEntry = outs.find(x => (x.o.entryPoint || '').endsWith('next/src/app/screens/mark-out.jsx'));
  assert.ok(outEntry, 'mark-out.jsx entry chunk exists');
  const outInputs = [...all(outEntry.f)].flatMap(f => Object.keys(byF[f].inputs || {}));
  assert.ok(outInputs.some(i => i.endsWith('next/src/engines/ganon.js')), 'mark-out.jsx uses engines/ganon.js');
  for (const forbidden of ['next/src/engines/gdraw.js', 'next/src/engines/stickers.js']) {
    assert.ok(!outInputs.some(i => i.endsWith(forbidden)), 'mark-out.jsx must not pull ' + forbidden);
  }

  const anonChunk = outs.find(x => Object.keys(x.o.inputs || {}).some(i => i.endsWith('next/src/engines/ganon.js')));
  assert.ok(anonChunk, 'engines/ganon.js chunk exists');
  const anonInputs = [...loads(anonChunk.f)].flatMap(f => Object.keys(byF[f].inputs || {}));
  for (const forbidden of ['next/src/engines/gdraw.js', 'next/src/engines/stickers.js']) {
    assert.ok(!anonInputs.some(i => i.endsWith(forbidden)), 'engines/ganon.js must not pull ' + forbidden);
  }
});
