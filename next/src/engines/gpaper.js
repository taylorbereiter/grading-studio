// MADE BY next/build.js FROM the grading page's source (next/tools/lift.js). Do not edit: change the source and build again.
/* eslint-disable */
import { store } from './gcore.js';

// src/app/kept.js
const PAPER_ONE = 100e6, PAPER_PIECE = 64e6;
// src/app/kept.js
function queuePapers(store, under, id, rec) {
  const held = e => e.data ? e.data.buffer.byteLength : 0;
  const large = rec.entries.reduce((a, e) => a + held(e), 0) > PAPER_ONE;
  store.delete(under);
  if (!large) { store.put(rec, id); return; }
  const entries = [];
  let i = 0, at = 0, n = 0;
  const next = () => {
    try {
      while (i < rec.entries.length) {
        const e = rec.entries[i], d = e.data;
        if (d && at < d.length) {
          const part = d.slice(at, at + PAPER_PIECE);
          at += part.length;
          store.put(part, id + '|' + i + '|' + n++).onsuccess = next;
          return;
        }
        entries.push(d ? { path: e.path, data: null, parts: n, size: d.length } : e);
        i++; at = n = 0;
      }
      store.put({ ...rec, entries }, id);
    } catch { store.transaction.abort(); }
  };
  next();
}
export { queuePapers };
