// The marking tools, loaded as a part of their own once a paper is open (router.js PARTS.marking): the toolbar, the keys that
// choose a tool, and the current app's own marking code behind them (mark/marking.js, engines/gmark.js).
import { h, Fragment } from 'preact';
import { useState, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { IconButton, Icon } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { register } from '../../services/shortcuts.js';
import { state, COLORS, HL } from '../../engines/gcore.js';
import { bboxOf, drawStamp, STICKERS } from '../../engines/gpaint.js';
import * as K from '../../engines/gmark.js';
import { prefs } from '../../students/prefs.js';
import * as M from '../mark/marking.js';
import { useRove } from '../mark/rove.js';
import { PARTS } from '../router.js';
import { colorName } from '../mark/editors.js';
import { useMatches } from '../layout.js';
import { keepTyping } from '../mark/focus.js';
import '../mark/lines.js';

export { M };
// The tools down the left of the paper, as the current app has them: the tools, what the tool in hand can be set to, undo and redo.
const TOUCH = '(max-width:1023px) and (pointer:coarse)';
const TOOLS = [['select', 'cursor', 'v'], ['pen', 'pen', 'p'], ['hl', 'hl', 'h'], ['oval', 'oval', 'o'], ['text', 'text', 't'], ['note', 'comment', 'c'], ['check', 'check', 'k'], ['erase', 'eraser', 'e']];
const TOOL_LINE = { select: 'mark.t_select', pen: 'mark.t_pen', hl: 'mark.t_hl', oval: 'mark.t_oval', text: 'mark.t_text', note: 'mark.t_note', check: 'mark.t_check', erase: 'mark.t_erase' };
const WIDTHS = [[1.2, () => t('mark.w_fine')], [2, () => t('mark.w_medium')], [3.5, () => t('mark.w_bold')]];
// a freehand highlight's width (src/marking.js hlBar): the current app's S, M and L
const HL_W = [[8, () => t('mark.hlw_s')], [14, () => t('mark.hlw_m')], [22, () => t('mark.hlw_l')]];
// A paper that is only a Word file has no page to draw on. These tools are gray there, and a press on one says why, with Convert to PDF
// beside it (mark/word.js pagesOnly).
const DRAWS = ['pen', 'hl', 'oval', 'text', 'check', 'erase', 'stamp'];
const off = k => { const s = state(), st = DRAWS.includes(k) && s.batch && s.batch.students[s.cur]; return !!st && st.files.some(f => f.kind === 'docx') && !st.files.some(f => f.kind === 'pdf' || f.kind === 'img'); };
const take = (k, go) => { const d = off(k) && (document.querySelector('.docx:has([data-wpdf])') || document.querySelector('.docx')); if (d) d.dispatchEvent(new Event('pagesonly')); else go(); };
// a set of choices inside the tools: one stop in the Tab order, up and down move among them
function ToolSet({ class: c, label, children }) { const rv = useRove(true); return <span class={c} role="group" aria-label={label} {...rv}>{children}</span>; }
function Tools() {
  const s = state(), bar = M.stampTool() ? 'stamp' : s.once ? s.once.prev : s.tool;
  const sw = (list, on, pick, label) => <ToolSet class="mk-sw" label={label}>{Object.entries(list).map(([k, v]) =>
    <button type="button" class="sw" style={'background:' + v} aria-pressed={k === on ? 'true' : 'false'} title={colorName(k)} aria-label={colorName(k)} data-sw={k} onClick={() => pick(k)} />)}</ToolSet>;
  const rv = useRove(true), x = M.tinted(), ink = x ? M.tintOf(x.mark) : s.inkColor, sets = bar !== 'select' && bar !== 'erase' && bar !== 'stamp', beside = useMatches(TOUCH);
  const no = k => (off(k) ? { 'aria-disabled': 'true', tip: false, title: t('mark.word_pages') + ' ' + t('mark.word_to_pdf') } : {});
  // Start in Select on compact touch screens. The tool in hand stays in hand through a resize.
  useEffect(() => { if (matchMedia(TOUCH).matches && state().tool !== 'select') M.chooseTool('select'); }, []);
  // what the tool in hand can be set to: under the tools, or on a small touch screen in a strip of its own beside them, where the
  // colors show at once and don't push Undo off the end
  const set = sets && <>
    {bar === 'hl' ? sw(HL, s.hlColor, M.chooseHl, t('mark.hl_color')) : bar === 'check' ? sw(COLORS, s.checkInk, M.chooseCheck, t('mark.check_color')) : sw(COLORS, ink, M.chooseInk, t('mark.ink'))}
    {bar === 'hl' && <ToolSet class="mk-hlm" label={t('mark.hl_how')}>{HL_HOW.map(([k, line, tip]) => <button type="button" aria-pressed={M.hlHow() === k ? 'true' : 'false'} title={t(tip)} data-hlm={k} onClick={() => M.setHlHow(k)}>{t(line)}</button>)}</ToolSet>}
    {bar === 'hl' && M.hlHow() !== 'box' && <ToolSet class="mk-w mk-hlw" label={t('mark.hl_width')}>{HL_W.map(([w, l]) => <button type="button" aria-pressed={M.hlWidth() === w ? 'true' : 'false'} title={l()} aria-label={l()} data-hlw={w} onClick={() => M.setHlWidth(w)}><i style={'--w:' + w / 3} /></button>)}</ToolSet>}
    {bar === 'pen' && <ToolSet class="mk-w" label={t('mark.width')}>{WIDTHS.map(([w, l]) => <button type="button" aria-pressed={s.penW === w ? 'true' : 'false'} title={l()} aria-label={l()} data-w={w} onClick={() => M.chooseWidth(w)}><i style={'--w:' + w} /></button>)}</ToolSet>}</>;
  const tint = bar === 'select' && x && sw(M.tintsOf(x.mark), ink, k => M.recolor(x, k), t('mark.color'));   // the picked mark's own color
  return <>{beside && (sets || tint) && <div class="mk-tset">{set || tint}</div>}<div class="mk-tools" role="toolbar" aria-label={t('mark.tools')} aria-orientation="vertical" {...rv}>
    {TOOLS.map(([k, icon, key]) => <IconButton icon={icon} label={t(TOOL_LINE[k])} kbd={key.toUpperCase()} aria-pressed={bar === k ? 'true' : 'false'} data-tool={k} onClick={() => take(k, () => M.chooseTool(k))} {...no(k)} />)}
    <IconButton icon="stamp" label={t('mark.t_stamp')} aria-pressed={bar === 'stamp' ? 'true' : 'false'} onClick={() => take('stamp', () => M.setStampTool(bar !== 'stamp'))} data-tool="stamp" {...no('stamp')} />
    {!beside && sets && <><span class="sep" />{set}</>}
    <span class="sep" />
    <IconButton icon="undo" label={t('mark.undo')} kbd="mod+z" disabled={!s.undoStack.length} onClick={M.undo} data-undo />
    <IconButton icon="redo" label={t('mark.redo')} kbd="mod+y" disabled={!s.redoStack.length} onClick={M.redo} data-redo />
    <span class="sep" />
    <IconButton icon="crop" label={t('mark.t_snip')} kbd="S" onClick={snip} data-snip />
    {/* below everything else, so no button moves */}
    {!beside && tint && <><span class="sep" />{tint}</>}
  </div></>;
}
// Delete beside a picked mark, for a finger, which has no Delete key (mark.css shows it on a touch screen only). Placed in parts of the
// page, so it stays with the mark at any zoom; above the mark where the page ends.
function DeletePicked() {
  const s = state(), p = s.selected, pg = p && p.page, b = pg && pg.wrapEl && !p.fresh && !s.activeEditor && !pg.editing && bboxOf(p.mark, pg.W);
  if (!b) return null;
  const y = (b.y + b.h) / pg.H, low = y > 0.88;
  return createPortal(<button type="button" class="btn mk-del" style={{ left: 'clamp(0px,' + b.x / (pg.W + pg.side) * 100 + '%,100% - 104px)', top: (low ? b.y / pg.H : y) * 100 + '%', transform: low ? 'translateY(calc(-100% - 12px))' : 'translateY(12px)' }}
    onClick={M.deleteSelected} data-delpicked><Icon name="trash" />{t('mark.delete')}</button>, pg.wrapEl);
}

// A small picture of a mark for the menu, drawn as on the paper (src/stamps.js stampPicture).
function Pic({ k, color, big }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current, dpr = window.devicePixelRatio || 1, sz = K.isSticker(k) ? 40 : 34;
    c.width = c.height = Math.round(sz * dpr); c.style.width = c.style.height = sz + 'px';
    const x = c.getContext('2d'); x.scale(dpr, dpr);
    const m = { t: 'stamp', k, x: sz / 2, y: sz / 2, size: K.isSticker(k) ? sz - 6 : big ? 22 : 16, color };
    if (K.isSticker(k) && K.stickerAspect(k) > 1) m.size = (sz - 6) / K.stickerAspect(k);
    drawStamp(x, m);
  }, [k, color]);
  return <canvas ref={ref} aria-hidden="true" />;
}
// The right-click menu on a page, as the current app has it: her mark's own actions, a comment, a check, recent marks, a circle or
// highlight once, a text box, the pen once, then punctuation, proofreading marks and stickers in panels beside it, and the ink.
// The names of the marks are the current app's (and the teacher's own, from the mark key); they are drawn on the paper too.
function StampMenu() {
  const m = M.menuAt(), [fly, setFly] = useState(null), box = useRef(null), flyBox = useRef(null), into = useRef(false);
  // Placed, and closed by the window losing focus, as it goes into the page (a layout effect): a blur in the moment before it was drawn
  // left it open (CI, PR #267). Its focus and the tap and scroll listeners wait until it is drawn, as before: the tap that opens it
  // (the Stamp tool, on pointerdown) goes on to focus the paper, which can scroll it, and that must neither take the focus nor close it.
  useLayoutEffect(() => { setFly(null); if (!m) return; const el = box.current; if (!el) return;
    const r = el.getBoundingClientRect(); el.style.left = Math.max(8, Math.min(m.cx, innerWidth - r.width - 8)) + 'px'; el.style.top = Math.max(8, Math.min(m.cy, innerHeight - r.height - 8)) + 'px';
    // Esc closes it wherever the keyboard is: the tap that opened it can leave that on the paper
    const esc = e => { if (e.key === 'Escape' && !e.target.closest('.mk-menu,.mk-fly')) { e.preventDefault(); e.stopPropagation(); M.closeMenu(); } };
    window.addEventListener('blur', M.closeMenu); window.addEventListener('keydown', esc, true); return () => { window.removeEventListener('blur', M.closeMenu); window.removeEventListener('keydown', esc, true); };
  }, [m]);
  useEffect(() => { if (!m) return; const el = box.current; if (!el) return;
    if (!keepTyping()) el.focus({ preventScroll: true });
    const away = e => { if (!el.contains(e.target) && !(e.target.closest && e.target.closest('.mk-fly'))) M.closeMenu(); };
    // and on a scroll, as src/stamps.js closes it on blur and scroll
    const scroll = e => { if (!e.target.closest?.('.mk-menu,.mk-fly')) M.closeMenu(); };
    document.addEventListener('pointerdown', away, true); document.addEventListener('scroll', scroll, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('scroll', scroll, true); };
  }, [m]);
  if (!m) return null;
  const s = state(), color = COLORS[s.inkColor], on = m.on, u = m.word;
  const tint = hl => { const x = M.menuTint(hl); return x ? M.tintOf(x.mark) : hl ? s.hlColor : s.inkColor; }, hlOn = tint(true), inkOn = tint(false);
  const recent = (prefs.get(K.RECENT_STAMPS, []) || []).filter(k => K.isSticker(k) || K.isProof(k));
  const item = (key, icon, label, act, extra = {}) => <button type="button" role="menuitem" class="st-item" data-act={act} onClick={() => M.menuDo(act)} {...extra}>{icon && <Icon name={icon} />}<span>{label}</span></button>;
  // On small screens the submenu covers its trigger. Opening on the mouseenter synthesized
  // before a tap would send that very tap to a stamp and place it on the paper.
  const sub = (name, icon, label) => <button type="button" role="menuitem" class={'st-item' + (fly === name ? ' on' : '')} aria-haspopup="menu" aria-expanded={fly === name ? 'true' : 'false'} data-sub={name} onClick={() => setFly(name)} onMouseEnter={() => innerWidth >= 1024 && setFly(name)}>{icon && <Icon name={icon} />}<span>{label}</span><Icon name="chr" size="xs" /></button>;
  const stamp = (k, cls) => <button type="button" role="menuitem" class={cls} data-mark={k} title={K.stampName(k)} aria-label={K.stampName(k)} onClick={() => M.menuDo('stamp', k)}><Pic k={k} color={color} big={cls === 'st-punc'} />{cls === 'st-proof' && <span>{K.stampName(k)}</span>}</button>;
  const key = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (fly) setFly(null); else M.closeMenu(); return; }
    const items = [...box.current.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i < 0 ? items.length - 1 : i - 1 + items.length) % items.length].focus(); }
    // Arrow Right on a row with a panel opens it and goes in (src/stamps.js showFly)
    if (e.key === 'ArrowRight' && document.activeElement.dataset.sub) { e.preventDefault(); into.current = true; setFly(document.activeElement.dataset.sub); }
  };
  // in a panel: the arrows walk its marks, Arrow Left (from the first) or Esc goes back to its row
  const flyKey = e => {
    const items = [...flyBox.current.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    const back = () => { const r = box.current && box.current.querySelector('[data-sub="' + fly + '"]'); setFly(null); if (r) r.focus({ preventScroll: true }); };
    if (e.key === 'Escape' || (e.key === 'ArrowLeft' && i <= 0)) { e.preventDefault(); e.stopPropagation(); return back(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  };
  // (the flag is cleared only where it is used: a panel closed and opened again in quick turns still goes in)
  useEffect(() => { if (fly && into.current && flyBox.current) { into.current = false; const b = flyBox.current.querySelector('button'); if (b) b.focus({ preventScroll: true }); } }, [fly]);
  return <>
    <div ref={box} class="mk-menu" role="menu" aria-label={t('mark.menu')} tabindex="-1" onKeyDown={key}>
      {m.link && <>{item('ol', 'link', t('mark.m_open_link') + (m.link.host ? ' (' + m.link.host + ')' : ''), 'openLink', { class: 'st-item st-pri' })}{item('cl', 'copy', t('mark.m_copy_link'), 'copyLink')}<div class="st-sep" /></>}
      {on && <>{item('del', 'trash', t('mark.m_delete'), 'del')}{(on.t === 'note' || on.t === 'text') && item('edit', 'edit', on.t === 'note' ? t('mark.m_edit_comment') : t('mark.m_edit_text'), 'edit')}<div class="st-sep" /></>}
      {item('note', 'comment', t('mark.m_comment'), 'note', { class: 'st-item st-pri' })}
      {item('check', 'check', t('mark.m_check'), 'check')}
      {recent.length > 0 && <div class="st-recent"><span class="st-rl">{t('mark.m_recent')}</span>{recent.map(k => stamp(k, 'st-stick'))}</div>}
      <div class="st-sep" />
      {u && item('cw', 'oval', t('mark.m_circle_word'), 'circleWord')}
      {item('oval', 'oval', t('mark.m_circle_once'), 'oval', { title: t('mark.m_once_tip') })}
      {u && item('hw', 'hl', t('mark.m_hl_word'), 'hlWord')}
      {item('hl', 'hl', t('mark.m_hl_once'), 'hl', { title: t('mark.m_once_tip') })}
      {item('text', 'text', t('mark.m_text'), 'text')}
      {item('pen', 'pen', t('mark.m_pen'), 'pen')}
      <div class="st-sep" />
      {sub('punct', null, t('mark.m_punct'))}{sub('proof', null, t('mark.m_proof'))}{sub('stick', 'stamp', t('mark.m_stickers'))}
      <div class="st-sep" />
      <div class="st-inks st-hls" role="group" aria-label={t('mark.hl_color')}>{Object.entries(HL).map(([k, v]) => <button type="button" class="st-sw sq" style={'background:' + v} aria-pressed={k === hlOn ? 'true' : 'false'} aria-label={colorName(k)} title={colorName(k)} data-hl-pick={k} onClick={() => M.menuInk(k, true)} />)}</div>
      <div class="st-inks" role="group" aria-label={t('mark.ink')}>{Object.entries(COLORS).map(([k, v]) => <button type="button" class="st-sw" style={'background:' + v} aria-pressed={k === inkOn ? 'true' : 'false'} aria-label={colorName(k)} title={colorName(k)} data-ink-pick={k} onClick={() => M.menuInk(k, false)} />)}</div>
    </div>
    {fly && <div ref={flyBox} onKeyDown={flyKey} class="mk-fly" role="menu" aria-label={fly === 'punct' ? t('mark.m_punct') : fly === 'proof' ? t('mark.m_proof') : t('mark.m_stickers')} style={flyAt(box.current)}>
      {fly === 'punct' && <div class="st-puncs">{K.PUNCT.map(p => stamp(p[0], 'st-punc'))}</div>}
      {fly === 'proof' && <div class="st-proofs">{K.PROOF.map(p => stamp(p[0], 'st-proof'))}</div>}
      {fly === 'stick' && <><div class="st-sticks">{STICKERS.filter(x => !K.BRAINROT.has(x[0])).map(x => stamp(x[0], 'st-stick'))}</div>
        <div class="st-head">{t('mark.m_fun')}</div><div class="st-sticks">{STICKERS.filter(x => K.BRAINROT.has(x[0])).map(x => stamp(x[0], 'st-stick'))}</div></>}
    </div>}
    {s.once && <div class="mk-once" role="status"><span>{s.once.k === 'pen' ? t('mark.once_pen') : s.once.k === 'oval' ? t('mark.once_oval') : t('mark.once_hl')}</span>
      {s.once.k === 'pen' ? <button type="button" data-done onClick={M.endOnce}>{t('mark.done')}</button> : <u>{t('mark.once_esc')}</u>}</div>}
  </>;
}
const flyAt = el => { if (!el) return ''; const r = el.getBoundingClientRect(); const left = r.right + 4 + 330 > innerWidth ? r.left - 334 : r.right + 4; return 'left:' + Math.max(8, left) + 'px;top:' + Math.max(8, r.top) + 'px'; };
function Marking() { return <><Tools /><StampMenu /><DeletePicked /></>; }
export { Marking as Tools };
// Starts marking on the open paper: the hooks, the keys, and the pages already on screen. Returns what stops it again.
let say = () => {};
const snip = () => PARTS.snip().then(m => m.startSnip({ toast: say })).catch(e => console.error(e));
// H with the highlighter in hand goes round Snap, Free and Box, as the current app does
const HL_HOW = [['auto', 'mark.hl_snap', 'mark.hl_snap_tip'], ['free', 'mark.hl_free', 'mark.hl_free_tip'], ['box', 'mark.hl_box', 'mark.hl_box_tip']];
const HL_ON = { auto: 'mark.hl_snap_on', free: 'mark.hl_free_on', box: 'mark.hl_box_on' };
const hlSwitch = () => { const now = M.hlHow(), how = now === 'auto' ? 'free' : now === 'free' ? 'box' : 'auto'; M.setHlHow(how); say(t(HL_ON[how])); };
// Capture one steady zoom scroll anchor across continuous trackpad pinch ticks so scroll never oscillates between frames.
export function anchorZoom(ref, at) {
  const P = document.querySelector('.mk-paper'); if (!P || !ref) return;
  const now = Date.now(), a = ref.current;
  if (!a || now - a.t > 180) {
    const r = P.getBoundingClientRect(), ay = at ? at.y - r.top : P.clientHeight / 2, ax = at ? at.x - r.left : P.clientWidth / 2;
    ref.current = { fx: (P.scrollLeft + ax) / Math.max(1, P.scrollWidth), fy: (P.scrollTop + ay) / Math.max(1, P.scrollHeight), ax, ay, t: now };
  } else a.t = now;
}
export function start({ toast, openStudent, changed, zoom }) {
  say = toast; M.startMarking({ toast, openStudent });
  const up = e => { if (/^Arrow/.test(e.key)) M.nudgeDone(); }; addEventListener('keyup', up);
  // Zoom: Ctrl (Cmd) and the scroll wheel or a trackpad pinch zoom at the pointer (src/app/panels.js), and Ctrl + − 0 (src/app/wiring.js).
  // Anchoring happens atomically inside Paper's layout effect (screens/mark.jsx) with no delayed timers fighting the user's scroll.
  const zoomAt = (z, at) => zoom.set(z, at);
  const wheel = e => {
    if (!e.target.closest || !e.target.closest('.mk-paper')) return;
    if (!(e.ctrlKey || e.metaKey)) { if (zoom.anchor) zoom.anchor.current = null; return; }
    e.preventDefault();
    zoomAt(zoom.get() * Math.exp(-Math.max(-40, Math.min(40, e.deltaY * (e.deltaMode ? 20 : 1))) * 0.005), { x: e.clientX, y: e.clientY });
  };
  const pdown = e => { if (zoom.anchor && e.target.closest && e.target.closest('.mk-paper')) zoom.anchor.current = null; };
  addEventListener('wheel', wheel, { passive: false });
  addEventListener('pointerdown', pdown, { passive: true });
  const onPaper = () => !!document.querySelector('.mk-paper');
  for (const pg of state().pages) if (pg.wrapEl && pg.canvas) M.bind(pg, pg.wrapEl);
  // the paper on screen (the Mark tab, or Only this student): on Grades, Insights or Return no key changes the paper out of sight
  const reg = s => register({ ...s, group: 'mark.tools', when: () => onPaper() && (!s.when || s.when()) });
  const offs = [
    M.onMarking(changed),
    ...TOOLS.map(([k, , key]) => reg({ id: 'mark-tool-' + k, keys: key, label: TOOL_LINE[k], run: () => take(k, () => (k === 'hl' && state().tool === 'hl' ? hlSwitch() : M.chooseTool(k))) })),
    // a picked mark: the arrow keys move it, + and − resize it, copy, paste and a copy beside it, Esc lets go (src/app/wiring.js keydown)
    ...[['arrowleft', -1, 0], ['arrowright', 1, 0], ['arrowup', 0, -1], ['arrowdown', 0, 1]].flatMap(([a, x, y]) => [
      reg({ id: 'mark-nudge-' + a, keys: a, label: 'mark.k_nudge', hidden: a !== 'arrowleft', when: M.pickedNow, run: e => M.nudge(x, y, e.repeat) }),
      reg({ id: 'mark-nudge10-' + a, keys: 'shift+' + a, label: 'mark.k_nudge10', hidden: a !== 'arrowleft', when: M.pickedNow, run: e => M.nudge(10 * x, 10 * y, e.repeat) })]),
    reg({ id: 'mark-bigger', keys: ['+', '='], label: 'mark.k_bigger', when: M.resizable, run: () => M.resize(1) }),
    reg({ id: 'mark-smaller', keys: ['-', '_'], label: 'mark.k_smaller', when: M.resizable, run: () => M.resize(-1) }),
    reg({ id: 'mark-copy', keys: 'mod+c', label: 'mark.k_copy', when: () => !!state().selected && !String(getSelection()), run: () => { if (M.copyMark()) say(t('mark.k_copied')); } }),
    reg({ id: 'mark-paste', keys: 'mod+v', label: 'mark.k_paste', when: M.hasClip, run: () => M.pasteMark() }),
    reg({ id: 'mark-dup', keys: 'mod+d', label: 'mark.k_dup', when: () => !!state().selected, run: () => { if (M.copyMark()) M.pasteMark(); } }),
    reg({ id: 'mark-letgo', keys: 'escape', label: 'mark.k_letgo', when: () => !!state().selected && !state().once, run: () => M.letGo() }),
    reg({ id: 'mark-once-end', keys: 'escape', label: 'mark.once_esc', when: () => !!state().once, run: () => M.endOnce() }),
    // the screenshot: S on the paper, Alt S (on a Mac Alt S types ß)
    reg({ id: 'mark-snip', keys: ['s', 'alt+s', 'alt+ß'], label: 'mark.k_snip', when: () => !document.querySelector('[data-sniplayer]'), run: snip }),
    reg({ id: 'mark-zoom-in', keys: ['mod+=', 'mod++'], label: 'mark.zoom_in', run: () => zoomAt(Math.round((zoom.get() + 0.1) * 10) / 10) }),
    reg({ id: 'mark-zoom-out', keys: ['mod+-', 'mod+_'], label: 'mark.zoom_out', run: () => zoomAt(Math.round((zoom.get() - 0.1) * 10) / 10) }),
    reg({ id: 'mark-zoom-100', keys: 'mod+0', label: 'mark.zoom_100', run: () => zoomAt(1) }),
    reg({ id: 'mark-del', keys: ['delete', 'backspace'], label: 'mark.delete_mark', when: () => { const s = state().selected; return !!s && !(s.fresh && s.mark.t === 'text'); }, run: () => M.deleteSelected() }),
  ];
  return () => { removeEventListener('keyup', up); removeEventListener('wheel', wheel); removeEventListener('pointerdown', pdown); offs.forEach(f => f()); };
}
