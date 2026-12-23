// Student details for a folder that isn't on the roster (src/people.js renderStranger, linkFolder): the folder's name, the roster
// student it looks like, This is (the names not yet matched first, then the ones already matched) and Link. Linking saves the
// folder's name as another spelling of that student (one undo step in the library, as Also called on the class page is), and the
// open download sorts by the roster again with the same student on screen. Someone who isn't on the roster yet can be added to it here.
// nameThem is the same sheet from the student list's Who is this? and the opening line's Name them. Loaded from More for this paper (router.js PARTS.stranger); the paper opens again as bringin.jsx does after sorting.
import { h, Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { Button, Sheet, toast } from '../../ui/index.js';
import { ClassPick } from './cardlink.jsx';
import { state, use } from '../../engines/gcore.js';
import { batchClass, rosterMatch } from '../../engines/gdraw.js';
import { SORT_STOP } from '../../engines/ganon.js';
import { rosterSort, gradeHasWork } from '../../engines/gopen.js';
import { nameFit, nameNear } from '../../engines/ginsight.js';
import { engine as B, change, classIn } from '../../students/book.js';
import { library } from '../../students/index.js';
import * as C from './change.js';
import { whoIs, person } from './arrive.js';
import { unnamed } from './who.js';
import { t } from '../../i18n/t.js';
import './lines.js';
import './top-lines.js';
import './setup-lines.js';
import '../class/lines.js';

// Which class the papers are from can be put right here too (mark/cardlink.jsx ClassPick): on that class's roster the folder may be known
// already, and else the sheet starts again with its students.
export function StrangerSheet(p) {
  const c = batchClass(), [, again] = useState(0);
  const picked = () => { const k = batchClass(); if (k && k.names.length && [...rosterMatch(k.names).values()].includes(p.st)) p.onClose(); else again(n => n + 1); };
  return <Stranger key={c ? c.id : ''} {...p} picked={picked} />;
}
// go: after one is named, on to the next that needs it (Name them); the sheet closes once there is none, or on its own Close.
export const nameThem = (first, go) => function NameThem({ onClose }) {
  const [st, setSt] = useState(first);
  const done = () => { const i = go ? unnamed()[0] : undefined; if (i == null) return onClose(); go(i); setSt(state().batch.students[i]); };
  return <StrangerSheet key={st.key} st={st} onClose={onClose} onDone={done} />;
};
// The student's name in a folder's or a file's own ("Zed_Nobody_essay", "Zed Nobody - Narrative essay"), or '' when it doesn't look like one
const nameIn = s => {
  const w = s.replace(/\.[A-Za-z0-9]{1,5}$/, '').split(/\s+[-–]\s+/)[0].split(/[\s_]+/).filter(x => x && !SORT_STOP.has(x.toLowerCase())), n = w.join(' ');
  return w.length < 6 && /^[\p{L}\p{M}\s,.'’()-]+$/u.test(n) && (w.length > 1 || /^[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]{2,}$/u.test(n)) ? n : '';
};
// The marking's own copy of the class takes the library's names and spellings, and the download sorts by the roster again
function again(id) {
  const c = batchClass(), l = library.json(null), k = l && (l.classes || []).find(x => String(x.id) === id); if (!c || String(c.id) !== id || !k) return;
  c.names = k.names || []; if (k.info) c.info = k.info; else delete c.info;
  const b = state().batch, keep = b.students[state().cur];
  rosterSort(); const i = Math.max(0, b.students.indexOf(keep)); use({ cur: i });
  C.changed(); C.reopen(i);
}
function Stranger({ st, onClose, onDone = onClose, picked }) {
  const c = batchClass(), folder = st.key, matched = c && c.names.length ? rosterMatch(c.names) : new Map();
  // a name with no paper of its own is still free, though the list has a row waiting for it
  const has = n => { const m = matched.get(n); return !!m && m !== st && m.files.some(f => !f.virtual); };
  const free = c ? c.names.filter(n => !has(n)) : [], fit = n => nameFit(n, folder) * 2 + nameNear(n, folder);
  // the name most like it, or the only one with a word of it ("Liz Placeholder" for Elizabeth Placeholder)
  const word = whoIs(folder, free.map(n => person(n, c.info && c.info[n]))).i, near = [...free].sort((a, b) => fit(b) - fit(a)), guess = near.find(n => nameFit(n, folder) || nameNear(n, folder)) || free[word], rest = c ? c.names.filter(n => !free.includes(n)) : [];
  const [to, setTo] = useState(guess || ''), [busy, setBusy] = useState(false), [which, setWhich] = useState(!c || !c.names.length), any = (state().lib.classes || []).length > 0;
  const mine = n => { const m = matched.get(n); return has(n) || (!!m && m !== st && gradeHasWork(m.grade)); }, fresh = c && c.names.length ? nameIn(folder) : '';
  // one undo step: the library, and the open papers with it
  const save = async (label, name, fn) => {
    const id = String(c.id), b = state().batch, sync = () => { if (state().batch === b) again(id); };
    await change(label, l => { const k = classIn(l, id); if (k) fn(k); }, true, { undo: sync, redo: sync });
    sync(); toast(t('top.st_linked', { folder, name }), { undo: () => C.undo() }); onDone();
  };
  const other = (k, n) => B.setInfo(k, n, { other: [...new Set([...((B.infoOf(k, n) || {}).other || []), folder])] });
  const add = async () => {
    setBusy(true);
    try { await save(t('top.st_new', { name: fresh }), fresh, k => { if (!k.names.includes(fresh)) k.names.push(fresh); if (fresh !== folder) other(k, fresh); }); }
    catch (e) { console.error(e); toast(t('mark.not_saved')); setBusy(false); }
  };
  const link = async () => {
    const n = to; if (!n || !c) return;
    setBusy(true);
    try {
      // that student has a paper or a score already: these files go with it. The folder's name would only push one of the two off the roster.
      if (mine(n)) {
        const to = matched.get(n);
        for (const f of st.files.filter(f => !f.virtual)) await C.moveFile(st, f.path, to, () => true);
        C.reopen(Math.max(0, state().batch.students.indexOf(to))); toast(t('top.st_linked', { folder, name: n })); return onDone();
      }
      await save(t('class.sp_u_add', { name: n }), n, k => { if (k.names.includes(n)) other(k, n); });
    } catch (e) { console.error(e); toast(t('mark.not_saved')); setBusy(false); }
  };
  return <Sheet open title={folder} onClose={onClose}><div class="cp-sp" data-pmstranger>
    <p class="mute">{c ? t('top.st_not_on', { cls: c.name }) : t('top.st_no_roster')}</p>
    {c && c.names.length ? <>
      {guess && <p data-stguess><span data-raw>{t('top.st_looks', { name: guess })}</span></p>}
      <p class="row gap"><label class="row gap"><span>{t('top.st_is')}</span>
        <select class="input" value={to} onChange={e => setTo(e.currentTarget.value)} data-raw data-stpick>
          {!guess && <option value="">{t('setup.bf_choose')}</option>}
          {near.map(n => <option value={n}>{n}</option>)}
          {rest.length > 0 && <optgroup label={t('top.st_matched')}>{rest.map(n => <option value={n}>{n}</option>)}</optgroup>}
        </select></label>
        <Button variant="primary" size="sm" disabled={busy || !to} onClick={link} data-stlink>{t('top.st_link')}</Button></p>
      <p class="mute small" data-raw>{t('top.st_saves', { folder })}</p>
      {fresh && !c.names.includes(fresh) && <p><Button size="sm" icon="plus" disabled={busy} onClick={add} data-stnew><span data-raw>{t('top.st_new', { name: fresh })}</span></Button></p>}</>
      : c && <p class="mute">{t('top.st_add', { cls: c.name })}</p>}
    {any && (which ? <><p><b>{t('top.st_which')}</b></p><ClassPick onDone={picked} /></> : <p><button type="button" class="link" onClick={() => setWhich(true)} data-stcls>{t('top.st_which')}</button></p>)}
  </div></Sheet>;
}
