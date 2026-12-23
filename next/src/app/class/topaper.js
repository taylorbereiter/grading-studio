// From a score in the gradebook to that student's paper. The marking screen opens a download on the student it was last at; which one is
// wanted this time is left for it in this tab only (screens/mark.jsx keep('want')), never in the address, which holds no names.
import { go } from '../router.js';
import { rosterPairs } from '../../students/book.js';

export function openPaperOf(col, c, n) {
  const d = col.d || {}, key = rosterPairs(c.names, Object.keys({ ...(d.s || {}), ...(d.read || {}) })).get(n) || n;
  try { sessionStorage.setItem('gsn.mark.want', JSON.stringify({ id: col.dl, key })); } catch {}
  go('mark', col.dl);
}
