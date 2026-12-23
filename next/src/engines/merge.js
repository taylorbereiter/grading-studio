// MADE BY next/build.js FROM src/merge.js. Do not edit: change src/merge.js and build again.
/* eslint-disable */
/* ---------------- merging two copies of her work: nothing here touches the page or storage ---------------- */
// Each student's record says which saves it has seen: rec.v = { device: counter }, moved on by every save that changes it. rec.at is when it last
// changed and rec.ft has one time per file. (st.grade.at and atR are the score's own times.) Old records have none of this and still merge.
// The two computers' clocks can disagree, so order comes from v: a copy that has seen everything the other has is the newer one, whatever the clocks say.
// If each has seen something the other hasn't, both changed since they last matched, and she's shown both. Times only break a tie the order can't,
// which is when an old record has no history to go on.
// An old record stands for its own content, as { '~hash': 1 }. Its first change keeps that entry, so the changed copy is known to come after the old one.
// The take-home file and year archive carry the same grading records in
// both apps. A row advertising grades or papers is not the work itself.
function checkDownloads(state, ls, papers) {
  if ('gs.lib' in ls && !Array.isArray(JSON.parse(ls['gs.lib'])?.classes)) throw new Error('Unreadable library');
  for (const [id, m] of Object.entries(state.meta)) {
    if (!syncMap(m) || ((m.scored || m.marked || m.partial || m.fb) && !syncMap(state.work[id]?.s))) throw new Error('Missing work');
    if (m.papers && !papers.has(id)) throw new Error('Missing papers');
  }
  for (const w of Object.values(state.work)) if (!w || typeof w !== 'object' || Array.isArray(w)) throw new Error('Unreadable work');
}
function checkBackup(want, got) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const records = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => same(a[k], b[k]));
  return records(want.work, got.work) && records(want.meta, got.meta) && same(want.tomb, got.tomb) &&
    same(want.ls, got.ls) && want.plan === (got.plan || []).length &&
    want.papers.every(id => got.papers[id]?.entries.length);
}
// A browser download can be canceled or renamed after we hand it off.
// Compare the actual file with the authenticated copy in bounded pieces.
async function checkedDownload(blob, file) {
  if (!file) throw new DOMException('Canceled', 'AbortError');
  const mismatch = () => { throw Object.assign(new Error('Different download'), { download: true }); };
  if (!blob.size || file.size !== blob.size) mismatch();
  const step = 4 * 1024 * 1024;
  for (let i = 0; i < blob.size; i += step) {
    const read = async b => new Uint8Array(await b.slice(i, i + step).arrayBuffer());
    const [a, b] = await Promise.all([read(blob), read(file)]);
    if (a.length !== Math.min(step, blob.size - i) || b.length !== a.length) mismatch();
    for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) mismatch();
  }
  return file.name;
}
// Download rows do not change when someone edits a typed grade. Count the
// newer quick/full copies as well, and warn separately about library edits.
// A timestamp alone can never prove that every kind of work was backed up.
function removalStatus(A, ls, last) {
  const ids = [...new Set([...Object.keys(A.meta), ...Object.keys(A.work)])];
  const newer = ids.filter(id => Math.max(A.meta[id]?.t || 0, A.work[id]?.t || 0) > last).length;
  const lib = JSON.parse(ls['gs.lib'] ?? '{"classes":[]}');
  if (!Array.isArray(lib?.classes)) throw new Error('Unreadable library');
  const changed = [...libWalk(lib).values()].some(({ node }) => node.at > last ||
    Object.values(node.typed?.s || {}).some(r => r?.t > last) || Object.values(node.typed?.gone || {}).some(t => t > last)) ||
    Object.values(lib.gone || {}).some(r => r?.t > last);
  const stamp = hashOf([A, ls['gs.lib'], ls['gs.bank'], ls['gs.rubrics'], ls['gs.school'], last]);
  return { n: ids.length, last, newer, changed, stamp };
}
// Reading, writing and authenticating an archive can take minutes. A tab
// may have saved more work by the time all windows have finished saving.
function checkArchive(stamp, state, ls) {
  if (!stamp || removalStatus(state, ls, 0).stamp !== stamp) throw Object.assign(new Error('Work changed during archive'), { changed: true });
}
// Drive has two different file formats. Only an explicit, empty listing
// means "create a new file". Unrecognized bytes must stay recoverable.
const syncMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
// Check the temporary file before it can replace the previous good one.
// A truncated record is recoverable only if the other copy is readable.
function folderDocument(name, raw) {
  const o = JSON.parse(raw);
  if (!syncMap(o) ||
      (name === 'library.json' && (!syncMap(o.ls) || ('gs.lib' in o.ls && !Array.isArray(JSON.parse(o.ls['gs.lib'])?.classes)))) ||
      (name === 'work.json' && !syncMap(o.s)) ||
      (name === 'gs-folder.json' && (o.app !== 'Grading Studio' || o.v !== 1))) throw new Error('Unreadable ' + name);
  return o;
}
function syncListing(result) {
  const files = result?.files;
  if (!Array.isArray(files) || files.length > 1 || result.nextPageToken || result.incompleteSearch || (files.length && (typeof files[0]?.id !== 'string' || !files[0].id))) throw new Error('Unclear Drive listing');
  return files.length ? { id: files[0].id } : null;
}
function syncRevision(v) {
  if (!/^\d+$/.test(String(v))) throw new Error('Missing Drive version');
  return String(v);
}
function syncGrading(g) {
  if (g?.app !== 'Grading Studio sync' || g.v !== 1 || !Array.isArray(g.lib?.classes) ||
      ![g.work, g.meta, g.tomb, g.ls].every(syncMap) || (g.files != null && !syncMap(g.files)) ||
      Object.values(g.work).some(w => !syncMap(w?.s))) throw new Error('Unreadable grading file');
  checkDownloads(g, g.ls, new Set());
  return g;
}
function syncPlanner(g) {
  if (![g?.lessons, g?.kv, g?.gone].every(syncMap) || g.app != null || g.v != null ||
      Object.entries(g.lessons).some(([id, l]) => !id || l?.id !== id) ||
      Object.values(g.kv).some(k => !syncMap(k) || !('v' in k)) ||
      [g.lite, g.big].some(x => x != null && !syncMap(x))) throw new Error('Unreadable Planner file');
  return g;
}
const mHash = s => {
  let h1 = 0x811c9dc5, h2 = 0x1234567;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
};
// The same content always comes out the same: keys sorted, and blanks, empty lists and empty objects gone, however each copy happened to write them.
function canon(v) {
  if (v == null || v === '') return undefined;
  if (Array.isArray(v)) {
    const a = v.map(canon);
    while (a.length && a[a.length - 1] === undefined) a.pop();
    return a.length ? a.map(x => x === undefined ? null : x) : undefined;
  }
  if (typeof v !== 'object') return v;
  const o = {};
  for (const k of Object.keys(v).sort()) { const x = canon(v[k]); if (x !== undefined) o[k] = x; }
  return Object.keys(o).length ? o : undefined;
}
const hashOf = v => { const c = canon(v); return c === undefined ? '' : mHash(JSON.stringify(c)); };
// A student's content, without the stamps that say when and where it changed.
function recHash(rec) {
  if (!rec) return '';
  const { v, at, ft, Lp, ...x } = rec;
  if (x.g) { const { at: a, atR, ...g } = x.g; x.g = g; }
  return hashOf(x);
}
const vGeq = (a, b) => Object.keys(b).every(k => (a[k] || 0) >= b[k]);
const vJoin = (a, b) => { const o = { ...a }; for (const k of Object.keys(b)) if (!(o[k] >= b[k])) o[k] = b[k]; return o; };
const vOf = rec => rec && rec.v ? rec.v : (h => h ? { ['~' + h]: 1 } : {})(recHash(rec));
const vBump = (v, dev, now) => ({ ...v, [dev]: Math.max((v[dev] || 0) + 1, now) });
// When this record last changed. t0, the whole download's time, stands in for a record too old to have its own.
function recTime(r, t0) {
  if (!r) return 0;
  const g = r.g || {}, all = [r.at, g.at, ...Object.values(g.atR || {}), ...Object.values(r.ft || {})].filter(Boolean);
  return all.length ? Math.max(...all) : t0 || 0;
}
// 'same', 'a' or 'b' (by: 'order' or 'date'), or 'ask'.
function decideRec(a, b, ta, tb) {
  const ha = recHash(a), hb = recHash(b);
  if (ha === hb) return { pick: 'same' };
  // nothing here yet
  if (!ha && !(a && a.v)) return { pick: 'b', by: 'order' };
  if (!hb && !(b && b.v)) return { pick: 'a', by: 'order' };
  const va = vOf(a), vb = vOf(b), ge = vGeq(va, vb), le = vGeq(vb, va);
  if (ge && !le) return { pick: 'a', by: 'order' };
  if (le && !ge) return { pick: 'b', by: 'order' };
  if (a.v && b.v) return { pick: 'ask' };
  const x = recTime(a, ta), y = recTime(b, tb);
  return x === y ? { pick: 'ask' } : { pick: x > y ? 'a' : 'b', by: 'date' };
}
const BLANK_REC = () => ({ f: {}, g: { rubric: [], points: '', comment: '' }, h: {} });
// Settings of the download itself rather than of a student. Each goes on its own, stamped in w.pv = { setting: v } the way a student's record is, so a change to one is never undone by a change to another.
// w.sv is all of them together, and an old copy has only that, or nothing.
const WORK_SET = ['carry', 'setup', 'cls', 'share', 'drive', 'light', 'lightOpt', 'lightPg', 'lightPgL', 'anon', 'moved', 'removed', 'refSkip', 'quiz', 'groups', 'groupsOwn', 'returned', 'goal', 'clips', 'vrot'];
const setOf = w => { const o = {}; if (w) for (const k of WORK_SET) if (w[k] !== undefined) o[k] = w[k]; return o; };
const setV = w => w && w.sv ? w.sv : (h => h ? { ['~' + h]: 1 } : {})(hashOf(setOf(w)));
const partV = (w, k) => (w.pv && w.pv[k]) || (h => h ? { ['~' + h]: 1 } : {})(hashOf(w[k]));
const partHashes = w => { const o = {}; for (const k of WORK_SET) { const h = hashOf(w && w[k]); if (h) o[k] = h; } return o; };
// When a setting last changed: a counter is a time, and a setting too old to have one goes by the whole download.
const partT = (w, k) => Math.max(0, ...Object.values((w.pv && w.pv[k]) || {}).filter(n => n > 1)) || w.sat || w.t || 0;
// her answer about a setting, among her answers about students
const SET_ASK = 'set:';
// Everything this copy has seen, for checking against a forgotten download.
function workVec(w) {
  let v = setV(w);
  for (const r of Object.values((w && w.s) || {})) v = vJoin(v, vOf(r));
  return v;
}

/* what a save changed */
const FILE_PARTS = ['f', 'h', 'tr', 'r', 'sk', 'e', 'inc'];
function fileHashes(rec) {
  const by = {}, out = {};
  for (const p of FILE_PARTS) for (const path of Object.keys((rec && rec[p]) || {})) (by[path] ||= {})[p] = rec[p][path];
  for (const path of Object.keys(by)) { const h = hashOf(by[path]); if (h) out[path] = h; }
  return out;
}
// What's kept from the last save, to tell what the next one changed.
function revsOf(work) {
  const o = { s: {}, set: hashOf(setOf(work)), sv: work && work.sv, sat: work && work.sat, pv: work && work.pv, ph: partHashes(work), gone: (work && work.gone) || {} };
  for (const [k, r] of Object.entries((work && work.s) || {})) o.s[k] = { h: recHash(r), fh: fileHashes(r), v: r.v, at: r.at, ft: r.ft };
  return o;
}
// Puts the stamps on a save, changing data in place, and returns what to compare the next one with. seen: a forgotten download's tombstone she has opened it past.
function stampData(prev, data, dev, now, seen) {
  const next = { s: {}, gone: prev.gone };
  for (const key of new Set([...Object.keys(data.s), ...Object.keys(prev.s)])) {
    const p = prev.s[key] || { h: '' };
    if (!data.s[key] && !p.h && !p.v) continue;
    // everything on this student was taken off: that's a change too, so the record stays
    const r = data.s[key] ||= BLANK_REC();
    const h = recHash(r), fh = fileHashes(r);
    let { v, at, ft } = p;
    if (h !== p.h) {
      v = vBump(p.v || (p.h ? { ['~' + p.h]: 1 } : {}), dev, now); at = now; ft = { ...p.ft };
      for (const path of new Set([...Object.keys(fh), ...Object.keys(p.fh || {})])) if (fh[path] !== (p.fh || {})[path]) ft[path] = now;
    }
    if (v) r.v = v; if (at) r.at = at; if (ft && Object.keys(ft).length) r.ft = ft;
    next.s[key] = { h, fh, v, at, ft };
  }
  next.set = hashOf(setOf(data)); next.sv = prev.sv; next.sat = prev.sat;
  if (next.set !== prev.set || seen) {
    let v = prev.sv || (prev.set ? { ['~' + prev.set]: 1 } : {});
    if (seen) v = vJoin(v, seen);
    next.sv = vBump(v, dev, now); next.sat = now;
  }
  if (next.sv) data.sv = next.sv; if (next.sat) data.sat = next.sat;
  next.ph = partHashes(data); next.pv = { ...prev.pv };
  for (const k of WORK_SET) if (next.ph[k] !== prev.ph[k]) next.pv[k] = vBump(next.pv[k] || (prev.ph[k] ? { ['~' + prev.ph[k]]: 1 } : {}), dev, now);
  if (Object.keys(next.pv).length) data.pv = next.pv; else delete data.pv;
  next.gone = data.gone = { ...next.gone, ...(data.gone || {}) };
  if (!Object.keys(data.gone).length) delete data.gone;
  return next;
}

/* a rubric and the scores given with it */
// What in a rubric decides a total or a percent: how many rows or points, and the grading scale when its top score is the total possible. A row's name and what each score means don't.
// A setup too old to mention a scale has the usual one. One that says null chose No scale, and its percents are the plain share.
function rubricKey(su) {
  const s = su || {}, pts = s.mode === 'points', max = pts ? +(s.outOf == null ? 10 : s.outOf) || 0 : (!s.criteria ? 12 : typeof rowsMax === 'function' ? rowsMax(s) : s.criteria.length * 4), sc   /* this file also runs on its own in tests, where a row is always 0 to 4 */ = s.scale === undefined ? SCALE12 : s.scale || {};
  const keys = Object.keys(sc).filter(k => sc[k] !== '' && sc[k] != null && !isNaN(+sc[k])).map(Number).sort((a, b) => a - b);
  // rows scored on another scale than 0 to 4 with halves: a different rubric, even when the total is the same
  const own = pts || typeof rowScaleOf !== 'function' ? {} : rowScaleOf(s);
  return JSON.stringify([pts, max, keys.length >= 2 && keys[keys.length - 1] === max ? keys.map(k => [k, +sc[k]]) : 0].concat(Object.keys(own).length ? [own] : []));
}
const rubricsDiffer = (x, y) => rubricKey(x) !== rubricKey(y);
// Has this work got a score that another rubric would show differently? Missing and excused have no number.
function workScored(w) {
  const blank = v => v == null || v === '';
  if (w && Object.keys(w.read || {}).length) return true;
  return !!w && Object.values(w.s || {}).some(r => { const g = (r && r.g) || {}; return g.status !== 'missing' && g.status !== 'excused' && ((g.rubric || []).some(v => v != null) || !blank(g.points) || !blank(g.pk) || !blank(g.sheet)); });
}
const noSpot = s => { const { spot, ...o } = s || {}; return o; };
// Which of two copies of a rubric is the card's: by what it says, and then by what it would score.
function cardSide(x, y, c) {
  const says = s => hashOf(noSpot(s)) === hashOf(noSpot(c)), fits = s => !rubricsDiffer(s, c);
  return says(x) !== says(y) ? (says(x) ? 'a' : 'b') : fits(x) !== fits(y) ? (fits(x) ? 'a' : 'b') : null;
}

/* scores going from one copy's rows to another's */
// A score belongs to a row by its place, and every copy's scores fit that copy's rows. Two copies can have different rows, so a score only crosses over by what can be told about the rows.
// Rows get added or taken out and never moved, so a name that's once on each list is the same row. Between two of those, as many rows on each side are the same rows renamed, and rows on one side only were added or taken out.
// null: nothing shifts. { map, sure }: map[row here] is that row's place on the other list, or null. sure is false when a row can't be told from one renamed, and then only rows that match by name are kept.
function rowLine(from, to) {
  const nf = from.map(normName), nt = to.map(normName), once = (l, n) => l.includes(n) && l.indexOf(n) === l.lastIndexOf(n);
  const named = nt.flatMap((n, t) => once(nt, n) && once(nf, n) ? [[nf.indexOf(n), t]] : []);
  // no name in common and no row gone: renamed rows or a saved rubric, which go by place
  if (!named.length && to.length >= from.length) return null;
  let map = to.map(() => null), f0 = 0, t0 = 0, sure = true;
  for (const [f, t] of [...named, [from.length, to.length]]) {
    if (f < f0) { sure = false; continue; }
    const x = f - f0, y = t - t0;
    if (x === y) for (let k = 0; k < x; k++) map[t0 + k] = f0 + k;
    else if (x && y) sure = false;
    if (t < to.length) map[t] = f;
    f0 = f + 1; t0 = t + 1;
  }
  if (!sure) { map = to.map(() => null); for (const [f, t] of named) map[t] = f; return { map, sure }; }
  return map.every((f, t) => f === t || (f == null && t >= from.length)) ? null : { map, sure };
}
const rowsLine = (x, y) => x && y && x.criteria && y.criteria ? rowLine(x.criteria, y.criteria) : null;
// A student's scores moved to the rows they belong on, each with its own time.
function placeRows(rec, line) {
  const g = rec.g, at = g.atR, out = { ...g, rubric: line.map.map(f => f == null || g.rubric[f] == null ? null : g.rubric[f]) };
  if (at) { out.atR = at.points ? { points: at.points } : {}; line.map.forEach((f, t) => { if (f != null && at[f]) out.atR[t] = at[f]; }); }
  return { ...rec, g: out };
}

/* one download */
// A setting changed on both sides with a safe answer: lists and what's kept per student or per page are pooled, and where they disagree w (the later one) stands.
const SET_POOL = new Set(['share', 'light', 'lightPg', 'lightPgL', 'moved', 'removed', 'refSkip']);
function poolOf(w, l) {
  if (Array.isArray(w) && Array.isArray(l)) return [...new Set([...l, ...w].map(x => JSON.stringify(x)))].map(x => JSON.parse(x));
  if (!w || !l || typeof w !== 'object' || typeof l !== 'object' || Array.isArray(w) || Array.isArray(l)) return w === undefined ? l : w;
  const o = { ...l };
  for (const k of Object.keys(w)) o[k] = poolOf(w[k], l[k]);
  return o;
}
// The Claude code key. A reply can come back with either computer's codes, so a student's other code stays on in share.also = { code: student }.
// The ones that go on being used are from the last ZIP made, or if no ZIP says, the earlier ones (lo).
// A code that points at two students could be anyone's reply, so it stops matching, and the student gets a new one.
function mergeShare(hi, lo) {
  const out = poolOf(hi, lo);
  if (!hi || !lo) return out;
  const by = new Map(), who = (c, k) => { if (!by.has(c)) by.set(c, new Set()); by.get(c).add(k); }, codes = hi.made > (lo.made || 0) ? { ...lo.codes, ...hi.codes } : { ...hi.codes, ...lo.codes }, also = {};
  for (const m of [hi.codes, lo.codes]) for (const [k, c] of Object.entries(m || {})) who(c, k);
  for (const m of [hi.also, lo.also]) for (const [c, k] of Object.entries(m || {})) who(c, k);
  for (const k of Object.keys(codes)) if (by.get(codes[k]).size > 1) delete codes[k];
  for (const [c, ks] of by) { const [k] = ks; if (ks.size === 1 && codes[k] !== c) also[c] = k; }
  out.codes = codes;
  if (Object.keys(also).length) out.also = also; else delete out.also;
  return out;
}
// Which settings changed on both sides are hers to choose: they change grades, whose paper is whose, or who she can see. The rest have a safe answer.
function partAsks(k, x, y, card) {
  // with a card, the only question is one about the scores (below)
  if (k === 'setup') return !card && hashOf(noSpot(x)) !== hashOf(noSpot(y));
  if (k === 'cls') return true;
  if (k === 'anon') return !!(x && x.on) !== !!(y && y.on);
  if (k === 'moved') return Object.keys(x || {}).some(p => y && y[p] != null && y[p] !== x[p]);
  return false;
}
// What's been looked at on each scanned page is pooled. An answer she gave stays given (rec.off only ever gains them), so a fix she put back in one place stays put back in both.
// A fix only one side still has stands unless the other side put it back. her: how many pages have an answer from y that x hasn't.
function mergeScan(x, y) {
  if (!x || !y) { const only = x || y; return { scan: only, her: y ? Object.values(y).reduce((n, q) => n + Object.values(q.rec || {}).filter(r => r.off && Object.keys(r.off).length).length, 0) : 0 }; }
  const scan = {}; let her = 0;
  for (const path of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const p = x[path], q = y[path];
    if (!p || !q) { const m = mergeScan(p && { [path]: p }, q && { [path]: q }); scan[path] = m.scan[path]; her += m.her; continue; }
    const rec = {}, at = {};
    for (const n of new Set([...Object.keys(p.rec || {}), ...Object.keys(q.rec || {})])) {
      const r = (p.rec || {})[n], s = (q.rec || {})[n], off = { ...(s && s.off), ...(r && r.off) };
      rec[n] = { ...s, ...r };
      if (Object.keys(off).length) rec[n].off = off;
      if (Object.keys(off).some(k => !(r && r.off && r.off[k]))) her++;
      const A = (p.at || {})[n] || {}, B = (q.at || {})[n] || {}, o = {};
      for (const [c, why] of [['r', 'turn'], ['k', 'skew']]) {
        const v = A[c] != null ? A[c] : B[c];
        if (v != null && !(A[c] == null && r && r.off && r.off[why]) && !(B[c] == null && s && s.off && s.off[why])) o[c] = v;
      }
      if (Object.keys(o).length) at[n] = o;
    }
    scan[path] = { rec, at };
  }
  return { scan, her };
}
// a and b are two copies of a download's work. o.answers: { student: 'a' | 'b' }, her choices. o.prefer: this side wins everything, for going back to an earlier state.
// o.linked: the download opens from an assignment card. 'ask' or 'a' or 'b' is where a question about the card's rubric stands, and this copy of the rubric goes with it. { setup } is the card's rubric, with no question about it:
// if the two copies would score differently, she's asked unless the newer copy is plainly the card's. Whatever she says goes for the card too (rubricSaid, libFollow).
function mergeWork(a, b, o = {}) {
  if (!a || !b) return { work: a || b, rows: [], ask: [], toA: !a, toB: !b, setIn: [], setBoth: [] };
  const { answers = {}, prefer, dev = 'merge', now = Date.now() } = o, rows = [], ask = [], s = {}, sameV = (x, y) => JSON.stringify(canon(x)) === JSON.stringify(canon(y));
  let toA = false, toB = false, rubricSaid = false;
  const ta = a.t || 0, tb = b.t || 0, as = a.s || {}, bs = b.s || {};
  for (const key of new Set([...Object.keys(as), ...Object.keys(bs)])) {
    const ra = as[key], rb = bs[key];
    let d = decideRec(ra, rb, ta, tb), chosen = false;
    if (prefer && d.pick !== 'same') { d = { pick: prefer, by: 'prefer' }; chosen = true; }
    if (d.pick === 'ask' && answers[key]) { d = { pick: answers[key], by: 'her' }; chosen = true; }
    const row = { key, pick: d.pick, by: d.by, ta: recTime(ra, ta), tb: recTime(rb, tb) };
    rows.push(row);
    if (d.pick === 'ask') { s[key] = ra; ask.push({ key, a: ra, b: rb, ta: row.ta, tb: row.tb }); continue; }
    if (d.pick === 'same') {
      const rec = ra || rb, v = vJoin(vOf(ra), vOf(rb));
      s[key] = Object.keys(v).length && (ra && ra.v || rb && rb.v) ? { ...rec, v } : rec;
      if (s[key].v && JSON.stringify(canon(s[key].v)) !== JSON.stringify(canon(ra && ra.v))) toA = true;
      if (s[key].v && JSON.stringify(canon(s[key].v)) !== JSON.stringify(canon(rb && rb.v))) toB = true;
      continue;
    }
    const win = (d.pick === 'a' ? ra : rb) || BLANK_REC();
    // Her choice comes after both copies, so neither ever overrides it. The order alone gives the winner's own stamps, already ahead of the other's.
    s[key] = chosen ? { ...win, v: vBump(vJoin(vOf(ra), vOf(rb)), dev, now), at: recTime(win) || now } : win;
    if (d.pick === 'b' || chosen) toA = true;
    if (d.pick === 'a' || chosen) toB = true;
  }
  // Settings, one at a time: the same order, and if both changed, her choice or a safe answer.
  const ha = hashOf(setOf(a)), hb = hashOf(setOf(b)), va0 = setV(a), vb0 = setV(b), parts = {}, pv = {}, setIn = [], setBoth = [];
  let sv = vJoin(va0, vb0), merged = false;
  for (const k of WORK_SET) {
    const x = a[k], y = b[k], hx = hashOf(x), hy = hashOf(y), px = a.pv && a.pv[k], py = b.pv && b.pv[k], join = () => vJoin(partV(a, k), partV(b, k));
    let val = x, v = px || py ? join() : undefined;
    if (hx !== hy) {
      // Saved before settings had their own history: the whole download's order is all there is.
      const none = !px && !py && (a.sv || b.sv), vx = none ? va0 : partV(a, k), vy = none ? vb0 : partV(b, k), ge = vGeq(vx, vy), le = vGeq(vy, vx), said = answers[SET_ASK + k];
      const both = w => { const [hi, lo] = w === 'a' ? [x, y] : [y, x]; val = k === 'share' ? mergeShare(hi, lo) : SET_POOL.has(k) ? poolOf(hi, lo) : hi; v = vBump(join(), dev, now); merged = true; };
      const card = k === 'setup' && o.linked && o.linked.setup, newer = ge && !le ? x : le && !ge ? y : null;
      const choose = () => { if (said) { both(said); if (k === 'setup') rubricSaid = true; } else { v = px; ask.push({ key: SET_ASK + k, part: k, a: x, b: y, vb: py, ta: partT(a, k), tb: partT(b, k), notBoth: !!newer }); } };
      if (prefer) { val = prefer === 'a' ? x : y; v = vBump(join(), dev, now); merged = true; }
      // the question is about the card this download opens from
      else if (k === 'setup' && o.linked === 'ask') v = px;
      // and this copy of the rubric goes with her answer
      else if (k === 'setup' && (o.linked === 'a' || o.linked === 'b')) both(o.linked);
      else if (card && rubricsDiffer(x, y) && (workScored(a) || workScored(b)) && (!newer || rubricsDiffer(newer, card))) choose();
      else if (ge && !le) v = px;
      else if (le && !ge) { val = y; v = py; }
      // copies too old to have stamps get no guess about a grade either
      else if (((px && py) || (k === 'setup' && rubricsDiffer(x, y) && (workScored(a) || workScored(b)))) && partAsks(k, x, y, card)) choose();
      else {
        // no scores hang on it, so the card's rubric stands
        const side = card && cardSide(x, y, card);
        both(side || (partT(b, k) > partT(a, k) ? 'b' : 'a'));
        if (!side) setBoth.push({ k, pooled: SET_POOL.has(k) });
      }
      if (hashOf(val) !== hx) { setIn.push(k); toA = true; }
      if (hashOf(val) !== hy) toB = true;
    }
    if (val !== undefined) parts[k] = val;
    if (v) pv[k] = v;
  }
  if (merged) sv = vBump(sv, dev, now);
  const keepSv = !!(a.sv || b.sv || prefer || ha !== hb);
  if (keepSv && !sameV(sv, a.sv)) toA = true;
  if (keepSv && !sameV(sv, b.sv)) toB = true;
  if (!sameV(pv, a.pv)) toA = true;
  if (!sameV(pv, b.pv)) toB = true;
  // A student who stays or comes in under other rows than the ones kept goes by row, and doesn't shift. If the rows can't be told apart, she's asked, and sees each copy's rows.
  const lined = [], su = parts.setup, lineTo = w => su && su.mode !== 'points' ? rowsLine(w.setup, su) : null, scored = r => !!r && !!r.g && (r.g.rubric || []).some(v => v != null);
  for (const row of prefer ? [] : rows) {
    if (row.pick === 'same') continue;
    const key = row.key, ra = as[key], rb = bs[key], said = answers[key];
    let line = lineTo(row.pick === 'b' ? b : a);
    if (line && !line.sure && row.pick !== 'ask' && row.by !== 'her' && scored(s[key])) {
      if (said) { const win = (said === 'a' ? ra : rb) || BLANK_REC(); s[key] = { ...win, v: vBump(vJoin(vOf(ra), vOf(rb)), dev, now), at: recTime(win) || now }; row.pick = said; row.by = 'her'; toA = toB = true; }
      else { row.pick = 'ask'; if (ra) s[key] = ra; else delete s[key]; ask.push({ key, a: ra, b: rb, ta: row.ta, tb: row.tb }); }
      line = lineTo(row.pick === 'b' ? b : a);
    }
    if (!line || !scored(s[key])) continue;
    s[key] = placeRows(s[key], line);
    // until she's answered, this copy keeps its own stamps
    if (row.pick === 'ask') continue;
    s[key].v = vBump(vJoin(vOf(ra), vOf(rb)), dev, now);
    lined.push(key); toA = toB = true;
  }
  if (rowsLine(a.setup, b.setup) || rowsLine(b.setup, a.setup)) {
    const off = [a, b].some(w => { const l = lineTo(w); return l && !l.sure; });
    for (const q of ask) if (!q.part) Object.assign(q, { ca: a.setup.criteria, cb: b.setup.criteria, off });
  }
  const out = { ...a, s };
  for (const k of WORK_SET) delete out[k];
  Object.assign(out, parts);
  if (keepSv) out.sv = sv;
  if (Object.keys(pv).length) out.pv = pv; else delete out.pv;
  // Beside the settings: what's been looked at on each page, and scores read off the paper for Past work. Neither is ever a reason to ask.
  if (prefer) { const w = prefer === 'a' ? a : b; if (w.scan) out.scan = w.scan; else delete out.scan; }
  else if (a.scan || b.scan) {
    const sc = mergeScan(a.scan, b.scan);
    out.scan = sc.scan;
    if (sc.her) setIn.push('scan');
    if (!sameV(out.scan, a.scan)) toA = true;
    if (!sameV(out.scan, b.scan)) toB = true;
  }
  if (!prefer && (a.read || b.read)) {
    out.read = { ...b.read, ...a.read };
    for (const r of rows) if (r.pick === 'b' && b.read && b.read[r.key]) out.read[r.key] = b.read[r.key];
    if (!sameV(out.read, a.read)) toA = true;
    if (!sameV(out.read, b.read)) toB = true;
  }
  const sat = Math.max(a.sat || 0, b.sat || 0); if (sat) out.sat = sat;
  const gone = { ...(a.gone || {}) };
  if (prefer !== 'a') { for (const [k, t] of Object.entries(b.gone || {})) if (!(gone[k] >= t)) gone[k] = t; }
  // going back: a file taken off since comes back with everything else, so it can't stay marked as off
  else if (!sameV(gone, b.gone)) toB = true;
  if (Object.keys(gone).length) out.gone = gone;
  out.t = Math.max(ta, tb) + (toA ? 1 : 0);
  return { work: out, rows, ask, toA, toB, setIn, setBoth, rubricSaid, lined };
}
// Late files and readings. Each side lists { 'student|path': time added }; a file taken off on one side stays off unless it was added again after that.
// prefer 'a': going back, so what this side has is what there is.
function mergeFiles(aHas = {}, bHas = {}, aGone = {}, bGone = {}, prefer) {
  const out = { fromB: [], fromA: [], dropA: [], dropB: [] }, off = (t, gone) => gone != null && gone >= (t || 0);
  if (prefer === 'a') {
    out.dropB = Object.keys(bHas).filter(k => !(k in aHas)); out.fromA = Object.keys(aHas).filter(k => !(k in bHas));
    return out;
  }
  for (const k of Object.keys(bHas)) if (!(k in aHas)) { if (off(bHas[k], aGone[k])) out.dropB.push(k); else out.fromB.push(k); }
  for (const k of Object.keys(aHas)) {
    if (k in bHas) {
      if (off(aHas[k], bGone[k])) out.dropA.push(k); else if (off(bHas[k], aGone[k])) out.dropB.push(k);
      // replaced under the same name: the later one goes both ways
      else if (aHas[k] && bHas[k] && aHas[k] !== bHas[k]) out[bHas[k] > aHas[k] ? 'fromB' : 'fromA'].push(k);
      continue;
    }
    if (off(aHas[k], bGone[k])) out.dropA.push(k); else out.fromA.push(k);
  }
  return out;
}
// Word edits follow the student they belong to: whichever copy of the student won brings its edits. edits: { path: time }.
// A stamped copy that won without an edit has had it taken off. An old record doesn't say, so the edit stays. Nor does a copy she picked over the other, which may never have seen the edit, unless it says she took this one off.
const editKey = path => { const parts = path.split('/').filter(Boolean); return parts.length > 1 ? parts[0] : parts[0].replace(/\.[^.]+$/, ''); };   // a loose file is a student of its own, by its name
// in work.gone: when a Word edit was taken off
const EDIT_OFF = '~edit|';
function mergeEdits(aEd = {}, bEd = {}, work, rows, prefer) {
  const out = { fromB: [], fromA: [], dropA: [], dropB: [] }, pickOf = {}, her = {};
  for (const r of rows || []) { pickOf[r.key] = r.pick; her[r.key] = r.by === 'her'; }
  for (const path of new Set([...Object.keys(aEd), ...Object.keys(bEd)])) {
    const x = aEd[path], y = bEd[path], key = (work && work.moved && work.moved[path]) || editKey(path), pick = pickOf[key];
    if (x === y) continue;
    if (prefer === 'a') { out[x != null ? 'fromA' : 'dropB'].push(path); continue; }
    if (pick === 'ask') continue;
    const side = pick === 'a' || pick === 'b' ? pick : (y || 0) > (x || 0) ? 'b' : 'a', other = side === 'a' ? 'B' : 'A', own = side === 'a' ? 'A' : 'B';
    if ((side === 'a' ? x : y) != null) out['from' + own].push(path);
    else if ((!her[key] && work && work.s && work.s[key] && work.s[key].v) || (work && work.gone && work.gone[EDIT_OFF + path] >= (side === 'a' ? y : x))) out['drop' + other].push(path);
    else out['from' + other].push(path);
  }
  return out;
}
// The units a download is counted in, each a list of student keys: partners in a group are one.
function workUnits(keys, groups) {
  const seen = new Set(), out = [];
  for (const g of groups || []) { const k = (g.k || []).filter(x => keys.has(x) && !seen.has(x)); if (k.length) { k.forEach(x => seen.add(x)); out.push(k); } }
  for (const k of keys) if (!seen.has(k)) out.push([k]);
  return out;
}
// How a saved download's scores stand, counted the way the Grades list counts them. Missing and excused have no number, and a partial isn't finished.
// np: the roster names with no paper in it (the row's np). none counts those she has said nothing about, so they aren't waited for.
function workCounts(work, np) {
  const su = work.setup || {}, s = work.s || {}, read = work.read || {}, blank = v => v == null || v === '';
  // fb: Feedback complete switched on, what a formative activity counts in place of scores
  // marked: scored papers she worked on here (rubric rows, ink or a comment), what Focus counts as papers marked. A grade only typed in
  // (points, the Grade sheet) or read off the paper is scored, but not marked.
  const out = { scored: 0, marked: 0, partial: 0, off: 0, fb: 0 };
  const one = k => {
    const g = (s[k] && s[k].g) || {}, r = g.rubric || [], rows = su.criteria ? su.criteria.map((_, i) => r[i]) : r, on = rows.filter(v => v != null).length;
    const worked = !!(s[k] && s[k].f && Object.keys(s[k].f).length) || !blank(g.comment);
    const o = { off: g.status === 'missing' || g.status === 'excused' };
    if (!o.off && g.fb) o.fb = 1;
    if (!o.off && g.sent) o.sent = g.sent;   // given back early, one student at a time
    if (o.off) return o;
    if (su.mode === 'points' ? !blank(g.points) && !isNaN(+g.points) : (!blank(g.pk) && !Array.isArray(su.ib)) || (on === rows.length && on)) { o.scored = 1; if ((su.mode !== 'points' && on === rows.length && on) || worked) o.marked = 1; }   // a percent typed as the score is a finished score, though not a paper marked
    else if (su.mode !== 'points' && on) o.partial = 1;
    else if ((!blank(g.sheet) && !isNaN(+g.sheet)) || read[k]) { o.scored = 1; if (worked) o.marked = 1; }
    return o;
  };
  // Partners (Group work) count once, as one paper: finished when every partner is, missing or excused only when all of them are.
  const units = workUnits(new Set([...Object.keys(s), ...Object.keys(read)]), [...(work.groups || []), ...(work.groupsOwn || [])]);
  for (const u of units) {
    const all = u.map(one), on = all.filter(o => !o.off), every = f => on.length > 0 && on.every(o => o[f]);
    if (u.length > 1) out.joined = (out.joined || 0) + u.length - 1;
    if (every('fb')) out.fb++;
    if (every('sent')) { out.sent = (out.sent || 0) + 1; out.sentT = Math.max(out.sentT || 0, ...on.map(o => o.sent)); }
    if (!on.length) out.off++;
    else if (every('scored')) { out.scored++; if (on.some(o => o.marked)) out.marked++; }
    else if (on.some(o => o.scored || o.partial)) out.partial++;
  }
  const none = (np || []).filter(k => { const o = one(k); return !o.off && !o.fb && !o.sent && !o.scored && !o.partial && !units.some(u => u.length > 1 && u.includes(k)); }).length;
  if (none) out.none = none;
  // kept only when there is some, so work with no Feedback complete is stored as before
  if (!out.fb) delete out.fb;
  if (!out.joined) delete out.joined;
  // she said the marked work went back to the students (an export alone isn't that)
  if (work.returned && work.returned.ok) out.back = work.returned.ok;
  return out;
}
// The row for the list of downloads.
function metaFor(ma, mb, work, id) {
  const m = { ...(mb || {}), ...(ma || {}), id };
  // work from before the list of downloads was kept says nothing about its name
  if (!m.name) m.name = 'A download';
  if (work) {
    m.t = work.t || m.t;
    delete m.fb; delete m.sent; delete m.sentT; delete m.joined; delete m.none;
    Object.assign(m, workCounts(work, m.np));
    // ret was set by any export: never read again
    delete m.ret; if (!(work.returned && work.returned.ok)) delete m.back;
    m.n = m.joined ? new Set([...Object.keys(work.s || {}), ...(m.np || [])]).size - m.joined : Math.max(m.n || 0, Object.keys(work.s || {}).length);   // partners count once
  }
  return m;
}
// Everything: a state is { work: {id}, meta: {id}, tomb: {id: {t, v, name}}, added: {id: {'student|path': time}}, edits: {id: {path: time}} }.
// o.answers: { id: { student: 'a' | 'b' } }, and { '!id': 'back' | 'gone' } for a forgotten download with newer work on the other side.
function mergeStates(A, B, o = {}) {
  const ids = new Set(), rows = [], tomb = {}, ans = o.answers || {};
  for (const S of [A, B]) for (const part of [S.work, S.meta, S.tomb]) for (const id of Object.keys(part || {})) ids.add(id);
  for (const id of ids) {
    const wa = (A.work || {})[id], wb = (B.work || {})[id], ma = (A.meta || {})[id], mb = (B.meta || {})[id], ga = (A.tomb || {})[id], gb = (B.tomb || {})[id];
    const name = (ma && ma.name) || (mb && mb.name) || (ga && ga.name) || (gb && gb.name) || 'A download', onA = !!(wa || ma), onB = !!(wb || mb);
    const t = ga && gb ? { ...ga, t: Math.max(ga.t, gb.t), v: vJoin(ga.v, gb.v) } : ga || gb;
    let seen = null;
    if (t) {
      if (!onA && !onB) { tomb[id] = t; continue; }
      const vec = vJoin(workVec(wa), workVec(wb)), answer = ans['!' + id];
      // a copy opened again on purpose has seen the tombstone, so it comes after it; anything else hasn't
      if (!vGeq(vec, t.v)) {
        if (vGeq(t.v, vec) || answer === 'gone') { tomb[id] = t; rows.push({ id, name, kind: 'gone', onA, onB, t: t.t }); continue; }
        if (answer !== 'back') { tomb[id] = t; rows.push({ id, name, kind: 'askGone', onA, onB, t: t.t, work: wa || wb }); continue; }
        seen = t.v;
      }
    }
    // Going back past when a download had any work: its row stays with no marks, and the work in the other copy mustn't come back.
    const lk = !!o.linked && o.linked.get(id), m = mergeWork(o.prefer === 'a' && !wa && ma ? { t: 0, s: {} } : wa, wb, { answers: ans[id], prefer: o.prefer, dev: o.dev, now: o.now, linked: lk });
    if (seen && m.work) { m.work = { ...m.work, sv: vBump(vJoin(setV(m.work), seen), o.dev || 'merge', o.now || Date.now()) }; m.toA = m.toB = true; }
    const files = mergeFiles((A.added || {})[id], (B.added || {})[id], (wa && wa.gone) || {}, (wb && wb.gone) || {}, o.prefer);
    const edits = mergeEdits((A.edits || {})[id], (B.edits || {})[id], m.work, m.rows, o.prefer);
    const real = m.rows.filter(r => r.pick === 'a' || r.pick === 'b');
    // what she'd see change here besides students
    const extra = files.fromB.length + files.dropA.length + edits.fromB.length + edits.dropA.length;
    const kind = !onA ? 'new' : !onB ? 'onlyA' : m.ask.length || real.length || extra || m.setIn.length || m.setBoth.length ? 'merge' : 'same';
    // Still different from its card, with nothing here to settle it: the question comes when she opens it.
    const cardOff = !m.ask.length && !m.rubricSaid && !!(lk && lk.setup && m.work && m.work.setup) && rubricsDiffer(lk.setup, m.work.setup) && workScored(m.work);
    rows.push({ id, name, kind, work: m.work, rows: m.rows, lined: m.lined, ask: m.ask, toA: m.toA, toB: m.toB, setIn: m.setIn, setBoth: m.setBoth, follow: m.rubricSaid ? m.work.setup : undefined, cardOff, files, edits, extra, meta: metaFor(ma, mb, m.work, id), ma, mb, anon: !!((wa && wa.anon && wa.anon.on) || (wb && wb.anon && wb.anon.on)) });
  }
  return { rows, tomb, asks: rows.flatMap(r => r.kind === 'askGone' ? [{ gone: true, id: r.id, name: r.name, t: r.t, work: r.work }] : (r.ask || []).map(x => ({ ...x, id: r.id, name: r.name, anon: r.anon }))) };
}

/* two tabs on one computer */
// Did the copy in storage change anything from what this tab last saved or opened with?
function tabDiffers(was, other) {
  const oh = partHashes(other);
  if (WORK_SET.some(k => oh[k] !== was.ph[k])) return true;
  for (const key of new Set([...Object.keys(other.s || {}), ...Object.keys(was.s)])) if (recHash((other.s || {})[key]) !== ((was.s[key] || {}).h || '')) return true;
  return false;
}
// Another tab has saved this download since this one opened it, so this tab's copy of anyone it hasn't changed is out of date, and only what changed here goes in.
// data: this tab's save, stamped. was: what it's compared with, from before this save. changed: this save has something of its own.
function tabMerge(data, was, other) {
  const s = {}, os = other.s || {};
  let changed = false;
  for (const key of new Set([...Object.keys(data.s), ...Object.keys(os)])) {
    const r = data.s[key], o = os[key];
    if (!r || recHash(r) === ((was.s[key] || {}).h || '')) { s[key] = o || r; continue; }
    changed = true;
    s[key] = o ? { ...r, v: vJoin(vOf(o), r.v || {}) } : r;
  }
  const out = { ...data, s, t: Math.max(data.t, (other.t || 0) + 1) }, mine = partHashes(data), pv = { ...data.pv };
  let ownSet = false;
  // settings go one at a time too: what this tab changed, and the other's word and stamps on the rest
  for (const k of WORK_SET) {
    const ov = other.pv && other.pv[k];
    if (mine[k] !== was.ph[k]) { ownSet = true; if (ov) pv[k] = vJoin(ov, pv[k] || {}); continue; }
    if (other[k] !== undefined) out[k] = other[k]; else delete out[k];
    if (ov) pv[k] = ov; else delete pv[k];
  }
  if (Object.keys(pv).length) out.pv = pv; else delete out.pv;
  if (ownSet) { changed = true; if (data.sv || other.sv) out.sv = vJoin(other.sv || {}, data.sv || {}); }
  else {
    if (other.sv) out.sv = other.sv; else delete out.sv;
    if (other.sat) out.sat = other.sat; else delete out.sat;
  }
  const gone = { ...(other.gone || {}), ...(data.gone || {}) };
  if (Object.keys(gone).length) out.gone = gone;
  // readings kept from the papers, which the newer copy knows best
  for (const k of ['read', 'scan']) if (data[k] || other[k]) out[k] = { ...(data[k] || {}), ...(other[k] || {}) };
  return { data: out, changed };
}

/* classes, units, assignments and rosters */
// Each is stamped like a student's record, in its own v and at. A class, unit or assignment that's deleted leaves its id in lib.gone. It stays gone unless it changed where the delete couldn't see.
// Opening an assignment card only says when it was last opened, which isn't a change to the card. Each field has its own stamps in fv, so a change to one isn't undone by a change to another.
const LIB_SKIP = new Set(['id', 'units', 'items', 'v', 'at', 'gone', 'fv', 'opened']);
function libWalk(l) {
  const out = new Map();
  const add = (type, n, parent) => { const fields = {}; for (const k of Object.keys(n)) if (!LIB_SKIP.has(k)) fields[k] = n[k]; out.set(n.id, { id: n.id, type, node: n, fields, parent }); };
  const unit = (u, parent) => { add('u', u, parent); for (const it of u.items || []) add('i', it, u.id); };
  for (const c of (l && l.classes) || []) { add('c', c, null); for (const u of c.units || []) unit(u, c.id); }
  for (const u of (l && l.loose && l.loose.units) || []) unit(u, '');
  return out;
}
const nodeParts = e => ({ p: e.parent, ...e.fields });
const nodeHash = e => hashOf(nodeParts(e));
const nodeV = e => e.node.v || (h => h ? { ['~' + h]: 1 } : {})(nodeHash(e));
// The existing field history can also track a single student's typed grade.
// Older copies ignore these entries and may carry them through an edit.
// Only trust a clock if its content tag still matches the actual value.
// Class grades are stored by term, then student. Two devices' edits to
// different criteria in the same row must travel together. Project each
// criterion or prediction onto the same per-cell merge as typed scores.
// The tuple is only used in memory. Stored history keys contain a hash.
const gradeField = (k, type) => type === 'i' ? k === 'typed' : type === 'c' && (k === 'lv' || k === 'pred');
const scorePrefix = k => k === 'typed' ? 'score:' : 'score:' + k + ':';
const typedKey = (n, k) => scorePrefix(k) + mHash(n);
function scoreRows(k, value) {
  if (k === 'typed') return value || {};
  const s = Object.create(null), gone = Object.create(null);
  for (const [term, rows] of Object.entries(value || {})) for (const [student, row] of Object.entries(rows)) {
    for (const part of k === 'pred' ? ['g'] : Object.keys(row)) {
      if (part === 't') continue;
      const key = JSON.stringify([term, student, part]);
      if (row[part] == null) gone[key] = row.t;
      else s[key] = { v: row[part], t: row.t };
    }
  }
  return { s, gone };
}
function termRows(k, s, gone) {
  const out = Object.create(null);
  for (const n of k === 'pred' ? [...Object.keys(s), ...Object.keys(gone)] : Object.keys(s)) {
    const [term, student, part] = JSON.parse(n), rows = out[term] ||= Object.create(null);
    const r = rows[student] ||= Object.create(null);
    if (s[n]) r[part] = s[n].v;
    const t = s[n]?.t || gone[n];
    if (t && !(r.t >= t)) r.t = t;
  }
  return out;
}
const typedNames = a => [...Object.keys(a.s || {}), ...Object.keys(a.gone || {})];
const typedRow = (a, n) => {
  const r = a.s && Object.hasOwn(a.s, n) && a.s[n];
  return r && !(a.gone && a.gone[n] > (r.t || 0)) ? r : null;
};
const typedHash = r => { if (!r) return '-'; const { t, ...v } = r; return hashOf(v) || '+'; };
function typedClock(clock, h) {
  if (!clock || !clock['=' + h]) return h ? { ['~' + h]: 1 } : {};
  const v = { ...clock }; delete v['=' + h]; return v;
}
const typedStampV = (clock, h) => ({ ...clock, ['=' + (h || '-')]: 1 });
function fieldHashes(e) {
  const o = {};
  for (const [k, x] of Object.entries(nodeParts(e))) {
    const h = hashOf(x); if (h) o[k] = h;
    if (x && gradeField(k, e.type)) {
      const rows = scoreRows(k, x);
      for (const n of typedNames(rows)) o[typedKey(n, k)] = typedHash(typedRow(rows, n));
    }
  }
  return o;
}
const fieldV = (e, k) => (e.node.fv && e.node.fv[k]) || (h => h ? { ['~' + h]: 1 } : {})(hashOf(nodeParts(e)[k]));
const fieldT = (e, k) => Math.max(0, ...Object.values((e.node.fv && e.node.fv[k]) || {}).filter(n => n > 1)) || e.node.at || 0;
function libPrev(l) { const m = new Map(); for (const e of libWalk(l).values()) m.set(e.id, { h: nodeHash(e), v: e.node.v, fh: fieldHashes(e), fv: e.node.fv }); return m; }
function stampLib(l, prev, dev, now) {
  const walk = libWalk(l), next = new Map();
  for (const e of walk.values()) {
    const h = nodeHash(e), p = prev.get(e.id), fh = fieldHashes(e);
    if (!p || p.h !== h) {
      e.node.v = vBump((p && p.v) || (p ? { ['~' + p.h]: 1 } : {}), dev, now); e.node.at = now;
      if (p) {
        const fv = { ...p.fv };
        for (const k of new Set([...Object.keys(fh), ...Object.keys(p.fh)])) if (fh[k] !== p.fh[k]) {
          if (k.startsWith('score:')) fv[k] = typedStampV(vBump(typedClock(fv[k], p.fh[k] || (fv[k] ? '-' : '')), dev, now), fh[k]);
          else fv[k] = vBump(fv[k] || (p.fh[k] ? { ['~' + p.fh[k]]: 1 } : {}), dev, now);
        }
        e.node.fv = fv;
      }
    }
    next.set(e.id, { h, v: e.node.v, fh, fv: e.node.fv });
  }
  for (const [id, p] of prev) if (!walk.has(id)) (l.gone ||= {})[id] = { t: now, v: p.v || { ['~' + p.h]: 1 } };
  return next;
}
const normName = s => String(s || '').replace(/\s+/g, '').toLowerCase();
const blankClass = c => !c.v && !(c.names || []).length && !(c.units || []).some(u => u && (u.items || []).length);
function renameClass(l, from, to) {
  for (const c of l.classes || []) if (c.id === from) { c.id = to; for (const u of c.units || []) for (const it of u.items || []) if (it.classId === from) it.classId = to; }
}
// Going back on purpose: this copy is the one, stamped to come after all the other has seen, and what only the other has stays gone.
function libGoBack(a0, b0, dev, now) {
  const a = JSON.parse(JSON.stringify(a0 || { classes: [] })), wa = libWalk(a), wb = libWalk(b0), goneB = (b0 && b0.gone) || {}, gone = { ...(a.gone || {}) };
  for (const e of wa.values()) {
    const y = wb.get(e.id), g = goneB[e.id], seen = vJoin(y ? nodeV(y) : {}, g ? g.v : {});
    if (g || (y && nodeHash(y) !== nodeHash(e))) { e.node.v = vBump(vJoin(nodeV(e), seen), dev, now); e.node.at = now; }
    else if (y && (e.node.v || y.node.v)) e.node.v = vJoin(nodeV(e), seen);
    delete gone[e.id];
  }
  for (const y of wb.values()) if (!wa.has(y.id)) gone[y.id] = { t: now, v: vJoin((gone[y.id] || {}).v || {}, nodeV(y)) };
  if (Object.keys(gone).length) a.gone = gone; else delete a.gone;
  const same = (p, q) => JSON.stringify(canon(p)) === JSON.stringify(canon(q));
  return { lib: a, notes: [], asks: [], cards: {}, mapA: {}, mapB: {}, toA: !same(a, a0), toB: !same(a, b0) };
}
// Learning goals (goals.js): everyone's from both copies, in this copy's order then the other's. The later name wins, and one removed
// after it was last changed stays removed.
function libGoals(lib, a, b) {
  const gone = { ...(a.goalsGone || {}) }, out = [];
  for (const [id, t] of Object.entries(b.goalsGone || {})) gone[id] = Math.max(gone[id] || 0, t);
  for (const g of [...(Array.isArray(a.goals) ? a.goals : []), ...(Array.isArray(b.goals) ? b.goals : [])]) {
    if (!g || !g.id || gone[g.id] >= (g.at || 0)) continue;
    const i = out.findIndex(x => x.id === g.id);
    if (i < 0) out.push(g); else if ((g.at || 0) > (out[i].at || 0)) out[i] = g;
  }
  if (out.length) lib.goals = out; else delete lib.goals;
  if (Object.keys(gone).length) lib.goalsGone = gone; else delete lib.goalsGone;
}
// A brand-new browser's starter classes have the same names as the real ones with ids of their own, so classes with no id in common are matched by name.
function mergeLib(a0, b0, o = {}) {
  const { dev = 'merge', now = Date.now() } = o;
  if (o.prefer === 'a') return libGoBack(a0, b0, dev, now);
  const a = JSON.parse(JSON.stringify(a0 || { classes: [] })), b = JSON.parse(JSON.stringify(b0 || { classes: [] })), notes = [], asks = [], cards = {}, mapA = {}, mapB = {};
  for (const cb of [...(b.classes || [])]) {
    if ((a.classes || []).some(c => c.id === cb.id)) continue;
    const ca = (a.classes || []).find(c => normName(c.name) === normName(cb.name) && !(b.classes || []).some(x => x.id === c.id));
    if (!ca) continue;
    if (blankClass(ca) && !blankClass(cb)) { mapA[ca.id] = cb.id; renameClass(a, ca.id, cb.id); }
    else { mapB[cb.id] = ca.id; renameClass(b, cb.id, ca.id); }
  }
  const wa = libWalk(a), wb = libWalk(b), goneA = a.gone || {}, goneB = b.gone || {}, kept = new Map();
  for (const id of new Set([...wa.keys(), ...wb.keys()])) {
    const x = wa.get(id), y = wb.get(id);
    if (!x || !y) {
      const e = x || y, g = (x ? goneB : goneA)[id];
      if (g && vGeq(g.v, nodeV(e))) { if (x) notes.push({ kind: 'gone', type: e.type, name: e.fields.name }); continue; }
      kept.set(id, e);
      if (!x) notes.push(e.type === 'c' ? { kind: 'newClass', name: e.fields.name, n: (e.fields.names || []).length } : { kind: e.type === 'u' ? 'newUnit' : 'newItem', name: e.fields.name });
      continue;
    }
    if (nodeHash(x) === nodeHash(y)) { kept.set(id, vJoinNode(x, y)); continue; }
    if (x.type === 'c' && blankClass(x.node)) { kept.set(id, y); rosterNote(notes, x, y); continue; }
    if (y.type === 'c' && blankClass(y.node)) { kept.set(id, x); continue; }
    const vx = nodeV(x), vy = nodeV(y), ge = vGeq(vx, vy), le = vGeq(vy, vx);
    if (ge && !le) { kept.set(id, x); continue; }
    if (le && !ge) {
      kept.set(id, y);
      if (x.type === 'c') rosterNote(notes, x, y);
      // The preview uses these notes to decide whether to offer a transfer.
      // A resolved grade can be the only change coming back to this device.
      if (x.type !== 'c' || ['lv', 'pred'].some(k => hashOf(x.fields[k]) !== hashOf(y.fields[k]))) {
        notes.push({ kind: 'changed', type: x.type, name: y.fields.name });
      }
      continue;
    }
    // Both changed, or there's no history to tell by. Field by field: the one that changed it, and if both did, the later time. A roster takes everyone from both, so no name is ever lost by merging.
    const answers = (o.answers && o.answers[id]) || {}, said = answers[SET_ASK + 'setup'], win = (y.node.at || 0) > (x.node.at || 0) ? y : x, m = mergeFields(x, y, win, dev, now, answers);
    // Leave the question open until the teacher has chosen a rubric or grade.
    const pending = m.ask || m.scores.length;
    const e = { ...win, parent: m.parts.p, fields: {}, node: { ...win.node, v: pending ? x.node.v : vBump(vJoin(vx, vy), dev, now), at: pending ? x.node.at : now, fv: m.fv } };
    for (const k of Object.keys(win.fields)) delete e.node[k];
    for (const [k, val] of Object.entries(m.parts)) if (k !== 'p' && val !== undefined) e.fields[k] = e.node[k] = val;
    if (m.ask) { asks.push({ key: SET_ASK + 'setup', part: 'setup', id, name: e.fields.name, batchId: e.fields.batchId, a: x.fields.setup, b: y.fields.setup, ta: fieldT(x, 'setup'), tb: fieldT(y, 'setup'), there: y.node }); cards[id] = 'ask'; }
    else if (m.chose) cards[id] = said;
    for (const score of m.scores) {
      const anon = [o.a, o.b].some(w => w && [x, y].some(z => w[z.fields.batchId]?.anon?.on));
      if (score.term != null) {
        const terms = [...(a.book?.terms || []), ...(b.book?.terms || [])];
        const term = terms.find(t => t.id === score.term);
        score.period = term?.name || score.term;
        score.outside = !score.period && !!terms.length;
      }
      asks.push({ ...score, typed: true, id, name: e.fields.name, there: y.node, anon });
    }
    if (x.type === 'c' && m.both.includes('names')) {
      const seen = new Set((x.fields.names || []).map(n => n.normalize('NFC'))), add = (y.fields.names || []).filter(n => !seen.has(n.normalize('NFC')));
      e.fields.names = e.node.names = [...(x.fields.names || []), ...add];
      if (add.length) notes.push({ kind: 'roster', name: x.fields.name, add, drop: [], both: true });
    } else if (x.type === 'c' && m.fromY.includes('names')) rosterNote(notes, x, y);
    // student details: per student, and a saved spelling is never lost
    if (x.type === 'c' && m.both.includes('info')) {
      const xi = x.fields.info || {}, yi = y.fields.info || {}, [lo, hi] = win === y ? [xi, yi] : [yi, xi], out = {};
      for (const k of new Set([...Object.keys(xi), ...Object.keys(yi)])) { const o2 = [...new Set([...((lo[k] || {}).other || []), ...((hi[k] || {}).other || [])])]; out[k] = { ...lo[k], ...hi[k], ...(o2.length ? { other: o2 } : {}) }; }
      e.fields.info = e.node.info = out;
    }
    // attendance: day by day, and for a day both changed, the one saved later
    if (x.type === 'c' && m.both.includes('att')) {
      const xa = x.fields.att || {}, ya = y.fields.att || {}, out = {};
      for (const k of new Set([...Object.keys(xa), ...Object.keys(ya)])) out[k] = !xa[k] ? ya[k] : !ya[k] ? xa[k] : (ya[k].t || 0) > (xa[k].t || 0) ? ya[k] : xa[k];
      e.fields.att = e.node.att = out;
    }
    const other = m.both.filter(k => k !== 'names' && k !== 'info' && k !== 'att');
    if (other.length) notes.push({ kind: 'both', type: x.type, name: e.fields.name, rubric: other.includes('setup') });
    else if (m.fromY.some(k => k !== 'names')) notes.push({ kind: 'changed', type: x.type, name: e.fields.name });
    kept.set(id, e);
  }
  // when it was last opened, anywhere
  for (const [id, e] of kept) {
    const t = Math.max((wa.get(id) || { node: {} }).node.opened || 0, (wb.get(id) || { node: {} }).node.opened || 0);
    if (t && e.node.opened !== t) kept.set(id, { ...e, node: { ...e.node, opened: t } });
  }
  const lib = { ...b, ...a, classes: [], loose: { id: '', units: [] }, units: [] };
  // How a teacher works (lib.me) goes with their work. A browser that was only just set up, with nothing in it yet, takes on the
  // work coming in as it is: if that work is from before the welcome and has no lib.me, this copy drops its own, so every word and
  // default stays what it was where the work was done.
  libGoals(lib, a, b);
  const hasWork = l => ((l && l.classes) || []).some(c => (c.names || []).length || (c.units || []).some(u => u && (u.items || []).length));
  if (a.me && !b.me && hasWork(b) && !hasWork(a)) delete lib.me;
  { const t = todoMerge(a.todo, b.todo); if (t) lib.todo = t; else delete lib.todo; }
  const by = t => [...kept.values()].filter(e => e.type === t);
  const shell = e => { const n = { ...e.node }; delete n.units; delete n.items; return n; };
  const units = new Map(), classes = new Map();
  for (const e of by('c')) { const c = { ...shell(e), units: [] }; classes.set(e.id, c); lib.classes.push(c); }
  for (const e of by('u')) {
    const u = { ...shell(e), items: [] }; units.set(e.id, u);
    (classes.get(e.parent) || lib.loose).units.push(u);
  }
  for (const e of by('i')) {
    let u = units.get(e.parent);
    // its unit is gone, and the assignment isn't: it goes back in a unit of its own, in its class
    if (!u) {
      const home = classes.get(e.fields.classId) || lib.loose;
      u = home.units.find(x => x.id === 'gs-brought');
      if (!u) { u = { id: 'gs-brought', name: 'Brought in', items: [] }; units.set(u.id, u); home.units.push(u); }
    }
    u.items.push(shell(e));
  }
  const gone = { ...goneA };
  for (const [id, g] of Object.entries(goneB)) gone[id] = gone[id] ? { t: Math.max(gone[id].t, g.t), v: vJoin(gone[id].v, g.v) } : g;
  for (const id of kept.keys()) delete gone[id];
  if (Object.keys(gone).length) lib.gone = gone; else delete lib.gone;
  const same = (p, q) => JSON.stringify(canon(p)) === JSON.stringify(canon(q));
  return { lib, notes, asks, cards, mapA, mapB, toA: !same(lib, a0), toB: !same(lib, b0) };
}
// The to-do list (todo.js), line by line: whichever copy changed a line last has it, and a deleted line stays deleted. A line only
// one copy has is kept. The switches for what the app adds go with whichever copy set them last.
function todoMerge(a, b) {
  if (!a || !b) return a || b || null;
  const by = new Map(), order = [];
  for (const it of [...(Array.isArray(a.items) ? a.items : []), ...(Array.isArray(b.items) ? b.items : [])]) {
    if (!it || !it.id) continue;
    const had = by.get(it.id); if (!had) order.push(it.id);
    if (!had || (it.t || 0) > (had.t || 0)) by.set(it.id, it);
  }
  const auto = { ...(b.auto || {}) };
  for (const [k, v] of Object.entries(a.auto || {})) if (!auto[k] || (v.t || 0) >= (auto[k].t || 0)) auto[k] = v;
  const offB = (b.offT || 0) > (a.offT || 0);
  const out = { ...b, ...a, items: order.map(id => by.get(id)), auto, off: (offB ? b.off : a.off) || {}, offT: Math.max(a.offT || 0, b.offT || 0) };
  // categories one by one, as the lines are (a deleted one stays deleted); her order goes with whichever copy set it last
  const cats = new Map();
  for (const c of [...(Array.isArray(a.cats) ? a.cats : []), ...(Array.isArray(b.cats) ? b.cats : [])]) if (c && c.id && (!cats.has(c.id) || (c.t || 0) > (cats.get(c.id).t || 0))) cats.set(c.id, c);
  if (cats.size) out.cats = [...cats.values()]; else delete out.cats;
  const oa = a.corder && Array.isArray(a.corder.ids) ? a.corder : null, ob = b.corder && Array.isArray(b.corder.ids) ? b.corder : null;
  const corder = oa && ob ? ((ob.t || 0) > (oa.t || 0) ? ob : oa) : oa || ob;
  if (corder) out.corder = corder; else delete out.corder;
  return out;
}
// The same row edited independently needs a choice, even if the two computers'
// clocks seem to agree. Times are for display. The choice is valid only for
// the two values shown, and its history includes both sides on the next sync.
function typedSide(r) {
  if (!r) return null;
  const v = r.p != null ? r.p + '%' : r.v;
  const points = [...(r.tries || []), v].filter(x => x != null).join(' → ') + (r.xc ? ' +' + r.xc : '') + (r.mc ? ' \u2212' + r.mc : '');
  return { g: { points, status: r.st, rubric: Object.entries(r.l || {}).map(([k, x]) => k + ' ' + x), comment: typeof r.fb === 'string' ? r.fb : '' } };
}
function typedMerge(field, x, y, bLater, dev, now, answers, scores, fv) {
  const a = scoreRows(field, x.fields[field]), b = scoreRows(field, y.fields[field]), s = Object.create(null), gone = Object.create(null);
  // Earlier clients removed a cleared criterion without a tombstone.
  // An edited term missing a previously present cell is ambiguous. Ask
  // instead of silently restoring it. A genuinely new cell still travels.
  const cleared = (side, own, peer) => field === 'lv' && side.node.fv?.lv &&
    (own || !peer || Object.keys(peer).some(k => k.startsWith('~'))) ? side.node.at || 0 : 0;
  for (const n of new Set([...typedNames(a), ...typedNames(b)])) {
    const k = typedKey(n, field), rx = typedRow(a, n), ry = typedRow(b, n);
    const cx = x.node.fv && x.node.fv[k], cy = y.node.fv && y.node.fv[k];
    const ta = rx ? rx.t || 0 : a.gone?.[n] || cleared(x, cx, cy);
    const tb = ry ? ry.t || 0 : b.gone?.[n] || cleared(y, cy, cx);
    const hx = rx || ta || cx ? typedHash(rx) : '', hy = ry || tb || cy ? typedHash(ry) : '';
    const vx = typedClock(cx, hx), vy = typedClock(cy, hy), ge = vGeq(vx, vy), le = vGeq(vy, vx);
    let fromB = le && !ge, v = fromB ? vy : vx, chosen = false;
    if (hx === hy) { fromB = tb > ta || (tb === ta && bLater); v = vJoin(vx, vy); }
    else if (ge === le) {
      // A criterion shares its row time with other criteria. An unrelated
      // change can update that time while the question is open in a folder.
      const key = k + ':' + hashOf(field === 'typed' ? [rx, ta, ry, tb] : [hx, vx, hy, vy]), said = answers[key];
      if (said === 'a' || said === 'b') { chosen = true; fromB = said === 'b'; v = vBump(vJoin(vx, vy), dev, now); }
      else {
        const [term, student, part] = field === 'typed' ? [null, n] : JSON.parse(n);
        const about = term == null ? {} : { term, criterion: field === 'lv' ? part : '', predicted: field === 'pred' };
        scores.push({ key, student, ...about, a: typedSide(rx), b: typedSide(ry), ta, tb });
      }
    }
    const r = fromB ? ry : rx, h = fromB ? hy : hx;
    if (r) s[n] = r; else if (h) gone[n] = (fromB ? tb || y.node.at : ta || x.node.at) || now;
    if (h && (cx || cy || chosen)) fv[k] = typedStampV(v, h);
  }
  if (field !== 'typed') return termRows(field, s, gone);
  const out = { ...(bLater ? { ...a, ...b } : { ...b, ...a }), s };
  if (Object.keys(gone).length) out.gone = gone; else delete out.gone;
  return out;
}
// Keep the individual histories even when a merge only changes another field.
// This also remembers clearing the very last typed grade on a download.
function typedHistory(fv, x, y, field = 'typed') {
  for (const e of [x, y]) for (const [k, v] of Object.entries(e?.node.fv || {})) if (k.startsWith(scorePrefix(field))) {
    const h = Object.keys(v).find(key => key.startsWith('='));
    fv[k] = fv[k] && h && fv[k][h] ? vJoin(fv[k], v) : v;
  }
  return fv;
}
// The Planner on two devices (src/app/drive.js, planSync): each lesson by its own time (updated), each kept setting by its time; a lesson
// deleted on either side after its last change stays deleted (gone: { 'l:<id>': time }).
// The rubric bank on two devices ({ rubrics, scales, gone }): each rubric and scale by its own time (at), the same time Drive's, so a
// rubric saved on one device is never lost because the other device synced after it. One deleted after its last save stays deleted
// (gone: { id: time }), and of two with the same name (saved on both sides) the newer stays, as a save on one device replaces by name.
function mergeBank(a, b) {
  const ok = x => x && typeof x === 'object' && !Array.isArray(x), A = ok(a) ? a : {}, B = ok(b) ? b : {};
  const gone = { ...(ok(B.gone) ? B.gone : {}) };
  for (const [id, t] of Object.entries(ok(A.gone) ? A.gone : {})) if (!(gone[id] >= t)) gone[id] = t;
  const list = k => {
    const la = Array.isArray(A[k]) ? A[k] : [], lb = Array.isArray(B[k]) ? B[k] : [], by = new Map(), loose = [];
    for (const x of lb.concat(la)) {   // Drive's first, so a tie goes to Drive's
      if (!ok(x) || !x.id) { if (x != null) loose.push(x); continue; }
      const was = by.get(x.id); if (!was || (+x.at || 0) > (+was.at || 0)) by.set(x.id, x);
    }
    const byName = new Map();
    for (const x of by.values()) {
      if (gone[x.id] >= (+x.at || 0)) continue;
      const n = String(x.name || '').toLowerCase(), was = byName.get(n);
      if (!was || (+x.at || 0) > (+was.at || 0)) byName.set(n, x);
    }
    return [...byName.values()].sort((x, y) => String(x.name || '').localeCompare(String(y.name || ''), undefined, { numeric: true, sensitivity: 'base' })).concat(loose);
  };
  const rubrics = list('rubrics'), scales = list('scales');
  for (const x of rubrics.concat(scales)) if (x && x.id) delete gone[x.id];   // saved again after it was deleted
  return { ...A, ...B, rubrics, scales, gone };
}
function mergePlan(A, B) {
  const gone = { ...(B.gone || {}) };
  for (const [k, t] of Object.entries(A.gone || {})) if (!(gone[k] >= t)) gone[k] = t;
  const lessons = {}, la = A.lessons || {}, lb = B.lessons || {};
  for (const id of new Set([...Object.keys(la), ...Object.keys(lb)])) {
    const a = la[id], b = lb[id], w = !a ? b : !b ? a : (b.updated || 0) >= (a.updated || 0) ? b : a;   // the same time: Drive's, so both devices settle on one
    if (gone['l:' + id] >= (w.updated || 0)) continue;
    lessons[id] = w;
  }
  // the copies for the phone of lessons too big to send (lite, drive.js planLite): the same, and none older than the lesson itself
  const lite = {}, ca = A.lite || {}, cb = B.lite || {};
  for (const id of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
    const a = ca[id] && typeof ca[id] === 'object' ? ca[id] : null, b = cb[id] && typeof cb[id] === 'object' ? cb[id] : null, w = !a ? b : !b ? a : (b.updated || 0) >= (a.updated || 0) ? b : a;
    if (!w || gone['l:' + id] >= (w.updated || 0) || (lessons[id] && (lessons[id].updated || 0) >= (w.updated || 0))) continue;
    lite[id] = w;
  }
  for (const k of Object.keys(gone)) if (k.startsWith('l:') && (lessons[k.slice(2)] || lite[k.slice(2)])) delete gone[k];   // written again after it was deleted
  const kv = {}, ka = A.kv || {}, kb = B.kv || {};
  for (const k of new Set([...Object.keys(ka), ...Object.keys(kb)])) { const a = ka[k], b = kb[k]; kv[k] = !a ? b : !b ? a : k === 'bank' ? { v: mergeBank(a.v, b.v), t: Math.max(a.t || 0, b.t || 0) } : (b.t || 0) >= (a.t || 0) ? b : a; }
  return Object.keys(lite).length ? { lessons, kv, gone, lite } : { lessons, kv, gone };
}
function mergeFields(x, y, win, dev, now, answers) {
  const said = answers[SET_ASK + 'setup'], scores = [];
  const fx = nodeParts(x), fy = nodeParts(y), parts = {}, fv = {}, both = [], fromY = [];
  let ask = false, chose = false;
  typedHistory(fv, x, y);
  for (const k of new Set([...Object.keys(fx), ...Object.keys(fy)])) {
    const hx = hashOf(fx[k]), hy = hashOf(fy[k]), real = (x.node.fv && x.node.fv[k]) || (y.node.fv && y.node.fv[k]), vx = fieldV(x, k), vy = fieldV(y, k);
    if (hx === hy) { parts[k] = fx[k]; if (real) fv[k] = vJoin(vx, vy); continue; }
    const ge = vGeq(vx, vy), le = vGeq(vy, vx);
    if (ge && !le) { if (gradeField(k, x.type)) typedHistory(fv, x, null, k); parts[k] = fx[k]; if (real) fv[k] = vx; }
    else if (le && !ge) { parts[k] = fy[k]; if (real) fv[k] = vy; fromY.push(k); }
    // a card's rubric decides its grades, so it's hers to choose, as it is for a download with no card
    else if (k === 'setup' && x.type === 'i' && partAsks(k, fx[k], fy[k])) {
      if (said) { parts[k] = (said === 'b' ? fy : fx)[k]; fv[k] = vBump(vJoin(vx, vy), dev, now); chose = true; if (said === 'b') fromY.push(k); }
      else { parts[k] = fx[k]; fv[k] = vx; ask = true; }
    }
    // Gradebook columns, criterion levels and predictions merge cell by cell.
    else if (gradeField(k, x.type)) {
      const before = scores.length;
      parts[k] = typedMerge(k, x, y, win === y, dev, now, answers, scores, fv);
      fv[k] = scores.length > before ? vx : vBump(vJoin(vx, vy), dev, now);
      if (hashOf(parts[k]) !== hx) fromY.push(k);
    }
    else { parts[k] = (win === y ? fy : fx)[k]; fv[k] = vBump(vJoin(vx, vy), dev, now); both.push(k); if (win === y) fromY.push(k); }
  }
  return { parts, fv, both, fromY, ask, chose, scores };
}
function vJoinNode(x, y) {
  if (!x.node.v && !y.node.v) return x;
  const node = { ...x.node, v: vJoin(nodeV(x), nodeV(y)) };
  const fv = typedHistory({ ...node.fv }, x, y);
  if (Object.keys(fv).length) node.fv = fv;
  return { ...x, node };
}
function rosterNote(notes, x, y) {
  const was = x.fields.names || [], now = y.fields.names || [], add = now.filter(n => !was.includes(n)), drop = was.filter(n => !now.includes(n));
  if (add.length || drop.length) notes.push({ kind: 'roster', name: y.fields.name, add, drop });
}
// The downloads an assignment card opens, and for each, where the question about its card's rubric stands: 'ask', her answer, or if there isn't one, the card's rubric: { setup }.
const libLinked = (l, cards = {}) => { const o = new Map(); for (const e of libWalk(l).values()) if (e.type === 'i' && e.fields.batchId) o.set(e.fields.batchId, cards[e.id] || { setup: e.fields.setup }); return o; };
// Her answer about a download's rubric goes for its card too, so the two don't disagree again. m: what mergeLib said. rows: what mergeStates said.
function libFollow(m, rows, dev, now) {
  const said = new Map(rows.filter(r => r.follow).map(r => [r.id, r.follow]));
  if (!said.size) return;
  for (const e of libWalk(m.lib).values()) {
    const su = e.type === 'i' && said.get(e.fields.batchId);
    if (!su || hashOf(noSpot(su)) === hashOf(noSpot(e.fields.setup))) continue;
    e.node.fv = { ...e.node.fv, setup: vBump(fieldV(e, 'setup'), dev, now) };
    e.node.v = vBump(nodeV(e), dev, now); e.node.at = now;
    e.node.setup = noSpot(su);
    m.toA = m.toB = true;
  }
}
// Background sync cannot answer a grading question. Leave both copies alone
// until the teacher chooses, then re-read them and check both values again.
// A concurrent edit to a forgotten download still brings that work back.
// asks: every question asked, answered or not. left: the ones still open, for a sync that holds back only those (libm and plan keep
// this copy's own side of each); a sync that can't stops at asks.
function driveMerge(A, B, lib, dev, now, choice) {
  const key = q => q.id + '|' + q.key, sig = q => hashOf([key(q), q.a, q.b, q.ta, q.tb]);
  const seen = new Set(choice ? choice.asks.map(sig) : []), asks = [], answers = {};
  const collect = rows => {
    for (const q of rows) {
      if (q.gone) { answers['!' + q.id] = 'back'; continue; }
      asks.push(q);
      const v = seen.has(sig(q)) && choice.picked[key(q)];
      if (v === 'a' || v === 'b') (answers[q.id] ||= {})[q.key] = v;
    }
  };
  const cards = () => mergeLib(lib, B.lib, { a: A.work, b: B.work, dev, now, answers });
  let libm = cards();
  if (libm.asks.length) { collect(libm.asks); libm = cards(); }
  for (const w of Object.values(A.work)) if (libm.mapA[w.cls]) w.cls = libm.mapA[w.cls];
  for (const w of Object.values(B.work)) if (libm.mapB[w.cls]) w.cls = libm.mapB[w.cls];
  const work = () => mergeStates(A, B, { dev, now, answers, linked: libLinked(libm.lib, libm.cards) });
  let plan = work();
  if (plan.asks.length) { collect(plan.asks); plan = work(); }
  libFollow(libm, plan.rows, dev, now);
  const left = { lib: libm.asks, work: plan.asks.filter(q => !q.gone) };
  return { libm, plan, left, ...(left.lib.length || left.work.length ? { asks } : {}) };
}
// A card put back as the other copy has it, in a saved library: a question she hasn't answered leaves the other copy as it was.
function libHold(text, held) {
  const l = JSON.parse(text);
  for (const e of libWalk(l).values()) if (held[e.id]) {
    // A disputed class grade must not put the old assignments back.
    const units = e.node.units;
    for (const k of Object.keys(e.node)) delete e.node[k];
    Object.assign(e.node, held[e.id]);
    if (e.type === 'c') e.node.units = units;
  }
  return JSON.stringify(l);
}
// Two copies of the school resources list (school.js) made one. Each item carries when it was last changed, a deleted one too,
// so the later change wins either way; the order of the groups is whichever copy set it later. toA: x has something to take.
function schoolMerge(x, y) {
  const norm = v => ({ items: v && Array.isArray(v.items) ? v.items.filter(i => i && i.id) : [], order: v && Array.isArray(v.order) ? v.order : [], ot: (v && v.ot) || 0 });
  const X = norm(x), Y = norm(y), by = new Map(X.items.map(i => [i.id, i]));
  let toA = false;
  for (const i of Y.items) { const o = by.get(i.id); if (!o || (i.at || 0) > (o.at || 0)) { by.set(i.id, i); toA = true; } }
  const out = { items: [...by.values()], order: X.order, ot: X.ot };
  if (Y.ot > X.ot) { out.order = Y.order; out.ot = Y.ot; toA = true; }
  // the people (principal, coordinators...) an item at a time like the rest, and the list of spots as a whole, the later one kept
  const px = x && Array.isArray(x.people) ? x.people.filter(p => p && p.id) : [], py = y && Array.isArray(y.people) ? y.people.filter(p => p && p.id) : [];
  if (px.length || py.length) {
    const pb = new Map(px.map(p => [p.id, p]));
    for (const p of py) { const o = pb.get(p.id); if (!o || (p.at || 0) > (o.at || 0)) { pb.set(p.id, p); toA = true; } }
    out.people = [...pb.values()];
  }
  const rx = x && x.roles && Array.isArray(x.roles.list) ? x.roles : null, ry = y && y.roles && Array.isArray(y.roles.list) ? y.roles : null;
  if (rx) out.roles = rx;
  if (ry && (!rx || (ry.at || 0) > (rx.at || 0))) { out.roles = ry; toA = true; }
  return { out, toA };
}
// Time logs from two devices (gs.focus, src/focus.js; gsp.planTime, src/planner/plantime.js): each device counts its own minutes into
// the same days, so a day takes the larger of each count, never the sum, and merging twice changes nothing. What is this device's own
// (today's starting point, the work picked last, a goal carried over, the pace) stays as it is here. Days past 400 are left out.
// Keys in order, so both devices write the same text and the sync settles.
const keysSorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
function dayMax(x, y) {
  const out = { ...x }, isNum = v => typeof v === 'number' && isFinite(v);
  for (const [k, v] of Object.entries(y || {})) {
    if (isNum(v)) { if (!isNum(out[k]) || v > out[k]) out[k] = v; }
    else if (v && typeof v === 'object' && !Array.isArray(v)) { const o = { ...(out[k] && typeof out[k] === 'object' ? out[k] : {}) }; for (const [j, n] of Object.entries(v)) if (isNum(n) && !(o[j] >= n)) o[j] = n; out[k] = o; }
    else if (!(k in out)) out[k] = v;
  }
  for (const [k, v] of Object.entries(out)) if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = keysSorted(v);
  return keysSorted(out);
}
function daysMax(x, y, now = Date.now()) {
  x = x && typeof x === 'object' ? x : {}; y = y && typeof y === 'object' ? y : {};
  const out = {}, obj = v => v && typeof v === 'object' && !Array.isArray(v);
  for (const d of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
    const b = /^\d{4}-\d\d-\d\d$/.test(d) && obj(y[d]) && now - new Date(d + 'T12:00:00') <= 400 * 864e5 ? y[d] : null;
    if (obj(x[d]) || b) out[d] = dayMax(obj(x[d]) ? x[d] : {}, b || {});
    else if (d in x) out[d] = x[d];
  }
  return out;
}
// What of the focus log goes to her other devices through the sync: the days and the time added by hand, not this device's own state.
const focusShared = L => { const o = {}; for (const k of ['days', 'add', 'addGone', 'qd']) if (L && L[k] !== undefined) o[k] = L[k]; return o; };
const idsJoin = (x, y, n) => [...new Set([...(Array.isArray(x) ? x : []), ...(Array.isArray(y) ? y : [])].filter(i => typeof i === 'string'))].slice(-n);
function focusMerge(x, y) {
  x = x && typeof x === 'object' ? x : {}; y = y && typeof y === 'object' ? y : {};
  const out = { ...x, days: daysMax(x.days, y.days) };
  // time added by hand: one list by id, and one taken off on either device stays off
  const gone = idsJoin(x.addGone, y.addGone, 200), by = new Map();
  for (const e of [...(Array.isArray(x.add) ? x.add : []), ...(Array.isArray(y.add) ? y.add : [])]) if (e && e.id && !gone.includes(e.id) && !by.has(e.id)) by.set(e.id, e);
  if (by.size || Array.isArray(x.add) || Array.isArray(y.add)) out.add = [...by.values()];   // the same on both devices, or each writes its own over the other's
  if (gone.length) out.addGone = gone;
  if (Array.isArray(x.qd) || Array.isArray(y.qd)) out.qd = idsJoin(x.qd, y.qd, 50);
  return { out, toA: JSON.stringify(out) !== JSON.stringify(x) };
}
function planTimeMerge(x, y) {
  x = x && typeof x === 'object' ? x : {}; y = y && typeof y === 'object' ? y : {};
  const out = { ...x, days: daysMax(x.days, y.days), names: { ...(y.names && typeof y.names === 'object' ? y.names : {}), ...(x.names && typeof x.names === 'object' ? x.names : {}) } };
  if (Array.isArray(x.ids) || Array.isArray(y.ids)) out.ids = idsJoin(x.ids, y.ids, 50);
  return { out, toA: JSON.stringify(out) !== JSON.stringify(x) };
}
// Notes from the phone onto a lesson (gsp.taughtIn, src/phone.js), waiting for the Planner on a computer to put them on the lesson
// (src/planner/present.js, taughtFold): { items: { '<lesson id>|<class id>|<date>': { slide, of, x: note, t, f: 1 once put on the lesson } } }.
// Each note by its key, the one written later kept; the same note on both keeps f from either. Notes past 60 days are left out.
function taughtInMerge(x, y, now = Date.now()) {
  const obj = v => v && typeof v === 'object' && !Array.isArray(v), ix = obj(x) && obj(x.items) ? x.items : {}, iy = obj(y) && obj(y.items) ? y.items : {};
  const ok = v => obj(v) && typeof v.t === 'number' && isFinite(v.t) && now - v.t <= 60 * 864e5, items = {};
  for (const k of [...new Set([...Object.keys(ix), ...Object.keys(iy)])].sort()) {
    const a = ok(ix[k]) ? ix[k] : null, b = ok(iy[k]) ? iy[k] : null;
    let v = !a ? b : !b ? a : b.t > a.t ? b : a;
    if (a && b && a.t === b.t && (a.f || b.f) && !v.f) v = { ...v, f: 1 };
    if (v) items[k] = v;
  }
  const out = { ...(obj(x) ? x : {}), items };
  return { out, toA: obj(x) ? JSON.stringify(out) !== JSON.stringify(x) : Object.keys(items).length > 0 };
}
// Other saved things: comments saved for reuse are pooled, and anything else she hasn't got here comes in. Nothing she has here is replaced, unless she replaced it there later.
function mergeLs(a, b, skip = () => false) {
  const set = {}, parse = (t, d) => { try { return JSON.parse(t) || d; } catch { return d; } };
  // A saved rubric that was deleted stays deleted, unless it was saved again after: gs.rubricsGone = { id: time }.
  const ga = parse((a || {})['gs.rubricsGone'], {}), gb = parse((b || {})['gs.rubricsGone'], {}), gone = { ...ga };
  for (const [id, t] of Object.entries(gb)) if (!(gone[id] >= t)) gone[id] = t;
  const alive = r => !(gone[r.id] >= (r.at || 0));
  if (Object.keys(gone).some(id => gone[id] !== ga[id])) set['gs.rubricsGone'] = JSON.stringify(gone);
  if (!(b || {})['gs.rubrics'] && (a || {})['gs.rubrics']) { const x = parse(a['gs.rubrics'], []); if (Array.isArray(x) && !x.every(alive)) set['gs.rubrics'] = JSON.stringify(x.filter(alive)); }
  for (const [k, v] of Object.entries(b || {})) {
    if (k === 'gs.lib' || k === 'gs.rubricsGone' || skip(k)) continue;
    // Only this student belongs to one screen at one desk (src/solo.js). A copy that came through sync kept switching it back on (11/23).
    if (k === 'gs.solo') continue;
    if (k === 'gs.bank') {
      let x = [], y = [];
      try { x = JSON.parse(a[k] || '[]'); y = JSON.parse(v); } catch {}
      const add = y.filter(t => !x.includes(t));
      if (add.length) set[k] = JSON.stringify(x.concat(add));
    // by id, and a rubric changed on both keeps the later one
    } else if (k === 'gs.rubrics') {
      let x = [], y = [];
      try { x = JSON.parse(a[k] || '[]'); y = JSON.parse(v); } catch {}
      const by = new Map(x.filter(alive).map(r => [r.id, r])), n = by.size;
      let ch = n !== x.length;
      for (const r of y) { if (!alive(r)) continue; const o = by.get(r.id); if (!o || (r.at || 0) > (o.at || 0)) { by.set(r.id, r); ch = true; } }
      if (ch) set[k] = n || y.some(r => !alive(r)) ? JSON.stringify([...by.values()]) : v;
    // her answers here stay, and answers made there come in
    } else if (k === 'gs.histSame') {
      let x = {}, y = {};
      try { x = JSON.parse(a[k] || '{}'); y = JSON.parse(v); } catch {}
      const add = Object.keys(y).filter(n => !(n in x));
      if (add.length) set[k] = a[k] == null ? v : JSON.stringify({ ...x, ...Object.fromEntries(add.map(n => [n, y[n]])) });
    // the focus and time log: day by day, the larger of each count
    } else if (k === 'gs.focus') {
      const m = focusMerge(parse((a || {})[k], null), parse(v, null));
      if (m.toA) set[k] = JSON.stringify(m.out);
    // school resources: an item at a time, and the one changed later is kept
    } else if (k === 'gs.school') {
      const m = schoolMerge(parse((a || {})[k], null), parse(v, null));
      if (m.toA) set[k] = JSON.stringify(m.out);
    // the Word document for a download, replaced there later
    } else if (k.startsWith('gs.rd.') && a[k] != null) {
      const x = parse(a[k], {}), y = parse(v, {});
      if (y.at > (x.at || 0)) set[k] = v;
    } else if (a[k] == null) set[k] = v;
  }
  return set;
}

/* dated snapshots: every one from the last 2 weeks, one a week for 3 months before that, and the last 10 made before something risky */
function snapKeep(list, now) {
  const DAY = 864e5, keep = new Set(), weeks = new Set();
  const sorted = [...list].sort((a, b) => b.t - a.t);
  sorted.filter(s => s.why !== 'daily').slice(0, 10).forEach(s => keep.add(s.name));
  for (const s of sorted.filter(s => s.why === 'daily')) {
    const age = (now - s.t) / DAY;
    if (age <= 14) keep.add(s.name);
    else if (age <= 98) { const w = Math.floor(s.t / (7 * DAY)); if (!weeks.has(w)) { weeks.add(w); keep.add(s.name); } }
  }
  return keep;
}

export { syncListing, syncRevision, syncGrading, syncPlanner, driveMerge, folderDocument, checkDownloads, checkBackup, checkedDownload, checkArchive, removalStatus, hashOf, recHash, revsOf, stampData, workCounts, workVec, libPrev, stampLib, mergeLib, mergeWork, mergeStates, mergeLs, focusShared, planTimeMerge, taughtInMerge, vJoin, tabDiffers, tabMerge, mergePlan, metaFor, libLinked, libFollow, libHold, snapKeep };
