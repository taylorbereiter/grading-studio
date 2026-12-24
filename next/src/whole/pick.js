// Google Drive's own chooser (src/gpick.js), for every place that takes files: the app gets only the files picked there (drive.file),
// never a look at the rest of the Drive. fill(input) puts the picked files into a file input and tells it they changed, so what
// happens next is what happens with a file from the computer. Google's own Docs, Slides, Sheets and Drawings come down as Office files
// where the input takes them (a lesson's materials), else as a PDF.
import { gcid, G } from './google.js';
import { gToken, gfetch, whoAmI } from './google-request.js';
import { isVideo, videoFile } from '../shared/drvlink.js';
import { drivePaperDir } from '../planning/index.js';
import { savePref } from '../planning/write.js';
import { t } from '../i18n/t.js';
import { toast, aside } from '../ui/overlay.jsx';
import { opened, closed } from '../ui/back.js';
import '../app/saving/lines.js';

const FOLDER = 'application/vnd.google-apps.folder';
const W = 'application/vnd.openxmlformats-officedocument.', GA = 'application/vnd.google-apps.';
const EXT = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', svg: 'image/svg+xml',
  docx: W + 'wordprocessingml.document', dotx: W + 'wordprocessingml.template', docm: 'application/vnd.ms-word.document.macroEnabled.12', dotm: 'application/vnd.ms-word.template.macroEnabled.12',
  pptx: W + 'presentationml.presentation', potx: W + 'presentationml.template', xlsx: W + 'spreadsheetml.sheet', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', md: 'text/markdown', json: 'application/json', zip: 'application/zip' };
const IMG = ['png', 'jpg', 'gif', 'webp', 'heic', 'heif', 'svg'].map(x => EXT[x]);
export const VIDEO = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/x-matroska', 'video/3gpp', 'video/ogg', 'video/x-msvideo', 'video/avi', 'video/x-ms-wmv', 'video/mpeg', 'video/mp2t', 'video/x-flv'];
const ways = office => ({ document: office ? ['docx', 'pdf'] : ['pdf', 'docx'], presentation: office ? ['pptx', 'pdf'] : ['pdf', 'pptx'], spreadsheet: office ? ['xlsx', 'csv', 'pdf'] : ['pdf', 'xlsx', 'csv'], drawing: ['png', 'pdf'] });
export function kinds(accept, office) {
  let mimes = [];
  for (const t of String(accept || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean)) {
    if (t === 'image/*') mimes.push(...IMG);
    else if (t[0] === '.' && EXT[t.slice(1)]) mimes.push(EXT[t.slice(1)]);
    else if (t[0] !== '.' && !t.endsWith('/*')) mimes.push(t);
    else { mimes = null; break; }   // a kind Drive has no name for (.gslesson, video/*): show everything
  }
  if (mimes && !mimes.length) mimes = null;
  if (mimes && mimes.includes('application/zip')) mimes.push('application/x-zip-compressed');
  const ok = m => !mimes || mimes.includes(m), want = {};
  for (const [k, w] of Object.entries(ways(office))) { const x = w.find(y => ok(EXT[y])); if (x) want[k] = x; }
  return { mimes: mimes && [...new Set(mimes.concat(Object.keys(want).map(k => GA + k)))], want };
}
const offline = () => Object.assign(new Error(t('drive.offline')), { why: 'offline' });
let pp = null;
function loadPicker() {
  if (window.google && google.picker) return Promise.resolve();
  return pp || (pp = new Promise((res, rej) => {
    const fail = () => { pp = null; rej(offline()); };
    const go = () => gapi.load('picker', { callback: res, onerror: fail });
    if (window.gapi && gapi.load) return go();
    const s = document.createElement('script'); s.src = 'https://apis.google.com/js/api.js'; s.async = true; s.onload = go; s.onerror = fail; document.head.appendChild(s);
  }));
}
// While Google's chooser is up. The app's own open dialogs step aside, or it would be drawn behind them (ui/overlay.jsx aside), and
// come back with her choice, with Cancel, and when the chooser has gone from the screen without a word. In their place is a small
// dialog of the app's own over the page, so that:
// - the page behind takes no keys (services/shortcuts.js): Google leaves the keyboard on a box in this page, where a digit would score
//   the student on screen;
// - Back closes the chooser, and not the box that asked for it;
// - when Google's page is slow to come, or doesn't (refused, or the internet has gone), there is a Cancel: the chooser has none of its
//   own then. Google's box leaves room under it at every size of window.
function choosing() {
  const box = document.createElement('dialog'); box.dataset.choosing = ''; box.open = true;
  box.style.cssText = 'position:fixed;inset:auto 0 6px;margin:0 auto;width:max-content;padding:0;border:0;background:none;z-index:1002';
  let p = null, back = () => {}, step = null, over = false, seen = false, gone = 0, watch = 0, slow = 0, none = () => {};
  const look = () => { if (!p.isVisible) return; if (p.isVisible()) { seen = true; gone = 0; } else if (seen && ++gone > 1) none(); };
  const stop = () => { try { p.setVisible(false); } catch (e) { console.error(e); } none(); };
  return {
    look,
    came() { clearTimeout(slow); box.replaceChildren(); },
    start(picker, nothing) {
      p = picker; none = nothing;
      document.body.append(box); back = aside();
      step = { typed: () => false, leave: then => { step.then = then || null; stop(); } }; opened(step);
      watch = setInterval(look, 1000);
      slow = setTimeout(() => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = t('common.cancel'); b.onclick = stop; box.append(b); }, 4000);
    },
    end() {
      if (over) return false;
      over = true; clearInterval(watch); clearTimeout(slow); box.remove(); back(); if (step) closed(step);
      return true;
    },
  };
}
// o: { mimes (null: any file), folder, both (files or folders, each as picked), parent + parentName, vids (a tab of every video, as
// pictures, for videos that aren't in one folder), multi, title, labels: { mine, shared, drives } }. Gives
// [{ id, name, size, mime, parent }], or [] when it is closed.
export async function pick(o = {}) {
  if (!gcid()) throw Object.assign(new Error('setup'), { why: 'setup' });
  if (navigator.onLine === false) throw offline();   // the chooser would open on a page that can't come, with no Close on it
  const token = await gToken(true, 'pick');
  if (!G.email) whoAmI().catch(() => {});
  await loadPicker();
  // the chooser's tabs, named as the current app names them (src/gpick.js gpPick; D-004): the last folder first, then My Drive,
  // Shared with me and Shared drives
  const P = google.picker, L = { mine: t('saving.drv_mine'), shared: t('saving.drv_shared'), drives: t('saving.drv_drives'), last: t('saving.drv_last'), ...(o.labels || {}) };
  return new Promise((res, rej) => {
    const mk = (label, set) => {
      const v = new P.DocsView(P.ViewId.DOCS).setIncludeFolders(true).setMode(P.DocsViewMode.LIST);
      if (o.folder || o.both) v.setSelectFolderEnabled(true);
      if (o.mimes) v.setMimeTypes(o.mimes.concat(FOLDER).join(','));
      if (v.setLabel && label) v.setLabel(label);
      set(v); return v;
    };
    const views = [];
    if (o.parent && !o.folder) views.push(mk(o.parentName || L.last, v => v.setParent(o.parent)));
    views.push(mk(L.mine, v => v.setParent('root')));
    views.push(mk(L.shared, v => v.setOwnedByMe && v.setOwnedByMe(false)));
    views.push(mk(L.drives, v => v.setEnableDrives && v.setEnableDrives(true)));
    if (o.vids) { const v = new P.DocsView(P.ViewId.DOCS_VIDEOS).setMode(P.DocsViewMode.GRID); if (v.setLabel) v.setLabel(t('saving.drv_videos')); views.push(v); }
    const b = new P.PickerBuilder().setOAuthToken(token).setAppId(gcid().split('-')[0]).setOrigin(location.origin);
    views.forEach(v => b.addView(v));
    const up = choosing(), done = l => { if (up.end()) res(l); };
    b.enableFeature(P.Feature.SUPPORT_DRIVES).setCallback(d => {
      if (d[P.Response.ACTION] === P.Action.PICKED) done((d[P.Response.DOCUMENTS] || []).map(x => o.folder && x.mimeType !== FOLDER ? (x.parentId ? { id: x.parentId, name: x.name, mimeType: FOLDER } : null) : x).filter(x => x && (o.folder || o.both || x.mimeType !== FOLDER)).map(x => ({ id: x.id, name: x.name, size: +x.sizeBytes || 0, mime: x.mimeType || '', ...(x.parentId ? { parent: x.parentId } : {}) })));
      else if (d[P.Response.ACTION] === P.Action.CANCEL) done([]);
      else if (d[P.Response.ACTION] === 'loaded') up.came();
    });
    if (o.title) b.setTitle(o.title);
    if (o.multi) b.enableFeature(P.Feature.MULTISELECT_ENABLED);
    try { const p = b.build(); up.start(p, () => done([])); p.setVisible(true); up.look(); } catch (e) { up.end(); rej(e); }
  });
}
function urlOf(d, want) {
  const k = d.mime.startsWith(GA) ? d.mime.slice(GA.length) : '';
  if (!k) return { url: 'files/' + encodeURIComponent(d.id) + '?alt=media&supportsAllDrives=true', name: d.name, type: d.mime };
  const w = (want || {})[k] || 'pdf', type = EXT[w];
  return { url: 'files/' + encodeURIComponent(d.id) + '/export?mimeType=' + encodeURIComponent(type), name: d.name.toLowerCase().endsWith('.' + w) ? d.name : d.name + '.' + w, type };
}
// The picked files as File objects. onStep(n, of).
export async function filesOf(picked, want, onStep) {
  const out = []; let n = 0;
  for (const d of picked) { const u = urlOf(d, want), r = await gfetch(u.url, {}, true, 'pick'); out.push(new File([await r.blob()], u.name.replace(/[\\/]+/g, '-'), { type: u.type || r.headers.get('content-type') || '' })); onStep && onStep(++n, picked.length); }
  return out;
}
// A folder from Google Drive. With drive.file the app gets only what is picked in the chooser: picking a folder hands over the folder,
// never what is in it, and the app may not list it (developers.google.com/workspace/drive/api/guides/api-specific-auth: per-file
// access). So the chooser shows folders to open and takes many papers at once; a folder picked as it is opens in a second chooser,
// inside it, where she selects everything in it. Folders inside it are not read. o.multi false: one file, in the folder or not.
// Gives { list, dir }: the files picked, and the folder picked, if one was.
export async function pickFolder(o) {
  const multi = o.multi !== false, got = await pick({ ...o, multi, both: true });
  const dirs = got.filter(x => x.mime === FOLDER), list = got.filter(x => x.mime !== FOLDER), dir = dirs[0] || null;
  if (dir) {
    const more = await pick({ mimes: o.mimes, labels: o.labels, multi, parent: dir.id, parentName: dir.name, title: multi ? t('saving.drv_in', { name: dir.name }) : o.title });
    for (const x of more) if (!list.some(y => y.id === x.id)) list.push(x);
  }
  if (dirs.length > 1) toast(t('saving.drv_one_dir', { name: dir.name }), { ms: 8000 });
  return { list, dir };
}
// Fills a file input with files picked in Drive, then tells it they changed. o: { office, title, labels, say(n, of), picked(list, folder),
// papers, inFolder (the papers of a folder: pickFolder above), links(files, list, folder) }. False when nothing was picked.
// links: for the places student work comes in. When videos are among what was picked, they are not downloaded: every file goes to
// links instead of the input, each video as a link to it in Drive (shared/drvlink.js) and the rest brought down.
export async function fill(inp, o = {}) {
  const k = kinds(inp.accept, o.office || !!inp.dataset.office);
  // papers open first in the folder she last took papers from (src/app/drive.js gs.gPaperDir: only where the chooser opens)
  const dir = o.papers ? drivePaperDir.json(null) : null;
  const where = { mimes: k.mimes, title: o.title, labels: o.labels, vids: !!o.links, ...(typeof dir === 'string' && dir ? { parent: dir } : {}) };
  const { list: picked, dir: folder } = o.inFolder ? await pickFolder(where) : { list: await pick({ multi: inp.multiple, ...where }), dir: null };
  if (!picked.length) return false;
  const from = folder ? folder.id : picked[0].parent;
  if (o.papers && from) try { savePref('gs.gPaperDir', from); } catch (e) { console.error(e); }
  if (o.links && picked.some(isVideo)) {
    // one at a time: a file Drive won't hand over is named, and the rest still come in. When it is Google itself that can't be
    // reached, or she closed the sign-in, the others are not tried.
    const other = picked.filter(d => !isVideo(d)), rest = [], lost = [];
    for (const d of other) {
      try { rest.push(...await filesOf([d], k.want)); if (o.say) o.say(rest.length, other.length); }
      catch (e) { console.error(e); lost.push(...(e && e.status ? [d] : other.slice(other.indexOf(d)))); if (!e || !e.status) break; }
    }
    if (lost.length) toast(t('saving.drv_lost', { n: lost.length, names: lost.slice(0, 3).map(d => d.name).join(', ') + (lost.length > 3 ? '…' : '') }), { ms: 12000 });
    await o.links([...picked.filter(isVideo).map(videoFile), ...rest], picked, folder);
    return true;
  }
  const files = await filesOf(picked, k.want, o.say);
  if (o.picked) o.picked(picked, folder);
  const dt = new DataTransfer(); files.forEach(f => dt.items.add(f));
  inp.files = dt.files;
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
// The export into a new folder in Drive (src/app/drive.js saveToDrive): next to the papers she opened from Drive (from: the download's
// drive, { id, kind }), or in My Drive. The app may write only where it made a folder or she picked (drive.file), so when the folder
// beside the opened file isn't one, My Drive. files: { path: bytes }. Gives 'next' or 'root'.
export async function saveTo(name, files, from, onStep) {
  let parent = 'root';
  const gf = (u, o = {}) => gfetch(u, o, true);   // after her press: may ask her to sign in
  if (from && from.id) { try { const j = await (await gf('files/' + from.id + '?fields=parents&supportsAllDrives=true')).json(); parent = from.kind === 'folder' ? from.id : (j.parents && j.parents[0]) || 'root'; } catch {} }
  const mk = async (nm, par) => (await (await gf('files?supportsAllDrives=true&fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nm, mimeType: FOLDER, parents: [par] }) })).json()).id;
  let top; try { top = await mk(name, parent); } catch (e) { if (parent === 'root' || ![403, 404].includes(e.status)) throw e; parent = 'root'; top = await mk(name, parent); }
  const dirs = new Map([['', top]]);
  const dirOf = async d => { if (dirs.has(d)) return dirs.get(d); const i = d.lastIndexOf('/'), up = await dirOf(i < 0 ? '' : d.slice(0, i)); const id = await mk(d.slice(i + 1), up); dirs.set(d, id); return id; };
  const list = Object.entries(files); let n = 0;
  for (const [path, bytes] of list) {
    const i = path.lastIndexOf('/'), par = await dirOf(i < 0 ? '' : path.slice(0, i));
    const fd = new FormData(); fd.append('metadata', new Blob([JSON.stringify({ name: path.slice(i + 1), parents: [par] })], { type: 'application/json' })); fd.append('file', new Blob([bytes], { type: /\.pdf$/i.test(path) ? 'application/pdf' : 'application/octet-stream' }));
    await gf('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', { method: 'POST', body: fd });
    if (onStep) onStep(++n, list.length);
  }
  return parent === 'root' ? 'root' : 'next';
}
