// Marking (design screenshot 6): one assignment, full window. Mark / Grades / Insights / Return across the top with Setup beside
// them; the student list on the left, the student's paper large in the middle, their score on the right, Next student at the foot.
// The papers open the way the current app reopens a download kept in this browser (mark/open.js), and every page is drawn by the
// current app's own drawing code (engines/gdraw.js), so what she sees is what she marked there, mark for mark.
import { watchWindows } from '../mark/windows.js';
import { h, Fragment } from 'preact';
import { useRove } from '../mark/rove.js';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'preact/hooks';
import { Tabs, Button, IconButton, Icon, EmptyState, Dialog, Progress, Avatar, TextInput, Menu, Mic, Segmented, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { go, goBack, href, PARTS } from '../router.js';
import { register, pieces } from '../../services/shortcuts.js';
import { addCommand } from '../../services/commands.js';
import { forget } from '../../services/undo.js';
import { assistant } from '../../services/assistant.js';
import { openPages, peekPages, fitScale } from '../mark/paper.js';
import { paperView, renderPage } from '../mark/paper-view.js';
import { installTouch, listenForInput } from '../mark/touch.js';
import { giveBackKeys } from '../mark/focus.js';
import { use, gradeOf, maxPoints, fmtNum, state, rowSteps, rowTop, setupOver, DEFAULT_SETUP, SCALE12, SCALE_FIVES, noScore, xcSay, mcSay, ibSetup, quizOn } from '../../engines/gcore.js';
import { prefs } from '../../students/prefs.js';
import { onSaved } from '../../shared/saved.js';
import { anonOn, anonOrder, quizLabel, batchClass } from '../../engines/gdraw.js';
import { shownName, listOrder, unnamed, fileSays, looseOn } from '../mark/who.js';
import { fileLabel, fileTag } from '../mark/anonfile.js';
import '../mark/lines.js';
import { Waiting, LooseRoom } from '../mark/waiting.jsx';
import { LiveStatus } from '../mark/live-status.jsx';
import { flushOpen, setOpenWork, UnsavedPaper } from '../openwork.js';
import { protectWork } from '../../shared/paper-lock.js';

const saveOpen = () => (MK ? MK.M.saveNowDone() : Promise.resolve());
// The checks' way in (next/test/browser/mark.test.js): the open work, drawing one page at a given scale, and waiting for a save.
const seam = { state, gradeOf, renderPage, ready: false, maths: { state, gradeOf, setupOver, DEFAULT_SETUP, SCALE12, SCALE_FIVES, fmtNum }, saved: saveOpen };
if (typeof window !== 'undefined') window.__mark = seam;

const TABS = ['mark', 'grades', 'insights', 'examples', 'return'];
// buttons that belong together: one stop in the Tab order, the arrow keys among them (mark/rove.js)
function Rove({ as = 'div', vertical, children, ...rest }) { const rv = useRove(vertical); return h(as, { ...rest, ...rv }, children); }
const TAB_LINE = { mark: () => t('mark.mark'), grades: () => t('mark.grades'), insights: () => t('mark.insights'), examples: () => t('mark.examples'), return: () => t('mark.return') };
// The assignment's copies in linked classes (one group, src/linked.js lkTwins): their examples show on its Examples tab when asked.
const twinsOf = (lib, a) => (a && a.group ? [...((lib && lib.classes) || []), ...(lib && lib.loose ? [lib.loose] : [])].flatMap(c => c.units.flatMap(u => u.items.filter(x => x.group === a.group && x.id !== a.id).map(x => x.id))) : []);
const keep = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem('gsn.mark.' + k)); sessionStorage.setItem('gsn.mark.' + k, JSON.stringify(v)); } catch {} return null; };

// What a student's row says: their score as a percent, or missing / excused / late.
// A percent unless she switched the list to points (gs.listPts); a paper with rows still to score says how many are in (a bare 4
// among percents reads as a finished score), any other part score is its points so far, and extra credit follows ("85% +2%").
const rowsIn = st => state().setup.criteria.filter((_, i) => st.grade.rubric[i] != null).length;
function rowScore(st, pts, fm) {
  const g = gradeOf(st), s = st.grade.status;
  if (s === 'missing') return { text: t('mark.missing'), tone: 'warn' };
  if (s === 'excused') return { text: t('mark.excused'), tone: 'mute' };
  if (!st.files.length && g.total == null && g.pct == null) return { text: t('mark.missing'), tone: 'warn' };
  if (fm) return st.grade.fb ? { text: t('mark.fb_done_short'), done: true } : null;
  // an MYP task: each criterion's level in turn, as the current app's list has them (src/ib.js ibListSay)
  if (ibSetup() && g.total != null) { const su = state().setup; return { text: su.ib.map((k, i) => (k ? (st.grade.rubric[i] == null ? '–' : fmtNum(st.grade.rubric[i])) : null)).filter(x => x !== null).join(' '), done: !!g.done }; }
  if (g.total == null) return g.pct != null ? { text: fmtNum(g.pct) + '%', done: !!g.done } : null;
  if (g.partial && state().setup.mode === 'rubric') return { text: t('mark.rows_of', { n: rowsIn(st), of: state().setup.criteria.length }) };
  const x = !!(g.xc || g.mc) && g.base != null, pc = x ? g.bpct : g.pct, tot = x ? g.base : g.total, of = g.outOf != null ? g.outOf : maxPoints();
  const more = !x ? '' : (g.xc ? ' +' + (!pts && !g.partial ? xcSay(g) : fmtNum(g.xc) + (g.xcU === 'pct' ? '%' : '')) : '') + (g.mc ? ' \u2212' + (!pts && !g.partial ? mcSay(g) : fmtNum(g.mc) + (g.mcU === 'pct' ? '%' : '')) : '');
  if (!pts && !g.partial && pc != null) return { text: fmtNum(pc) + '%' + more, done: !!g.done };
  return { text: (!of || g.partial ? fmtNum(tot) : fmtNum(tot) + '\u2009/\u2009' + fmtNum(of)) + more, done: !!g.done };
}
// The list's filters (src/markscreen.js LIST_FILTERS), for this visit to this assignment only. A paper is flagged when something on it
// needs a look: a page to rescan, a grade on the paper to confirm or pick, a score that differs from the paper, a new or changed file.
// The grade-on-the-paper checks come with the export engine, which loads as the papers are read.
let OE = null;
const flagged = (st, b) => st.files.some(f => Object.values(f.sc || {}).some(r => r.re)) || (b.carry && st.files.some(f => b.carry.flags[f.path]))
  || (OE && (OE.manyReads(st) || (st.doubts && st.doubts.length) || (!noScore(st) && OE.disagreeNote(st))));
const LF = ['all', 'todo', 'flag', 'nopaper', 'late', 'out'];
const LF_MATCH = {
  all: () => true,
  todo: (st, b, fm) => !noScore(st) && (fm ? !st.grade.fb : !gradeOf(st).done),
  flag: (st, b) => !!flagged(st, b),
  nopaper: st => !st.files.length && !noScore(st),
  late: st => st.grade.status === 'late',
  out: st => !!st.grade.outAvg && !noScore(st),
};
const LF_LINE = { all: () => t('mark.lf_all'), todo: fm => t(fm ? 'mark.lf_finish' : 'mark.lf_todo'), flag: () => t('mark.lf_flag'), nopaper: () => t('mark.lf_nopaper'), late: () => t('mark.lf_late'), out: () => t('mark.lf_out') };
// The students the list shows, in order: Previous, Next and the arrow keys walk these. The open one always stays.
// Papers that need a name come first (mark/who.js); with names hidden, the papers go in the shuffled order (src/app/anon.js anonOrder).
const shownOrder = (b, lf, cur, fm) => listOrder().filter(i => lf === 'all' || i === cur || LF_MATCH[lf](b.students[i], b, fm));
const isMarked = st => { const g = gradeOf(st); return !!g.done && (!st.gap || !!st.files.length); };

const useAway = (on, ref, off) => useEffect(() => { if (!on) return; const h = e => { if (ref.current && !ref.current.contains(e.target)) off(); }; document.addEventListener('pointerdown', h, true); return () => document.removeEventListener('pointerdown', h, true); }, [on]);
function StudentList({ batch, cur, onPick, onReport, lf, setLf, fold, setFold, fm, onHide, onShuffle, onWho }) {
  const [q, setQ] = useState(''), box = useRef(null), rowsRef = useRef(null), menuRef = useRef(null), [pts, setPts] = useState(() => !!prefs.get('gs.listPts', false)), [menu, setMenu] = useState(false);
  const findNow = () => { if (fold) setFold(false); setTimeout(() => { const i = box.current && box.current.querySelector('input'); if (i) i.focus(); }); };
  useEffect(() => register({ id: 'mark-find', keys: '/', label: 'mark.find', run: findNow }), [fold]);
  useEffect(() => { const el = rowsRef.current && rowsRef.current.querySelector('.mk-row.on'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }, [cur, batch]);
  useAway(menu, menuRef, () => setMenu(false));
  const missing = batch.students.filter(st => st.grade.status === 'missing' || !st.files.length).length;
  const order = shownOrder(batch, lf, cur, fm);
  const rows = order.map(i => ({ st: batch.students[i], i, name: shownName(batch.students[i], i) })).filter(r => !q || (anonOn() ? r.name : r.name + '\n' + r.st.key).toLowerCase().includes(q.toLowerCase()));
  const need = unnamed(), says = fileSays();
  const way = v => { setPts(v); if (v) prefs.set('gs.listPts', true); else prefs.del('gs.listPts'); };
  const count = k => batch.students.filter(st => LF_MATCH[k](st, batch, fm)).length;
  // Enter in the find box opens the first match; Esc clears it. Both leave the box, so the number keys score the student she found.
  const findKey = e => {
    if (e.key === 'Enter' && rows[0]) { e.preventDefault(); onPick(rows[0].i); TB?.closeList(); setQ(''); e.target.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); if (!q) TB?.closeList(); setQ(''); e.target.blur(); }
  };
  return <aside class={'mk-list' + (fold ? ' fold' : '')} aria-label={t('mark.students')}>
    <div class="mk-lhead mute"><span>{anonOn() ? t('mark.hn_head') : t('mark.papers', { n: batch.students.filter(st => st.files.length).length })}</span>{missing > 0 && <span>{t('mark.missing_n', { n: missing })}</span>}</div>
    <div ref={box} class="mk-find" onKeyDown={findKey}><TextInput icon="search" label={t('mark.find')} placeholder={t('mark.find')} value={q} onInput={setQ} /></div>
    <div class="mk-lbar">
      <span ref={menuRef} class="mk-lf"><button type="button" class={'chip' + (lf !== 'all' ? ' on' : '')} aria-haspopup="menu" aria-expanded={menu ? 'true' : 'false'} onClick={() => setMenu(v => !v)} data-lf-open><Icon name="menu" size="xs" />{LF_LINE[lf](fm)}</button>
        {menu && <div class="mk-lfmenu" role="menu" aria-label={t('mark.lf_show')} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); } }}>{LF.map(k => { const n = count(k);
          return (k === 'all' || k === 'todo' || k === 'flag' || n > 0 || lf === k) && <button type="button" role="menuitemradio" aria-checked={lf === k ? 'true' : 'false'} data-lf={k} onClick={() => { setLf(k); setMenu(false); }}><span>{LF_LINE[k](fm)}</span><span class="mute">{n}</span></button>; })}
          {!fm && <><b class="sep mute" role="presentation">{t('mark.lf_way')}</b>{[[false, 'mark.lf_pct', 'pct'], [true, 'mark.lf_pts', 'pts']].map(([v, k, d]) => <button type="button" role="menuitemradio" aria-checked={pts === v ? 'true' : 'false'} onClick={() => { way(v); setMenu(false); }} data-way={d}><span>{t(k)}</span></button>)}</>}
          {onReport && <button type="button" role="menuitem" class="sep" onClick={() => { setMenu(false); onReport(); }} data-report><span>{t('mark.op_title')}</span></button>}
          <button type="button" role="menuitem" class="sep" onClick={() => { setMenu(false); setFold(true); }} data-listfold><span>{t('mark.list_fold')}</span><kbd>[</kbd></button></div>}</span>
      <span class="grow" />
      <IconButton icon={fold ? 'chr' : 'chl'} size="sm" label={t(fold ? 'mark.list_keep' : 'mark.list_fold')} kbd="[" onClick={() => setFold(!fold)} data-listfold={fold ? '' : undefined} />
    </div>
    <ol ref={rowsRef} class="mk-rows">{rows.map(({ st, i, name }, k) => { const sc = rowScore(st, pts, fm), fl = flagged(st, batch), who = need.includes(i), file = says(st);
      return <>{who && !k && <li class="mk-need" data-need>{t('mark.nd_h', { n: need.length })}</li>}<li class={who ? 'need' : undefined}><button type="button" class={'mk-row' + (i === cur ? ' on' : '')} aria-current={i === cur ? 'true' : undefined} onClick={() => { onPick(i); TB?.closeList(); }} data-st={i} title={!anonOn() && name !== st.key ? name + ' (' + st.key + ')' : fold ? name : undefined}>
        <Avatar name={name} size="sm" /><span class="nm" data-raw>{name}{file && <small class="mute">{file}</small>}</span>{fl && <span class="bang" title={t('mark.lf_flagged')} aria-label={t('mark.lf_flagged')}>!</span>}
        {st.grade.status === 'late' && <span class="pill">{t('mark.late')}</span>}
        {AN[st.grade.anchor] && <span class="pill anch" title={t('mark.an_tag', { lv: t(AN[st.grade.anchor]) })} data-anchtag>{t(AN[st.grade.anchor]).toLowerCase()}</span>}
        {sc && <span class={'sc ' + (sc.tone || '')}>{sc.done && <Icon name="check" size="xs" />}{sc.text}</span>}
      </button>{who && <button type="button" class="link" onClick={() => { onWho(i); TB?.closeList(); }} data-askwho={i}>{t('mark.nd_who')}</button>}</li></>; })}
      {lf !== 'all' && !q && rows.length <= 1 && <li class="mute mk-lfnone">{t('mark.lf_none')} <button type="button" class="link" onClick={() => setLf('all')}>{t('mark.lf_everyone')}</button></li>}</ol>
    {onHide && <div class="mk-lfoot">
      <button type="button" class="hn-sw" role="switch" aria-checked={anonOn() ? 'true' : 'false'} title={t('mark.hn_sw_tip')} onClick={onHide} data-anonsw>{t('mark.hn_sw')}<i /></button>
      <span class="grow" />{anonOn() && <Button size="sm" variant="quiet" title={t('mark.hn_shuf_tip')} onClick={onShuffle} data-anonshuf>{t('mark.hn_shuf')}</Button>}</div>}
  </aside>;
}

// One page: a canvas drawn by the current app's code at the scale the paper area allows.
function Page({ pg, room, tall, zoom, FU, PL, view }) {
  const ref = useRef(null), wrap = useRef(null), [bad, setBad] = useState(false);
  useLayoutEffect(() => {
    pg.canvas = ref.current;
    pg.wrapEl = wrap.current; if (MK) MK.M.bind(pg, wrap.current);
    return view.mount(pg, ref.current, setBad);
  }, [pg]);
  useLayoutEffect(() => {
    if (room) view.fit(pg, fitScale(pg, room, tall, (state().disp || {}).fit, zoom));
  }, [pg, room, tall, zoom, pg.W, pg.H]);   // a turn taken back changes the page's shape, not the page
  return <>{FU && pg.impTop && <FU.ImpNote pg={pg} />}{FU && <FU.ScanNote pg={pg} />}<div ref={wrap} class={'pg' + (pg.out ? ' out' : '')} data-tool={state().tool}>
    <canvas ref={ref} width="0" height="0" data-page={fileTag(state().batch.students[state().cur], pg.file.path) + '|' + pg.idx} />
    {bad ? <span role="status" class="mute" style={{ position: 'absolute', inset: '10% 0 auto', textAlign: 'center' }}>{t('mark.page_bad')}</span> : PL && <PL.PageLinks pg={pg} stamping={MK?.M.stampTool()} />}
    {FU && <FU.TurnChip pg={pg} />}{FU && <FU.LightChip pg={pg} />}{FU && <FU.Unskew pg={pg} />}</div></>;
}

// The marking tools load as a part of their own (router.js PARTS.marking, screens/mark-tools.jsx) once the paper is open, so
// the read-only paper shows as soon as it can. Until they are there, the paper is drawn and nothing on it can be changed.
let MK = null, TN = null, PM = null, TB = null, PL = null;   // marking tools, typed notes, More, top bar, and PDF links (each its own part)
const SAVE_LINE = { saving: () => t('mark.saving'), saved: () => t('mark.saved'), partly: () => t('mark.partly'), not: () => t('mark.not_saved') };
const saveLine = k => (SAVE_LINE[k] ? SAVE_LINE[k]() : t('mark.cannot'));

// A Word paper: the current app's Word card (mark/word.js, a part of its own), changeable once the marking tools are there.
function WordPaper({ st, f, FU }) {
  const box = useRef(null), [n, setN] = useState(0), [pdf, setPdf] = useState(false), M = MK && MK.M;
  useEffect(() => {
    let live = true, card = null;
    PARTS.word().then(m => { if (!live || !box.current) return; card = m.wordCard(st, f, M); box.current.replaceChildren(card.el); });
    const again = () => setN(k => k + 1), host = box.current;
    const ask = () => setPdf(true);
    host.addEventListener('wordreopen', again); host.addEventListener('wordpdf', ask);
    return () => { live = false; host.removeEventListener('wordreopen', again); host.removeEventListener('wordpdf', ask); if (card) card.close(); };
  }, [st, f, M, n]);
  useEffect(() => { if (!FU) return; const look = () => { if (FU.takeWordAsk(f.path)) setPdf(true); }; look(); return FU.onWordAsk(look); }, [FU, f]);   // Find's Convert (A-005)
  return <><div ref={box} class="wordwrap"><div class="loading" aria-busy="true" /></div>{pdf && FU && <FU.PdfAsk st={st} f={f} onClose={() => setPdf(false)} />}</>;
}

// A recording or a video link (mark/media.jsx, a part of its own); its name until the part is there.
let MEDIA = null;
function MediaFile({ st, f }) {
  const [, again] = useState(0);
  useEffect(() => { if (!MEDIA) PARTS.media().then(m => { MEDIA = m; again(1); }, e => console.error(e)); }, []);
  return MEDIA ? <MEDIA.MediaCard st={st} f={f} /> : <div class="fcard"><Icon name="play" /><span data-raw>{fileLabel(st, f.name)}</span></div>;
}
// A text file or any other file (mark/files.jsx, a part of its own); its name until the part is there.
let FILES = null;
function OtherFile({ st, f }) {
  const [, again] = useState(0);
  useEffect(() => { if (!FILES) PARTS.files().then(m => { FILES = m; again(1); }, e => console.error(e)); }, []);
  return FILES ? <FILES.FileCard st={st} f={f} /> : <div class="fcard"><Icon name="file" /><span data-raw>{fileLabel(st, f.name)}</span></div>;
}

// The side pane (src/sidepane.js): a second column on the paper, on the right, the left or across the top, with a video beside the
// notes page, the rubric's words beside an essay, or one file beside another. B opens and closes it. The file it shows isn't moved:
// the paper turns into a grid and that file takes the pane's place, so a video in it keeps playing. gs.sp, in this browser, as the
// current app keeps it: { on: she opened it, so it stays for every student; noVid: she closed it on a video, so a video doesn't open
// it; tab: the kind of thing it last showed; at: 'left' | 'top' (right when missing); w, h: its share of the width or height;
// one: One at a time, the bar's tabs choose the one thing shown, full width, and the rest are put away until picked }. `one` is its
// own flag, not an `at`, so the classic app (src/sidepane.js), which reads the same gs.sp, keeps her side.
const SP_SIDE = 260, SP_MAIN = 300, SP_TOP = 150, SP_HEAD = 44;
const spConf = () => { const c = prefs.get('gs.sp', null); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; };
function spSet(o) {
  const c = { ...spConf(), ...o };
  for (const k of Object.keys(c)) if (c[k] == null || c[k] === false) delete c[k];
  if (Object.keys(c).length) prefs.set('gs.sp', c); else prefs.del('gs.sp');
}
const docKey = d => 'doc:' + (d.file || d.name);
const linkName = f => f.name.replace(/\.(url|webloc)$/i, '').replace(/ \(added \d+\)$/, '');
// What can go in the pane: the rubric in full, then the student's files when something else is left for the main column.
function spTabs(st, got, su) {
  const out = [], vids = st.files.filter(f => f.kind === 'link' || f.kind === 'media');
  if (su.mode === 'rubric' && su.criteria.length) out.push({ key: 'rubric', kind: 'rubric', tool: true });
  if (vids.length + got.cards.length > 1) {
    for (const f of vids) out.push({ key: 'file:' + f.path, kind: 'video', label: anonOn() ? fileLabel(st, f.name) : f.kind === 'link' ? linkName(f) : f.name, tag: 'file:' + fileTag(st, f.path) });
    for (const c of got.cards) out.push(c.kind === 'file' ? { key: 'file:' + c.f.path, kind: 'f:' + c.f.name, label: fileLabel(st, c.f.name), tag: 'file:' + fileTag(st, c.f.path) } : { key: docKey(c.d), kind: 'f:' + c.d.name, label: fileLabel(st, c.d.name), tag: 'doc:' + (anonOn() ? fileTag(st, c.d.file || c.d.pages[0][0]) : c.d.file || c.d.name) });
  }
  return out;
}
// One at a time: everything there is, whenever there are two things or more.
function oneTabs(st, got, su) {
  const out = [], vids = st.files.filter(f => f.kind === 'link' || f.kind === 'media');
  if (su.mode === 'rubric' && su.criteria.length) out.push({ key: 'rubric', kind: 'rubric', tool: true });
  for (const f of vids) out.push({ key: 'file:' + f.path, kind: 'video', label: anonOn() ? fileLabel(st, f.name) : f.kind === 'link' ? linkName(f) : f.name, tag: 'file:' + fileTag(st, f.path) });
  for (const c of got.cards) out.push(c.kind === 'file' ? { key: 'file:' + c.f.path, kind: 'f:' + c.f.name, label: fileLabel(st, c.f.name), tag: 'file:' + fileTag(st, c.f.path) } : { key: docKey(c.d), kind: 'f:' + c.d.name, label: fileLabel(st, c.d.name), tag: 'doc:' + (anonOn() ? fileTag(st, c.d.file || c.d.pages[0][0]) : c.d.file || c.d.name) });
  return out.length > 1 ? out : [];
}
// a player put away stops, so nothing plays unseen (a site's own player: YouTube and Vimeo hear a pause; Drive's can't be told)
function hush(box) {
  for (const m of box.querySelectorAll('video,audio')) try { m.pause(); } catch {}
  for (const fr of box.querySelectorAll('iframe')) try { const o = new URL(fr.src).origin, w = fr.contentWindow; if (!w) continue;
    if (/youtube/.test(o)) w.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), o); else if (/vimeo/.test(o)) w.postMessage(JSON.stringify({ method: 'pause' }), o); } catch {}
}
const spHasVideo = tabs => tabs.some(x => x.kind === 'video') && tabs.some(x => x.kind !== 'video' && !x.tool);
// (one at a time, the student's own file comes before the rubric: the scores are in the panel already)
const spChoose = (tabs, one) => { const f = k => tabs.find(x => x.kind === k); return f(spConf().tab) || f('video') || (one && tabs.find(x => !x.tool)) || f('rubric') || tabs[0]; };
const spWanted = tabs => { const c = spConf(); return tabs.length > 0 && (!!c.on || (!c.noVid && spHasVideo(tabs))); };
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

// The pane's bar: its tabs, where it sits, close; and the edge that sizes it (drag, double-click for the usual size, or the arrows).
function SideBar({ tabs, on, at, onPick, onClose, onAt, onSize, canTwo, canOne }) {
  const grip = useRef(null), last = useRef(0);
  const down = e => {
    e.preventDefault();
    if (Date.now() - last.current < 400) { last.current = 0; onSize(null); return; }   // a double click: the usual size
    const g = grip.current, paper = g.closest('.mk-paper'), x0 = e.clientX, y0 = e.clientY; g.setPointerCapture(e.pointerId); g.classList.add('on');
    const share = ev => { const r = paper.getBoundingClientRect(), cs = getComputedStyle(paper), pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0, W = paper.clientWidth - pl - pr;
      return at === 'top' ? (ev.clientY - r.top - (parseFloat(cs.paddingTop) || 0) - SP_HEAD) / Math.max(1, paper.clientHeight) : (at === 'left' ? ev.clientX - r.left - pl : r.left + paper.clientWidth - pr - ev.clientX) / Math.max(1, W); };
    const mv = ev => { const v = clampN(share(ev), 0.15, 0.85), r = paper.getBoundingClientRect(); paper.style.setProperty('--sp-px', Math.round(v * (at === 'top' ? paper.clientHeight : r.width)) + 'px'); };
    g.onpointermove = mv;
    g.onpointerup = g.onpointercancel = ev => { g.onpointermove = g.onpointerup = g.onpointercancel = null; g.classList.remove('on');
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) last.current = Date.now(); else onSize(clampN(share(ev), 0.15, 0.85)); };
  };
  const key = e => {
    const d = (at === 'top' ? { ArrowDown: 1, ArrowUp: -1 } : at === 'left' ? { ArrowRight: 1, ArrowLeft: -1 } : { ArrowLeft: 1, ArrowRight: -1 })[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation(); const c = spConf(); onSize(clampN((at === 'top' ? c.h || 0.44 : c.w || 0.46) + d * 0.04, 0.15, 0.85));
  };
  const AT = [...(canTwo ? [['right', 'mark.sp_right'], ['left', 'mark.sp_left'], ['top', 'mark.sp_top']] : []), ...(canOne ? [['one', 'mark.sp_one']] : [])];
  const one = at === 'one', flip = one ? canTwo && 'two' : canOne && 'one';
  return <div class="mk-sph" data-sp>
    {!one && <div ref={grip} class="spgrip" role="separator" tabindex="0" aria-orientation={at === 'top' ? 'horizontal' : 'vertical'} aria-label={t('mark.sp_size')} title={t('mark.sp_size_tip')} onPointerDown={down} onKeyDown={key} data-spgrip><i /></div>}
    <div class="sptabs" role="tablist" aria-label={t(one ? 'mark.sp_one' : 'mark.sp_tabs')}>{tabs.map(x => <button type="button" role="tab" class="sptab" aria-selected={x.key === on ? 'true' : 'false'} onClick={() => onPick(x.key)} data-sptab={x.tag || x.key} data-raw={x.tool ? undefined : ''}>{x.tool ? t('mark.sp_rubric') : x.label.replace(/\.(pdf|docx?|docm|txt|rtf|jpe?g|png|heic|mp4|mov|m4a|mp3|webm)$/i, '')}</button>)}</div>
    {flip && <Button size="sm" variant="quiet" icon={one ? 'slides' : 'file'} title={t(one ? 'mark.sp_two_tip' : 'mark.sp_one_tip')} onClick={() => onAt(flip)} aria-label={t(one ? 'mark.sp_two' : 'mark.sp_one')} data-spmode={flip}><span class="spml">{t(one ? 'mark.sp_two' : 'mark.sp_one')}</span></Button>}
    <Menu label={t('mark.sp_where')} trigger={b => <IconButton {...b} icon="dots" size="sm" label={t('mark.sp_where')} data-spwhere />} items={AT.map(([k, l]) => ({ label: t(l), checked: at === k, onSelect: () => onAt(k) }))} />
    <IconButton icon="x" size="sm" label={t('mark.sp_close')} kbd="B" onClick={onClose} data-spclose />
  </div>;
}
// The rubric in full: every row with what each score means, highest score first unless this rubric is set to lowest first
// (setup.lowFirst, the switch at the top); a click gives that score, as in the score panel.
function SideRubric({ st, onSetup }) {
  const su = state().setup, g = st.grade.rubric, M = MK && MK.M, words = (i, v) => ((su.levels && su.levels[i]) || {})[v] || '';
  const any = su.criteria.some((_, i) => rowSteps(su, i).some(v => words(i, v)));
  const low = !!su.lowFirst;
  return <div class="in-sp mk-sprub">
    <div class="sporder"><Segmented size="sm" label={t('mark.sp_order')} value={low ? 'low' : 'high'} disabled={!M} onChange={v => M.setLevelOrder(v === 'low')}
      options={[{ value: 'high', label: t('mark.sp_high_first') }, { value: 'low', label: t('mark.sp_low_first') }]} /></div>
    {!any && <p class="mute">{t('mark.sp_no_words')} <button type="button" class="link" onClick={onSetup} data-spedit>{t('mark.su_menu')}</button></p>}
    {su.criteria.map((c, i) => { const v = g[i];
      return <section class="sprow"><h4><span data-raw>{c}</span><em>{v == null ? '' : fmtNum(v) + ' / ' + rowTop(su, i)}</em></h4>
        <div class="splv">{rowSteps(su, i).filter(w => w % 1 === 0 && (w > 0 || words(i, w))).sort((x, y) => (low ? x - y : y - x)).map(w =>
          <button type="button" class={'splvb' + (v === w ? ' on' : '')} aria-pressed={v === w ? 'true' : 'false'} disabled={!M} onClick={() => M.setRow(i, w)} data-sprow={i} data-spv={w}><b>{w}</b>{words(i, w) && <span data-raw>{words(i, w)}</span>}</button>)}</div></section>; })}
  </div>;
}

function Paper({ batch, cur, zoom, ver, FU, ctl, onSp, onZoom, onSetup, order, zoomAnchor, hidden }) {
  const st = batch.students[cur], [got, setGot] = useState(() => peekPages(st)), area = useRef(null), [size, setSize] = useState([0, 0]), was = useRef(null);
  const reading = useRef(null), lastScroll = useRef({});
  const [view] = useState(paperView);
  // Saving a cover or applying incoming edits re-renders the screen. Remove
  // stale pictures before the first frame, including behind a closing dialog.
  useLayoutEffect(() => { view.sync(!!hidden); });
  useEffect(() => {
    const check = e => { if (e.key === 'gs.nameFind') view.sync(); };
    addEventListener('storage', check);
    return () => removeEventListener('storage', check);
  }, [view]);
  useEffect(() => (PL && area.current ? PL.watchMod(area.current) : undefined), [!!PL]);
  useEffect(() => {
    // Cached/prefetched students swap immediately with zero loading-spinner flash; same student after a file change stays steady.
    let live = true;
    const changedSt = !was.current || was.current[0] !== batch || was.current[1] !== cur;
    const cached = changedSt ? peekPages(st) : null;
    if (changedSt) {
      setGot(cached);
      Object.assign(lastScroll.current, { top: 0, left: 0, applied: 0, line: null });
      if (area.current) { area.current.scrollTop = 0; area.current.scrollLeft = 0; }
    }
    was.current = [batch, cur, ver];
    use({ cur });
    seam.ready = false;
    if (st) openPages(st, () => live, FU && FU.impAuto, { fresh: !changedSt }).then(r => { if (live) { setGot(r); seam.ready = true; } });
    return () => { live = false; };
  }, [batch, cur, ver]);
  useEffect(() => PL?.prefetchSoon(batch, cur, got, order), [!!PL, got, cur, order]);
  // A fold changes the fit scale. Keep the same point on the visible page at the top of the paper, even
  // halfway through a multi-page file. Headers, spaces between pages and other files don't scale with it.
  useLayoutEffect(() => {
    const el = area.current, here = reading.current, a = zoomAnchor && zoomAnchor.current;
    reading.current = null;
    if (!el) return;
    const fit = () => state().activeEditor?.fit?.();   // the open box is placed by what is on screen, so after the scroll below
    const pos = lastScroll.current = { w: el.clientWidth, h: el.clientHeight };
    if (here && here.canvas.isConnected) {
      const r = here.canvas.getBoundingClientRect(), p = el.getBoundingClientRect();
      pos.line = here;
      el.scrollTop = pos.top = el.scrollTop + r.top - p.top + here.y * r.height;
      if (here.x != null) el.scrollLeft = pos.left = el.scrollLeft + r.left - p.left + here.x * r.width;
      pos.applied = el.scrollTop;
      return fit();
    }
    if (!a || Date.now() - a.t > 240) return fit();
    el.scrollTop = Math.max(0, a.fy * el.scrollHeight - a.ay);
    el.scrollLeft = Math.max(0, a.fx * el.scrollWidth - a.ax);
    fit();
  }, [zoom, size[0], size[1]]);
  // a finger moves the page once a pencil has been used, two pinch to zoom, a palm does nothing (src/touch.js)
  const zr = useRef(zoom); zr.current = zoom;
  useEffect(() => area.current && installTouch(area.current, { zoom: () => zr.current, setZoom: onZoom, commit: () => { if (MK) MK.M.commit(); },
    stamping: () => MK?.M.stampTool(), double: (canvas, at) => import('../mark/textfit.js').then(m => m.textFit(area.current, canvas, at, zr.current, onZoom), e => console.error(e)),
    selecting: () => { const s = state(); return s.tool === 'select' && !s.selected && !s.activeEditor && !s.scorePlacing && !MK?.M.stampTool(); } }), []);
  useEffect(() => {
    const el = area.current; if (!el) return;
    let raf = 0;
    // Below a breakpoint, the padding and the gaps between pages also
    // change. By the time ResizeObserver runs it is too late to reconstruct
    // the old line from scrollTop alone. Remember it as the reader scrolls.
    const lineAt = (top, left) => {
      const p = el.getBoundingClientRect();
      for (const canvas of el.querySelectorAll('.doc:not(.in-sp):not(.sp-off) canvas[data-page]')) {
        const r = canvas.getBoundingClientRect(), dy = top - el.scrollTop + p.top - r.top;
        if (dy >= 0 && dy < r.height) return { canvas, y: dy / r.height, x: left > 0 ? (left - el.scrollLeft + p.left - r.left) / r.width : null };
        if (dy < 0) break;
      }
    };
    // When the view grows, the browser can clamp scrollTop before ResizeObserver runs.
    // Remember the requested line until the reader scrolls again, even if both pages fit.
    const remember = () => {
      const pos = lastScroll.current;
      if (pos.w !== el.clientWidth || pos.h !== el.clientHeight || pos.applied === el.scrollTop || el.closest('[data-mark-edit]')) return;
      pos.top = el.scrollTop; pos.left = el.scrollLeft; pos.applied = null;
      pos.line = lineAt(pos.top, pos.left);
    };
    const measure = () => {
      raf = 0;
      // Keep the old scale and anchor while the editor follows the keyboard. Apply a
      // fold once, when viewport.js has put the paper back and released the editor.
      if (el.closest('[data-mark-edit]')) return;
      const cs = getComputedStyle(el), w = el.clientWidth - (parseFloat(cs.paddingLeft) || 18) - (parseFloat(cs.paddingRight) || 18), h = el.clientHeight;
      const pos = lastScroll.current, top = pos.top ?? el.scrollTop, left = pos.left ?? el.scrollLeft;
      if (pos.w && (pos.w !== el.clientWidth || pos.h !== h) && top > 0) {
        reading.current = pos.line?.canvas.isConnected ? pos.line : lineAt(top, left);
      }
      // where the paper is, for the focus timer, which keeps to its right side and off the tools (mark.css)
      const b = el.getBoundingClientRect(); document.documentElement.style.setProperty('--mk-in', b.top + 'px ' + (innerWidth - b.right) + 'px ' + (innerHeight - b.bottom) + 'px ' + b.left + 'px');
      setSize(prev => (prev[0] === w && prev[1] === h ? prev : [w, h]));
    };
    measure();
    el.addEventListener('scroll', remember);
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
    const ro = window.ResizeObserver && new ResizeObserver(schedule), keyboard = new MutationObserver(schedule);
    if (ro) ro.observe(el); else addEventListener('resize', schedule);
    keyboard.observe(document.documentElement, { attributeFilter: ['data-mark-edit'] });
    return () => { el.removeEventListener('scroll', remember); ro?.disconnect(); removeEventListener('resize', schedule); keyboard.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
  // until the effect above has run for a newly opened student, what was got is the last student's
  const fresh = !!was.current && was.current[0] === batch && was.current[1] === cur, gotNow = fresh ? got : null;
  // Zoomed in past the whole page, the next paper opens at the same place side to side (read here, before the last paper leaves the
  // page), so she doesn't slide every paper past its margin again.
  const keepX = useRef(null);
  if (!fresh && was.current && area.current && zoom > 1 && keepX.current == null) keepX.current = area.current.scrollLeft / area.current.scrollWidth;
  useLayoutEffect(() => {
    const el = area.current, x = keepX.current;
    if (zoom <= 1) keepX.current = null;
    else if (x != null && gotNow && el.scrollWidth > el.clientWidth + 1) { keepX.current = null; el.scrollLeft = lastScroll.current.left = x * el.scrollWidth; }
  });
  if (!fresh || was.current[2] !== ver) seam.ready = false;   // the pages are opening again: not ready until they have
  // the side pane: what it can show, whether it is open and on what, and where it sits
  const [mine, setMine] = useState(null), [, spAgain] = useState(0);
  const twoT = st && gotNow ? spTabs(st, gotNow, state().setup) : [], oneT = st && gotNow ? oneTabs(st, gotNow, state().setup) : [];
  const one = !!spConf().one && oneT.length > 0, tabs = one ? oneT : twoT;
  const base = mine && st && mine.k === st.key ? mine : { k: st && st.key, shown: spWanted(tabs), key: (spChoose(tabs, one) || {}).key };
  const sel = base.shown ? tabs.find(x => x.key === base.key) || spChoose(tabs, one) : null;
  const spOpen = key => {
    if (!tabs.length) { toast(t('mark.sp_nothing')); return; }
    spSet({ on: true, noVid: null });
    const k = key && tabs.some(x => x.key === key) ? key : (sel || spChoose(tabs, one)).key;
    if (key) spSet({ tab: tabs.find(x => x.key === k).kind });
    setMine({ k: st.key, shown: true, key: k });
  };
  const spClose = () => { spSet({ on: null, noVid: spHasVideo(tabs) ? true : spConf().noVid }); setMine({ ...base, shown: false }); };
  const spGo = x => { spSet({ tab: x.kind }); setMine({ k: st.key, shown: true, key: x.key }); }, fromRub = useRef(false);
  const spPick = key => { const x = tabs.find(y => y.key === key); if (!x) return; fromRub.current = false; spGo(x); };
  // One at a time: whatever is put away stops playing
  useEffect(() => { if (one && sel && area.current) for (const el of area.current.querySelectorAll(':scope > .sp-off')) hush(el); }, [one, sel && sel.key, st && st.key]);
  if (ctl) ctl.current = { toggle: () => (sel ? spClose() : spOpen()), open: spOpen, has: k => tabs.some(x => x.key === k) };
  useEffect(() => { if (onSp) onSp({ n: tabs.length, shown: !!sel }); }, [tabs.length, !!sel]);
  const c = spConf(), W = size[0], H = size[1];
  let at = !sel ? '' : one ? 'one' : c.at === 'left' || c.at === 'top' ? c.at : 'right';
  if ((at === 'right' || at === 'left') && W < SP_SIDE + SP_MAIN + 16) at = 'top';   // a narrow window: one above the other
  const side = at === 'right' || at === 'left', px = !at || at === 'one' ? 0 : at === 'top' ? Math.round(clampN((c.h || 0.44) * H, SP_TOP, Math.max(SP_TOP, H - 180))) : Math.round(clampN((c.w || 0.46) * W, SP_SIDE, W - 16 - SP_MAIN));
  const inSp = k => !!at && sel.key === k;
  const roomOf = k => !at || at === 'one' ? W : inSp(k) ? (side ? px - 24 : W - 24) : side ? W - px - 16 : W;
  const tallOf = k => at === 'top' && inSp(k) ? px - 24 : H;
  const cl = k => at === 'one' ? (inSp(k) ? ' sp-on' : ' sp-off') : inSp(k) ? ' in-sp' : '';
  const spSize = v => { spSet(at === 'top' ? { h: v } : { w: v }); spAgain(n => n + 1); };
  // One at a time and back keep the side she chose; going one at a time first shows what was beside the paper, or the video. With the
  // rubric beside it, that is the paper itself, and the rubric is beside it again after (unless she has picked a tab since)
  const spAt = k => { const file = oneT.find(x => !x.tool);
    if (k === 'one' && sel.tool && file) { spGo(file); fromRub.current = true; } else if (k !== 'one' && fromRub.current) { fromRub.current = false; spGo(sel.tool ? sel : { kind: 'rubric', key: 'rubric' }); }
    if (k === 'one') spSet({ one: true }); else if (k === 'two') spSet({ one: null }); else spSet({ one: null, at: k === 'right' ? null : k }); spAgain(n => n + 1); };
  const n = st ? st.files.length + 5 : 0;
  return <div class={'mk-paper' + (at ? ' sp-' + at : '')} ref={area} tabindex="-1" style={at ? { '--sp-px': px + 'px', '--sp-h': H + 'px', gridTemplateRows: side ? 'repeat(' + n + ', auto)' : undefined } : undefined}>
    {st && PM && <PM.ReadingCards key="rd" st={st} />}{!st ? null : !st.files.length ? <><EmptyState icon="inbox" title={t('mark.nothing_in')} />{FU && <FU.FilesFoot key={st.key} st={st} name={shownName(st, cur)} />}</>
      : !gotNow ? <div class="loading" aria-busy="true" />
      : <>{FU && <FU.GroupBand key="band" st={st} />}{st.files.filter(f => f.kind === 'link').concat(st.files.filter(f => f.kind === 'media')).map(f => <div key={'file:' + f.path} class={'fwrap' + cl('file:' + f.path)}><header class="fhead"><span data-raw>{anonOn() ? fileLabel(st, f.name) : f.kind === 'link' ? linkName(f) : f.name}</span><span class="mute">{t(f.kind === 'media' ? 'mark.v_recording' : 'mark.v_link_kind')}</span>{FU && <FU.AddTag st={st} f={f} />}{FU && <FU.CarryTag st={st} f={f} />}<span class="grow" />{FU && <FU.FileMenu st={st} path={f.path} name={fileLabel(st, f.name)} />}</header><MediaFile key={f.path} st={st} f={f} /></div>)}
        {gotNow.cards.map(c => c.kind === 'file' ? <div key={'file:' + c.f.path} class={'fwrap' + cl('file:' + c.f.path)}>{FU && c.f.added && c.f.kind !== 'docx' && <FU.AddTag st={st} f={c.f} />}{FU && <FU.CarryTag st={st} f={c.f} />}{FU && <FU.FileMenu st={st} path={c.f.path} name={fileLabel(st, c.f.name)} />}{c.f.kind === 'docx' && c.f.data ? <WordPaper key={c.f.path} st={st} f={c.f} FU={FU} /> : <OtherFile key={c.f.path} st={st} f={c.f} />}</div>
        : <section key={docKey(c.d)} class={'doc' + cl(docKey(c.d))}>
          <header class="fhead"><span data-raw>{fileLabel(st, c.d.name)}</span>{FU && <FU.AddTag st={st} f={st.files.find(f => f.path === (c.d.file || c.d.pages[0][0])) || {}} />}{!c.on && <span class="pill">{t(c.auto ? 'mark.left_out_auto' : 'mark.left_out')}</span>}{FU && <FU.CarryTag st={st} f={st.files.find(f => f.path === (c.d.file || c.d.pages[0][0])) || {}} />}<span class="grow" />{FU && !c.on && <FU.BackIn st={st} d={c.d} />}{FU && <FU.FileMenu st={st} path={c.d.file || c.d.pages[0][0]} name={fileLabel(st, c.d.name)} d={c.d} on={c.on} auto={c.auto} />}</header>
          {PL && <PL.DocLinks st={st} pages={c.pages} M={MK && MK.M} />}
          {c.pages.map(pg => <Page key={pg._id || (pg.file.path + '|' + pg.idx)} pg={pg} view={view} room={roomOf(docKey(c.d))} tall={tallOf(docKey(c.d))} zoom={zoom} FU={FU} PL={PL} />)}
        </section>)}{FU && <FU.FilesFoot key={st.key} st={st} name={shownName(st, cur)} />}
        {at && <SideBar key="sp-bar" tabs={tabs} on={sel.key} at={at} onPick={spPick} onClose={spClose} onAt={spAt} onSize={spSize} canTwo={twoT.length > 0} canOne={oneT.length > 0} />}
        {at && sel.tool && <SideRubric key="sp-rubric" st={st} onSetup={onSetup} />}</>}
  </div>;
}

// The score, as the current app's panel has it: a row for each criterion with its steps (or points), the total and percent,
// Missing / Excused / Late, the comment, and Next to score. Until the marking tools have loaded it shows the score and can't change it.
// Enter presses Next to score only from nowhere in particular (a score slider, the paper, or the heading, where the keyboard starts
// when the papers open), never over a button she has reached with the keyboard.
// a number key scores from anywhere but a box she types in; a score slider counts as nowhere in particular
const keyable = () => { const a = document.activeElement; return !a || !(a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || a.classList.contains('srange'); };
const free = () => { const a = document.activeElement; return !a || a === document.body || (a.classList && a.matches('.srange,.mk-paper,.mk-title')); };
const ptsBox = () => document.querySelector('.mk-pts input');
// an anchor paper's tag in the list (src/anchors.js anchorTag)
const AN = { high: 'mark.an_high', mid: 'mark.an_mid', low: 'mark.an_low' };
const STATUS = [['missing', () => t('mark.missing')], ['excused', () => t('mark.excused')], ['late', () => t('mark.late')]];
function ScorePanel({ batch, cur, onNext, onPrev, FU, fm, first, last, solo, onCalc, onSolo, onSetup, onFold }) {
  // pointing at a score shows what it means, in place of the words for the score given (src/rubrics.js levelPreview)
  // tap: a press on a row's slider that hasn't moved it: on the score given, it takes the score off again; a drag from there moves it
  const [peek, setPeek] = useState(null), sbody = useRef(null), tap = useRef(null);
  useEffect(() => { if (sbody.current) sbody.current.scrollTop = 0; }, [batch, cur]);
  const st = batch.students[cur]; if (!st) return null;
  const g = gradeOf(st), max = maxPoints(), name = shownName(st, cur), su = state().setup, M = MK && MK.M, off = !M;
  const file = st.files[0], row = M ? M.rowInHand() : -1, gr = st.grade;
  const next = () => (M ? M.goNext() : onNext());
  const stamp = r => { if (!state().pages.length) return toast(t('mark.stamp_open')); if (M.scoreStamp(r)) toast(t('mark.stamp_where')); };
  // the points box: up and down go to the last or next student, not half a point; Enter leaves the box
  const ptsKey = e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.currentTarget.blur(); (e.key === 'ArrowDown' ? onNext : onPrev)(); } };
  const lvl = (i, v) => (v == null ? '' : String((su.levels && su.levels[i] && su.levels[i][v]) || ''));
  // Missing or Excused over scores already given: they stay, set aside
  const aside = noScore(st), kept = aside && (rowsIn(st) > 0 || (gr.points != null && gr.points !== '')), left = g.partial && su.mode === 'rubric' ? su.criteria.length - rowsIn(st) : 0;

  return <aside class="mk-side" aria-label={t('mark.score')}><div ref={sbody} class="mk-sbody">
    <div class="who"><Avatar name={name} /><div><h2 class="t4" data-raw>{name}</h2>
      <p class="mute">{t('mark.n_of', { n: (anonOn() ? anonOrder().indexOf(cur) : cur) + 1, of: batch.students.length })}{file ? <>, <span data-raw>{fileLabel(st, file.name)}</span></> : ''}</p>{PM && <PM.Sent st={st} />}</div>
      {PM && M && <PM.PaperMore st={st} cur={cur} onSolo={solo ? null : onSolo} onSetup={onSetup} />}
      {onFold && <IconButton icon="chr" size="sm" label={t('mark.panel_fold')} kbd="]" onClick={onFold} />}</div>
    <div class="mk-report-slot" />
    {fm ? <><h3 class="mk-h">{t('mark.fb_head')}</h3>
      <p class="mute">{t('mark.fb_text')} {PM && M && <PM.ChangeType />}</p>
      <div class="mk-fb"><Button aria-pressed={gr.fb ? 'true' : 'false'} icon={gr.fb ? 'check' : undefined} disabled={off} onClick={() => M.setFb(!gr.fb)} kbd="F" data-fb>{t(gr.fb ? 'mark.fb_done' : 'mark.fb_mark')}</Button>
        {!gr.fb && !last && <Button variant="primary" disabled={off} onClick={() => { M.setFb(true); onNext(); }} kbd="Shift F" data-fbnext>{t('mark.fb_next')}</Button>}</div></>
    : <>{FU && M && <FU.IbAsk />}{PM && M ? <PM.ScoreHead onSetup={onSetup} /> : <h3 class="mk-h vh">{t('mark.score')}</h3>}
    {su.mode === 'rubric' ? <div class={'mk-crits' + (aside ? ' aside' : '')}>{su.criteria.map((c, i) => { const v = gr.rubric[i], steps = rowSteps(su, i), top = rowTop(su, i), k = steps.indexOf(v), many = steps.length > 12;
      const pct = k < 0 ? 0 : steps.length > 1 ? (k / (steps.length - 1)) * 100 : 100, pk = peek && peek.i === i && lvl(i, peek.v), say = pk || lvl(i, v), words = Object.values((su.levels && su.levels[i]) || {}).some(Boolean);
      return <div class={'mk-crit' + (i === row ? ' on' : '') + (v == null ? ' unset' : '') + (many ? ' many' : '')} data-row={i} style={{ '--f': pct / 100 }}>
        <div class="cn"><button type="button" class="nm" tabindex="-1" onClick={() => M && M.pickRow(i)} data-raw>{c}</button>{M && <IconButton icon="stamp" size="sm" label={t('mark.stamp_row', { c })} tabindex="-1" disabled={v == null} onClick={() => stamp(i)} data-critstamp={i} />}<em>{v == null ? <small>{'– / ' + top}</small> : <>{fmtNum(v)}<small>{' / ' + top}</small></>}</em></div>
        <div class="strack"><input type="range" class={'srange' + (v == null ? ' unset' : '')} min="0" max={steps.length - 1} step="1" value={Math.max(0, k)} disabled={off}
          aria-label={t('mark.row_score', { c })} aria-valuetext={v == null ? t('mark.not_scored') : t('mark.v_of', { v: fmtNum(v), of: top }) + (say ? ', ' + say : '')}
          onInput={e => { tap.current = null; M.setRow(i, steps[+e.currentTarget.value], { toggle: false, slide: true }); }} onPointerDown={e => { M.leftPoints(); tap.current = { i, x: e.clientX }; }} onFocus={M && M.leftPoints}
          onClick={e => { const a = tap.current, r = e.currentTarget.getBoundingClientRect(), tw = many ? 22 : 46; tap.current = null;
            if (a && a.i === i && k >= 0 && e.detail < 2 && Math.abs(e.clientX - a.x) < 4 && Math.abs(e.clientX - r.left - tw / 2 - (r.width - tw) * pct / 100) <= tw / 2) M.setRow(i, v); }}
          onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (v != null) M.setRow(i, v); }
            if (e.key === 'Enter' && prefs.get('gs.enterNext', null) !== false) { e.preventDefault(); e.currentTarget.blur(); if (!solo) next(); } }} />
        <div class="sticks" role="group" aria-label={t('mark.row_score', { c })}>{steps.map((w, j) => <button type="button" class={w % 1 ? 'half' : ''} style={{ '--at': steps.length > 1 ? j / (steps.length - 1) : 0, '--st': 1 / Math.max(1, steps.length - 1) }} data-v={w} tabindex="-1" aria-pressed={v === w ? 'true' : 'false'} disabled={off} onClick={() => M.setRow(i, w)} onMouseEnter={() => setPeek({ i, v: w })} onMouseLeave={() => setPeek(null)}>{fmtNum(w)}</button>)}</div></div>
        {(say || words) && <p class={'lvl mute' + (pk ? ' peek' : '')} title={say} data-raw data-lvl={say ? i : undefined}>{say || '\u00a0'}</p>}
      </div>; })}</div>
      : <div class={'mk-pts' + (aside ? ' aside' : '')}><PointsBox key={st.key} gr={gr} M={M} onKeyDown={ptsKey} /><span class="mute">{t('mark.out_of_pts', { n: su.outOf })}</span></div>}
    {kept ? <div class="total" data-kept><p class="mute">{t('mark.not_counted', { s: STATUS.find(x => x[0] === gr.status)[1]() })}</p></div> : FU && M && ibSetup() ? <FU.IbTotal st={st} onStamp={() => stamp(null)} /> : <div class={'total' + (g.total == null ? ' none' : '')}><b>{g.total != null ? fmtNum(g.total) : '–'}</b><span class={'mute' + (left ? ' sofar' : '')}>{left ? t('mark.so_far', { n: left }) : max ? t('mark.out_of', { n: fmtNum(max) }) : ''}</span>
      <span class="grow" /><span class="pct">{g.pct != null && !g.partial ? fmtNum(g.pct) + '%' : ''}</span>
      {M && g.total != null && !noScore(st) && <IconButton icon="stamp" size="sm" label={t('mark.stamp_tip')} onClick={() => stamp(null)} data-stampscore />}</div>}
    {g.total == null && <p class="mute nosc">{t('mark.no_score')}</p>}</>}
    <CommentBox key={st.key} st={st} off={off} onInput={(v, dictated) => M.setComment(v, { quiet: !dictated, dictated })} onLeave={() => M && M.leftComment()} />
    {M && <CommentChips getText={() => st.grade.comment || ''} onAdd={c => { const cur0 = st.grade.comment || ''; M.setComment(cur0.trim() ? cur0.replace(/\s+$/, '') + ' ' + c : c); }} />}
    <Rove class="mk-stat" role="group" aria-label={t('mark.mark_as')}>{STATUS.map(([k, l]) => <button type="button" class="chip" aria-pressed={gr.status === k ? 'true' : 'false'} disabled={off} data-status={k} onClick={() => M.setStatus(k)}>{gr.status === k && <Icon name="check" size="xs" />}{l()}</button>)}{FU && M && <FU.ScoreMore st={st} />}</Rove>
    {FU && M && <FU.Anchors st={st} />}
    {FU && M && <FU.PastWork st={st} />}
    {TN && M && <TN.NotesPart st={st} />}</div>
    {/* Previous, Next to score and Next: one stop in the Tab order (Next to score first), the arrow keys among them */}
    {!solo && <Rove class="foot" role="group" aria-label={t('mark.students')}><IconButton icon="chl" variant="plain" label={t('mark.prev')} onClick={onPrev} disabled={first} data-prev />
      {fm ? <><IconButton icon="chr" variant="plain" label={t('mark.next')} onClick={onNext} disabled={last} data-next-plain />{M && batch.students.some(x => x !== st && !noScore(x) && !x.grade.fb) && <Button variant="quiet" size="sm" kbd="N" onClick={next} data-nextfb data-rovehome>{t('mark.next_fb')}</Button>}</>
        : <><Button variant="primary" kbd="Enter" onClick={next} data-next data-rovehome>{t('mark.next_score')}</Button><IconButton icon="chr" variant="plain" label={t('mark.next')} onClick={onNext} disabled={last} data-next-plain /></>}</Rove>}
  </aside>;
}

// The points box shows what she types as she types it; what can't be read as a score leaves the one she had, and says so as she leaves.
function PointsBox({ gr, M, onKeyDown }) {
  const [typed, setTyped] = useState(null), bad = useRef(false);
  return <input type="text" inputmode="decimal" aria-label={t('mark.points')} value={typed ?? (gr.pk != null && gr.pk !== '' ? gr.pk + '%' : gr.points)} disabled={!M} onKeyDown={onKeyDown}
    onInput={e => { setTyped(e.currentTarget.value); bad.current = !M.setPoints(e.currentTarget.value, e.currentTarget); }}
    onBlur={() => { if (M) M.leftPoints(); setTyped(null); if (bad.current) toast(t('mark.pts_how')); bad.current = false; }} />;
}

// The comment for the student: a long text box, so it has dictation like every other (ui Mic); words go in where the cursor is.
// Local text state keeps typing instant without re-rendering the entire 30-student marking screen on every keystroke.
function CommentBox({ st, off, onInput, onLeave }) {
  const ta = useRef(null);
  const val = st.grade.comment || '';
  // Assigning a saved value also puts an untouched caret at the end. Leave the caret alone during input.
  useLayoutEffect(() => { const v = st.grade.comment || ''; const b = ta.current; if (!b || b.value === v) return;
    const at = document.activeElement === b && b.selectionEnd < b.value.length && b.selectionEnd; b.value = v; if (at !== false) b.setSelectionRange(at, at); }, [st, val]);
  return <span class="dfield mk-cbox"><textarea ref={ta} class="mk-cmt" dir="auto" aria-label={t('mark.comment_for')} placeholder={t('mark.comment_for_ph')} disabled={off} data-raw
    onInput={e => onInput(e.currentTarget.value, e.dictated)} onBlur={onLeave} onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.blur(); }} />{!off && <Mic target={() => ta.current} />}</span>;
}
// Her saved comments, one click from the comment box (src/markscreen.js cmtChips): the first three as chips, the rest and saving this
// one under Saved comments. They are the comment bank the current app keeps (gs.bank), changed through students/write.js.
let BANK = null;
function CommentChips({ getText, onAdd }) {
  const [bank, setBank] = useState(BANK), [open, setOpen] = useState(false), cbRef = useRef(null);
  useAway(open, cbRef, () => setOpen(false));
  useEffect(() => { let live = true; const read = () => PARTS.cbank().then(m => m.readBank()).then(b => { BANK = b; if (live) setBank(b); }, e => console.error(e));
    // saved here, or in another window (H-061: its storage event)
    const other = e => { if (e.key === 'gs.bank' || e.key === null) read(); }; addEventListener('storage', other);
    read(); const off = onSaved(e => { if (e.kind === 'setting' && e.id === 'gs.bank') read(); }); return () => { live = false; off(); removeEventListener('storage', other); }; }, []);
  if (!bank) return null;
  const short = c => { c = String(c).replace(/\s+/g, ' ').trim(); return c.length > 26 ? c.slice(0, 25).trimEnd() + '…' : c; };
  const save = () => { const c = getText().trim(); if (!c) return toast(t('mark.cb_type_first')); if (bank.includes(c)) return toast(t('mark.cb_already'));
    PARTS.cbank().then(m => m.addToBank(c, t('mark.cb_saved_step'))).then(b => { BANK = b; setBank(b); toast(t('mark.cb_saved')); }, e => console.error(e)); };
  return <Rove class="mk-cbank" role="group" aria-label={t('mark.cb_saved_comments')}>{bank.slice(0, 3).map(c => <button type="button" class="chip" title={c} data-raw onClick={() => onAdd(c)} data-cbank>{short(c)}</button>)}
    <span ref={cbRef} class="mk-cbm"><button type="button" class="chip" aria-haspopup="menu" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(v => !v)} data-cbmore>{t('mark.cb_saved_comments')}</button>
      {open && <div class="mk-lfmenu up" role="menu" aria-label={t('mark.cb_saved_comments')} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}>
        <button type="button" role="menuitem" onClick={() => { setOpen(false); save(); }} data-cbsave><span>{t('mark.cb_save')}</span></button>
        {bank.length ? bank.map(c => <button type="button" role="menuitem" title={c} data-raw onClick={() => { setOpen(false); onAdd(c); }}><span>{c.length > 90 ? c.slice(0, 89) + '…' : c}</span></button>) : <p class="mute">{t('mark.cb_none')}</p>}
        <a class="link" href={href('settings', 'marking')} data-cbedit>{t('mark.cb_edit')}</a></div>}</span></Rove>;
}

// Only this student (src/solo.js): when a student comes to the desk, the screen shows them and nobody else. Only a flag in this
// browser (gs.solo); the list, the tabs and the way to anyone else step aside, and it ends only by holding the button for 1.5 s.
// A flag with no time (from before, or come in through sync) or older than three hours is let go (11/23: an old one kept taking over).
const soloOf = b => {
  const s = prefs.get('gs.solo', null);
  if (s && !(s.at > 0 && Date.now() - s.at <= 3 * 3600e3 && s.at <= Date.now() + 6e4)) { prefs.del('gs.solo'); return null; }
  return s && b && s.id === b.id && s.key != null ? s : null;
};
function SoloBar({ st, name, asg, onEnd }) {
  const [hold, setHold] = useState(false), tm = useRef(0), [SW, setSW] = useState(null);
  useEffect(() => { let live = true; PARTS.solowork().then(m => live && setSW(() => m.OtherWork), e => console.error(e)); return () => { live = false; }; }, []);
  const down = on => { clearTimeout(tm.current); setHold(on); if (on) tm.current = setTimeout(() => { setHold(false); onEnd(); }, 1500); };
  useEffect(() => () => clearTimeout(tm.current), []);
  return <div class="mk-solo" role="region" aria-label={t('mark.solo')}>
    <Icon name="user" /><b>{t('mark.solo')}</b><span data-raw>{name}</span><span class="mute" data-raw>{asg}</span><span class="grow" />{SW && <SW st={st} />}
    <button type="button" class={'btn sm mk-hold' + (hold ? ' holding' : '')} data-soloend onPointerDown={e => { if (e.button === 0) { e.preventDefault(); down(true); } }} onPointerUp={() => down(false)} onPointerLeave={() => hold && down(false)} onPointerCancel={() => down(false)}
      onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) down(true); } }} onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') down(false); }} onContextMenu={e => e.preventDefault()}>
      <span class="fill" aria-hidden="true" /><span>{t('mark.solo_hold')}</span></button>
  </div>;
}

function RubricAsk({ ask }) {
  if (!ask) return null;
  const { q, done } = ask;
  return <Dialog open title={t('mark.which_rubric')} onClose={() => done(null)} actions={<>
    <Button onClick={() => done(null)}>{t('mark.not_now')}</Button>
    <Button onClick={() => done('b')}>{t(q.fit ? 'mark.fits' : 'mark.with_work')}</Button>
    <Button variant="primary" onClick={() => done('a')}>{t(q.fit ? 'mark.last_saved' : 'mark.on_card')}</Button></>}>
    <p>{t('mark.which_rubric_text')}</p></Dialog>;
}

// What a download is called before it is open: its card in the library, or its own line (m) when no card points at it.
function cardOf(id, m) {
  const l = prefs.get('gs.lib', null) || {}, mine = m && m.id === id ? m : {};
  for (const c of [...(l.classes || []), l.loose]) for (const u of (c && c.units) || []) for (const it of u.items || []) if (it.batchId === id || (mine.asg && it.id === mine.asg)) return { cls: c === l.loose ? null : c, name: it.name };
  return { cls: null, name: mine.name || '' };
}
export default function MarkScreen({ route, classes }) {
  useEffect(listenForInput, []);
  useEffect(giveBackKeys, []);
  const id = route.params.id, tab = TABS.includes(route.params.tab) ? route.params.tab : 'mark';
  const [w, setW] = useState(null), [err, setErr] = useState(null), [cur, setCur] = useState(0), [ask, setAsk] = useState(null);
  const [zoom, setZoom] = useState(() => keep('zoom') || 1), [, tick] = useState(0), zr = useRef(zoom), zoomAnchor = useRef(null); zr.current = zoom;
  const zoomTo = (z, at) => {
    z = Math.min(3, Math.max(0.5, Math.round(z * 1000) / 1000));
    if (z === zr.current) return;
    if (MK) MK.anchorZoom(zoomAnchor, at);
    zr.current = z; setZoom(z); keep('zoom', z);
  };
  // the list's filter (this visit to this assignment only), the list folded to a strip ([, gs.listOpen), the score panel folded away
  // (], gs.panels.R), and Only this student (gs.solo)
  const [Calc, setCalc] = useState(null);
  // Hide names and Check the covers (mark/covers.jsx), loaded when first asked for
  const [CV, setCV] = useState(null), [cvDlg, setCvDlg] = useState(null);
  const cvCtx = { M: MK && MK.M, open: i => pickRef.current(i), cur: () => state().cur, reopen: () => setVer(v => v + 1) };
  const checkCovers = async j => { const m = CV || await PARTS.covers(); setCV(m); setCvDlg({ k: 'check', st: state().batch.students[j] }); };
  const hideNames = async again => { const m = CV || await PARTS.covers(); setCV(m); if (again) return m.shuffle(cvCtx); if (anonOn()) m.setAnon(false, cvCtx); else setCvDlg({ k: 'anon' }); };
  const spCtl = useRef(null), [sp, setSp] = useState({ n: 0, shown: false });
  const openCalc = () => { if (Calc) return setCalc(null); PARTS.calc().then(m => setCalc(() => m.Calculator), e => console.error(e)); };
  const [lf, setLf] = useState('all'), [fold, setFoldS] = useState(() => prefs.get('gs.listOpen', null) === false), [noR, setNoR] = useState(() => !!(prefs.get('gs.panels', {}) || {}).R), [soloK, setSoloK] = useState(0);
  useEffect(() => setLf('all'), [id]);
  // the keys read these, not the render's own values, so a key pressed again before the keys are set up anew still turns it back
  const foldR = useRef(fold), noRR = useRef(noR); foldR.current = fold; noRR.current = noR;
  const setFold = v => { foldR.current = v; setFoldS(v); prefs.set('gs.listOpen', !v); };
  const setPanel = v => { noRR.current = v; setNoR(v); prefs.set('gs.panels', { ...(prefs.get('gs.panels', {}) || {}), R: v }); };
  useEffect(() => { if (!w) return; let off = null, live = true;
    PARTS.marking().then(m => { if (!live) return; MK = m; off = m.start({ toast: text => toast(text), openStudent: i => pickRef.current(i), changed: () => tick(n => n + 1), zoom: { get: () => zr.current, set: zoomTo, anchor: zoomAnchor } }); tick(n => n + 1);
      PARTS.pdflinks().then(x => { PL = x; if (live) tick(n => n + 1); }, e => console.error(e));
      PARTS.pmore().then(x => { PM = x; if (live) tick(n => n + 1); return x.topbar(); }).then(x => { TB = x; if (live) tick(n => n + 1); }, e => console.error(e)); });
    // leaving: the steps go with the screen, so Ctrl Z elsewhere never changes a download that is closed (a step the lifted code
    // makes after that goes nowhere)
    return () => { live = false; if (off) off(); forget(); use({ undoStack: [], redoStack: [] }); }; }, [w]);
  // again: the download opened once more from storage (another window saved it), on the student she was on (wantKey)
  const [again, setAgain] = useState(0), wantKey = useRef(null), [dl, setDl] = useState(null);
  useEffect(() => {
    let live = true, release, unlock; setW(null); setErr(null); setDl(null); seam.read = false; seam.ready = false;
    // the opener (mark/open.js, with the lifted opening code) loads as a part of its own, so it isn't in this screen's own load
    protectWork(id).then(done => { unlock = done; if (!live) return done(); return PARTS.bring(); })
      .then(O => live && O.openKept(id, { question: q => new Promise(done => setAsk({ q, done: v => { setAsk(null); done(v); } })), onStep: (n, of) => live && setDl({ n, of, say: 'mark.from_drive' }), onPaper: (n, of) => live && setDl({ n, of, say: 'mark.opening_n' }) }))
      .then(r => { if (!live) return; setDl(null); if (!r) return goBack(() => go('home'));
        release = setOpenWork(r.batch, saveOpen, unlock); setW(r);
        const want = keep('want'); if (want) keep('want', null);   // from a score in the gradebook (class/topaper.js)
        const k = wantKey.current || (want && want.id === id ? want.key : null), at = k ? r.batch.students.findIndex(st => st.key === k) : -1; wantKey.current = null;
        const n = at >= 0 ? at : Math.min(r.cur || 0, r.batch.students.length - 1); setCur(n); if (at >= 0) use({ cur: at }); }, e => { unlock?.(); if (e.name !== 'NotKept') console.error(e); if (live) setErr(e); });   // papers not kept here: the page says so, nothing went wrong
    // a comment or text box still open on the paper is finished first, so its words are in the last save however she leaves
    return () => { if (release && MK) MK.M.commit(); live = false; seam.ready = false; if (!release) unlock?.(); else release().catch(e => { if (!(e instanceof UnsavedPaper)) console.error(e); }); };
  }, [id, again]);
  // other windows: their saves come in when she comes back here, a download forgotten there closes here (mark/windows.js)
  useEffect(() => watchWindows({
    batch: () => (w && state().batch === w.batch ? w.batch : null), cur: () => state().cur,
    save: flushOpen,
    reopen: key => { wantKey.current = key; setAgain(n => n + 1); toast(t('mark.win_reopened')); },
    forgotten: () => { toast(t('mark.win_forgot')); goBack(() => go('home')); },
  }), [w]);
  const solo = w ? soloOf(w.batch) : null, soloI = solo ? w.batch.students.findIndex(st => st.key === solo.key) : -1;
  const pick = useCallback(i => { if (!w || state().batch !== w.batch) return; if (soloOf(w.batch)) return; const n = Math.max(0, Math.min(w.batch.students.length - 1, i)); if (MK) MK.M.commit(); if (n !== state().cur) seam.ready = false; setCur(n); use({ cur: n }); }, [w]);
  const pickRef = useRef(pick); pickRef.current = pick;
  // Only this student opens straight on them, after a reload too
  useEffect(() => { if (w && soloI >= 0 && cur !== soloI) { if (MK) MK.M.commit(); seam.ready = false; setCur(soloI); use({ cur: soloI }); } }, [w, soloI]);
  const fm = !!(MK && MK.M.fmNow());
  const order = w ? shownOrder(w.batch, lf, cur, fm) : [], at = order.indexOf(cur);
  const step = d => { const n = order[at + d]; if (n != null) pick(n); };
  const soloStart = () => { if (!w || !w.batch.students[cur]) return; if (MK) MK.M.commit(); prefs.set('gs.solo', { id: w.batch.id, key: w.batch.students[cur].key, at: Date.now() }); setSoloK(k => k + 1); };
  const soloEnd = () => { prefs.del('gs.solo'); setSoloK(k => k + 1); };
  // Grades, Insights and Return load as a part of their own, with the export engine and its libraries, the first time one opens.
  const [out, setOut] = useState(null);
  // the Examples tab (class/examples.jsx AsgExamples), between Insights and Return once the assignment has an example (exTabSay)
  const [EX, setEX] = useState(null), [exN, setExN] = useState(0);
  useEffect(() => { if (!w) return; let live = true; const tw = twinsOf(state().lib, w.batch.assignment);
    const read = () => import('../../students/index.js').then(S => S.exampleRecords()).then(l => live && setExN(l.filter(r => !r.gone && !r.watch && (r.work === w.batch.id || (r.asg && tw.includes(r.asg)))).length), () => {});
    read(); const off = onSaved(e => { if (e.kind === 'example') read(); }); return () => { live = false; off(); }; }, [w]);
  useEffect(() => { if (tab === 'examples' && !EX) PARTS.examples().then(setEX, e => console.error(e)); }, [tab]);
  useEffect(() => { if (!w || tab === 'mark' || tab === 'examples' || out) return; let live = true;
    Promise.all([PARTS.out(), PARTS.outEngine(), PARTS.marking()]).then(([p, E, m]) => { E.withMarking(m.M); seam.out = E; if (live) setOut({ Out: p.default, E }); }, e => console.error(e));
    return () => { live = false; }; }, [w, tab]);
  const openOn = i => { pick(i); go('mark', id, ''); };
  // A student's files changed (mark/change.js through mark/fileui.jsx, loaded with the tools): the paper opens again.
  const [FU, setFU] = useState(null), [ver, setVer] = useState(0), [carried, setCarried] = useState(false), [light, setLight] = useState(false), [rescans, setRescans] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  useEffect(() => setCarried(!!(w && w.carried)), [w]);
  useEffect(() => { if (!w || !MK) return; let live = true, un = null;
    PARTS.fileui().then(m => { if (!live) return; un = m.unwire; m.wire(MK.M, i => { if (i >= 0) pickRef.current(i); setVer(v => v + 1); }, spCtl); setFU(m); m.takeSplit(); m.pdfAuto(); m.impAutoNow();
      PARTS.typed().then(x => { x.useKeep(MK.M.keepSetup); TN = x; if (live) tick(n => n + 1); }, e => console.error(e));
      // the papers are read in the background as they open, as the current app reads them (src/app/open.js scanAll): a grade written on
      // a paper, notes made in other apps, and marks from other apps that could be hers
      // (a download opened again partway through, another window's work coming in, leaves the first read without its papers: not an error)
      PARTS.outEngine().then(E => { E.withMarking(MK.M); OE = E.X; return E.readPapers(); }).then(() => { seam.read = true; if (live) { m.impAutoNow().catch(e => console.error(e)); tick(n => n + 1); } }, e => { if (live) console.error(e); }); }, e => console.error(e));
    return () => { live = false; if (un) un(); }; }, [w, !!MK]);
  // What opened: a line after the papers open when there's something new to say, and the whole report from the student list.
  const [rep, setRep] = useState(null), [repList, setRepList] = useState(false);
  const [su, setSu] = useState(null);
  useEffect(() => { if (!w) return; let live = true; setRep(null); PARTS.report().then(m => { if (live) setRep(m); }, e => console.error(e)); return () => { live = false; }; }, [w]);
  useEffect(() => {
    if (!w) return;
    // on Grades, Insights, Examples and Return the paper is out of sight: no key changes it or moves to another student (Only this student shows the paper)
    const onMark = tab === 'mark' || !!solo;
    const offs = [
      register({ id: 'mark-next', keys: ['arrowdown', 'arrowright'], label: 'mark.next', when: () => onMark && !solo && !(MK && MK.M.pickedNow()), run: () => step(1) }),
      register({ id: 'mark-prev', keys: ['arrowup', 'arrowleft'], label: 'mark.prev', when: () => onMark && !solo && !(MK && MK.M.pickedNow()), run: () => step(-1) }),
      register({ id: 'mark-side', keys: 'b', label: 'mark.sp_key', group: 'mark.score', when: () => onMark && !solo && !!spCtl.current, run: () => spCtl.current.toggle() }),
      register({ id: 'mark-calc', keys: '=', label: 'mark.calc', when: () => onMark && !!MK && !Calc && !MK.M.resizable(), run: openCalc }),
      register({ id: 'mark-unscored', keys: 'n', label: 'mark.next_score', when: () => onMark && !!MK && !solo, run: () => MK.M.goNext() }),
      register({ id: 'mark-list', keys: '[', label: 'mark.list_keep', when: () => onMark && !solo, run: () => (TB && TB.pin()) || setFold(!foldR.current) }),
      register({ id: 'mark-panel', keys: ']', label: 'mark.panel_fold', when: () => onMark, run: () => setPanel(!noRR.current) }),
      register({ id: 'mark-solo', keys: 'i', label: 'mark.solo_start', when: () => onMark && !solo, run: soloStart }),
      // F turns Feedback complete on or off; Shift F sets it on and goes to the next student
      register({ id: 'mark-fb', keys: 'f', label: 'mark.fb_key', group: 'mark.score', when: () => onMark && !!MK && MK.M.fmNow() && !noScore(w.batch.students[cur]), run: e => { if (!e.shiftKey) return MK.M.setFb(!w.batch.students[cur].grade.fb); MK.M.setFb(true); if (!solo) step(1); } }),
      // on a score slider too, as the current app's scoreKey(e, onRange): the number scores that row, and the next row's slider takes the keyboard
      register({ id: 'mark-score', keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.'], label: 'mark.key_score', group: 'mark.score', inInputs: true, when: () => onMark && !!MK && !MK.M.fmNow() && (state().setup.mode === 'rubric' || !!ptsBox()) && keyable(), run: e => {
        // one total for the paper: the number starts typing in its box
        if (state().setup.mode !== 'rubric') { const b = ptsBox(); b.focus(); b.value = e.key; b.dispatchEvent(new Event('input', { bubbles: true })); return; }
        const sl = e.target.closest && e.target.closest('.srange') && e.target.closest('[data-row]');
        const r = MK.M.scoreKey(e.key, sl ? +sl.dataset.row : null);
        if (sl) setTimeout(() => { const n = document.querySelector('.mk-crit[data-row="' + MK.M.rowInHand() + '"] .srange'); if (n) n.focus({ preventScroll: true }); });
        if (r === 'none') toast(t('mark.every_row')); else if (r === 'over') toast(t('mark.row_top', { n: rowTop(state().setup, MK.M.rowInHand()) })); else if (r === 'nohalf') toast(t('mark.no_half'));
      } }),
      register({ id: 'mark-enter', keys: 'enter', label: 'mark.next_score', group: 'mark.score', when: () => onMark && !!MK && !solo && free() && prefs.get('gs.enterNext', null) !== false, run: () => MK.M.goNext() }),
    ];
    // with Only this student on, nothing that could show someone else answers: finding, the list, the command bar
    const shut = e => { if (solo && (e.key === '/' || e.key === '[' || e.key === '?' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'))) e.preventDefault(); };
    addEventListener('keydown', shut, true);
    return () => { removeEventListener('keydown', shut, true); offs.forEach(f => f()); };
  }, [w, cur, lf, fold, noR, solo, fm, tab, Calc]);
  // leaving the Mark tab lets go of a picked mark (and closes a box being typed in), so nothing out of sight stays in hand
  useEffect(() => { if (tab !== 'mark' && !solo && MK) { MK.M.commit(); MK.M.letGo(); } }, [tab, !!MK]);
  const cls = w ? batchClass() : null;   // the class she put the papers in, or its assignment card's
  const [line, setLine] = useState(null), soon = useMemo(() => cardOf(id, line), [id, line]), title = w ? { cls, name: w.batch.name } : soon;
  useEffect(() => { if (!soon.name) import('../../students/index.js').then(S => S.meta.get(id)).then(m => m && setLine(m)).catch(e => console.error(e)); }, [id]);
  const marked = w ? w.batch.students.filter(isMarked).length : 0, n = w ? w.batch.students.filter(st => !st.gap || st.files.length).length : 0;
  const close = () => (cls ? go('class', cls.id, 'work') : go('home'));
  const openSetup = () => PARTS.setup().then(m => setSu(m), e => console.error(e));
  // Setup (the current app's More menu, This assignment): Rubric setup, Bring in files (several late papers at once, each sorted to its
  // student: mark/bringin.jsx) and Partners and videos (mark/partners.jsx)
  const [setupDlg, setSetupDlg] = useState(null);
  // Share with your assistant (mark/share.jsx), from this menu and from Insights; the assistant's name is handed in with ctx
  // A paper that needs a name: shown, and who it is from asked beside it (mark/stranger.jsx); from the opening line, one after another
  const askWho = (i, all) => { pick(i); PARTS.stranger().then(m => setSetupDlg({ k: 'tb', D: m.nameThem(w.batch.students[i], all && (n => pickRef.current(n))) }), e => console.error(e)); };
  const openShare = kind => PARTS.share().then(S => setSetupDlg({ k: 'sh', S, kind: typeof kind === 'string' ? kind : null }), e => console.error(e));
  // Grade sheet and Consistency from Find: the tab, and the view on it (screens/mark-out.jsx), at its own address (grades/sheet, insights/consistency)
  const [askV, setAskV] = useState(null), view = (k, v) => { setAskV({ v }); go('mark', id, k, { sheet: 'sheet', cons: 'consistency' }[v]); };
  const bringMany = () => PARTS.bringin().then(B => setSetupDlg({ k: 'fof', B }), e => console.error(e));
  const setupItems = [{ label: t('mark.su_menu'), icon: 'settings', onSelect: openSetup }, { label: t('mark.bf_menu'), icon: 'upload', onSelect: bringMany },
    // What opened (src/app/screens.js openRepBtn, A-121): the same report as the student list's menu
    ...(rep ? [{ label: t('mark.op_title'), icon: 'info', onSelect: () => setRepList(true) }] : []),
    { label: t('mark.pv_menu'), icon: 'people', onSelect: () => PARTS.partners().then(P => setSetupDlg({ k: 'pv', P }), e => console.error(e)) },
    { label: t('mark.qm_menu'), icon: 'check', onSelect: () => quick() },
    ...(w && (w.batch.clips || []).length ? [{ label: t('mark.cl_menu'), icon: 'play', onSelect: () => PARTS.clips().then(Cl => setSetupDlg({ k: 'cl', Cl }), e => console.error(e)) }] : []),
    { label: t('mark.sh_menu'), icon: 'assist', onSelect: openShare },
    { label: t('mark.calc'), icon: 'grades', kbd: '=', onSelect: openCalc },
    { label: t('mark.solo_start'), sub: t('mark.solo_tip'), icon: 'user', kbd: 'I', onSelect: soloStart },
    { label: t('mark.hn_sw'), sub: t('mark.hn_sw_tip'), checked: anonOn(), onSelect: () => hideNames() },
    ...(w && w.batch.quiz && w.batch.quiz.made ? [{ label: t('mark.qr_menu'), icon: 'image', onSelect: () => quizScan() }] : []),
    // Transcripts for every recording (mark/transcripts.jsx, loaded through More for this paper's part), only when there are recordings
    ...(w && w.batch.students.some(st => st.files.some(f => f.kind === 'media' || f.kind === 'link')) ? [{ label: t('mark.tr_menu'), icon: 'text', onSelect: () => PARTS.pmore().then(P => P.transcripts()).then(T => setSetupDlg({ k: 'tr', T }), e => console.error(e)) }] : []),
    // Gradebook, the unit plan and class page links, Bring back (mark/topbar.jsx)
    ...(w && TB ? TB.items({ batch: w.batch, cls, share: openShare, dlg: D => setSetupDlg({ k: 'tb', D }) }) : [])];
  // The command bar while an assignment is open (src/shell.js findRows): its students, its tabs, the Setup menu and closing it
  const setupRef = useRef(setupItems); setupRef.current = setupItems;
  useEffect(() => { if (!w) return; const g = t('mark.cmd_students'), th = t('mark.cmd_this');
    const offs = w.batch.students.map((st, i) => addCommand({ id: 'st-' + i, label: shownName(st, i), group: g, icon: 'user', run: () => openOn(i) }));
    TABS.forEach(k => offs.push(addCommand({ id: 'tab-' + k, label: TAB_LINE[k], group: th, icon: 'grades', run: () => go('mark', id, k === 'mark' ? '' : k) })));
    setupItems.forEach((x, n) => offs.push(addCommand({ id: 'su-' + n, label: x.label, group: th, icon: x.icon, run: () => setupRef.current[n] && setupRef.current[n].onSelect() })));
    offs.push(addCommand({ id: 'asg-close', label: () => t('mark.cmd_close'), group: th, icon: 'x', run: close }));
    if (cls) offs.push(addCommand({ id: 'asg-book', label: () => t('mark.cmd_book'), group: th, icon: 'grades', run: () => go('class', cls.id, 'grades') }));
    if (TB) offs.push(...TB.commands({ group: th, share: openShare, view, late: bringMany }));
    return () => offs.forEach(f => f()); }, [w, id, ver, setupItems.length, !!TB]);
  // a quiz made here (mark/quizread.jsx): Quiz scan shows what the scan read; before the first reading, it reads the papers first
  const quizScan = async again => { const R = await PARTS.quizread(); if ((again || !state().batch.quiz.lastRead) && !await R.readAll(!!again)) return; setSetupDlg({ k: 'qr', R }); };
  const readOnce = useRef(null);
  useEffect(() => { if (!w || !FU || readOnce.current === w.batch.id) return; readOnce.current = w.batch.id; const Q = w.batch.quiz; if (Q && Q.made && !Q.lastRead && Q.qs.some(q => q.auto)) quizScan().catch(e => console.error(e)); }, [w, FU]);
  // Quick mark (mark/quick.jsx): the cards once the quiz has boxes, the boxes (mark/quickboxes.jsx) before that or when she asks
  const quick = boxes => (boxes || !quizOn() ? PARTS.quickboxes().then(B => setSetupDlg({ k: 'qb', B })) : PARTS.quick().then(Q => setSetupDlg({ k: 'qm', Q }))).catch(e => console.error(e));
  return <div class={'markscreen' + (solo ? ' solo' : '') + (noR ? ' nor' : '')} data-tab={tab}>
    {solo && w && w.batch.students[cur] && <SoloBar st={w.batch.students[cur]} name={shownName(w.batch.students[cur], cur)} asg={w.batch.name} onEnd={soloEnd} />}
    <header class="mk-top">
      {!solo && <IconButton icon="x" label={t('mark.close')} onClick={close} />}
      <h1 class="mk-title">{title.cls && <span class="dot" />}{title.cls && (solo || !w ? <b data-raw>{title.cls.name}</b> : <a href={href('class', title.cls.id, 'work')} tabindex="-1" data-raw>{title.cls.name}</a>)}<span data-raw class="asg">{title.name}</span></h1>
      {!solo && <Tabs label={t('mark.tabs')} value={tab} onChange={v => go('mark', id, v === 'mark' ? '' : v)}
        tabs={TABS.filter(k => k !== 'examples' || exN || tab === k).map(k => ({ id: k, label: TAB_LINE[k](), count: k === 'examples' && exN ? exN : null }))} />}
      <LiveStatus onClose={close} anon={anonOn()} />
      {w && <span class="mk-save mute" role="status" data-save={MK ? MK.M.saveLabel() : 'saved'}>{saveLine(MK ? MK.M.saveLabel() : 'saved')}</span>}
      {/* marked so far and the average (one button to Insights), Quick mark and Setup: one stop in the Tab order */}
      <Rove class="mk-acts" role="toolbar" aria-label={t('mark.cmd_this')}>
      {w && (TB ? <TB.Prog batch={w.batch} fm={fm} X={OE} onOpen={() => go('mark', id, 'insights')} /> : <span class="mk-prog mute">{t('mark.marked_of', { n: marked, of: n })}<Progress value={marked} max={Math.max(1, n)} label={t('mark.marked_of', { n: marked, of: n })} /></span>)}
      {w && MK && !solo && quizOn() && <Button size="sm" icon="check" onClick={() => quick()} data-quicktop>{t('mark.qm_open')}</Button>}
      {!solo && (w && MK ? <Menu label={t('mark.setup_tip')} trigger={b => <Button {...b} icon="settings" size="sm" title={t('mark.setup_tip')} data-setupopen>{t('mark.setup')}</Button>} items={setupItems} />
        : <Button icon="settings" size="sm" disabled data-setupopen>{t('mark.setup')}</Button>)}</Rove>
    </header>
    {su && <su.SetupDialog onClose={() => setSu(null)} />}
    {setupDlg && setupDlg.k === 'fof' && <setupDlg.B.FilesOrFolder kind="bring" onClose={() => setSetupDlg(null)} onPick={list => setupDlg.B.bringFiles(list, o => setSetupDlg({ k: 'bring', B: setupDlg.B, ...o }))} />}
    {setupDlg && setupDlg.k === 'bring' && <setupDlg.B.BringFiles rows={setupDlg.rows} dups={setupDlg.dups} onClose={() => setSetupDlg(null)} />}
    {setupDlg && setupDlg.k === 'tr' && <setupDlg.T.Transcripts onClose={() => setSetupDlg(null)} />}
    {setupDlg && setupDlg.k === 'pv' && <setupDlg.P.Partners onClose={() => setSetupDlg(null)} />}
    {setupDlg && setupDlg.k === 'sh' && <setupDlg.S.Share ctx={{ ...cvCtx, ai: assistant() }} kind={setupDlg.kind === 'back' ? null : setupDlg.kind} back={setupDlg.kind === 'back'} onClose={() => setSetupDlg(null)} />}
    {setupDlg && setupDlg.k === 'tb' && <setupDlg.D onClose={() => setSetupDlg(null)} />}
    {PM && <PM.Keys />}{w && (TB ? <TB.Full fm={() => !!(MK && MK.M.fmNow())} /> : looseOn() && <LooseRoom />)}
    {setupDlg && setupDlg.k === 'cl' && <setupDlg.Cl.ClipStage onClose={() => setSetupDlg(null)} />}
    {setupDlg && setupDlg.k === 'qm' && <setupDlg.Q.QuickMark onClose={() => setSetupDlg(null)} onBoxes={() => quick(true)} onOpen={pick} />}
    {setupDlg && setupDlg.k === 'qr' && <setupDlg.R.QuizLook onClose={() => setSetupDlg(null)} onAgain={() => quizScan(true)} />}
    {setupDlg && setupDlg.k === 'qb' && <setupDlg.B.QuickBoxes onClose={() => setSetupDlg(null)} onSaved={on => (on ? quick() : setSetupDlg(null))} />}
    {CV && cvDlg && cvDlg.k === 'check' && <CV.CheckCovers ctx={cvCtx} start={cvDlg.start} st={cvDlg.st} onDone={() => { setCvDlg(cvDlg.back ? { k: cvDlg.back } : null); cvCtx.reopen(); }} />}
    <RubricAsk ask={ask} />
    {FU && rescans && <FU.Rescans onClose={() => setRescans(false)} onGo={tab === 'mark' ? pick : openOn} />}
    {err ? <EmptyState icon="inbox" title={t(err.name === 'NotKept' ? 'mark.not_kept' : 'mark.page_bad')} text={err.name === 'NotKept' ? t('mark.not_kept_text') : ''} />
      : !w ? <Waiting text={dl ? t(dl.say, { n: dl.n, of: dl.of }) : t('mark.opening')} {...dl} />
      : tab === 'examples' && !solo ? (EX ? <div class="mk-outwrap"><EX.AsgExamples batch={w.batch} twins={twinsOf(state().lib, w.batch.assignment)} label={quizLabel} /></div> : <div class="loading" aria-busy="true" />)
      : tab !== 'mark' && !solo ? (out && MK ? <div class="mk-outwrap"><out.Out tab={tab} cls={cls} sub={route.params.sub} ai={assistant().name} E={out.E} cur={cur} onOpen={openOn} onShare={openShare} onSheet={() => go('mark', id, 'grades')} rescans={FU ? FU.rescanList() : []} onRescans={() => setRescans(true)} onCovers={checkCovers} view={askV} /></div> : <Waiting text={t('mark.reading')} />)
      : <><div class="mk-body">
        {!solo && <StudentList batch={w.batch} cur={cur} onPick={pick} onReport={rep ? () => setRepList(true) : null} lf={lf} setLf={setLf} fold={fold} setFold={setFold} fm={fm} onHide={MK ? () => hideNames() : null} onShuffle={() => hideNames(true)} onWho={askWho} />}
        <div class="mk-mid" data-view-open={viewOpen ? '' : undefined}>
          {MK && <MK.Tools />}
          <Paper batch={w.batch} cur={cur} zoom={zoom} ver={ver} FU={FU} ctl={spCtl} onSp={setSp} onZoom={zoomTo} onSetup={openSetup} order={order} zoomAnchor={zoomAnchor}
            hidden={setupDlg?.k === 'qm' || setupDlg?.k === 'qb' || setupDlg?.k === 'sh' || cvDlg?.k === 'check'} />
          {FU && light && <FU.LightPanel onClose={() => setLight(false)} />}
          <button type="button" class="btn mk-view" aria-label={t('mark.view_tools')} title={t('mark.view_tools')}
            aria-expanded={String(viewOpen)} onClick={() => setViewOpen(!viewOpen)}>{t('mark.zoom', { n: Math.round(zoom * 100) })}</button>
          <Rove class="mk-zoom" role="toolbar" aria-label={t('mark.view_tools')}>{sp.n > 0 && <IconButton icon="slides" label={t('mark.sp_open')} kbd="B" aria-pressed={sp.shown ? 'true' : 'false'} onClick={() => spCtl.current && spCtl.current.toggle()} data-spbtn />}{noR && <IconButton icon="chl" label={t('mark.panel_show')} kbd="]" onClick={() => setPanel(false)} data-panelshow />}{FU && FU.rescanCount() > 0 && <IconButton icon="flag" label={t('mark.rs_title_n', { n: FU.rescanCount() })} title={t('mark.rs_title_n', { n: FU.rescanCount() })} onClick={() => setRescans(true)} data-rescans />}{FU && <IconButton icon="sun" label={t('mark.l_title')} aria-pressed={light ? 'true' : 'false'} onClick={() => setLight(v => !v)} data-light />}{TB && <TB.FullBtn />}<IconButton icon="minus" label={t('mark.zoom_out')} onClick={() => zoomTo(Math.round((zoom - 0.1) * 10) / 10)} />
            <button type="button" class="mk-z0" title={t('mark.zoom_reset', { key: pieces('mod+0').join(' ') })} onClick={() => zoomTo(1)} data-zoom0>{t('mark.zoom', { n: Math.round(zoom * 100) })}</button>
            <IconButton icon="plus" label={t('mark.zoom_in')} onClick={() => zoomTo(Math.round((zoom + 0.1) * 10) / 10)} /></Rove>
        </div>
        {!noR && <ScorePanel batch={w.batch} cur={cur} FU={FU} fm={fm} solo={!!solo} first={at <= 0} last={at < 0 || at >= order.length - 1} onCalc={openCalc} onSolo={soloStart} onSetup={openSetup} onFold={() => setPanel(true)} onNext={() => step(1)} onPrev={() => step(-1)} />}
      </div>
      {Calc && MK && <Calc M={MK.M} onClose={() => setCalc(null)} />}
      {CV && cvDlg && cvDlg.k === 'anon' && <CV.AnonDialog ctx={cvCtx} onClose={() => setCvDlg(null)} onCheck={i => setCvDlg({ k: 'check', start: i, back: 'anon' })} />}
      {rep && <rep.OpenedBar key={w.batch.id} folded={noR} onList={() => setRepList(true)} onName={i => askWho(i, true)} />}
      {FU && carried && <FU.CarryBox onClose={() => setCarried(false)} />}
      {rep && repList && <rep.OpenedList onClose={() => setRepList(false)} onGo={pick} onName={i => askWho(i, true)} />}</>}
  </div>;
}
