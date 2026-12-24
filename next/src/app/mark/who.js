// Who each paper is from, as the marking screens say it: the name on the class's roster once the paper is matched to one (the current
// app's rosterNames), and the folder's or file's own name until then. Only what is shown: marks and scores stay saved under the
// folder's name (st.key). While names are hidden it is the engine's "Paper 3", and nothing here gives a name away.
import { shownName as ownName, anonOn, anonOrder, namesNow, batchClass, nameWords, SORT_STOP } from '../../engines/ganon.js';
import { state } from '../../engines/gcore.js';
import { prefs } from '../../students/prefs.js';

// The line under the top bar when the papers are on no assignment (mark/cardlink.jsx Loose, loaded on its own): whether it shows. Asked
// here first, so the screen keeps its place while it loads. Without that, everything under it moved down as she pressed a name.
export const LOOSE_KEY = '13bb6ypsgfcwf';   // gs.openSeen, for one put away
export function looseOn() {
  const { batch: b, lib } = state(), own = lib && lib.book && lib.book.dl && lib.book.dl[b.id];
  // a download with a class and a type set for it in Grades counts there by itself (engines/gbook.js bkLoad), so there is nothing to say
  return !!(lib && (lib.classes || []).length) && !b.assignment && !(own && own.type && b.classId != null && b.classId !== '') && !((prefs.get('gs.openSeen', {}) || {})[b.id] || []).includes(LOOSE_KEY);
}

const onRoster = st => (namesNow().roster.get(st.key) || [])[0];
export const shownName = (st, i) => (anonOn() ? ownName(st, i) : onRoster(st) || st.key);

// The papers that match nobody on the class's roster, by their place in the list; none without a roster or while names are hidden.
export function unnamed() {
  const b = state().batch, c = b && !anonOn() && batchClass(); if (!c || !c.names.length) return [];
  const on = namesNow().roster;
  return b.students.map((st, i) => i).filter(i => !on.has(b.students[i].key) && b.students[i].files.some(f => !f.virtual));
}
// The order the list shows: the papers that need a name first, then everyone as before. Marking never changes it.
export function listOrder() {
  if (anonOn()) return anonOrder();
  const need = unnamed(), all = state().batch.students.map((st, i) => i);
  return need.length ? need.concat(all.filter(i => !need.includes(i))) : all;
}
// The folder's name for under a roster name, or '' when it adds nothing: the same words in another order or run together, a number,
// "essay", or what half the class's files are called. A name with nothing of the student's in it (a photo's) always shows.
export function fileSays() {
  const sts = state().batch.students, n = new Map(); if (anonOn()) return () => '';
  for (const st of sts) for (const w of new Set(nameWords(st.key))) n.set(w, (n.get(w) || 0) + 1);
  const most = Math.max(1, sts.length / 2);
  return st => {
    const name = onRoster(st); if (!name || name === st.key) return '';
    const own = nameWords(name), run = own.join('').length;
    const more = nameWords(st.key).filter(w => !/^\d+$/.test(w) && !(w.length === run && own.every(x => w.includes(x)))), extra = more.filter(w => !own.includes(w));
    return more.length && (extra.length === more.length || extra.some(w => !SORT_STOP.has(w) && n.get(w) <= most)) ? st.key : '';
  };
}
