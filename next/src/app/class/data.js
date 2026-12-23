// What a class's tabs read: the gradebook's columns (students/book.js readBook, the current app's bkLoad) read once and read again
// after every save on the students' side, so a change made here, in another window or in the current app shows.
import { useState, useEffect } from 'preact/hooks';
import { readBook, classCols, classIn, conf, termNow, fullLibrary } from '../../students/book.js';
import { onSaved } from '../../shared/saved.js';
import * as tabs from '../../shared/tabs.js';
import { engine as B } from '../../students/book.js';
import { use } from '../../engines/gcore.js';
import { getLocale } from '../../i18n/t.js';
// Dates the gradebook writes (bkDay: columns, charts, goals, missing work) in the app's language from the first page, not only once
// a paper has been opened (app/engine-lines.js does the same for the marking screens; audit H-028).
use({ LANG_LOCALE: getLocale() === 'en' ? undefined : getLocale() });

// One book for everything on the page that reads it: the parts of a class page are on screen together, and each reading it for itself
// read all the saved work again after every score. It is let go when the last of them closes, so a page never opens on an old one.
const on = new Set();
let book = null, tok = 0, stop = null;
const show = b => { book = b; for (const f of [...on]) f(b); };
const read = () => { const k = ++tok; readBook().then(b => { if (k === tok) show(b); }, e => { console.error(e); if (k === tok) show({ error: true }); }); };
function listen() {
  const off = onSaved(e => {
    if (e.side === 'students' && (e.kind === 'library' || e.kind === 'work' || e.kind === 'papers' || (e.kind === 'setting' && (e.id === 'gs.setup' || e.id === 'gs.avgDp')))) read();
  });
  // Another window: library, setup, saved marks, forgotten downloads, and average precision
  const offs = [
    tabs.on('library', k => { if (k === 'gs.lib' || k === 'gs.setup') read(); }),
    tabs.on('saved', read),
    tabs.on('forgot', read),
  ];
  const onSto = e => { if (e.key === null || e.key === 'gs.avgDp' || (e.key && e.key.startsWith('gs.b.'))) read(); };
  if (typeof window !== 'undefined') window.addEventListener('storage', onSto);
  return () => {
    off(); offs.forEach(f => f());
    if (typeof window !== 'undefined') window.removeEventListener('storage', onSto);
  };
}
export function useBook() {
  const [v, set] = useState(book);
  useEffect(() => {
    if (!on.size) stop = listen();
    if (!on.size || (book && book.error)) read();   // it couldn't be read before: opening another tab tries again
    on.add(set); set(book);
    return () => { on.delete(set); if (!on.size) { stop(); tok++; book = null; } };
  }, []);
  return v;
}
// One class's part of the book: the class as saved, its columns (each with its cells and term), the terms, and the term now.
// Heavy columns/conf are memoized per readBook() snapshot `b`, while `now` (termNow) is always computed fresh for the current date.
const classCache = new WeakMap();
export function classBook(b, id) {
  if (!b || b.error) return null;
  let byId = classCache.get(b);
  if (!byId) { byId = new Map(); classCache.set(b, byId); }
  const key = String(id);
  let base = byId.get(key);
  if (!base) {
    const c = classIn(b.lib, id); if (!c) return null;
    base = { c, lib: b.lib, cols: classCols(b.lib, c, b.cols), conf: B.ibConf(c, conf(b.lib)), way: B.classWay(c) };   // a DP class can weigh its components its own way (src/ib.js ibConf)
    byId.set(key, base);
  }
  const now = termNow(b.lib);
  B.bkUse({ cls: base.c.id });
  return { ...base, now };
}
export { fullLibrary };
// Scores waiting to be imported into a class just made from a Google Classroom file (class/classroom.jsx): its Grades tab opens
// Import a gradebook with them. added: an assignment imported from the class's Setup menu, for the Grades tab to show (bookedit.jsx where).
export const handoff = { rows: null, added: null, cls: '' };
// The test seam (next/test/browser/class-book.test.js): the same table of terms and scores is run through main's functions and these.
if (typeof window !== 'undefined') window.__class = { readBook, B };
