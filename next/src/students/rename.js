// A student's name corrected on the roster. A roster name is the key most of their record is kept under: typed scores (each card's
// typed.s), details and notes (info), attendance (att), their seat, the levels and predicted
// grades she sets (lv, pred) and to-dos. A new name on its own would leave all of that behind, so the record moves with it. Papers'
// marks stay under the name of the folder they came in, found through the old name, which is kept as another spelling (as keepInfo
// does); so are saved examples and the watch list, which are not in the library.
import * as B from '../engines/gbook.js';

const LETTERS = { ø: 'o', đ: 'd', ð: 'd', ł: 'l', ı: 'i', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th' };
const words = s => String(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[øđðłıæœßþ]/g, c => LETTERS[c]).match(/[\p{L}\p{N}]+/gu) || [];
const bag = s => words(s).sort().join(' ');
const digits = v => String(v || '').replace(/\D/g, '');
// Two words that are likely one word corrected: the start of the other, or one letter added, lost, changed or swapped. Short words
// have to be the same: "Kim" and "Kin", or two three-character names one apart, are two people.
function near(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3) return false;
  if (a.length > 2 && b.length > 2 && /^[a-z]/.test(a) && (a.startsWith(b) || b.startsWith(a))) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let p = a.length - 1, q = b.length - 1; while (p >= i && q >= i && a[p] === b[q]) { p--; q--; }
  return (p - i < 1 && q - i < 1) || (p - i === 1 && q - i === 1 && a[i] === b[q] && a[p] === b[i]);
}
// How alike two names are: 0 unless every word of the shorter one has its match in the other.
function like(a, b) {
  const [A, Z] = [words(a), words(b)].sort((x, y) => x.length - y.length), left = Z.slice(); let n = 0;
  for (const w of A) { let j = left.indexOf(w); if (j < 0) j = left.findIndex(x => near(w, x)); else n++; if (j < 0) return 0; left.splice(j, 1); n++; }
  return A.length ? n + 1 / (1 + left.length) : 0;
}

// What an edited list says about who is who. was: the names before; rows: the list now ({ name, id }); info: the class's details.
// sure: the same student without asking (the same words in another order, or the same ID; one under 4 digits may only be a place in
// a list). ask: [old, new] to ask about: a name close to one that went (with true), or a different name on the same line. More than
// three of the last is a new list, not corrections.
export function whoIsWho(was, rows, info = {}) {
  const now = rows.map(r => r.name), gone = new Set(was.filter(n => !now.includes(n))), came = new Set(now.filter(n => !was.includes(n)));
  const sure = new Map(), ask = [], take = (a, b, to) => { gone.delete(a); came.delete(b); if (to) sure.set(a, b); else ask.push([a, b, true]); };
  const only = (list, f) => { const h = [...list].filter(f); return h.length === 1 ? h[0] : null; };
  const idOf = n => digits((rows.find(r => r.name === n) || {}).id);
  for (const a of [...gone]) { const d = digits((info[a] || {}).id), b = d.length > 3 && only(came, n => idOf(n) === d); if (b) take(a, b, true); }
  for (const a of [...gone]) { const k = bag(a), b = k && only(came, n => bag(n) === k); if (b && only(gone, n => bag(n) === k)) take(a, b, true); }
  // the place of a name between the names that stayed: the third new line after Aria is the third old line after Aria
  const spots = list => { const m = new Map(); let after = '', k = 0; for (const n of list) if (gone.has(n) || came.has(n)) m.set(n, after + '\n' + k++); else { after = n; k = 0; } return m; };
  const at = spots(was), to = spots(now), same = (a, b) => at.get(a) === to.get(b) || was.indexOf(a) === now.indexOf(b);
  const pairs = []; for (const a of gone) for (const b of came) { const n = like(a, b); if (n) pairs.push([n + (same(a, b) ? 2 : 0), a, b]); }
  pairs.sort((x, y) => y[0] - x[0]);
  for (const [, a, b] of pairs) if (gone.has(a) && came.has(b)) take(a, b);
  const line = []; for (const a of gone) { const b = [...came].find(n => same(a, n) && !line.some(x => x[1] === n)); if (b) line.push([a, b]); }
  if (line.length <= 3) ask.push(...line);
  return { sure, ask: ask.sort((x, y) => now.indexOf(x[1]) - now.indexOf(y[1])) };
}

// One name-keyed list with its names changed. What was kept under the new name before (a student of that name
// taken off long ago) gives way to the student who has it now, but is not lost where they have nothing.
function rekey(o, map, join) {
  if (!o || typeof o !== 'object') return o;
  const out = {};
  for (const [n, v] of Object.entries(o)) if (!map.has(n)) out[n] = v;
  for (const [n, v] of Object.entries(o)) if (map.has(n)) { const to = map.get(n); out[to] = join && out[to] !== undefined ? join(v, out[to]) : v; }
  return out;
}
const says = r => r && (r.v != null || r.st || r.fb || (r.l && Object.keys(r.l).length));
// map: old name -> new name. l is the library a save hands in, k the class in it.
export function renameStudents(l, k, map) {
  map = new Map([...map].filter(([a, b]) => a !== b && k.names.includes(a) && !k.names.includes(b))); if (!map.size) return;
  const to = n => (map.has(n) ? map.get(n) : n), t = Date.now(), hit = o => !!o && Object.keys(o).some(n => map.has(n));
  k.names = k.names.map(to);
  if (hit(k.info)) k.info = rekey(k.info, map);
  for (const [a, b] of map) { const o = B.infoOf(k, b).other || []; B.setInfo(k, b, { other: [...new Set([...o.filter(n => n !== b), a])] }); }
  for (const r of Object.values(k.att || {})) for (const f of ['m', 'n']) if (r && hit(r[f])) r[f] = rekey(r[f], map);
  if (k.seats) {
    for (const [d, n] of Object.entries(k.seats.desks || {})) if (map.has(n)) k.seats.desks[d] = map.get(n);
    if (Array.isArray(k.seats.pins)) k.seats.pins = k.seats.pins.map(to);
  }
  for (const f of ['lv', 'pred']) for (const [term, rows] of Object.entries(k[f] || {})) if (hit(rows)) k[f][term] = rekey(rows, map);
  for (const u of k.units || []) for (const it of u.items || []) {
    if (it.typed && hit(it.typed.s)) it.typed = B.typedStamp(it.typed, { ...it.typed, s: rekey(it.typed.s, map, (mine, left) => (says(mine) ? mine : left)) });
  }
  const items = l.todo && l.todo.items; if (Array.isArray(items)) l.todo.items = items.map(x => (x && String(x.c) === String(k.id) && map.has(x.who) ? { ...x, who: map.get(x.who), t } : x));
}
