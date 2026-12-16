'use strict';
/* Grading Studio: open a class's papers (a download from the school's system, a folder, scans), mark PDFs, score with a rubric, list grades in folder order,
   and export the marked files back into their student folders.
   Files live in memory only. Marks, scores and comments are kept in this browser's localStorage
   (per download), so the same download can be reopened later. Nothing is uploaded. */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Assignment types, for the Gradebook's term grades (src/book.js): key, full name, short name.
// In the order the gradebook shows them, left to right.
// BK_TYPES is kept as the teacher's own list of types (bkCats in src/book.js); BK_DEF is the usual three, as they start out.
const BK_TYPES = [['ic', 'In-class assessment', 'In-class'], ['sum', 'Summative assessment', 'Summative'], ['fm', 'Formative activity', 'Formative']];
const BK_DEF = BK_TYPES.map(x => x.slice());
let bkCatsSeen;
let libVer = 0;   // goes up each time the units and rosters are saved, so a screen that kept a copy knows it's out of date
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/* ---------------- pdf.js worker (inlined, works from file://) ---------------- */
const workerReady = (async () => {
  const el = $('#pdfWorkerSrc'), src = el.dataset.z ? fflate.strFromU8(fflate.inflateSync(unpack85(el.textContent))) : el.textContent;   // packed by the build (pack85)
  let url = null;
  try {
    url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const ok = await new Promise(res => {
      let w;
      try { w = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>postMessage(e.data)'], { type: 'text/javascript' }))); }
      catch { return res(false); }
      const t = setTimeout(() => { w.terminate(); res(false); }, 2500);
      w.onmessage = () => { clearTimeout(t); w.terminate(); res(true); };
      w.onerror = () => { clearTimeout(t); res(false); };
      w.postMessage(1);
    });
    if (ok) { pdfjsLib.GlobalWorkerOptions.workerSrc = url; return; }
  } catch {}
  const s = document.createElement('script');
  s.textContent = src;
  document.head.appendChild(s);
  pdfjsLib.GlobalWorkerOptions.workerSrc = url || 'about:blank';
})();

/* ---------------- small storage helpers ---------------- */
const store = {
  get(k, d) {
    // Only the absence of a record can start new work. Never let a failed
    // read of saved grades turn into a blank library or a stale full copy.
    if (k === 'gs.lib' || k === 'gs.tomb' || k.startsWith('gs.b.')) {
      const raw = localStorage.getItem(k);
      if (raw == null) return d;
      const v = JSON.parse(raw);
      if (!v || typeof v !== 'object' || Array.isArray(v) || (k === 'gs.lib' && !Array.isArray(v.classes))) throw new Error('Unreadable ' + k);
      return v;
    }
    try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

/* ---------------- light by default, with a switch ---------------- */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  for (const b of document.querySelectorAll('.themeBtn')) b.textContent = t === 'dark' ? 'Light mode' : 'Dark mode';
}
applyTheme(store.get('gs.theme', 'light'));
document.addEventListener('click', e => {
  if (!e.target.closest('.themeBtn')) return;
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  store.set('gs.theme', t); applyTheme(t);
});

/* ---------------- grading setup ---------------- */
// A grading scale for a 12-point rubric: the "usual" one offered in Rubric setup. Half points fall halfway between two rows.
const SCALE12 = { 12: 100, 11: 95, 10: 91, 9: 86, 8: 82, 7: 77, 6: 73, 5: 68, 4: 64, 3: 60 };
const RUBRIC_STEPS = [0, 1, 1.5, 2, 2.5, 3, 3.5, 4];   // the steps of a row scored 0 to 4 with half points: what every setup had before the row's scale was a choice
// A rubric row's scale: 0 to its top. su.top is the top of every row, su.tops[i] one row's own (rows of one rubric can differ),
// su.half === false means whole numbers only. A setup with none of them is 0 to 4 with half points, as it always was, so saved
// work reads exactly as before. Everything that needs a row's top, its steps or a rubric's total asks here.
const ROW_TOP = 4, ROW_TOP_MAX = 10;
const topOk = v => { v = Math.round(+v); return v >= 1 && v <= ROW_TOP_MAX ? v : 0; };
function rowTop(su, i) { su = su || setup; return (i != null && Array.isArray(su.tops) && topOk(su.tops[i])) || topOk(su.top) || ROW_TOP; }
const rowHalf = su => (su || setup).half !== false;
// The scores a row offers: 0, 1, then every half (when they're on) and whole number up to its top. There is no half below 1.
function rowSteps(su, i) { const top = rowTop(su, i), half = rowHalf(su), out = [0, 1]; for (let k = 1; k < top; k++) { if (half) out.push(k + .5); out.push(k + 1); } return out; }
function rowsMax(su) { su = su || setup; return (su.criteria || []).reduce((a, _, i) => a + rowTop(su, i), 0); }
function setupMax(su) { su = su || setup; return su.mode === 'rubric' ? rowsMax(su) : +su.outOf || 0; }
// The whole scores of a row, highest first: what a teacher can write a meaning for.
const rowLevels = (su, i) => { const out = []; for (let v = rowTop(su, i); v >= 0; v--) out.push(v); return out; };
// Every row's top when they are all the same, else null (rows with their own tops).
function rowsTop(su) { su = su || setup; const n = (su.criteria || []).length, t = rowTop(su, 0); for (let i = 1; i < n; i++) if (rowTop(su, i) !== t) return null; return t; }
// "0 to 4, half points too", for the words that describe a rubric.
const rowsSay = su => { const t = rowsTop(su); return (t ? '0 to ' + t : 'each row on its own scale') + (rowHalf(su) ? ', half points too' : ''); };
// Only the keys that say something: a setup that is 0 to 4 with halves carries none, so it is stored as it always was.
function rowScaleOf(su) { const o = {}; if (su && topOk(su.top) && topOk(su.top) !== ROW_TOP) o.top = topOk(su.top); if (su && Array.isArray(su.tops) && su.tops.some(topOk)) o.tops = su.tops.map(v => topOk(v) || null); if (su && su.half === false) o.half = false; return o; }
const SCALE_FIVES = { 12: 100, 11: 95, 10: 90, 9: 85, 8: 80, 7: 75, 6: 70, 5: 65, 4: 60, 3: 55, 2: 50, 1: 45, 0: 40 };
// What a new assignment starts with. In a browser from before the welcome it is this, as it always was; a teacher who has said how
// they grade (the welcome, or Settings) gets their own instead: gradeDefaultApply, in library.js, once their answer has been read.
const DEFAULT_SETUP = { mode: 'rubric', criteria: ['Criterion 1', 'Criterion 2', 'Criterion 3'], outOf: 10, scale: SCALE12 };
// A saved setup laid over the teacher's usual one. A setup saved before the row scale was a choice carries no top, and that means
// 0 to 4 with half points whatever the teacher's usual scale is now, so the usual one never leaks into it.
function setupOver(su) { const out = { ...DEFAULT_SETUP, ...(su || {}) }; if (su && (su.criteria || su.mode)) for (const k of ['top', 'tops', 'half']) if (!(k in su)) delete out[k]; return out; }
let setup = setupOver(store.get('gs.setup', null));

function maxPoints() { return setupMax(setup); }
// Uses the grading scale when its top score matches the total possible; half points fall between two rows.
// Percents are whole numbers, with halves rounded up (10.5 between 95 and 90 is 92.5, so 93%), the way a teacher rounds by hand.
const roundPct = v => Math.max(0, Math.round(v + 1e-9));
// The points a percent comes to on a scale: the half point whose percent is nearest, the lower on a tie; above the scale's top, by plain share.
// A percent she typed stays the score (grade.pk); this is only what it shows as in points.
function pointsWith(pct, max, sc) {
  if (pct == null || pct === '' || isNaN(pct) || !max) return null;
  pct = +pct; if (pct >= (percentWith(max, max, sc) || 100)) return Math.round(pct * max / 50) / 2;
  let best = 0; for (let t = 0.5; t <= max; t += 0.5) if (Math.abs(percentWith(t, max, sc) - pct) < Math.abs(percentWith(best, max, sc) - pct)) best = t;
  return best;
}
const pointsFor = pct => pointsWith(pct, maxPoints(), setup.scale);
function percentFor(total) { return ibSetup() ? null : percentWith(total, maxPoints(), setup.scale); }   // levels on MYP criteria are never a percent (ib.js)
function percentWith(total, max, sc) {
  if (total == null || total === '' || isNaN(total)) return null;
  if (!max) return null;
  const keys = sc ? Object.keys(sc).map(Number).filter(k => sc[k] !== '' && sc[k] != null && !isNaN(+sc[k])).sort((a, b) => a - b) : [];
  if (keys.length >= 2 && keys[keys.length - 1] === max) {
    const val = k => +sc[k];
    if (total >= max) return val(max);
    let v;
    if (total <= keys[0]) v = val(keys[0]) - (keys[0] - total) * (val(keys[1]) - val(keys[0])) / (keys[1] - keys[0]);
    else {
      let i = 0; while (keys[i + 1] < total) i++;
      const lo = keys[i], hi = keys[i + 1];
      v = total === lo ? val(lo) : val(lo) + (val(hi) - val(lo)) * (total - lo) / (hi - lo);
    }
    return roundPct(v);
  }
  return roundPct(total / max * 100);
}
function gradeOf(st) {
  if (noScore(st)) return { total: null, pct: null, done: true, status: st.grade.status };   // missing or excused: settled, with no number
  const g0 = tryGrade(st), g = withTries(g0, st.grade.tries, g0.outOf != null ? g0.outOf : maxPoints(), !!g0.done && !g0.partial && g0.total != null), r = st.grade.status === 'late' ? { ...g, status: 'late' } : g;
  return st.grade.outAvg ? { ...r, out: true } : r;   // left out of the average: the score stays and copies, it just isn't counted
}
// The score of the try in hand, on its own: what the sliders and the points box show. gradeOf is what counts once earlier tries are weighed in.
function tryGrade(st) { const g0 = scoreOf(st); return addXc(g0, st.grade.xc, g0.outOf != null ? g0.outOf : maxPoints(), st.grade.xcU, st.grade.mc, st.grade.mcU); }
/* Retakes. grade.tries holds the earlier tries, oldest first, each frozen as it stood when the next one began:
   { t, total, max, pct, late, files: [paths on the paper then], and the rubric rows, points, comment… it had, so taking the retake off puts them back }.
   The score fields of the grade itself are the newest try. Which one counts is the teacher's own rule, for every class (lib.book.retake):
   'high' the best percent (the default), 'last' the newest try that has a full score, 'avg' the average of the tries.
   A try counts once it has a full score; until then the earlier ones stand, and the paper still shows as waiting for a score. */
const RETAKE_RULES = [['high', 'Highest', 'The best try counts'], ['last', 'Latest', 'The newest try counts, even if it is lower'], ['avg', 'Average', 'The average of the tries counts']];
function retakeRule() { const r = typeof lib !== 'undefined' && lib && lib.book && lib.book.retake; return r === 'last' || r === 'avg' ? r : 'high'; }
function withTries(r, tries, max, full) {
  const was = (tries || []).filter(t => t && t.pct != null);
  if (!was.length) return r;
  const now = full ? { total: r.total, max, pct: r.pct, now: true } : null, all = now ? was.concat(now) : was, rule = retakeRule();
  let c;
  if (rule === 'last') c = all[all.length - 1];
  else if (rule === 'avg' && all.length > 1) {
    const same = all.every(t => t.total != null && t.max === all[0].max);
    c = { pct: roundPct(all.reduce((a, t) => a + t.pct, 0) / all.length), max: same ? all[0].max : max, total: same ? Math.round(all.reduce((a, t) => a + t.total, 0) / all.length * 100) / 100 : null };
    if (c.total == null && max) c.total = Math.round(c.pct * max) / 100;
  } else c = all.reduce((a, t) => t.pct >= a.pct ? t : a);
  const out = { ...r, total: c.total, pct: c.pct, tries: was, tryNow: now, tryRule: rule, tryOwn: { total: r.total, pct: r.pct } };
  if (c !== now) { for (const k of ['xc', 'xcU', 'mc', 'mcU', 'base', 'bpct', 'paper', 'outOf']) delete out[k]; if (c.max != null && c.max !== max) out.outOf = c.max; }
  if (!now) { out.done = false; out.wait = true; delete out.partial; }   // the retake has no full score yet: the earlier tries stand
  return out;
}
// Extra credit on one paper (grade.xc, in the assignment's own points) goes on top of the score. The score itself is still read on
// the assignment's scale exactly as before; then each extra point adds its share of the total as percentage points. So 12/15 read as
// 85% on a school's scale, plus 1 extra point, is 85 + 6.67 = 92% (13/15 on the paper). A score can go above 100% this way.
// unit 'pct' (grade.xcU): the extra credit is percentage points on the paper's percent instead, and the total grows by that share of the points.
// Minus credit (grade.mc, grade.mcU) is the same thing the other way: a little taken off the score, in points or percentage points.
// Neither one changes how the score itself is read; the total and the percent never go below 0.
function addXc(r, xc, max, unit, mc, mcUnit) {
  xc = +xc > 0 ? +xc : 0; mc = +mc > 0 ? +mc : 0;
  if ((!xc && !mc) || r.total == null) return r;
  const pts = (n, u) => u === 'pct' ? (max ? Math.round(n * max) / 100 : 0) : n, pp = (n, u) => u === 'pct' ? n : max ? n / max * 100 : 0;
  const out = { ...r, total: Math.max(0, r.total + pts(xc, unit) - pts(mc, mcUnit)), base: r.total, bpct: r.pct, pct: r.pct == null ? r.pct : Math.max(0, roundPct(r.pct + pp(xc, unit) - pp(mc, mcUnit))) };
  if (xc) { out.xc = xc; if (unit === 'pct') out.xcU = 'pct'; }
  if (mc) { out.mc = mc; if (mcUnit === 'pct') out.mcU = 'pct'; }
  return out;
}
// Extra credit said on its own: the percent it adds, or in its own unit when that rounds to nothing, there is no percent, or minus
// credit is on the same paper. Minus credit the same way.
const xcSay = g => !g.mc && g.bpct != null && g.pct != null && g.pct - g.bpct > 0 ? fmtNum(g.pct - g.bpct) + '%' : fmtNum(g.xc) + (g.xcU === 'pct' ? '%' : '');
const mcSay = g => !g.xc && g.bpct != null && g.pct != null && g.bpct - g.pct > 0 ? fmtNum(g.bpct - g.pct) + '%' : fmtNum(g.mc) + (g.mcU === 'pct' ? '%' : '');
// What follows the score on a stamp or a grade row: " + 5% extra credit", " − 1 minus credit", or both.
const creditSay = g => (g.xc ? ' + ' + xcSay(g) + ' extra credit' : '') + (g.mc ? ' \u2212 ' + mcSay(g) + ' minus credit' : '');
function scoreOf(st) {
  const own = ownGrade(st);
  if (own.total != null) return own;
  const ty = st.grade.sheet;   // typed on the Grade sheet from the picture, for handwritten grades
  if (ty !== '' && ty != null && !isNaN(+ty)) return { total: +ty, pct: percentFor(+ty), done: true, paper: true };
  if (!st.found || !st.found.found) return own;
  const fd = st.found;   // a grade typed on the paper (Grade sheet), used until she scores it here
  const off = fd.outOf != null && fd.outOf !== maxPoints();   // a confirmed 10/15 is out of 15, and says so wherever it shows
  const pct = fd.pct != null ? fd.pct : off ? percentWith(fd.score, fd.outOf, setup.scale) : percentFor(fd.score);
  return off ? { total: fd.score, pct, done: true, paper: true, outOf: fd.outOf } : { total: fd.score, pct, done: true, paper: true };
}
function ownGrade(st) {
  const g = st.grade;
  if (g.pk != null && g.pk !== '' && !ibSetup()) return { total: pointsFor(g.pk), pct: +g.pk, done: true, pk: true };   // a percent she typed: it stays the score, whatever the rows say
  if (setup.mode === 'rubric') {
    const sc = setup.criteria.map((_, i) => g.rubric[i]);
    if (sc.every(v => v == null)) return { total: null, pct: null, done: false };
    const total = sc.reduce((a, v) => a + (v || 0), 0);
    return sc.every(v => v != null) ? { total, pct: percentFor(total), done: true } : { total, pct: percentFor(total), done: false, partial: true };
  }
  const t = g.points === '' || g.points == null ? null : +g.points;
  if (t != null && !isNaN(t) && wordPart(st, t)) return { total: t, pct: percentFor(t), done: false, partial: true };
  if (t != null && !isNaN(t) && quizPart(st)) return { total: t, pct: percentFor(t), done: false, partial: true };   // Quick mark with questions still to mark   // from a Word rubric that isn't fully highlighted
  return { total: t, pct: t == null || isNaN(t) ? null : percentFor(t), done: t != null && !isNaN(t) };
}
const fmtNum = n => n == null ? '' : (Math.round(n * 100) / 100).toString();
const fmtPct = p => p == null ? '' : fmtNum(p) + '%';

/* ---------------- state ---------------- */
let batch = null;        // { id, name, students:[...] }
let cur = 0;             // index of the open student
let tool = 'pen';
let once = null, onceEl = null;   // a tool picked from the right-click for one go: { k, prev } (src/stamps.js)
const COLORS = { red: '#D7263D', blue: '#1F5FD1', green: '#1E8A4C', purple: '#7B3FC4', black: '#1B1F27' };
// Every check mark shows in one check color (green unless the teacher picks another), whatever ink is picked, on screen
// and in every export. Checks saved before keep their stored color; they draw in the check color too.
let checkInk = COLORS[store.get('gs.checkInk', 'green')] ? store.get('gs.checkInk', 'green') : 'green';
let CHECK_INK = COLORS[checkInk];
function setCheckInk(k) { if (!COLORS[k]) return; checkInk = k; CHECK_INK = COLORS[k]; store.set('gs.checkInk', k); }
// Points written on a paper ("1/2" in Quick mark, the total, a score stamp). By default they are in the pen's ink, as they always were.
// A teacher can pick one color for them, or 'credit': full points in the ✓ color, none in the ✗ color, part in amber.
// The amber is darker than a yellow so it reads on white paper and in print (4.7 to 1 on white, between the red and the green).
const PTS_AMBER = '#A86400';
// A quiz answer note (quiz.js) is a comment in gold, drawn a shade darker (#8A6500), which reads on white paper and in black-and-white print.
const QZ_GOLD = '#C08C00';
// Comments and typed text boxes add yellow ("think about this") after red. A comment draws its box and line a shade darker
// (#966300, 5 to 1 on white); a text box draws its words in the color itself, so it takes the darker points amber. The pen,
// check and points colors stay as COLORS.
const NOTE_COLORS = { red: COLORS.red, yellow: '#D08A00', blue: COLORS.blue, green: COLORS.green, purple: COLORS.purple, black: COLORS.black };
const TEXT_COLORS = { ...NOTE_COLORS, yellow: PTS_AMBER };
let ptsInk = (k => k === 'credit' || COLORS[k] ? k : '')(store.get('gs.ptsInk', ''));
function setPtsInk(k) { ptsInk = k === 'credit' || COLORS[k] ? k : ''; if (ptsInk) store.set('gs.ptsInk', ptsInk); else store.del('gs.ptsInk'); }
// The color of v points out of top.
function ptsColor(v, top) {
  if (ptsInk === 'credit' && v != null && top != null) return +v <= 0 ? COLORS[inkColor] || COLORS.red : +v >= +top ? CHECK_INK : PTS_AMBER;
  return COLORS[ptsInk] || COLORS[inkColor] || COLORS.red;
}
// A total or a score stamp (and a criterion stamp) is a grade, so it is red unless the teacher picks a points color. It never
// follows the pen, which is also the color of new comments: a purple comment pen must not turn every grade purple. With
// 'credit' it stays red too, since a sum isn't one answer. Drawn in this color whatever color was stored (src/stamps.js drawStamp).
const totalInk = () => COLORS[ptsInk] || COLORS.red;
const HL = { yellow: '#FFE45C', green: '#B4F0A8', pink: '#FFB8D6', blue: '#B0E0FF' };
let inkColor = store.get('gs.ink', 'red'), hlColor = store.get('gs.hl', 'yellow'), penW = store.get('gs.penW', 2);
const DISP0 = { ui: 1, tsize: 14, fit: 'width', dfs: 15, dlh: 1.45, trim: true };
let disp = { ...DISP0, ...store.get('gs.disp', {}) };   // Display panel: app text size, new text box size, paper fit, Word doc text
let zoom = store.get('gs.zoom', 1);
let undoStack = [];
let selected = null;     // { page, mark }
let bank = store.get('gs.bank', []);   // the teacher's saved comments (their own words, no student data)

