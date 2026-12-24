// Setup > Partners and videos… (src/video.js openPartners, pvList), loaded as a part of its own (router.js PARTS.partners): everyone
// in one list, each with the video they have, a link to paste or a video file to choose, and + Partners to pick who works with them.
// A group with no video shares the first one's paper and marks; One grade or Their own scores (the notes shared either way). Video
// files dropped on the list go to the student named in each file name. Save makes every group at once, one undo step
// (mark/pairs.js partnersApply). Drive… on a row picks that student's video in Drive (D-006); Choose from Drive… above the list picks
// many, each going to the student named in its file name, and the folder line changes where the chooser opens (D-007). The ones whose
// name says nothing wait under it, to watch and give to their student.
import { h, Fragment } from 'preact';
import { useState, useRef } from 'preact/hooks';
import { Button, Dialog, Segmented, toast } from '../../ui/index.js';
import { state } from '../../engines/gcore.js';
import { anonOn, anonOrder, nameWords } from '../../engines/gdraw.js';
import { shownName } from './who.js';
import * as V from '../../engines/gmedia.js';
import { groupMates } from '../../engines/ggroup.js';
import { guessAmong } from '../../engines/greport.js';
import { wordsJoin } from '../../engines/gfiles.js';
import { t } from '../../i18n/t.js';
import { saving } from '../../services/saving.js';
import { VidDir } from './vdir.jsx';
import { Watch, Peek } from './peek.jsx';
import { fileLabel } from './anonfile.js';
import './setup-lines.js';
import './video-lines.js';

// what a student already has: their video link's title (and where it's from), or their video file's name (pvHas)
const hasOf = st => { const f = st.files.find(x => x.kind === 'link') || st.files.find(x => x.kind === 'media'); return f ? anonOn() ? fileLabel(st, f.name) : (f.kind === 'link' ? V.linkTitle(f) + (V.vidRef(f.data) ? '' : ' · ' + V.linkHost(V.linkOf(f.data))) : f.name) : ''; };

// The list's state, as the current app keeps it (pvList): vid k -> { url }, { file } or { drive }, grp k -> a Set shared by a new group.
export function listOf(rows) {
  const vid = new Map(), grp = new Map(), got = v => !!v && !!(v.url || v.file || v.drive);
  const R = k => rows.find(r => r.k === k), mine = k => grp.get(k) || new Set([k]), old = k => new Set([k, ...((R(k) || {}).mates || [])]);
  const team = k => { const s = new Set([k]); for (const x of s) for (const y of [...mine(x), ...old(x)]) s.add(y);   // a set looped over goes on to the ones added meanwhile: everyone gives the same team
    return [...s].sort((a, b) => rows.findIndex(r => r.k === a) - rows.findIndex(r => r.k === b)); };
  const leadOf = k => { const tm = team(k); return tm.find(x => R(x) && R(x).has) || tm.find(x => got(vid.get(x))) || tm[0]; };
  const tog = (k, o) => {
    const leave = x => { const g = grp.get(x); if (!g) return; g.delete(x); grp.delete(x); if (g.size === 1) for (const y of g) grp.delete(y); };
    // together already: o goes, with the partners o was saved with, whichever of them was ticked
    if (team(k).includes(o)) { for (const x of old(o)) leave(x); return; }
    leave(o); const g = mine(k); g.add(o); for (const x of g) grp.set(x, g);   // each one's video stays theirs, so taking the partner off again leaves it with them
  };
  const out = () => {
    const done = new Set(), list = [];
    for (const r of rows) {
      if (done.has(r.k)) continue;
      const tm = team(r.k); tm.forEach(x => done.add(x));
      const lead = leadOf(r.k), v = R(lead).has ? null : (tm.map(x => vid.get(x)).find(x => x && (x.file || x.drive || V.linkClean(x.url || ''))) || null);
      const fresh = tm.filter(x => !old(lead).has(x));
      if (!v && !fresh.length) continue;
      list.push({ k: [lead, ...tm.filter(x => x !== lead)], url: v && !v.file && !v.drive ? V.linkClean(v.url) : '', file: (v && v.file) || null, drive: (v && v.drive) || null });
    }
    return list;
  };
  const bad = () => rows.some(r => { const v = vid.get(r.k); return v && v.url && v.url.trim() && !V.linkClean(v.url); });
  return { vid, R, old, team, leadOf, tog, out, bad, got };
}

// The list itself, with One grade or Their own scores, Choose from Drive… and dropping files on it (pvList): for Partners and videos
// here, and for an assignment with no papers on the class page (class/assignment.jsx StartNotes, D-022). rs: [{ k, label, has, mates,
// drv }] (drv: the Drive videos they have, by id);
// L: listOf(rs); onChange() after each change.
// marking: the box on the marking screen, where names may be hidden. others: students of the assignment with no row here (nothing handed
// in yet): a file with the name of one of them is theirs, and never goes to a classmate who shares a part of it.
export function PvBox({ rs, L, own, setOwn, onChange, marking, others = [] }) {
  const hide = !!marking && anonOn();
  const label = k => (L.R(k) || {}).label || k;
  const [, again] = useState(0), [open, setOpen] = useState(null), [tray, setTray] = useState([]), [peek, setPeek] = useState('');
  const re = () => { again(n => n + 1); if (onChange) onChange(); };
  const pickFile = k => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'video/*,audio/*'; i.onchange = () => { const f = i.files[0]; if (!f) return; L.vid.set(k, { file: f }); re(); }; i.click(); };
  const free = r => !r.has && L.leadOf(r.k) === r.k && !L.got(L.vid.get(r.k));
  // the videos from Drive with no student yet, each once
  const wait = list => { if (list.length) setTray(l => l.concat(list.filter((d, i) => !l.some(x => x.id === d.id) && list.findIndex(x => x.id === d.id) === i))); };
  // While names are hidden a file is not called by its own name here either (anonfile.js): it often holds the student's.
  const named = (n, d) => (!hide ? n : d ? fileLabel({ files: tray.map(x => ({ name: x.id })) }, d.id) : fileLabel({}, n));
  const drop = (files, drv) => {
    // by the student's folder too, which is all there is to go by while names are hidden and a row says Paper 3
    const people = rs.map(r => (hide ? [nameWords(r.k)] : [nameWords(r.k), nameWords(r.label)])).concat(others.map(n => [nameWords(n)])), miss = [];
    // a video a student has already, or is about to get, was only picked again
    if (drv) { const has = new Set(rs.flatMap(r => r.drv || []).concat([...L.vid.values()].filter(v => v.drive).map(v => v.drive.id))); files = files.filter(d => !has.has(d.id)); }
    for (const f of files) { if (!drv && !V.MEDIA_RX.test(f.name)) { miss.push(f.name); continue; } const g = guessAmong(f.name, people), r = rs[g.i], k = r ? L.leadOf(r.k) : '';
      // a student who has a video, or one picked, keeps it: nothing is replaced without a word
      if (!r || r.has || L.R(k).has || L.got(L.vid.get(k))) { miss.push(drv ? f : f.name); continue; } L.vid.set(k, { [drv ? 'drive' : 'file']: f, check: !g.sure }); }
    re();
    if (drv) { const on = new Set([...L.vid.values()].filter(v => v.drive).map(v => v.drive.id)); setTray(l => l.filter(x => !on.has(x.id))); wait(miss); }
    else if (miss.length) toast(t('setup.pv_miss', { n: miss.length, names: wordsJoin(miss.slice(0, 4).map(n => named(n))) + (miss.length > 4 ? '…' : '') }), { ms: 8000 });
  };
  // Drive (driveVideos): one for a row, or many matched to names
  const S = saving(), canDrive = !!(S && S.google().pickNow);
  const drvOne = async k => { setPeek(''); try { const [d] = await S.vidPick({ title: t('video.drv_choose') }); if (d) { L.vid.set(k, { drive: d }); setTray(l => l.filter(x => x.id !== d.id)); re(); } } catch (e) { console.error(e); toast(t('setup.v_fail', { why: (e && e.message) || String(e) })); } };
  const drvMany = async () => { setPeek(''); try { const list = await S.vidPick({ title: t('video.drv_choose'), multi: true }); if (list.length) drop(list, true); else re(); } catch (e) { console.error(e); toast(t('setup.v_fail', { why: (e && e.message) || String(e) })); } };
  // Partners share one video: one from Drive that a partner's takes the place of goes back to the list, so it is not lost
  const join = (k, o) => {
    L.tog(k, o);
    const lead = L.leadOf(k), out = L.R(lead).has || L.got(L.vid.get(lead)) ? L.team(k).filter(x => x !== lead && (L.vid.get(x) || {}).drive) : [];
    wait(out.map(x => { const d = L.vid.get(x).drive; L.vid.delete(x); return d; })); re();
  };
  return <div class="mk-pv" data-pv onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); drop([...e.dataTransfer.files]); }}>
      <div class="pv-own"><Segmented label={t('setup.pv_get')} value={own} onChange={setOwn} options={[{ value: '0', label: t('setup.pv_one') }, { value: '1', label: t('setup.pv_own') }]} /><span class="mute">{t('setup.pv_own_say')}</span></div>
      {canDrive && <div class="pv-drv"><Button size="sm" icon="drive" onClick={drvMany} data-pvmany>{t('video.pv_many')}</Button><VidDir /><span class="mute">{t('video.drv_only')}</span></div>}
      {tray.length > 0 && <div class="pv-list pv-tray" data-pvtray><p><b>{t('video.pv_tray', { n: tray.length })}</b> <span class="mute">{t('video.pv_tray_say')}</span></p>
        {tray.map(d => { const off = () => { setTray(l => l.filter(x => x !== d)); if (peek === d.id) setPeek(''); }, w = { id: d.id, name: named(d.name, d) }; return <div class="pv-row" data-pvtrayrow={d.id}>
          <span class="pv-name" data-raw>{w.name}</span>
          <span class="pv-vid"><Watch d={w} on={peek === d.id} set={v => setPeek(v ? d.id : '')} /><span class="selwrap"><select class="input" aria-label={t('setup.bf_to_for', { file: w.name })} value="" onChange={e => { const r = rs[+e.currentTarget.value]; if (!r) return; L.vid.set(r.k, { drive: d }); off(); re(); }} data-pvgive={d.id}>
            <option value="">{t('setup.bf_choose')}</option>{rs.map((r, i) => free(r) && <option value={String(i)}>{r.label}</option>)}</select></span></span>
          <Button size="sm" variant="quiet" onClick={off} data-pvleave={d.id}>{t('setup.pv_unfile')}</Button>
          {peek === d.id && <Peek d={w} />}</div>; })}</div>}
      <div class="pv-list">{rs.map((r, i) => {
        const tm = L.team(r.k), lead = L.leadOf(r.k), v = L.vid.get(r.k) || {}, others = tm.filter(x => x !== r.k), w = v.drive && { id: v.drive.id, name: named(v.drive.name) };
        let what;
        if (lead !== r.k && (L.R(lead).has || L.got(L.vid.get(lead)))) what = <span class="mute">{t('setup.pv_same')} <b data-raw>{label(lead)}</b></span>;
        else if (r.has) what = <span class="pv-has" data-raw title={r.has}>{r.has}</span>;
        else if (v.file || v.drive) what = <span class="pv-file">{v.drive && <span class="pill">{t('video.drive')}</span>} <b data-raw>{named((v.file || v.drive).name)}</b> <span data-raw>{(v.file || v.drive).size ? V.fmtSize((v.file || v.drive).size) : ''}</span>{v.check && <span class="bf-tag warn" data-pvcheck>{t('setup.bf_t_check')}</span>}{w && <Watch d={w} on={peek === w.id} set={on => setPeek(on ? w.id : '')} />}<Button size="sm" variant="quiet" onClick={() => { L.vid.delete(r.k); if (v.drive) wait([v.drive]); re(); }} data-pvunfile={i}>{t('setup.pv_unfile')}</Button></span>;
        else what = <><input class={'input pv-link' + (v.url && !V.linkClean(v.url) ? ' bad' : '')} value={v.url || ''} placeholder={t('setup.pv_link_ph')} aria-label={t('setup.pv_link', { name: r.label })} autocomplete="off" spellcheck={false}
          onInput={e => { L.vid.set(r.k, { url: e.currentTarget.value }); re(); }} data-pvlink={i} />
          <Button size="sm" onClick={() => pickFile(r.k)} title={t('setup.pv_file_tip')} data-pvfile={i}>{t('setup.pv_file')}</Button>
          {canDrive && <Button size="sm" onClick={() => drvOne(r.k)} data-pvdrive={i}>{t('video.pv_drive')}</Button>}</>;
        return <div class={'pv-row' + (open === r.k ? ' on' : '')} data-pvrow={hide ? 'p' + (i + 1) : r.k}>
          <span class="pv-name" data-raw>{r.label}</span><span class="pv-vid">{what}</span>
          <Button size="sm" icon={others.length ? undefined : 'plus'} aria-expanded={open === r.k ? 'true' : 'false'} onClick={() => setOpen(open === r.k ? null : r.k)} data-pvp={i}>{others.length ? <><span>{t('setup.pv_with')}</span> <span data-raw>{others.map(label).join(', ')}</span></> : t('setup.pv_partners')}</Button>
          {open === r.k && <div class="pv-pick" role="group" aria-label={t('setup.pv_pick', { name: r.label })}>{rs.filter(x => x.k !== r.k).map(x => { const lock = L.old(r.k).has(x.k), on = lock || tm.includes(x.k);
            return <button type="button" class="chip" aria-pressed={on ? 'true' : 'false'} disabled={lock} title={lock ? t('setup.pv_locked') : undefined} onClick={() => join(r.k, x.k)} data-pvto={hide ? 'p' + (rs.indexOf(x) + 1) : x.k} data-raw>{x.label}</button>; })}
            <Button size="sm" variant="quiet" onClick={() => setOpen(null)} data-pvdone>{t('setup.pv_done')}</Button></div>}
          {w && peek === w.id && <Peek d={w} />}
        </div>; })}</div>
  </div>;
}

export function Partners({ onClose }) {
  const b = state().batch;
  const rows = useRef(null);
  if (!rows.current) {
    const list = b.students.map((st, i) => ({ st, i })).filter(x => x.st.files.length || !x.st.gap);
    if (anonOn()) { const o = anonOrder(); list.sort((a, c) => o.indexOf(a.i) - o.indexOf(c.i)); }
    const rs = list.map(({ st, i }) => ({ k: st.key, label: shownName(st, i), has: hasOf(st), mates: groupMates(st).map(s => s.key), drv: st.files.map(f => f.kind === 'link' && V.drvRef(f.data)).filter(Boolean) }));
    rows.current = { rs, L: listOf(rs), others: b.students.filter(st => !st.files.length && st.gap).map(st => st.key) };
  }
  const { rs, L, others } = rows.current;
  const [, again] = useState(0), [own, setOwn] = useState('0'), [busy, setBusy] = useState(false);
  const groups = L.out(), can = groups.length > 0 && !L.bad() && !busy;
  const save = async () => {
    setBusy(true);
    try { const [C, P] = await Promise.all([import('./change.js'), import('./pairs.js')]); const n = await P.partnersApply(groups, own === '1'); onClose(); toast(t('setup.pv_saved', { n })); C.reopen(); }
    catch (e) { console.error(e); setBusy(false); toast(e && e.why === 'room' ? t('setup.v_room') : t('setup.v_fail', { why: (e && e.message) || String(e) })); }
  };
  return <Dialog open title={t('setup.pv_title')} onClose={onClose}
    actions={<><Button onClick={onClose} data-pvcancel>{t('setup.cancel')}</Button><Button variant="primary" disabled={!can} onClick={save} data-pvgo>{busy ? t('setup.pv_saving') : t('setup.pv_save')}</Button></>}>
    <p class="mute">{t('setup.pv_about')}</p>
    <PvBox rs={rs} L={L} own={own} setOwn={setOwn} onChange={() => again(n => n + 1)} marking others={others} />
  </Dialog>;
}

// An assignment with no papers (src/video.js openStartNotes, D-022): Videos and partners, optional, under the notes pages. names: the
// roster; keyOf(n): the folder each student's page goes in, which becomes their key. Gives { groups, own } once the papers open.
export function StartPv({ names, keyOf, onChange }) {
  const box = useRef(null);
  if (!box.current) { const rs = names.map(n => ({ k: keyOf(n), label: n, has: '', mates: [] })); box.current = { rs, L: listOf(rs) }; }
  const { rs, L } = box.current, [own, setOwn] = useState('0');
  const tell = o => onChange({ groups: L.out(), own: (o != null ? o : own) === '1', bad: L.bad() });
  return <><p class="vdlab"><b>{t('video.sn_pv_h')}</b> <small class="mute">{t('video.sn_pv_say')}</small></p>
    <PvBox rs={rs} L={L} own={own} setOwn={v => { setOwn(v); tell(v); }} onChange={() => tell()} /></>;
}
