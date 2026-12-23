// Settings > Timetable (design: settings, planning group): the classes and when they meet, each class's one colour, days off,
// school events, the semester, and the teacher's slide rules. All of it is the current Planner's own setup record (gs-lessons kv
// "setup", src/planner/lessons.js setup dialog and deck rules), changed here and saved as one with Save, as the Planner saves it;
// a linked Planner folder gets timetable.json too. The slide template, its name and the teacher profile are kept as they are.
import { h, Fragment } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import { Card, Button, IconButton, TextInput, Select, Switch, Dialog, toast, EmptyState } from '../../ui/index.js';
import { t, date } from '../../i18n/t.js';
import { href, PARTS } from '../router.js';
import { usePlan } from '../plan.js';
import { saveKv } from '../../planning/write.js';
import { plannerKv, nameKey } from '../../planning/plan.js';
import { classesForHome } from '../../crossings.js';
import { breaksOf, daysOf, nextMeet } from '../plan/daysoff.js';
import { saveFailed } from '../plan/save.js';
import '../plan/lines.js';
import '../plan/cal-lines.js';
import { DriveButton } from '../drive-button.jsx';

// The colours a class can have: the current Planner's unit colours (src/planner/units.js UNIT_COLORS). Shown as the theme's own.
export const CLASS_COLORS = ['#1F6FB2', '#7B3FC4', '#B71E42', '#0E7C66', '#B35C00', '#3D5A80', '#8E3B8A', '#2F6B2F'];
const DOWS = [1, 2, 3, 4, 5, 6, 0];
const ADD = ['content', 'twocol', 'text', 'steps', 'discuss', 'warmup', 'exit', 'objectives', 'passage', 'vocab', 'picture', 'textpic', 'fullpic', 'picprompt', 'video'];
const ADD_LINE = { content: 'plan.layout_content', twocol: 'plan.layout_twocol', text: 'plan.layout_text', steps: 'plan.layout_steps', discuss: 'plan.layout_discuss', warmup: 'plan.layout_warmup',
  exit: 'plan.layout_exit', objectives: 'plan.layout_objectives', passage: 'plan.layout_passage', vocab: 'plan.layout_vocab', picture: 'plan.layout_picture', textpic: 'plan.layout_textpic', fullpic: 'plan.layout_fullpic', picprompt: 'plan.layout_picprompt', video: 'plan.layout_video' };
const copy = x => JSON.parse(JSON.stringify(x));
// The setup as this page shows it: a break in its days off is one row (plan/daysoff.js).
const shown = s => { const d = copy(s || { classes: [] }); if (d.daysOff) d.daysOff = breaksOf(d.daysOff); return d; };
const withDays = d => (d.daysOff ? { ...d, daysOff: daysOf(d.daysOff, d.classes) } : d);
// The same class name, as the calendar matches the two; a name with no a to z in it as it is written.
const nameOf = s => nameKey(s) || String(s || '').trim().toLowerCase();
// Her changes to the timetable, put over what is stored now: My setup, the Planner folder or another window may have changed it
// while she was editing (rebuild/audit/hooks.md H-015). A part she changed is hers; a part she left alone keeps the newer one; a
// class she added or removed is added or removed, and a class added elsewhere stays.
export function mergeSetup(base, mine, now) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (!now || !Array.isArray(now.classes)) return copy(mine);
  const out = copy(now);
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) if (k !== 'classes' && !same(base[k], mine[k])) { if (mine[k] === undefined) delete out[k]; else out[k] = copy(mine[k]); }
  const b = new Map((base.classes || []).map(c => [c.id, c])), m = new Map((mine.classes || []).map(c => [c.id, c])), changed = id => m.has(id) && !same(b.get(id), m.get(id));
  const cls = out.classes.filter(c => !(b.has(c.id) && !m.has(c.id))).map(c => changed(c.id) ? copy(m.get(c.id)) : c);
  for (const c of mine.classes || []) if (!cls.some(x => x.id === c.id) && (!b.has(c.id) || changed(c.id))) cls.push(copy(c));
  out.classes = cls;
  return out;
}
const nid = () => 'c' + Math.random().toString(36).slice(2, 8);
const dayName = d => date(new Date(2024, 0, 7 + d), { weekday: 'long' });
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '');

// The teacher's slide template (src/planner/lessons.js readTemplate): a .pptx or .potx with a Title Slide and a Title and Content
// layout, kept in the setup as base64 for Download slides.
async function readTemplate(file) {
  if (!file) return null;
  const say = m => { toast(m); return null; };
  if (!/\.(pptx|potx)$/i.test(file.name)) return say(t('plan.tpl_not_pptx'));
  if (file.size > 40 * 1024 * 1024) return say(t('plan.tpl_too_big'));
  const u8 = new Uint8Array(await file.arrayBuffer());
  const [{ unzipSync }, { tplLayouts }] = await Promise.all([import('fflate'), import('../../engines/planpptx.js')]);
  let z; try { z = unzipSync(u8); } catch { return say(t('plan.tpl_cant_open')); }
  if (!z['ppt/presentation.xml']) return say(t('plan.tpl_cant_open'));
  const lay = tplLayouts(z);
  if (!lay.title || !lay.content) return say(t('plan.tpl_needs_layouts'));
  let b = ''; for (let i = 0; i < u8.length; i += 0x8000) b += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return { b64: btoa(b), name: file.name.replace(/\.(pptx|potx)$/i, '').slice(0, 120) };
}

// Days off and events can run over several days: "to" is the last one. New dates make the row's days again.
function Dates({ list, onChange, label, add, to }) {
  const put = (i, patch) => onChange(list.map((y, j) => { if (j !== i) return y; const n = { ...y, ...patch }; if (!('label' in patch)) delete n.days; return n; }));
  return <div class="dlist">{list.map((x, i) => <div class="drow">
    <TextInput label={t('plan.date')} type="date" value={x.date} onInput={v => put(i, { date: v })} />
    <TextInput label={t('cal.date_to')} type="date" value={x.to || ''} onInput={v => put(i, { to: v })} {...{ [to]: '' }} />
    <TextInput label={label} value={x.label} onInput={v => put(i, { label: v })} />
    <IconButton icon="trash" label={t('common.delete')} onClick={() => onChange(list.filter((_, j) => j !== i))} /></div>)}
    <div><Button size="sm" icon="plus" onClick={() => onChange([...list, { date: '', label: '' }])}>{add}</Button></div></div>;
}

function ClassCard({ c, onChange, onRemove }) {
  const set = patch => onChange({ ...c, ...patch });
  const meet = (i, patch) => set({ meets: c.meets.map((m, j) => j === i ? { ...m, ...patch } : m) });
  return <Card>
    <div class="ccrow"><span class="dot big" style={{ '--cc': c.color }} />
      <TextInput label={t('plan.class_name')} value={c.name} onInput={v => set({ name: v })} />
      <TextInput label={t('plan.course')} hint={t('plan.course_hint')} value={c.course || ''} onInput={v => set({ course: v })} />
      <IconButton icon="trash" label={t('plan.remove_class')} onClick={onRemove} /></div>
    <div class="ccsw" role="radiogroup" aria-label={t('plan.class_colour')}>{CLASS_COLORS.map((x, i) => <button type="button" role="radio" aria-checked={String(c.color.toLowerCase() === x.toLowerCase())}
      aria-label={t('plan.colour_n', { n: i + 1 })} style={{ '--cc': x }} onClick={() => set({ color: x })} />)}
      <label class="ccany" style={{ '--cc': c.color }}><input type="color" value={/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#1F6FB2'} aria-label={t('cal.any_colour')} onInput={e => set({ color: e.currentTarget.value })} data-any-colour /></label></div>
    <h3 class="sub">{t('plan.meets')}</h3>
    {c.meets.map((m, i) => <div class="mrow">
      <Select label={t('plan.day')} value={String(m.dow)} options={DOWS.map(d => ({ value: String(d), label: dayName(d) }))} onChange={v => meet(i, { dow: +v })} data-raw />
      <TextInput label={t('plan.starts')} type="time" value={m.start} onInput={v => meet(i, { start: v })} />
      <TextInput label={t('plan.ends')} type="time" value={m.end} onInput={v => meet(i, { end: v })} />
      <TextInput label={t('plan.period_label')} value={m.label || ''} onInput={v => meet(i, { label: v })} />
      <IconButton icon="trash" label={t('plan.remove_meeting')} onClick={() => set({ meets: c.meets.filter((_, j) => j !== i) })} /></div>)}
    <div class="addmeet"><Button size="sm" icon="plus" onClick={() => set({ meets: [...c.meets, nextMeet(c.meets)] })}>{t('plan.add_meeting')}</Button></div>
  </Card>;
}

// What she changed and didn't save is saved when she leaves the page (another screen, or the window closing), as Save would.
async function keep(base, d) {
  const next = mergeSetup(base, d, await plannerKv('setup'));
  next.classes = next.classes.map(c => ({ ...c, name: c.name.trim(), course: (c.course || '').trim(), meets: c.meets.filter(m => /^\d\d:\d\d$/.test(m.start)).map(m => ({ dow: +m.dow, start: m.start, end: m.end || '', label: (m.label || '').trim() })) }));
  const ev = (next.events || []).filter(x => isDate(x.date)).map(x => ({ date: x.date, ...(isDate(x.to) && x.to > x.date ? { to: x.to } : {}), label: (x.label || '').trim() })), off = daysOf(next.daysOff, next.classes);
  for (const [k, v] of [['daysOff', off], ['events', ev]]) if (v.length) next[k] = v; else delete next[k];
  for (const k of ['semStart', 'semEnd']) if (!isDate(next[k])) delete next[k];
  await saveKv('setup', next);
  return next;
}
// Saved: and any lesson that has no class on its day any more is said, never left to be missed (plan/card-menu.jsx).
const said = (was, next) => { toast(t('plan.timetable_saved')); return PARTS.calx().then(m => m.sayStranded(withDays(was), next)).catch(e => console.error(e)); };
export function TimetableSettings() {
  const p = usePlan();
  const [d, setD] = useState(null), [base, setBase] = useState(null), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false);
  const now = useRef({}); now.current = { d, base, dirty };
  useEffect(() => { if (p && !dirty) { const s = shown(p.setup); setD(s); setBase(copy(s)); } }, [p]);
  // The gradebook's classes that are not on the timetable yet: added by name, so only their times are left to give.
  const [mine, setMine] = useState([]), [sure, setSure] = useState(null);
  useEffect(() => { classesForHome().then(all => setMine(all.filter(c => !c.loose && c.name).map(c => String(c.name))), e => console.error(e)); }, []);
  useEffect(() => {
    // a class left with no name keeps the name it had, and a new one with none is left out
    const leave = () => {
      const { d, base, dirty } = now.current; if (!dirty || !d || !base) return;
      now.current = { ...now.current, dirty: false };
      const had = new Map((base.classes || []).map(c => [c.id, c]));
      const mine = { ...d, classes: (d.classes || []).map(c => (c.name.trim() ? c : had.has(c.id) ? { ...c, name: had.get(c.id).name } : null)).filter(Boolean) };
      keep(base, mine).then(next => said(base, next), saveFailed);
    };
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); leave(); };
  }, []);
  if (!p || !d) return <div class="loading" aria-busy="true" />;
  const put = next => { setD(next); setDirty(true); };
  const deck = d.deck || {};
  const setDeck = patch => { const n = { ...deck, ...patch }; for (const k of Object.keys(n)) if (n[k] == null) delete n[k]; const next = { ...d, deck: n }; if (!Object.keys(n).length) delete next.deck; put(next); };
  const bad = (d.classes || []).some(c => !c.name.trim()) ? t('plan.needs_name') : '';
  const save = async () => {
    if (bad) return toast(bad);
    setBusy(true);
    try {
      const next = await keep(base, d);
      now.current.dirty = false; const s = shown(next); setD(s); setBase(copy(s)); setDirty(false); said(base, next);
    } catch (e) { saveFailed(e); } finally { setBusy(false); }
  };
  // a setup file put in place of the timetable: what she had changed here goes only once one is read
  const loaded = async () => { const s = shown(await plannerKv('setup')); setD(s); setBase(copy(s)); setDirty(false); };
  const file = async how => { const S = await PARTS.setupFile(); if (how === 'save') S.saveSetupFile(withDays(d), p); else S.loadSetupFile(loaded); };
  const addClass = name => put({ ...d, classes: [...(d.classes || []), { id: nid(), name, course: '', color: CLASS_COLORS[(d.classes || []).length % 8], meets: [] }] });
  // all of them in one press while the timetable has none, or one at a time under it
  const missing = mine.filter(n => !(d.classes || []).some(c => nameOf(c.name) === nameOf(n)));
  // A class with lessons is asked about first: they lose their place on the timetable.
  const lessonsOf = c => (p.lessons || []).filter(l => (l.slots || []).some(s => s.classId === c.id)).length;
  const drop = c => { setSure(null); put({ ...d, classes: d.classes.filter(x => x !== c) }); };
  return <div class="ttset">
    <div class="row gap"><Button size="sm" variant="quiet" icon="download" onClick={() => file('save')} data-setup-save>{t('cal.setup_save')}</Button>
      <Button size="sm" variant="quiet" icon="upload" onClick={() => file('load')} data-setup-load>{t('cal.setup_load')}</Button></div>
    {!(d.classes || []).length && <EmptyState icon="cal" title={t('home.no_timetable')} text={t('plan.no_timetable_text')}
      action={missing.length > 0 && <Button variant="primary" onClick={() => put({ ...d, classes: missing.map((n, i) => ({ id: nid(), name: n.trim(), course: '', color: CLASS_COLORS[i % 8], meets: [] })) })} data-ttmine>{t('plan.tt_use_mine', { names: missing.map(n => n.trim()).join(', ') })}</Button>} />}
    {(d.classes || []).length > 0 && <div class="ttclasses">{d.classes.map((c, i) => <ClassCard c={c} onChange={x => put({ ...d, classes: d.classes.map((y, j) => j === i ? x : y) })} onRemove={() => (lessonsOf(c) ? setSure(c) : drop(c))} />)}</div>}
    <div class="ttadd">{missing.map(n => <Button icon="plus" onClick={() => addClass(n)} data-add-mine={n}>{t('plan.add_named', { name: n })}</Button>)}
      <Button icon="plus" onClick={() => addClass('')} data-focus="add-class">{t('plan.add_class')}</Button></div>
    <Dialog open={!!sure} title={t('plan.remove_class')} onClose={() => setSure(null)}
      actions={<><Button onClick={() => setSure(null)}>{t('common.cancel')}</Button><Button variant="primary" onClick={() => drop(sure)} data-remove-class>{t('common.remove')}</Button></>}>
      {sure && <p>{t('plan.remove_class_n', { name: sure.name || t('plan.no_class'), n: lessonsOf(sure), all: t('cal.all_lessons'), none: t('cal.no_slot') })}</p>}</Dialog>
    <Card title={t('plan.semester')}><div class="drow">
      <TextInput label={t('plan.sem_start')} type="date" value={d.semStart || ''} onInput={v => put({ ...d, semStart: v })} />
      <TextInput label={t('plan.sem_end')} type="date" value={d.semEnd || ''} onInput={v => put({ ...d, semEnd: v })} /></div></Card>
    <Card title={t('plan.days_off')}><Dates to="data-off-to" list={d.daysOff || []} label={t('plan.what_day')} add={t('plan.add_day_off')} onChange={v => put({ ...d, daysOff: v })} /></Card>
    <Card title={t('plan.events')}><Dates to="data-ev-to" list={d.events || []} label={t('plan.what_event')} add={t('plan.add_event')} onChange={v => put({ ...d, events: v })} /></Card>
    <Card title={t('plan.slide_template')}>
      <p class="mute" role="status">{d.template ? <>{t('plan.tpl_yours')} <b data-raw>{d.tplName || ''}</b></> : t('plan.tpl_plain')}</p>
      <div class="row"><label class="btn sm"><input type="file" class="vh" accept=".pptx,.potx" onChange={async e => { const f = e.currentTarget.files[0]; e.currentTarget.value = ''; const x = await readTemplate(f); if (x) put({ ...d, template: x.b64, tplName: x.name }); }} data-tpl />{d.template ? t('plan.tpl_pick_another') : t('plan.tpl_pick')}</label><DriveButton />
        {d.template && <Button size="sm" variant="quiet" onClick={() => { const n = { ...d, template: '' }; delete n.tplName; put(n); }}>{t('plan.tpl_use_plain')}</Button>}</div>
    </Card>
    <Card title={t('plan.slide_rules')}>
      <Switch label={t('plan.rule_agenda')} checked={deck.agenda !== false} onChange={v => setDeck({ agenda: v ? null : false })} />
      <Switch label={t('plan.rule_any_size')} checked={deck.sizes === 'any'} onChange={v => setDeck({ sizes: v ? 'any' : null })} />
      <Select label={t('plan.rule_add')} value={deck.add || 'content'} options={ADD.map(k => ({ value: k, label: t(ADD_LINE[k]) }))} onChange={v => setDeck({ add: v === 'content' ? null : v })} />
    </Card>
    <div class="savebar"><span class="mute" role="status">{dirty ? t('plan.unsaved') : ''}</span><span class="grow" />
      <Button variant="quiet" disabled={!dirty || busy} onClick={() => { setD(shown(p.setup)); setDirty(false); now.current.dirty = false; }}>{t('common.cancel')}</Button>
      <Button variant="primary" disabled={!dirty || busy} onClick={save} data-focus="save-timetable">{t('common.save')}</Button></div>
  </div>;
}
