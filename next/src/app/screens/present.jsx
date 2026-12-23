// Present: the lesson's slides on the whole screen, one at a time, as the current Planner shows them (src/planner/present.js).
// Moving: arrows, Page Up and Down, space and Enter go on; Backspace goes back; Home and End; a number then Enter goes to that slide;
// a click goes on. The class's tools, each on its key as today: N speaker notes, B or . a blank screen, A the agenda, L the
// lesson's links (a number opens one), T the class timer (1 to 9 starts that many minutes, + and - add or take a minute), P picks a
// name, G makes groups (a number sets their size), F full screen, W the class screen in its own window (the slide, or the blank
// screen, for a second screen; the keys work in either window and the speaker notes show here), O every slide small, to jump to
// one. Esc closes what is open, then ends. Names come from the class's
// roster as the grading side last left it (crossings.js rosterNamesForPresent): shown, never kept.
// While the class screen is in its own window this window is hers alone (the presenter's view): the slide, the next one small
// beside it, the time of day and how long she has been going, and under them whatever is open, the speaker notes to begin with.
// A slide change is a short crossfade: the slide before stays under the new one while it comes in, and the next slide is already
// drawn underneath both, so its pictures are ready when she gets there.
import { h, Fragment } from 'preact';
import { useState, useLayoutEffect, useEffect, useRef } from 'preact/hooks';
import { IconButton, Button, Icon, Switch, Sheet, Select, TextInput, toast, useBack } from '../../ui/index.js';
import { changeLesson } from '../../planning/lesson-change.js';
import { latestTaught, saveTaughtNote, waitsForComputer } from '../../planning/taught-in.js';
import { fullCan } from '../../services/size.js';
import { saveErrorMessage } from '../plan/save.js';
import { prSlotNow } from '../../engines/present.js';
import { rtParse, rtInlineHtml, normTaught } from '../../engines/planbase.js';
import { classOf, today } from '../plan/lessons.js';
import { t, date } from '../../i18n/t.js';
import * as PT from '../plan/ptimer.js';
import { live, clsOf, norm, host } from '../../planning/school.js';
import { PARTS } from '../router.js';
import '../plan/present-lines.js';
import { rosterNamesForPresent } from '../../crossings.js';
import { nameKey } from '../../planning/plan.js';
import { Slide, SLIDE_CSS } from '../plan/slide.jsx';
import { engine, tplPending, tplReady, tplWaiting, onTpl } from '../../planning/engine.js';
import { exampleUrl, isExample } from '../plan/examples.js';
import '../plan/lines.js';

const shuffle = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
// Groups of about n, nobody left alone (src/pickshare.js pkCount, pkGroups).
function groupsOf(names, n) {
  const len = names.length; if (!len) return [];
  const up = Math.ceil(len / n), least = Math.floor(len / up), k = least >= Math.max(2, n - 1) || up === 1 ? up : Math.max(1, Math.floor(len / n));
  const out = Array.from({ length: k }, () => []); shuffle(names).forEach((x, i) => out[i % k].push(x)); return out;
}
const mmss = PT.mmss;
const plain = x => String(x || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const esc = x => String(x == null ? '' : x).replace(/[&"><]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PANEL = { notes: 'plan.pr_notes', agenda: 'plan.pr_agenda', links: 'plan.pr_links', timer: 'plan.pr_timer', pick: 'plan.pr_pick', groups: 'plan.pr_groups' };

// The class's lasting links (School resources marked for this class or its course, src/planner/links.js lkClassGroups), after the
// lesson's own: [{ label, links }].
function linkGroups(p, l, className) {
  const out = [];
  if ((l.links || []).length) out.push({ label: t('present.this_lesson'), links: l.links });
  const c = ((p && p.setup && p.setup.classes) || []).find(x => norm(x.name) === norm(className));
  if (c) {
    const keys = new Set([norm(c.course), norm(c.name)].filter(Boolean));
    const links = live().filter(i => i.kind === 'link' && i.url && clsOf(i).some(n => keys.has(norm(n)))).map(i => ({ name: i.name || host(i.url), url: i.url }));
    if (links.length) out.push({ label: c.course || c.name, links });
  }
  return out;
}
const isTyping = e => { const x = e.target; return !!(x && x.closest && x.closest('input,textarea,select')); };

// The class timer's panel (T): ready-made times, an own time, and while it runs, more or less time, pause, restart and stop.
function TimerPanel({ tm, onOwn }) {
  const run = tm && !tm.done, last = PT.ownLast();
  const [m, setM] = useState(last ? String(Math.floor(last / 60)) : ''), [sc, setSc] = useState(last ? String(last % 60) : '');
  const own = () => { if (!PT.own(Math.max(0, +m || 0) * 60 + Math.max(0, +sc || 0))) onOwn(); };
  return <div class="prtimer">
    <h3>{run ? t('present.t_running', { time: mmss(tm.total) }) : t('present.t_head')}</h3>
    {run && <b class={tm.paused ? '' : 'run'}>{mmss(tm.left)}</b>}
    {run ? <>
      <div class="prrow" role="group">
        <Button size="sm" onClick={() => PT.add(-60)} data-ta="-60">{t('present.less_min')}</Button><Button size="sm" onClick={() => PT.add(-10)} data-ta="-10">{t('present.less_10')}</Button>
        <Button size="sm" onClick={() => PT.add(10)} data-ta="10">{t('present.more_10')}</Button><Button size="sm" onClick={() => PT.add(60)} data-ta="60">{t('present.more_min')}</Button></div>
      <div class="prrow"><Button size="sm" variant="primary" onClick={PT.pause} data-tp="pause">{tm.paused ? t('present.go_on') : t('present.pause')}</Button>
        <Button size="sm" onClick={PT.restart} data-tp="restart">{t('present.restart')}</Button><Button size="sm" onClick={PT.stop} data-tp="stop">{t('present.stop')}</Button></div>
    </> : <>
      <div class="prrow" role="group"><Button size="sm" onClick={() => PT.start(30)} aria-label={t('present.s30')} data-ts="30">0:30</Button>
        {[1, 2, 3, 5, 10, 15].map(n => <Button size="sm" onClick={() => PT.start(n * 60)} aria-label={t('present.n_min', { n })} data-tm={n}>{n}</Button>)}</div>
      <div class="prrow own"><label><input type="number" min="0" max="180" inputMode="numeric" value={m} onInput={e => setM(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') own(); }} aria-label={t('present.minutes_box')} data-own="m" /> {t('present.min')}</label>
        <label><input type="number" min="0" max="59" step="5" inputMode="numeric" value={sc} onInput={e => setSc(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') own(); }} aria-label={t('present.seconds_box')} data-own="s" /> {t('present.sec')}</label>
        <Button size="sm" variant="primary" onClick={own} data-tp="own">{t('present.start')}</Button></div>
    </>}
    {tm && tm.done && <p class="prup">{t('present.up')}</p>}
    <Switch label={t('present.big')} checked={PT.bigOn()} onChange={PT.setBig} />
    <Switch label={t('present.sound')} checked={PT.soundOn()} onChange={PT.setSound} />
    <p class="mute">{t('plan.timer_help')}</p>
  </div>;
}

// Save the teacher's confirmed choice on the latest version of the lesson.
const sameSlot = (a, b) => a.classId === b.classId && a.date === b.date;
function GotTo({ p, lesson, slot, slide, agenda, onClose }) {
  const slots = [...lesson.slots].sort((a, b) => a.date.localeCompare(b.date));
  const of = lesson.slides.length, find = s => latestTaught(lesson, s, (lesson.taught || []).find(x => sameSlot(x, s)));
  const [at, setAt] = useState(String(slots.findIndex(s => sameSlot(s, slot))));
  const [sl, setSl] = useState(String(slide)), [note, setNote] = useState(find(slot)?.note || '');
  const [busy, setBusy] = useState(false), pending = useRef(false), [error, setError] = useState('');
  const pick = v => {
    const old = find(slots[+v]), previous = find(slots[+at]);
    setAt(v);
    if (old) {
      if (old.slide) setSl(String(Math.min(of, old.slide))); setNote(old.note || '');
    } else if (previous && note === previous.note) {
      setNote('');
    }
  };
  const dismiss = () => { if (!pending.current) onClose(); };
  const keep = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    let committed = false, folderPending = false;
    try {
      const selected = slots[+at];
      let wait = waitsForComputer(lesson);
      const result = !wait && await changeLesson(lesson.id, current => {
        if (!current.slots?.some(s => sameSlot(s, selected))) return;
        if (waitsForComputer(current)) { wait = true; return; }
        const history = current.taught || [], old = history.find(t => sameSlot(t, selected));
        const savedNote = note === (find(selected)?.note || '') ? old?.note || '' : note;
        const [entry] = normTaught([{ ...selected, of, slide: +sl, note: savedNote, agenda: agenda || old?.agenda, at: Date.now() }]);
        current.taught = [...history.filter(t => !sameSlot(t, selected)), entry].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
        // A linked-folder check can fail or the tab can close after this transaction commits.
        if (p.folder) current._sync = 1;
        return current;
      }, () => { committed = true; });
      if (wait) {
        saveTaughtNote(lesson, selected, +sl, note);
        onClose(); toast(t('plan.note_waits')); return;
      }
      if (!result) throw new Error('The scheduled lesson is no longer available');
      folderPending = !!result._sync;
    } catch (e) {
      if (!committed) {
        console.error(e); setError(saveErrorMessage(e)); pending.current = false; setBusy(false); return;
      }
      try {
        const folder = await PARTS.pfolder();
        folderPending = !(await folder.recoverLessonFileConflict(lesson.id, e));
      } catch (retryError) {
        console.error(retryError); folderPending = true;
      }
      if (folderPending) console.error(e);
    }
    onClose(); toast(folderPending ? t('present.saved_here') : t('present.noted'));
  };
  const label = s => [classOf(p, s.classId)?.name, date(new Date(s.date + 'T12:00'), { weekday: 'short', day: 'numeric', month: 'short' })].filter(Boolean).join(' · ');
  return <Sheet open title={t('present.where')} onClose={dismiss} footer={<><Button disabled={busy} onClick={dismiss} data-gt="later">{t('present.not_now')}</Button><Button variant="primary" disabled={busy} onClick={keep} data-gt="save">{t('common.save')}</Button></>}>
    {slots.length > 1 ? <Select label={t('plan.class')} value={at} onChange={pick} disabled={busy} data-gt="class" options={slots.map((s, j) => ({ value: String(j), label: label(s) }))} /> : <p data-raw>{label(slot)}</p>}
    <Select label={t('plan.got_to_label')} value={sl} onChange={setSl} disabled={busy} data-gt="slide" options={lesson.slides.map((x, j) => ({ value: String(j + 1), label: j + 1 === of ? t('plan.got_to_last', { n: j + 1 }) : t('plan.slide_n', { n: j + 1 }) }))} />
    <TextInput label={t('present.next_time')} value={note} onInput={setNote} disabled={busy} maxLength={200} data-autofocus data-gt="note"
      onKeyDown={e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); keep(); } }} />
    {error && <p role="alert">{error}</p>}
  </Sheet>;
}

// Where Present begins from the lesson: the slide this class stopped on last time, if it stopped partway (src/planner/present.js
// prResume).
function resumeAt(l, slot) {
  const ts = (l.taught || []).filter(x => x.slide > 0 && (!slot || x.classId === slot.classId)), x = ts[ts.length - 1];
  return x && x.slide < l.slides.length && x.slide < x.of ? x.slide - 1 : 0;
}
const TPL_WAIT_MS = 1200;
export function Session({ p, l, slot, explicitClass, explicitDay, start, onSlide, onReached, onClose }) {
  engine(p);
  const [tplOk, setTplOk] = useState(() => !tplPending());
  useEffect(() => {
    if (tplOk) return;
    let alive = true;
    const done = () => { if (alive) setTplOk(true); };
    const id = setTimeout(done, TPL_WAIT_MS);
    tplReady().then(done);
    return () => { alive = false; clearTimeout(id); };
  }, [tplOk]);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Before the first paint, so Escape pressed as soon as the waiting screen mounts is not lost.
  useLayoutEffect(() => {
    if (tplOk) return;
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCloseRef.current(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [tplOk]);
  const [progress, setProgress] = useState(null);
  // Keep the deck and its class together if another window edits the lesson while it is on screen.
  const [lesson] = useState(l);
  const [selected] = useState(() => {
    if (explicitDay || !lesson.slots?.length || (explicitClass && lesson.slots.some(s => sameSlot(s, slot)))) return slot;
    engine(p);
    return prSlotNow(lesson) || slot;
  });
  if (!tplOk) return <div class="present" role="dialog" aria-modal="true" aria-busy="true" aria-label={t('plan.presenting', { title: lesson.title })}>
    <div class="prbar" role="toolbar" aria-label={t('plan.presenting', { title: lesson.title })}><span class="grow" /><IconButton icon="x" label={t('plan.end_present')} onClick={onClose} /></div>
  </div>;
  if (progress) return <GotTo p={p} {...progress} onClose={onClose} />;
  return <Present p={p} l={lesson} slot={selected} start={start ?? resumeAt(lesson, selected)} className={classOf(p, selected?.classId)?.name || ''}
    onClose={(i, result) => { onSlide(i); if (result) { onReached?.(result); setProgress(result); } else onClose(); }} />;
}

function Present({ p, l, start = 0, className, slot, onClose }) {
  const n = l.slides.length;
  const [i, setI] = useState(Math.max(0, Math.min(start, n - 1)));
  const stage = useRef(null);
  const [vp, setVp] = useState(view), size = Math.floor(Math.min(vp[0], vp[1] * 1280 / 720));
  const [panel, setPanel] = useState(''), [blank, setBlank] = useState(false), [typed, setTyped] = useState('');
  const [tm, setTm] = useState(() => PT.timer()), [pick, setPick] = useState(''), [groups, setGroups] = useState([]), [gsize, setGsize] = useState(4);
  const [ticks, setTicks] = useState(() => new Set()), [now, setNow] = useState(() => new Date()), [isFull, setIsFull] = useState(false);
  const box = useRef(null), st = useRef({}), pop = useRef(null), popTimer = useRef(0), popTimedOut = useRef(false), [out, setOut] = useState(false), far = useRef(i), began = useRef(Date.now()); st.current = { ...st.current, i, panel, typed, gsize, blank }; far.current = Math.max(far.current, i);
  // The slide shown before this one, kept under it while the new one comes in.
  const seen = useRef({ at: i, was: -1 }); if (seen.current.at !== i) seen.current = { at: i, was: seen.current.at };
  // The touch toolbar has its own row. Measure the space left for the slide, including
  // when the toolbar wraps, the keyboard opens or the class screen moves to another window.
  function view() {
    const el = innerWidth < 1024 && stage.current;
    return el ? [el.clientWidth, el.clientHeight, true] : [innerWidth, innerHeight, false];
  }
  useLayoutEffect(() => {
    if (!stage.current) return;
    const ro = new ResizeObserver(() => { if (innerWidth < 1024) setVp(view()); });
    ro.observe(stage.current);
    return () => ro.disconnect();
  }, [blank]);
  const names = () => { const r = rosterNamesForPresent(), k = nameKey(className || ''); const c = r.find(x => nameKey(x.name) === k); return c ? c.names : []; };
  const groupsL = linkGroups(p, l, className), links = groupsL.flatMap(g => g.links);
  const ag = l.slides.find(s => s.layout === 'agenda'), items = ag ? rtParse(ag.body).filter(x => x.text.trim()) : [];
  const total = items.filter(item => !item.lvl).length;
  const go = d => setI(x => Math.max(0, Math.min(n - 1, x + d)));
  const toggle = k => setPanel(v => v === k ? '' : k);
  const pickName = () => { const ns = names(); setPick(ns.length ? ns[Math.floor(Math.random() * ns.length)] : ''); setPanel('pick'); };
  const makeGroups = sz => { setGsize(sz); setGroups(groupsOf(names(), sz)); setPanel('groups'); };
  const full = () => { try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if (box.current && box.current.requestFullscreen) box.current.requestFullscreen().catch(() => {}); } catch {} };
  const tick = j => setTicks(s => { const x = new Set(s); if (x.has(j)) x.delete(j); else x.add(j); return x; });
  // The timer lives on outside Present (plan/ptimer.js); here it is drawn, and its chip shows the time of day when none runs.
  useEffect(() => PT.subscribe(x => setTm(x ? { ...x } : null)), []);
  // the presenter's view counts the seconds she has been going; the bar's clock needs only the minute
  useEffect(() => { const id = setInterval(() => setNow(new Date()), out ? 1000 : 15000); return () => clearInterval(id); }, [out]); // not-words
  // Every slide small (O): the one on show is brought into view.
  useLayoutEffect(() => { const x = panel === 'overview' && box.current && box.current.querySelector('.pr-overview .on'); if (x && x.scrollIntoView) x.scrollIntoView({ block: 'center' }); }, [panel]);
  // Before the first paint, so a key pressed as soon as Present shows is not lost.
  useLayoutEffect(() => {
    const key = e => {
      const k = e.key, s = st.current;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e) && k !== 'Escape') return;
      if ((k === ' ' || k === 'Enter') && e.target?.closest?.('button,a[href]')) return;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === 'Escape') { stop(); if (s.blank) setBlank(false); else if (s.panel) setPanel(''); else if (s.typed) setTyped(''); else end(); return; }
      if (/^[0-9]$/.test(k)) {
        stop();
        if (s.panel === 'timer' && k !== '0') { PT.start(+k * 60); return; }
        if (s.panel === 'links') { const x = s.links[+k - 1]; if (x) window.open(x.url, '_blank', 'noopener'); return; }
        if (s.panel === 'groups' && +k >= 2) { makeGroups(+k); return; }
        setTyped(v => (v + k).slice(-3)); return;
      }
      if ((k === '+' || k === '=') && s.panel === 'timer') { stop(); PT.add(60); return; }
      if (k === '-' && s.panel === 'timer') { stop(); PT.add(-60); return; }
      if (k === 'Enter' && s.typed) { stop(); const m = +s.typed; setTyped(''); if (m >= 1 && m <= n) setI(m - 1); return; }
      if (k === 'Enter' && s.panel === 'overview') { stop(); setPanel(''); return; }
      if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'ArrowDown' || k === 'Enter') { if (e.target && e.target.closest && e.target.closest('.prpanel button')) return; stop(); go(1); return; }
      if (k === 'ArrowLeft' || k === 'PageUp' || k === 'ArrowUp' || k === 'Backspace') { stop(); go(-1); return; }
      if (k === 'Home') { stop(); setI(0); return; }
      if (k === 'End') { stop(); setI(n - 1); return; }
      const c = k.toLowerCase();
      if (c === 'n') { stop(); toggle('notes'); } else if (c === 'b' || c === '.') { stop(); setBlank(b => !b); } else if (c === 'a') { stop(); toggle('agenda'); }
      else if (c === 'l') { stop(); toggle('links'); } else if (c === 't') { stop(); toggle('timer'); } else if (c === 'p') { stop(); pickName(); }
      else if (c === 'g') { stop(); if (s.panel === 'groups') setPanel(''); else makeGroups(s.gsize); } else if (c === 'f') { stop(); if (e.view && e.view !== window) popFull(); else full(); }
      else if (c === 'w') { stop(); popOut(key); } else if (c === 'o') { stop(); toggle('overview'); }
    };
    st.current.key = key;
    const rs = () => setVp(view());
    window.addEventListener('keydown', key, true); window.addEventListener('resize', rs);
    try { if (box.current && box.current.requestFullscreen && !document.fullscreenElement) box.current.requestFullscreen().catch(() => {}); } catch {}
    const fs = () => { setIsFull(!!document.fullscreenElement); if (!document.fullscreenElement) setVp(view()); };
    document.addEventListener('fullscreenchange', fs);
    if (box.current) box.current.focus();
    // The class screen window closes with this page too (a reload, the tab closed), not left frozen on the projector; and the
    // screen stays awake while presenting, taken again when she comes back to the tab (src/planner/present.js).
    const gone = () => shut();
    window.addEventListener('pagehide', gone);
    let lock = null;
    const awake = () => { try { if (lock && !lock.released) return; if (document.visibilityState === 'visible' && navigator.wakeLock) navigator.wakeLock.request('screen').then(x => { lock = x; }, () => {}); } catch {} };
    awake(); document.addEventListener('visibilitychange', awake);
    return () => { shut(); window.removeEventListener('pagehide', gone); document.removeEventListener('visibilitychange', awake); try { if (lock) lock.release(); } catch {}
      window.removeEventListener('keydown', key, true); window.removeEventListener('resize', rs); document.removeEventListener('fullscreenchange', fs); };
  }, [l.id]);
  st.current.links = links; st.current.agenda = ticks.size ? [ticks.size, total] : null;
  // The class screen window: the slide drawn the same way, scaled to the window, kept in step below. F there (or its own button)
  // puts that window on its whole screen.
  function shut() { if (popTimer.current) { clearTimeout(popTimer.current); popTimer.current = 0; } popTimedOut.current = false; const w = pop.current; pop.current = null; setOut(false); try { if (w && !w.closed) w.close(); } catch {} }
  function popFull() { const w = pop.current; if (!w || w.closed) return; const d = w.document; try { if (d.fullscreenElement) d.exitFullscreen().catch(() => {}); else d.documentElement.requestFullscreen().catch(() => {}); } catch {} }
  function popOut(key) {
    if (pop.current && !pop.current.closed) return shut();
    let w = null; try { w = window.open('', 'gsClassScreen', 'popup,width=960,height=560'); } catch {}
    if (!w) return;
    const d = w.document;
    d.open(); d.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(l.title) + '</title><style>' + SLIDE_CSS + 'html,body{margin:0;height:100%;overflow:hidden;background:#000}#fit{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}#fs{position:fixed;right:12px;bottom:12px;z-index:2;font:14px system-ui,sans-serif;padding:6px 12px;border-radius:8px;border:0;background:rgba(255,255,255,.85);opacity:.2}#fs:hover,#fs:focus{opacity:1}:fullscreen #fs{display:none}@media(max-width:1023px) and (pointer:coarse){#fs{bottom:4px;min-height:40px;opacity:1}html:not(:fullscreen) #fit:has(+ #fs:not([hidden])){bottom:48px}}</style></head><body><div id="fit"></div><button id="fs" type="button"></button></body></html>'); d.close(); // not-words
    const fsb = d.getElementById('fs'); fsb.textContent = t('present.full'); fsb.setAttribute('data-popfull', '');
    fsb.hidden = !d.fullscreenEnabled || !d.documentElement.requestFullscreen;
    fsb.addEventListener('click', e => { e.stopPropagation(); popFull(); });
    d.addEventListener('keydown', key, true); w.addEventListener('resize', () => paint());
    d.addEventListener('click', () => go(1));
    pop.current = w; setOut(true); setPanel('notes');
    try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch {}
  }
  function paint(allowPending = false) {
    const w = pop.current; if (!w) return;
    if (w.closed) { shut(); return; }
    const fitEl = w.document.getElementById('fit'); if (!fitEl) return;
    const { i: at, blank: off } = st.current, sl = l.slides[at];
    if (off || !sl) { fitEl.innerHTML = ''; return; }
    engine(p);
    if (tplPending() && !allowPending && !popTimedOut.current) {
      if (!popTimer.current) {
        popTimer.current = setTimeout(() => { popTimer.current = 0; popTimedOut.current = true; paint(true); }, TPL_WAIT_MS);
        tplReady().then(() => { if (popTimer.current) { clearTimeout(popTimer.current); popTimer.current = 0; } paint(); });
      }
      return;
    }
    const wait = tplWaiting();
    const ex = sl.img && isExample(sl.img.src) ? sl.img.src : '', shown = ex ? { ...sl, img: { ...sl.img, src: exampleUrl(ex) || '' } } : sl;
    let html = ''; try { html = engine(p).slideHtml(shown, l, false); } catch (e) { console.error(e); }
    const k = Math.min(fitEl.clientWidth / 1280, fitEl.clientHeight / 720);
    fitEl.innerHTML = '<div style="width:' + Math.floor(1280 * k) + 'px;height:' + Math.floor(720 * k) + 'px;overflow:hidden;position:relative"><div class="ls-slide' + (wait ? ' tpl-wait' : '') + '" style="transform:scale(' + k + ');transform-origin:0 0">' + html + '</div></div>'; // not-words
    // long text made smaller to fit, as on her own screen (plan/slide.jsx; src/planner/present.js copies the fitted slide)
    try { engine(p).slideFit(fitEl.querySelector('.ls-slide'), 'show'); } catch (e) { console.error(e); }
  }
  useEffect(() => { paint(); }, [i, blank, out]);
  useEffect(() => onTpl(() => { popTimedOut.current = false; paint(); }), []);
  // Ending Present leaves a running timer in the corner of the app (plan/ptimer-float.jsx).
  function end() {
    try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch {}
    if (PT.timer()) PARTS.ptimer().then(m => m.showFloat()).catch(e => console.error(e));
    const ask = slot && slot.date === today() && l.slots?.some(s => sameSlot(s, slot)) && Date.now() - began.current >= 120000;
    onClose(st.current.i, ask ? { lesson: l, slot, slide: far.current + 1, agenda: st.current.agenda } : null);
  }
  useBack(true, end);
  const s = l.slides[i], cur = items.findIndex((x, j) => !x.lvl && !ticks.has(j)), big = PT.bigOn();
  const chip = tm ? (tm.done ? t('present.up') : mmss(tm.left)) : '', clock = date(now, { hour: 'numeric', minute: '2-digit' });
  const chipLabel = tm ? (tm.done ? t('present.up_clear') : t(tm.paused ? 'present.chip_go' : 'present.chip_pause', { time: mmss(tm.left) })) : '';
  let ln = 0;
  // The presenter's view: the slide takes the left of the window, as large as fits beside the column of her own things.
  const pv = out && !blank, wide = pv && !vp[2] ? Math.max(240, Math.floor(Math.min((vp[0] - 84) * .64, (vp[1] - 56) * 1280 / 720))) : size;
  const was = seen.current.was, shown = [...new Set([was, i, i + 1])].filter(j => j >= 0 && j < n).sort((a, b) => a - b);
  const gone = Math.max(0, Math.floor((now - began.current) / 1000));   // seconds since she began
  return <div class={'present' + (blank ? ' blank' : '') + (pv ? ' presenter' : '')} ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('plan.presenting', { title: l.title })}
    onClick={e => { if (!e.target.closest('button,a,input,label,.prbar,.prpanel,.pr-overview')) go(1); }}>
    {!blank && <div ref={stage} class="pr-cur">{shown.map(j => <div key={j} class={'prstage' + (j === i ? ' on' : j === was ? ' under' : ' pre')} aria-hidden={j === i ? undefined : 'true'} inert={j !== i}>
      <Slide slide={l.slides[j]} lesson={l} plan={p} width={wide} label={j === i ? t('plan.slide_of', { n: i + 1, of: n }) : undefined} /></div>)}</div>}
    {pv && <div class="pr-meta"><b title={t('present.clock')} data-raw>{clock}</b><span><Icon name="timer" /><span data-raw>{gone >= 3600 ? Math.floor(gone / 3600) + ':' + String(Math.floor(gone / 60) % 60).padStart(2, '0') + ':' + String(gone % 60).padStart(2, '0') : mmss(gone)}</span></span></div>}
    {pv && <div class="pr-next" aria-hidden="true"><small>{t('plan.next_slide')}</small>
      {i + 1 < n ? <Slide slide={l.slides[i + 1]} lesson={l} plan={p} width={320} fill /> : <span class="pr-end"><Icon name="check" size="lg" /></span>}</div>}
    {panel && panel !== 'overview' && !blank && <div class={'prpanel pr-' + panel} role="region" aria-label={t(PANEL[panel])}>
      {panel === 'notes' && (s.notes ? <p data-raw>{s.notes}</p> : <p class="mute">{t('plan.no_notes')}</p>)}
      {panel === 'agenda' && (total ? <ul class="pragenda">{items.map((x, j) => {
        const words = <span data-raw dangerouslySetInnerHTML={{ __html: rtInlineHtml(x.text) }} />;
        return <li>{x.lvl ? words : <button type="button" class={(ticks.has(j) ? 'done' : '') + (j === cur ? ' now' : '')} aria-pressed={String(ticks.has(j))} onClick={() => tick(j)} data-ag={j}><span class="bx" aria-hidden="true" />{words}</button>}</li>;
      })}</ul>
        : <><p class="mute">{t('plan.no_agenda')}</p><ol class="pragenda">{l.slides.map((x, j) => <li><button type="button" class={j === i ? 'now' : ''} onClick={() => setI(j)} data-goto={j}><span data-raw>{plain(x.title) || t('plan.slide_of', { n: j + 1, of: n })}</span></button></li>)}</ol></>)}
      {panel === 'links' && (groupsL.length ? groupsL.map(g => <><h3 data-raw>{g.label}</h3><ul class="prlinks">{g.links.map(x => { ln++; return <li><a href={x.url} target="_blank" rel="noopener" data-link={ln}>{ln <= 9 && <kbd>{ln}</kbd>}<span data-raw>{x.name}</span></a></li>; })}</ul></>) : <p class="mute">{t('plan.no_links')}</p>)}
      {panel === 'timer' && <TimerPanel tm={tm} onOwn={() => { const x = box.current && box.current.querySelector('[data-own="m"]'); if (x) x.focus(); }} />}
      {panel === 'pick' && (pick ? <p class="prpick" data-raw>{pick}</p> : <p class="mute">{t('plan.no_roster')}</p>)}
      {panel === 'groups' && (groups.length ? <div class="prgroups">{groups.map((g, j) => <div><b>{t('plan.group_n', { n: j + 1 })}</b><ul>{g.map(x => <li data-raw>{x}</li>)}</ul></div>)}</div> : <p class="mute">{t('plan.no_roster')}</p>)}
    </div>}
    {panel === 'overview' && !blank && <div class="pr-overview" role="region" aria-label={t('plan.all_slides')} onClick={e => { if (!e.target.closest('button')) setPanel(''); }}>
      {l.slides.map((x, j) => <button type="button" class={j === i ? 'on' : ''} aria-current={j === i ? 'true' : undefined} aria-label={t('plan.slide_n', { n: j + 1 })} onClick={() => { setI(j); setPanel(''); }} data-ov={j}>
        <Slide slide={x} lesson={l} plan={p} width={200} /><b aria-hidden="true">{j + 1}</b></button>)}</div>}
    {typed && <div class="prtyped" aria-live="polite">{t('plan.go_to_slide', { n: typed })}</div>}
    {tm && panel !== 'timer' && <button type="button" class={'prclock' + (big ? ' big' : '') + (tm.done ? ' done' : tm.paused ? ' paused' : '')} onClick={PT.press} aria-label={chipLabel} data-chip>{chip}{tm.paused && !tm.done && <small>{t('present.paused')}</small>}</button>}
    <div class="prbar" role="toolbar" aria-label={t('plan.presenting', { title: l.title })} onClick={e => { if (e.detail && box.current && !e.target.closest('[data-pb="timer"]')) box.current.focus({ preventScroll: true }); }}><span class="num">{t('plan.slide_of', { n: i + 1, of: n })}</span>
      <IconButton icon="chl" label={t('plan.prev_slide')} onClick={() => go(-1)} />
      <IconButton icon="chr" label={t('plan.next_slide')} onClick={() => go(1)} />
      <IconButton icon="todo" label={t('plan.pr_agenda')} kbd="A" aria-pressed={String(panel === 'agenda')} onClick={() => toggle('agenda')} data-pb="agenda" />
      <IconButton icon="timer" label={t('plan.pr_timer')} kbd="T" aria-expanded={String(panel === 'timer')} onClick={() => toggle('timer')} data-pb="timer" />
      <IconButton icon="people" label={t('plan.pr_pick')} kbd="P" onClick={pickName} data-pb="pick" />
      <IconButton icon="shuffle" label={t('plan.pr_groups')} kbd="G" onClick={() => panel === 'groups' ? setPanel('') : makeGroups(gsize)} data-pb="groups" />
      <IconButton icon="note" label={t('plan.pr_notes')} kbd="N" aria-pressed={String(panel === 'notes')} onClick={() => toggle('notes')} data-pb="notes" />
      <IconButton icon="seat" label={t('plan.all_slides')} kbd="O" aria-pressed={String(panel === 'overview')} onClick={() => toggle('overview')} data-pb="overview" />
      {links.length > 0 && <IconButton icon="link" label={t('plan.pr_links')} kbd="L" aria-expanded={String(panel === 'links')} onClick={() => toggle('links')} data-pb="links" />}
      <IconButton icon="eye" label={t('present.blank')} kbd="B" aria-pressed={String(blank)} onClick={() => setBlank(b => !b)} data-pb="blank" />
      <IconButton icon="slides" label={out ? t('plan.pr_out_close') : t('plan.pr_out')} kbd="W" onClick={() => popOut(st.current.key)} data-pb="out" />
      {(innerWidth >= 1024 || fullCan()) && <IconButton icon="arrow" label={isFull ? t('present.full_leave') : t('present.full')} kbd="F" onClick={full} data-pb="full" />}
      <span class="prtime num" title={t('present.clock')} data-raw>{clock}</span>
      <IconButton icon="x" label={t('plan.end_present')} onClick={end} /></div>
  </div>;
}
