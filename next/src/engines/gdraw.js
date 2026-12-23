// MADE BY next/build.js FROM the grading page's source (next/tools/lift.js). Do not edit: change the source and build again.
/* eslint-disable */
export * from './ganon.js';
export * from './gpaint.js';
import { batch, setup, pages, pdfjsLib, PDFLib, tryGrade, noScore } from './gcore.js';
import { WORD_RX, one } from './ganon.js';
import { measureCtx, rotOf, vpRot, LIGHT0, lightPgKey, pageLitDefault, impHas } from './gpaint.js';

// src/app/files.js
const viewable = f => f.kind === 'pdf' || f.kind === 'img';
// src/app/files.js
const fileByPath = (st, path) => st.files.find(f => f.path === path);
// src/app/files.js
function defaultLayout(st) {
  const L = st.files.filter(f => viewable(f) && !f.virtual && f.numPages).map(f => ({ name: f.name, file: f.path, pages: [...Array(f.numPages).keys()].map(p => [f.path, p]) }));
  const v = st.files.find(f => f.virtual && viewable(f));
  if (v && v.numPages) { const pg = [...Array(v.numPages).keys()].map(p => [v.path, p]); if (!L.length) L.push({ name: v.name, file: v.path, pages: pg }); else L[0].pages = setup.rubricPos === 'start' ? pg.concat(L[0].pages) : L[0].pages.concat(pg); }
  return L;
}
// src/app/files.js
const layoutOf = st => st.layout || defaultLayout(st);
// src/app/files.js
function pageMarked(st, path, p) { const f = fileByPath(st, path); return !!f && (((f.marks[p] || []).length > 0) || !!(f.kami && f.kami[p]) || !!(f.scan && f.scan.found && f.scan.found.some(g => g.page === p)) || !!(f.hand && f.hand.page === p)); }
// src/app/files.js
const docMarked = (st, d) => d.pages.some(([path, p]) => pageMarked(st, path, p) || lostPages(fileByPath(st, path)).length > 0);
// src/app/files.js
function batchHasMarks() { return !!batch && batch.students.some(st => st.files.some(f => fileMarked(f))); }
// src/app/files.js
function docIn(st, d) {
  if (d.out != null) return !d.out;
  if (d.file && st.inc && st.inc[d.file] != null) return st.inc[d.file];
  if (docAdded(st, d)) return true;   // a file you added goes back unless you leave it out
  const read = d.pages.every(([path]) => { const f = fileByPath(st, path); return f && f.kami !== undefined; });
  if (!read) return true;
  return docMarked(st, d) || tnOut(st) || !batchHasMarks() || quietDoc(st, d);
}
// src/app/files.js
function gradeSaid(st, tn) {
  const g = tn ? (st.grade.tries || [])[tn - 1] : st.grade; if (!g) return false;
  if (String(g.comment || '').trim() || (setup.mode === 'rubric' && setup.criteria.some((_, i) => (g.rubric || [])[i] != null))) return true;
  if (tn) return g.total != null;
  const r = noScore(st) ? null : tryGrade(st);
  return tnOut(st) || (!!r && r.total != null && !r.partial);
}
// src/app/files.js
const saidTry = st => { const n = (st.grade.tries || []).length; return gradeSaid(st, 0) ? 0 : n && gradeSaid(st, n) ? n : -1; };
// src/app/files.js
function quietDoc(st, d) {
  const n = saidTry(st); if (n < 0) return false;
  const first = x => x.pages[0] || [], own = layoutOf(st).filter(x => (docAuto(st, x) || docIn(st, x)) && x.pages.some(([path]) => { const f = fileByPath(st, path); return f && !f.virtual; }) && tryOfFile(st, fileByPath(st, first(x)[0])) === n);
  return !!own.length && first(own[0])[0] === first(d)[0] && first(own[0])[1] === first(d)[1] && !own.some(x => docMarked(st, x) || docAdded(st, x) || tnOut(st));
}
// src/app/files.js
const docAuto = (st, d) => d.out == null && !(d.file && st.inc && st.inc[d.file] != null);
// src/app/files.js
function fileSeq(st) {
  const L = layoutOf(st), rl = setup.rubricPos === 'end', of = k => st.files.filter(f => f.kind === k);
  const def = [...of('other'), ...of('text'), ...of('docx').filter(f => !(f.rubric && rl))].map(f => ({ id: 'f:' + f.path, f }))
    .concat(L.map((d, di) => ({ id: 'd' + di, d, di })))
    .concat(of('docx').filter(f => f.rubric && rl).map(f => ({ id: 'f:' + f.path, f })));
  const o = st.forder; if (!o) return def;
  const rank = (it, k) => { const i = o.indexOf(it.id); return i >= 0 ? i : o.length + k; };
  return def.map((it, k) => [rank(it, k), k, it]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
// src/app/files.js
const seqSig = (st, it) => it.f ? it.f.kind + (it.f.rubric ? 'R' : '') + (it.f.added ? 'A' : '') : 'doc' + (it.d.pages.length && (fileByPath(st, it.d.pages[0][0]) || {}).added ? 'A' : '') + ((fileByPath(st, (it.d.pages[0] || [])[0]) || {}).virtual ? 'R' : '');
// src/app/panels.js
const fileMarked = f => viewable(f) && (Object.values(f.marks).some(a => a.length) || (f.kami && Object.keys(f.kami).length > 0) || !!(f.scan && f.scan.found && f.scan.found.length) || !!f.hand);
// src/app/export.js
function madeFromWord(f) {
  if (!f || !f.added || !batch || !batch.removed || !/\.pdf$/i.test(f.name)) return false;
  return Object.keys(batch.removed).some(k => { const r = batch.removed[k]; if (r.by !== f.path || r.back || !WORD_RX.test(k)) return false; const base = k.slice(k.lastIndexOf('/') + 1).replace(WORD_RX, ''); return f.name === base + '.pdf' || (f.name.startsWith(base + ' (added ') && /^ \(added \d+\)\.pdf$/.test(f.name.slice(base.length))); });
}
// src/app/export.js
const docAdded = (st, d) => d.pages.some(([path]) => { const f = fileByPath(st, path); return !!f && !!f.added && !madeFromWord(f); });
// src/app/lighting.js
const lightKey = st => (batch.light && st && batch.light[st.key]) ? st.key : '*';
// src/app/lighting.js
function setPageLit(st, f, p, on, map) {
  if (!map) map = batch.lightPg || (batch.lightPg = {});
  const k = lightPgKey(st, f, p);
  if (on === pageLitDefault(f)) delete map[k]; else map[k] = on;
}
// src/app/lighting.js
function setPageOwnL(st, f, p, L) {
  const m = batch.lightPgL || (batch.lightPgL = {}), k = lightPgKey(st, f, p);
  if (L) m[k] = { ...LIGHT0, ...L }; else delete m[k];
}
// src/app/lighting.js
function lightAuto(pg) {
  const b = pg.bmp, s = Math.min(1, 400 / b.width), c = document.createElement('canvas'); c.width = Math.round(b.width * s); c.height = Math.round(b.height * s);
  const x = c.getContext('2d'); x.drawImage(b, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data, h = new Uint32Array(256); let n = 0;
  c.width = c.height = 0;
  for (let i = 0; i < d.length; i += 4) { h[Math.round(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11)]++; n++; }
  const pct = p => { let a = 0; for (let v = 0; v < 256; v++) { a += h[v]; if (a >= n * p) return v / 255; } return 1; };
  const lo = pct(.002), hi = pct(.5);   // the darkest writing, and the paper
  if (hi - lo < .03) return { b: 0, c: 0, d: 30 };
  const k = Math.max(1, Math.min(5, .9 / (hi - lo))), bb = (1 - hi) * k * 200;
  return { b: Math.round(Math.max(-60, Math.min(60, bb))), c: Math.round((k - 1) * 100), d: 20 };
}
// src/marking.js
function loadLines(pg) {
  const rot = rotOf(pg.file, pg.idx);
  if (pg.tlRot === rot) return;
  pg.tlRot = rot; pg.tl = null;
  const vp = vpRot(pg.file, pg.idx, pg.page, 1);
  pg.page.getTextContent().then(tc => { if (pg.tlRot === rot) pg.tl = groupLines(textItems(tc, vp)); }, () => { if (pg.tlRot === rot) pg.tl = []; });
}
// src/marking.js
function textItems(tc, vp) {
  const out = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim() || !(it.width > 0)) continue;
    const t = pdfjsLib.Util.transform(vp.transform, it.transform), fh = Math.hypot(t[2], t[3]);
    if (fh < 3 || t[0] <= 0 || Math.abs(t[1]) > t[0] * 0.2) continue;
    out.push({ str: it.str, x: t[4], y: t[5], w: it.width * vp.scale, fh, font: (tc.styles && tc.styles[it.fontName] && tc.styles[it.fontName].fontFamily) || 'sans-serif' });
  }
  return out;
}
// src/marking.js
const HL_WORD_RX = /[⺀-鿿豈-﫿＀-￯]|[^\s⺀-鿿豈-﫿＀-￯]+/g;
// src/marking.js
function itemWords(it) {
  measureCtx.font = '20px ' + it.font;
  const k = it.w / (measureCtx.measureText(it.str).width || 1), out = [];
  for (const w of it.str.matchAll(HL_WORD_RX)) out.push({ x0: it.x + measureCtx.measureText(it.str.slice(0, w.index)).width * k, x1: it.x + measureCtx.measureText(it.str.slice(0, w.index + w[0].length)).width * k, one: w[0].length === 1 && w[0].charCodeAt(0) >= 0x2E80 });
  return out;
}
// src/marking.js
function groupLines(items) {
  const rows = [];
  for (const it of items.slice().sort((a, b) => a.y - b.y)) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(it.y - r.y) < 0.4 * Math.min(it.fh, r.fh)) { r.its.push(it); r.fh = Math.max(r.fh, it.fh); } else rows.push({ y: it.y, fh: it.fh, its: [it] });
  }
  const segs = [];
  for (const r of rows) {
    const words = r.its.flatMap(itemWords).sort((a, b) => a.x0 - b.x0), joined = [];
    for (const w of words) {   // a word can be split into several pieces; side by side, they are one word
      const l = joined[joined.length - 1];
      if (l && !l.one && !w.one && w.x0 - l.x1 < 0.12 * r.fh) l.x1 = Math.max(l.x1, w.x1); else joined.push({ ...w });
    }
    let s = null;
    for (const w of joined) {
      if (!s || w.x0 - s.x1 > Math.max(2.5 * r.fh, 24)) { s = { x0: w.x0, x1: w.x1, top: r.y - 0.82 * r.fh, bot: r.y + 0.24 * r.fh, fh: r.fh, words: [] }; segs.push(s); }
      s.x1 = Math.max(s.x1, w.x1); s.words.push([w.x0, w.x1]);
    }
  }
  return segs;
}
// src/grades.js
function tryOfFile(st, f) {
  const ts = st && st.grade && st.grade.tries; if (!ts || !ts.length || !f) return 0;
  const i = ts.findIndex(t => (t.files || []).includes(f.path));
  return i < 0 ? 0 : i + 1;
}
// src/carryover.js
const lostPages = f => f && f.numPages ? Object.keys(f.marks).map(Number).filter(p => p >= f.numPages && f.marks[p].length) : [];
// src/imported.js
async function viewBytes(f) {
  if (!impHas(f) || f.kind !== 'pdf') return f.data;
  const key = JSON.stringify(f.imp);
  if (f.view && f.viewOf === f.data && f.viewKey === key) return f.view;
  try { f.view = await impStrip(f.data, f.imp); } catch (e) { console.error(e); return f.data; }
  f.viewOf = f.data; f.viewKey = key;
  return f.view;
}
// src/imported.js
function impRefId(r) { return r instanceof PDFLib.PDFRef ? r.objectNumber + 'R' + (r.generationNumber ? r.generationNumber : '') : ''; }
// src/imported.js
async function impStrip(data, imp) {
  const doc = await PDFLib.PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false });
  const list = doc.getPages();
  for (const [p, ids] of Object.entries(imp)) {
    const page = list[+p]; if (!page || !ids.length) continue;
    const arr = page.node.lookupMaybe(PDFLib.PDFName.of('Annots'), PDFLib.PDFArray); if (!arr) continue;
    const gone = new Set(ids), keep = [];
    for (let i = 0; i < arr.size(); i++) {
      const r = arr.get(i);
      if (gone.has(impRefId(r))) continue;
      // a comment's pop-up goes with it
      const d = doc.context.lookup(r);
      if (d instanceof PDFLib.PDFDict && gone.has(impRefId(d.get(PDFLib.PDFName.of('Parent'))))) continue;
      keep.push(r);
    }
    page.node.set(PDFLib.PDFName.of('Annots'), doc.context.obj(keep));
  }
  return doc.save();
}
// src/typednotes.js
function tnHasG(g) { return !!(g && g.tn && Array.isArray(g.tn.l) && g.tn.l.some(x => x && x.k !== 'h' && x.y !== 'h2' && String(x.s || '').trim())); }
// src/typednotes.js
function tnHas(st) { return !!st && tnHasG({ tn: { l: tnMine(st, (st.grade.tn && st.grade.tn.l) || []) } }); }
// src/typednotes.js
const tnHidden = (x, st) => !!(x && x.o && x.o !== st.key && batch && batch.students.some(s => s.key === x.o));
// src/typednotes.js
const tnMine = (st, L) => (Array.isArray(L) ? L.filter(x => !tnHidden(x, st)) : []);
// src/typednotes.js
const tnBackOn = () => setup.tnBack !== false;
// src/typednotes.js
function tnOut(st) { return tnBackOn() && tnHas(st); }
export { loadLines, viewBytes, fileSeq, layoutOf, docIn, docAuto, fileByPath, viewable, defaultLayout, seqSig, setPageLit, lightAuto, lightKey, setPageOwnL };
export { tryOfFile, lostPages, tnHasG, docMarked, gradeSaid, saidTry, quietDoc, fileMarked, docAdded, tnMine, tnOut, madeFromWord, tnHas, tnHidden, tnBackOn, textItems, HL_WORD_RX };
