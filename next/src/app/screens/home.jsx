// Home, the work first: the papers to carry on with (or, for a teacher new to the app, what to do first), today's classes, her classes
// and to-dos, then what was handed back and where the work is kept.
// Read only. Every number comes from crossings.js countsForHome, which works them out the way the current app's Today does; the
// saved-work proof holds the two to the same counts.
import { h, Fragment } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { toast, Button, Card, ClassDot, Icon, IconButton, Menu, EmptyState, Progress } from '../../ui/index.js';
import { t, date, num } from '../../i18n/t.js';
import { href, PARTS } from '../router.js';
import { countsForHome } from '../../crossings.js';
import { runner } from '../focus/bus.js';
import { usePlan } from '../plan.js';
import { toneOf, classTone } from '../colors.js';
import { lessonAt } from '../plan/lessons.js';
import { Slide } from '../plan/slide.jsx';
import { usePart } from '../parts.js';
import { phoneView, useMatches } from '../layout.js';
import './home-lines.js';
import '../plan/lines.js';
import '../saving/lines.js';
import { useSaving } from '../../services/saving.js';
import { sampleOn, enterSample } from '../sample.js';

const hm = s => { const m = /^(\d{1,2}):(\d\d)$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
const clock = s => { const m = /^(\d{1,2}):(\d\d)$/.exec(s || ''); return m ? date(new Date(2000, 0, 1, +m[1], +m[2]), { hour: 'numeric', minute: '2-digit' }) : ''; };
const dayOf = s => date(new Date(s + 'T12:00:00'), { weekday: 'long' });
const isoOf = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const raw = s => (s ? <span data-raw>{s}</span> : null);   // a teacher's own words, or a time or day written by the browser
const dot = parts => parts.filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]));
function greeting(d) { const hr = d.getHours(); return t(hr < 12 ? 'home.morning' : hr < 18 ? 'home.afternoon' : 'home.evening'); }

// "5 min", and past an hour and a half "5 hr 48 min", in the browser's words for her language
const units = (n, unit) => num(n, { style: 'unit', unit, unitDisplay: 'short' });
const wait = n => (n < 90 ? t('home.minutes', { n }) : [units(Math.floor(n / 60), 'hour'), n % 60 ? units(n % 60, 'minute') : ''].filter(Boolean).join(' '));

function useHome() {
  const [v, set] = useState(null), [tick, setTick] = useState(Date.now());
  useEffect(() => {
    let live = true;
    const read = () => countsForHome().then(x => live && set(x), e => { console.error(e); live && set({ error: true }); });
    read();
    const vis = () => { if (!document.hidden) read(); };
    document.addEventListener('visibilitychange', vis); window.addEventListener('storage', read);
    const iv = setInterval(() => setTick(Date.now()), 30000);
    useHome.read = read;
    return () => { live = false; document.removeEventListener('visibilitychange', vis); window.removeEventListener('storage', read); clearInterval(iv); };
  }, []);
  return [v, tick];
}

// Take attendance, or what was taken today (src/attend.js attTodayLine)
function attLine(a) {
  if (!a.taken) return t('home.att_take');
  const say = [a.l ? t('home.att_l', { n: a.l }) : '', a.a ? t('home.att_a', { n: a.a }) : '', a.e ? t('home.att_e', { n: a.e }) : ''].filter(Boolean).join(' · ');
  return t('home.att_done', { say: say || t('home.att_all') });
}
// One line where there is little to show: an icon, what there is to say, and the one thing to press.
function Slim({ icon, title, text, children, ...rest }) {
  return <section class="card slim" {...rest}><span class="hi"><Icon name={icon} /></span><div class="tx"><b>{title}</b>{text && <small>{text}</small>}</div>{children}</section>;
}
// Today's classes. One line on a day off, without a timetable, and once they are over; then a press on it opens the day again, for
// the attendance not yet taken and the lessons to look back at.
function NowCard({ teach, now, plan }) {
  if (!teach) return <Slim icon="cal" title={t('home.no_timetable')} text={t('home.no_timetable_text')} data-home="nott"><a class="btn" href={href('settings', 'timetable')} data-tt-go>{t('home.tt_go')}</a></Slim>;
  if (teach.off || !teach.rows.length) return <Slim icon="sun" title={t('home.no_classes_today')} text={typeof teach.off === 'string' ? raw(teach.off) : null} data-home="off" />;
  const cur = teach.rows.find(r => r.now), d = new Date(now), mins = d.getHours() * 60 + d.getMinutes();
  // filled once the class is near; until then the papers above are the thing to press
  const pri = cur && hm(cur.start) - mins < 90 ? ' pri' : '';
  // opened as the class pressed, today: one lesson can be on two classes
  const as = (r, view) => href(...lessonAt((plan && plan.lessons.find(x => x.id === r.lesson.id)) || r.lesson, r.classId, isoOf(d), view));
  const list = <ol class="day" aria-label={t('home.today_classes')}>{teach.rows.map(r => <DayRow r={r} mins={mins} as={as} />)}</ol>;
  if (!cur) return <details class="card now over" data-home="teach"><summary><span class="hi"><Icon name="check" /></span><b>{t('home.day_over')}</b><span class="names">{teach.rows.map(r => <span><ClassDot color={toneOf(r.color)} />{raw(r.name)}</span>)}</span><Icon name="chd" /></summary>{list}</details>;
  return <section class="card now" aria-label={t('home.next_class')} data-home="teach">
    <div class="nowtop">
      <div class="cls"><ClassDot color={toneOf(cur.color)} /><b data-raw>{cur.name}</b><span class="mute">{t('home.time_range', { from: clock(cur.start), to: clock(cur.end) })}</span></div>
      {hm(cur.start) > mins ? <div class="cd"><b class="num" data-raw>{wait(hm(cur.start) - mins)}</b><span>{t('home.until_starts')}</span></div>
        : <div class="cd"><b class="num" data-raw>{wait(Math.max(0, hm(cur.end) - mins))}</b><span>{t('home.until_ends')}</span></div>}
      <h2>{cur.lesson ? (raw(cur.lesson.title) || t('home.untitled_lesson')) : t('home.nothing_planned')}</h2>
      {cur.lesson && <div class="meta">{(cur.lesson.ready || cur.lesson.done) && <span class="ok"><Icon name="check" size="xs" />{t('home.ready')}</span>}
        {cur.lesson.n > 0 && <span><Icon name="slides" size="xs" />{t('home.slides', { n: cur.lesson.n })}</span>}</div>}
      {cur.lesson && (l => l && l.slides && l.slides[0] ? <a class="first" href={as(cur)} aria-label={t('home.open_lesson')}><Slide slide={l.slides[0]} lesson={l} plan={plan} width={260} fill /></a> : null)(plan && plan.lessons.find(x => x.id === cur.lesson.id))}
      <div class="acts">{cur.lesson ? <>{cur.lesson.show && <a class={'btn lg' + pri} href={href('lesson', cur.lesson.id, 'present', cur.classId)} data-now-present><Icon name="play" />{t('home.present')}</a>}<a class={'btn lg' + (cur.lesson.show ? '' : pri)} href={as(cur)}>{t('home.open_lesson')}</a>
        <a class="btn lg" href={as(cur, 'edit')} data-now-edit><Icon name="pen" />{t('plan.edit_lesson')}</a></>
        : <a class={'btn lg' + pri} href={href('class', cur.classId, 'course')}>{t('home.plan_it')}</a>}</div>
    </div>
    {list}
  </section>;
}
function DayRow({ r, mins, as }) {
  const l = r.lesson, what = l ? (l.show ? t('home.present') : t('home.open_lesson')) : t('home.plan_it');
  // each class goes where the current app's Teaching today row goes: presenting, its lesson, or planning it (src/today.js todayHtml)
  const to = l ? (l.show ? href('lesson', l.id, 'present', r.classId) : as(r)) : href('class', r.classId, 'course');
  const note = l && l.got ? (!l.got.slide || l.got.slide >= l.got.of ? t('home.taught') : t('home.taught_to', { n: l.got.slide, of: l.got.of })) : '';
  return <li class={r.now ? 'on' : hm(r.end) <= mins ? 'past' : ''} style={{ '--cc': toneOf(r.color) }}>
    <a class="p" href={to} title={what} aria-label={t('home.row_go', { cls: r.name, what })} data-teach={r.classId}><ClassDot color={toneOf(r.color)} />{raw(r.name)}</a>
    <span class="tm"><span data-raw>{clock(r.start)}</span>{note && <span data-taught> · {note}</span>}{l && <> · <a href={as(r, 'edit')} aria-label={t('home.row_go', { cls: r.name, what: t('common.edit') })} data-tedit={r.classId}>{t('common.edit')}</a></>}{r.todo && <> · <a href={href('class', r.todo.classId, 'todo')} data-ttodo={r.todo.classId}>{t('home.row_todo', { n: r.todo.n })}</a></>}</span>
    {r.att && <a class={'tatt' + (r.att.taken ? ' done' : ' btn sm')} href={href('class', r.att.classId, 'people', 'attendance')} data-tatt={r.att.classId}>{attLine(r.att)}</a>}</li>;
}

// The look back at the week (src/gradeplan.js gpLookHtml), from the timer's runner, which is on its way in anyway.
function WeekLook() {
  const [m, set] = useState(null);
  useEffect(() => { let live = true; runner().then(x => live && set(x), e => console.error(e)); return () => { live = false; }; }, []);
  return m ? <m.WeekCard /> : null;
}
// First thing on Home while no folder or Drive keeps a second copy (src/safe.js safeAskRender): choose a folder, or where a browser
// can't, make a take-home file. "Not now" puts it away for a week, in this browser only (gsc.folderLater).
const WEEK = 7 * 864e5;
function askShows(S, work) {
  const f = S && S.folder ? S.folder() : null, g = S ? S.google() : {};
  let later = 0; try { later = +localStorage.getItem('gsc.folderLater') || 0; } catch { }
  return !(!f || sampleOn() || matchMedia(phoneView).matches || f.state !== 'none' || !f.booted || g.email || Date.now() - later < WEEK || !(f.canPick || work));
}
function FolderAsk({ S, google, onDone }) {
  const f = S.folder();
  const pick = async () => { try { const st = await S.folderPick(); if (st === 'ok' || st === 'decide') toast(t('saving.f_done', { name: S.folder().name })); } catch (e) { if (!e || e.name !== 'AbortError') { console.error(e); toast(t('saving.f_bad')); } } onDone(); };
  const away = () => { try { localStorage.setItem('gsc.folderLater', String(Date.now())); } catch { } toast(t('saving.ask_later_done')); onDone(); };
  return <section class="card pad fask" data-home="folder"><Icon name="cloud" /><div>
    <h2>{t(f.canPick ? 'saving.ask_h' : 'saving.ask_none_h')}</h2><p>{t(f.canPick ? 'saving.ask_text' : 'saving.w_none_nopick')}{f.canPick && <> <span data-fask-have>{t('saving.ask_have')}</span></>}</p>
    <div class="row gap">{f.canPick ? <Button onClick={pick} data-fask-pick>{t('saving.f_choose')}</Button> : <a class="btn" href={href('settings', 'saving')}>{t('saving.ask_take')}</a>}
      {google}<Button variant="quiet" onClick={away} data-fask-later>{t('saving.ask_later')}</Button></div></div></section>;
}
// The lesson she worked on last, within three days (src/planner/plannext.js planRecent), with its next class.
function pickUp(plan, now) {
  const l = ((plan && plan.lessons) || []).filter(x => x && !x.library && now - (x.updated || 0) < 3 * 864e5).sort((a, b) => b.updated - a.updated)[0];
  if (!l) return null;
  const today = isoOf(new Date(now));
  const slot = (l.slots || []).filter(s => s.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  const c = slot && ((plan.setup && plan.setup.classes) || []).find(x => x.id === slot.classId);
  return { l, to: href(...lessonAt(l, slot && slot.classId, slot && slot.date)), sub: slot ? [c ? raw(c.name) : null, slot.date === today ? t('plan.today') : dayOf(slot.date)] : [t('plan.off_timetable')] };
}
const More = ({ menu, id }) => <Menu label={menu.label} trigger={b => <IconButton {...b} icon="dots" size="sm" label={menu.label} data-hmenu={id} />} items={menu.items} />;
function Line({ icon, title, sub, href: to, kind, menu, id }) {
  return <li class="hl" data-kind={kind} data-id={id}><span class="hi"><Icon name={icon} /></span><span class="tx"><b>{title}</b>{sub && sub.length > 0 && <small>{sub}</small>}</span>
    {menu && <More menu={menu} id={id} />}
    {to && <a class="go" href={to} aria-label={title}><Icon name="chr" /></a>}</li>;
}
// Carry on: the set she marked last (else the next one to start, else the next to hand back) with one press into it, then the others,
// three until she asks for all. The ones to hand back always get a row, however many wait to be marked. Bringing in new papers sits
// here too (bring). With nothing waiting it is one line.
const CARRY_SHOWN = 3;
function Carry({ v, plan, classes, menu, bring }) {
  const [all, setAll] = useState(false);
  if (!v.mark.length && !v.back.length) return <Slim icon="check" title={t('home.all_clear')} data-home="carry">{bring}</Slim>;
  const part = new Set(v.look.filter(x => x.kind === 'partial').map(x => x.id)), begun = m => m.done > 0 || part.has(m.id);
  const can = v.mark.filter(m => m.open), top = can.find(begun) || can[0] || v.back.find(m => m.open), isBack = v.back.includes(top);
  const mark = v.mark.filter(m => m !== top), back = v.back.filter(m => m !== top), n = mark.length + back.length;
  const few = mark.slice(0, back.length ? CARRY_SHOWN - 1 : CARRY_SHOWN), gone = m => (m.open ? null : t('home.old_notkept'));
  const left = m => (m.fm ? t('home.feedback_only') : t('home.left_of', { left: m.left, of: m.of }));
  const at = top && top.cls ? classes.findIndex(c => c.name === top.cls) : -1;
  return <section class="card carry" aria-labelledby="h-carry" data-home="carry">
    <div class={'ctop' + (top ? '' : ' none')} data-carry={top ? top.id : ''}>
      <div class="cwhat"><h2 id="h-carry">{t('home.carry_h')}</h2>
        {top && <><b class="cname">{raw(top.name) || t('home.student_work')}</b>
          <p class="mute">{at >= 0 && <ClassDot color={classTone(plan, top.cls, at)} />}<span>{dot([raw(top.cls), isBack ? t('home.all_scored', { n: top.of }) : left(top)])}</span></p>
          {!isBack && !top.fm && top.of > 0 && <Progress value={top.done} max={top.of} label={t('home.old_scored', { done: top.done, of: top.of })} />}</>}</div>
      <div class="cacts">{top && <a class="btn pri lg" href={isBack ? href('mark', top.id, 'return') : href('mark', top.id)} data-carry-go>{t(isBack ? 'home.back_b' : begun(top) ? 'home.keep' : 'home.start_mark')}</a>}
        {bring}{top && <More menu={menu(top)} id={top.id} />}</div></div>
    {n > 0 && <ul class="hlist">
      {(all ? mark : few).map(m => <Line kind="mark" id={m.id} menu={menu(m)} icon="pen" title={t(m.fm ? 'home.feedback_on' : begun(m) ? 'home.finish_marking' : 'home.mark', { name: m.name || t('home.student_work') })} sub={dot([raw(m.cls), left(m), gone(m)])} href={m.open ? href('mark', m.id) : null} />)}
      {(all ? back : back.slice(0, CARRY_SHOWN - few.length)).map(m => <Line kind="back" id={m.id} menu={menu(m)} icon="upload" title={t('home.hand_back', { name: m.name || t('home.student_work') })} sub={dot([raw(m.cls), t('home.all_scored', { n: m.of }), gone(m)])} href={m.open ? href('mark', m.id, 'return') : null} />)}
      {n > CARRY_SHOWN && <li class="hmore"><button type="button" class="link" onClick={() => setAll(!all)} aria-expanded={String(all)} data-carry-all>{all ? t('home.earlier_newest') : t('home.earlier_all', { n })}</button></li>}
    </ul>}
  </section>;
}
// What to do first, in place of Carry on, for a teacher with no papers, no timetable and no class with students yet.
function Start({ classes, plan, bring, sample }) {
  return <section class="card pad hstart" aria-labelledby="h-start" data-home="start"><h2 id="h-start">{t('home.start_h')}</h2>
    <ol>
      <li><div class="tx"><b>{t('nav.classes')}</b><small>{t('home.start_cls')}</small></div>
        <div class="acts">{classes.map((c, i) => <a class="btn" href={href('class', c.id, 'people')}><ClassDot color={classTone(plan, c.name, i)} />{raw(c.name)}</a>)}
          <a class={'btn' + (classes.length ? ' quiet' : ' pri')} href={href('class', 'new')} data-start-class><Icon name="plus" />{t('nav.add_class')}</a></div></li>
      <li><div class="tx"><b>{t('home.student_work')}</b><small>{t('home.dr_say')}</small></div><div class="acts">{bring}</div></li>
      <li><div class="tx"><b>{t('settings.timetable')}</b><small>{t('home.no_timetable_text')}</small></div><div class="acts"><a class="btn" href={href('settings', 'timetable')} data-tt-go>{t('home.tt_go')}</a></div></li>
    </ol>
    {sample}</section>;
}
// Needs a look (src/shell.js renderNeedsOnly): papers partly scored, papers not kept in this browser, and work with no second copy
// for a week (only while the folder question isn't already asking). Six rows, then how many more.
function Look({ v }) {
  const S = useSaving(), f = S && S.folder ? S.folder() : null, g = S ? S.google() : {}, rows = [];
  for (const m of v.look) rows.push(m.kind === 'partial'
    ? { k: 'partial', title: t('home.look_partly', { n: m.n }), sub: [raw(m.name) || t('home.a_download')], to: href('mark', m.id), id: m.id }
    : { k: 'notkept', title: t('home.look_notkept'), sub: m.name ? t('home.look_notkept_s', { name: m.name }) : t('home.look_notkept_s', { name: t('home.a_download') }), id: m.id });
  const b = v.backup, days = Math.floor((Date.now() - b.last) / 864e5);
  if (b.kept > 0 && f && f.booted && f.state === 'none' && !g.email && days >= 7 && !askShows(S, v.mark.length + v.back.length > 0))
    rows.push({ k: 'backup', title: b.last ? t('home.look_backup_old', { n: days }) : t('home.look_backup_none'), sub: t('home.look_backup_s'), to: href('settings', 'saving') });
  if (!rows.length) return null;
  return <section aria-labelledby="h-look" data-home="look"><div class="hrow"><h2 id="h-look">{t('home.look_h')}</h2><span class="hcount num">{rows.length}</span></div>
    <ul class="card hlist">{rows.slice(0, 6).map(r => <Line kind={r.k} id={r.id} icon={r.k === 'backup' ? 'cloud' : 'warn'} title={r.title} sub={r.sub} href={r.to} />)}
      {rows.length > 6 && <li class="hl"><span class="mute">{t('home.look_more', { n: rows.length - 6 })}</span></li>}</ul></section>;
}
// What the class needs next (src/today.js nextHtml): the newest finished rubric set's weakest row, every row's class average as a
// bar, how many scored at half the row's top or below, and the way to Insights to see who. Numbers and row names only.
function NextCard({ n }) {
  if (!n) return null;
  const low = n.rows[n.low], half = num(low.top / 2), name = n.name || t('home.nx_last');
  const head = n.flat ? (n.cls ? t('home.nx_flat_cls', { cls: n.cls, name }) : t('home.nx_flat', { name })) : (n.cls ? t('home.nx_weak_cls', { cls: n.cls, row: low.name, name }) : t('home.nx_weak', { row: low.name, name }));
  return <section aria-labelledby="h-next" data-home="next"><div class="hrow"><h2 id="h-next">{t('home.nx_h')}</h2></div>
    <div class="card pad hnext"><p class="big" data-raw>{head}</p>
      <div class="bars" role="img" aria-label={n.rows.map(r => t('home.nx_bar', { name: r.name, avg: num(r.avg), top: r.top })).join(', ')}>
        {n.rows.map((r, i) => <><span class="bn" data-raw>{r.name}</span><span class="bt"><i class={i === n.low && !n.flat ? 'low' : ''} style={{ width: Math.round(r.avg / r.top * 100) + '%' }} /></span><span class="bv num" data-raw>{r.avg.toFixed(1)}</span></>)}</div>
      {!n.flat && <p class="mute" data-raw>{low.low ? t('home.nx_who', { n: low.low, half, row: low.name }) : t('home.nx_nobody', { half, row: low.name })}</p>}
      {n.open && <a class="link" href={href('mark', n.id, 'insights')} data-next-go>{low.low && !n.flat ? t('home.nx_see') : t('home.nx_open')}<Icon name="chr" size="sm" /></a>}
    </div></section>;
}
// Earlier work (src/today.js oldRow): an older copy, handed back already, or nothing in it to score. The newest three, or all.
const OLD_SHOWN = 3;
function Earlier({ v, menu }) {
  const [all, setAll] = useState(false);
  if (!v.old.length) return null;
  const list = all ? v.old : v.old.slice(0, OLD_SHOWN), day = ms => date(new Date(ms), { day: 'numeric', month: 'short' });
  return <section aria-labelledby="h-earlier" data-home="earlier"><div class="hrow"><h2 id="h-earlier">{t('home.earlier_h')}</h2>
    {v.old.length > OLD_SHOWN && <button type="button" class="link" onClick={() => setAll(!all)} data-earlier-all>{all ? t('home.earlier_newest') : t('home.earlier_all', { n: v.old.length })}</button>}</div>
    <ul class="card hlist">{list.map(m => <Line kind="old" id={m.id} icon="inbox" title={raw(m.name) || t('home.student_work')} menu={menu(m)} href={m.open ? href('mark', m.id) : null}
      sub={dot([raw(m.cls), m.stale ? t('home.old_stale') : m.back ? t('home.old_returned', { date: day(m.back) }) : t('home.old_worked', { date: day(m.t) }), m.of ? t('home.old_scored', { done: m.done, of: m.of }) : null, m.open ? null : t('home.old_notkept')])} />)}</ul></section>;
}
const homeGot = {};
function useHomeParts(names) {
  const [, bump] = useState(0), key = names.join(',');
  useEffect(() => {
    const miss = names.filter(n => n && !homeGot[n]);
    if (miss.length) Promise.all(miss.map(n => PARTS[n]().then(m => (homeGot[n] = m), e => { console.error(e); toast(t('app.chunk_failed')); }))).then(() => bump(x => x + 1));
  }, [key]);
  return names.map(n => (n && homeGot[n]) || null);
}
export default function Home({ classes }) {
  const [v, now] = useHome(), plan = usePlan(), phone = useMatches(phoneView);
  const Sv = usePart('setsave', phone);   // a phone's sign-in card
  const [fg, setFg] = useState(null), A = usePart('asg', !!fg);   // Forget (class/assignment.jsx), asked first
  const [TD, DR, G] = useHomeParts(['hometodo', 'homedrop', !phone || homeGot.homeg ? 'homeg' : null]);
  const OS = usePart('oldsample', !!(v && v.oldSample && !sampleOn()));   // a sample class from before
  const Sf = useSaving(), fs = Sf && Sf.folder ? Sf.folder().state : '', FX = usePart('folderfix', fs === 'ask' || fs === 'decide');   // the folder needs a press
  const [, bump] = useState(0);
  const menu = m => ({ label: t('home.row_more', { name: m.name || t('home.student_work') }), items: [{ label: t('home.forget'), icon: 'trash', onSelect: () => setFg(m) }] });
  const d = new Date(now);
  if (!v || !classes) return <div class="page" aria-busy="true"><header class="ph"><h1>{greeting(d)}</h1></header><div class="loading" /></div>;
  if (v.error) return <div class="page"><header class="ph"><h1>{greeting(d)}</h1></header><EmptyState icon="warn" title={t('home.read_failed')} /></div>;
  const c = v.counts, say = [c.classesToday ? t('home.say_classes', { n: c.classesToday }) : '', c.mark ? t('home.say_mark', { n: c.mark }) : '', c.back ? t('home.say_back', { n: c.back }) : '', c.toPlan ? t('home.say_plan', { n: c.toPlan }) : '', c.missing ? t('home.say_missing', { n: v.missing.reduce((a, x) => a + x.n, 0) }) : ''].filter(Boolean).join(' ');
  const pk = pickUp(plan, now), work = v.mark.length + v.back.length > 0, ask = !!Sf && askShows(Sf, work);
  const own = classes.filter(x => !x.loose), start = !v.teach && !work && !v.old.length && !v.look.length && !own.some(x => x.students);
  // Its place is kept until it arrives, so the button beside it doesn't move from under the pointer.
  const bring = DR ? <DR.HomeBring L={{ bring: t('home.dr_bring'), files: t('home.dr_files'), folder: t('home.dr_folder'), scan: t('home.dr_scan'), dscan: t('home.dr_dscan'), dfolder: t('home.dr_dfolder'), dfolder_sub: t('home.dr_dfolder_sub'), dfolder_pick: t('home.dr_dfolder_pick'), match: t('home.dr_match'), failed: t('home.dr_failed') }} /> : <Button icon="upload" disabled>{t('home.dr_bring')}</Button>;
  const google = !phone && G && G.HomeGoogle ? <G.HomeGoogle /> : null, sign = phone && Sv ? <Sv.PhoneSign /> : null;
  const sample = <button type="button" class="link" data-home-sample onClick={() => { if (!enterSample()) toast(t('sample.cant')); }}>{t('home.try_sample')}</button>;
  const bare = start && !classes.length, needs = !!pk || v.toPlan.length > 0 || (v.missing || []).length > 0;
  return <div class="page home">
    <header class="ph hello"><div><h1>{greeting(d)}</h1>
      <p class="say" data-home="say" data-mark={c.mark} data-back={c.back} data-today={c.classesToday} data-plan={c.toPlan} data-missing={c.missing}><span data-raw>{date(d, { weekday: 'long', day: 'numeric', month: 'long' })}</span>{start ? '' : ' · ' + (say || t('home.say_none'))}</p></div></header>
    {DR && <DR.HomeDrop L={{ h: t('home.dr_h'), say: t('home.dr_say'), busy: t('home.dr_busy'), failed: t('home.dr_failed') }} />}
    {FX && <FX.FolderFix />}
    {start && sign}
    {start ? <Start classes={own} plan={plan} bring={bring} sample={sampleOn() ? null : sample} /> : <Carry v={v} plan={plan} classes={classes} menu={menu} bring={bring} />}
    {OS && v.oldSample && !sampleOn() && <OS.OldSample s={v.oldSample} L={{ os_h: t('home.os_h'), os_text: t('home.os_text'), os_setup: t('home.os_setup'), os_open: t('home.os_open'), os_rm: t('home.os_rm'), os_gone: t('home.os_gone'), os_cant: t('home.os_cant') }} onGone={() => useHome.read && useHome.read()} />}
    {ask && <FolderAsk S={Sf} google={google} onDone={() => bump(n => n + 1)} />}
    {!start && sign}
    {!start && <NowCard teach={v.teach} now={now} plan={plan} />}
    <div class={'homegrid' + (bare ? ' one' : '')}>
      {!bare && <div class="hcol"><section aria-labelledby="h-classes"><div class="hrow"><h2 id="h-classes">{t('nav.classes')}</h2></div>
        {classes.length ? <div class="card ctable" role="table" aria-labelledby="h-classes">
          <div class="hd" role="row"><span role="columnheader">{t('home.col_class')}</span><span role="columnheader">{v.teach ? t('home.col_today') : ''}</span><span role="columnheader" class="r">{t('home.col_mark')}</span></div>
          {classes.map((x, i) => { const r = v.teach && v.teach.rows.find(y => y.name === x.name); return <a class="row" role="row" href={href('class', x.id || '-')}>
            <span role="cell" class="nm"><ClassDot color={classTone(plan, x.name, x.loose ? -1 : i)} /><span><b>{x.loose ? t('nav.no_class') : raw(x.name)}</b>{x.students > 0 && <small>{t('home.students', { n: x.students })}</small>}</span></span>
            <span role="cell" class="nx">{r ? <><small data-raw>{clock(r.start)}</small><span>{r.lesson ? raw(r.lesson.title) || t('home.untitled_lesson') : t('home.nothing_planned')}</span></> : v.teach ? <span class="mute">{t('home.not_today')}</span> : null}</span>
            <span role="cell" class="r tm"><b class={'num' + (x.left ? '' : ' mute')}>{x.left}</b></span></a>; })}
        </div> : <Slim icon="people" title={t('home.no_classes')}><a class="btn" href={href('class', 'new')}>{t('nav.add_class')}</a></Slim>}
      </section>
      {(needs || !TD) && <section aria-labelledby="h-needs"><div class="hrow"><h2 id="h-needs">{t('home.needs_you')}</h2>{!TD && <a class="link" href={href('todo')}>{t('home.all_todos')}</a>}</div>
        {needs && <ul class="card hlist" data-home="needs">
          {pk && <Line kind="pick" icon="slides" title={t('plan.pick_up')} sub={dot([raw(pk.l.title) || t('home.untitled_lesson'), ...pk.sub])} href={pk.to} />}
          {v.toPlan.map(p => <Line kind="plan" icon="slides" title={p.in === 0 ? t('home.plan_today', { cls: p.className }) : p.in === 1 ? t('home.plan_tomorrow', { cls: p.className }) : t('home.plan_lesson', { cls: p.className, day: dayOf(p.day) })} sub={dot([raw(clock(p.start)), raw(p.lesson) || t('home.nothing_planned')])} href={href('class', p.classId, 'course')} />)}
          {(v.missing || []).map(m => <Line kind="miss" icon="warn" title={t('home.remind', { n: m.n })} sub={raw(m.name)} href={href('class', m.classId, 'todo')} />)}
        </ul>}</section>}
      <NextCard n={v.next} /></div>}
      <div class="hcol">{TD && <TD.TodoCard L={{ title: t('nav.todo'), all: t('home.all_todos'), none: t('home.td_none'), add: t('home.td_add'), more: n => t('home.td_more', { n }), see: t('home.td_all'), tick_step: t('home.td_step_tick'), add_step: t('home.td_step_add') }} />}
      <Look v={v} /></div>
    </div>
    <WeekLook />
    <Earlier v={v} menu={menu} />
    {!sampleOn() && !(start && ask) && <section class="card pad hkept" data-home="kept"><Icon name="cloud" /><p class="mute" data-home-foot>{t('home.foot')}{!start && <> {sample}</>}</p>{!ask && google && <div class="acts">{google}</div>}</section>}
    {fg && A && <A.Forget it={{ name: fg.name || t('home.student_work') }} id={fg.id} onClose={ok => { setFg(null); if (ok && useHome.read) useHome.read(); }} />}
  </div>;
}
