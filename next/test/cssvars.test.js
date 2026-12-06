// Every CSS custom property used without a fallback in next/src/**/*.css must be defined in tokens.js, in a stylesheet, or set
// inline by a screen. Catches typos (--accSoft) and dropped tokens (--warn-soft, --acc-on, --inv-bg) before they ship.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
function walk(dir, re, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, re, out);
    else if (re.test(e.name)) out.push(p);
  }
  return out;
}

test('every CSS var(--name) used without a fallback is defined', async () => {
  const { css } = await import('../src/ui/tokens.js');
  const defined = new Set();
  const addDefs = txt => { for (const m of txt.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) defined.add(m[1]); };
  addDefs(css());

  const cssFiles = walk(path.join(ROOT, 'src'), /\.css$/);
  for (const f of cssFiles) addDefs(fs.readFileSync(f, 'utf8'));

  // Inline custom properties set from JS/JSX (e.g. '--cc': ..., '--p': ..., '--uz': ...)
  for (const f of walk(path.join(ROOT, 'src'), /\.jsx?$/)) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/['"](--[a-zA-Z0-9_-]+)['"]/g)) defined.add(m[1]);
  }

  const missing = [];
  for (const f of cssFiles) {
    const s = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of s.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(\)|,)/g)) {
      if (m[2] === ',') continue;   // explicit fallback
      if (!defined.has(m[1])) missing.push(path.relative(ROOT, f) + ': ' + m[1]);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});
