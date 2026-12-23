// Marking on the new screen: the current app's own marking code (engines/gmark.js, lifted from src/app/paper.js bindPage,
// src/marking.js, src/stamps.js) does the work on page objects of today's shape. This file hands it what belongs to the screen:
// how to show a change (the toolbar, the list), how to say something (a toast), how to type a text box or a comment
// (mark/editors.js), and where a save goes. The lifted saveNow builds the same record the current app builds and hands it to
// writeWork, which saves it through students/write.js saveWork: the only way the new app writes a download's work.
import { saveFailed, saveWorked, guardExit } from '../saving/trouble.js';
import { displayScale, releaseCanvas } from './canvas.js';
import * as K from '../../engines/gmark.js';
import { use, state, COLORS, HL, setCheckInk, rowSteps, rowTop, roundPct, pointsFor, gradeOf, noScore, totalInk } from '../../engines/gcore.js';
import { bboxOf, stampBox, drawStamp, rotOf } from '../../engines/gpaint.js';
import { shownName } from '../../engines/ganon.js';
import { prefs } from '../../students/prefs.js';
import { PARTS } from '../router.js';
import { editText, openNote } from './editors.js';
import * as undoList from '../../services/undo.js';
import { t } from '../../i18n/t.js';
import { toast as uiToast } from '../../ui/index.js';
import './lines.js';
import '../engine-lines.js';   // the engines' own words (feedback page, typed notes' bar, Quick mark) in the language

let saveT = null, saveSeq = 0, listeners = new Set(), saveState = 'saved';
const tell = () => listeners.forEach(f => f());
// The screen listens for "something changed": it redraws the toolbar, the list and the save label from state.
export const onMarking = f => { listeners.add(f); return () => listeners.delete(f); };
export const saveLabel = () => saveState;

// The tool, colours and widths she chose last time (the current app's own keys).
export function loadTools() {
  const o = {};
  const ink = prefs.get('gs.ink', null), hl = prefs.get('gs.hl', null), w = prefs.get('gs.penW', null), chk = prefs.get('gs.checkInk', null), disp = prefs.get('gs.disp', null);
  if (ink) o.inkColor = ink; if (hl) o.hlColor = hl; if (w) o.penW = +w; if (chk) o.checkInk = chk;
  const pts = prefs.get('gs.ptsInk', ''); o.ptsInk = pts === 'credit' || COLORS[pts] ? pts : '';   // how points are written (Settings > Marking)
  o.disp = { tsize: 14, ...(state().disp || {}), ...(disp || {}) };
  use(o);
  const { checkInk } = state();
  if (checkInk) setCheckInk(checkInk);
}
export function chooseTool(t) { K.commitEditors(); stampOn = false; const s = state(); if (s.once) use({ once: null }); use({ tool: t }); if (t !== 'select') { use({ selected: null }); K.redrawAll(); } tell(); }
// A colour goes to the mark that is picked, and to that mark only; the ink for what is drawn next stays as it was. With nothing picked it is
// the ink. A sticker has its own colours, and every check follows the one check colour.
const tints = m => m.t !== 'check' && !(m.t === 'stamp' && K.isSticker(m.k));
export const tinted = () => { const s = state(), x = s.selected; return x && (s.tool === 'select' || !x.fresh) && tints(x.mark) ? x : null; };
export const tintsOf = m => (m.t === 'hl' ? HL : COLORS);
export const tintOf = m => Object.keys(tintsOf(m)).find(k => tintsOf(m)[k] === m.color);
export function recolor({ page, mark }, k) {
  const c = tintsOf(mark)[k];
  if (mark.color !== c && page.marks().includes(mark)) { K.snap(page); mark.color = c; K.changed(page); }
  tell();
}
export function chooseInk(k) { const x = tinted(); if (x) return recolor(x, k); use({ inkColor: k }); prefs.set('gs.ink', k); tell(); }
export function chooseHl(k) { use({ hlColor: k }); prefs.set('gs.hl', k); tell(); }
export function chooseWidth(w) { use({ penW: w }); prefs.set('gs.penW', w); tell(); }
export function chooseCheck(k) { setCheckInk(k); prefs.set('gs.checkInk', k); K.redrawAll(); tell(); }
export const commit = () => K.commitEditors();

// Undo: the app has one list (services/undo.js), taken back by Ctrl/Cmd+Z, the toast and the toolbar. The lifted code keeps its
// own steps (which marks, score or setting to put back, as the current app's paper.js does); each step it pushes gets one entry in
// the app's list whose undo and redo run the lifted undo and redo, so the two lists move together.
let stepping = false;
const entries = [];
// a setting may not show where it is, so its step is named for what comes back (src/app/paper.js swapStep: "Undone: lighting")
const WHAT = { lighting: 'mark.l_title', setup: 'mark.su_title', 'marked as returned': 'mark.r_marked', 'marked as not returned': 'mark.r_unmarked', 'typed notes': 'mark.tn_title', 'rescan flag': 'mark.rs_title', 'video turn': 'mark.v_turn', clips: 'mark.cl_menu', comment: 'mark.t_note' };
// a page turned (mark/change.js turnPages takes its step with the page's turn in it)
const turned = u => u.rot !== undefined && rotOf(u.file, u.idx) !== u.rot;
const LABEL = u => (WHAT[u.what] ? t(WHAT[u.what]) : turned(u) ? t('mark.v_turn') : u.grade ? t('mark.step_score') : u.file || u.group ? t('mark.step_marks') : t('mark.step_change'));
function steps() {
  const a = [];
  const own = (fn) => () => { stepping = true; try { fn(); } finally { stepping = false; } tell(); };
  a.push = function (...us) {
    const n = Array.prototype.push.apply(this, us);
    if (!stepping) for (const u of us) {
      const label = LABEL(u), e = undoList.record({ label, redo: own(K.redo) });
      // taken back on another student's paper, the screen goes there, so the line says whose it was (as the list shows the name now)
      e.undo = own(() => { const i = whose(u), far = i >= 0 && i !== state().cur; e.far = far; e.ms = far ? 5000 : 2000; e.label = far ? label + ' (' + shownName(state().batch.students[i], i) + ')' : label; K.undo(); });
      entries.push(e);
    }
    return n;
  };
  a.pop = function () {
    const u = Array.prototype.pop.call(this);
    if (!stepping && u) { const e = entries.pop(); if (e) undoList.drop(e); }   // a text box closed empty takes its step back out
    return u;
  };
  return a;
}
const whose = u => (u.group ? whose(u.group[0]) : state().batch.students.findIndex(s => s === u.grade || (u.file && s.files.includes(u.file))));
// The toolbar's Undo says something only when it changed another student's paper; Ctrl Z always does (shell.jsx).
// A box still being typed in is finished first, so its own step is the one taken back and the two lists stay in step.
export const undo = () => { K.commitEditors(); const e = undoList.undo(); if (e && e.far) uiToast(t('undo.undone', { what: e.label }), { tag: 'undo', ms: e.ms }); };
// This screen's entries in the app's list, in the order they were made (mark/change.js impForget takes some out with their steps).
export const ownSteps = () => entries;
export const redo = () => { K.commitEditors(); return undoList.redo(); };
export const deleteSelected = () => { K.deleteSelected(); tell(); };

// The right-click menu (src/stamps.js openStampMenu): which page and spot it is for, while it is open. The menu is drawn by the
// tools part (screens/mark-tools.jsx); what each line does is the current app's own code.
let menu = null;
export const menuAt = () => menu;
export function closeMenu() { if (menu) { menu = null; tell(); } }
function openMenu(pg, x, y, cx, cy) {
  const lk = (pg && pg.links || []).find(l => x >= l.x - 2 && x <= l.x + l.w + 2 && y >= l.y - 2 && y <= l.y + l.h + 2) || null;
  const on = (h => (h && !h.ro ? h : null))(K.hitMark(pg, x, y, 3)), p = tinted(), b = p && p.page === pg && bboxOf(p.mark, pg.W);
  // the mark its colours are for: the one under the pointer, or the picked one when the click is inside it (the middle of a circle)
  const tint = on ? tints(on) && { page: pg, mark: on } : b && x >= b.x - 3 && x <= b.x + b.w + 3 && y >= b.y - 3 && y <= b.y + b.h + 3 && p;
  menu = { pg, x, y, cx, cy, word: K.wordUnder(pg, x, y), on, tint, link: lk };
  tell();
}
// The menu's highlight colours (hl) and inks: a mark's own when the menu is for one of that kind, else what is drawn next.
export const menuTint = hl => { const x = menu && menu.tint; return x && (x.mark.t === 'hl') === hl ? x : null; };
export function menuInk(k, hl) {
  const x = menuTint(hl); if (x) return recolor(x, k);
  if (hl) return chooseHl(k);
  use({ inkColor: k }); prefs.set('gs.ink', k); tell();
}
export function menuDo(act, k) {
  const m0 = menu; if (!m0) return; menu = null;
  const { pg, x, y, on, word, link } = m0, s = state(), pick = m => use({ selected: { page: pg, mark: m, fresh: true } });
  if (act === 'openLink' && link) { const w = window.open(link.url, '_blank', 'noopener,noreferrer'); if (w) w.opener = null; tell(); return; }
  if (act === 'copyLink' && link) { PARTS.pdflinks().then(m => m.copyLink(link.url)).catch(e => console.error(e)); tell(); return; }
  if (act === 'stamp') { pick(K.placeStamp(pg, k, x, y)); K.redrawAll(); }
  else if (act === 'check') { const m = { t: 'check', color: s.CHECK_INK, x: K.r1(x), y: K.r1(y), size: K.newCheckSize() }; K.snap(pg); pg.marks().push(m); pick(m); K.changed(pg); K.redrawAll(); }
  else if (act === 'note') openNote(pg, { t: 'note', color: COLORS[s.inkColor], ax: K.r1(x), ay: K.r1(y), text: '' }, true);
  else if (act === 'del') { const a = pg.marks(), i = a.indexOf(on); if (i >= 0) { K.snap(pg); a.splice(i, 1); if (s.selected && s.selected.mark === on) use({ selected: null }); K.changed(pg); K.redrawAll(); } }
  else if (act === 'edit') { if (on.t === 'text') editText(pg, on); else openNote(pg, on); }
  else if (act === 'circleWord') { pick(K.circleWord(pg, word)); K.redrawAll(); }
  else if (act === 'hlWord') { K.highlightWord(pg, word, x); K.redrawAll(); }
  else if (act === 'text') K.textBoxHere(pg, x, y);
  else if (act === 'oval' || act === 'hl' || act === 'pen') startOnce(act);
  tell();
}
// Scoring, as the current app's score panel does it (src/app/panels.js): each change is one undo step (gradeSnap), stamped with when
// it changed (scoreTouched / touchGrade), and saved. The row the number keys score next starts on the first row with no score.
let rowOn = -1, rowOf = null, rowKeyed = -1, keyedAt = 0, ptsVisit = null, ptsWas = null, slideFor = null;
const open = () => { const s = state(); return s.batch && s.batch.students[s.cur]; };
export function rowInHand() {
  const st = open(), s = state(); if (!st) return -1;
  if (rowOf !== st) { rowOf = st; rowKeyed = slideFor = -1; rowOn = s.setup.mode === 'rubric' ? s.setup.criteria.findIndex((_, i) => st.grade.rubric[i] == null) : -1; }
  return rowOn;
}
export function pickRow(i) { rowInHand(); rowOn = i; rowKeyed = -1; tell(); }
export function setRow(i, v, { toggle = true, slide } = {}) {
  const st = open(); if (!st) return;
  rowInHand(); const u = state().undoStack;
  // a slider dragged (or moved by its arrow keys in one visit) is one step, however many scores it passes over (src/app/panels.js slideTo);
  // any other step in between, or another student, starts a new one
  if (!slide || slideFor !== u[u.length - 1]) K.gradeSnap(st);
  slideFor = slide && u[u.length - 1];
  st.grade.rubric[i] = toggle && st.grade.rubric[i] === v ? null : v;
  K.scoreTouched(st, i); rowOn = i; rowKeyed = -1;
  saveSoon(); tell();
}
export function setPoints(raw, box) {
  const st = open(); if (!st) return true;
  let v = String(raw).normalize('NFKC').trim().replace(',', '.');
  const m = v.match(/^(\d+(?:\.\d+)?)\s*%$/), of = v.match(/^(.+?)\s*\/\s*([\d.]+)$/);   // "73%" is a percent that stays the score; a plain number is points
  if (of && +of[2] === +state().setup.outOf) v = of[1];   // "7/12" on a paper out of 12 is 7
  // anything else (or half typed) can't be scored: the score she had before this visit to the box stays
  const ok = !v || !!m || /^-?(\d+\.?\d*|\.\d+)$/.test(v), g = st.grade, begun = ptsVisit === box;
  if (!ok && !begun) return false;
  if (!begun) { ptsWas = { pk: g.pk, points: g.points }; K.gradeSnap(st); ptsVisit = box; }   // one step for a visit to the box, not one a keystroke
  if (m) { g.pk = roundPct(+m[1]); const pp = pointsFor(g.pk); g.points = pp == null ? '' : String(pp); }
  else { delete g.pk; if (ok) g.points = v.replace(/\.$/, ''); else { g.points = ptsWas.points; if (ptsWas.pk != null) g.pk = ptsWas.pk; } }
  K.scoreTouched(st); saveSoon(); tell();
  return ok;
}
// the points box left, or a score slider taken up again (pressed, or reached with the keyboard): the next change is a step of its own
export const leftPoints = () => { ptsVisit = slideFor = null; };
export function setStatus(k) { const st = open(); if (!st) return; K.gradeSnap(st); K.setStatus(st, k); tell(); }
let typing = null;
export function setComment(text, { quiet, dictated } = {}) {
  const st = open(); if (!st) return;
  const snap = () => { K.pushUndo({ ...K.gradeStep(st), what: 'comment' }); return state().undoStack.at(-1); }, was0 = st.grade.comment || '';
  // one step for what is typed in one visit to the box (quiet), one for each go at dictating, one for each saved comment put in
  if (dictated) { if (!dictated.snapped && text !== was0) { snap(); dictated.snapped = true; } typing = null; }
  else if (!quiet) { snap(); typing = null; }
  else if (!typing || typing.u !== state().undoStack.at(-1) || typing.u.grade !== st) typing = { u: snap(), was: was0 };
  st.grade.comment = text; K.touchGrade(st);
  const was = saveState;
  saveSoon(quiet && was === 'saving');
  if (!quiet || was !== 'saving') tell();
}
// the comment box left: the next visit is a step of its own, and a visit that changed nothing takes its step back out
export function leftComment() {
  const v = typing, u = state().undoStack; typing = null;
  if (v && v.u === u.at(-1) && (v.u.grade.grade.comment || '') === v.was) { u.pop(); tell(); }
}
// Next to score: the next paper that still needs one (feedback, for formative work). When there is no other, it says whether everyone is
// done or this paper is the one left, with its first row without a score in hand.
export function goNext() {
  const before = state().cur; K.nextUnscored(); if (state().cur !== before) return;
  const s = state(), st = open(); if (!st) return;
  if (K.fmNow()) return uiToast(t(st.grade.fb || noScore(st) ? 'mark.everyone_fb' : 'mark.last_fb'));
  if (gradeOf(st).done) return uiToast(t('mark.everyone_scored'));
  const i = s.setup.mode === 'rubric' ? s.setup.criteria.findIndex((_, k) => st.grade.rubric[k] == null) : -1;
  if (i >= 0) pickRow(i);
  uiToast(t('mark.last_score', { c: i >= 0 ? s.setup.criteria[i] : shownName(st, s.cur) }));
}
// A number scores the row in hand and moves to the next row; a full stop right after adds or takes off the half (src/app/panels.js
// scoreKey). Returns what happened, for the screen to say: 'scored', 'none' (every row scored), 'over' (the row stops lower), 'nohalf'.
// row: the row whose slider has the keyboard, when one has.
export function scoreKey(key, row) {
  const st = open(), s = state(); if (!st || s.setup.mode !== 'rubric') return null;
  const n = s.setup.criteria.length; if (!n) return null;
  // 1 and then 0, one straight after the other, is a 10 on a row out of 10: the same step, and the next row is left alone
  rowInHand();
  if (key === '0' && rowKeyed >= 0 && Date.now() - keyedAt < 1000 && st.grade.rubric[rowKeyed] === 1 && rowTop(s.setup, rowKeyed) === 10) {
    st.grade.rubric[rowKeyed] = 10; K.scoreTouched(st, rowKeyed); saveSoon(); tell(); return 'scored';
  }
  if (row != null && key !== '.') pickRow(row);
  const i = rowInHand();
  if (/^[0-9]$/.test(key)) {
    if (+key > Math.max(...s.setup.criteria.map((_, k) => rowTop(s.setup, k)))) return null;
    if (i < 0) return 'none';
    if (+key > rowTop(s.setup, i)) return 'over';
    K.gradeSnap(st); st.grade.rubric[i] = +key; K.scoreTouched(st, i);
    rowKeyed = i; rowOn = Math.min(i + 1, n - 1); rowOf = st; keyedAt = Date.now();
    saveSoon(); tell(); return 'scored';
  }
  if (key === '.' && rowKeyed >= 0) {
    const v = st.grade.rubric[rowKeyed]; if (v == null) return null;
    const to = v % 1 ? Math.floor(v) : v + 0.5;
    if (!rowSteps(s.setup, rowKeyed).includes(to)) return 'nohalf';
    K.gradeSnap(st); st.grade.rubric[rowKeyed] = to; K.scoreTouched(st, rowKeyed);
    saveSoon(); tell(); return 'scored';
  }
  return null;
}

// Returned (src/tabs.js markReturned, setReturned): she says the work went back, one undo step; an export is kept as exported, with
// when and how many files, and is never "returned" on its own. A student's paper sent on its own keeps when (grade.sent).
export function markReturned(on) {
  const b = state().batch; if (!b) return;
  K.fieldSnap(b, ['returned'], tell, on ? 'marked as returned' : 'marked as not returned');
  const r = { ...(b.returned || {}) };
  if (on) r.ok = Date.now(); else delete r.ok;
  if (Object.keys(r).length) b.returned = r; else delete b.returned;
  saveSoon(); tell();
}
export function setReturned(n) { const b = state().batch; if (!b) return; b.returned = { ...(b.returned || {}), t: Date.now(), n }; saveSoon(); tell(); }
export function markSent(st) { st.grade.sent = Date.now(); saveSoon(); tell(); }

// One go with a tool from the menu (src/stamps.js startOnce): a circle or highlight once, the pen until Done or Esc.
function startOnce(k) {
  const s = state(), prev = s.once ? s.once.prev : s.tool;
  if (prev === k) { chooseTool(k); return; }
  chooseTool(k); use({ once: { k, prev } }); tell();
}
export function endOnce() { const o = state().once; if (!o) return; use({ once: null }); chooseTool(o.prev); }

// Saving: partners kept in step first (src/app/keep.js saveSoon), the same half-second wait as the current app, then the record saveNow builds goes to saveWork in place of the saved one.
// groupSync comes with the group engine (mark/group.jsx), loaded with the file tools; until then there are no group changes to share
let groupSync = () => {}, edit;
export const useGroupSync = f => { groupSync = f; };
export const onEdit = f => { edit = f; };
// Every save holds the words in a comment or text box still open on the paper, without closing it, so a phone that drops the app loses
// none of them. They go on the paper only while the record is made (writeWork copies it before it waits); the box is still what decides.
function saveNow(leaving) {
  const s = state(), a = s.activeEditor, pg = a && (a.pg || s.pages.find(p => p.editing)), m = pg && (a.m || pg.editing);
  const box = m && pg.wrap && pg.wrap.querySelector(a.note ? '.pop textarea' : 'textarea.ed'), text = box ? box.value.trimEnd() : '';
  if (!box || (a.note && !text)) return K.saveNow(leaving);
  const l = pg.marks(), was = m.text, i = l.indexOf(m);
  m.text = a.note ? text.trim() : text;
  if (!text) l.splice(i, i < 0 ? 0 : 1); else if (i < 0) l.push(m);
  (a.note ? box.closest('.pop') : box).dataset.kept = 1;
  try { return K.saveNow(leaving); } finally { m.text = was; if (!text) { if (i >= 0) l.splice(i, 0, m); } else if (i < 0) l.splice(l.indexOf(m), 1); }
}
// Someone typing without a pause is saved every two seconds, not only when she stops.
let saveBy = 0;
function saveSoon(quiet) { groupSync(); const at = performance.now(); if (saveT) clearTimeout(saveT); else saveBy = at + 2000; saveT = setTimeout(() => { saveT = null; saveNow(); }, Math.min(500, saveBy - at)); const prev = saveState; saveState = 'saving'; edit?.(); if (!quiet || prev !== 'saving') tell(); }
let W0 = null, leaving = false;
// The record saveNow builds holds her live scores and marks (g is st.grade, f a file's marks). The save stamps what it holds, then writes
// it after a wait (the full copy) and hands it on (the folder and Drive queues, which write it later still): a copy, taken here, keeps
// what is written the same as what was stamped, whatever she changes meanwhile (each change saves again).
async function writeWork(b, data) {
  // 'saving' from the moment a write starts until the last one ends with no other due: an earlier write that ends while a change
  // waits its half second, or while a later write is under way, doesn't say saved (saveNowDone waits on it)
  // Keep the revision that belongs to this snapshot. A later edit can
  // leave on the direct link during the await for the write module.
  const seq = ++saveSeq, sent = b.published; saveState = 'saving'; data = JSON.parse(JSON.stringify(data));
  try {
    if (leaving) {
      let kept = false;
      try { kept = W0?.saveWorkLeaving(b.id, d => Object.assign(d, data), { hold: b }); } catch (e) { if (leaving !== 'hidden') throw e; }
      if (kept) { saveState = 'partly'; return; }
      if (leaving !== 'hidden') throw new Error('save');   // only hidden: there may still be time for the usual save
    }
    // the save layer (students/write.js) loads with the first save, so it isn't part of the tools' first load
    const W = W0 = await PARTS.write();
    const r = await W.saveWork(b.id, d => Object.assign(d, data), { fresh: !!b.fresh, hold: b, sent });
    if (r.superseded && seq !== saveSeq) return;
    if (r.full || r.quick) delete b.fresh;
    if (seq === saveSeq && !saveT) saveState = r.full ? 'saved' : r.quick ? 'partly' : 'not';
    if (r.full) saveWorked(b.id); else if (seq === saveSeq || b !== state().batch) saveFailed(b.id, again(b, data), r.quick);   // the red bar (saving/trouble.js)
  } catch (e) {
    console.error(e);
    if (seq === saveSeq && !saveT) saveState = e && e.name === 'CannotSave' ? 'cannot:' + e.why : 'not';
    if (!(e && e.name === 'CannotSave')) saveFailed(b.id, again(b, data), false);
  }
  tell();
}
// Tried again (src/saving.js saveRetry): a download still open is saved as it is now; one she has closed, as she left it.
const again = (b, data) => async () => {
  if (state().batch !== b) return writeWork(b, data);
  clearTimeout(saveT); saveT = null; saveState = 'saving'; saveNow();
  while (saveState === 'saving') await new Promise(r => setTimeout(r, 30));
};
// Waits for a save that is due and any under way (for leaving the screen, and for the checks).
// Word edits waiting out their pause (mark/word.js) are written first.
export const flushers = new Set();
export async function saveNowDone() {
  await Promise.all([...flushers].map(f => f()));
  // A cancelled exit may leave only a quick copy. A storage guard
  // may have cleared too. A retry still goes through every guard.
  if (saveT || saveState === 'partly' || saveState === 'not' || saveState.startsWith('cannot:')) { clearTimeout(saveT); saveT = null; saveNow(); }
  while (saveState === 'saving') await new Promise(r => setTimeout(r, 30));
  return saveState === 'saved';
}

// Every page on screen gets the current app's pointer handling once its canvas is there.
// Track bound canvases directly on the DOM element too so the same canvas never receives duplicate pointer listeners.
export function bind(pg, wrap) {
  const c = pg.canvas; if (!c) return;
  pg.wrap = wrap;
  if (pg.bound || c._boundPg) return;
  pg.bound = true; c._boundPg = pg;
  K.bindPage(pg); reach(pg);
  // a mark picked, or let go: the screen has Delete beside it for a finger (screens/mark-tools.jsx DeletePicked)
  let was = null; c.addEventListener('pointerup', () => { const now = state().selected; if (now !== was) { was = now; tell(); } });
}
// A tap with Stamp reaches the whole right-click menu (inventory 294). A finger or
// pencil pausing at the start of a stroke belongs to the tool that's already in hand.
let stampOn = false;
export const stampTool = () => stampOn;
export function setStampTool(on) { K.commitEditors(); stampOn = !!on; if (on && state().once) endOnce(); tell(); }
function menuHere(pg, cx, cy) {
  const r = pg.canvas.getBoundingClientRect(), x = (cx - r.left) / pg.s, y = (cy - r.top) / pg.s;
  if (x < 0 || y < 0 || x > pg.W || y > pg.H || pg.editing || state().activeEditor) return false;
  K.commitEditors(); if (state().once) endOnce(); openMenu(pg, x, y, cx, cy); return true;
}
function reach(pg) {
  // the Stamp tool: before the current app's own handling, so no mark is started
  pg.wrap.addEventListener('pointerdown', e => { if (!stampOn || e.target !== pg.canvas || e.button !== 0) return; e.preventDefault(); e.stopPropagation(); menuHere(pg, e.clientX, e.clientY); }, true);
  // a mark picked up or let go of on the page: the toolbar shows its colours, or none (the lifted code only draws the page again)
  const look = () => { const s = state().selected; if (s !== pickSeen) { pickSeen = s; tell(); } };
  pg.wrap.addEventListener('pointerdown', look); pg.wrap.addEventListener('pointerup', look);
}
let pickSeen = null;

// The hooks: called by the lifted code when it would, in the current app, redraw a panel, open an editor or say something.
// The page closing or reloading with a save still waiting (or a box still being typed in): saved at once, as the current app does.
// hidden: only out of sight, so an open box stays open for when she comes back.
function onLeave(hidden) {
  for (const f of [...flushers]) f();   // a Word paper's typing or shaded boxes, waiting out their pause
  if (!saveT && saveState !== 'saving' && !state().activeEditor) return;
  leaving = hidden ? 'hidden' : true;
  try { if (!hidden) K.commitEditors(); clearTimeout(saveT); saveT = null; saveNow(true); }
  finally { leaving = false; }
  // A cancelled exit need not fire focus. A frozen page resumes its
  // timers on return. Promote only this quick copy, never a later edit.
  const seq = saveSeq;
  setTimeout(() => { if (seq === saveSeq && saveState === 'partly') saveNowDone(); }, 250);
  return saveState === 'partly';
}
// The engines' own notes, said in the language (they write English): only the ones the screen has a line for. The rest stay quiet,
// since the screen says those things itself. gopen loadEdits: highlights kept on a rubric replaced under a new name (audit H-036).
const engineSay = (s, ms) => {
  const m = /^A highlighted copy of an older rubric is kept for (\d+) student/.exec(s);
  if (m) uiToast(t('mark.hl_lost', { n: +m[1] }), { ms });
};
export function startMarking({ toast, openStudent }) {
  guardExit(onLeave, saveNowDone);
  // the save layer and its merge engine, ready before anything needs saving on the way out
  PARTS.write().then(w => { W0 = w; return w.leavingReady(); }).catch(e => console.error(e));
  loadTools();
  entries.length = 0; undoList.forget();
  use({
    undoStack: steps(), redoStack: [],
    saveSoon, writeWork,
    renderTools: tell, renderList: tell, renderGrade: tell,
    toast: engineSay,   // the lifted code's own words are the current app's; the screen says what it needs in its own lines
    openStudent: i => openStudent && openStudent(i),
    renderPage: pg => pg.refresh?.(),
    editText, openNote,
    setTool: chooseTool, openStampMenu: openMenu, endOnce,
    placeScore, stopScorePlace: stopPlace,
  });
}

// The class's setup changed from the marking screen (a Word rubric's Out of or grading scale, src/app/wordrubric.js setClassOutOf and
// setClassScale): kept as her last setup (gs.setup) and on the assignment's card, through students/write.js, as the current app does.
// share: the first rubric set up for an assignment added to several linked classes goes to the copies with none yet (src/app/screens.js shareRubric).
export async function keepSetup(share) {
  const s = state(), su = { ...s.setup, spot: undefined, rubricPage: undefined }, b = s.batch;
  const W = await PARTS.write();
  await W.saveSetting('gs.setup', su);
  if (b && b.assignment) { const { findIn } = await PARTS.bring(); const id = b.assignment.id; await W.saveLibrary(l => { const f = findIn(l, id); if (f) f.setup = { ...s.setup, spot: undefined };
    if (f && share && f.group) for (const c of (l.classes || []).concat([l.loose]).filter(Boolean)) for (const u of c.units || []) for (const x of u.items) if (x !== f && x.group === f.group && !x.setup) x.setup = JSON.parse(JSON.stringify(f.setup)); }); b.assignment.setup = { ...s.setup, spot: undefined }; }
  tell();
}
// Which end of each rubric row the side pane's Rubric lists first: setup.lowFirst for lowest first, unset for highest first.
// Kept with the assignment's setup (some rubrics run one way, some the other), as one undo step.
export async function setLevelOrder(low) {
  const was = !!state().setup.lowFirst; low = !!low;
  if (was === low) return;
  const set = async v => { const su = { ...state().setup }; if (v) su.lowFirst = true; else delete su.lowFirst; use({ setup: su }); await keepSetup(); };
  await set(low);
  K.pushUndo({ act: { back: () => set(was), again: () => set(low) }, what: 'setup' });
}
// A score the Word rubric gave (the lifted rubricToGrade / wordScoreGone), as one undo step, saved and shown.
export function wordGrade(st, fn) { K.gradeSnap(st); fn(); saveSoon(); tell(); }
export const changedNow = () => { saveSoon(); tell(); };

// A picked mark from the keyboard (src/app/wiring.js keydown, src/app/paper.js copyMark, pasteMark): the arrow keys move it (Shift for
// bigger steps, one undo step for a key held down), + and − make it bigger or smaller, Ctrl C and Ctrl V copy it and put it on the page
// in view (another student's too), Ctrl D makes a copy beside it, Esc lets go.
let clip = null, nudging = false;
const picked = () => { const s = state(); return s.selected && s.selected.page && s.selected.mark ? s.selected : null; };
export const pickedNow = () => !!picked() && state().tool === 'select';
export function nudge(dx, dy, repeat) {
  const sel = picked(); if (!sel) return;
  const pg = sel.page;
  if (!repeat || !nudging) { K.snap(pg); nudging = true; }
  K.moveMark(sel.mark, dx, dy); K.keepInside(pg, sel.mark);
  K.changed(pg); tell();
}
export const nudgeDone = () => { nudging = false; };
export const resizable = () => { const sel = picked(); return !!sel && !(sel.fresh && sel.mark.t === 'text') && K.canResize(sel.mark); };
export function resize(dir) { if (!resizable()) return; K.stepSize(dir); tell(); }
export function copyMark() {
  const sel = picked(); if (!sel) return false;
  clip = { m: JSON.parse(JSON.stringify(sel.mark)), file: sel.page.file, idx: sel.page.idx, n: 0 };
  delete clip.m.ro; delete clip.m.imp; return true;
}
export const hasClip = () => !!clip;
// The page in view: the picked mark's, else the one nearest the top third of the paper area.
function pageInView() {
  const s = state(), sel = picked(); if (sel && s.pages.includes(sel.page)) return sel.page;
  const area = document.querySelector('.mk-paper'); if (!area) return s.pages[0] || null;
  const P = area.getBoundingClientRect(), mid = P.top + P.height / 3;
  let best = null, bd = 1e9;
  for (const pg of s.pages) { if (!pg.canvas) continue; const r = pg.canvas.getBoundingClientRect(), d = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0; if (d < bd) { bd = d; best = pg; } }
  return best;
}
export function pasteMark() {
  const pg = pageInView(); if (!pg || !clip) return false;
  const m = JSON.parse(JSON.stringify(clip.m));
  if (pg.file === clip.file && pg.idx === clip.idx) { clip.n++; K.moveMark(m, 12 * clip.n, 12 * clip.n); }
  const bb = bboxOf(m, pg.W);
  if (bb) K.moveMark(m, K.clamp(bb.x, 0, Math.max(0, pg.W - bb.w)) - bb.x, K.clamp(bb.y, 0, Math.max(0, pg.H - bb.h)) - bb.y);
  if (m.t === 'text') K.keepOnPage(m, pg.W, pg.H);
  K.snap(pg); pg.marks().push(m);
  chooseTool('select'); use({ selected: { page: pg, mark: m } }); K.changed(pg); K.redrawAll(); tell();
  return true;
}
export function letGo() { if (!state().selected) return false; use({ selected: null }); K.redrawAll(); tell(); return true; }

// The highlighter snaps to typed lines (where a page has them), goes freehand, or draws a box dragged over anything (scans, tables, odd layouts): 'auto', 'free' or 'box', kept in gs.hlMode
export const hlHow = () => (K.hlMode === 'free' || K.hlMode === 'box' ? K.hlMode : 'auto');
export function setHlHow(how) { K.setHlMode(how); tell(); }
// How wide a freehand highlight is (src/marking.js hlBarClick): 8, 14 or 22, kept in gs.hlW; the current app's button steps round them.
export const hlWidth = () => prefs.get('gs.hlW', 14);
export function setHlWidth(w) { const hit = { target: { closest: s => (s === '[data-hlw]' ? {} : null) } }; for (let n = 0; n < 3 && hlWidth() !== w; n++) K.hlBarClick(hit); tell(); }

// The score, or one rubric row's score, put on the paper where she clicks next (src/app/calc.js startScorePlace, placeScore): a picture
// of it follows the pointer, Esc or a click off the paper stops. It is the same stamp the current app places, and it keeps up with the score.
let placing = null;
export function scoreStamp(row) {
  const st = open(); if (!st) return false;
  if (row != null) { const c = K.critStampOf(st, row); if (!c) return false; startPlace(c.text, { k: 'crit', of: c.of, name: c.name }); return true; }
  const g = gradeOf(st); if (g.total == null) return false;
  startPlace(K.scoreStampText(g, st)); return true;
}
// any words as a score sticker (the calculator's Score sticker)
export function stampText(text) { if (!state().pages.length) return false; startPlace(text); return true; }
function startPlace(text, extra = {}) {
  stopPlace();
  const gh = document.createElement('canvas'); gh.className = 'mk-ghost'; gh.hidden = true; document.body.append(gh);
  const move = e => {
    const pg = state().pages.find(q => q.canvas === e.target);
    if (!pg || !pg.s) { gh.hidden = true; return; }
    const m = { t: 'stamp', k: 'score', x: 0, y: 0, color: totalInk(), text, ...extra }; m.size = K.newStampSize(m.k);
    const b = stampBox(m), k = pg.s, dpr = displayScale(b.w, b.h, k * (devicePixelRatio || 1), 450_000) / k;
    gh.width = Math.ceil(b.w * k * dpr) + 2; gh.height = Math.ceil(b.h * k * dpr) + 2;
    gh.style.width = gh.width / dpr + 'px'; gh.style.height = gh.height / dpr + 'px';
    gh.style.left = (e.clientX - gh.width / dpr / 2) + 'px'; gh.style.top = (e.clientY - gh.height / dpr / 2) + 'px';
    const ctx = gh.getContext('2d'); ctx.setTransform(k * dpr, 0, 0, k * dpr, gh.width / 2, gh.height / 2); drawStamp(ctx, m);
    gh.hidden = false;
  };
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopPlace(); } };
  const away = e => { if (!state().pages.some(q => q.canvas === e.target)) stopPlace(); };
  document.addEventListener('pointermove', move, true); document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', away, true);
  placing = { text, extra, stop: () => { document.removeEventListener('pointermove', move, true); document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', away, true); releaseCanvas(gh); gh.remove(); } };
  use({ scorePlacing: placing }); tell();
}
function stopPlace() { if (placing) { placing.stop(); placing = null; use({ scorePlacing: null }); tell(); } }
function placeScore(pg, x, y) {
  const { text, extra } = placing; stopPlace();
  const st = open(), m = K.stampOwner({ t: 'stamp', k: 'score', x: K.r1(x), y: K.r1(y), color: totalInk(), text, ...extra }, st); m.size = K.newStampSize(m.k);
  const bb = stampBox(m);   // kept on the page
  m.x = K.r1(m.x + Math.max(0, -bb.x) - Math.max(0, bb.x + bb.w - pg.W)); m.y = K.r1(m.y + Math.max(0, -bb.y) - Math.max(0, bb.y + bb.h - pg.H));
  K.snap(pg); pg.marks().push(m); use({ selected: { page: pg, mark: m, fresh: true } }); K.changed(pg); K.redrawAll(); tell();
  return m;
}

// Formative work is feedback only (src/app/panels.js fmNow, setFb, fbToggle): Feedback complete for each student, no score.
export const fmNow = () => K.fmNow();
export function setFb(on) {
  const st = open(); if (!st) return;
  K.gradeSnap(st); if (on) st.grade.fb = true; else delete st.grade.fb; K.touchGrade(st); saveSoon(); tell();
}
