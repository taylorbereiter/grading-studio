// A file that uses <>…</> must import Fragment from preact, or the screen fails only when that branch first draws.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.jsx$/.test(e.name) ? [path.join(d, e.name)] : []);
test('every .jsx file that uses <> imports Fragment', () => {
  const bad = walk(path.join(__dirname, '..', 'src')).filter(f => { const s = fs.readFileSync(f, 'utf8'); return /<>/.test(s) && !/import\s*\{[^}]*\bFragment\b[^}]*\}\s*from\s*'preact'/.test(s); });
  assert.deepEqual(bad.map(f => path.relative(path.join(__dirname, '..'), f)), []);
});
// Preact sets webkitdirectory as a DOM property, and '' is false there, so the folder picker opens as a plain file picker.
test('no webkitdirectory is written as an empty string', () => {
  const all = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(path.join(d, e.name)) : /\.jsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
  const bad = all(path.join(__dirname, '..', 'src')).filter(f => /webkitdirectory\s*[=:]\s*(""|''|\{\s*(""|'')\s*\})/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(bad.map(f => path.relative(path.join(__dirname, '..'), f)), []);
});
// Preact sets spellcheck as a DOM property, and the string "false" is true there, so spellcheck="false" turns spell-check on.
test('no spellcheck is written as the string "false"', () => {
  const all = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(path.join(d, e.name)) : /\.jsx$/.test(e.name) ? [path.join(d, e.name)] : []);
  const bad = all(path.join(__dirname, '..', 'src')).filter(f => /spellcheck\s*[=:]\s*(["']false["']|\{\s*["']false["']\s*\})/i.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(bad.map(f => path.relative(path.join(__dirname, '..'), f)), []);
});
