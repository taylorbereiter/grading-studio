// The names inside a ZIP (src/app/open.js unzipInto, lifted into engines/gopen.js): one marked as UTF-8 is right as it is; one from an
// older tool is read by its own code (Big5 and the like, or the DOS letters), and says how it was read before, for work saved under
// that. Every student here is made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const esbuild = require('esbuild'), fflate = require('fflate');

const SRC = path.join(__dirname, '..', 'src'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-zn-'));
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
const load = async () => {
  globalThis.document ||= { createElement: () => ({ getContext: () => null }) }; globalThis.Image ||= class {};   // what the engines touch as they load
  const out = path.join(dir, 'mod.mjs');
  await esbuild.build({
    stdin: { contents: "export { unzipInto } from './engines/gopen.js'; export { use } from './engines/gcore.js';", resolveDir: SRC, loader: 'js' }, outfile: out, bundle: true, format: 'esm', platform: 'node', mainFields: ['module', 'main'],
    loader: { '.json': 'json', '.webp': 'dataurl' },
    define: { __GS_LANGS_JSON__: '"[]"', __GS_DATA_V__: '1', __GS_APP_VERSION__: '"test"', __GS_GCID__: '""', __GS_MOVE__: 'null', __GS_CSS_MAP_JSON__: '"{\\"CSS_ORDER\\":[],\\"LAZY_CSS\\":[],\\"CSS_FILES\\":{},\\"CHUNK_CSS\\":{},\\"PART_CSS\\":{}}"' },
  });
  const m = await import(pathToFileURL(out).href); m.use({ fflate }); return m;
};
const body = new TextEncoder().encode('made up');
const marked = names => fflate.zipSync(Object.fromEntries(names.map(n => [n, body])));
// A ZIP as an older tool writes it: names as plain bytes, with no mark saying which code they are in.
function unmarked(names) {
  const at = names.map((_, i) => String.fromCharCode(65 + i)), z = Buffer.from(fflate.zipSync(Object.fromEntries(names.map((b, i) => [at[i].repeat(b.length), body]))));
  names.forEach((b, i) => { const k = Buffer.from(at[i].repeat(b.length)); for (let p = z.indexOf(k); p >= 0; p = z.indexOf(k, p + 1)) Buffer.from(b).copy(z, p); });
  return new Uint8Array(z);
}
const bytes = (...parts) => parts.flatMap(p => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p));
const WANG = [0xA4, 0xFD, 0xA4, 0x70, 0xA9, 0xFA], LIN = [0xAA, 0x4C, 0xA4, 0x6A, 0xA5, 0xCD];   // 王小明 and 林大生 in Big5

test('names marked as UTF-8 are kept exactly, accents too', async () => {
  const { unzipInto } = await load(), names = ['José García/Essay.pdf', 'Søren Müller/Essay.pdf', 'Nguyễn An/Essay.pdf', '김민수/Essay.pdf', '王小明/Essay.pdf'], raw = [];
  unzipInto(marked(names), '', raw, 0);
  assert.deepEqual(raw.map(r => r.path), names); assert.ok(raw.every(r => !r.was), 'nothing to look for under another name');
});
test('names in an older code are read by it, and say how they were read before', async () => {
  const { unzipInto } = await load(), raw = [];
  unzipInto(unmarked([bytes(WANG, '/Essay.pdf'), bytes(LIN, '/Essay.pdf'), bytes('Aria Testwell/Essay.pdf')]), '', raw, 0);
  assert.deepEqual(raw.map(r => r.path), ['王小明/Essay.pdf', '林大生/Essay.pdf', 'Aria Testwell/Essay.pdf']);
  assert.deepEqual(raw.map(r => r.was), [Buffer.from(WANG).toString('latin1') + '/Essay.pdf', Buffer.from(LIN).toString('latin1') + '/Essay.pdf', undefined]);
});
test('names in the DOS letters or in Windows’ own, and UTF-8 without the mark, come out as they were typed', async () => {
  const { unzipInto } = await load(), raw = [];
  unzipInto(unmarked([bytes('Jos', [0x82], ' Madeup/a.pdf'), bytes('Garc', [0xED], 'a Sample/a.pdf'), [...Buffer.from('Søren Fixture/a.pdf')]]), '', raw, 0);
  assert.deepEqual(raw.map(r => r.path), ['José Madeup/a.pdf', 'García Sample/a.pdf', 'Søren Fixture/a.pdf']);
});
test('folders written with \\ between them are folders', async () => {
  const { unzipInto } = await load(), raw = [];
  unzipInto(marked(['Aria Testwell\\essay.pdf', 'Bram Sample\\essay.pdf']), '', raw, 0);
  assert.deepEqual(raw.map(r => [r.path, r.was]), [['Aria Testwell/essay.pdf', 'Aria Testwell\\essay.pdf'], ['Bram Sample/essay.pdf', 'Bram Sample\\essay.pdf']]);
});
