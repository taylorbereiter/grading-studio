// A class's Grades tab (design screenshot 5): the gradebook as the current app draws it on a class page (src/book.js bkTable), every
// number from the lifted engine (engines/gbook.js through students/book.js): each assignment of the term grouped by its type, each
// cell as the current app words it, each type's average and the term grade at the right with why it is what it is, the class
// average along the foot. The term and percent or points are switches above it; Copy scores copies the table as the current app does.
import { h, Fragment, Component } from 'preact';
import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'preact/hooks';
import { Segmented, Icon, EmptyState, Button, Menu, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { href, PARTS } from '../router.js';
import { copyText } from '../../services/clipboard.js';
import { useBook, classBook, handoff } from './data.js';
import { openPaperOf } from './topaper.js';
import { engine as B, change } from '../../students/book.js';
import * as undoList from '../../services/undo.js';
import { prefs } from '../../students/prefs.js';
import { onSaved } from '../../shared/saved.js';
import { fmtNum } from '../../engines/gcore.js';
import { itemIn, setCols, ColDialog, TypesDialog, SetupSheet, AddSheet } from './bookedit.jsx';
import { ChartsSheet } from './charts.jsx';
import { openEntry } from './entry.jsx';
import { tellTyped, badScore, maxOf, wasRounded, overMax, sayOver } from './typing.js';
import { PhoneScores } from './phscores.jsx';
import { useMatches } from '../layout.js';

import { MypBook, PredSheet, DpSay, GradingDialog } from './ib.jsx';
import { usePart } from '../parts.js';
import './lines.js';

// What-if: students left out of the class averages, per class, for this visit only and never saved (src/book.js bkLeftAll).
// External readers get a snapshot copy; mutations go through toggleLeft/clearLeft, which replace the Set and notify subscribers.
const leftAll = {}, leftSubs = new Set();
const notifyLeft = () => leftSubs.forEach(f => f());
const leftKey = id => String(id);
export const leftOf = id => new Set(leftAll[leftKey(id)] || []);
function toggleLeft(id, n) {
  const k = leftKey(id), next = new Set(leftAll[k] || []);
  if (next.has(n)) next.delete(n); else next.add(n);
  leftAll[k] = next;
  notifyLeft();
}
export function renameLeft(id, map) { const k = leftKey(id), was = leftAll[k]; if (was && [...map.keys()].some(n => was.has(n))) { leftAll[k] = new Set([...was].map(n => map.get(n) || n)); notifyLeft(); } }
function clearLeft(id) {
  const k = leftKey(id);
  if (!leftAll[k] || !leftAll[k].size) return;
  leftAll[k] = new Set();
  notifyLeft();
}
function useLeft(id) {
  const k = leftKey(id), [, bump] = useState(0);
  useEffect(() => { const f = () => bump(n => n + 1); leftSubs.add(f); return () => leftSubs.delete(f); }, []);
  return leftAll[k] || (leftAll[k] = new Set());
}
const onlyOn = () => prefs.get('gs.bkOnly', null) == 1;

const keep = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem('gsn.book.' + k)); sessionStorage.setItem('gsn.book.' + k, JSON.stringify(v)); } catch {} return null; };
const DEF = { ic: 'class.type_ic', sum: 'class.type_sum', fm: 'class.type_fm', xc: 'class.type_xc', '': 'class.type_none' };
// A type's short name: a default type in the app's words, the teacher's own as typed.
export const typeName = (id, own) => (DEF[id] != null && (!own || B.bkIsDef(id) || id === 'xc' || id === '') ? t(DEF[id]) : own);
const day = s => (s ? B.bkDay(s) : '');
export const pct = v => (v == null ? '' : B.pctAvgText(v));

// One cell as the current app words it (src/book.js bkCellText). Rendered directly as VNodes (not a per-cell component) for 30x40 speed.
function cellNode(cell, show, col) {
  if (col.type === 'xc') return cell && cell.xc ? <span class="bxc">+{fmtNum(cell.xc)}</span> : <span class="none">–</span>;
  if (!cell) return <span class="none">–</span>;
  if (cell.st === 'missing') return <span class="ms">{t('class.missing')}</span>;
  if (cell.st === 'excused') return <span class="st">{t('class.excused')}</span>;
  if (col.type === 'fm') return cell.fb ? <Icon name="check" size="sm" label={t('class.fb_done')} /> : cell.started ? <span class="st">{t('class.started')}</span> : <span class="none">–</span>;
  if (cell.pct == null) return cell.fb ? <Icon name="check" size="sm" label={t('class.fb_no_score')} /> : <span class="none">–</span>;
  const v = show === 'pts' && cell.total != null ? <>{fmt(cell.total)}<small>/{fmt(cell.max)}</small></> : cell.pct + '%';
  return <>{v}{cell.tries && <span class="tag" title={cell.tries} data-raw>{t('class.retake')}</span>}{cell.partial ? <span class="tag">{t('class.partial')}</span> : cell.out ? <span class="tag">{t('class.left_out')}</span> : cell.st === 'late' ? <span class="tag">{t('class.late')}</span> : null}</>;
}
const fmt = n => (n == null ? '' : fmtNum(n));
// A tick for feedback (copied as the current app's ✓).
const ticked = (cell, col) => !!cell && col.type !== 'xc' && !cell.st && cell.fb && (col.type === 'fm' || cell.pct == null);
const low = (cell, col) => col.type !== 'xc' && col.type !== 'fm' && cell && cell.pct != null && cell.pct < 60 && !cell.st;

export default function Grades({ classId, sub }) {
  const b = useBook(), [show, setShow] = useState(() => keep('show') || 'pct'), [term, setTerm] = useState(() => keep('term:' + classId)), tab = useRef(null);
  // The phone's open assignment and the table's active cell own their inputs until the
  // teacher exits them. Replacing either on a resize would drop an uncommitted value.
  const phone = useMatches('(max-width:640px)'), [held, hold] = useState(null);
  const [box, setBox] = useState(null), [whole, setWhole] = useState(false), [Imp, setImp] = useState(null), [only, setOnly] = useState(onlyOn), [pick, setPick] = useState(false);
  const [avgDp, setAvgDp] = useState(() => prefs.get('gs.avgDp', null));
  useEffect(() => {
    const sync = () => setAvgDp(prefs.get('gs.avgDp', null));
    const off = onSaved(e => { if (e.kind === 'setting' && e.id === 'gs.avgDp') sync(); });
    const onSto = e => { if (e.key === null || e.key === 'gs.avgDp') sync(); };
    if (typeof window !== 'undefined') window.addEventListener('storage', onSto);
    return () => { off(); if (typeof window !== 'undefined') window.removeEventListener('storage', onSto); };
  }, []);
  const left = useLeft(classId);
  // #/class/<id>/grades/type-<card> (the Assignments tab's No papers: just type the scores): that card's typing, then the address back
  useLayoutEffect(() => { if (!b || !/^type-/.test(sub || '')) return; setBox({ add: true, itId: sub.slice(5) }); location.replace(href('class', classId, 'grades')); }, [b, sub]);
  // grades/charts, grades/goals, grades/reports, grades/sheets: the card's sheet, opened (Find and the tab row reach them by address)
  useLayoutEffect(() => { if (!b || !['charts', 'goals', 'reports', 'sheets'].includes(sub)) return; setBox({ [sub]: true }); location.replace(href('class', classId, 'grades')); }, [b, sub]);
  const Gl = usePart('goals', !!(box && box.goals)), Rp = usePart('reports', !!(box && box.reports)), Ps = usePart('sheets', !!(box && box.sheets)), Mc = usePart('mypCharts', !!(box && box.charts && b && !b.error && (c0 => c0 && B.classWay(c0) === 'myp')((b.lib.classes || []).find(k => k.id === classId))));
  const x = b ? classBook(b, classId) : null;
  const xCols = x && x.cols, xConf = x && x.conf, xNow = x && x.now;
  const on = useMemo(() => { if (!xCols) return ''; const tabs0 = B.bkTabs(xCols); return term != null && tabs0.some(tb => tb[0] === term) ? term : xNow; }, [xCols, xNow, term]);
  const cols = useMemo(() => (!xCols ? [] : on === '*' ? xCols : xCols.filter(k => k.termId === on)), [xCols, on]);
  const ct = useMemo(() => (xConf ? B.bkCountTypes(xConf) : []), [xConf]);
  const labelOf = useCallback(id => { const k = B.bkCats().find(y => y[0] === id); return typeName(id, k && k[2]); }, []);
  // After scores are added or imported: the term they are in, and their column brought into view once it is drawn (its date may put it
  // in another term than the one shown, or in none).
  const choose = v => { setTerm(v); keep('term:' + classId, v); };
  const [seek, setSeek] = useState(null);
  const show1 = got => { if (!got || !got.id || !xConf) return; choose(B.bkTermOf({ due: got.due || '', term: got.term || '' }, xConf.terms)); setSeek(got.id); };
  const added = got => { setBox(null); show1(got); };
  useEffect(() => { if (x && handoff.added && handoff.cls === classId) { const got = handoff.added; handoff.added = null; show1(got); } }, [xCols]);
  useLayoutEffect(() => {
    const th = seek && tab.current && tab.current.querySelector('th[data-col="' + CSS.escape(seek) + '"]'); if (!th) return;
    keepClear(tab.current); th.scrollIntoView({ block: 'nearest', inline: 'nearest' }); th.classList.add('fresh'); setSeek(null);
  }, [seek, xCols, on, box]);
  if (!b) return <div class="loading" aria-busy="true" />;
  if (x && handoff.rows && handoff.cls === classId && !box) { const rows = handoff.rows; handoff.rows = null; PARTS.bki().then(m => { setImp(() => m.ImportSheet); setBox({ imp: true, rows }); }); }
  if (!x) return <EmptyState icon="warn" title={t('class.read_failed')} />;
  const { c, conf } = x;
  // no roster yet: add one, or bring in the old gradebook, whose students can become the roster (src/book.js:251)
  if (!c.names.length) return <><EmptyState icon="people" title={t('class.no_roster')} text={t('class.no_roster_text')} action={<span class="row gap"><a class="btn" href={href('class', classId, 'people')}>{t('class.add_roster')}</a>
    <Button icon="upload" onClick={() => PARTS.bki().then(m => { setImp(() => m.ImportSheet); setBox({ imp: true }); })} data-bki-first>{t('class.bki_menu')}</Button></span>} />
    {box && box.imp && Imp && <Imp x={x} onClose={added} />}</>;
  const tabs = B.bkTabs(x.cols);
  const termLabel = ([id, name]) => (id === '*' ? t('class.whole_year') : id === '' ? t(conf.terms.length ? 'class.outside_terms' : 'class.this_year') : name);
  const w = conf.w;
  const weights = ct.map(([id]) => t('class.weight', { type: labelOf(id), n: +w[id] })).join(', ');
  const termName = termLabel(tabs.find(tb => tb[0] === on) || ['', '']);
  const copy = () => {
    const el = tab.current; if (!el) return;
    const rows = [...el.querySelectorAll('tr')].filter(r => !r.classList.contains('cp-grp')).map(r => [...r.children].map(td => (td.dataset.copy || td.textContent).replace(/\s+/g, ' ').trim()).join('\t'));
    copyText(rows.join('\n')).then(ok => toast(t(ok ? 'class.copied_table' : 'class.copy_failed')));
  };
  // Assignments in no term, by the term that ended before each one's date (the first term when none had, the one now when there is no
  // date). Said where a teacher looks for them: under Outside the terms, and in the term whose break they were dated in.
  const outside = new Map(), ends = conf.terms.filter(tm => tm.start && tm.end).sort((p, q) => p.end.localeCompare(q.end));
  if (ends.length) for (const k of x.cols) if (!k.termId) { const past = ends.filter(tm => k.due && tm.end < k.due).pop(), to = past || (k.due ? ends[0] : ends.find(tm => tm.id === x.now) || ends[0]); if (on === '' || (past && on === to.id)) outside.set(to, [...(outside.get(to) || []), k]); }
  const countIn = (tm, list) => setCols(list, { term: tm.id }, true).then(() => { show1({ id: list[0].key, term: tm.id }); toast(t('class.u_col'), { undo: () => undoList.undo() }); }, e => console.error(e));
  const setOnlyKept = v => { if (v) prefs.set('gs.bkOnly', 1); else prefs.del('gs.bkOnly'); setOnly(v); };
  const untyped = x.cols.filter(k => !k.type), table = on !== '*', myp = x.way === 'myp', dp = x.way === 'dp';
  const more = [
    { label: t('class.term_setup'), sub: t('class.term_setup_sub'), icon: 'settings', onSelect: () => setBox({ setup: true }) },
    { label: t('class.graded_how_short'), icon: 'grades', onSelect: () => setBox({ grading: true }) },
    ...(dp ? [{ label: t('class.predicted_grades'), onSelect: () => setBox({ pred: true }) }] : []),
    ...(myp ? [] : [{ label: t('class.add_xc'), icon: 'plus', onSelect: () => setBox({ add: true, xc: true }) }, { label: t('class.bki_menu'), sub: t('class.bki_menu_sub'), icon: 'upload', onSelect: () => PARTS.bki().then(m => { setImp(() => m.ImportSheet); setBox({ imp: true }); }) }]),
    { label: t('class.mb_title'), sub: t('class.mb_sub'), icon: 'menu', onSelect: () => openEntry(x, x.lib, on) },
    { sep: true },
    ...(table && !myp ? [{ label: t('class.averages_only'), checked: only, onSelect: () => setOnlyKept(!only) }] : []),
    ...(table && !only && !myp ? [{ label: t('class.leave_out'), sub: t('class.leave_out_sub'), checked: pick, onSelect: () => setPick(!pick) }] : []),
    ...(myp && table ? [] : [{ label: t('class.copy_scores'), icon: 'copy', onSelect: copy, disabled: !cols.length }]),
  ];
  // a phone's Scores: the list is the term's own, and one assignment open for typing has the page to itself
  const phs = table && !myp && !whole && !!(held ?? phone) && x.cols.length > 0, one = phs && held === 'one';
  return <section class="book-wrap" aria-labelledby="h-book">
    <div class={'lhead' + (one ? ' sr' : '')}><h2 id="h-book">{t('class.gradebook')}</h2>
      {!one && <><span class="mute" data-book-sum><span data-raw>{termName}</span>{weights && !myp ? ', ' + t('class.weighted', { list: weights }) : ''}</span>
      <span class="end">{pick && <Button size="sm" onClick={() => setPick(false)} data-pick-done>{t('class.done')}</Button>}
        {!myp && <Button size="sm" variant="primary" icon="plus" onClick={() => setBox({ add: true })} data-book-add>{t('class.add_scores')}</Button>}
        <Menu label={t('class.more')} items={more} trigger={m => <Button {...m} size="sm" iconEnd="chd" data-book-more>{t('class.more')}</Button>} /></span></>}</div>
    {!one && <div class="bookbar">
      {tabs.length > 1 && <Segmented label={t('class.term')} value={on} onChange={choose} options={tabs.map(tb => ({ value: tb[0], label: termLabel(tb) }))} />}
      <span class="grow" />
      {table && !only && !myp && !phs && <Segmented size="sm" label={t('class.show')} value={show} onChange={v => { setShow(v); keep('show', v); }} options={[{ value: 'pct', label: t('class.show_pct') }, { value: 'pts', label: t('class.show_pts') }]} />}
    </div>}
    {!one && [...outside].map(([tm, list]) => <div class="cp-note" role="status" key={tm.id} data-outside={tm.id}><span>{t('class.outside_n', { n: list.length, name: list[0].name })}</span>
      <Button size="sm" onClick={() => countIn(tm, list)} data-count-in>{t('class.count_in_term', { term: tm.name })}</Button></div>)}
    {!one && untyped.length > 0 && <div class="cp-note" role="note" data-untyped>{untyped.length === 1 ? t('class.untyped_one', { name: untyped[0].name }) : t('class.untyped', { n: untyped.length })}
      <Button size="sm" onClick={() => setBox({ types: true })} data-set-types>{t('class.set_types')}</Button></div>}
    {phs ? <PhoneScores x={x} cols={cols} hold={hold} onTable={() => setWhole(true)} />
      : table && myp ? <MypBook x={x} cols={cols} all={x.cols} term={on} termName={termName} tab={tab} onAdded={show1} />
      : !table ? <Year x={x} ct={ct} labelOf={labelOf} tab={tab} /> : !cols.length ? <EmptyState icon="grades" title={t('class.nothing_graded', { name: c.name })} text={t('class.nothing_graded_text')} />
      : <Table x={x} cols={cols} show={show} ct={ct} labelOf={labelOf} term={on} tab={tab} only={only} pick={pick} left={left} avgDp={avgDp} hold={hold} onCol={col => setBox({ col })} />}
    {!one && table && !myp && cols.length > 0 && <details class="bkhow" data-book-how><summary>{t('class.how_title')}</summary>
      <p class="mute small">{[t('class.how_order'), ct.length ? t(on ? 'class.how_types_term' : 'class.how_types') : '', t('class.how_never'), cols.some(k => k.type === 'xc') ? t('class.how_xc') : '', only ? '' : t('class.how_typed')].filter(Boolean).join(' ')}</p></details>}
    {!one && c.names.length > 0 && <div class="gfoot"><button type="button" class="gl2" onClick={() => setBox({ charts: true })} data-open-charts><span class="ic"><Icon name="chart" /></span>
      <span><b>{t('class.charts')} <Icon name="chr" size="xs" /></b><p>{t(myp ? 'class.mc_card_say' : 'class.charts_say')}</p></span></button>
      <button type="button" class="gl2" onClick={() => setBox({ goals: true })} data-open-goals><span class="ic"><Icon name="target" /></span>
      <span><b>{t('class.gl_title')} <Icon name="chr" size="xs" /></b><p>{t('class.gl_card_say')}</p></span></button>
      <button type="button" class="gl2" onClick={() => setBox({ reports: true })} data-open-reports><span class="ic"><Icon name="edit" /></span>
      <span><b>{t('class.rp_title')} <Icon name="chr" size="xs" /></b><p>{t('class.rp_card_say')}</p></span></button>
      <button type="button" class="gl2" onClick={() => setBox({ sheets: true })} data-open-sheets><span class="ic"><Icon name="file" /></span>
      <span><b>{t('class.pss_open_all')} <Icon name="chr" size="xs" /></b><p>{t('class.pss_card_say')}</p></span></button></div>}
    {box && box.goals && Gl && <Gl.GoalsSheet x={x} cols={table ? cols : x.cols} term={on} left={left} onClose={() => setBox(null)} />}
    {box && box.reports && Rp && <Rp.ReportsSheet x={x} cols={table ? cols : x.cols} term={on} onClose={() => setBox(null)} />}
    {box && box.sheets && Ps && <Ps.SheetsSheet x={x} term={on} left={left} onClose={() => setBox(null)} />}
    {box && box.charts && myp && Mc && <Mc.MypChartsSheet x={x} cols={table ? cols : x.cols} all={b.cols} term={on} left={left} onClose={() => setBox(null)} />}
    {box && box.charts && !myp && <ChartsSheet x={x} cols={table ? cols : x.cols} all={b.cols} term={on} left={left} labelOf={labelOf} onClose={() => setBox(null)} />}
    {box && box.col && <ColDialog col={box.col} conf={conf} labelOf={labelOf} onClose={() => setBox(null)} onEditTyped={id => setBox({ add: true, itId: id })} onEntry={k => openEntry(x, x.lib, on, k)} />}
    {box && box.types && <TypesDialog cols={untyped} onClose={() => setBox(null)} />}
    {box && box.setup && <SetupSheet conf={conf} book={x.lib.book} onClose={() => setBox(null)} />}
    {box && box.imp && Imp && <Imp x={x} rows={box.rows} onClose={added} />}
    {box && box.grading && <GradingDialog c={c} onClose={() => setBox(null)} />}
    {box && box.pred && <PredSheet x={x} cols={cols} all={x.cols} term={on} termName={termName} onClose={() => setBox(null)} />}
    {box && box.add && <AddSheet c={c} cols={x.cols} conf={conf} labelOf={labelOf} itId={box.itId} xc={box.xc} onClose={added} />}
  </section>;
}

// Why a grade is what it is (src/book.js bkWhy), in words: each counted type's average and weight, extra credit, the cap.
function why(r, conf, ct, labelOf) {
  const parts = ct.map(([id]) => t('class.why_type', { type: labelOf(id), w: +conf.w[id], v: r.by[id] != null ? pct(r.by[id]) : t(conf.empty === 'zero' ? 'class.why_zero' : 'class.why_none') }));
  if (r.xcIc) parts.push(t('class.why_xc_ic', { n: fmt(r.xcIc) }));
  if (r.xcTerm) parts.push(t('class.why_xc', { n: fmt(r.xcTerm) }));
  if (r.capped) parts.push(t('class.why_cap'));
  return parts.join(' · ');
}

// Typing into the table (src/book.js bkCellEdit, bkKey, bkGridPaste): a cell takes the keys like a spreadsheet. Arrows and Tab move,
// Enter or a digit opens it, Enter goes down, Tab across, Escape leaves it as it was, Delete empties it; cells copied from a
// spreadsheet paste down and across. A score of a graded paper changes in its paper, so only typed-in cells (and a paper's column
// for a student with no paper) take keys. The arrows stop on a paper's score too: a click or Enter there opens that student's paper, and
// typing says where the score is changed.
const ofPaper = (col, cell) => !!(col.dl && cell && !cell.typed);
const sayPaper = (col, c, n) => toast(t('class.from_paper'), { action: { label: t('class.mis_open'), run: () => openPaperOf(col, c, n) } });
const editable = (col, cell) => !!(col.typed || (col.d && col.it)) && !(cell && !cell.typed);
const fbOnly = col => col.type === 'fm' && !(col.typed && col.typed.lv);
// still: only while the score is this one, for a button on a toast about it (typed again since, that score stays). old: takes the
// record this one goes over, as storage has it then (the table may not be drawn again yet from the save before).
function putScore(col, n, rec, label, { still, old } = {}) {
  return change(label || t('class.u_score'), l => { const it = col.it && itemIn(l, col.it.id); if (!it || (still && (recOf(it, n).v ?? null) !== still.v)) return; if (old) old.r = bare(recOf(it, n)); B.bkUse({ cls: col.cls }); B.bkPut({ ...col, it, typed: it.typed || null }, n, rec); }, true);
}
const recOf = (col, n) => ((col.typed || {}).s || {})[n] || {};
const bare = r => { const { t: at, ...x } = r || {}; return Object.keys(x).length ? x : null; };
const cellAt = (root, key, n) => root && root.querySelector('td[data-cell="' + CSS.escape(key) + '"][data-bkn="' + CSS.escape(n) + '"]');
// what: the cells the move stops on. After typing (and with Tab) only the ones that can be typed in, so Enter goes on down a column.
function nextCell(td, dr, dc, what = '[data-bked]') {
  const all = [...(dc ? td.parentElement : td.closest('tbody')).querySelectorAll('td' + what + (dc ? '' : '[data-cell="' + CSS.escape(td.dataset.cell) + '"]'))];
  return all[all.indexOf(td) + (dc || dr)] || null;
}

// The names, the headings and the Term grade stay put while the table moves under them: a cell brought into view has to clear them, by
// the size they have now (a long name or heading makes them bigger).
function keepClear(table) {
  const w = table && table.closest('.gbw'), row = w && table.tHead && table.tHead.rows[1]; if (!row) return;
  const held = el => (el && getComputedStyle(el).position === 'sticky' ? el.offsetWidth : 0), last = row.cells[row.cells.length - 1];
  w.style.scrollPadding = table.tHead.offsetHeight + 'px ' + (last.classList.contains('term') ? held(last) : 0) + 'px 2px ' + held(row.cells[0]) + 'px';
}

function shallowDiffers(a, b) {
  for (const k in a) if (!(k in b)) return true;
  for (const k in b) if (a[k] !== b[k]) return true;
  return false;
}
class GradeRow extends Component {
  shouldComponentUpdate(next) { return shallowDiffers(this.props, next); }
  render({ n, i, r, inRow, c, dp, flatCols, show, ct, conf, labelOf, term, pick, stopKey, editKey, editSeed, onToggle, onFinish }) {
    return <tr data-stu={i} class={inRow ? '' : 'out'}><th scope="row">{pick && <input type="checkbox" class="cp-pick" checked={inRow} aria-label={t('class.count_in', { name: n })} onChange={() => onToggle(n)} data-pick={i} />}
      <a class="stu" href={href('class', c.id, 'people', i + 1)}><span class="cav" aria-hidden="true" data-raw>{initials(n)}</span><span data-raw>{n}</span></a>{!inRow && <span class="tag">{t('class.left_out')}</span>}</th>
      {flatCols.map(({ col, sep }) => { const cell = col.cells.get(n), ed = editable(col, cell), pap = ofPaper(col, cell), on = editKey === col.key;
        return <td key={col.key} class={(sep ? 'sep' : '') + (low(cell, col) ? ' lo' : '') + (ed ? ' ed' : pap ? ' pap' : '')} data-cell={col.key} data-copy={ticked(cell, col) ? '✓' : undefined}
          {...(ed ? { 'data-bked': col.key, 'data-bkn': n, tabIndex: stopKey === col.key ? 0 : -1 } : pap ? { 'data-bkn': n, 'data-paper': col.key, title: t('class.from_paper'), tabIndex: stopKey === col.key ? 0 : -1 } : {})}>
          {on ? <span class="cinw"><input class="cin" defaultValue={editSeed != null ? editSeed : B.bkCellVal(recOf(col, n), col)} aria-label={t('class.cell_label', { name: n }) + (maxOf(col) ? ', ' + t('class.out_of', { n: fmt(maxOf(col)) }) : '')} data-cin
            ref={el => { if (el && !el.dataset.f) { el.dataset.f = '1'; el.focus(); if (editSeed != null) el.setSelectionRange(el.value.length, el.value.length); else el.select(); } }}
            onKeyDown={e => { const k = e.key, s = e.shiftKey ? -1 : 1;
              if (k === 'Enter' || k === 'Tab' || k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); onFinish(e.currentTarget, true, k === 'Tab' ? 0 : k === 'Enter' ? s : k === 'ArrowUp' ? -1 : 1, k === 'Tab' ? s : 0); }
              else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); onFinish(e.currentTarget, false); } }}
            onBlur={e => onFinish(e.currentTarget, true)} />{maxOf(col) ? <small aria-hidden="true" data-cin-max>/ {fmt(maxOf(col))}</small> : null}</span> : pap ? <a href={href('mark', col.dl)} tabIndex={-1}>{cellNode(cell, show, col)}</a> : cellNode(cell, show, col)}</td>; })}
      {ct.map(([id], j) => <td key={id} class={'avg' + (j ? '' : ' sep')}>{r.by[id] != null ? pct(r.by[id]) : <span class="none">–</span>}{id === 'ic' && r.xcIc ? <span class="tag">{t('class.xc_short')}</span> : null}</td>)}
      <td class={'term' + (ct.length ? '' : ' sep')} title={why(r, conf, ct, labelOf)} data-grade={r.grade != null ? Math.round(r.grade * 100) / 100 : ''} data-copy={r.grade != null ? pct(r.grade) : '–'}>
        {r.grade != null ? pct(r.grade) : <span class="none">–</span>}{dp && <DpSay c={c} p={r.grade} n={n} term={term} />}{r.soFar && r.grade != null ? <small>{t('class.so_far')}</small> : null}{r.xcTerm ? <span class="tag">{t('class.xc_short')}</span> : null}</td></tr>;
  }
}

function Table({ x, cols, show, ct, labelOf, term, tab, only, pick, left, avgDp, hold, onCol }) {
  const { c, conf } = x, w = conf.w, dp = x.way === 'dp';
  const [edit, setEdit] = useState(null), [at, setAt] = useState(null), want = useRef(null);
  const setAtSame = useCallback((key, n) => setAt(prev => (prev && prev[0] === key && prev[1] === n ? prev : [key, n])), []);
  useLayoutEffect(() => { if (edit) { hold(false); return () => hold(null); } }, [!!edit]);
  useLayoutEffect(() => { if (!want.current || edit) return; const td = cellAt(tab.current, want.current[0], want.current[1]); want.current = null; if (td) { keepClear(tab.current); td.focus(); td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }, [at, edit]);
  const groups = useMemo(() => (only ? [] : B.bkGroups(cols)), [only, cols]);
  const flatCols = useMemo(() => { const out = []; for (const g of groups) g.cols.forEach((col, j) => out.push({ col, sep: !j })); return out; }, [groups]);
  const byKeyMap = useMemo(() => new Map(cols.map(y => [y.key, y])), [cols]);
  const byKey = k => byKeyMap.get(k);
  const grades = useMemo(() => c.names.map(n => B.bkGrade(n, cols, conf)), [c.names, cols, conf]);
  const { inn, names } = useMemo(() => { const inn0 = c.names.map(n => !left.has(n)); return { inn: inn0, names: c.names.filter((_, i) => inn0[i]) }; }, [c.names, left]);
  const colAvgs = useMemo(() => flatCols.map(({ col }) => {
    if (col.type === 'xc') return t('class.n_given', { n: names.filter(n => col.cells.get(n)).length });
    if (col.type === 'fm') return names.filter(n => (col.cells.get(n) || {}).fb).length + '/' + names.length;
    const ps = []; for (const n of names) { const k = col.cells.get(n); if (B.bkCounts(k)) ps.push(k.pct); }
    return ps.length ? pct(B.bkMean(ps)) : '–';
  }), [flatCols, names, avgDp]);
  const outOfs = useMemo(() => flatCols.map(({ col }) => {
    let max = null; for (const k of col.cells.values()) if (k && k.max) { max = k.max; break; }
    return max ? t('class.out_of', { n: fmt(max) }) : day(col.due);
  }), [flatCols]);
  const avgOf = id => { const ps = []; for (let i = 0; i < grades.length; i++) if (inn[i]) { const v = id ? grades[i].by[id] : grades[i].grade; if (v != null) ps.push(v); } return ps.length ? pct(B.bkMean(ps)) : '–'; };
  const first = useMemo(() => { for (const n of c.names) for (const { col } of flatCols) if (editable(col, col.cells.get(n))) return [col.key, n]; for (const n of c.names) for (const { col } of flatCols) if (ofPaper(col, col.cells.get(n))) return [col.key, n]; return null; }, [c.names, flatCols]);
  const stop = at && byKey(at[0]) && c.names.includes(at[1]) ? at : first;
  const go = (key, n) => { want.current = [key, n]; setAt([key, n]); };
  const sorted = r => JSON.stringify(Object.entries(bare(r) || {}).sort());
  const commit = (col, n, text) => {
    const r = recOf(col, n), rec = B.bkParse(text, r, col), was = B.bkCellVal(r, col), old = { r: bare(r) }; if (String(text).trim() === was) return; if (rec === undefined) return badScore(col);
    if (JSON.stringify(rec) !== JSON.stringify(B.bkParse(was, r, col)) && sorted(rec) !== sorted(r)) putScore(col, n, rec, '', { old });
    if (col.type !== 'xc') tellTyped({ name: n, text, rec, old, col, max: maxOf(col), put: x => putScore(col, n, x, '', { still: rec }) });
  };
  const open = (td, seed) => {
    const col = byKey(td.dataset.bked), n = td.dataset.bkn; if (!col) return;
    if (fbOnly(col)) { const r = recOf(col, n); if (r.v != null) toast(t('class.fm_kept')); else putScore(col, n, { ...r, v: null, fb: !r.fb }); go(col.key, n); return; }   // a score from before it was formative stays
    setAtSame(col.key, n); setEdit({ key: col.key, n, seed });
  };
  const finishRef = useRef(null);
  finishRef.current = (inp, keepIt, dr, dc) => {
    if (!edit || inp.dataset.off) return; const col = byKey(edit.key), td = inp.closest('td'), n = edit.n;
    inp.dataset.off = '1';
    if (keepIt && col) commit(col, n, inp.value);
    const to = (dr || dc) && td ? nextCell(td, dr, dc) : null;
    setEdit(null); if (to) go(to.dataset.bked, to.dataset.bkn); else go(edit.key, n);
  };
  const onFinish = useCallback((inp, keepIt, dr, dc) => finishRef.current(inp, keepIt, dr, dc), []);
  const onKey = e => {
    const td = e.target.closest && e.target.closest('td[data-bkn]'); if (!td || e.target !== td || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key, col = byKey(td.dataset.cell), pap = !!td.dataset.paper;
    const mv = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1], Tab: [0, e.shiftKey ? -1 : 1] }[k];
    if (k === 'Enter' || k === ' ') { e.preventDefault(); return pap ? col && openPaperOf(col, c, td.dataset.bkn) : open(td); }
    if (mv) { const to = nextCell(td, mv[0], mv[1], k === 'Tab' && !pap ? '[data-bked]' : '[data-bkn]'); if (to || k !== 'Tab') e.preventDefault(); if (to) go(to.dataset.cell, to.dataset.bkn); return; }
    if (pap) { if (col && (k === 'Delete' || k === 'Backspace' || (k.length === 1 && /[\p{L}\d.,+-]/u.test(k)))) { e.preventDefault(); sayPaper(col, c, td.dataset.bkn); } return; }
    if ((k === 'Delete' || k === 'Backspace') && col) { e.preventDefault(); putScore(col, td.dataset.bkn, null, t('class.u_cleared')); return; }
    // any letter opens the cell with it: "late" typed on a score used to lose its first letters and be read as e, Excused
    if (k.length === 1 && /[\p{L}\d.,+-]/u.test(k) && !e.isComposing && col && !fbOnly(col)) { e.preventDefault(); return open(td, k); }
  };
  const onPaste = e => {
    const pap = e.target.closest && e.target.closest('td[data-paper]'); if (pap && byKey(pap.dataset.cell)) { e.preventDefault(); return sayPaper(byKey(pap.dataset.cell), c, pap.dataset.bkn); }
    const td = e.target.closest && e.target.closest('td[data-bked]'); if (!td) return;
    const text = (e.clipboardData || window.clipboardData).getData('text'), inp = td.querySelector('input');
    if (inp && !/[\t\n]/.test(text.trim())) return;
    e.preventDefault(); if (inp) { inp.dataset.off = '1'; setEdit(null); }
    const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n'), rows = [...td.closest('tbody').rows], j0 = [...td.parentElement.children].indexOf(td), puts = [];
    let row = rows.indexOf(td.parentElement), bads = 0, over = 0, round = 0, high = '';
    for (const line of lines) {
      const tr = rows[row++]; if (!tr) { over++; continue; }
      line.split('\t').forEach((v, j) => {
        const cell = tr.children[j0 + j], col = cell && cell.dataset.bked && byKey(cell.dataset.bked); if (!col || !v.trim() || fbOnly(col)) return;
        const n = cell.dataset.bkn, rec = B.bkParse(v, recOf(col, n), col); if (rec === undefined) { bads++; return; }
        puts.push([col, n, rec]); if (col.type !== 'xc') { if (wasRounded(v, rec)) round++; const m = maxOf(col); if (!high && overMax(rec, m)) high = sayOver(n, rec, m); }
      });
    }
    if (puts.length) change(t('class.u_paste'), l => { for (const [col, n, rec] of puts) { const it = col.it && itemIn(l, col.it.id); if (!it) continue; const k = { ...col, it, typed: it.typed || null }; B.bkUse({ cls: col.cls }); B.bkPut(k, n, rec); } }, true);
    go(td.dataset.bked, td.dataset.bkn);
    toast([t('class.pasted', { n: puts.length }), bads ? t('class.paste_bad', { n: bads }) : '', over ? t('class.paste_over') : '', high, round ? t('class.rounded_n', { n: round }) : ''].filter(Boolean).join(' '), high || round ? { ms: 8000 } : {});
  };
  const onBodyClick = e => {
    if (e.target.tagName === 'INPUT') return;
    // a paper's score: its own link, so a new tab still works; a plain click opens that student's paper
    const pap = e.target.closest && e.target.closest('td[data-paper]');
    if (pap) { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); const col = byKey(pap.dataset.cell); return col && openPaperOf(col, c, pap.dataset.bkn); }
    const td = e.target.closest && e.target.closest('td[data-bked]'); if (!td) return;
    if (edit && edit.key === td.dataset.bked && edit.n === td.dataset.bkn) return;
    open(td);
  };
  const onBodyFocus = e => {
    const td = e.target && e.target.tagName === 'TD' && e.target.dataset.bkn ? e.target : null;
    if (td) setAtSame(td.dataset.cell, td.dataset.bkn);
  };
  const toggle = useCallback(n => toggleLeft(c.id, n), [c.id]);
  return <div class={'card gbw' + (only ? ' only' : '')}><table class="book" ref={tab} data-book={c.id} data-term={term} onKeyDown={onKey} onPaste={onPaste}>
    <thead><tr class="cp-grp"><th />{groups.map(g => <th colSpan={g.cols.length} class="sep">{typeName(g.t, g.s)}{g.t === 'fm' ? ' · ' + (+w.fm > 0 ? w.fm + '%' : t('class.fb_only')) : g.t && g.t !== 'xc' && +w[g.t] > 0 ? ' · ' + w[g.t] + '%' : ''}</th>)}<th colSpan={ct.length + 1} class="sep" /></tr>
      <tr class="c" data-rove><th>{t('class.student')}</th>
        {flatCols.map(({ col, sep }, k) => <th key={col.key} class={sep ? 'sep' : ''} data-col={col.key}><button type="button" class="colbtn" tabIndex={k === 0 ? 0 : -1} title={t('class.col_menu')} onClick={() => onCol(col)}
          onKeyDown={e => { const all = [...e.currentTarget.closest('tr').querySelectorAll('.colbtn')], i = all.indexOf(e.currentTarget), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d && all[i + d]) { e.preventDefault(); all[i + d].focus(); } }}>
          <span data-raw>{col.name}</span><small>{outOfs[k]}</small></button></th>)}
        {ct.map(([id], j) => <th key={id} class={'avg' + (j ? '' : ' sep')} data-copy={t('class.avg_of', { type: labelOf(id) })}>{labelOf(id)}<small>{t('class.average_w', { n: +w[id] })}</small></th>)}
        <th class={'term' + (ct.length ? '' : ' sep')}>{t(term ? 'class.term_grade' : 'class.grade')}</th></tr></thead>
    <tbody onClick={onBodyClick} onFocusCapture={onBodyFocus}>{c.names.map((n, i) => <GradeRow key={i} n={n} i={i} r={grades[i]} inRow={inn[i]} c={c} dp={dp} avgDp={avgDp} flatCols={flatCols} show={show} ct={ct} conf={conf} labelOf={labelOf} term={term} pick={pick}
      stopKey={stop && stop[1] === n ? stop[0] : ''} editKey={edit && edit.n === n ? edit.key : ''} editSeed={edit && edit.n === n ? edit.seed : undefined} onToggle={toggle} onFinish={onFinish} />)}</tbody>
    <tfoot><tr><th scope="row">{t('class.class_average')}{left.size > 0 && <small class="cp-leftn">{t('class.without_n', { n: left.size })} · <button type="button" class="link" onClick={() => clearLeft(c.id)} data-count-all>{t('class.count_everyone')}</button></small>}</th>
      {flatCols.map(({ col, sep }, k) => <td key={col.key} class={sep ? 'sep' : ''}>{colAvgs[k]}</td>)}
      {ct.map(([id], j) => <td key={id} class={'avg' + (j ? '' : ' sep')}>{avgOf(id)}</td>)}<td class={'term' + (ct.length ? '' : ' sep')}>{avgOf('')}</td></tr></tfoot>
  </table></div>;
}

// The whole year (src/book.js bkYear): each term's type averages and grade side by side, then the year, the average of the terms a
// student has one in.
function Year({ x, ct, labelOf, tab }) {
  const { c, conf } = x, terms = conf.terms;
  if (!terms.length) return <EmptyState icon="cal" title={t('class.no_terms')} />;
  const per = terms.map(tm => x.cols.filter(k => k.termId === tm.id)), keys = ct.map(([id]) => id).concat(['']);
  const rows = c.names.map(n => { const g = per.map(cols => B.bkGrade(n, cols, conf)), yr = {}; for (const k of keys) { const v = g.map(r => (k ? r.by[k] : r.grade)).filter(v => v != null); yr[k] = v.length ? B.bkMean(v) : null; } return { n, g, yr }; });
  const head = () => keys.map((k, j) => <th class={(k ? 'avg' : 'term') + (j ? '' : ' sep')}>{k ? labelOf(k) : t('class.grade')}{k && <small>{t('class.average')}</small>}</th>);
  const v = x => (x != null ? pct(x) : <span class="none">–</span>);
  return <div class="card gbw"><table class="book year" ref={tab} data-book={c.id} data-term="*">
    <thead><tr class="cp-grp"><th />{terms.map(tm => <th colSpan={keys.length} class="sep" data-raw>{tm.name}</th>)}<th colSpan={keys.length} class="sep">{t('class.year')}</th></tr>
      <tr class="c"><th>{t('class.student')}</th>{terms.map(head)}{head()}</tr></thead>
    <tbody>{rows.map((r, i) => <tr data-stu={i}><th scope="row"><a class="stu" href={href('class', c.id, 'people', i + 1)}><span class="cav" aria-hidden="true" data-raw>{initials(r.n)}</span><span data-raw>{r.n}</span></a></th>
      {r.g.map(g => keys.map((k, j) => <td class={(k ? 'avg' : 'term') + (j ? '' : ' sep')}>{v(k ? g.by[k] : g.grade)}</td>))}{keys.map((k, j) => <td class={(k ? 'avg' : 'term') + (j ? '' : ' sep')} data-year={k || 'grade'}>{v(r.yr[k])}</td>)}</tr>)}</tbody>
  </table></div>;
}
export const initials = n => { const w = String(n).replace(/[,_]/g, ' ').split(/\s+/).filter(x => /\p{L}/u.test(x)); const p = /,/.test(n) ? [w[1], w[0]] : [w[0], w[w.length - 1]]; return p.filter(Boolean).map(x => x[0].toUpperCase()).join('').slice(0, 2) || '?'; };
