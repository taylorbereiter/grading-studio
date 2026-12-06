// A slide's text box with its formatting shown as it will look (src/planner/rich.js rtEditor, rtDo, rtKey): bold, italic,
// underline, the slide colors, bullets, numbers and two levels of indent. What is kept is the current Planner's own text
// ("• " bullets, "1. " numbers, tabs to indent, **bold**, *italic*, __underline__, {red}…{/}), read back from the box by the
// Planner's own code, so a lesson saved here reads the same in the current Planner. Words can be said as well as typed.
//
// Keys, as the current Planner has them: Ctrl+B, I, U; Ctrl+Shift+8 bullets; Ctrl+Shift+7 numbers; Tab and Shift+Tab indent;
// Shift+Enter a new paragraph; Enter on an empty bullet ends the list; Backspace at the start of a bullet takes the bullet off.
//
// The box beside the slide and the box typed in on the slide itself (lesson-edit2.jsx Typing) share what is below: one way to
// read and write the text, one set of keys, one toolbar.
import { h } from 'preact';
import { useRef, useLayoutEffect, useState, useId } from 'preact/hooks';
import { Mic } from '../../ui/services.jsx';
import { t } from '../../i18n/t.js';
import * as T from '../../engines/plantools.js';
import { RT_COLORS } from '../../engines/planner.js';
import './edit-lines.js';

const COLOR_LINE = { red: 'edit.color_red', orange: 'edit.color_orange', green: 'edit.color_green', blue: 'edit.color_blue', purple: 'edit.color_purple', gray: 'edit.color_gray' };
export const rtEmpty = () => T.rtLineHtml({ lvl: 0, kind: 'p', text: '' }, true);
// The box's lines tidied and numbered again, then read back as the Planner keeps them.
export const rtValue = b => { T.rtTidy(b); T.rtRenumber(b); return T.rtRead(b); };
const toEnd = b => { b.focus(); const r = document.createRange(); r.selectNodeContents(b); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); };
// Which tools are on where the cursor is.
export function rtState(b) {
  const ls = document.activeElement === b ? T.rtCurLines(b) : [];
  let s = {}; try { s = { bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline') }; } catch { }
  return { ...s, bullets: ls.length > 0 && ls.every(d => d.classList.contains('rt-b')), numbers: ls.length > 0 && ls.every(d => d.classList.contains('rt-n')) };
}
// A tool on the box b (rich.js rtDo). The caller reads the box again afterwards.
export function rtRun(b, cmd) {
  if (document.activeElement !== b) toEnd(b);
  if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline') return document.execCommand(cmd);
  if (cmd.startsWith('color:')) {
    const c = cmd.slice(6);
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('foreColor', false, RT_COLORS[c] || T.RT_NOCOLOR);
    // Automatic: the words go back to the slide's own text color (marked, so a color around them doesn't count)
    if (!RT_COLORS[c]) for (const n of [...b.querySelectorAll('font[color]')]) if (n.getAttribute('color').toLowerCase() === T.RT_NOCOLOR) { const sp = document.createElement('span'); sp.dataset.c = ''; sp.style.color = getComputedStyle(b).color; sp.append(...n.childNodes); n.replaceWith(sp); }
    return;
  }
  const ls = T.rtCurLines(b); if (!ls.length) return;
  if (cmd === 'bullets' || cmd === 'numbers') { const k = cmd === 'bullets' ? 'b' : 'n', all = ls.every(d => d.classList.contains('rt-' + k)); for (const d of ls) T.rtSetKind(d, all ? 'p' : k); }
  if (cmd === 'indent') for (const d of ls) T.rtSetLvl(d, T.rtLvl(d) + 1);
  if (cmd === 'outdent') for (const d of ls) T.rtSetLvl(d, T.rtLvl(d) - 1);
}
// The box's keys (rich.js rtKey). Returns true when the key changed the box (the caller reads it again).
export function rtKeys(e, b) {
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  const go = cmd => { e.preventDefault(); rtRun(b, cmd); return true; };
  if (mod && !e.shiftKey && (k === 'b' || k === 'i' || k === 'u')) return go({ b: 'bold', i: 'italic', u: 'underline' }[k]);
  if (mod && e.shiftKey && (e.key === '8' || e.key === '*' || e.code === 'Digit8')) return go('bullets');
  if (mod && e.shiftKey && (e.key === '7' || e.key === '&' || e.code === 'Digit7')) return go('numbers');
  if (e.key === 'Tab') return go(e.shiftKey ? 'outdent' : 'indent');
  const sel = getSelection(); if (!sel.isCollapsed || !sel.rangeCount) return false;
  const [d] = T.rtCurLines(b); if (!d) return false;
  const r = sel.getRangeAt(0), pre = document.createRange(); pre.selectNodeContents(d); pre.setEnd(r.startContainer, r.startOffset);
  const atStart = !pre.toString().length;
  if (e.key === 'Enter' && !e.shiftKey && !d.textContent.trim() && !d.classList.contains('rt-p')) { e.preventDefault(); if (T.rtLvl(d)) T.rtSetLvl(d, T.rtLvl(d) - 1); else T.rtSetKind(d, 'p'); return true; }
  if (e.key === 'Backspace' && atStart && (!d.classList.contains('rt-p') || T.rtLvl(d))) { e.preventDefault(); if (!d.classList.contains('rt-p')) T.rtSetKind(d, 'p'); else T.rtSetLvl(d, T.rtLvl(d) - 1); return true; }
  if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); document.execCommand('insertParagraph'); return true; }
  return false;
}
// Pasted words come in as plain lines (rich.js rtPaste). Returns true when it took the paste.
export function rtPaste(e) {
  const s = (e.clipboardData && e.clipboardData.getData('text/plain')) || ''; if (!s) return false;
  e.preventDefault(); s.replace(/\r/g, '').split('\n').forEach((line, i) => { if (i) document.execCommand('insertParagraph'); if (line) document.execCommand('insertText', false, line); });
  return true;
}
// The text tools (rich.js rtToolHtml). on: which are on; run(cmd); children go at the end (the microphone). Pressed with the mouse
// they keep the cursor where it is; from the keyboard they work too. rove: one Tab stop, the arrow keys move along (the slide's).
export function RtTools({ on, run, label, labelledby, rove, children, ...rest }) {
  const [pal, setPal] = useState(false), [cur, setCur] = useState('bold'), go = cmd => { setPal(false); run(cmd); };
  const P = (cmd, f) => ({ onMouseDown: e => { e.preventDefault(); f(); }, onClick: e => { if (!e.detail) f(); }, 'data-rt': cmd, tabIndex: rove ? (cmd === cur ? 0 : -1) : undefined });
  const B = (cmd, line, tip, cls) => <button type="button" class={'btn sm quiet rtb ' + (cls || '') + (on[cmd] ? ' on' : '')} aria-pressed={String(!!on[cmd])} title={t(tip)} aria-label={t(tip)} {...P(cmd, () => go(cmd))}>{t(line)}</button>;
  const arrows = e => {
    const all = [...e.currentTarget.querySelectorAll('button[data-rt]')], j = all.indexOf(document.activeElement), d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!rove || j < 0 || !d) return; e.preventDefault(); const b = all[(j + d + all.length) % all.length]; setCur(b.dataset.rt); b.focus();
  };
  return <div class="rttools" role="toolbar" aria-label={label} aria-labelledby={labelledby} onKeyDown={arrows} {...rest}>
    {B('bold', 'edit.rt_b', 'edit.rt_b_tip', 'dt-bold')}{B('italic', 'edit.rt_i', 'edit.rt_i_tip', 'dt-italic')}{B('underline', 'edit.rt_u', 'edit.rt_u_tip', 'dt-underline')}
    <span class="rtc"><button type="button" class="btn sm quiet rtb" aria-expanded={String(pal)} title={t('edit.rt_color_tip')} aria-label={t('edit.rt_color_tip')} {...P('colors', () => setPal(!pal))}>{t('edit.rt_color')}</button>
      {pal && <span class="rtpal" role="group" aria-label={t('edit.rt_color_tip')}>{Object.entries(RT_COLORS).map(([k, v]) => <button type="button" class="sw" style={{ background: v }} title={t(COLOR_LINE[k])} aria-label={t(COLOR_LINE[k])} {...P('color:' + k, () => go('color:' + k))} />)}
        <button type="button" class="btn sm quiet" {...P('color:', () => go('color:'))}>{t('edit.rt_auto')}</button></span>}</span>
    <span class="dsep" />{B('bullets', 'edit.rt_bullets', 'edit.rt_bullets_tip')}{B('numbers', 'edit.rt_numbers', 'edit.rt_numbers_tip')}{B('outdent', 'edit.rt_outdent', 'edit.rt_outdent_tip')}{B('indent', 'edit.rt_indent', 'edit.rt_indent_tip')}
    {children}
  </div>;
}

export function RichBox({ label, hint, value, onInput, ...rest }) {
  const el = useRef(), last = useRef(null), id = useId(), [on, setOn] = useState({});
  useLayoutEffect(() => { if (value !== last.current) { el.current.innerHTML = T.rtHtml(value || '', true) || rtEmpty(); last.current = value; } }, [value]);
  const state = () => setOn(rtState(el.current));
  const changed = () => { const v = rtValue(el.current); last.current = v; onInput(v); state(); };
  const said = w => { const b = el.current; if (document.activeElement !== b) toEnd(b); document.execCommand('insertText', false, (w.match(/^\s/) ? '' : ' ') + w); changed(); };
  return <div class="fld rtfield">
    <span class="lab" id={id}>{label}</span>
    <RtTools on={on} run={cmd => { rtRun(el.current, cmd); changed(); }} labelledby={id}><span class="grow" /><Mic onText={said} /></RtTools>
    <div class="rtbox ls-slide-text" ref={el} contentEditable="true" spellcheck={true} role="textbox" aria-multiline="true" aria-labelledby={id} data-raw
      onInput={changed} onKeyDown={e => { if (rtKeys(e, el.current)) changed(); }} onKeyUp={state} onMouseUp={state} onPaste={e => { if (rtPaste(e)) changed(); }} {...rest} />
    {hint && <small class="hint">{hint}</small>}
  </div>;
}
