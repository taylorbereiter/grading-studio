// A class's videos can come to a gigabyte or more. They stay in this browser's database until one is played, downloaded or
// transcribed. Meanwhile the file on the paper (f) carries a few short pieces of the video as f.data, enough to tell what kind it is
// and whether two are the same, with its true f.size, and f.far says where the whole of it is kept. Anything that needs a video's
// own bytes asks blobOf.
import { kget, kdo, idbDo } from '../../engines/gcore.js';
import { keptBytes } from '../../engines/gopen.js';
import { isFar, bits, sizeOf } from '../../students/videobits.js';

// A kept download as gopen.js paperGet gives it, but each video is { path, file: { size, bits, far } } in place of its bytes.
export async function paperNear(id) {
  const rec = await kget('papers', id);
  if (!rec || !rec.entries) return rec;
  try {
    const entries = [];
    for (let i = 0; i < rec.entries.length; i++) {
      const e = rec.entries[i], size = sizeOf(e);
      if (e.off) { entries.push({ path: e.path, file: { size, bits: e.bits || new Uint8Array(0), far: { id, i, path: e.path } } }); continue; }
      if (!isFar(e.path, size)) { entries.push({ path: e.path, data: await keptBytes(id, i, e) }); continue; }
      const d = e.data || await kdo('papers', 'readonly', o => o.get(id + '|' + i + '|0'));
      if (!d) throw new Error('A piece of a kept file is missing: ' + e.path);
      entries.push({ path: e.path, file: { size, bits: bits(d), far: { id, i, path: e.path } } });
    }
    return { ...rec, entries };
  } catch (e) { console.error(e); return null; }
}
// Papers just brought in and kept: their videos are let go of too. list: what was kept, in its order.
export function letGoVideos(id, students, list) {
  for (const st of students) for (const f of st.files) {
    if (f.far && f.far.blob) { const i = list.findIndex(e => e.file === f.far.blob); if (i >= 0) f.far = { id, i, path: list[i].path }; continue; }
    if (f.far || !f.data || !isFar(f.name, f.data.length)) continue;
    const i = list.findIndex(e => e.data === f.data); if (i < 0) continue;
    f.size = f.data.length; f.far = { id, i, path: list[i].path }; f.data = bits(f.data);
  }
}

// A video she added to a student, once it is kept in this browser with the added files (students/write.js keepAdded).
export function letGoAdded(b, only) {
  for (const st of b.students) for (const f of only || st.files) if (f.added && f.akey && !f.far && f.data && isFar(f.name, f.data.length)) { f.size = f.data.length; f.far = { added: b.id + '|' + f.akey + '|' + f.path }; f.data = bits(f.data); }
}

// The whole file. Throws when it isn't in this browser any more.
export async function blobOf(f, type = '') {
  if (!f.far) return new Blob([f.data], { type });
  if (f.far.blob) return new Blob([f.far.blob], { type });
  if (f.far.added) { const r = await idbDo('readonly', o => o.get(f.far.added)); if (!r || !r.data) throw new Error('not in this browser'); return new Blob([r.data], { type }); }
  const { id, i, path } = f.far, l = ((await kget('papers', id)) || {}).entries || [];
  const same = e => !!e && e.path === path && sizeOf(e) === f.size, k = same(l[i]) ? i : l.findIndex(same);
  if (k < 0) throw new Error('not in this browser');
  if (l[k].off) throw Object.assign(new Error('taken out of this browser'), { why: 'off' });   // Settings, Stored videos
  const parts = [];
  if (l[k].data) parts.push(l[k].data);
  else for (let n = 0; n < l[k].parts; n++) {
    const part = await kdo('papers', 'readonly', o => o.get(id + '|' + k + '|' + n));
    if (!part) throw new Error('A piece of a kept file is missing: ' + path);
    parts.push(new Blob([part]));   // each piece is let go of before the next is read
  }
  return new Blob(parts, { type });
}
export const bytesOf = async f => f.far ? new Uint8Array(await (await blobOf(f)).arrayBuffer()) : f.data;
