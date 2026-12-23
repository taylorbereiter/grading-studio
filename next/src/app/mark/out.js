// What leaves the marking screen: the Grades tab's rows and copies, Insights' numbers, and Return's files. Every one is the current
// app's own code (engines/gexport.js, lifted from src/app/export.js, src/feedback.js, src/app/gradesheet.js, src/anchors.js,
// src/rubrics.js classStats and src/app/dialogs.js gradeRows), so a returned PDF, a copied table and an average come out of the new
// app exactly as they come out of the current one. Loaded with its libraries (pdf-lib, fflate) when Grades, Insights or Return
// opens (router.js PARTS.out), as pdf.js is loaded for a paper. Nothing here writes saved work: a returned time and "Returned" go
// through mark/marking.js, which saves through students/write.js.
import * as X from '../../engines/gexport.js';
import { use, state, gradeOf, fmtNum, noScore } from '../../engines/gcore.js';
import { layoutOf, docIn, docAuto, fileByPath, anonOn, viewable } from '../../engines/gdraw.js';
import { shownName } from './who.js';
import { store } from '../../engines/gstore.js';
import { PARTS } from '../router.js';
import { libs as pdfReady } from './paper.js';
import { syncScoreStamps } from '../../engines/gopen.js';
import { tryOfFile, saidTry } from '../../engines/gdraw.js';
// The grades read off a student's papers, sorted into the one that counts and the ones to confirm (src/app/replace.js refound), as
// the current app does after reading the papers and after a file changes. The lifted code calls it through gcore's hook.
export function refound(st) {
  const fs = st.files.filter(f => !tryOfFile(st, f));   // a grade written on an earlier try's paper belongs to that try
  const all = fs.filter(f => f.kind !== 'docx' && X.fileIn(st, f)).flatMap(f => (f.scan && f.scan.found) || []).concat(fs.flatMap(f => X.wordFound(f, st)));
  const r = X.splitReads(st, all), rd = st.grade.reads || {}, ok = r.ok.filter(g => !r.mine.includes(g)).filter((g, n, a) => rd[X.readKey(g)] !== 1 || a.findIndex(o => X.readKey(o) === X.readKey(g)) === n);
  st.foundCount = ok.length; st.doubts = r.ask; st.foundAll = ok;
  st.found = ok.length === 1 && !X.rivalReads(st).length ? { ...ok[0], found: true } : null;
}
use({ refound });
// The marking code (mark/marking.js), handed in by the marking screen once its tools have loaded (saving and undo live there).
let M = null;
export const withMarking = m => { M = m; };
export { X };
export const marking = () => M;
let ready = null;
// pdf.js (reading the papers), pdf-lib (writing the returned PDFs) and fflate (the ZIP), as the current app has them at hand.
export function load() {
  return (ready ||= (async () => {
    const [pl, ff] = await Promise.all([PARTS.pdflib(), PARTS.zip(), pdfReady()]);
    use({ PDFLib: pl, fflate: ff });
  })());
}

// Fast per-file scan cache + bounded parallel scanner for v2 (keeps classic/ untouched while making Grades/Insights/Return ~100x faster).
const gradeMarksOf = f => Object.values(f.marks || {}).flat().filter(m => m.t === 'text' || m.t === 'note').map(m => (m.text || '').trim()).filter(Boolean);
const scanKeyOf = (f, sp) => gradeMarksOf(f).join('\0') + '|' + (f.data ? f.data.length : 0) + '|' + (f.edited || 0) + '|' + (f.virtual ? 1 : 0)
  + '|' + (f.rot ? JSON.stringify(f.rot) : '') + '|' + (f.skew ? JSON.stringify(f.skew) : '')
  + '|' + (sp ? JSON.stringify(sp) : '') + '|' + (state().disp && state().disp.trim ? 1 : 0);
let fastScanP = null;
async function fastScanAll(onStep, only) {   // only: one student's papers
  while (fastScanP) await fastScanP;
  const b0 = state().batch;
  if (!b0) return;
  fastScanP = (async () => {
    const spot = (state().setup && state().setup.spot) || null, jobs = [];
    let total = 0, n = 0;
    const who = only ? [only] : b0.students;
    for (const st of who) {
      syncScoreStamps(st);
      for (const f of st.files.filter(viewable)) {
        total++;
        const sp = f.hand || spot, k = scanKeyOf(f, sp);
        if (f.scan && !f.scan.err && f.scan.key === k) { n++; continue; }
        jobs.push({ st, f, sp, k, count: true });
      }
      for (const f of st.files.filter(f => f.kind === 'docx' && f.hand)) {
        const k = scanKeyOf(f, f.hand);
        if (f.scan && !f.scan.err && f.scan.key === k) continue;
        jobs.push({ st, f, sp: f.hand, k, count: false });
      }
    }
    if (jobs.length) {
      let next = 0;
      const run = async () => {
        while (next < jobs.length) {
          if (state().batch !== b0) return;
          const j = jobs[next++], raw = j.f.data, prevN = j.f.numPages;
          try {
            const res = await X.scanFile(j.f, j.sp);
            if (j.f.data !== raw) { j.f.numPages = prevN; continue; }
            res.key = j.k;
            if (j.f.hand) res.hand = true;
            j.f.scan = res;
          } catch (e) {
            console.error(e);
            if (j.f.data === raw) j.f.scan = { found: [], shots: [], kami: {}, err: true };
          }
          if (j.count && j.f.scan) { j.f.kami = j.f.scan.kami; onStep && onStep(++n, total); }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, run));
      if (state().batch !== b0) return;
    } else if (onStep && total) onStep(n, total);
    for (const st of who) { for (const f of st.files) X.wordScore(f); refound(st); }
  })().finally(() => { fastScanP = null; });
  await fastScanP;
}

// A grade written on a paper counts, so the papers are read first, as the current app reads them before Grades, Insights and Return.
// Word rubrics already highlighted give their scores first (mark/word.js scoresAll), as the current app runs wordScoresAll here.
export async function readPapers(onStep, only) { await load(); M.commit(); if (hasWord()) { await wordTools(); await (await PARTS.word()).scoresAll(M); } await fastScanAll(onStep, only); }
// Word papers made into pages (gexport.js wordPdf, wordPdfStage) need html2canvas, and mammoth for one the app's own Word reader can't
// open; the current app always has both at hand. Here they come only when this download has Word papers, and mammoth only for one that
// needs it. Before, a Word paper boxed by hand was read as one that failed (H-030), and that Word file wouldn't convert (H-029).
export async function wordTools() {
  const b = state().batch; if (!b) return;
  const words = b.students.flatMap(st => st.files.concat(st.gone || [])).filter(f => f.kind === 'docx' && f.data);
  if (!words.length) return;
  await load();
  if (!state().html2canvas) { const h = await PARTS.h2c(); use({ html2canvas: h.default || h }); }
  if (!state().mammoth && words.some(f => !wordOpens(f.data))) { const m = await PARTS.mammoth(); use({ mammoth: m.default || m }); }
}
const wordOpens = d => {
  try {
    const x = state().fflate.unzipSync(d, { filter: e => e.name === 'word/document.xml' })['word/document.xml']; if (!x) return false;
    return !new DOMParser().parseFromString(new TextDecoder().decode(x), 'application/xml').getElementsByTagName('parsererror').length;
  } catch { return false; }
};
const hasWord = () => state().batch.students.some(st => st.files.some(f => f.kind === 'docx'));

/* ---------- Grades ---------- */
export const order = () => state().gradesOrder;
export const setOrder = k => use({ gradesOrder: k });
// One row a student (or a roster name with nothing in), as the current Grades tab lists them.
export function rows() {
  const s = state(), rub = s.setup.mode === 'rubric', ib = X.ibSetup();
  return X.gradeRows().map((r, k) => {
    if (r.missing) return { n: k + 1, missing: r.missing };
    const g = gradeOf(r.st);
    return {
      n: k + 1, i: r.i, st: r.st, off: !!r.off, none: !r.st.files.length, g,
      rows: rub ? s.setup.criteria.map((_, q) => fmtNum(X.rowShown(r.st, q))) : [],
      total: ib ? '' : X.cellCopy(g, 'total'), totalText: ib ? '' : X.totalText(g), pct: ib ? '' : X.cellCopy(g, 'pct'),
      band: X.bandOf(g.pct), status: X.statusText(r.st), comment: r.st.grade.comment || '',
      paper: onPaper(r.st),
    };
  });
}
// What the paper itself says, beside her score (src/tabs.js glPaperOf), in words: a grade read off it, or one to confirm.
function onPaper(st) {
  if (!st.files.length || noScore(st)) return null;
  const g = gradeOf(st), open = g.total == null && g.pct == null;
  if (X.manyReads(st)) return { ask: 'many', n: X.readsCount(st) };
  if (open && st.doubts && st.doubts.length) return { ask: 'confirm', said: X.foundLabel(st.doubts[0]) };
  const note = X.disagreeNote(st), ty = st.grade.sheet;
  const said = st.found && st.found.found ? X.foundLabel(st.found) : ty !== '' && ty != null && !isNaN(+ty) ? fmtNum(+ty) : '';
  if (!said) return null;
  return { said, differs: note || '' };
}
export const summary = () => X.gradesSummary();
export const head = () => X.tableHead();
// The words the current app copies: every total, every percent, every level, or the whole table with tabs between.
export function copyText(k) {
  const R = X.gradeRows(), s = state();
  const lines = R.map((r, n) => {
    if (r.missing) return k === 'tsv' ? X.tsvLine([String(n + 1), r.missing]) : '';
    if (k === 'tsv') return X.tsvLine(X.tableRow(r.st, n));
    if (k === 'lv') return s.setup.criteria.map((_, q) => fmtNum(X.rowShown(r.st, q))).join('\t');
    return X.scoreText(gradeOf(r.st), k);
  });
  if (k === 'tsv') lines.unshift(X.tsvLine(X.tableHead()));
  return { text: lines.join('\n'), n: R.length };
}
export function csv() {
  const R = X.gradeRows();
  return '﻿' + [X.tableHead()].concat(R.map((r, k) => r.missing ? [String(k + 1), r.missing] : X.tableRow(r.st, k))).map(r => r.map(X.csvCell).join(',')).join('\r\n');
}
export async function sheetPdf() { await readPapers(); return new Blob([await X.buildSheetPdf()], { type: 'application/pdf' }); }

/* ---------- Insights ---------- */
export const stats = () => X.classStats();
export const leftOut = s => X.leftOutText(s);

/* ---------- Return ---------- */
// The options the current Return box keeps (the same keys), read fresh each time. Folders, the grade sheet and the sharpness are kept
// here too: the current box forgets them each time it opens.
export const opts = () => ({ keep: store.get('gs.xkeep', true) !== false, sheet: store.get('gs.xsheet', true) !== false, dpi: +store.get('gs.xdpi', 150) === 220 ? 220 : 150, one: X.xOne(), names: X.xNames(), nonames: X.xNoNames(), edit: X.xEdit(), key: X.keyOn(), fb: X.fbOn(), all: X.xAll(), early: X.xEarly() });
const KEYS = { keep: 'gs.xkeep', sheet: 'gs.xsheet', dpi: 'gs.xdpi', one: 'gs.xone', names: 'gs.xnames', nonames: 'gs.xnonames', edit: 'gs.xedit', fb: 'gs.xfb', all: 'gs.xall', early: 'gs.xearly' };
export const anchorCover = v => store.set('gs.anchorCover', !!v);
export function setOpt(k, v) { if (k === 'key') X.setKey(o => { o.on = v; }); else if (KEYS[k]) store.set(KEYS[k], v); }
// What would go back now: the files, from how many students, who is left out and why (the current Return box's counts).
export function plan() {
  const s = state(), b = s.batch, list = X.exportPlan(true);
  const early = [...new Set(X.exportPlan(true, true).map(o => o.st))].filter(X.gotEarly), nOut = X.xEarly() ? early.length : 0;
  // left out: nothing to give them. Not those kept back because they got theirs early, nor those whose files she left out herself.
  const going = new Set(list.map(o => o.st)), nStu = going.size, skipped = b.students.filter(st => !going.has(st) && !(nOut && early.includes(st)) && !layoutOf(st).some(d => !docAuto(st, d) && !docIn(st, d)));
  const nLeft = b.students.reduce((a, st) => a + layoutOf(st).filter(d => !docAuto(st, d) && !docIn(st, d)).length, 0);
  // files that get a mark key page: those with a proofreading mark on them (the current Return box's hint)
  const nKey = list.filter(o => o.d && X.keyRows(o.d.pages.flatMap(([path, p]) => fileByPath(o.st, path).marks[p] || [])).length).length;
  return { files: list.length, students: nStu, skipped, folders: list.some(o => o.path.includes('/')), left: nLeft, early, nOut, nKey, example: list[0] ? X.nameOut([{ ...list[0] }])[0].path.split('/').pop() : '' };
}
// The things to look at before returning (src/grades.js exportCheck): scores not finished, no paper, a score that disagrees with the
// paper, files with no marks, grades read off a paper to confirm. The same groups and order; each note is made into words by the
// Return tab, so it can be put into the teacher's language.
// A file nothing has been done to (src/grades.js unmarkedFile, with src/draw.js fileMarked): a paper with no marks, typed notes, scan
// readings or handwriting that no page of the layout uses as it is; a Word file not edited, not handwritten, and with no score in it.
function unmarked(st, f) {
  if (f.virtual) return false;
  if (viewable(f)) {
    if (Object.values(f.marks).some(a => a.length) || (f.kami && Object.keys(f.kami).length > 0) || (f.scan && f.scan.found && f.scan.found.length) || f.hand) return false;
    return !layoutOf(st).some(d => !docAuto(st, d) && !docIn(st, d) && d.pages.some(([path]) => path === f.path));
  }
  if (f.kind !== 'docx' || f.edited || f.hand) return false;
  const w = X.wordScore(f);
  return !(w && w.total != null) && !X.wordFound(f, st).length;
}
export function check() {
  const c = { unfinished: [], noPaper: [], disagree: [], unmarked: [], doubts: [] };
  state().batch.students.forEach((st, i) => {
    if (noScore(st)) return;   // she's already said what's going on with this student
    const g = gradeOf(st), name = shownName(st, i);
    if (!g.done) c.unfinished.push({ i, name, part: g.partial ? X.partNote(st) : '' });
    if (!st.files.length) c.noPaper.push({ i, name });
    const d = X.disagreeNote(st); if (d) c.disagree.push({ i, name, note: d });
    for (const f of st.files) if (unmarked(st, f)) c.unmarked.push({ i, name, fname: anonOn() ? '' : f.name, bad: !!f.bad, file: f.path });
    if (g.total != null || g.pct != null) return;   // her own score, or one clear reading, already stands
    if (X.manyReads(st)) { c.doubts.push({ i, name, many: X.readsCount(st) }); return; }
    for (const r of st.doubts || []) c.doubts.push({ i, name, said: X.foundLabel(r) });
  });
  return c;
}
// Of files with no marks (check().unmarked), the ones that aren't going back as the options stand. A paper scored without a mark on it does.
export function staying(list) {
  const going = new Set(X.exportPlan(true, true).flatMap(o => (o.d ? o.d.pages.map(([path]) => path).concat((o.d.words || []).map(f => f.path)) : [o.f.path]).map(path => o.st.key + '\n' + path)));
  return list.filter(o => !going.has(state().batch.students[o.i].key + '\n' + o.file));
}
// A finished score, a rubric row or a comment: something to give back even with no paper.
export const graded = st => saidTry(st) >= 0;
let busy = false;
export const exporting = () => busy;
// Every marked file, flattened as the current app flattens it, into a ZIP (or a new folder inside one she picked, so nothing there is
// written over). Returns the files made and any that couldn't be, with the current app's reason for each.
export async function exportAll({ keep = opts().keep, dpi = opts().dpi, sheet = opts().sheet, dir = null, onStep = () => {} } = {}) {
  if (busy) throw new Error('busy');
  busy = true;
  try {
    await M.saveNowDone();
    const b = state().batch;
    if (b.lineBusy) await b.lineRun;
    const o = opts(), files = {}, failed = [], fbGiven = new Set(), tnGiven = new Set();
    let into = null, folder = '';
    const putOut = async (path, make, st) => {
      try {
        const bytes = await make();
        if (dir) {
          const parts = path.split('/'); let h = await (into ||= X.newFolder(dir, 'Marked - ' + b.name)); folder = h.name;
          for (const part of parts.slice(0, -1)) h = await h.getDirectoryHandle(part, { create: true });
          const w = await (await h.getFileHandle(parts[parts.length - 1], { create: true })).createWritable(); await w.write(bytes); await w.close();
        } else files[path] = [bytes, { level: 0 }];
        return true;
      } catch (er) { console.error(path, er); failed.push({ path, st, why: X.exportWhy(er, !!dir) }); return false; }
    };
    onStep('read', 0, 1);
    await readPapers((n, t) => onStep('read', n, t));
    const items = X.nameOut(X.exportPlan(keep));
    if (sheet && !o.nonames) await putOut(('Grade sheet - ' + b.name + '.pdf').replace(/[\\/:*?"<>|]+/g, '-'), X.buildSheetPdf);
    let nOut = 0;
    for (let i = 0; i < items.length; i++) {
      onStep('bake', i, items.length);
      const it = items[i], fk = X.fbKey(it);
      if (await putOut(it.path, () => it.raw ? it.f.data : X.flattenDoc(it.st, it.d, dpi, o.edit, o.key, o.fb && !fbGiven.has(fk) && !!fbGiven.add(fk), !tnGiven.has(it.st) && !!tnGiven.add(it.st)), it.st)) nOut++;
      if (it.one) for (const x of X.oneLeftOver(it)) if (await putOut(x.path, () => x.bytes, it.st)) nOut++;
    }
    onStep('bake', items.length, items.length);
    await X.unopenable(failed);   // files nothing could be drawn from never reach the plan; they are still named (src/exportreport.js)
    const zip = !dir && Object.keys(files).length ? new Blob([state().fflate.zipSync(files)], { type: 'application/zip' }) : null;
    if (nOut && (dir || zip)) M.setReturned(nOut);
    return { nOut, failed, zip, folder, name: 'Marked - ' + b.name + '.zip', paths: Object.keys(files), files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v[0]])) };
  } finally { busy = false; }
}
// One student's paper on its own (the current app's exportOne): one file as it is, or several in one ZIP. Marks them as exported.
export async function exportOne(st) {
  if (busy) throw new Error('busy');
  busy = true;
  try {
    await M.saveNowDone(); if (hasWord()) { await wordTools(); await (await PARTS.word()).scoresAll(M); }
    const b = state().batch, o = opts(), mine = () => X.nameOut(X.exportPlan(false, true).filter(x => x.st === st));
    await load();
    let items = mine();
    // a grade written on the paper goes on its feedback page, so the paper is read first
    if (!items.length || st.files.some(f => viewable(f) && f.kami === undefined)) { await readPapers(undefined, st); items = mine(); }
    if (!items.length) return { none: true };
    const files = {}, failed = [], fbGiven = new Set();
    let tnGiven = false;
    for (const it of items) {
      const base = it.path.split('/').pop(), name = o.nonames || o.names || base.includes(st.key) ? base : st.key + ' - ' + base;
      const fk = X.fbKey(it);
      try {
        files[name] = it.raw ? it.f.data : await X.flattenDoc(st, it.d, 150, o.edit, o.key, o.fb && !fbGiven.has(fk) && !!fbGiven.add(fk), !tnGiven && (tnGiven = true));
        if (it.one) for (const x of X.oneLeftOver(it)) files[x.path.split('/').pop()] = x.bytes;
      } catch (er) { console.error(it.path, er); failed.push({ path: it.path, st, why: X.exportWhy(er, false) }); }
    }
    const names = Object.keys(files);
    if (!names.length) return { n: 0, failed };
    let blob, name;
    if (names.length === 1) { name = names[0]; blob = new Blob([files[name]], { type: /\.pdf$/i.test(name) ? 'application/pdf' : 'application/octet-stream' }); }
    else { const z = {}; for (const n of names) z[n] = [files[n], { level: 0 }]; name = (o.nonames ? X.fileSafe(X.rosterNum(st) + ' - ' + X.asgName()) : o.names ? X.outStem(st) : st.key + ' - ' + b.name) + '.zip'; blob = new Blob([state().fflate.zipSync(z)], { type: 'application/zip' }); }
    if (state().batch === b && !failed.length) M.markSent(st);   // with a file missing they don't have all of it yet
    return { name, blob, n: names.length, failed };
  } finally { busy = false; }
}
// Anchor papers (src/anchors.js anchorExport): every file of each picked paper, named for the assignment and its level ("Essay -
// Summative High.pdf"), with names covered the way an assistant's copy covers them unless she turned that off; more than one in a ZIP.
export async function anchorsOut() {
  if (busy) throw new Error('busy');
  const picked = X.ANCHORS.map(([k]) => ({ k, j: X.anchorOf(k) })).filter(x => x.j >= 0);
  if (!picked.length) return { none: true };
  busy = true;
  try {
    await M.saveNowDone(); await load();
    const b = state().batch, cover = X.anchorCoverOn(), files = {}, failed = [];
    if (cover) await X.classCommon();
    for (const { k, j } of picked) {
      const st = b.students[j], docs = X.anchorDocs(st);
      if (!docs.length) { failed.push({ lv: X.anchorLabel(k), why: '' }); continue; }
      for (let n = 0; n < docs.length; n++) {
        try { files[X.anchorFile(k, n, docs.length)] = await X.anchorDocPdf(st, docs[n], cover); }
        catch (er) { console.error(er); failed.push({ lv: X.anchorLabel(k), why: X.exportWhy(er, false) }); }
      }
    }
    const names = Object.keys(files);
    if (!names.length) throw new Error(failed.map(f => f.lv + (f.why ? ' (' + f.why + ')' : '')).join(', ') || 'nothing could be made');
    if (names.length === 1) return { name: names[0], blob: new Blob([files[names[0]]], { type: 'application/pdf' }), n: 1, failed };
    const z = {}; for (const nm of names) z[nm] = [files[nm], { level: 0 }];
    return { name: 'Anchor papers - ' + X.nameFreeText(b.name) + '.zip', blob: new Blob([state().fflate.zipSync(z)], { type: 'application/zip' }), n: names.length, failed };
  } finally { busy = false; }
}
// A file to her computer, as the current app's saveBlob does in a browser tab.
export function saveFile(name, blob) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// The checks' way in: one document of one student, flattened as Return would (next/test/browser/mark-out.test.js).
export async function flattenFirst(i, dpi = 150) {
  await readPapers();
  const st = state().batch.students[i], d = layoutOf(st).find(x => docIn(st, x));
  const o = opts();
  return X.flattenDoc(st, d, dpi, o.edit, o.key, o.fb, true);
}
