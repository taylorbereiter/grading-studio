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
    stdin: { contents: "export { unzipInto, unzipFile, zipLost } from './engines/gopen.js'; export { use } from './engines/gcore.js';", resolveDir: SRC, loader: 'js' }, outfile: out, bundle: true, format: 'esm', platform: 'node', mainFields: ['module', 'main'],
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
// A ZIP on the computer is read a file at a time (unzipFile): the same files as reading it whole, and one too big to read whole opens.
test('a ZIP read a file at a time gives what reading it whole gives, and one cut short says so', async () => {
  const { unzipInto, unzipFile } = await load(), long = new Uint8Array(50000).fill(65);
  const z = fflate.zipSync({ 'Book talk/Aria Testwell/Essay.pdf': long, 'Book talk/José Sample/Essay.pdf': [body, { level: 0 }], 'Book talk/José Sample/Work.zip': fflate.zipSync({ 'a.pdf': body, 'b.pdf': long }) });
  const whole = [], parts = []; unzipInto(z, '', whole, 0);
  assert.deepEqual(await unzipFile(new Blob([z]), '', parts, 0), []); assert.deepEqual(parts, whole); assert.equal(parts.length, 4);
  for (const bad of [z.slice(0, z.length - 40), z.slice(300), body, new Uint8Array(0)]) await assert.rejects(unzipFile(new Blob([bad]), '', [], 0));
});
test('a class ZIP over 4 GB opens, though no more than one file is ever read at once', async () => {
  const { unzipFile } = await load(), GB = 2 ** 30, at = [], raw = [];
  // Only the parts that matter exist; what is between them stands for the other videos.
  const put = (o, b) => at.push([o, Buffer.from(b)]), u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }, u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const files = [['Aria Testwell/Talk.mp4', 0], ['Bram Sample/Talk.mp4', 3 * GB], ['Cora Fixture/Talk.mp4', 5 * GB]], list = [];
  for (const [name, off] of files) {   // sizes after the file, as a site that makes the ZIP while it is downloading writes them
    put(off, Buffer.concat([u32(0x04034b50), u16(45), u16(0x808), Buffer.alloc(18), u16(name.length), u16(0), Buffer.from(name), Buffer.from(body)]));
    const far = off > 0xfffffffe, extra = far ? Buffer.concat([u16(1), u16(24), u64(body.length), u64(body.length), u64(off)]) : Buffer.alloc(0);
    list.push(Buffer.concat([u32(0x02014b50), u16(45), u16(45), u16(0x808), Buffer.alloc(10), u32(far ? 0xffffffff : body.length), u32(far ? 0xffffffff : body.length), u16(name.length), u16(extra.length), Buffer.alloc(10), u32(far ? 0xffffffff : off), Buffer.from(name), extra]));
  }
  const cd = Buffer.concat(list), S = 6 * GB, E = S + cd.length;
  put(S, Buffer.concat([cd, u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(3), u64(3), u64(cd.length), u64(S), u32(0x07064b50), u32(0), u64(E), u32(1), u32(0x06054b50), u16(0), u16(0), u16(0xffff), u16(0xffff), u32(0xffffffff), u32(0xffffffff), u16(0)]));
  const size = E + 56 + 20 + 22, file = { size, arrayBuffer: () => assert.fail('read whole'), slice: (a, b) => ({ arrayBuffer: async () => {
    b = Math.min(b, size); assert.ok(b - a < 1e6, 'one file at a time'); const out = Buffer.alloc(b - a);
    for (const [o, d] of at) for (let i = Math.max(a, o); i < Math.min(b, o + d.length); i++) out[i - a] = d[i - o];
    return new Uint8Array(out).buffer;
  } }) };
  await unzipFile(file, '', raw, 0);
  assert.deepEqual(raw.map(r => [r.path, Buffer.from(r.data).toString()]), files.map(([n]) => [n, 'made up']));
});
test('one damaged file in a ZIP doesn’t keep the others out, and names starting ./ are read', async () => {
  const { unzipFile } = await load(), raw = [], z = Buffer.from(fflate.zipSync({ './Aria Testwell/a.txt': body, './Bram Sample/b.txt': new Uint8Array(9000).map((_, i) => i * 7) })), at = z.indexOf('./Bram Sample/b.txt') + 19;
  z.fill(0xff, at, at + 40);
  assert.deepEqual(await unzipFile(new Blob([z]), '', raw, 0), ['Bram Sample/b.txt']); assert.deepEqual(raw.map(r => r.path), ['Aria Testwell/a.txt']);
});
