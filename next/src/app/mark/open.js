// Opening an assignment's papers in the new app, the way the current app reopens a download kept in this browser
// (src/app/open.js intake with fromKeep, from src/app/kept.js reopenKept): the same lifted steps in the same order, so the same
// students, files, pages and marks come out. Nothing here writes: what the current app saves on opening (a card's batchId, a
// quiz from the card) is left for the first change the teacher makes, which saves through students/write.js.
import * as E from '../../engines/gopen.js';
import { use, setupOver, state, kget, kdo, DEFAULT_SETUP } from '../../engines/gcore.js';
import { meGrade, useLib } from '../../engines/gways.js';
import { useStore } from '../../engines/gstore.js';
import { prefs } from '../../students/prefs.js';
import { library, gradingSetup, meta } from '../../students/index.js';
import { keepPapers, saveLibrary, saveWork, bringBack, markNewer, noPapers } from '../../students/write.js';
import * as K from './carry.js';
import { plan, place, likelySet, likelyClass, whoIs, person } from './arrive.js';
import { PARTS } from '../router.js';
import { putRubricOn } from './rubriclib.js';
import { flushOpen, openHold, UnsavedPaper } from '../openwork.js';
import { saving } from '../../services/saving.js';
import { savedStamp } from '../../shared/tabs.js';
import { PHONE } from '../../shared/phone.js';
import './lines.js';
import './arrive-lines.js';
import '../engine-lines.js';   // the engines' own words in the language, before any paper is opened
import { heicSay } from './heic.js';
import { paperNear, letGoVideos, letGoAdded } from './far.js';
import { isFar, bitsOf } from '../../students/videobits.js';
import { toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';

// "Picked up where you left off" (src/app/keep.js pickedUpNew, gopen restore): said once for an assignment in each visit to this
// window, and only on the marking screen itself (audit H-033).
function pickedUp(id, n) {
  if (!n || !/^#\/mark\//.test(location.hash)) return;
  try { const said = JSON.parse(sessionStorage.getItem('gs.pickedUp') || '[]'); if (said.includes(id)) return; sessionStorage.setItem('gs.pickedUp', JSON.stringify(said.concat(id).slice(-40))); } catch {}
  setTimeout(() => { const b = state().batch; if (/^#\/mark\//.test(location.hash) && b && b.id === id) toast(t('arrive.picked_up', { n })); }, 300);
}

export class NotKept extends Error { constructor(id) { super('The papers for this one aren’t kept in this browser.'); this.name = 'NotKept'; this.id = id; } }

// The kept downloads' rows (keptMeta), as loadKept reads them.
async function keptRows() { const m = new Map(); for (const [k, v] of await meta.entries()) m.set(k, v); return m; }

// Her usual way of grading as what a new assignment starts with (src/app/library.js gradeDefaultApply): DEFAULT_SETUP becomes her own.
const DEFAULT_OLD = JSON.parse(JSON.stringify(DEFAULT_SETUP));
function gradeDefaultApply(lib) {
  useLib(lib); const g = meGrade(), d = JSON.parse(JSON.stringify(g ? g.setup : DEFAULT_OLD));
  for (const k of Object.keys(DEFAULT_SETUP)) delete DEFAULT_SETUP[k];
  Object.assign(DEFAULT_SETUP, d);
}
async function begin() {
  // A quick return must wait for the previous screen's final save.
  await flushOpen();
  useStore(prefs);
  const lib = library.json(null) || { classes: [], loose: { id: '', units: [] } };
  for (const c of lib.classes || []) { c.units ||= []; c.names ||= []; }
  lib.loose ||= { id: '', units: [] }; lib.loose.units ||= [];
  // fflate: a download kept as a ZIP is unzipped, and a .doc is told from a Word file, as the current app does
  gradeDefaultApply(lib);
  use({ lib, keptMeta: await keptRows(), setup: setupOver(gradingSetup.json(null)), batch: null, cur: 0, fflate: state().fflate || await PARTS.zip() });
  return lib;
}
// The files of a download as intake reads them: ZIPs opened (a ZIP inside a student's folder opens inside that folder), junk left out.
// fresh: papers being brought in, not read back. Several ZIPs with names of their own, or a ZIP beside other files, are often one per
// student, so what was in each stays together under the ZIP's name (r.zip says which); the parts of one big download don't need it.
async function rawOf(entries, label, fresh, from) {
  const raw = [], bad = [], packed = [], lost = E.zipLost();   // bad: ZIPs that would not open; packed: files in one that no browser can unpack
  const own = p => tidyLabel(p.split('/').pop().replace(/\.zip$/i, '')), tops = entries.filter(e => !e.path.includes('/') && !E.junk(e.path) && !E.houseFile(e.path)), zips = tops.filter(e => /\.zip$/i.test(e.path));
  const apart = fresh && zips.length > 0 && (zips.length < tops.length || new Set(zips.map(e => own(e.path).toLowerCase())).size > 1);
  for (const e of entries) {
    if (E.junk(e.path)) continue;
    if (/\.zip$/i.test(e.path)) {
      const dir = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/') + 1) : '';
      const at = raw.length;
      try { if (e.data) E.unzipInto(e.data, dir, raw, dir ? 1 : 0); else for (const f of await E.unzipFile(e.file, dir, raw, dir ? 1 : 0, isFar)) packed.push(e.path + '/' + f.replace(/\\/g, '/')); if (apart && !dir) for (const r of raw.slice(at)) { r.zip = own(e.path); r.path = r.zip + '/' + r.path; } } catch (er) { console.warn(er); if (dir) raw.push({ path: e.path, file: e.file, data: e.data }); else bad.push(e.path); continue; }
      if (!label && !dir && !apart) label = own(e.path);
      continue;
    }
    raw.push({ path: e.path, file: e.file, data: e.data, ...(e.given ? { given: true } : {}) });
  }
  if (fresh) apartPaths(raw);
  // from: the one folder or ZIP they came in, by its own name
  return { raw, label: fresh && label ? tidyLabel(label) : label, bad, packed, lost: E.zipLost() - lost, from: from ? tidyLabel(from) : tops.length === 1 && zips.length ? own(zips[0].path) : '' };
}
// No two files with one path: the second would open, and be saved, as the first.
function apartPaths(raw) {
  const used = new Set();
  for (const r of raw) { const was = r.path; let n = 2; while (used.has(r.path.toLowerCase())) r.path = was.replace(/(\.[^./]+)?$/, ' (' + n++ + ')$1'); used.add(r.path.toLowerCase()); }
}
// The same files with each ZIP's name taken back off: how they came in before, and how a ZIP of student folders is best read.
const unzipped = (raw, one) => { const l = raw.map(r => (r.zip && (!one || one(r.zip)) ? { ...r, path: r.path.slice(r.zip.length + 1) } : { ...r })); apartPaths(l); return l; };
// A download's name without what Google Drive and the browser add to it: "Essay-20261223T081500Z-3-001", "Essay (1)".
const tidyLabel = s => s.replace(/-\d{8}T\d{6}Z(-\d+)*$/, '').replace(/\s*\(\d+\)$/, '').trim() || s;
// How many files are made ready at once. Each photo being checked is a whole decoded picture in memory (about 50 MB), so a phone does two.
const AT_ONCE = PHONE ? 2 : 6;
// The bytes of files just picked, but for a video only its short pieces (r.film, as far.js keeps them): a class's videos together can be
// more than the computer's memory, so each stays a file until it is kept (students/write.js putPapers).
async function readIn(raw) {
  for (const r of raw) if (r.data && isFar(r.path, r.data.length)) { r.file = new File([r.data], r.path.split('/').pop()); delete r.data; }   // from a ZIP inside the ZIP, or Drive
  await Promise.all(raw.filter(r => !r.data && !r.film && r.file && !r.file.far).map(async r => {
    if (isFar(r.path, r.file.size)) r.film = { size: r.file.size, bits: await bitsOf(r.file), far: { blob: r.file } };
    else r.data = new Uint8Array(await r.file.arrayBuffer());
  }));
}
const photo = (path, d) => /\.(png|jpe?g)$/i.test(path) && !!d && (d[0] === 0xff && d[1] === 0xd8 || d[0] === 0x89 && d[1] === 0x50);   // by its bytes too: an iPhone photo is often called .jpg
// Each student's files, and the list of what is kept in this browser (every file, the house files too). onPaper(n, of): how many
// students' papers are ready so far.
async function studentsOf(raw, onPaper) {
  await E.srcRead(raw);
  await E.spellLikeSaved(raw);
  // a photo of a paper becomes a PDF page (makeFile, pictureToPdf), which needs pdf-lib: loaded first when there is one
  if (!state().PDFLib && raw.some(r => /\.(png|jpe?g|gif|webp|bmp|heic|heif|tiff?|avif)$/i.test(r.path))) use({ PDFLib: await PARTS.pdflib() });
  heicSay(raw.map(r => r.path));
  const map = E.groupRaw(raw), keys = [...map.keys()].sort(E.natural), students = [], keepList = [], jobs = [];
  // Read raw File objects in parallel instead of sequentially awaiting every file across 30+ students
  await readIn(raw);
  for (const key of keys) {
    const files = [], st = { left: 0 };
    for (const r of map.get(key).sort((a, b) => E.natural(a.path, b.path))) {
      const far = r.data ? null : r.film || (r.file && r.file.far ? r.file : null), data = far ? far.bits : r.data || null;
      keepList.push({ path: r.path, data, ...(r.film && { file: r.file }) });
      if (!E.houseFile(r.path)) jobs.push({ path: r.path, data, far, files, at: st.left++, st });
    }
    if (!st.left) continue;
    students.push({ key, files, grade: { rubric: [], points: '', comment: '' }, layout: null, inc: {} });
  }
  // Photos are checked a few at once, and each lands in its own place, so the order is the same. Everything else takes turns: an
  // iPhone photo's decoder holds one picture at a time (src/intake.js heicToPdf).
  const of = students.length; let next = 0, done = 0, turn = Promise.resolve();
  const work = async () => {
    while (next < jobs.length) {
      const j = jobs[next++], make = () => E.makeFile(j.path, j.data);
      j.files[j.at] = await (photo(j.path, j.data) ? make() : (turn = turn.then(make)));
      if (j.far) Object.assign(j.files[j.at], { size: j.far.size, far: j.far.far });   // a video, still in the database (mark/far.js)
      if (!--j.st.left && onPaper) onPaper(++done, of);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return { students, keepList };
}

// The papers under the students of the class they are for (mark/arrive.js), whatever folders they came in. Left just as they are when
// their folders are the students already, when the class has no names, or when this download or an older copy of it was marked that
// way before: its saved marks are under those names. One brought in before with nothing marked yet is sorted afresh (old: its id).
// Brought in on no assignment (Home), the class is the one whose roster names them, and the teacher is asked which of its assignments
// they are for. Returns { card } once they are placed, or null when the teacher stopped.
async function sortOut(got, { lib, assignment, cls, sort }) {
  const at = assignment && E.findItem(assignment.id), marked = async l => { await E.srcRead(l); await E.spellLikeSaved(l); const id = E.batchIdOf(l); return K.hasWork(E.newestWork(prefs.get(id, null), await kget('work', id))) ? '' : id; };
  if (got.raw.some(r => r.zip)) { const flat = unzipped(got.raw); if (!await marked(flat)) { got.raw = flat; return {}; } }
  const all = got.raw, id = await marked(all);
  if (!id) return {};
  for (const r of all) if (r.now) r.path = r.now;   // kept under garbled names and not marked: read properly this time
  const old = state().keptMeta.has(id) ? id : null, papers = all.filter(r => !E.houseFile(r.path)), given = papers.every(r => r.given);
  // One student's own folder, opened to what is in it: their name is the folder's, and it goes back on
  const whose = k => (k.names && k.names.length ? whoIs(got.from, k.names.map(n => person(n, k.info && k.info[n]))).sure : false);
  const mine = got.from && (cls || at ? [cls || at.c] : lib.classes).filter(whose), solo = !given && !!mine && mine.length > 0 && !lib.classes.some(k => (k.names || []).length && plan(papers.map(r => r.path), k.names, k.info).found > 1);
  if (solo) for (const r of all) r.path = got.from + '/' + r.path;
  const c = cls || (at ? at.c : solo ? (mine.length === 1 ? mine[0] : null) : likelyClass(papers.map(r => r.path), lib.classes));
  if (!c || !(c.names || []).length) { loosen(got); return { old }; }
  // what Windows leaves beside papers (desktop.ini) is nobody's: it goes with the first file of its folder, or not at all
  const raw = papers, p = plan(raw.map(r => r.path), c.names, c.info, given);
  let to = p.groups.map(g => (g.i < 0 ? (g.folder ? g.label : null) : c.names[g.i])), only = null;
  await readIn(all);
  const named = p.found ? place(raw, p, to) : [], was = await K.namedAs(id, [all, named], assignment);
  if (was === all) return {};
  const stay = p.asIs && was !== named;
  // the class's assignments still waiting for papers, the newest first (an older copy knows its own)
  const cards = assignment || !sort || was ? [] : (c.units || []).flatMap(u => u.items).filter(x => !x.batchId && !x.typed).reverse().map(x => ({ id: x.id, name: x.name }));
  if (!p.found) loosen(got);
  if (stay && !cards.length) return { old };
  // for this class's assignment, but another class's roster is the one that knows them
  const theirs = assignment && likelyClass(raw.map(r => r.path), lib.classes), other = !given && theirs && theirs !== c && plan(raw.map(r => r.path), theirs.names, theirs.info).found > p.found ? theirs.name : '';
  if (other) to = p.groups.map((g, k) => (g.sure || !g.folder ? to[k] : g.label));   // one shared word with someone here is no sign at all then
  const pick = p.sets.length ? likelySet(p.sets, assignment ? assignment.name : got.label) : -1;
  let card = null;
  if (cards.length || other || p.sets.length || p.groups.some(g => !g.sure)) {
    const near = cards.length ? likelySet(cards, got.from || got.label) : -1;
    const said = sort ? await sort({ plan: p, cls: c, title: assignment ? assignment.name : '', pick, to, cards, card: near < 0 ? '' : cards[near].id, other }) : { to, only: pick < 0 ? null : new Set(p.sets[pick].files) };
    if (!said) return null;
    ({ to, only, card } = said);
  }
  if (stay) return { card, old };
  got.raw = place(raw, p, to, only); got.sorted = { n: got.raw.length, students: new Set(got.raw.map(r => r.path.split('/')[0])).size };
  return got.raw.length ? { card, old } : null;
}
// Nobody's roster to sort by: a ZIP that holds only folders is a part of the class, so its folders are the students, not the ZIP.
function loosen(got) { if (got.raw.some(r => r.zip)) got.raw = unzipped(got.raw, z => got.raw.every(r => r.zip !== z || r.path.slice(z.length + 1).includes('/'))); }

// Papers for an assignment that has papers already: a late one or two dropped on its card, or the whole class downloaded again. When a
// good part of the students there now are not in what came in, the teacher is asked whether to add these to them or start again.
// Returns { name, n (students in these), have, missing }, or null when there is nothing to ask.
async function lateFor(raw, assignment) {
  const id = assignment.batchId; if (!id || E.batchIdOf(raw) === id) return null;
  const rec = await kget('papers', id), work = rec && rec.entries ? null : E.newestWork(prefs.get(id, null), await kget('work', id));
  if (!work && !(rec && rec.entries)) return null;   // the papers are on another device: the students she has marked there say who is in it
  const at = E.findItem(assignment.id), c = at && at.c, plain = l => l.filter(p => !E.houseFile(p)), was = work ? Object.keys(work.s || {}).map(k => k + '/') : plain(rec.entries.map(e => e.path)), now = plain(raw.map(r => r.path));
  const top = p => E.nfc(p.includes('/') ? p.split('/')[0] : p.replace(/\.[^.]+$/, ''));
  // the same student however each copy names them: by the roster where it knows them, else by the folder or file name
  const who = (paths, given) => { const out = new Set(), left = new Set(paths.map((_, k) => k)), p = c && (c.names || []).length ? plan(paths, c.names, c.info, given) : { groups: [] }; for (const g of p.groups) if (g.sure) { out.add(g.i); for (const k of g.files) left.delete(k); } for (const k of left) out.add(top(paths[k])); return out; };
  const a = who(was), b = who(now, raw.every(r => r.given)), missing = [...a].filter(x => !b.has(x)).length;
  return missing && (missing >= 3 || missing * 3 >= a.size) ? { name: assignment.name, n: b.size, have: a.size, missing } : null;
}

const stem = s => s.replace(/\.[A-Za-z0-9]{1,5}$/, '');
// One PDF by itself that says no student's name, not opened before, on Home or on an assignment with no papers yet, with a roster to
// split it onto: it may be a scan of the whole class.
async function wholeClass(got, entries, { lib, assignment, cls }) {
  const r = got.raw[0]; if (entries.length !== 1 || got.raw.length !== 1 || r.zip || !/\.pdf$/i.test(entries[0].path)) return false;
  const at = assignment && E.findItem(assignment.id), on = cls || (at && at.c), id = E.batchIdOf(got.raw);
  if ((at && at.it.batchId) || state().keptMeta.has(id) || await kget('work', id)) return false;
  const rosters = (lib.classes || []).filter(k => (k.names || []).length); if (on ? !rosters.some(k => k.id === on.id) : !rosters.length) return false;
  const said = [...r.path.split('/').map(stem), got.from || ''];
  return !rosters.some(k => { const people = k.names.map(n => person(n, k.info && k.info[n])); return said.some(s => s && whoIs(s, people).who.length); });
}

// question(q): how the screen asks which rubric to use when the card and the saved work disagree (returns 'a', 'b' or null).
// onPaper(n, of): students' papers made ready to show.
// onStep(n, of): papers coming down from her Google Drive, the first time a download is opened on this device (src/app/drive.js dvPull).
// The page left with a download open (an iPhone going to Google's page to sign in, a reload): the first opening after it is on the
// student she was on. The saved work names the student of the last change, and it isn't written again only for that.
const AT = 'gsn.mark.at';
let left = null;
try { left = JSON.parse(sessionStorage.getItem(AT)); } catch {}
window.addEventListener('pagehide', () => {
  const { batch, cur } = state(), key = batch && batch === openHold() && batch.students[cur]?.key;
  try { if (key) sessionStorage.setItem(AT, JSON.stringify([batch.id, key])); else if (!left) sessionStorage.removeItem(AT); } catch {}
});
export async function openKept(id, { question, onStep, onPaper } = {}) {
  let lib;
  try { lib = await begin(); }
  catch (e) {
    // Export what I have must still open the unsaved paper, even if
    // neither copy could be written. Do not read a stale copy over it.
    const { batch, cur, setup, lib } = state();
    if (e instanceof UnsavedPaper && batch === openHold() && batch?.id === id) return { batch, cur, setup, lib };
    throw e;
  }
  let rec = await paperNear(id);
  const S = saving();
  if (!rec && S && S.inDrive(id)) { await S.pull(id, onStep); rec = await paperNear(id); }
  if (!rec) throw new NotKept(id);
  let { raw, label } = await rawOf(rec.entries, rec.label);
  if (!raw.length) throw new NotKept(id);
  const { students } = await studentsOf(raw, onPaper);
  const r = await assemble({ raw, label, students, lib, assignment: E.cardOfKept(id), question });
  if (r) noPapers(r.batch).catch(e => console.error(e));
  // work just carried over from an older copy says so once, as the download opens (carrySay)
  if (r && carriedNow === id) { r.carried = true; carriedNow = null; }
  const at = r && left?.[0] === id ? r.batch.students.findIndex(st => st.key === left[1]) : -1;
  if (r) left = null;
  if (at >= 0) use({ cur: r.cur = at });
  if (r && zipBads.has(id)) r.batch.zipBad = zipBads.get(id);
  return r;
}
let carriedNow = null;
// What a ZIP could not give up, for the opening report in this visit: { names } the ZIPs that would not open or { skip } how many files
// could not be unpacked, n of them, and in: the paths that say whose they were (mark/report.jsx).
const zipBads = new Map();
const zipBad = got => got.bad.length ? { names: got.bad.map(p => p.split('/').pop()), n: got.bad.length, in: got.bad.concat(got.packed) } : got.lost ? { skip: got.lost, n: got.lost, in: got.packed } : null;

// take: it was a take-home file, not papers (src/app/open.js intake says so)
// zip: it was a ZIP that would not open: 'bad' (damaged or with a password), or 'packed' (its files are packed in a way no browser can
// unpack, as Windows does with a very large one)
export class NothingIn extends Error { constructor(take, zip) { super('Nothing found in what you dropped'); this.name = 'NothingIn'; this.take = !!take; this.zip = zip || ''; } }
// Papers brought in (src/app/open.js intake, not from the kept list): the same steps, then the papers are kept in this browser and,
// for an assignment card, the card is linked to them (assignment.batchId), each through students/write.js. entries: [{ path, file|data }].
// A newer copy of a download already worked on brings that work over (mark/carry.js); carry(e) asks when it isn't plainly the same one.
// An entry with given: the teacher said whose it is, and its folder is that student (mark/bringin.jsx MatchRoster).
// from: the folder they came in, by name. cls: the class they are for, when no assignment says it. sort(ask): shows what could not be settled by name (mark/arrive-box.jsx) and
// answers { to, only }, or null to stop; without it, what is sure is placed and the rest comes in as it stands.
// more(q): these leave out students the assignment has papers from (lateFor): 'add' puts them with those papers, which returns
// { add, list } for the marking screen to open and place them, 'over' starts again with these, and null stops.
// scan(q): one PDF that could be a scan of the whole class (wholeClass): 'split' returns { split, cls }, the file for the split box
// (mark/split.jsx), 'one' goes on as one paper, and null stops.
export async function bringIn(entries, { label, from, assignment, cls, question, carry, drive, sort, more, scan } = {}) {
  const lib = await begin();
  if (entries.length === 1 && /\.gswork$/i.test(entries[0].path)) throw new NothingIn(true);
  const got = await rawOf(entries, label, true, from);
  if (!got.raw.length) throw new NothingIn(false, got.bad.length ? 'bad' : got.lost ? 'packed' : '');
  if (scan && await wholeClass(got, entries, { lib, assignment, cls })) {
    const r = got.raw[0], name = r.path.split('/').pop(); r.data ||= new Uint8Array(await r.file.arrayBuffer());
    const said = await scan({ name: stem(name), data: r.data }); if (!said) return null;
    if (said === 'split') return { split: r.file || new File([r.data], name, { type: 'application/pdf' }), cls: cls ? cls.id : '' };
  }
  const put = await sortOut(got, { lib, assignment, cls, sort });
  if (!put) return null;
  if (put.card) assignment = (E.findItem(put.card) || {}).it;
  const late = more && assignment && await lateFor(got.raw, (E.findItem(assignment.id) || {}).it || assignment);
  if (late) {
    const said = await more(late); if (!said) return null;
    if (said === 'add') return { lost: got.lost, bad: got.bad.length, add: ((E.findItem(assignment.id) || {}).it || assignment).batchId, list: got.raw.filter(r => !E.houseFile(r.path)).map(r => ({ path: r.path, file: r.file || new File([r.data], r.path.split('/').pop()), given: r.given })) };
  }
  const { students, keepList } = await studentsOf(got.raw);
  if (!students.length) throw new NothingIn();
  const id = E.batchIdOf(got.raw);
  if (assignment) assignment = (E.findItem(assignment.id) || {}).it || assignment;
  const paperList = keepList.filter(e => !E.houseFile(e.path));
  const sameSize = await K.changedInPlace(id, paperList).catch(e => { console.error(e); return []; });   // same names and sizes, different bytes
  const earlier = paperList.every(e => E.isNotes(e.data)) ? null : await K.findEarlier(id, paperList, assignment, carry).catch(e => { console.error(e); return null; });
  if (earlier && earlier.asg) assignment = earlier.asg;
  if (!assignment) assignment = E.cardOfKept(id);
  const r = await assemble({ raw: got.raw, label: got.label, students, lib, assignment, question, earlier, paperList });
  if (!r) return null;
  r.sorted = got.sorted; r.lost = got.lost; r.bad = got.bad.length;
  if (zipBad(got)) zipBads.set(id, zipBad(got)); else zipBads.delete(id);
  const b = r.batch;
  // a download she forgot, brought in again: kept, and saved straight away so it stays (src/folder.js folderPapers)
  const back = bringBack(id);
  await keepPapers(b, got.label, keepList);
  // the same papers from before they were sorted, with nothing marked on them: the older copy of these
  if (put.old && put.old !== id) { const m = state().keptMeta.get(put.old); if (m) m.newer = id; await markNewer(put.old, id).catch(e => console.error(e)); }
  if (back && !earlier && !drive && !sameSize.length && !(b.fresh && b.keptWork && b.keptWork.scan)) await saveWork(id, d => { d.s = d.s || {}; }, { fresh: true });
  // the carried work is this download's first saved work, so it is there when the papers open for marking
  if (earlier) { const kw = b.keptWork; await saveWork(id, d => { for (const k of Object.keys(kw)) if (k !== 't' && kw[k] !== undefined) d[k] = kw[k]; }, { fresh: true }); carriedNow = id; r.sorted = null; }   // the box that says the work came over says enough
  else if (b.fresh && b.keptWork && b.keptWork.scan) await saveWork(id, d => { d.s = {}; d.scan = b.keptWork.scan; }, { fresh: true });
  // papers picked in Drive: Return can save the marked ones next to them (batch.drive, as src/app/drive.js openFromDrive keeps it)
  if (drive) { b.drive = drive; await saveWork(id, d => { d.s = d.s || {}; d.drive = drive; }, { fresh: true }); }
  if (sameSize.length) { K.flagInPlace(sameSize); const c = b.carry; await saveWork(id, d => { d.carry = c; }, { fresh: true }); r.changed = sameSize.length; }
  if (assignment) {
    const aid = assignment.id, su = { ...state().setup, spot: undefined };
    await saveLibrary(l => { const f = findIn(l, aid); if (f) { f.batchId = id; f.opened = Date.now(); if (!f.setup || r.toCard) f.setup = su; } });
  }
  letGoVideos(id, b.students, keepList);
  return r;
}
export const findIn = (l, id) => { for (const c of [...(l.classes || []), l.loose].filter(Boolean)) for (const u of c.units || []) for (const it of u.items || []) if (it.id === id) return it; return null; };

// Her saved marks and scores for this download. A read that fails is tried once more and then stops the opening, so the paper never
// opens unmarked over work that is there, where the first mark would save over her scoring (audit H-025).
async function workAt(bid) {
  const read = () => kdo('work', 'readonly', o => o.get(bid));
  try { return (await read()) || null; } catch (e) { console.error(e); }
  await new Promise(r => setTimeout(r, 400));
  return (await read()) || null;
}
// Install the counterpart to loadEdits as soon as the batch is opened.
// Include edited Word papers and removals synchronously in every snapshot,
// including the final one taken when leaving the page (src/folder.js stampWork).
function stampWork(b, data) {
  for (const st of b.students) for (const f of st.files) if (f.edited) ((data.s[st.key] ||= { f: {}, g: st.grade, h: {} }).e ||= {})[f.path] = f.edited;
  if (b.goneNow) data.gone = b.goneNow;
}
async function assemble({ raw, label, students, lib, assignment, question, earlier, paperList }) {
  const bid = E.batchIdOf(raw);
  // Capture the window stamp BEFORE reading. A save while opening the
  // download must still force a merge on the first edit.
  const seen = savedStamp(bid), keptWork = await workAt(bid);
  const work0 = E.newestWork(prefs.get(bid, null), keptWork);
  const rub = await rubricAt(assignment, work0, (assignment && assignment.name) || label || 'This download', question);
  if (!rub) return null;
  const batch = { id: bid, name: (assignment && assignment.name) || label || 'Your download', students, assignment: assignment || null, opened: Date.now() };
  let setup = state().setup;
  if (rub.su) setup = setupOver(rub.su);
  delete setup.spot;
  use({ batch, setup, stampWork });
  batch.keptWork = keptWork;
  // no work saved for it yet (papers just brought in): its first save makes the record (students/write.js saveWork fresh)
  if (!keptWork && !prefs.get(bid, null)) batch.fresh = true;
  if (earlier) await K.carryInto(earlier, paperList);   // or the work from the older copy of this download
  else if (paperList && !keptWork && !prefs.get(bid, null)) { const scan = await K.carryScan(bid, paperList).catch(e => { console.error(e); return null; }); if (scan) batch.keptWork = { t: Date.now(), s: {}, scan }; }
  const saved = E.newestWork(prefs.get(bid, null), batch.keptWork);
  await putRubricOn();
  if (earlier) await K.carryRubric(earlier);
  await E.loadAdded(); letGoAdded(batch);
  if (setup.rubricPage) await putRubricOn(batch.students.filter(st => !st.files.some(f => f.virtual)));
  // her rubric file isn't in this browser, so no copies could go on the papers; the marks on them are kept for when she chooses it again
  if (E.rubricMissing()) setTimeout(() => { const b = state().batch; if (/^#\/mark\//.test(location.hash) && b && b.id === bid) toast(t('arrive.rp_missing'), { ms: 12000 }); }, 600);
  await E.loadRefs();
  await E.loadEdits();
  batch.revs = E.revsOf(E.revsBase(saved));
  batch.seen = seen;
  batch.lastS = saved && saved.s;
  E.restore();
  if (saved && carriedNow !== bid) pickedUp(batch.id, batch.students.filter(st => saved.s && saved.s[st.key]).length);
  await E.photoTurns();
  if (saved && saved.cls != null) batch.classId = saved.cls;
  E.rosterSort();
  if (earlier) K.carryRoster(earlier);
  if (batch.classId && (!saved || saved.cls == null)) Object.assign(batch.revs.ph, E.partHashes({ cls: batch.classId }));
  if (batch.restoredKey) { const k = batch.students.findIndex(st => st.key === batch.restoredKey); if (k >= 0) batch.restoredCur = k; }
  if (assignment && assignment.goal && !batch.goal && !assignment.batchId) batch.goal = assignment.goal;
  if (assignment && assignment.quiz && assignment.quiz.made && (!batch.quiz || JSON.stringify(batch.quiz.made) !== JSON.stringify(assignment.quiz.made))) batch.quiz = E.qmkFor(batch.quiz, assignment.quiz);
  else if (assignment && assignment.quiz && !batch.quiz && !assignment.batchId) batch.quiz = JSON.parse(JSON.stringify(assignment.quiz));
  const cur = Math.max(0, batch.restoredCur || 0);
  use({ cur });
  return { batch, setup: state().setup, lib, cur, toCard: !!rub.toCard };
}
// Which rubric the papers open with (src/app/open.js rubricAtOpen): the card's, or what the work was scored with, or the last one
// saved. When the two disagree and would change a score, the screen asks (question returns 'a' for the card's, 'b' for the work's).
async function rubricAt(card, work, name, question) {
  const mine = card && card.setup, own = work && work.setup;
  if (mine && own && E.rubricsDiffer(mine, own) && E.workScored(work)) {
    const said = question ? await question({ a: mine, b: own, name }) : 'b';
    return said && (said === 'a' ? { su: mine, said } : { su: own, said, toCard: true });
  }
  if (mine || own) return { su: mine || own };
  const last = setupOver(card ? gradingSetup.json(null) : state().setup), fit = E.workScored(work) ? E.rubricFitting(work, last) : null;
  if (fit) {
    const said = question ? await question({ a: last, b: fit, name, fit: true }) : 'b';
    return said && { su: said === 'a' ? last : fit, said };
  }
  return { su: card ? last : null };
}
