// Many files at once, each sorted to a student by the name in its file or folder name (src/app/bringin.js), loaded as a part of
// its own (router.js PARTS.bringin):
// - Bring in files…, in the paper's Add menu: files go into the open download, each to the student picked (Matched by name, Check,
//   Choose, Chosen by you, Skipped), someone new added with New student…, a Late tick beside anyone to mark late (nothing taken off),
//   and files already here left out (lifted freshRows). Each file is added as Add a file… adds one (mark/change.js addFiles).
// - Files to match to a roster…, in an assignment's Bring in papers menu on the class page: outside files matched to a class's
//   roster and opened as a new download, one folder per student (the current app's matchToRoster).
// Both take Google Drive too: a video picked there comes in as a link to it (shared/drvlink.js), and Watch on its row plays it, so one
// whose name says nothing (IMG_4032.MOV) can be given to its student.
import { h, Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { Button, Dialog, TextInput, toast } from '../../ui/index.js';
import { state, use } from '../../engines/gcore.js';
import { anonOn, anonOrder, rosterMatch } from '../../engines/gdraw.js';
import { shownName } from './who.js';
import * as E from '../../engines/gopen.js';
import { freshRows, guessNewName } from '../../engines/gfiles.js';
import { sortGuess, guessAmong, nameWords, troubleOf } from '../../engines/greport.js';
import { sameVideo } from '../../engines/gmedia.js';
import { t } from '../../i18n/t.js';
import { canUploadFolder } from '../dropped.js';
import { plan, likelyClass, safe } from './arrive.js';
import { zipTrouble } from './arrive-ask.jsx';
import * as C from './change.js';
import './lines.js';
import './setup-lines.js';
import './inout-lines.js';
import './video-lines.js';
import { PARTS } from '../router.js';
import { saving } from '../../services/saving.js';
import { Watch, Peek } from './peek.jsx';

const nfc = s => String(s).normalize('NFC');
// what a row's file is called: a video from Drive by its own name, not the link's
const called = e => (e.file.drv ? e.file.drv.name : e.path);
// Picked files as [{ path, file }], keeping folder names (they often hold the student's name) and opening ZIPs (expandPicked).
export async function expand(files) {
  const out = [];
  for (const f of files) {
    const path = f.webkitRelativePath || f.name;
    if (E.junk(path) || E.houseFile(path)) continue;
    if (/\.zip$/i.test(f.name)) {
      const raw = [], lost = E.zipLost();
      try { E.unzipInto(new Uint8Array(await f.arrayBuffer()), '', raw, 0); } catch (e) { console.warn(e); zipTrouble({ zip: 'bad' }); continue; }
      if (E.zipLost() > lost) zipTrouble({ zip: 'packed' });
      for (const r of raw) if (r.data && !E.junk(r.path) && !E.houseFile(r.path)) out.push({ path: f.name.replace(/\.zip$/i, '') + '/' + r.path, file: new File([r.data], r.path.split('/').pop()) });
      continue;
    }
    out.push({ path, file: f });
  }
  return out;
}

// The Mac app chooses folders through macOS itself; files come back with their folder path, like the web picker's (src/app/bringin.js
// nativeFolder, D-005). Only where the Mac app puts window.gsNative.
async function nativeFolder() {
  const N = window.gsNative, p = await N.pickFolder(); if (!p) return null;
  toast(t('inout.bf_opening', { name: p.name }));
  const r = await N.readFolder(); if (!r) return null;
  if (r.error) { toast(r.error === 'perm' ? t('inout.bf_mac_perm') : t('inout.bf_folder_no', { why: r.error }), { ms: 8000 }); return null; }
  if (!r.files.length) { toast(t('inout.bf_folder_empty', { name: r.name }), { ms: 6000 }); return null; }
  return r.files.map(f => { const file = new File([f.data], f.rel.split('/').pop(), { lastModified: f.mtime }); Object.defineProperty(file, 'webkitRelativePath', { value: r.name + '/' + f.rel }); return file; });
}
// Files (or a ZIP) or a whole folder, picked and opened into [{ path, file }] (src/app/bringin.js pickMany). Nothing picked: [] never comes.
export function pickMany(folder) {
  if (folder && window.gsNative) return nativeFolder().then(fs => (fs ? expand(fs) : new Promise(() => {})), e => { toast(t('inout.bf_folder_no', { why: e.message || e }), { ms: 8000 }); return new Promise(() => {}); });
  return new Promise(res => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true;
    if (folder) inp.webkitdirectory = true;
    inp.onchange = async () => res(await expand([...inp.files]));
    inp.click();
  });
}
// The same from Google Drive: files, or everything she selects in a folder (whole/pick.js fill). Nothing picked: null.
async function pickDrive() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true;
  let got = null; inp.onchange = () => { got = [...inp.files]; };
  await saving().driveFill(inp, { papers: true, inFolder: true, title: t('setup.w_dfolder_pick'), links: l => { got = l; } });
  return got && expand(got);
}
// Files or folder? (src/app/bringin.js askFilesOrFolder, D-001, D-002): what the files are for, then the two ways to pick them.
// kind 'bring': Bring in files on the marking screen; 'match': files to match to a roster.
// noScan: before the papers are open (Add late papers…), where there is nothing to split a scan into yet.
// Bring in files also has A scan to split… (src/app/wiring.js data-scanin, A-103): the scan's pages go onto names and are added here.
export function FilesOrFolder({ kind, noScan, onPick, onClose }) {
  const [sp, setSp] = useState(null);
  const pick = folder => { onClose(); pickMany(folder).then(list => (list.length ? onPick(list) : toast(t('setup.bf_nothing')))); };
  const S = saving(), drive = () => { onClose(); pickDrive().then(list => list && (list.length ? onPick(list) : toast(t('setup.bf_nothing'))), e => { console.error(e); toast(t('drive.failed')); }); };
  const scan = () => { const i = document.createElement('input'); i.type = 'file'; i.onchange = () => { const f = i.files[0]; if (f) PARTS.split().then(S => setSp({ S, f }), e => console.error(e)); }; i.click(); };
  if (sp) return <sp.S.Split file={sp.f} into lib={state().lib} onClose={onClose} />;
  return <Dialog open title={t(kind === 'match' ? 'inout.mr_title' : 'inout.bf_title')} onClose={onClose}
    actions={<>{kind === 'bring' && !noScan && <Button variant="quiet" onClick={scan} data-scanin>{t('setup.s_into')}</Button>}<Button onClick={onClose}>{t('setup.bf_cancel')}</Button>{S && S.google().pickNow && <Button icon="drive" onClick={drive} data-pg>{t('file.from_drive_pick')}</Button>}<Button onClick={() => pick(false)} data-pf>{t('setup.w_files')}</Button>
      {(canUploadFolder || window.gsNative) && <Button variant="primary" onClick={() => pick(true)} data-pd>{t('inout.bf_whole')}</Button>}</>}>
    <div data-fof={kind}>{kind === 'match' ? <p>{t('inout.mr_text')}</p> : <><p>{t('inout.bf_text')}</p><p><b>{t('inout.bf_late_h')}</b> {t('inout.bf_late')}</p>{!noScan && <p><b>{t('inout.bf_scan_h')}</b> {t('inout.bf_scan')}</p>}</>}</div>
  </Dialog>;
}

// What she reads beside a row: Skipped, Choose, Chosen by you, Matched by name or Check (sortTag).
function Tag({ r }) {
  if (r.i === -2) return <span class="mute">{t('setup.bf_t_skip')}</span>;
  if (r.newKey) return null;
  if (r.i === -1) return <span class="bf-tag warn">{t('setup.bf_t_choose')}</span>;
  if (r.set) return <span class="mute">{t('setup.bf_t_set')}</span>;
  return r.sure ? <span class="bf-tag ok">{t('setup.bf_t_sure')}</span> : <span class="bf-tag warn">{t('setup.bf_t_check')}</span>;
}
// What she should know beside a file before adding it (rowNote).
function Note({ r }) {
  const b = state().batch, st = r.i >= 0 ? b.students[r.i] : null;
  if (!st) return r.newKey ? <div class="mute bf-note" data-raw>{t('setup.bf_new_tag', { name: r.newKey })}</div> : null;
  const name = nfc(r.e.file.name), out = [];
  if (st.files.some(f => !f.virtual && nfc(f.name) === name)) out.push(t('setup.bf_both'));
  if (st.grade.status === 'missing') out.push(t('setup.bf_now_missing'));
  if (st.grade.status === 'excused') out.push(t('setup.bf_now_excused'));
  return out.length ? <div class="mute bf-note">{out.join(' ')}</div> : null;
}

// Whether these are the class's papers, not one student's: two or more of the download's students are named in their folders or files.
export const forMany = list => plan(list.map(e => e.path), state().batch.students.map(s => s.key)).found > 1;
// Bring in files into the open download. list: [{ path, file, given }]; given: the teacher has said already whose it is, the student its
// folder is named after (MatchRoster below, then Add them on an assignment that has papers).
export async function bringFiles(list, show) {
  list = list.filter(e => e.file && !E.junk(e.path) && !E.houseFile(e.path));
  if (!list.length) return toast(t('setup.bf_nothing'));
  // who each is from: the words in its folders and name (sortGuess), and where they settle nothing, the way a whole class is read (arrive.js)
  const b = state().batch, c = b.classId != null && state().lib.classes.find(k => String(k.id) === String(b.classId)), on = c ? rosterMatch(c.names) : new Map(), nameOf = new Map([...on].map(([n, st]) => [st, n]));
  const names = b.students.map(st => nameOf.get(st) || st.key), p = plan(list.map(e => e.path), names, c ? Object.fromEntries(Object.entries(c.info || {})) : null), at = new Map(p.groups.flatMap(g => g.files.map(k => [k, g])));
  const told = e => { const who = nfc(e.path.split('/')[0]), by = f => b.students.findIndex((st, i) => nfc(f(st, i)) === who), i = by((st, i) => safe(names[i])), j = i < 0 ? by(st => st.key) : i; return { e, sure: true, set: true, i: j, ...(j < 0 ? { newKey: who } : {}) }; };
  const rows = list.map((e, k) => { if (e.given) return told(e); const r = sortGuess(e.path), g = at.get(k); return { e, ...(r.i < 0 && g && g.i >= 0 ? { i: g.i, sure: g.sure } : r) }; });
  // a video from Drive that its student has already, by the video itself: its link may be written another way (an older one, or pasted)
  const here = ({ e, i, newKey }) => !!e.file.drv && !newKey && (i >= 0 ? [b.students[i]] : b.students).some(st => sameVideo(st, { drive: e.file.drv }));
  const news = rows.filter(r => !here(r)), { fresh, dups } = await freshRows(news);
  if (!fresh.length) return toast(t('setup.bf_none'));
  show({ rows: fresh, dups: dups + rows.length - news.length });
}
const leftNames = l => l.slice(0, 3).map(r => called(r.e).split('/').pop()).join(', ') + (l.length > 3 ? '…' : '');
// A row's file, with Watch beside a video from Drive; and, over the table, where those videos are and what Watch is for.
const Named = ({ r, on, set }) => <td class="bf-path"><span data-raw>{called(r.e)}</span>{r.e.file.drv && <> <Watch d={r.e.file.drv} on={on} set={set} /></>}</td>;
const Stay = ({ rows }) => (rows.some(r => r.e.file.drv) ? <p class="mute" data-stay>{t('video.stay')}</p> : null);
export function BringFiles({ rows: rows0, dups, onClose }) {
  const [rows, setRows] = useState(rows0), [ask, setAsk] = useState(null), [busy, setBusy] = useState(false), [peek, setPeek] = useState(-1);
  const b = state().batch, order = anonOn() ? anonOrder() : b.students.map((_, k) => k);
  const set = (k, part) => setRows(rs => rs.map((r, j) => (j === k ? { ...r, ...part } : r)));
  const n = rows.filter(r => r.i >= 0 || r.newKey).length, left = rows.filter(r => r.i === -1 && !r.newKey), allLate = rows.length > 0 && rows.every(r => r.late);
  const pick = (k, v) => {
    if (v === '-3') return setAsk({ k, name: guessNewName(rows[k].e.path) });   // someone who isn't in this download yet
    set(k, { i: +v, newKey: '', sure: true, set: true });
  };
  const go = async () => {
    if (!n) return toast(t('setup.bf_pick_one'));
    setBusy(true);
    const groups = new Map(), late = new Set(), keep = b.students[state().cur];
    let made = false;
    for (const r of rows) {
      let st = r.i >= 0 ? b.students[r.i] : null;
      if (r.newKey) { st = b.students.find(x => x.key === r.newKey); if (!st) { st = { key: r.newKey, files: [], grade: { rubric: [], points: '', comment: '' }, layout: null, inc: {} }; b.students.push(st); made = true; } }
      if (!st) continue;
      if (!groups.has(st)) groups.set(st, []);
      groups.get(st).push(r.e);
      if (r.late) late.add(st);
    }
    onClose();
    let last = keep;
    const added = [];
    try {
      for (const [st, fl] of groups) { added.push(...await C.addFiles(st, fl)); last = st; }
      if (late.size) C.markLate([...late]);
      if (made) { E.rosterSort(); use({ cur: Math.max(0, b.students.indexOf(keep)) }); C.changed(); }
    } catch (e) { console.error(e); toast(t('mark.cannot')); }
    const files = t('setup.bf_nf', { n: added.length }), students = t('setup.bf_ns', { n: groups.size });
    toast(late.size ? t('setup.bf_done_late', { files, students, n: late.size }) : t('setup.bf_done', { files, students }), { ms: 7000 });
    if (left.length) toast(t('setup.bf_left', { n: left.length, names: leftNames(left) }), { ms: 12000 });
    const bad = added.filter(f => troubleOf(f)).length;
    if (bad) toast(t('setup.bf_bad', { n: bad }), { ms: 9000 });
    C.reopen(b.students.indexOf(groups.has(keep) ? keep : last));
  };
  const newOk = () => {
    const nk = String(ask.name || '').replace(/[\\/]+/g, ' ').trim();
    if (nk) set(ask.k, { i: -1, newKey: nk, sure: true, set: true });
    setAsk(null);
  };
  return <Dialog open title={t('setup.bf_title')} onClose={onClose}
    actions={<><Button onClick={onClose} data-bfcancel>{t('setup.bf_cancel')}</Button><Button variant="primary" disabled={busy} onClick={go} data-bfgo>{t('setup.bf_go', { n })}</Button></>}>
    <div class="mk-bf" data-bf>
      <p class="mute">{t('setup.bf_sub', { n: rows.length })}</p>
      <p class="mute">{t('setup.bf_about')}{dups ? ' ' + t('setup.bf_dups', { n: dups }) : ''}</p>
      <Stay rows={rows} />
      {left.length > 0 && n > 0 && <p data-bfout>{t('setup.bf_out', { n: left.length })}</p>}
      <table class="bf-t"><thead><tr><th>{t('setup.bf_file')}</th><th>{t('setup.bf_to')}</th><th />
        <th><label class="bf-late"><input type="checkbox" checked={allLate} aria-label={t('setup.bf_late_all')} onChange={e => { const v = e.currentTarget.checked; setRows(rs => rs.map(r => ({ ...r, late: v }))); }} data-bflateall /> {t('setup.bf_late')}</label></th></tr></thead>
        <tbody>{rows.map((r, k) => <><tr data-bfrow={k}>
          <Named r={r} on={peek === k} set={v => setPeek(v ? k : -1)} />
          <td>{ask && ask.k === k
            ? <span class="bf-new"><TextInput label={t('setup.bf_new_name')} value={ask.name} onInput={v => setAsk(ask => ({ ...ask, name: v }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); newOk(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAsk(null); } }} data-raw data-bfnewname autofocus />
              <Button size="sm" onClick={newOk} data-bfnewok>{t('setup.bf_new_ok')}</Button></span>
            : <span class="selwrap"><select class="input" aria-label={t('setup.bf_to_for', { file: called(r.e).split('/').pop() })} value={r.newKey ? '-3' : String(r.i)} onChange={e => pick(k, e.currentTarget.value)} data-bfto={k}>
              <option value="-1">{t('setup.bf_choose')}</option>
              {order.map(i => <option value={String(i)}>{anonOn() ? '' : (i + 1) + '. '}{shownName(b.students[i], i)}</option>)}
              <option value="-3">{r.newKey || t('setup.bf_new')}</option><option value="-2">{t('setup.bf_skip')}</option></select></span>}</td>
          <td data-bftag={k}><Tag r={r} /><Note r={r} /></td>
          <td><input type="checkbox" checked={!!r.late} aria-label={t('setup.bf_late_one', { file: called(r.e).split('/').pop() })} onChange={e => set(k, { late: e.currentTarget.checked })} data-bflate={k} /></td>
        </tr>{peek === k && <tr><td colSpan={4}><Peek d={r.e.file.drv} /></td></tr>}</>)}</tbody></table>
    </div>
  </Dialog>;
}

// The class the matched files belong to, given to the download when it opens (as the split gives it: change.js takeSplit).
export const classAfter = (id, cls) => C.afterSplit({ id, cls });
// The videos and partners picked for an assignment with no papers, made once its pages open (StartNotes, D-022).
export const partnersAfter = (id, pv) => C.afterSplit({ id, pv });
// Late papers for an assignment that has papers: this box opens on them with those papers (mark/open.js bringIn, change.js takeAdd).
export const addAfter = (id, add) => C.afterSplit({ id, add });

// Files to match to a roster: outside files with no download, matched to a class's names and opened as a new download.
// lib: the library; classId: the class to start with; onGo(entries, cls): opens them (each path "Name/file"). onAsIs(cls): opens them
// just as they came, for what was picked in Drive to be opened rather than matched: a class with no roster, or a student not on it.
export function MatchRoster({ list, lib, classId, onGo, onAsIs, onClose }) {
  // opened from Home there is no class yet: the one whose roster knows the most of these files
  const first = lib.classes.find(k => String(k.id) === String(classId)) || likelyClass(list.map(e => e.path), lib.classes) || lib.classes.find(k => k.names.length) || lib.classes[0] || null;
  // the names as bringing papers in reads them (mark/arrive.js), then by the words in the path
  const guess = c => { const p = plan(list.map(e => e.path), c ? c.names : [], c && c.info), at = new Map(p.groups.flatMap(g => g.files.map(k => [k, g])));
    return list.map((e, k) => { const g = at.get(k); return g && g.i >= 0 ? { e, i: g.i, sure: g.sure } : { e, ...guessAmong(e.path, (c ? c.names : []).map(n => [nameWords(n)])) }; }); };
  const [c, setC] = useState(first), [rows, setRows] = useState(() => guess(first)), [peek, setPeek] = useState(-1);
  const names = c ? c.names : [];
  const left = rows.filter(r => r.i === -1), n = rows.filter(r => r.i >= 0).length, who = new Set(rows.filter(r => r.i >= 0).map(r => r.i)).size;
  const missing = names.filter((_, k) => !rows.some(r => r.i === k));
  const go = () => {
    const used = new Set(), entries = [];
    for (const r of rows) if (r.i >= 0) {
      const base = names[r.i].replace(/[\\/:*?"<>|]+/g, ' ').trim() + '/' + r.e.path.split('/').pop();
      let p = base, k = 2; while (used.has(p.toLowerCase())) p = base.replace(/(\.[^./]+)?$/, ' (' + k++ + ')$1');
      used.add(p.toLowerCase()); entries.push({ path: p, file: r.e.file, given: true });
    }
    if (left.length) toast(t('setup.bf_left', { n: left.length, names: leftNames(left) }), { ms: 12000 });
    onClose(); onGo(entries, c);
  };
  return <Dialog open title={t('setup.mr_title')} onClose={onClose}
    actions={<><Button onClick={onClose} data-mrcancel>{t('setup.bf_cancel')}</Button>{onAsIs && <Button onClick={() => { onClose(); onAsIs(c); }} data-mrasis>{t('video.as_is')}</Button>}<Button variant="primary" disabled={!n} onClick={go} data-mrgo>{t('setup.mr_go', { files: t('setup.bf_nf', { n }), students: t('setup.bf_ns', { n: who }) })}</Button></>}>
    <div class="mk-bf" data-mr>
      <p class="mute">{t('setup.mr_sub', { n: list.length })}</p>
      <div class="bf-cls"><label>{t('setup.mr_class')} <span class="selwrap"><select class="input" value={c ? String(c.id) : ''} onChange={e => { const k = lib.classes.find(x => String(x.id) === e.currentTarget.value) || null; setC(k); setRows(guess(k)); }} data-mrcls>
        {lib.classes.map(k => <option value={String(k.id)}>{t('setup.mr_class_opt', { name: k.name, n: k.names.length })}</option>)}</select></span></label>
        <span class="mute">{t('setup.mr_about')}</span></div>
      <Stay rows={rows} />
      {left.length > 0 && n > 0 && <p data-mrout>{t('setup.bf_out', { n: left.length })}</p>}
      {names.length ? <table class="bf-t"><thead><tr><th>{t('setup.bf_file')}</th><th>{t('setup.mr_student')}</th><th /></tr></thead>
        <tbody>{rows.map((r, k) => <><tr data-mrrow={k}><Named r={r} on={peek === k} set={v => setPeek(v ? k : -1)} />
          <td><span class="selwrap"><select class="input" aria-label={t('setup.bf_to_for', { file: called(r.e).split('/').pop() })} value={String(r.i)} onChange={e => { const v = +e.currentTarget.value; setRows(rs => rs.map((x, j) => (j === k ? { ...x, i: v, sure: true, set: true } : x))); }} data-mrto={k}>
            <option value="-1">{t('setup.bf_choose')}</option>{names.map((nm, i) => <option value={String(i)}>{nm}</option>)}<option value="-2">{t('setup.bf_skip')}</option></select></span></td>
          <td><Tag r={r} /></td></tr>{peek === k && <tr><td colSpan={3}><Peek d={r.e.file.drv} /></td></tr>}</>)}</tbody></table>
        : <p data-mrnone>{t('setup.mr_no_roster')}</p>}
      {missing.length > 0 && names.length > 0 && <p class="mute" data-raw data-mrmissing>{t('setup.mr_no_file', { names: missing.join(', ') })}</p>}
    </div>
  </Dialog>;
}
