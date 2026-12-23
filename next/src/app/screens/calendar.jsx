// Calendar: the week by class, the week by time, and the month, on one connected grid (stage 3 brief, item 2; design screenshots
// 8 to 10). Lessons are coloured chips in their class's one colour; an empty period says so and plans a lesson in one press; days
// off, events and the semester come from the timetable setup. A lesson drags to another of its class's periods. Work due and the
// teacher's own to-dos come from the grading side through crossings.js (names and days only).
import { h, Fragment } from 'preact';
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { Segmented, IconButton, Button, Icon, Chip, Switch, EmptyState, Menu, toast } from '../../ui/index.js';
import { t, date, dateRange, getLocale } from '../../i18n/t.js';
import { href, go, swapTo, PARTS } from '../router.js';
import { usePart } from '../parts.js';
import { assistant } from '../../services/assistant.js';
import { usePlan } from '../plan.js';
import { toneOf } from '../colors.js';
import { workForCalendar } from '../../crossings.js';
import { engine } from '../../planning/engine.js';
import { startFocus } from '../focus/bus.js';
import { linkOf } from '../plan/classlink.js';
import '../plan/cal-lines.js';
import { nameKey } from '../../planning/plan.js';
import { classOf, lessonsOn, stateOf, arrived, STATE_LINE, periods, strays, nextFree, dayOff, eventsOn, newLesson, lessonAt, mondayOf, weekDays, shownDays, hasLesson, weekendEvent, today, plus, at, iso, mins } from '../plan/lessons.js';

const VIEWS = ['class', 'time', 'month', 'semester'];
// calendar/all and calendar/loose open every lesson in a list (all, or those on no class or day) over the last view.
const clockCache = new Map();
export const clock = s => {
  if (!s) return '';
  const k = getLocale() + '|' + s;
  let v = clockCache.get(k);
  if (v !== undefined) return v;
  const m = /^(\d{1,2}):(\d\d)$/.exec(s);
  v = m ? date(new Date(2000, 0, 1, +m[1], +m[2]), { hour: 'numeric', minute: '2-digit' }) : '';
  if (clockCache.size > 64) clockCache.clear();
  clockCache.set(k, v);
  return v;
};
export function indexWork(work) {
  const dueByDay = new Map(), todoByDay = new Map();
  for (const x of (work && work.due) || []) {
    const it = { ...x, _nk: nameKey(x.cls) }, a = dueByDay.get(x.day);
    if (a) a.push(it); else dueByDay.set(x.day, [it]);
  }
  for (const x of (work && work.todos) || []) {
    const a = todoByDay.get(x.day);
    if (a) a.push(x); else todoByDay.set(x.day, [x]);
  }
  return { dueByDay, todoByDay };
}
export function indexClasses(classes) {
  const byNameKey = new Map(), courseColor = new Map(), byCourse = new Map();
  for (const c of classes || []) {
    if (!c) continue;
    const nk = nameKey(c.name);
    if (!byNameKey.has(nk)) byNameKey.set(nk, c);
    const co = c.course || c.name;
    if (!courseColor.has(co)) courseColor.set(co, toneOf(c.color));
    const a = byCourse.get(co); if (a) a.push(c); else byCourse.set(co, [c]);
  }
  return { byNameKey, courseColor, byCourse };
}
const raw = s => <span data-raw>{s}</span>;
const STATE_ICON = { taught: '', ready: 'check', draft: 'half', none: 'dash' };
const keep = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem('gsn.cal.' + k)); sessionStorage.setItem('gsn.cal.' + k, JSON.stringify(v)); } catch {} return null; };

export { saveFailed } from '../plan/save.js';
import { saveFailed } from '../plan/save.js';
import { moveSaid } from '../plan/move.js';
import { printWeek } from '../plan/print.js';
import { planCtx } from '../plan/ctx-on.js';
import '../plan/lines.js';

function State({ s }) {
  return <span class={'st st-' + s}>{STATE_ICON[s] && <Icon name={STATE_ICON[s]} size="xs" />}{t(STATE_LINE[s])}</span>;
}

// A class's page in the school's system (src/planner/lessons.js mbBtn, mbDlg): opened from a card or an empty period's menu, or
// its link added there; changed from the week's menu.
const linkItem = (c, url, onTool) => url ? { id: 'link', label: t('cal.class_page'), sub: c.name, icon: 'link', onSelect: () => window.open(linkOf(c) || url, '_blank', 'noopener') }
  : { id: 'link', label: t('cal.link_add'), sub: c.name, icon: 'link', onSelect: () => onTool({ name: 'link', c }) };
// One lesson in a period: its title, the time, how far along it is, and the tags the current Planner's week cards carry (another
// version's name, finished, where the class got to, the other classes it is on). Opens the lesson; drags to another of its
// class's periods. Its menu (the dots on hover or focus, or a right-click) presents, downloads, copies, links the class page, deletes.
// A card with no period (m empty: a day off, or a day the class doesn't meet) says so where the time is, and its menu moves it on.
function LessonCard({ l, c, m, day, compact, onDrag, p, onTool, ai, links }) {
  const s = stateOf(l, c.id, day), tg = (l.taught || []).find(x => x.classId === c.id && x.date === day), others = (l.slots || []).filter(x => x.classId !== c.id);
  const calx = f => PARTS.calx().then(f).catch(e => console.error(e)), me = useRef(), url = links ? links.get(c.id) : linkOf(c);
  // a comment for the assistant on this lesson, or the lesson put in its box (src/planner/extras.js ctxOpen on a week card)
  const box = how => PARTS.ctx().then(M => M.lesson(how, p, l.id, me.current)).catch(e => console.error(e));
  const next = m ? null : nextFree(p, c.id, day);
  const items = [...(next ? [{ id: 'next', label: t('plan.move_next'), sub: date(at(next), { weekday: 'short', day: 'numeric', month: 'short' }), icon: 'arrow', onSelect: () => calx(M => M.moveOn(p, [{ l, classId: c.id, date: day }])) }, { sep: true }] : []),
    { id: 'present', label: t('plan.present'), icon: 'play', onSelect: () => go('lesson', l.id, 'present', c.id, day) },
    { id: 'edit', label: t('plan.edit_lesson'), icon: 'pen', onSelect: () => go(...lessonAt(l, c.id, day, 'edit')) },
    { id: 'move', label: t('plan.move_to'), icon: 'cal', onSelect: () => onTool({ name: 'move', l, slot: { classId: c.id, date: day } }) },
    { id: 'dl', label: t('plan.download_slides'), icon: 'download', onSelect: () => calx(M => M.download(p, l)) },
    { id: 'copy', label: t('plan.copy_to'), icon: 'copy', onSelect: () => onTool({ name: 'copy', l, slot: { classId: c.id, date: day } }) },
    ...(c.gone ? [] : [linkItem(c, url, onTool)]),
    { id: 'note', label: t('cal.card_note', { name: ai }), icon: 'comment', onSelect: () => box('note') }, { id: 'box', label: t('cal.card_add', { name: ai }), icon: 'assist', onSelect: () => box('add') },
    { sep: true }, { id: 'del', label: t('plan.delete_lesson'), icon: 'trash', onSelect: () => calx(M => M.remove(l)) }];
  return <span class="lcw" ref={me} onContextMenu={e => { if (e.shiftKey) return; e.preventDefault(); const w = e.currentTarget; w.classList.add('ctx'); w.querySelector('[data-cardmenu]').click(); setTimeout(() => w.classList.remove('ctx'), 0); }}>
    <a class={'lc st-' + s + (compact ? ' compact' : '')} href={href(...lessonAt(l, c.id, day))} style={{ '--cc': toneOf(c.color) }} draggable="true"
    onDragStart={e => { e.dataTransfer.setData('text/x-gs-lesson', JSON.stringify({ id: l.id, classId: c.id, date: day })); e.dataTransfer.effectAllowed = 'move'; onDrag && onDrag(c.id); }}
    onDragEnd={() => onDrag && onDrag(null)} data-lesson={l.id}>
    <b data-raw>{l.title || t('plan.untitled')}</b>
    <span class="lm">{m ? <span data-raw>{clock(m.start)}</span> : <span class="noper" data-tag="noper" title={t('plan.no_class_day')}><Icon name="warn" size="xs" /><span class={compact ? 'vh' : ''}>{t('plan.no_class_day')}</span></span>}<State s={s} />{arrived(l) && <span class="st st-new" data-notreviewed><Icon name="assist" size="xs" />{t('plan.not_reviewed')}</span>}</span>
    {!compact && (l.variant || l.variantOf || l.final || (tg && tg.slide < tg.of) || others.length > 0) && <span class="ltags">
      {(l.variant || l.variantOf) && <span data-tag="variant" data-raw>{l.variant || t('cal.alt')}</span>}
      {l.final && <span data-tag="final"><Icon name="check" size="xs" />{t('cal.finished')}</span>}
      {tg && tg.slide > 0 && tg.slide < tg.of && <span data-tag="taught">{t('cal.taught_to', { n: tg.slide })}</span>}
      {others.length > 0 && <span data-tag="also">{t('cal.also', { name: [...new Set(others.map(x => (classOf(p, x.classId) || {}).name).filter(Boolean))].join(', ') })}</span>}</span>}
  </a>
  <Menu label={t('cal.card_menu', { title: l.title || t('plan.untitled') })} items={items} trigger={q => <IconButton icon="dots" size="sm" tip={false} label={t('cal.card_menu', { title: l.title || t('plan.untitled') })} {...q} data-cardmenu={l.id} />} /></span>;
}
function PlanIt({ p, c, m, day, compact, busy, setBusy, onTool, ai, links }) {
  const go2 = async ask => {
    if (busy) return; setBusy(true);
    try { const l = await newLesson(p, c.id, day); if (ask) { try { sessionStorage.setItem('gsn.ask', l.id); } catch { } } go(...lessonAt(l, c.id, day, 'edit')); } catch (e) { saveFailed(e); } finally { setBusy(false); }
  };
  const url = links ? links.get(c.id) : linkOf(c);
  // One press makes a blank lesson; the menu beside it starts one another way (the design's empty-slot choices).
  return <span class={'planit' + (compact ? ' compact' : '')}><button type="button" class={'lc open' + (compact ? ' compact' : '')} style={{ '--cc': toneOf(c.color) }} onClick={() => go2()} data-plan={c.id + '|' + day}>
    {compact ? <><b class="one" data-raw>{c.name}</b><span class="lm"><span><Icon name="plus" size="xs" />{t('plan.not_planned')}</span><span data-raw>{clock(m.start)}</span></span></>
      : <><b><Icon name="plus" size="xs" />{t('plan.plan_this')}</b><span class="lm" data-raw>{clock(m.start)}</span></>}
  </button>
    <Menu label={t('plan.slot_menu')} items={[{ id: 'blank', label: t('plan.slot_blank'), icon: 'plus', onSelect: () => go2() }, { id: 'have', label: t('plan.slot_have'), icon: 'slides', onSelect: () => onTool({ name: 'use', c, day }) },
      { id: 'lib', label: t('plan.slot_library'), icon: 'spark', onSelect: () => onTool({ name: 'lib', c, day }) }, { id: 'ask', label: t('plan.slot_assist', { name: ai }), icon: 'assist', onSelect: () => go2(true) },
      { id: 'import', label: t('plan.import_lesson'), icon: 'upload', onSelect: () => onTool({ name: 'import', c, day }) }, linkItem(c, url, onTool)]}
      trigger={q => <IconButton icon="dots" size="sm" label={t('plan.slot_menu')} {...q} data-slotmenu={c.id + '|' + day} />} /></span>;
}
function DueChip({ x, clsIdx }) {
  const c = clsIdx.byNameKey.get(x._nk ?? nameKey(x.cls));
  return <span class="due" style={{ '--cc': c ? toneOf(c.color) : 'var(--g500)' }}><Icon name="flag" size="xs" /><span data-raw>{x.name}</span>{x.cls && <small data-raw>{x.cls}</small>}</span>;
}
function TodoChip({ x }) { return <span class={'todo' + (x.done ? ' done' : '')}><Icon name={x.done ? 'check' : 'todo'} size="xs" /><span data-raw>{x.text}</span></span>; }

// Where a dragged lesson may go: another period of the same class (a day it doesn't meet takes no drop). Undo puts it back.
function useDrop(p, dragging) {
  return (c, day) => ({
    onDragOver: e => { if (dragging === c.id) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } },
    onDrop: e => {
      e.preventDefault();
      let d; try { d = JSON.parse(e.dataTransfer.getData('text/x-gs-lesson')); } catch { return; }
      if (!d || d.classId !== c.id || d.date === day) return;
      const l = p.lessons.find(x => x.id === d.id); if (!l) return;
      moveSaid(l, { classId: d.classId, date: d.date }, { classId: c.id, date: day });
    },
  });
}

// On a phone the week is wider than its box. This week opens with today beside the class names; another week opens on its first day.
function useToday(days) {
  const box = useRef(null), moved = useRef(false), here = days.includes(today());
  useLayoutEffect(() => {
    const el = box.current, col = here && el.querySelector('.dh.now');
    if (col && el.scrollWidth > el.clientWidth) { const row = col.parentNode; el.scrollLeft = col.offsetLeft - row.offsetLeft - row.firstElementChild.offsetWidth; moved.current = true; }
    else if (moved.current) { el.scrollLeft = 0; moved.current = false; }
  }, [days[0], days.length]);
  return box;
}

function ByClass({ p, days, dayInfo, shown, workIdx, clsIdx, layers, dragging, setDragging, busy, setBusy, onTool, ai, links }) {
  const drop = useDrop(p, dragging), now = today();
  const classes = p.setup.classes.filter(c => shown(c.id)), box = useToday(days);
  // lessons of a class no longer on the timetable, in a row of their own
  const gone = dayInfo.some(x => x.strays.some(r => r.c.gone)) ? [{ id: '', name: t('plan.no_class'), gone: true }] : [];
  return <div class="cal byclass" ref={box} role="table" aria-label={t('plan.by_class')} style={colsOf(dayInfo)}>
    <div class="cr hd" role="row"><span role="columnheader" />{dayInfo.map(({ d, off, dt }) => <span role="columnheader" class={'dh' + (d === now ? ' now' : '') + (off ? ' off' : '')}><span data-raw>{date(dt, { weekday: 'short' })}</span> <b class="num">{dt.getDate()}</b></span>)}</div>
    {eventRow(p, dayInfo, layers, workIdx)}
    {[...classes, ...gone].map(c => {
      const ck = nameKey(c.name);
      return <div class="cr" role="row">
        <span role="rowheader" class="rh"><span class="dot" style={{ '--cc': toneOf(c.color) }} /><b data-raw>{c.name}</b>{links.get(c.id) && <Icon name="link" size="xs" />}</span>
        {dayInfo.map(({ d, off, slim, ms, strays: st }) => {
          const mine = ms.filter(x => x.c.id === c.id), lost = st.filter(r => c.gone ? r.c.gone : r.c.id === c.id);
          const dayDue = layers.work ? workIdx.dueByDay.get(d) : null;
          const dues = dayDue ? dayDue.filter(x => x._nk === ck) : [];
          return <span role="cell" class={'cc' + (d === now ? ' now' : '') + (off ? ' off' : '') + (slim ? ' wkd' : '') + (dragging === c.id && mine.length ? ' can' : '')} {...(mine.length ? drop(c, d) : {})}>
            {off && c === classes[0] ? <span class="offl" data-raw>{off.label || t('plan.day_off')}</span> : null}
            {layers.lessons && mine.map(x => { const ls = lessonsOn(p, c.id, d); return ls.length ? ls.map(l => <LessonCard l={l} c={c} m={x.m} day={d} onDrag={setDragging} p={p} onTool={onTool} ai={ai} links={links} />) : d >= now ? <PlanIt p={p} c={c} m={x.m} day={d} busy={busy} setBusy={setBusy} onTool={onTool} ai={ai} links={links} /> : null; })}
            {layers.lessons && lost.flatMap(r => r.lessons.map(l => <LessonCard l={l} c={r.c} day={d} onDrag={setDragging} p={p} onTool={onTool} ai={ai} links={links} />))}
            {dues.map(x => <DueChip x={x} clsIdx={clsIdx} />)}
          </span>;
        })}
      </div>;
    })}
  </div>;
}
// The week's columns: a weekend day with nothing but work due, a to-do or an event is a slim one.
const colsOf = dayInfo => ({ '--days': dayInfo.length, '--full': dayInfo.filter(x => !x.slim).length, ...(dayInfo.some(x => x.slim) ? { '--dcols': dayInfo.map(x => 'minmax(0,' + (x.slim ? .75 : 1) + 'fr)').join(' ') } : {}) });
// Events, days off and to-dos across the top of a week.
function eventRow(p, dayInfo, layers, workIdx) {
  const any = dayInfo.some(({ d }) => eventsOn(p, d).length || (layers.todos && (workIdx.todoByDay.get(d) || []).length));
  if (!any) return null;
  return <div class="cr ev" role="row"><span role="rowheader" class="rh mute">{t('plan.all_day')}</span>
    {dayInfo.map(({ d, slim }) => <span role="cell" class={'cc' + (slim ? ' wkd' : '')}>{eventsOn(p, d).map(e => <span class="evc" data-raw>{e.label || e.title || ''}</span>)}{layers.todos && (workIdx.todoByDay.get(d) || []).map(x => <TodoChip x={x} />)}</span>)}
  </div>;
}

function ByTime({ p, days, dayInfo, shown, workIdx, clsIdx, layers, dragging, setDragging, busy, setBusy, onTool, ai, links }) {
  const drop = useDrop(p, dragging), now = today();
  const all = dayInfo.flatMap(x => x.ms).filter(x => shown(x.c.id));
  const from = Math.floor(Math.min(8 * 60, ...all.map(x => mins(x.m.start)).filter(v => v != null)) / 60) * 60;
  const to = Math.ceil(Math.max(15 * 60, ...all.map(x => mins(x.m.end) || mins(x.m.start) + 45).filter(v => v != null)) / 60) * 60;
  const px = 1.3, hours = []; for (let m = from; m <= to; m += 60) hours.push(m);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => { const iv = setInterval(() => setNowTick(Date.now()), 60000); return () => clearInterval(iv); }, []);
  const nowD = new Date(nowTick), nowM = nowD.getHours() * 60 + nowD.getMinutes();
  const anyDue = layers.work && days.some(d => workIdx.dueByDay.has(d)), lost = layers.lessons ? dayInfo.map(x => x.strays.filter(r => shown(r.c.id))) : [], box = useToday(days);
  return <div class="cal bytime" ref={box} style={colsOf(dayInfo)}>
    <div class="cr hd"><span />{dayInfo.map(({ d, off, dt }) => <span class={'dh' + (d === now ? ' now' : '') + (off ? ' off' : '')}><span data-raw>{date(dt, { weekday: 'short' })}</span> <b class="num">{dt.getDate()}</b></span>)}</div>
    {eventRow(p, dayInfo, layers, workIdx)}
    {anyDue && <div class="cr ev"><span class="rh mute">{t('plan.work_due')}</span>{dayInfo.map(({ d, slim }) => <span class={'cc' + (slim ? ' wkd' : '')}>{(workIdx.dueByDay.get(d) || []).map(x => <DueChip x={x} clsIdx={clsIdx} />)}</span>)}</div>}
    {lost.some(x => x.length) && <div class="cr ev"><span class="rh mute">{t('plan.no_class_day')}</span>{lost.map((x, i) => <span class="cc">{x.flatMap(r => r.lessons.map(l => <LessonCard l={l} c={r.c} day={days[i]} compact onDrag={setDragging} p={p} onTool={onTool} ai={ai} links={links} />))}</span>)}</div>}
    <div class="tgrid" style={{ height: (to - from) * px + 'px' }}>
      <div class="hours">{hours.map(m => <span style={{ top: (m - from) * px + 'px' }} data-raw>{clock(String(Math.floor(m / 60)) + ':00')}</span>)}</div>
      {dayInfo.map(({ d, off, ms }) => <div class={'tcol' + (d === now ? ' now' : '') + (off ? ' off' : '')}>
        {off && <span class="offl" data-raw>{off.label || t('plan.day_off')}</span>}
        {d === now && nowM >= from && nowM <= to && <i class="nowline" style={{ top: (nowM - from) * px + 'px' }} />}
        {!off && ms.filter(x => shown(x.c.id)).map(x => {
          const top = (mins(x.m.start) - from) * px, ht = Math.max(40, ((mins(x.m.end) || mins(x.m.start) + 45) - mins(x.m.start)) * px - 4), ls = lessonsOn(p, x.c.id, d);
          return <div class="tslot" style={{ top: top + 'px', height: ht + 'px' }} {...drop(x.c, d)}>
            {layers.lessons && (ls.length ? ls.map(l => <LessonCard l={l} c={x.c} m={x.m} day={d} compact={ls.length > 1} onDrag={setDragging} p={p} onTool={onTool} ai={ai} links={links} />) : d >= now ? <PlanIt p={p} c={x.c} m={x.m} day={d} busy={busy} setBusy={setBusy} onTool={onTool} ai={ai} links={links} compact /> : <span class="lc past" style={{ '--cc': toneOf(x.c.color) }}><b data-raw>{x.c.name}</b></span>)}
          </div>;
        })}
      </div>)}
    </div>
  </div>;
}

// The Mondays of the weeks a month shows.
function monthWeeks(p, anchor) {
  const first = at(anchor.slice(0, 8) + '01'), month = first.getMonth(), weeks = [];
  for (let w = mondayOf(p, iso(first)); at(w).getMonth() === month || at(w) < first || weeks.length === 0; w = plus(w, 7)) { weeks.push(w); if (weeks.length > 6) break; }
  return weeks;
}
// Pressed with a finger, as on a phone: no dragging and no double-click there.
const touch = () => matchMedia('(pointer:coarse)').matches;
function Month({ p, anchor, weeks, shown, workIdx, clsIdx, layers, full, setView, setAnchor, busy, setBusy, onTool, ai, links }) {
  const first = at(anchor.slice(0, 8) + '01'), now = today();
  const start = weeks[0], month = first.getMonth();
  const offs = full ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4];
  const lastDay = plus(weeks[weeks.length - 1], 6), w0At = at(weeks[0]);
  const units = (p.units || []).filter(u => u && u.start && unitsShown(u, clsIdx, shown)).filter(u => { const end = unitEndOf(p, u); return u.start <= lastDay && end >= weeks[0]; });
  return <>
    {units.length > 0 && <section class="card units" aria-label={t('plan.units_month')}><h2 class="sub">{t('plan.units_month')}</h2>
      {units.map(u => { const end = unitEndOf(p, u), uSt = at(u.start), uEn = at(end), a = Math.max(0, (uSt - w0At) / 864e5), b = Math.min(weeks.length * 7, (uEn - w0At) / 864e5 + 1), span = weeks.length * 7;
        return <div class="ub"><span class="un" data-raw>{u.course}</span><span class="ut"><span class="ubar" style={{ left: (a / span * 100) + '%', width: ((b - a) / span * 100) + '%', '--cc': courseTone(clsIdx, u.course) }}><b data-raw>{u.title}</b> <small data-raw>{date(uSt, { day: 'numeric', month: 'short' })} – {date(uEn, { day: 'numeric', month: 'short' })}</small></span></span></div>; })}
    </section>}
    <div class={'cal month' + (offs.length > 5 ? ' full' : '')} role="grid" aria-labelledby="cal-title" style={{ '--days': offs.length }}>
      <div class="cr hd" role="row">{offs.map(i => <span role="columnheader" class="dh" data-raw>{date(at(plus(start, i)), { weekday: 'short' })}</span>)}</div>
      {weeks.map(w => <div class="cr" role="row">{offs.map(i => {
        const d = plus(w, i), dt = at(d), off = dayOff(p, d), ms = off ? [] : periods(p, d).filter(x => shown(x.c.id)), out = dt.getMonth() !== month;
        const items = [];
        for (const e of eventsOn(p, d)) items.push(<span class="evc" data-raw>{e.label || e.title || ''}</span>);
        if (off) items.push(<span class="evc off" data-raw>{off.label || t('plan.day_off')}</span>);
        const empty = [];
        if (layers.lessons) for (const x of ms) { const ls = lessonsOn(p, x.c.id, d); if (ls.length) ls.forEach(l => items.push(<LessonCard l={l} c={x.c} m={x.m} day={d} compact p={p} onTool={onTool} ai={ai} links={links} />)); else if (d >= now) empty.push(x); }
        if (layers.lessons) for (const r of strays(p, d)) if (shown(r.c.id)) r.lessons.forEach(l => items.push(<LessonCard l={l} c={r.c} day={d} compact p={p} onTool={onTool} ai={ai} links={links} />));
        if (empty.length === 1) items.push(<PlanIt p={p} c={empty[0].c} m={empty[0].m} day={d} compact busy={busy} setBusy={setBusy} onTool={onTool} ai={ai} links={links} />);
        else if (empty.length > 1) items.push(<button type="button" class="lc open compact" onClick={() => { setAnchor(d); setView('class'); }}><b>{t('plan.n_not_planned', { n: empty.length })}</b><span class="lm" data-raw>{clock(empty[0].m.start)}</span></button>);
        if (layers.work) for (const x of (workIdx.dueByDay.get(d) || [])) items.push(<DueChip x={x} clsIdx={clsIdx} />);
        if (layers.todos) for (const x of (workIdx.todoByDay.get(d) || [])) items.push(<TodoChip x={x} />);
        const more = items.length > 4 ? items.length - 3 : 0;
        return <div role="gridcell" class={'md' + (d === now ? ' now' : '') + (out ? ' out' : '')} onDblClick={() => { setAnchor(d); setView('class'); }}
          onClick={e => { if (touch() && !e.target.closest('a,button')) { setAnchor(d); setView('class'); } }}>
          <span class="mdn num">{dt.getDate()}</span>
          {(more ? items.slice(0, 3) : items)}
          {more > 0 && <button type="button" class="link more" onClick={() => { setAnchor(d); setView('class'); }}>{t('plan.n_more', { n: more })}</button>}
        </div>;
      })}</div>)}
    </div>
  </>;
}
const unitEndOf = (p, u) => { const n = Array.isArray(u.weeks) && u.weeks.length ? u.weeks.length : 1; return plus(u.start, n * 7 - 3); };
const courseTone = (clsIdx, course) => clsIdx.courseColor.get(course) || 'var(--g500)';
const unitsShown = (u, clsIdx, shown) => { const cs = clsIdx.byCourse.get(u.course); return !cs || !cs.length || cs.some(c => shown(c.id)); };

// The units of the week, one per course on show (src/planner/units.js weekUnitBar): the unit under way with this week's focus, or
// none. The week's menu opens each unit, or makes one for a course with none starting this week.
function weekUnits(p, mon, shown) {
  const E = engine(p);
  return [...new Set(p.setup.classes.filter(c => shown(c.id)).map(c => c.course || c.name))].map(co => { const here = E.unitAt(co, mon); return { co, u: here && here.u, n: here ? here.n : 0 }; });
}
function WeekUnits({ clsIdx, list }) {
  if (!list.length) return null;
  return <div class="wunits" aria-label={t('plan.units')}>{list.map(({ co, u, n }) => { const w = u && u.weeks[n];
    return <span class={'wu' + (u ? '' : ' none')} style={{ '--cc': courseTone(clsIdx, co) }} data-wunit={u ? u.id : ''}><small data-raw>{co}</small>
      {u ? <><b data-raw>{u.title}</b><span>{t('plan.unit_week', { n: n + 1, of: u.weeks.length })}{w && w.focus ? <>: <span data-raw>{w.focus}</span></> : null}</span></> : <span class="mute">{t('cal.no_unit')}</span>}</span>; })}</div>;
}

// The day a step along lands on: a week on in the week views, the first of the next month in the month.
const stepped = (view, anchor, n) => { if (view !== 'month') return plus(anchor, n * 7); const d = at(anchor); d.setDate(1); d.setMonth(d.getMonth() + n); return iso(d); };
// A control that uses the arrow keys itself (the view switch, a menu, a slider) keeps them; so does any box being typed in.
const KEEPS = 'input,textarea,select,[contenteditable],[role="radiogroup"],[role="tablist"],[role="menu"],[role="listbox"],[role="slider"]';

export default function Calendar({ route }) {
  const p = usePlan();
  const view = VIEWS.includes(route.params.view) ? route.params.view : (keep('view') && VIEWS.includes(keep('view')) ? keep('view') : 'class');
  const [anchor, setAnchor] = useState(() => keep('at') || today());
  const [hidden, setHidden] = useState(() => keep('hide') || []);
  const [layers, setLayers] = useState(() => ({ lessons: true, work: true, todos: true, ...(keep('layers') || {}) }));
  const [weekends, setWeekends] = useState(() => keep('weekends'));   // null: not chosen, so on when a weekend has something on it
  const [dragging, setDragging] = useState(null), [busy, setBusy] = useState(false), [tool, setTool] = useState(null), [bes, setBes] = useState(false);
  const Sem = usePart('sem', true), Cal = usePart('cal', !!tool), Tools = usePart('tools', !!tool && tool.name === 'import'), X = usePart('calx', !!tool && ['copy', 'move', 'link', 'unit', 'all'].includes(tool.name)), Bs = usePart('beside', bes);
  const work = useMemo(() => { try { return workForCalendar(); } catch (e) { console.error(e); return { due: [], todos: [] }; } }, [p]);
  const workIdx = useMemo(() => indexWork(work), [work]);
  const clsIdx = useMemo(() => indexClasses(p && p.setup && p.setup.classes), [p]);
  useEffect(() => { keep('at', anchor); }, [anchor]);
  // plan/<class>/<day> (the old planner.html#plan/<class>/<day>, from Home and the focus timer): that meeting's lesson, opened or
  // made, with a focus session on it (src/planner/rail.js).
  const { cls, day } = route.params, list = route.params.view;
  useEffect(() => { if (list === 'all' || list === 'loose') setTool({ name: 'all', loose: list === 'loose' }); else if (list === 'import') setTool({ name: 'import' }); }, [list]);
  useEffect(() => {
    if (!p || !cls || !day) return;
    const l = lessonsOn(p, cls, day)[0];
    (l ? Promise.resolve(l) : newLesson(p, cls, day)).then(x => { startFocus('les:' + x.id); swapTo(href(...lessonAt(x, cls, day, l ? '' : 'edit'))); }, saveFailed);
  }, [!!p, cls, day]);
  const setView = v => { keep('view', v); go('calendar', v); };
  // The keys, when nothing is being typed and nothing is open over the calendar: T goes to today, the left and right arrows to
  // the week before and after (the month, in the month). The semester has no week to step along.
  const keys = useRef(null); keys.current = p && p.setup && (p.setup.classes || []).length && view !== 'semester' ? { view, anchor } : null;
  useEffect(() => {
    const key = e => {
      const c = keys.current, a = e.target, k = e.key;
      if (!c || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if ((a && a.closest && a.closest(KEEPS)) || document.querySelector('dialog[open], [role="menu"], .present')) return;
      if (k === 't' || k === 'T') { e.preventDefault(); setAnchor(today()); }
      else if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); setAnchor(stepped(c.view, c.anchor, k === 'ArrowLeft' ? -1 : 1)); }
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, []);
  if (!p) return <div class="page" aria-busy="true"><header class="ph"><h1>{t('nav.calendar')}</h1></header><div class="loading" /></div>;
  if (!p.setup || !(p.setup.classes || []).length) return <div class="page"><header class="ph"><h1>{t('nav.calendar')}</h1></header>
    <EmptyState icon="cal" title={t('home.no_timetable')} text={t('cal.no_timetable_text')} action={<><a class="btn pri" href={href('settings', 'timetable')} data-type-classes>{t('cal.type_classes')}</a>
      <Button onClick={() => PARTS.setupFile().then(m => m.loadSetupFile())} data-load-setup>{t('cal.setup_load')}</Button>
      <Button onClick={() => PARTS.calx().then(m => m.newLoose(p))} data-loose>{t('cal.new_loose')}</Button></>} /></div>;
  const shown = id => !hidden.includes(String(id)), move = n => setAnchor(stepped(view, anchor, n));
  // What a weekend day would show: work due (by class, only that of a class on show), a to-do, an event of its own.
  const onEnd = d => (layers.work && (workIdx.dueByDay.get(d) || []).some(x => { const c = clsIdx.byNameKey.get(x._nk); return view !== 'class' || (c && shown(c.id)); }))
    || (layers.todos && workIdx.todoByDay.has(d)) || weekendEvent(p, d);
  const mon = mondayOf(p, anchor), days = shownDays(p, mon, onEnd), meet = weekDays(p, mon);
  const dayInfo = days.map(d => { const off = dayOff(p, d); return { d, off, dt: at(d), slim: !meet.includes(d) && !hasLesson(p, d), ms: periods(p, d), strays: strays(p, d) }; });
  // The month's weekends: as the teacher chose, or else on when there is something on one. A lesson there is never left out.
  const weeks = view === 'month' ? monthWeeks(p, anchor) : [], ends = weeks.flatMap(w => [plus(w, 5), plus(w, 6)]), onLesson = layers.lessons && ends.some(d => hasLesson(p, d)), full = onLesson || (weekends ?? ends.some(onEnd));
  const flip = id => { const n = shown(id) ? [...hidden, String(id)] : hidden.filter(x => x !== String(id)); setHidden(n); keep('hide', n); };
  const layer = k => { const n = { ...layers, [k]: !layers[k] }; setLayers(n); keep('layers', n); };
  const title = view === 'semester' ? t('cal.sem') : view === 'month' ? date(at(anchor), { month: 'long', year: 'numeric' })
    : dateRange(dayInfo[0].dt, dayInfo[dayInfo.length - 1].dt, { day: 'numeric', month: 'long' });
  const thisWeek = days.includes(today());
  const counted = dayInfo.flatMap(({ d, ms }) => ms.filter(x => shown(x.c.id)).map(x => ({ x, d, l: lessonsOn(p, x.c.id, d)[0] })));
  const done = counted.filter(r => r.l && stateOf(r.l, r.x.c.id, r.d) !== 'draft').length;
  const close = () => setTool(null), ai = assistant().name || t('assistant.generic');
  const links = new Map(p.setup.classes.map(c => [c.id, linkOf(c)]));
  const props = { p, days, dayInfo, shown, workIdx, clsIdx, layers, dragging, setDragging, busy, setBusy, onTool: setTool, ai, links };
  const units = view === 'month' ? [] : weekUnits(p, mon, shown), E = engine(p);
  return <div class={'page calendar' + (bes ? ' with-beside' : '')} data-view={view} onContextMenu={e => planCtx(e, { p, where: view === 'semester' ? { k: 'sem' } : view === 'month' ? { k: 'planner' } : { k: 'week', v: mon } })}>
    <header class="ph calh">
      <div><h1 id="cal-title" data-raw>{title}</h1><p class="mute">{t(view === 'semester' ? 'cal.sem_help' : view === 'month' ? (touch() ? 'plan.month_touch' : 'plan.month_help') : view === 'time' ? (touch() ? 'plan.time_touch' : 'plan.time_help') : 'plan.class_help')}</p></div>
      <div class="calnav">
        <Segmented label={t('plan.view')} value={view} onChange={setView} options={[{ value: 'class', label: t('plan.by_class') }, { value: 'time', label: t('plan.by_time') }, { value: 'month', label: t('plan.month') }, { value: 'semester', label: t('cal.sem') }]} />
        {view !== 'semester' && <span class="pn"><IconButton icon="chl" label={t(view === 'month' ? 'plan.prev_month' : 'plan.prev_week')} onClick={() => move(-1)} data-focus="cal-prev" />
          <Button onClick={() => setAnchor(today())} data-focus="cal-today">{t('plan.today')}</Button>
          <IconButton icon="chr" label={t(view === 'month' ? 'plan.next_month' : 'plan.next_week')} onClick={() => move(1)} data-focus="cal-next" />
          <input type="date" class="input datejump" aria-label={t('cal.go_date')} title={t('cal.go_date')} value={anchor}
            onBlur={e => { const v = e.currentTarget.value; if (/^\d{4}-\d\d-\d\d$/.test(v) && v >= '2000-01-01' && v !== anchor) setAnchor(v); }}
            onFocus={e => { e.currentTarget.typed = 0; }} onKeyDown={e => { e.currentTarget.typed = 1; if (e.key === 'Enter') { const v = e.currentTarget.value; if (/^\d{4}-\d\d-\d\d$/.test(v) && v >= '2000-01-01') setAnchor(v); } }}
            onInput={e => { const v = e.currentTarget.value; if (/^\d{4}-\d\d-\d\d$/.test(v) && v >= '2000-01-01' && (document.activeElement !== e.currentTarget || !e.currentTarget.typed)) setAnchor(v); }} data-focus="cal-date" /></span>}
      </div>
    </header>
    {view === 'semester' && (Sem ? <Sem.Semester p={p} onTool={setTool} onOpen={m => { setAnchor(m); setView('class'); }} /> : <div class="loading" aria-busy="true" />)}
    {view !== 'semester' && <div class="filters" role="group" aria-label={t('plan.show')}>
      {p.setup.classes.map(c => <Chip on={shown(c.id)} color={toneOf(c.color)} onClick={() => flip(c.id)}><span data-raw>{c.name}</span></Chip>)}
      <span class="sep" />
      <Chip on={layers.lessons} icon="slides" onClick={() => layer('lessons')}>{t('plan.lessons')}</Chip>
      <Chip on={layers.work} icon="asg" onClick={() => layer('work')}>{t('plan.work_due')}</Chip>
      <Chip on={layers.todos} icon="todo" onClick={() => layer('todos')}>{t('plan.todos')}</Chip>
      {view === 'month' && <span class="wk"><Switch label={t('plan.weekends')} checked={full} disabled={onLesson} onChange={v => { setWeekends(v); keep('weekends', v); }} /></span>}
    </div>}
    {(view === 'class' || view === 'time') && <WeekUnits clsIdx={clsIdx} list={units} />}
    {view === 'class' && <ByClass {...props} />}
    {view === 'time' && <ByTime {...props} />}
    {view === 'month' && <Month {...props} anchor={anchor} weeks={weeks} full={full} setView={setView} setAnchor={setAnchor} />}
    {(view === 'class' || view === 'time') && <div class="legend"><State s="ready" /><State s="draft" /><State s="none" /><span class="due plain"><Icon name="flag" size="xs" />{t('plan.due_legend')}</span>
      <span class="grow" />{Sem && <Sem.NextWeekLine p={p} />}<span class="mute">{thisWeek || counted.length ? t('plan.n_of_ready', { n: done, of: counted.length }) : ''}</span>
      <Menu label={t('plan.week_menu')} items={[{ id: 'week', label: t('plan.week_with', { name: ai }), icon: 'assist', onSelect: () => setTool({ name: 'week' }) },
        // The Beside drawer beside the week (src/planner/panel.js, its Side panel button): books, activities, this week's units, notes.
        { id: 'beside', label: t('plan.beside'), icon: 'book', checked: bes, onSelect: () => setBes(!bes) },
        { id: 'all', label: t('cal.all_lessons'), icon: 'slides', onSelect: () => setTool({ name: 'all' }) },
        { id: 'loose', label: t('cal.new_loose'), icon: 'plus', onSelect: () => PARTS.calx().then(m => m.newLoose(p)) },
        { id: 'import', label: t('plan.import_lesson'), sub: t('cal.import_sub'), icon: 'upload', onSelect: () => setTool({ name: 'import' }) },
        { id: 'print', label: t('plan.print_week'), icon: 'file', onSelect: () => printWeek(p, mondayOf(p, anchor)) },
        { id: 'download', label: t('plan.download_week'), icon: 'download', onSelect: () => PARTS.tools().then(m => m.downloadWeek(p, mondayOf(p, anchor))).catch(e => console.error(e)) },
        { sep: true }, ...units.map(({ co, u }) => u ? { id: 'u' + u.id, label: t('cal.open_unit', { title: u.title }), sub: co, icon: 'cal', onSelect: () => setTool({ name: 'unit', u }) }
          : { id: 'nu' + co, label: t('cal.new_unit_for', { course: co }), icon: 'plus', onSelect: () => setTool({ name: 'unit', u: E.normUnit({ course: co, start: mon, title: t('plan.new_unit'), weeks: Array.from({ length: 6 }, () => ({})) }) }) }),
        { sep: true }, ...p.setup.classes.filter(c => shown(c.id)).map(c => ({ id: 'cl' + c.id, label: links.get(c.id) ? t('cal.link_change') : t('cal.link_add'), sub: c.name, icon: 'link', onSelect: () => setTool({ name: 'link', c }) }))]}
        trigger={q => <IconButton icon="dots" size="sm" label={t('plan.week_menu')} {...q} data-focus="week-menu" />} /></div>}
    {tool && tool.name === 'use' && Cal && <Cal.UseLesson p={p} c={tool.c} d={tool.day} onClose={close} />}
    {tool && tool.name === 'lib' && Cal && <Cal.FromLibrary p={p} c={tool.c} d={tool.day} onClose={close} />}
    {tool && tool.name === 'week' && Cal && <Cal.WeekAssist p={p} mon={mondayOf(p, anchor)} onClose={close} />}
    {tool && tool.name === 'all' && X && <X.AllLessons p={p} loose={tool.loose} onClose={() => { close(); if (list === 'all' || list === 'loose') go('calendar', keep('view') || 'class'); }} />}
    {tool && tool.name === 'copy' && X && <X.CopyTo p={p} l={tool.l} slot={tool.slot} onClose={close} />}
    {tool && tool.name === 'move' && X && <X.MoveTo p={p} l={tool.l} slot={tool.slot} onClose={close} />}
    {tool && tool.name === 'link' && X && <X.LinkDialog p={p} c={tool.c} onClose={close} />}
    {tool && tool.name === 'unit' && X && <X.UnitSheet p={p} unit={tool.u} courses={[...new Set(p.setup.classes.map(c => c.course || c.name))]} onClose={close} />}
    {bes && Bs && <Bs.default p={p} week={mon} onClose={() => setBes(false)} />}
    {tool && tool.name === 'import' && Tools && <Tools.ImportSheet p={p} slot={tool.c ? { classId: tool.c.id, date: tool.day } : null} onClose={() => { close(); if (list === 'import') go('calendar', keep('view') || 'class'); }} />}
  </div>;
}
