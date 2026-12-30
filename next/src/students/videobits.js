// A student's video by its name, and the few short pieces of it kept with a paper: enough to tell what kind it is and whether two are
// the same (app/mark/far.js), and what stays when the video is taken out of this browser (students/write.js dropVideos).
const VID = /\.(mp4|mov|m4v|webm|mkv|3gp|3g2|avi|wmv|flv|mpe?g|mts|m2ts|ogv)$/i, BIT = 4096;
const FIRST = 64e6;   // a big download is kept in pieces this long (engines/gpaper.js PAPER_PIECE): only the first is read for the short pieces
export const isFar = (path, size) => VID.test(path) && size > 1e6;
export const sizeOf = e => (e.data ? e.data.length : e.size || 0);
const spots = size => { const n = Math.min(size, FIRST); return [0, (n >> 1) - BIT / 2, n - BIT]; };
export function bits(d) {
  const out = new Uint8Array(3 * BIT);
  spots(d.length).forEach((at, i) => out.set(d.subarray(at, at + BIT), i * BIT));
  return out;
}
// The same of a file still on the computer, reading only those pieces.
export async function bitsOf(file) {
  const out = new Uint8Array(3 * BIT);
  for (const [i, at] of spots(file.size).entries()) out.set(new Uint8Array(await file.slice(at, at + BIT).arrayBuffer()), i * BIT);
  return out;
}
