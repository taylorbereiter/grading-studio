// Who works with whom in Partners and videos (next/src/app/mark/partners.jsx listOf): the partners picked in the box, and the ones
// already saved, make one group whoever's row it is read from. Made-up students only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild');
let listOf, dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pv-')); const outfile = path.join(dir, 'mod.mjs');
  await esbuild.build({
    stdin: { contents: "export { listOf } from './app/mark/partners.jsx';", resolveDir: path.join(__dirname, '..', 'src'), loader: 'jsx' }, outfile, bundle: true, format: 'esm', platform: 'node', mainFields: ['module', 'main'],
    jsxFactory: 'h', jsxFragment: 'Fragment', splitting: false, loader: { '.webp': 'dataurl', '.woff2': 'dataurl', '.css': 'empty' },
    // only what listOf itself reads: the other parts of the screen are never drawn here
    plugins: [{ name: 'alone', setup(b) { b.onResolve({ filter: /(ui\/index|services\/saving|vdir|peek|anonfile|who|router|gfiles|greport|ggroup|gdraw|gcore|gpaint)\.jsx?$/ }, a => ({ path: a.path, namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'module.exports = {};', loader: 'js' })); } }],
  });
  ({ listOf } = await import(pathToFileURL(outfile).href));
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const row = (k, ...mates) => ({ k, label: k, has: '', mates });
const groups = L => L.out().map(g => g.k);

test('two saved pairs joined by one tick become one group of four, not two other pairs', () => {
  const rows = [row('Mina', 'Aria'), row('Noor', 'Bram'), row('Aria', 'Mina'), row('Bram', 'Noor')], all = ['Mina', 'Noor', 'Aria', 'Bram'], L = listOf(rows);
  assert.deepEqual(groups(L), [], 'nothing to save yet');
  L.tog('Aria', 'Bram');
  for (const k of all) assert.deepEqual(L.team(k), all, k + '’s row');
  assert.deepEqual(groups(L), [all]);
  L.tog('Aria', 'Bram');
  assert.deepEqual(groups(L), [], 'taken off again, the pairs are as they were');
  assert.deepEqual(L.team('Aria'), ['Mina', 'Aria']); assert.deepEqual(L.team('Bram'), ['Noor', 'Bram']);
});
test('a partner added to a saved pair, from either one’s row', () => {
  for (const who of ['Aria', 'Mina']) {
    const L = listOf([row('Mina', 'Aria'), row('Aria', 'Mina'), row('Cleo'), row('Dov')]);
    L.tog(who, 'Cleo');
    assert.deepEqual(groups(L), [['Mina', 'Aria', 'Cleo']]); assert.deepEqual(L.team('Dov'), ['Dov']);
  }
});
