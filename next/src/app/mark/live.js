// Loaded by the signed-in sync only while a paper is open. A remote
// record changes the existing student and canvases, never the viewer,
// current page, editor, selection of another mark, zoom or scroll.
import { state, use } from '../../engines/gcore.js';
import { hashOf, recHash, revsOf, stampData } from '../../engines/merge.js';
import { paperShape, studentShape } from '../../engines/live-merge.js';
import { devId, savedStamp, live } from '../../shared/tabs.js';
import { menuAt, onEdit, onMarking, saveLabel } from './marking.js';
import { redraw } from './paper.js';
import { canRebase, rebase, retain } from './rebase.js';
import { studentRecord, turnMarks } from '../../engines/gmark.js';
import { received } from './live-state.js';
import { openHold, closingWork } from '../openwork.js';

const copy = x => JSON.parse(JSON.stringify(x));
const grade = r => ({ rubric: [], points: '', comment: '', ...r?.g });
const pointers = new Set();
window.addEventListener('pointerdown', e => pointers.add(e.pointerId), true);
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, e => pointers.delete(e.pointerId), true);
window.addEventListener('blur', () => pointers.clear());

export function editing() {
  const s = state(), el = document.activeElement;
  return pointers.size || s.activeEditor || menuAt() || s.pages.some(p => p.editing) ||
    el?.isContentEditable || el?.matches('textarea,input:not([type]),input[type=text],input[type=number]') ||
    document.querySelector('dialog[open], [role=dialog]');
}
export function ready(b) {
  return b && b === state().batch && b.revs && !b.reopening && !b.behind && !b.bad &&
    saveLabel() === 'saved' && savedStamp(b.id) === b.seen && !editing();
}
// No polling while the teacher has a box open. The editor, keyboard
// and canvas can all finish on the same event, so check after handlers.
export function wakeOnChange(wake) {
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(wake, 0); };
  const off = onMarking(later);
  const events = ['pointerup', 'pointercancel', 'focusout', 'blur', 'keyup', 'close', 'pageshow'];
  for (const e of events) window.addEventListener(e, later, true);
  return () => {
    clearTimeout(timer); off();
    for (const e of events) window.removeEventListener(e, later, true);
  };
}
function marks(st) {
  const f = {};
  for (const file of st.files.concat(st.gone || [])) {
    if (Object.values(file.marks).some(a => a.length)) f[file.path] = file.marks;
  }
  return f;
}
// The screen can have a new rubric or different files before the next
// full save. Never label a new score with the previous rubric's identity.
function openShape(b, setup) {
  const groups = b.groups || [];
  return paperShape({
    setup, moved: b.moved, removed: b.removed, quiz: b.quiz, carry: b.carry,
    groups: groups.filter(g => !g.own), groupsOwn: groups.filter(g => g.own),
    gone: b.goneNow || b.revs.gone,
  });
}

// Publish only the changed student, at the same commit point as Undo.
// Reserve the usual vector now. The local save will compare against it
// without waiting for the link or treating a delivery as a saved copy.
// A drag or a comment still being typed is sent once, on completion.
export function publish(active, shape, send) {
  const pending = new Map();
  const flush = () => {
    if (!pending.size || editing()) return;
    const b = active();
    for (const message of pending.values()) if (message.batch === b?.id) send(message);
    pending.clear();
  };
  const finish = () => { if (pending.size) queueMicrotask(flush); };
  const events = ['pointerup', 'pointercancel', 'focusout'];
  for (const event of events) window.addEventListener(event, finish, true);
  onEdit(() => {
    try {
      const b = active(), s = state();
      if (!b || b !== s.batch || !b.revs || b.behind || b.reopening || b.bad || !live() || savedStamp(b.id) !== b.seen) return;
      const st = b.students[s.cur];
      if (!st || openShape(b, s.setup) !== shape()) { pending.clear(); return; }
      const key = st.key, old = b.published?.[key] || b.revs.s[key];
      const r = studentRecord(st) || { h: {}, f: {}, g: st.grade };
      s.stampWork({ students: [st] }, { s: { [key]: r } });
      // A rotation, edited Word file or layout change needs the full
      // merge. Never send ink in coordinates the receiver hasn't seen.
      if (studentShape(r) !== shape(key)) { pending.delete(key); return; }
      if (recHash(r) === (old?.h || '')) return;
      const record = copy(r), data = { s: { [key]: record } };
      const base = revsOf(null);
      if (old) base.s[key] = old;
      const rev = stampData(base, data, devId(), Date.now()).s[key];
      b.published = { ...b.published, [key]: rev };
      pending.set(key, { batch: b.id, student: key, record, v: record.v, shape: shape() });
      flush();
    } catch (e) { console.warn(e); }   // the ordinary save always runs
  });
  return () => {
    onEdit(null);
    for (const event of events) window.removeEventListener(event, finish, true);
    pending.clear();
  };
}

// Prepare and validate EVERY changed student before changing anything.
// If the teacher started another edit during the last read, start again
// later. A change of files or rubric waits until the download is closed.
export function prepare(b, prev, data, only) {
  if (!ready(b)) return false;
  const s = state(), updates = [];
  const shape = paperShape(prev);
  if (shape !== paperShape(data) || shape !== openShape(b, s.setup)) return;
  const students = new Map(b.students.map(st => [st.key, st]));
  const changes = only ? { [only]: data.s[only] } : data.s;
  for (const [k, r] of Object.entries(changes)) {
    const was = prev.s?.[k], st = students.get(k);
    if ((b.revs.s[k]?.h || '') !== recHash(was)) return;
    if (recHash(was) === recHash(r) || !st) continue;
    if (studentShape(was) !== studentShape(r)) return;
    const files = st.files.concat(st.gone || []);
    if (Object.keys(r.f || {}).some(path => !files.some(f => f.path === path))) return;
    if (hashOf([marks(st), st.grade]) !== hashOf([was?.f, grade(was)])) return;
    for (const file of files) {
      const next = r.f?.[file.path] || {};
      for (const k of new Set([...Object.keys(file.marks), ...Object.keys(next)])) {
        if (hashOf(file.marks[k]) !== hashOf(next[k]) && !canRebase(s, file, +k)) return;
      }
    }
    updates.push([st, files, copy(r)]);
  }
  const revisions = revsOf({ s: changes }).s;
  return {
    data,
    apply() {
      // A whole-file merge can also join the vectors of identical
      // settings. Preserve the screen's normalized setting hashes.
      b.revs = only ? { ...b.revs, s: { ...b.revs.s, ...revisions } }
        : { ...b.revs, s: revisions, sv: data.sv, sat: data.sat, pv: data.pv };
      b.keptWork = data;
      b.lastS = data.s;
      const pages = new Set();
      for (const [st, files, record] of updates) {
        const g = grade(record);
        if (hashOf(st.grade) !== hashOf(g)) {
          rebase(s, st, null, st.grade, g);
          st.grade = g;
        }
        for (const file of files) {
          const incoming = record.f?.[file.path] || {};
          for (const k of new Set([...Object.keys(file.marks), ...Object.keys(incoming)])) {
            const cur = file.marks[k] || [], next = incoming[k] || [];
            if (hashOf(cur) === hashOf(next)) continue;
            rebase(s, file, +k, cur, next, turnMarks);
            file.marks[k] = retain(cur, next);
            const pg = s.pages.find(p => p.file === file && p.idx === +k);
            if (pg) pages.add(pg);
          }
        }
      }
      if (s.selected && pages.has(s.selected.page) && !s.selected.page.marks().includes(s.selected.mark)) use({ selected: null });
      for (const pg of pages) redraw(pg);
      if (updates.length) s.renderList();
    },
    committed() { if (updates.length && openHold() === b && !closingWork()) received(); },
    retry() { if (b === state().batch) s.saveSoon(); },
  };
}
