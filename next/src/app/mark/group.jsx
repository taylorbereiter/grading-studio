// Group work on the marking screen (src/groups.js groupBand, groupClick, groupModePick, openShareFile): the band above a partner's
// paper (who they work with, how the group is graded, Both or Just them, Grade on their own), the band on a scan's shared pages (Mark
// and grade once for the group), and Group work… on a file. What changes the work is mark/change.js, each change one undo step; the
// current app asks before Grade on their own and before One grade, and here they happen at once with Undo. With a group score, each
// score changed for this partner alone is listed with Use group score (groupScoreNote, adjReset: one undo step).
import { h, Fragment } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { Button, Segmented, Dialog, TextInput, Switch, toast } from '../../ui/index.js';
import { state } from '../../engines/gcore.js';
import { anonOn, anonOrder } from '../../engines/gdraw.js';
import { shownName } from './who.js';
import { groupOf } from '../../engines/gmark.js';
import * as G from '../../engines/ggroup.js';
import { t } from '../../i18n/t.js';
import * as C from './change.js';
import * as P from './pairs.js';
import { fileLabel } from './anonfile.js';
import { useGroupSync } from './marking.js';
import './lines.js';
import './setup-lines.js';
import './paper-lines.js';

useGroupSync(G.groupSync);

const b = () => state().batch;
const nameOf = st => shownName(st, b().students.indexOf(st));
const namesOf = list => list.map(nameOf).join(', ');
// a score changed for one partner of a group score (src/groups.js adjName, adjSay)
const ST = { missing: 'paper.pw_st_missing', excused: 'paper.pw_st_excused', late: 'paper.pw_st_late' };
const fieldName = f => typeof f === 'number' ? (state().setup.criteria || [])[f] || t('setup.gw_f_row', { n: f + 1 }) : t({ points: 'setup.gw_f_pts', pk: 'setup.gw_f_pct', xc: 'setup.gw_f_xc', mc: 'setup.gw_f_mc', status: 'setup.gw_f_status' }[f]);
const fieldSay = (gr, f) => f === 'status' ? (gr.status ? t(ST[gr.status] || 'paper.pw_st_late') : '–') : G.adjSay(gr, f);
function Adjusted({ st }) {
  const adj = Object.keys(st.grade.adj || {}).map(k => (/^\d+$/.test(k) ? +k : k)).filter(f => f !== 'xcU' && f !== 'mcU');
  if (!adj.length) return null;
  const use = f => { G.adjReset(st, f); toast(t('setup.gw_used', { field: fieldName(f) }), { undo: C.undo }); };
  return <ul class="mk-grpadj" aria-label={t('setup.gw_adj_list')} data-grpadj>{adj.map(f => { const m = G.groupMates(st).find(s => !(s.grade.adj && s.grade.adj[f]));
    return <li><span data-raw>{fieldName(f)}</span> <span class="mute" data-raw>{t('setup.gw_adj_say', { g: m ? fieldSay(m.grade, f) : '–', me: fieldSay(st.grade, f) })}</span>
      <Button size="sm" variant="quiet" onClick={() => use(f)} data-grpreset={f}>{t('setup.gw_use')}</Button></li>; })}</ul>;
}

export function GroupBand({ st }) {
  const mates = G.groupMates(st);
  if (mates.length) {
    const g = groupOf(st), own = !!(g && g.own), mode = g && g.own === 2 ? '2' : own ? '1' : '0', just = C.groupJustNow() === st.key;
    const pick = v => {
      C.groupMode(st, +v);
      toast(t(v === '2' ? 'setup.gw_mode_adj' : v === '1' ? 'setup.gw_mode_own' : 'setup.gw_mode_all'), { undo: C.undo });
    };
    return <div class="mk-grp" data-grpband>
      <b>{t('setup.gw_title')}</b><span>{t('setup.gw_with')} <span data-raw>{namesOf(mates)}</span></span>
      <select class="input mk-grpmode" aria-label={t('setup.gw_mode')} title={t('setup.gw_mode_tip')} value={mode} onChange={e => pick(e.currentTarget.value)} data-grpmode>
        <option value="0">{t('setup.gw_all')}</option><option value="2">{t('setup.gw_adj')}</option><option value="1">{t('setup.gw_own')}</option></select>
      {own && <Segmented label={t('setup.gw_goes')} value={just ? 'one' : 'all'} onChange={v => C.groupJustSet(v === 'one' ? st.key : null)}
        options={[{ value: 'all', label: t('setup.gw_both') }, { value: 'one', label: t('setup.gw_just', { name: nameOf(st) }) }]} />}
      <span class="grow" />
      <Button size="sm" variant="quiet" title={t('setup.gw_out_tip')} onClick={() => { C.groupOut(st); toast(t('setup.gw_out_done', { name: nameOf(st) }), { undo: C.undo }); }} data-grpout>{t('setup.gw_out')}</Button>
      {mode === '2' && <Adjusted st={st} />}
    </div>;
  }
  const sm = G.splitMates(st);
  if (!sm.length) return null;
  return <div class="mk-grp" data-grpband>
    <b>{t('setup.gw_title')}</b><span>{t('setup.gw_split')} <span data-raw>{namesOf(sm.map(o => o.s))}</span>{t('setup.gw_split_own')}</span><span class="grow" />
    <Button size="sm" variant="quiet" title={t('setup.gw_join_tip')} onClick={() => { C.groupJoinSplit(st); toast(t('setup.gw_joined', { names: C.namesOf(G.groupMates(st)) }), { undo: C.undo }); }} data-grpjoin>{t('setup.gw_join')}</Button>
  </div>;
}

// Group work… on a file: each student picked gets their own copy, so the export gives each of them the marked paper. With Mark and
// grade once on (the default), they're one group; Own score for each partner keeps the notes shared and the scores apart.
export function GroupDialog({ st, path, onClose }) {
  const f = st.files.find(x => x.path === path), [, again] = useState(0), [q, setQ] = useState(''), [busy, setBusy] = useState(false);
  const focusFind = () => { const e = document.querySelector('input[data-grpfind]'); if (e) e.focus(); };
  const [once, setOnce] = useState(() => !(G.shareCopies(st, f).length && !groupOf(st))), [own, setOwn] = useState(() => !!(groupOf(st) && groupOf(st).own));
  useEffect(focusFind, []);
  if (!f) return null;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), mates = G.groupMates(st);
  const rows = b().students.map((s, i) => ({ s, i, label: shownName(s, i) })).filter(x => x.s !== st && words.every(w => x.label.toLowerCase().split(/[\s,_-]+/).some(y => y.startsWith(w))));
  const has = s => s.files.some(x => x.from === st.key && x.name === f.name);
  const give = async s => {
    setBusy(true);
    try { await P.groupGive(st, f, s, once, own); toast(t(once ? 'setup.gw_in' : 'setup.gw_shared', { name: nameOf(s) })); }
    catch (e) { console.error(e); toast((e && e.message) || String(e)); }
    setBusy(false); setQ(''); again(n => n + 1); focusFind();
  };
  return <Dialog open title={t('setup.gw_dlg', { name: fileLabel(st, f.name).replace(/^.*\//, '') })} onClose={onClose} actions={<Button variant="primary" onClick={onClose} data-grpdone>{t('setup.gw_done')}</Button>}>
    <div data-grponce><Switch checked={once} onChange={v => { setOnce(v); P.groupOnce(st, f, v, own); again(n => n + 1); }} label={t('setup.gw_once')} /></div>
    <p class="mute mk-swsay">{t('setup.gw_once_say')}</p>
    {once && <div data-grpown><Switch checked={own} onChange={v => { setOwn(v); if (groupOf(st)) C.groupMode(st, v ? 1 : 0); again(n => n + 1); }} label={t('setup.gw_own_sw')} /></div>}
    {once && <p class="mute mk-swsay">{t('setup.gw_own_say')}</p>}
    <p class="mute">{t('setup.gw_pick', { name: nameOf(st) })}</p>
    <TextInput icon="search" label={t('setup.gw_find')} value={q} onInput={setQ} onKeyDown={e => { if (e.key === 'Enter' && rows[0]) { e.preventDefault(); const r = rows.find(x => !(once ? mates.includes(x.s) : has(x.s))); if (r) give(r.s); } }} data-grpfind />
    <ul class="mk-mvlist">{rows.map(r => { const inG = mates.includes(r.s), got = has(r.s), done = once ? inG : got;
      return <li><Button variant="quiet" disabled={done || busy} onClick={() => give(r.s)} data-grpto={anonOn() ? 'p' + (anonOrder().indexOf(r.i) + 1) : r.s.key}><span data-raw>{r.label}</span>
        <span class="mute">{inG ? t('setup.gw_is_in') : got ? t('setup.gw_has') : r.s.files.length ? t('setup.gw_files', { n: r.s.files.length }) : t('setup.gw_nothing')}</span></Button></li>; })}</ul>
  </Dialog>;
}
