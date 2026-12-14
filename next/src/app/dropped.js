// What was dropped, as the current app reads a drop (src/app/wiring.js entriesFromDrop, src/app/open.js walkEntry): files, folders
// or a ZIP, each file with the path it had. One folder holding everything is the download itself: its name is the download's, and
// it is taken off each path. Shared by Home (home/drop.jsx), an assignment's card (screens/class-work.jsx) and the marking screen
// (mark/fileui.jsx). The browser lets a drop be read only while it lasts, so dropOf reads its entries before anything waits.
// A one-time upload of a folder is independent of permission to keep a folder in sync.
export const canUploadFolder = typeof HTMLInputElement !== 'undefined' && 'webkitdirectory' in HTMLInputElement.prototype;

async function walk(en, at, out) {
  if (en.isFile) { const f = await new Promise((ok, no) => en.file(ok, no)); out.push({ path: at + f.name, file: f }); return; }
  const r = en.createReader();
  for (;;) { const l = await new Promise((ok, no) => r.readEntries(ok, no)); if (!l.length) break; for (const x of l) await walk(x, at + en.name + '/', out); }
}
export const oneFolder = list => {
  const top = list.length && list[0].path.includes('/') ? list[0].path.split('/')[0] : '';
  return top && list.every(x => x.path.startsWith(top + '/')) ? { list: list.map(x => ({ ...x, path: x.path.slice(top.length + 1) })), label: top } : { list, label: '' };
};
// entries: the drop's folder and file entries (none for a drop made by a page script); list: its files
export async function fromDrop(entries, list) {
  if (!entries.length) return { list: list.map(f => ({ path: f.name, file: f })), label: '' };
  const out = []; for (const en of entries) await walk(en, '', out);
  return entries.length === 1 && entries[0].isDirectory ? oneFolder(out) : { list: out, label: '' };
}
export const entriesOf = dt => [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
// A drop event's dataTransfer, read now and walked after: { list: [{ path, file }], label }
export const dropOf = dt => fromDrop(entriesOf(dt), [...dt.files]);
