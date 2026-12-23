// Who each paper is from, as the marking screens say it: the name on the class's roster once the paper is matched to one (the current
// app's rosterNames), and the folder's or file's own name until then. Only what is shown: marks and scores stay saved under the
// folder's name (st.key). While names are hidden it is the engine's "Paper 3", and nothing here gives a name away.
import { shownName as ownName, anonOn, anonOrder, namesNow, batchClass, nameWords, SORT_STOP } from '../../engines/ganon.js';
import { state } from '../../engines/gcore.js';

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
