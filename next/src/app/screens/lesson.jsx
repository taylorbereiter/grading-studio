// A lesson (design screenshots 3, 3b, 13): Lesson, Slides and Edit views of one deck. Lesson reads like a plan: what the class will
// do today, the agenda, each slide with its notes, and beside it the class, the day, the sections that share it, the comments for
// the assistant and the files. Slides shows one slide large, arrow keys between them, with Present (the whole screen) one press away.
// Edit is the editor (lesson/edit.jsx). Every slide is drawn by the current Planner's own code (plan/slide.jsx).
//
// Draft / Ready / Taught are the lesson's own fields as the current Planner keeps them: ready is { at }, and taught adds the class's
// place to "taught" (src/planner/plfocus.js pfReady, src/planner/present.js). Every change saves through planning/write.js.
import { h, Fragment } from 'preact';
import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import { Segmented, Button, IconButton, Icon, EmptyState, Switch, Menu, toast } from '../../ui/index.js';
import { t, date } from '../../i18n/t.js';
import { href, go, from, current, parse, replaceHere } from '../router.js';
import { usePlan } from '../plan.js';
import { toneOf } from '../colors.js';
import { assistant } from '../../services/assistant.js';
import { register } from '../../services/shortcuts.js';
import { addCommand } from '../../services/commands.js';
import { engine, loadPlanPptx } from '../../planning/engine.js';
import { saveLesson, saveVersion } from '../../planning/write.js';
import { Slide } from '../plan/slide.jsx';
import { prSlotNow } from '../../engines/present.js';
import { stateOf, arrived, classOf, today, at, mins } from '../plan/lessons.js';
import { saveFailed } from '../plan/save.js';
import { Talk } from '../plan/talk.jsx';
import { PARTS } from '../router.js';
import { Materials } from '../plan/materials.jsx';
import { LessonMenu } from '../plan/lesson-menu.jsx';
import { AssistantSheet } from '../plan/assistant.jsx';
import '../plan/lines.js';
import { usePart } from '../parts.js';
import { startFocus } from '../focus/bus.js';
import { planCtx } from '../plan/ctx-on.js';

const VIEWS = ['lesson', 'slides', 'edit'];
const clone = x => JSON.parse(JSON.stringify(x));
const aiName = () => assistant().name || t('assistant.generic');
const sameSlot = (x, s) => x.classId === s.classId && x.date === s.date;
// The editor, Present and the lesson's tools come in their own files when first wanted (router.js PARTS).
const clock = s => { const m = /^(\d{1,2}):(\d\d)$/.exec(s || ''); return m ? date(new Date(2000, 0, 1, +m[1], +m[2]), { hour: 'numeric', minute: '2-digit' }) : ''; };
const lines = body => String(body || '').split('\n').map(x => x.replace(/^\s*(?:[•\-*]|\d+[.)])\s*/, '').trim()).filter(Boolean);
// Plain words of a slide line, without the Planner's **bold** and {red} marks.
const plain = s => String(s || '').replace(/\{\w+\}|\{\/\}|\*\*|__|\*/g, '').replace(/\\([*_{])/g, '$1');

// The slot this lesson is about when its address names none: today's (of two classes the one on now, or next), the next day's, or the
// last one taught.
function slotOf(p, l) {
  engine(p);
  const s = [...(l.slots || [])].sort((a, b) => a.date.localeCompare(b.date)), now = today();
  return prSlotNow({ ...l, slots: s }) || s.find(x => x.date > now) || s[s.length - 1] || null;
}
function periodOf(p, slot) {
  if (!slot) return null;
  const c = classOf(p, slot.classId); if (!c) return null;
  const dow = at(slot.date).getDay(), m = (c.meets || []).find(x => +x.dow === dow) || null;
  return { c, m };
}
// Presented from the page of one class while another class with this lesson is in the room: that class's.
function inRoom(p, l, slot) {
  engine(p);
  const s = prSlotNow({ ...l, slots: l.slots || [] }), m = s && (periodOf(p, s) || {}).m, d = new Date(), n = d.getHours() * 60 + d.getMinutes();
  return m && mins(m.start) - 10 <= n && n < (mins(m.end) || mins(m.start) + 45) ? s : slot;
}

// The lesson by its id, kept as she changes it here; read again when another window saves it. Saves go one at a time, each from
// the stored lesson it was made from: one that another window saved in between (within the 1.5 s her own saves keep the screen
// steady) is kept as a version first and she is told (audit hook H-017).
let overSay = null;
// save(change) also takes a function, given a copy of the lesson as it is now (an undo puts back only its own part).
function useLesson(p, id) {
  const [l, setL] = useState(null), mine = useRef(0), base = useRef({}), q = useRef(Promise.resolve()), pp = useRef(p), now = useRef();   // base: each lesson's own stored time
  pp.current = p; now.current = l;
  useEffect(() => {
    if (!p) return;
    const got = p.lessons.find(x => x.id === id) || null;
    if (!l || !got || got.id !== l.id || got.updated !== l.updated && Date.now() - mine.current > 1500) { setL(got); if (got) base.current[got.id] = got.updated || 0; }
  }, [p, id]);
  const save = useCallback(next => {
    if (typeof next == 'function') next = now.current && next(clone(now.current));
    if (!next) return Promise.resolve(null);
    // the last words of a lesson she has just left are saved to it, and the one on the page stays
    if (!now.current || now.current.id === next.id) { setL(now.current = next); mine.current = Date.now(); }
    const B = base.current, id = next.id;
    const behind = async s => { const E = engine(pp.current), say = overSay ? overSay() : ''; await saveVersion(s, say, E.snap, E.MAX_VERSIONS); if (say) toast(say); };
    return (q.current = q.current.then(async () => {
      try { const s = await saveLesson(next, { base: B[id] || 0, behind }); B[id] = s.updated; setL(cur => (cur && cur.id === s.id ? { ...cur, updated: s.updated, _file: s._file, _mod: s._mod, _sync: s._sync } : cur)); return s; }
      catch (e) { if (e && e.updated) B[id] = Math.max(B[id] || 0, e.updated); saveFailed(e); return null; }
    }));
  }, []);
  return [l, save];
}

function StateSeg({ l, slot, onSave }) {
  const s = slot ? stateOf(l, slot.classId, slot.date) : (l.ready ? 'ready' : 'draft');
  const pick = v => {
    if (v === s) return;
    // Made on the lesson as it is now: a note typed a moment ago is on it already. Off Taught, the class's place and its note go with
    // the word, so Undo puts them back.
    let gone = null, i = 0, was = null;
    onSave(n => {
      const ts = n.taught || []; i = slot ? ts.findIndex(x => sameSlot(x, slot)) : -1; was = n.ready;
      if (v === 'taught') { if (!slot || i >= 0) return null; const of = n.slides.length; n.taught = [...ts, { classId: slot.classId, date: slot.date, slide: of, of, note: '', at: Date.now() }]; return n; }
      if (v === 'ready') { n.ready = { at: Date.now() }; delete n.pending; if (n.status === 'review') n.status = ''; } else delete n.ready;
      if (i >= 0) [gone] = ts.splice(i, 1);
      if (n.taught && !n.taught.length) delete n.taught;
      return n;
    });
    if (gone) toast(t('plan.off_taught'), { undo: () => onSave(n => {
      const ts = n.taught || []; if (ts.some(x => sameSlot(x, slot))) return null;
      ts.splice(Math.min(i, ts.length), 0, gone); n.taught = ts; if (was) n.ready = was; else delete n.ready; return n;
    }) });
  };
  return <Segmented label={t('plan.lesson_state')} value={s} onChange={pick}
    options={[{ value: 'draft', label: t('plan.draft') }, { value: 'ready', label: t('plan.ready') }, { value: 'taught', label: t('plan.taught'), disabled: !slot }]} />;
}

async function download(p, l) {
  try {
    const E = engine(p), { buildPptx } = await loadPlanPptx(), blob = new Blob([buildPptx(l)], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = E.fileBase(l) + '.pptx'; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } catch (e) { console.error(e); toast(t('plan.pptx_failed')); }
}

function LessonView({ p, l, slot, per, onOpenSlide, onStep }) {
  const obj = l.slides.find(s => s.layout === 'objectives'), ag = l.slides.find((s, i) => i > 0 && s.layout === 'agenda');
  const rest = l.slides.map((s, i) => ({ s, i })).filter(x => x.s.layout !== 'title' && x.s !== ag);
  // Last time you taught it: the latest class it was taught to, where that class got to, and the note kept then.
  const last = (l.taught || []).filter(x => x && x.date && x.date <= today()).sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0)).pop();
  return <div class="lv">
    {obj && lines(obj.body).length > 0 && <section class="lsec" aria-labelledby="h-obj"><h2 id="h-obj" class="t3" data-raw>{obj.title || t('plan.today_you_will')}</h2>
      <ul class="obj">{lines(obj.body).map(x => <li data-raw>{plain(x)}</li>)}</ul></section>}
    {ag && lines(ag.body).length > 0 && <section class="lsec" aria-labelledby="h-ag"><h2 id="h-ag" class="t3">{t('plan.agenda')} {per && per.m && <small class="mute" data-raw>{t('plan.time_range', { from: clock(per.m.start), to: clock(per.m.end) })}</small>}</h2>
      <ol class="agenda">{lines(ag.body).map(x => <li data-raw>{plain(x)}</li>)}</ol></section>}
    {last && <section class="lsec last" aria-labelledby="h-last"><h2 id="h-last" class="t3">{t('plan.last_time')}</h2>
      <p><span data-raw>{classOf(p, last.classId)?.name || ''}</span> · <span data-raw>{date(at(last.date), { weekday: 'short', day: 'numeric', month: 'short' })}</span> {last.slide > 0 && <> · {last.slide >= last.of ? t('plan.got_to_end') : t('plan.got_to_n', { n: last.slide, of: last.of })}</>}</p>
      {last.note && <p class="mute" data-raw>{last.note}</p>}</section>}
    <section class="lsec" aria-labelledby="h-steps"><h2 id="h-steps" class="t3">{t('plan.slides_n', { n: l.slides.length })}</h2>
      <ol class="steps">{rest.map(({ s, i }) => <li class="step">
        <div class="stx"><div class="sth"><h3 data-raw>{plain(s.title) || t('plan.slide_n', { n: i + 1 })}</h3>
          <Menu label={t('plan.step_menu', { n: i + 1 })} items={[{ id: 'edit', label: t('common.edit'), icon: 'pen', onSelect: () => onStep('edit', i) }, { id: 'dup', label: t('plan.duplicate'), icon: 'copy', onSelect: () => onStep('dup', i) },
            { id: 'ask', label: t('plan.redo_with', { name: aiName() }), icon: 'assist', onSelect: () => onStep('ask', i) }, { id: 'del', label: t('common.remove'), icon: 'trash', disabled: l.slides.length < 2, onSelect: () => onStep('del', i) }]}
            trigger={q => <IconButton icon="dots" size="sm" label={t('plan.step_menu', { n: i + 1 })} {...q} data-step={i} />} /></div>
          {s.notes && <p class="notes" data-raw>{s.notes}</p>}
          {!s.notes && s.body && <p class="mute body" data-raw>{lines(s.body).slice(0, 3).map(plain).join(' · ')}</p>}</div>
        <button type="button" class="thumb" onClick={() => onOpenSlide(i)} aria-label={t('plan.open_slide', { n: i + 1 })} data-slide-i={i}>
          <Slide slide={s} lesson={l} plan={p} width={300} fill />
          {(s.talk || []).length > 0 && <span class="talkn"><Icon name="comment" size="xs" />{s.talk.length}</span>}
        </button>
      </li>)}</ol>
    </section>
  </div>;
}

function SlidesView({ p, l, cur, setCur, onAsk, onTool, onEdit, Tools, save }) {
  const s = l.slides[cur] || l.slides[0], strip = useRef();
  // The strip is one Tab stop; the arrow keys (the page's own slide keys) move along it and the focus follows.
  useEffect(() => { const o = strip.current, b = o?.querySelector('.on'); if (!b) return; if (o.contains(document.activeElement)) b.focus(); b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [cur]);
  return <div class="sv">
    <div class="stage" onDblClick={onEdit}><Slide slide={s} lesson={l} plan={p} width={1080} fill label={t('plan.slide_of', { n: cur + 1, of: l.slides.length })} /></div>
    <div class="svbar"><IconButton icon="chl" label={t('plan.prev_slide')} onClick={() => setCur(Math.max(0, cur - 1))} disabled={cur === 0} kbd="←" />
      <span class="num">{t('plan.slide_of', { n: cur + 1, of: l.slides.length })}</span>
      <IconButton icon="chr" label={t('plan.next_slide')} onClick={() => setCur(Math.min(l.slides.length - 1, cur + 1))} disabled={cur >= l.slides.length - 1} kbd="→" />
      <span class="grow" /><Button icon="assist" onClick={() => onAsk(cur)} data-focus="redo-slide">{t('plan.redo_with', { name: aiName() })}</Button>
      <Menu label={t('plan.slides_menu')} items={[{ id: 'final', label: t('plan.finished_pptx'), icon: 'slides', onSelect: () => onTool('finished') }, { id: 'zip', label: t('plan.download_all'), icon: 'download', onSelect: () => onTool('zip') }]}
        trigger={q => <IconButton icon="dots" label={t('plan.slides_menu')} {...q} data-focus="slides-menu" />} /></div>
    {s.notes && <p class="notes"><Icon name="note" size="sm" /><span data-raw>{s.notes}</span></p>}
    <ol class="slidestrip" ref={strip} aria-label={t('plan.all_slides')}>{l.slides.map((x, i) => <li><button type="button" tabIndex={i === cur ? 0 : -1} class={i === cur ? 'on' : ''} aria-current={i === cur ? 'true' : undefined} onClick={() => setCur(i)} aria-label={t('plan.slide_n', { n: i + 1 })} data-slide-i={i}>
      <Slide slide={x} lesson={l} plan={p} width={150} /></button></li>)}</ol>
    {Tools && <Tools.Shots p={p} l={l} i={cur} save={save} setCur={setCur} />}
  </div>;
}

function Side({ p, l, slot, per, onSave, onDownload, onAssistant, onTool, Sd, far, onSlot }) {
  const E = engine(p);
  // the other classes' days; another day of the same class (a lesson over two days) isn't sharing
  const theirs = x => slot && x.classId !== slot.classId, names = a => [...new Set(a.map(x => classOf(p, x.classId)?.name).filter(Boolean))].join(', ');
  const shared = (l.slots || []).filter(theirs);
  const partners = slot ? E.partnerSlots(slot.classId, slot.date) : [];
  const talk = (l.slides || []).reduce((n, s) => n + (s.talk || []).length, 0);
  const put = more => onSave(n => { n.slots = [...n.slots, ...more.filter(x => !n.slots.some(y => sameSlot(y, x)))].sort((a, b) => a.date.localeCompare(b.date)); return n; });
  const share = on => {
    if (on) return put(partners);
    onSave(n => { n.slots = n.slots.filter(x => !theirs(x)); return n; });
    toast(t('plan.taken_off', { name: names(shared) }), { undo: () => put(shared) });
  };
  return <aside class="lside">
    {Sd && <Sd.Classes p={p} l={l} />}
    {(shared.length > 0 || partners.length > 0) && <section>
      <Switch label={shared.length ? t('plan.shared_on') : t('plan.also_give', { names: names(partners) })} checked={shared.length > 0} onChange={share} />
    </section>}
    <Materials p={p} l={l} slot={slot} onSave={onSave} onTool={onTool} More={Sd} />
    {Sd && slot && slot.date <= today() && <Sd.AfterClass p={p} l={l} slot={slot} onSave={onSave} far={far} onSlot={onSlot} />}
    {Sd && <Sd.Taught p={p} l={l} save={onSave} />}
    <section><h2 class="sub">{t('plan.comments_for', { name: aiName() })}</h2>
      <p class="mute">{t('plan.n_lesson_comments', { n: (l.talk || []).length })} · {t('plan.n_slide_comments', { n: talk })}</p>
      <Talk talk={l.talk || []} ai={aiName()} label={t('plan.comments_for', { name: aiName() })} onChange={v => { const n = clone(l); if (v.length) n.talk = v; else delete n.talk; onSave(n); }} /></section>
    <div class="acts"><Button icon="assist" onClick={onAssistant} data-focus="assistant">{t('plan.work_with', { name: aiName() })}</Button><Button icon="download" onClick={onDownload}>{t('plan.download_slides')}</Button></div>
  </aside>;
}

// Where the arrow at the top goes, named: the class's own name only for its class page.
const PLACES = { mark: 'plan.assignments', time: 'nav.time', home: 'nav.home', calendar: 'nav.calendar', todo: 'nav.todo', library: 'nav.library', school: 'nav.school', settings: 'nav.settings', help: 'nav.help', more: 'nav.more' };
function placeOf(path, classes) {
  const r = parse(path), c = r.chunk === 'class' && (classes || []).find(k => (k.id || '-') === r.params.id);
  return c && !c.loose ? <span data-raw>{c.name}</span> : t(PLACES[r.chunk === 'mark' || r.chunk === 'time' ? r.chunk : r.nav] || 'nav.classes');
}

export default function LessonPage({ route, classes }) {
  const p = usePlan(), back = useRef('calendar');
  if (from && !/^(lesson|plan)\//.test(from)) back.current = from;   // kept from view to view of the lesson; plan/… only opens one
  const [l, save] = useLesson(p, route.params.id);
  const [cur, setCur] = useState(0), [presenting, setPresenting] = useState(false), [asking, setAsking] = useState(false), [redo, setRedo] = useState(null);
  const [tool, setTool] = useState(null), [beside, setBeside] = useState(false);
  const view = VIEWS.includes(route.params.view) ? route.params.view : 'lesson';
  // the class and day in the address stay with it from view to view
  const { cls, day } = route.params, met = useRef(null), [far, setFar] = useState(null);
  const setView = v => day ? go('lesson', route.params.id, v, cls, day) : go('lesson', route.params.id, v === 'lesson' ? '' : v), editing = () => setView(current().params.view === 'edit' ? 'lesson' : 'edit');   // by the address now: a key can come before the page is drawn again
  // Present is fetched with the page, so F5 shows it at once; the lesson's tools too; the editor when the Edit view opens; Beside when opened.
  const PresentMod = usePart('present'), Tools = usePart('tools'), EditMod = usePart('edit', view === 'edit'), Side2 = usePart('beside', beside), Pf = usePart('pfolder', arrived(l)), Sd = usePart('side2');
  if (Sd) overSay = Sd.otherWindow;
  const ask = i => { setRedo(typeof i === 'number' ? i : null); setAsking(true); };
  // Planned from the Calendar "with your assistant": the assistant sheet opens on arrival, once.
  useEffect(() => { try { if (l && sessionStorage.getItem('gsn.ask') === l.id) { sessionStorage.removeItem('gsn.ask'); ask(); }
    // a search hit (plan/search.jsx): the lesson opened at its slide or its document
    const at = l && JSON.parse(sessionStorage.getItem('gsn.at') || 'null'); if (at && at.id === l.id) { sessionStorage.removeItem('gsn.at'); if (at.doc) setTool({ name: 'doc', arg: at.doc }); else if (at.slide >= 0) { setCur(at.slide); setView('slides'); } } } catch { } }, [l && l.id]);
  useEffect(() => {
    if (l && l.id === route.params.id) setPresenting(route.params.view === 'present');
  }, [l && l.id, route.path]);
  const dl = () => (l.final && Tools ? (Tools.finFresh(l) ? Tools.downloadFinal(l) : setTool({ name: 'which' })) : download(p, l));
  // A tool from a menu: the ones that are only a download run at once, the others open their sheet.
  const onTool = (name, arg) => {
    if (!Tools) return;
    if (name === 'share') return Tools.shareSave(p, l);
    if (name === 'zip') return Tools.downloadAll(p, l);
    if (name === 'beside') return setBeside(b => !b);
    if (name === 'newdoc') return Tools.newDoc(p, l, save).then(id => setTool({ name: 'doc', arg: id }), saveFailed);
    if (name === 'editdocx') return PARTS.docxin().then(m => m.editCopy(p, l, arg, save)).then(id => id && setTool({ name: 'doc', arg: id }), saveFailed);
    if (name === 'dl') return PARTS.docxin().then(m => m.download(arg)).catch(saveFailed);
    setTool({ name, arg });
  };
  // A slide made elsewhere (a video from Beside) goes after the one she is on.
  const addSlide = sl => { const n = clone(l), at2 = Math.min(cur, n.slides.length - 1) + 1; n.slides.splice(at2, 0, sl); save(n); setCur(at2); toast(t('plan.slide_added')); };
  const onStep = (what, i) => {
    if (what === 'edit') { setCur(i); return setView('edit'); }
    if (what === 'ask') return ask(i);
    const n = clone(l), E = engine(p);
    if (what === 'dup') { n.slides.splice(i + 1, 0, { ...clone(l.slides[i]), id: E.lid(), talk: [] }); save(n); return toast(t('plan.slide_duplicated')); }
    if (what === 'del' && n.slides.length > 1) { const [gone] = n.slides.splice(i, 1); save(n); toast(t('plan.slide_removed'), { undo: () => save(b => !b.slides.some(x => x.id === gone.id) && (b.slides.splice(Math.min(i, b.slides.length), 0, gone), b)) }); }
  };
  // Right-click on the lesson page (src/planner/extras.js ctxOpen): a comment for the assistant on that slide, on the lesson with the
  // words selected or clicked, or any of them put in the assistant's box (plan/ctx.jsx).
  const onContext = e => planCtx(e, { p, l, save, cur, where: { k: 'lesson', v: l.title || '' } });
  useEffect(() => {
    if (!l) return;
    const n = l.slides.length, step = d => setCur(c => Math.max(0, Math.min(n - 1, c + d)));
    const offs = [
      register({ id: 'slide-next', keys: ['arrowright', 'pagedown'], label: 'plan.next_slide', when: () => view === 'slides' && !presenting, run: () => step(1) }),
      register({ id: 'slide-prev', keys: ['arrowleft', 'pageup'], label: 'plan.prev_slide', when: () => view === 'slides' && !presenting, run: () => step(-1) }),
      register({ id: 'present', keys: 'f5', label: 'plan.present', inInputs: true, run: () => setPresenting(true) }),
      // E opens the editor, and from the editor goes back to the lesson (a box on the slide that has the keyboard takes the letter)
      register({ id: 'lesson-edit', keys: 'e', label: 'plan.edit_lesson', when: () => !presenting, run: editing }),
      addCommand({ id: 'lesson-present', label: () => t('plan.present_this'), group: t('cmd.group_do'), icon: 'play', run: () => setPresenting(true) }),
      addCommand({ id: 'lesson-assistant', label: () => t('plan.work_with', { name: aiName() }), group: t('cmd.group_do'), icon: 'assist', run: () => ask() }),
      addCommand({ id: 'lesson-download', label: () => t('plan.download_slides'), group: t('cmd.group_do'), icon: 'download', run: dl }),
      addCommand({ id: 'lesson-beside', label: () => t('plan.beside'), group: t('cmd.group_do'), icon: 'book', run: () => setBeside(b => !b) }),
    ];
    return () => offs.forEach(f => f());
  }, [l && l.id, l && l.slides.length, l && l.final && l.final.id, view, presenting, !!Tools]);
  if (!p) return <div class="page"><div class="loading" aria-busy="true" /></div>;
  if (!l) return <div class="page"><header class="ph"><h1>{t('plan.lesson')}</h1></header><EmptyState icon="warn" title={t('plan.lesson_gone')} action={<a class="btn" href={href('calendar')}>{t('nav.calendar')}</a>} /></div>;
  // A calendar link selects the exact meeting. Older class-only links refer to today.
  // One it is no longer on (moved since) is not presented as that class's; the page itself shows the lesson's own next one.
  const named = day && l.slots?.find(s => s.classId === cls && s.date === day), atOnce = route.params.view === 'present';
  const slot = named || (cls && !day ? { classId: cls, date: today() } : slotOf(p, l));
  const showSlot = s => replaceHere(href('lesson', l.id, view, s.classId, s.date));
  // Presented: the page is that class's now, and knows how far it got.
  const presented = () => { setPresenting(false); const r = met.current; met.current = null; if (r && r.slot) { setFar(r); if (!sameSlot(r.slot, slot) && l.slots.some(s => sameSlot(s, r.slot))) showSlot(r.slot); } };
  const per = periodOf(p, slot);
  const n = l.slides.length;
  return <div class={'page lessonpage' + (beside ? ' with-beside' : '')} data-view={view} onContextMenu={onContext} onDragOver={e => Sd?.pageOver(e)} onDrop={e => Sd?.pageDrop(e, p, l, save, Tools)}>
    <header class="lh">
      <div class="crumbs"><a class="link" href={'#/' + back.current} data-focus="lesson-back"><Icon name="back" size="sm" />{placeOf(back.current, classes)}</a></div>
      <Segmented label={t('plan.lesson_view')} value={view} onChange={setView} options={[{ value: 'lesson', label: t('plan.lesson') }, { value: 'slides', label: t('plan.slides') }, { value: 'edit', label: t('common.edit') }]} />
      <IconButton icon="book" label={t('plan.beside')} state={beside ? 'on' : undefined} aria-pressed={String(beside)} onClick={() => setBeside(!beside)} data-focus="beside" />
      <LessonMenu p={p} l={l} save={save} slot={slot} onSlot={s => day && showSlot(s)} onTool={onTool} extra={Sd?.slotItems(p, l, save) || []} />
    </header>
    {per && slot && <p class="mute when"><span class="dot" style={{ '--cc': toneOf(per.c.color) }} /><span data-raw>{per.c.name}</span> <span data-raw>{date(at(slot.date), { weekday: 'short', day: 'numeric', month: 'short' })}{per.m ? ', ' + (per.m.label ? per.m.label + ', ' : '') + clock(per.m.start) : ''}</span></p>}
    <h1 class="lt" data-raw>{l.title || t('plan.untitled')}</h1>
    {Tools && <Tools.VariantBar p={p} l={l} save={save} />}
    {Pf && arrived(l) && <Pf.Arrived p={p} l={l} save={save} />}
    <div class="lbar"><StateSeg l={l} slot={slot} onSave={save} /><span class="mute">{t('plan.n_slides', { n })}</span><span class="grow" />
      {!l.ready && <Button icon="timer" onClick={() => startFocus('les:' + l.id)} data-focus="lesson-focus">{t('plan.focus_lesson')}</Button>}
      <Button icon="pen" onClick={editing} data-focus="edit-lesson">{t(view === 'edit' ? 'plan.edit_done' : 'plan.edit_lesson')}</Button>
      <Button variant="primary" icon="play" onClick={() => setPresenting(true)} data-focus="present">{t('plan.present')}</Button></div>
    <div class={'lgrid' + (view !== 'lesson' ? ' edit' : '')}>
      <div class="lmain">
        {view === 'lesson' && <LessonView p={p} l={l} slot={slot} per={per} onOpenSlide={i => { setCur(i); setView('slides'); }} onStep={onStep} />}
        {view === 'slides' && <SlidesView p={p} l={l} cur={Math.min(cur, n - 1)} setCur={setCur} onAsk={ask} onTool={onTool} onEdit={() => setView('edit')} Tools={Tools} save={save} />}
        {view === 'edit' && (EditMod ? <EditMod.default key={l.id} p={p} l={l} cur={cur} setCur={setCur} save={save} ai={aiName()} onAsk={ask} /> : <div class="loading" aria-busy="true" />)}
      </div>
      {view === 'lesson' && <Side Sd={Sd} p={p} l={l} slot={slot} per={per} onSave={save} onDownload={dl} onAssistant={() => ask()} onTool={onTool} far={far} onSlot={showSlot} />}
    </div>
    {Sd && <><Sd.SlotSheet p={p} l={l} save={save} /><Sd.Comments l={l} ai={aiName()} save={save} onGo={i => onStep('edit', i)} /><Sd.TaughtAdd p={p} l={l} save={save} /><Sd.AtlasSheet p={p} l={l} save={save} /></>}
    {beside && Side2 && <Side2.default p={p} l={l} save={save} onClose={() => setBeside(false)} onSlide={addSlide} />}
    <AssistantSheet key={asking ? 'a' + redo : 'x'} p={p} l={l} open={asking} slide={redo} onClose={() => { setAsking(false); setRedo(null); }} save={save} />
    {Tools && tool && <Tools.default name={tool.name} arg={tool.arg} p={p} l={l} slot={slot} save={save} onClose={() => setTool(null)} />}
    {presenting && l.id === route.params.id && PresentMod && <PresentMod.Session key={route.path} p={p} l={l} slot={atOnce && day ? named || undefined : named ? inRoom(p, l, slot) : slot} explicitClass={cls} explicitDay={day} start={view === 'lesson' ? null : cur} onSlide={setCur} onReached={r => (met.current = r)} onClose={presented} />}
  </div>;
}
