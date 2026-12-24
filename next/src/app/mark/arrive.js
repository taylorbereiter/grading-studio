// Which student each paper belongs to, worked out from the folders and file names it came in with, so a teacher can hand over
// whatever the school's system or a colleague gave them: a folder per student, loose files with the name in each, either of those
// inside one or two more folders ("Narrative essay/Submitted files/Aria Testwell/essay.docx"), or a whole class's folder holding
// several assignments. Pure: names and paths in, a plan out. mark/open.js bringIn asks for the plan before anything is kept, and
// mark/arrive-box.jsx shows the teacher only what it could not settle.
import { nameWords, nameFold, SORT_STOP } from '../../engines/ganon.js';

const HAN = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const stem = s => s.replace(/\.[A-Za-z0-9]{1,7}$/, '');
const tight = s => nameFold(s).normalize('NFKC').replace(/[\s,.·・()_-]+/g, '');

// A roster name in the forms a folder or a file may carry it: every word of it, a part in brackets by itself (a preferred or a
// Chinese name), its Latin and its other letters apart, and, for systems that run a name together, the words joined either way round.
// info: what the teacher keeps about them (class.info): a student number, and other spellings she linked.
export function person(name, info) {
  const parts = [name, ...((info && info.other) || []), ...[...String(name).matchAll(/[(（]([^)）]+)[)）]/g)].map(m => m[1]), String(name).replace(/[(（][^)）]*[)）]/g, ' ')];
  const forms = [], joined = new Set(), whole = new Set();
  const add = w => { if (w.length && !forms.some(f => f.length === w.length && f.every(x => w.includes(x)))) forms.push(w); };
  for (const p of parts) {
    const w = nameWords(p), latin = w.filter(x => !HAN.test(x)), own = w.filter(x => HAN.test(x));
    add(w); if (latin.length && own.length) { add(latin); }
    if (own.length && own.join('').length >= 2) whole.add(own.join(''));
    if (latin.length >= 2 && latin.length <= 5) for (const j of [latin.join(''), latin.slice(1).concat(latin[0]).join(''), [latin[latin.length - 1]].concat(latin.slice(0, -1)).join('')]) joined.add(j);
  }
  const id = String((info && info.id) || '').replace(/\D/g, '');
  return { name, forms, joined, whole, ids: id.length >= 4 ? [id] : [] };
}

// How well one folder or file name says a person: 150 an ID, 100 and up the whole name, 50 and up two words of it, 1 one word, 0 no.
function says(text, w, run, p) {
  if (p.ids.some(id => w.has(id))) return 150;
  let best = 0;
  for (const f of p.forms) {
    const hit = f.filter(x => w.has(x) && (x.length > 1 || HAN.test(x))).length, need = f.filter(x => x.length > 1 || HAN.test(x)).length;
    if (!hit) continue;
    best = Math.max(best, hit === need && hit >= 2 ? 100 + hit : hit >= 2 ? 50 + hit : need === 1 && w.size === 1 ? 100 : 1);
  }
  for (const x of p.whole) if (run.includes(x)) best = Math.max(best, 100 + x.length);
  for (const x of w) if (p.joined.has(x.replace(/\d+$/, ''))) best = Math.max(best, 102);
  return best;
}
// The one person a folder or file name says: { i, sure }. Nobody, or two people as likely as each other: i is -1, and who has the two.
export function whoIs(text, people) {
  const words = nameWords(stem(text)), w = new Set(words.filter(x => !SORT_STOP.has(x))), run = tight(stem(text));
  if (!w.size && !run) return { i: -1, sure: false, score: 0, who: [] };
  let score = 0, who = [];
  people.forEach((p, i) => { const s = says(text, w, run, p); if (s > score) { score = s; who = [i]; } else if (s && s === score) who.push(i); });
  return { i: who.length === 1 ? who[0] : -1, sure: who.length === 1 && score >= 50, score, who };
}

// Folders that hold everyone's work and are not an assignment of their own: a system's "Submitted files" beside its "Working files".
const HANDED = /^(submitted( files| work)?|submissions?|turned in|handed in)$/i, WORKING = /^(working( files)?|drafts?|not submitted)$/i;
const VERSION = /^(version|attempt|submission|versión|versão|版本)\s*\d+$/i;

// paths: each file's path, folders separated by /. names: the class's roster. info: what is kept about each name (class.info).
// Returns { depth, groups, sets, asIs }:
//   groups  one per student folder (or per loose file): { label, files: [index], i, sure, who } with i the place in names, -1 when unknown
//   sets    the assignments found, when one folder holds several: [{ name, n, files: [index], handed }]; else []
//   asIs    the folders are the students already, just as they stand, or each loose file is named exactly as one student: nothing needs
//           to be put anywhere else, and the papers are known again as the same ones on her other device
// given: the teacher has already said whose each file is (mark/bringin.jsx MatchRoster), so the folder it is in is its student,
// whoever the file's own name says.
export function plan(paths, names, info, given) {
  const people = names.map(n => person(n, info && info[n])), memo = new Map();
  const who = s => { if (!memo.has(s)) memo.set(s, whoIs(s, people)); return memo.get(s); };
  const rows = paths.map((p, k) => { const c = p.split('/').filter(Boolean); return { k, dirs: c.slice(0, -1), file: c[c.length - 1] || '' }; });
  const by = new Map(names.map((n, i) => [safe(n).normalize('NFC'), i])), told = r => by.get(String(r.dirs[0]).normalize('NFC'));
  const set = !!given && rows.length > 0 && rows.every(r => told(r) != null);
  if (set) for (const r of rows) memo.set(r.dirs[0], { i: told(r), sure: true, score: 200, who: [told(r)] });
  // The level of folders that holds the students: the one that names the most of them. Loose files count as the level below all folders.
  const deep = Math.max(0, ...rows.map(r => r.dirs.length));
  let depth = set ? 0 : -1, most = set ? 1 : 0;
  for (let d = 0; d < deep && !set; d++) {
    const seen = new Set(); for (const r of rows) if (r.dirs[d] != null) { const m = who(r.dirs[d]); if (m.i >= 0) seen.add(m.i); }
    if (seen.size > most) { most = seen.size; depth = d; }
  }
  const loose = new Set(); if (!set) for (const r of rows) { const m = who(r.file); if (m.i >= 0) loose.add(m.i); }
  if (loose.size > most) { most = loose.size; depth = -1; }
  const byFile = depth < 0;
  if (!most) return { depth: -1, groups: [], sets: [], asIs: true, found: 0 };

  const groups = new Map();
  for (const r of rows) {
    const at = byFile ? null : r.dirs[depth];
    let m = at != null ? who(at) : who(r.file), label = at;
    // Not at that level, or a folder nobody on the roster answers to: the file's own name, then any other folder on the way to it.
    if (m.i < 0) for (const x of [r.file, ...r.dirs.slice().reverse()]) { const y = who(x); if (y.i >= 0 && (y.sure || at == null)) { m = y; if (at == null) label = x; break; } }
    if (label == null) label = byFile || !r.dirs.length ? r.file : at || r.file;
    const key = m.i >= 0 && m.sure ? 'n' + m.i : 'x' + (at != null ? r.dirs.slice(0, depth + 1).join('/') : r.dirs.concat(r.file).join('/'));
    if (!groups.has(key)) groups.set(key, { label: at != null ? at : stem(label), files: [], i: m.i, sure: m.i >= 0 && m.sure, who: m.i >= 0 ? [] : m.who || [], folder: at != null });
    groups.get(key).files.push(r.k);
  }
  const list = [...groups.values()];

  // One folder holding several assignments: the folder above the students (Essay 1/Aria, Essay 2/Aria) or just under them
  // (Aria/Essay 1, Aria/Essay 2), when the same students are in more than one of them.
  let sets = [];
  const setsAt = nameOf => {
    const by = new Map(), of = new Map(); list.forEach(g => { if (g.sure) g.files.forEach(k => of.set(k, g.i)); });
    for (const r of rows) { if (!of.has(r.k)) continue; const n = nameOf(r); if (n == null || VERSION.test(n)) continue; if (!by.has(n)) by.set(n, { name: n, files: [], who: new Set() }); by.get(n).files.push(r.k); by.get(n).who.add(of.get(r.k)); }
    const l = [...by.values()]; if (l.length < 2) return [];
    const count = new Map(); for (const s of l) for (const i of s.who) count.set(i, (count.get(i) || 0) + 1);
    const twice = [...count.values()].filter(n => n > 1).length;
    return twice >= 2 && twice * 2 >= count.size ? l.filter(s => s.who.size > 1).map(s => ({ name: s.name, n: s.who.size, files: s.files, handed: HANDED.test(s.name) ? 1 : WORKING.test(s.name) ? -1 : 0 })) : [];
  };
  if (!byFile || deep) {
    if (depth > 0) sets = setsAt(r => r.dirs[depth - 1]);
    else if (byFile) sets = setsAt(r => r.dirs[r.dirs.length - 1]);
    if (sets.length < 2 && !byFile) sets = setsAt(r => r.dirs[depth + 1]);
    if (sets.length < 2) sets = [];
  }
  const asIs = (!byFile && depth === 0 && !sets.length && rows.every(r => r.dirs.length) && list.every(g => g.sure) && new Set(rows.map(r => r.dirs[0])).size === list.length)
    || (byFile && !deep && list.every(g => g.sure && g.files.length === 1 && stem(rows[g.files[0]].file).normalize('NFC') === String(names[g.i]).normalize('NFC')));
  return { depth, groups: list, sets, asIs, found: new Set(list.filter(g => g.sure).map(g => g.i)).size };
}

// Which of the assignments in the folder is the one being marked: by its name, else the handed-in side of a system's two folders.
export function likelySet(sets, title) {
  const h = sets.filter(s => s.handed > 0); if (h.length === 1 && sets.every(s => s.handed)) return sets.indexOf(h[0]);
  const w = new Set(nameWords(title || '')); let best = -1, score = 0, tie = false;
  sets.forEach((s, k) => { const x = nameWords(s.name), hit = x.filter(y => w.has(y)).length, sc = hit ? hit / Math.max(x.length, w.size) : 0; if (sc > score) { score = sc; best = k; tie = false; } else if (sc && sc === score) tie = true; });
  return tie ? -1 : best;
}

// The class the papers are from, when nobody said: the one roster that knows at least half of them (and two or more), and knows more
// of them than any other.
export function likelyClass(paths, classes) {
  let best = null, n = 0, tie = false;
  for (const c of classes) {
    if (!c.names || !c.names.length) continue;
    const p = plan(paths, c.names, c.info); if (p.found > n) { n = p.found; best = { c, p }; tie = false; } else if (p.found && p.found === n) tie = true;
  }
  return best && !tie && n >= 2 && n * 2 >= best.p.groups.length ? best.c : null;
}

// a name as a folder can hold it
export const safe = n => String(n).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Student';
// The papers under their students: entries [{ path, … }] in, the same entries with each path "Student/what was under their folder".
// to: for each group, the student's name, or null to leave it out. only: the files of the assignment picked (a Set), or null for all.
export function place(entries, p, to, only) {
  const used = new Set(), out = [];
  p.groups.forEach((g, gi) => {
    const name = to[gi]; if (!name) return;
    for (const k of g.files) {
      if (only && !only.has(k)) continue;
      const e = entries[k], c = e.path.split('/').filter(Boolean);
      const rest = p.depth >= 0 && c.length > p.depth + 1 ? c.slice(p.depth + 1) : [c[c.length - 1]];
      const base = safe(name) + '/' + rest.join('/'); let path = base, n = 2;
      while (used.has(path.toLowerCase())) path = base.replace(/(\.[^./]+)?$/, ' (' + n++ + ')$1');
      used.add(path.toLowerCase()); out.push({ ...e, path });
    }
  });
  return out;
}
