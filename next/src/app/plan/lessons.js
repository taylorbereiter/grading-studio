// What the planning screens say about lessons: where each class's lesson is, whether it is ready, and the few writes the calendar
// makes (a new lesson in an empty period, a lesson moved to another of its class's periods). A new lesson goes through
// planning/write.js saveLesson and a move changes the stored one (planning/lesson-change.js), so the record is the one the current
// Planner writes (src/planner/lessons.js createLesson, the week view's drag).
import { saveLesson } from '../../planning/write.js';
import { changeLesson } from '../../planning/lesson-change.js';
import { engine } from '../../planning/engine.js';
import { t } from '../../i18n/t.js';
import './lines.js';

export const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const at = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
export const plus = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return iso(d); };
export const today = () => iso(new Date());
export const mins = s => { const m = /^(\d{1,2}):(\d\d)/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };

const IDX = new WeakMap();
function idxOf(p) {
  if (!p || typeof p !== 'object') return null;
  let x = IDX.get(p); if (x) return x;
  const s = new Map(), o = new Map(), c = new Map(), on = new Map(), m = [[], [], [], [], [], [], []], evExact = new Map(), evRange = [];
  for (const l of (p.lessons || [])) if (Array.isArray(l.slots)) for (const t of l.slots) {
    const k = t.classId + '\0' + t.date, a = s.get(k); if (!a) s.set(k, [l]); else if (!a.includes(l)) a.push(l);
    if (!on.has(t.date)) on.set(t.date, new Set()); on.get(t.date).add(t.classId);
  }
  for (const d of (p.setup?.daysOff || [])) if (d?.date && !o.has(d.date)) o.set(d.date, d);
  for (const k of (p.setup?.classes || [])) {
    if (!k) continue;
    if (k.id != null) c.set(String(k.id), k);
    for (const mt of (k.meets || [])) {
      if (!mt) continue;
      const d = +mt.dow;
      if (Number.isInteger(d) && d >= 0 && d <= 6) m[d].push({ c: k, m: mt });
    }
  }
  for (const a of m) a.sort((a, b) => (a.m.start || '').localeCompare(b.m.start || ''));
  const evs = p.setup?.events || [];
  for (let i = 0; i < evs.length; i++) {
    const e = evs[i];
    if (!e) continue;
    if (e.to) evRange.push({ e, i });
    else if (e.date) { const a = evExact.get(e.date); if (a) a.push({ e, i }); else evExact.set(e.date, [{ e, i }]); }
  }
  return IDX.set(p, x = { s, o, c, on, m, evExact, evRange }), x;
}
// The lessons on a class's period. A lesson planned for two sections is in both.
export const lessonsOn = (p, classId, day) => (idxOf(p)?.s.get(classId + '\0' + day) || []).slice();
// 'taught' (where the class got to was noted), 'ready' (she said so, or its finished deck is in), 'draft', or 'none'.
export function stateOf(l, classId, day) {
  if (!l) return 'none';
  if ((l.taught || []).some(x => x && x.classId === classId && x.date === day)) return 'taught';
  if ((l.ready && +l.ready.at) || l.final) return 'ready';
  return 'draft';
}
// Made or changed by the assistant in the Planner folder and not looked at yet (planning/folder-read.js).
export const arrived = l => !!l && (!!l.pending || l.status === 'review');
export const STATE_LINE = { taught: 'plan.taught', ready: 'plan.ready', draft: 'plan.draft', none: 'plan.not_planned' };

// The periods on a day: [{ c, m, date }] in time order, none on a day off (src/planner/lessons.js meetingsOn).
export function periods(p, day) {
  const x = idxOf(p);
  if (!x || !p.setup || x.o.has(day)) return [];
  const a = x.m[at(day).getDay()];
  return a ? a.map(({ c, m }) => ({ c, m, date: day })) : [];
}
// The classes with a lesson on a day they don't meet: a day off, a time changed since, a class taken off the timetable. The calendar
// shows these too, or the lesson would look deleted: [{ c, lessons }], in the timetable's order, a class no longer there last.
export function strays(p, day) {
  const x = idxOf(p), ids = x && x.on.get(day); if (!ids) return [];
  const met = new Set(periods(p, day).map(r => String(r.c.id))), all = [...x.c.keys()];
  return [...ids].filter(id => !met.has(String(id))).sort((a, b) => (all.indexOf(String(a)) + 1 || 1e3) - (all.indexOf(String(b)) + 1 || 1e3))
    .map(id => ({ c: classOf(p, id) || { id, name: t('plan.no_class'), gone: true }, lessons: lessonsOn(p, id, day) }));
}
// The class's next period after a day, from today on, with nothing planned yet ("taken" too), or null.
export function nextFree(p, classId, day, taken = new Set()) {
  const now = today();
  for (let i = 1, d = day < now ? plus(now, -1) : day; i <= 120; i++) {
    const at2 = plus(d, i);
    if (!lessonsOn(p, classId, at2).length && !taken.has(classId + '|' + at2) && periods(p, at2).some(r => r.c.id === classId)) return at2;
  }
  return null;
}
// Every day the class meets from today on, through the next 120 days: what a lesson can move to.
export function nextPeriods(p, classId) {
  const out = [], now = today();
  for (let i = 0; i <= 120; i++) { const r = periods(p, plus(now, i)).find(x => x.c.id === classId); if (r) out.push(r); }
  return out;
}
export const dayOff = (p, day) => idxOf(p)?.o.get(day) || null;
export function eventsOn(p, day) {
  const x = idxOf(p); if (!x) return [];
  const a = x.evExact.get(day);
  if (!x.evRange.length) return a ? a.map(v => v.e) : [];
  const r = x.evRange.filter(({ e }) => e.date === day || (e.date <= day && day <= e.to));
  if (!a || !a.length) return r.map(v => v.e);
  if (!r.length) return a.map(v => v.e);
  const out = [];
  let ia = 0, ir = 0;
  while (ia < a.length && ir < r.length) out.push(a[ia].i < r[ir].i ? a[ia++].e : r[ir++].e);
  while (ia < a.length) out.push(a[ia++].e);
  while (ir < r.length) out.push(r[ir++].e);
  return out;
}
export const classOf = (p, id) => idxOf(p)?.c.get(String(id)) || null;

// A new lesson in an empty period, and on the other section's matching period that week when it shares the course
// (src/planner/lessons.js createLesson + partnerSlots). Returns the lesson as stored.
export async function newLesson(p, classId, day) {
  const E = engine(p), name = t('plan.new_lesson');
  const slots = [{ classId, date: day }, ...E.partnerSlots(classId, day)];
  const l = E.deckStart(E.normLesson({ title: name, slots, slides: [{ layout: 'title', title: name, fmt: 2 }, { layout: 'content', title: '', body: '', fmt: 2 }] }));
  return saveLesson(l);
}
// The agenda slide's title starts with the day it was made for ("10/30 Agenda", engines/planbase.js deckStart). On another day it says
// that day; a title the teacher wrote stays.
const md = d => at(d).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }) + ' ';
export function agendaDay(slides, from, to) {
  return slides.map(s => { const old = s.layout === 'agenda' && from.map(md).find(x => String(s.title || '').startsWith(x)); return old ? { ...s, title: md(to) + s.title.slice(old.length) } : s; });
}
// A lesson moved from one period of a class to another (the week view's drag), on the lesson as it is stored now: its slot changes,
// and the agenda slide's day once no class has it on the old one (with back, an undo, whoever is on it). null: it is already there.
export const moveLesson = (l, from, to, back) => changeLesson(l.id, cur => movedLesson(cur, from, to, back));
export function movedLesson(cur, from, to, back) {
  const slots = (cur.slots || []).map(s => (s.classId === from.classId && s.date === from.date ? { classId: to.classId, date: to.date } : s));
  if (slots.some((s, i) => slots.findIndex(x => x.classId === s.classId && x.date === s.date) !== i)) return;
  return { ...cur, slots, slides: !back && slots.some(s => s.date === from.date) ? cur.slides : agendaDay(cur.slides || [], [from.date], to.date) };
}
// A lesson's address for one class and day: named only when it is on more than one, so the page opens for the one pressed.
export const lessonAt = (l, classId, day, view) => ((l.slots || []).length > 1 && classId && day ? ['lesson', l.id, view || 'lesson', classId, day] : ['lesson', l.id, view || '']);
// The Monday of the week a day is in (a school that meets on Sunday counts Sunday with the week after it, as the Planner does).
export function mondayOf(p, day) { return iso(engine(p).mondayOf(at(day))); }
export function weekDays(p, mon) { return engine(p).plWeekOffs().map(i => plus(mon, i)); }
export const hasLesson = (p, day) => !!idxOf(p)?.on.has(day);
// The same, with a weekend day too when a lesson is on it, or something else the calendar shows (busy).
export function shownDays(p, mon, busy) {
  const days = weekDays(p, mon);
  return [-1, 0, 1, 2, 3, 4, 5, 6].map(i => plus(mon, i)).filter(d => days.includes(d) || ((hasLesson(p, d) || (busy && busy(d))) && mondayOf(p, d) === mon));
}
// An event of the weekend's own; one that runs on over it shows on the days beside it.
export function weekendEvent(p, day) {
  const sat = plus(day, at(day).getDay() === 6 ? 0 : -1);
  return eventsOn(p, day).some(e => e.date >= sat && (e.to || e.date) <= plus(sat, 1));
}
// The Monday a course's new unit starts: the week after its last unit ends, never a week gone by.
export function nextUnitStart(p, course) {
  const E = engine(p), now = mondayOf(p, today()), end = (p.units || []).filter(u => u && u.course === course && u.start && Array.isArray(u.weeks)).map(u => plus(E.unitEnd(u), 7)).sort().pop();
  return end > now ? end : now;
}
