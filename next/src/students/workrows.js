// Every download's saved marks and scores as the gradebook, Home, To do and the reports read them (src/carryover.js earlierWork).
// The rows are kept in memory between reads, so a score typed in the gradebook doesn't read a term of pen strokes again.
//
// FOR SHOWING ONLY. The strokes are taken out of a row kept here (the book asks only whether a paper has any), so nothing that
// writes may start from one: a save reads its record from storage itself (students/write.js).
//
// A kept row is used again only while everything that says "this download was saved" still says the same as just before the row was
// read: this window's own saves and what a sync took in (shared/saved.js), the stamp every window leaves (shared/tabs.js), and the
// time in the download's own line. Which downloads there are, those lines and the quick copies are read afresh every time. A read
// that fails is thrown, and never kept.
import { work, quick } from './index.js';
import { readStore } from '../shared/idb.js';
import { text } from '../shared/ls.js';
import { onSaved } from '../shared/saved.js';
import * as tabs from '../shared/tabs.js';

const hasWork = d => !!d && !!d.s && Object.keys(d.s).length > 0;
const newer = (a, b) => (!a ? b || null : !b ? a : (b.t || 0) > (a.t || 0) ? b : a);   // of the quick and the full copy (src/saving.js newestWork)
const rows = new Map(), quicks = new Map(), turn = new Map();   // id: { mark, row (a promise) }, { raw, row }, how often it was said to have changed
let every = 0;
export const staleRow = id => turn.set(id, (turn.get(id) || 0) + 1);
onSaved(e => { if (e.side !== 'students') return; if (e.id && (e.kind === 'work' || e.kind === 'papers')) staleRow(e.id); else if (e.gone) every++; });
tabs.on('saved', staleRow); tabs.on('forgot', staleRow);
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key === null) every++; });
const markOf = (id, m) => JSON.stringify([every, turn.get(id), text('gsc.over'), tabs.savedStamp(id), text('gsc.forgot.' + id), m && m.t]);

const INK = { ink: { 0: [1] } }, NONE = {};
const inked = f => Object.values(f).some(pg => Object.values(pg || {}).some(a => a && a.length));
function light(d) {
  if (!d || !d.s) return d;
  const s = {};
  for (const [k, r] of Object.entries(d.s)) s[k] = r && r.f ? { ...r, f: inked(r.f) ? INK : NONE } : r;
  return Object.freeze({ ...d, s: Object.freeze(s) });
}
// The rows named, each made light as it comes, so a term of strokes is never in memory all at once.
async function fetchRows(ids) {
  const got = new Map();
  await readStore(work.db, work.store, o => { for (const id of ids) { const r = o.get(id); r.onsuccess = () => got.set(id, light(r.result)); } });
  return got;
}

// [[id, work]], newest first, of the downloads with anything saved: what earlierWork('', hasWork or read) gives. kept: the downloads'
// lines (students/index.js meta), as read just now.
export async function workRows(kept) {
  const all = new Map(), pre = quick.prefix;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i); if (!k || !k.startsWith(pre)) continue;
    const raw = text(k); let q = quicks.get(k);
    if (!q || q.raw !== raw) quicks.set(k, q = { raw, row: light(quick.json(k.slice(pre.length))) });
    all.set(k, q.row);
  }
  for (const k of quicks.keys()) if (!all.has(k)) quicks.delete(k);
  const ids = await work.keys(), marks = ids.map(id => markOf(id, kept.get(id)));
  const need = ids.filter((id, i) => !rows.has(id) || rows.get(id).mark !== marks[i]), got = need.length ? fetchRows(need) : null;
  for (const id of need) {
    const r = { mark: marks[ids.indexOf(id)], row: got.then(m => m.get(id)) };
    rows.set(id, r); r.row.catch(() => { if (rows.get(id) === r) rows.delete(id); });
  }
  const use = ids.map(id => rows.get(id).row);
  const here = new Set(ids); for (const id of rows.keys()) if (!here.has(id)) rows.delete(id);
  const vals = await Promise.all(use);
  ids.forEach((id, i) => all.set(id, newer(all.get(id), vals[i])));
  return [...all].filter(([, d]) => hasWork(d) || !!(d && d.read)).sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
}
