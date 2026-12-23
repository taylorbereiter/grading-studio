// Looking for files attached to a PDF reads its bytes (src/app/open.js hasAttached). It must say exactly what a search of the whole
// file as text says, wherever the word stands and whatever is around it. The function is taken from the engine as it is built.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'engines', 'gopen.js'), 'utf8');
const code = src.match(/const ATTACHED = .*\n[\s\S]*?function hasAttached\(d\) \{\n[\s\S]*?\n\}/)[0];
const hasAttached = new Function(code + '\nreturn hasAttached;')();
const asText = d => !!d && d.length > 64 && Buffer.from(d).toString('latin1').includes('/EmbeddedFile');

test('the byte search answers as the text search does', () => {
  const pad = n => Buffer.from(Array.from({ length: n }, (_, i) => (i * 37) % 251)), W = Buffer.from('/EmbeddedFile'), B = (...a) => new Uint8Array(Buffer.concat(a));
  const cases = [null, new Uint8Array(0), B(W), B(pad(40), W), B(W, pad(100)), B(pad(100), W), B(pad(3000), W, Buffer.from('s 4 0 R'), pad(3000)), B(pad(500)),
    B(pad(100), Buffer.from('/Embedded/EmbeddedFil/Embeddedfile//')), B(pad(100), Buffer.from('//Embedded/EmbeddedFile')), B(pad(100), W.subarray(0, 12)), new Uint8Array(200).fill(47), B(new Uint8Array(200).fill(47), W.subarray(1))];
  cases.forEach((d, i) => assert.equal(hasAttached(d), asText(d), 'case ' + i));
  assert.equal(cases.filter(hasAttached).length, 5);
  // a part of a larger file is searched on its own
  const all = B(W, pad(100)); assert.equal(hasAttached(all.subarray(5)), false);
});
