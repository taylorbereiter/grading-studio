// The open papers' assignment and class, chosen while they are open. Loaded on its own (router.js PARTS.cardlink): papers on an
// assignment never need it.
//   Loose      the line under the top bar when the papers are on no assignment: their scores count in no gradebook until they are
//              linked. It can be put away for this download (gs.openSeen, where what the teacher has seen is kept).
//   LinkBox    the class's assignments still waiting for papers, the likeliest by name first, or a new one
//   ClassBox   which class the papers are from (src/app/screens.js #classSel), from the Setup menu
//   ClassPick  the same choice, in Student details for a folder on no roster (mark/stranger.jsx)
// Each is one step on the one undo list: what changed in the library and what changed on the open papers go back together.
import { h, Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { Button, IconButton, Dialog, Select, toast } from '../../ui/index.js';
import { state, use, setupOver } from '../../engines/gcore.js';
import * as E from '../../engines/gopen.js';
import { hash } from '../../engines/greport.js';
import { library } from '../../students/index.js';
import { prefs } from '../../students/prefs.js';
import { libraryChange } from '../../students/undo.js';
import * as undoList from '../../services/undo.js';
import { PARTS } from '../router.js';
import { libs } from './paper.js';
import { likelySet } from './arrive.js';
import * as C from './change.js';
import { t } from '../../i18n/t.js';
import './lines.js';
import './top-lines.js';
import './setup-lines.js';
import './arrive-lines.js';
import '../class/lines.js';

const uid = () => Math.random().toString(36).slice(2, 10);
const copy = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
const find = (l, id) => { for (const c of [...l.classes, l.loose]) for (const u of c.units || []) { const it = (u.items || []).find(x => x.id === id); if (it) return { c, u, it }; } return null; };
const classes = () => (state().lib && state().lib.classes) || [];
const clsOf = b => String(b.classId != null ? b.classId : (b.assignment && b.assignment.classId) || '');   // as batchClass reads it

// The library as it is saved now, put into the one the open papers use, so every part of the screen that holds it sees the change
function take() {
  const l = library.json(null), s = state().lib, b = state().batch; if (!l) return;
  for (const c of l.classes ||= []) { c.units ||= []; c.names ||= []; }
  l.loose ||= { id: '', units: [] }; l.loose.units ||= [];
  if (s) { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, l); } else use({ lib: l });
  if (b && b.assignment) { const f = E.findItem(b.assignment.id); if (f) b.assignment = f.it; }
}
// The papers listed by the roster again, with the same student on screen
function sorted(b) {
  const st = b.students[state().cur]; E.rosterSort();
  const i = Math.max(0, b.students.indexOf(st)); use({ cur: i }); C.changed(); C.reopen(i);
}
const undoable = msg => toast(msg, { undo: () => C.undo() });

/* ---------------- the class ---------------- */
// id: a class, or '' for none. The assignment's card moves with its papers, into a unit of the same name (src/app/screens.js #classSel).
async function setClass(id) {
  const b = state().batch, was = clsOf(b), a = b.assignment, k = classes().find(c => String(c.id) === id), to = k ? k.id : '';
  if (was === id) return;
  const back = b.classId, label = t('top.su_cls', { name: k ? k.name : t('setup.u_noclass') });
  const put = v => { if (state().batch !== b) return; take(); b.classId = v; sorted(b); };
  const also = { undo: () => put(back), redo: () => put(to) };
  if (a) await libraryChange(label, l => {
    const f = find(l, a.id), c = k ? l.classes.find(x => x.id === to) : (l.loose ||= { id: '', units: [] }); if (!f || !c) return;
    if (f.c !== c) { let u = (c.units ||= []).find(x => x.name === f.u.name); if (!u) c.units.push(u = { id: uid(), name: f.u.name, items: [] }); f.u.items.splice(f.u.items.indexOf(f.it), 1); u.items.push(f.it); }
    f.it.classId = to;
  }, true, also);
  else undoList.record({ label, ...also });
  put(to); undoable(label);
}
export function ClassPick({ onDone }) {
  const [busy, setBusy] = useState(false), b = state().batch, now = clsOf(b), known = classes().some(c => String(c.id) === now);
  const pick = async id => { setBusy(true); try { await setClass(id); onDone && onDone(); } catch (e) { console.error(e); toast(t('mark.cannot')); } setBusy(false); };
  return <><ul class="mk-mvlist" data-clspick>{classes().map(c => String(c.id)).concat('').map(id => { const c = classes().find(k => String(k.id) === id), on = c ? id === now : !known;
    return <li><Button variant="quiet" icon={on ? 'check' : c ? 'people' : 'x'} aria-pressed={on ? 'true' : 'false'} disabled={busy} onClick={() => (on ? onDone && onDone() : pick(id))} data-cls={id}>{c ? <span data-raw>{c.name}</span> : t('setup.u_noclass')}</Button></li>; })}</ul>
    <p class="mute small">{t('top.su_cls_say')}</p></>;
}
export function ClassBox({ onClose }) {
  return <Dialog open title={t('top.st_which')} onClose={onClose} actions={<Button onClick={onClose}>{t('common.cancel')}</Button>}><ClassPick onDone={onClose} /></Dialog>;
}

/* ---------------- the assignment ---------------- */
// These papers put on a card with none, as mark/open.js bringIn does for papers brought in on one: the card takes them and their
// rubric, or its own rubric goes on them. ask(): which rubric, when the two would score the work differently.
async function link(aid, ask) {
  take();
  const b = state().batch, f = E.findItem(aid); if (!f || f.it.batchId || b.assignment) return false;
  const mine = state().setup, theirs = copy(f.it.setup);
  let own = !theirs;   // own: the rubric on the papers goes on the card
  if (theirs && E.rubricsDiffer(theirs, mine) && E.workScored({ read: b.read, s: Object.fromEntries(b.students.map(st => [st.key, { g: st.grade }])) })) {
    const said = await ask(); if (!said) return false;
    own = said === 'b';
  }
  if (state().batch !== b) return false;
  const was = { name: b.name, classId: b.classId, goal: b.goal, quiz: copy(b.quiz) };
  const su = own ? mine : { ...setupOver(theirs), spot: mine.spot }, page = JSON.stringify([su.rubricPage, su.rubricPos]) !== JSON.stringify([mine.rubricPage, mine.rubricPos]);
  const put = async on => {
    if (state().batch !== b) return;
    take(); const g = E.findItem(aid); if (on && !g) return;
    b.assignment = on ? g.it : null; b.name = on ? g.it.name : was.name; b.classId = on && g.c.id ? g.c.id : was.classId;
    const q = on && g.it.quiz;
    b.goal = on && !was.goal && g.it.goal || was.goal; if (!b.goal) delete b.goal;
    b.quiz = q && q.made ? E.qmkFor(was.quiz, q) : q && !was.quiz ? copy(q) : copy(was.quiz); if (!b.quiz) delete b.quiz;
    if (su !== mine) {
      use({ setup: on ? su : mine });
      if (page) { await libs(); await E.applyRubricPage(); }
      b.students.forEach(st => state().refound(st));
    }
    sorted(b);
  };
  const label = t('arrive.ln_done', { name: f.it.name });
  await libraryChange(label, l => { const g = find(l, aid); if (!g || g.it.batchId) return; g.it.batchId = b.id; g.it.opened = Date.now(); if (own) g.it.setup = { ...copy(mine), spot: undefined }; }, true, { undo: () => put(false), redo: () => put(true) });
  const saved = find(library.json(null), aid); if (!saved || saved.it.batchId !== b.id) throw new Error('not linked');
  await put(true); undoable(label);
  return true;
}
export function LinkBox({ onClose }) {
  const b = state().batch, all = classes(), known = all.find(c => String(c.id) === clsOf(b));
  const [cls, setCls] = useState(known ? String(known.id) : all.length === 1 ? String(all[0].id) : ''), [asg, setAsg] = useState(null), [ask, setAsk] = useState(null), [busy, setBusy] = useState(false);
  const c = all.find(k => String(k.id) === cls), rows = c ? c.units.flatMap(u => u.items.map(it => ({ id: it.id, name: it.name, unit: u.name, free: !it.batchId && !it.typed }))).filter(x => x.free).reverse() : [];
  const best = likelySet(rows, b.name); if (best > 0) rows.unshift(rows.splice(best, 1)[0]);
  const go = async id => {
    setBusy(true);
    try { if (await link(id, () => new Promise(done => setAsk({ done: v => { setAsk(null); done(v); } })))) return onClose(); } catch (e) { console.error(e); toast(t('mark.cannot')); }
    setBusy(false);
  };
  // the new one goes in the class chosen here; ticked for others too, each class has a copy, and these papers go on this class's
  const made = (ok, id) => {
    setAsg(null); if (!ok || !id) return;
    const l = library.json(null), f = find(l, id), g = f && f.it.group, mine = l.classes.find(k => String(k.id) === cls), twin = g && mine && String(f.c.id) !== cls && mine.units.flatMap(u => u.items).find(x => x.group === g);
    go(twin ? twin.id : id);
  };
  if (ask) return <Dialog open title={t('mark.which_rubric')} onClose={() => ask.done(null)} actions={<><Button onClick={() => ask.done(null)}>{t('common.cancel')}</Button>
    <Button onClick={() => ask.done('b')} data-lnwork>{t('mark.with_work')}</Button><Button variant="primary" onClick={() => ask.done('a')} data-lncard>{t('mark.on_card')}</Button></>}><p>{t('mark.which_rubric_text')}</p></Dialog>;
  if (asg) return <asg.D lib={library.json(null)} it={null} classId={cls} named={b.name} onClose={made} />;
  return <Dialog open title={t('arrive.t_set')} onClose={onClose} actions={<><Button onClick={onClose}>{t('common.cancel')}</Button>
    <Button icon="plus" disabled={!c || busy} onClick={() => PARTS.asg().then(m => setAsg({ D: m.AssignmentDialog }), e => console.error(e))} data-lnnew>{t('class.as_new')}…</Button></>}>
    <div data-link>
      {(all.length > 1 || !c) && <Select label={t('class.as_class')} value={cls} onChange={setCls} data-lncls
        options={(c ? [] : [{ value: '', label: t('top.su_cls_none') }]).concat(all.map(k => ({ value: String(k.id), label: k.name })))} />}
      {rows.length > 0 && <ul class="mk-mvlist">{rows.map(x => <li><Button variant="quiet" icon="file" disabled={busy} onClick={() => go(x.id)} data-lnto={x.id}><span data-raw>{x.name}</span> <span class="mute" data-raw>{x.unit}</span></Button></li>)}</ul>}
      {c && !rows.length && <p class="mute" data-lnnone>{t('arrive.ln_none')}</p>}
    </div>
  </Dialog>;
}

// A download with a class and a type set for it in Grades counts there by itself (engines/gbook.js bkLoad), so there is nothing to say.
export function Loose() {
  const { batch: b, lib } = state(), KEY = hash('loose'), [box, setBox] = useState(false), [, again] = useState(0);
  const own = lib && lib.book && lib.book.dl && lib.book.dl[b.id];
  if (!classes().length || b.assignment || (own && own.type && clsOf(b)) || ((prefs.get('gs.openSeen', {}) || {})[b.id] || []).includes(KEY)) return null;
  const away = () => { const all = prefs.get('gs.openSeen', {}) || {}; all[b.id] = [...(all[b.id] || []), KEY]; prefs.set('gs.openSeen', all); again(n => n + 1); };
  return <div class="mk-loose" role="note" data-loose><span class="grow">{t('arrive.ln_say')}</span>
    <Button size="sm" title={t('arrive.ln_say')} onClick={() => setBox(true)} data-lnopen>{t('arrive.ln_go')}</Button>
    <IconButton icon="x" label={t('setup.op_close')} onClick={away} data-lnx />
    {box && <LinkBox onClose={() => setBox(false)} />}</div>;
}
