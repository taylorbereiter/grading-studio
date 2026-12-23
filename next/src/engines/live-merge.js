// Extra evidence available only while two devices are working together.
// Keep the on-disk record, vectors, tombstones and the ordinary merge's
// decisions intact. If we cannot prove a common starting point the caller
// passes the original records to mergeWork, which can ask the teacher.
import { hashOf, recHash, vJoin } from './merge.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keys = (...maps) => new Set(maps.flatMap(x => Object.keys(x || {})));
const vector = r => r?.v || (recHash(r) ? { ['~' + recHash(r)]: 1 } : {});
export const validVector = v => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0 &&
  Object.entries(v).every(([k, n]) => k && !Object.hasOwn(Object.prototype, k) && Number.isSafeInteger(n) && n > 0);

// Check before changing the quick copy or indexing a page on screen.
// A damaged page is not an erasure. Older Drive records can omit fields
// which were blank and can predate version vectors.
const map = x => x && typeof x === 'object' && !Array.isArray(x);
const point = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const mark = m => map(m) && typeof m.t === 'string' && (m.t !== 'pen' || Array.isArray(m.pts) && m.pts.every(point));
export function validStudent(r) {
  if (!map(r) || r.v !== undefined && !validVector(r.v)) return false;
  const g = r.g;
  if (g !== undefined && (!map(g) || g.rubric !== undefined && !Array.isArray(g.rubric) ||
      g.comment != null && typeof g.comment !== 'string')) return false;
  return r.f === undefined || !!map(r.f) && Object.values(r.f).every(pages => map(pages) &&
    Object.entries(pages).every(([n, marks]) => /^\d+$/.test(n) && Array.isArray(marks) && marks.every(mark)));
}

// The shared vector must be EXACTLY the intersection. Using an older copy
// would resurrect a mark both had seen before one device erased it.
function fork(a, b, base) {
  // A legacy hash is evidence of a previous record. An empty slot in
  // one device's history cannot tell us which fields were cleared there.
  const v = vector(base);
  if (!Object.keys(v).length && [...keys(a, b)].some(k => k.startsWith('~'))) return false;
  let left = false, right = false;
  for (const k of keys(a, b, v)) {
    const x = a[k] || 0, y = b[k] || 0;
    if (Math.min(x, y) !== (v[k] || 0)) return false;
    if (x > y) left = true;
    if (y > x) right = true;
  }
  return left && right;
}

// Grades travel with the paper they were given on. A new rubric, a group
// or a replacement file needs the ordinary full-work merge.
export function paperShape(w) {
  return hashOf([w?.setup, w?.moved, w?.removed, w?.groups, w?.groupsOwn, w?.quiz, w?.gone, w?.carry]);
}
export function studentShape(r) {
  const { f, g, at, ft, v, ...rest } = r || {};
  return hashOf(rest);
}
const conflict = Symbol();
const choose = (base, a, b) => same(a, b) || same(base, b) ? a : same(base, a) ? b : conflict;
function page(base, a, b) {
  const picked = choose(base, a, b);
  if (picked !== conflict) return picked;
  // Mark arrays have no stable id. The common prefix must still be there
  // on both sides. Never union two snapshots after a move or an erasure.
  if (![a, b].every(m => same(m.slice(0, base.length), base))) return conflict;
  const x = a.slice(base.length), y = b.slice(base.length);
  const added = new Set(x.map(m => JSON.stringify(m)));
  if (y.some(m => added.has(JSON.stringify(m)))) return conflict;
  // Preserve each writer's drawing order. Both devices must put the same
  // writer first, even if they each receive the other's message first.
  return JSON.stringify(x) < JSON.stringify(y) ? base.concat(x, y) : base.concat(y, x);
}
function ink(base, a, b) {
  const result = {};
  for (const file of keys(base, a, b)) {
    const pages = {};
    for (const n of keys(base?.[file], a?.[file], b?.[file])) {
      const marks = page(base?.[file]?.[n] || [], a?.[file]?.[n] || [], b?.[file]?.[n] || []);
      if (marks === conflict) return conflict;
      if (marks.length) pages[n] = marks;
    }
    if (Object.keys(pages).length) result[file] = pages;
  }
  return result;
}
const score = g => {
  const { at, atR, comment, ...rest } = g || {};
  return { rubric: [], points: '', ...rest };
};
// Two rows of a rubric, one scored on each device, are both hers, and stay
// on the rows she gave them. The same row scored twice is a question. So is
// anything else that changed beside the rows (points, a mark like Late): it
// was given with the rows as that device had them.
function rows(base, a, b) {
  const { rubric, ...rest } = score(base), { rubric: x, ...ra } = score(a), { rubric: y, ...rb } = score(b), out = [];
  if (!same(rest, ra) || !same(rest, rb)) return conflict;
  for (let i = 0; i < Math.max(rubric.length, x.length, y.length); i++) {
    const v = choose(rubric[i] ?? null, x[i] ?? null, y[i] ?? null);
    if (v === conflict) return conflict;
    out.push(v);
  }
  return { rubric: out, ...rest };
}
function grade(base, a, b) {
  let g = choose(score(base), score(a), score(b));
  if (g === conflict) g = rows(base, a, b);
  const comment = choose(base?.comment || '', a?.comment || '', b?.comment || '');
  if (g === conflict || comment === conflict) return conflict;
  const at = Math.max(a?.at || 0, b?.at || 0), atR = vJoin(a?.atR || {}, b?.atR || {});
  return { ...g, comment, ...(at && { at }), ...(Object.keys(atR).length && { atR }) };
}

// bases is empty if no shared copy is known. An entry of undefined means
// a known assignment with no work yet for THIS student.
export function joinStudent(a, b, bases) {
  if (!validVector(a?.v) || !validVector(b?.v) || recHash(a) === recHash(b)) return null;
  for (const base of bases) {
    if (!fork(a.v, b.v, base)) continue;
    const shape = studentShape(base);
    if (studentShape(a) !== shape || studentShape(b) !== shape) return null;
    const f = ink(base?.f, a.f, b.f), g = grade(base?.g, a.g, b.g);
    if (f === conflict || g === conflict) return null;
    const ft = vJoin(a.ft || {}, b.ft || {});
    return { ...a, f, g, v: vJoin(a.v, b.v), at: Math.max(a.at || 0, b.at || 0), ...(Object.keys(ft).length && { ft }) };
  }
  return null;
}

// Remember only the open download, only in memory. Keep a few older
// revisions too: a slow writer can still be working from one of them.
// Eviction merely makes an ambiguous edit a question again. Do not treat
// a missing download as evidence that a student's record was blank.
export function liveHistory() {
  let id, copies = [], recent = [];
  const clear = () => { id = null; copies = []; recent = []; };
  function remember(batch, work) {
    if (id !== batch) clear();
    if (!batch || !work) return;
    id = batch;
    if (copies[0]?.s === work.s) return;
    copies.unshift({ shape: paperShape(work), s: work.s });
    copies.length = Math.min(4, copies.length);
  }
  // An edit can already be the parent of another edit before either
  // whole-file sync completes. Never infer blanks from a partial message.
  function note({ batch, shape, student, record }) {
    if (id !== batch) return;
    recent.unshift({ shape, student, record });
    if (recent.length > 24) recent.pop();
  }
  // Both the Drive file and a single incoming record pass this point
  // before mergeWork compares their vectors. Never change the input bytes
  // used for revision checks or for a teacher's conflict resolution.
  function combine(batch, local, remote) {
    if (!batch || batch !== id || !local || !remote) return;
    const shape = paperShape(local);
    if (paperShape(remote) !== shape) return;
    const bases = copies.filter(c => c.shape === shape);
    let joined;
    for (const [key, r] of Object.entries(remote.s || {})) {
      const a = local.s?.[key];
      if (!a) continue;
      const records = recent.filter(c => c.shape === shape && c.student === key).map(c => c.record);
      const both = joinStudent(a, r, records.concat(bases.map(c => c.s?.[key])));
      if (both) (joined ||= { ...remote.s })[key] = both;
    }
    if (joined) return { ...remote, s: joined };
  }
  return { clear, remember, note, combine };
}
