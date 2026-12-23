// Sheets (a panel from the right, from the bottom on a phone), dialogs (a short question in the middle) and toasts.
// Sheets and dialogs are the browser's own modal dialog: the page behind can't be reached, Escape closes, and focus goes back to
// what opened it. Tab and Shift+Tab are kept inside as well, so focus never leaves for the browser's own bar.
import { h, Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState, useId } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { IconButton } from './controls.jsx';
import { Icon } from './icons.js';
import { t } from '../i18n/t.js';

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
export function trapTab(e, root) {
  if (e.key !== 'Tab') return;
  const f = [...root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null || el === document.activeElement);
  if (!f.length) { e.preventDefault(); return; }
  const a = f[0], z = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === a || !root.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
  else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
}
// The dialogs open now, the last opened last: the top of the browser's own top layer, where toasts go (ToastHost).
const stack = [];
const topDialog = () => { for (let i = stack.length - 1; i >= 0; i--) { const d = stack[i]; if (d.isConnected && d.open) return d; stack.splice(i, 1); } return null; };
let moved = () => {};
// The first thing to take the keyboard: what the caller names, a field marked autofocus, or the first control that isn't the
// header's Close (on that one the first Space or Enter would close the sheet before she starts; with nothing else the browser has
// already put it there).
const firstIn = (d, initial) => (initial && d.querySelector(initial)) || d.querySelector('[data-autofocus],[autofocus]') || [...d.querySelectorAll(FOCUSABLE)].find(el => !el.closest('dialog>header,.toasts'));
// Opens a <dialog> modal while open is true; Escape or a click on the dim area calls onClose (stay: Escape only, for a sheet with
// typing in it that a stray click beside it must not close). Gives focus back on closing.
// Shown in the same step that puts it on the page (a layout effect, not a later one): until showModal its fields are in the page
// but can't take the focus, so keys typed in that moment went to the page behind, where a plain key is a shortcut ('n', 't').
export function useModal(open, onClose, { initial, stay } = {}) {
  const ref = useRef(), back = useRef(null), node = useRef(null);
  useLayoutEffect(() => {
    const d = ref.current; if (!d) return;
    node.current = d;   // kept here: by the time the dialog leaves the page its ref is already cleared
    if (open && !d.open) {
      back.current = document.activeElement;
      d.showModal(); stack.push(d); moved();
      const first = firstIn(d, initial);
      if (first) first.focus();
    } else if (!open && d.open) {
      d.close(); moved();
      if (back.current && back.current.isConnected) back.current.focus();
    }
  });   // every render, not only when open changes: a dialog element made again by a redraw behind it is shown again
  // A dialog drawn only while it is wanted goes with its owner: it closes, and focus goes back to what opened it.
  useLayoutEffect(() => () => {
    const d = node.current, b = back.current; if (!d) return;
    if (d.open) d.close();
    moved();
    if (b && b.isConnected && (d.contains(document.activeElement) || document.activeElement === document.body)) b.focus();
  }, []);
  const props = {
    ref,
    // only this dialog's own: a file picker inside it closed without a file sends cancel too, and that one bubbles
    onCancel: e => { if (e.target !== e.currentTarget) return; e.preventDefault(); onClose && onClose(); },
    // a second Escape with nothing pressed in between closes it without asking (the browser's rule); shown again, then the owner decides
    onClose: e => { const d = ref.current; if (e.target !== d || !open || !d.isConnected || d.open) return; d.showModal(); if (!stack.includes(d)) stack.push(d); moved(); onClose && onClose(); },
    onKeyDown: e => trapTab(e, ref.current),
    onClick: e => { if (e.target === ref.current && !stay) { const r = ref.current.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose && onClose(); } },
  };
  return props;
}
export function Sheet({ open, title, onClose, wide, children, footer, icon, stay }) {
  const id = useId(), p = useModal(open, onClose, { stay });
  return <dialog class={'sheet' + (wide ? ' wide' : '')} aria-labelledby={id} {...p}>
    {open && <>
      <header>{icon}<h2 id={id}>{title}</h2><IconButton icon="x" label={t('common.close')} onClick={onClose} tip={false} /></header>
      <div class="body">{children}</div>{footer && <footer>{footer}</footer>}</>}
  </dialog>;
}
// A short question. actions: the buttons, the main one last.
export function Dialog({ open, title, onClose, children, actions }) {
  const id = useId(), p = useModal(open, onClose);
  return <dialog class="dlg" aria-labelledby={id} {...p} role={actions ? 'alertdialog' : 'dialog'}>
    {open && <><header><h2 id={id}>{title}</h2></header><div class="body">{children}</div>{actions && <footer>{actions}</footer>}</>}
  </dialog>;
}

// Toasts: a short line at the bottom, with Undo when the thing can be taken back. toast(text, { undo, action, ms, tag }).
// tag: one line for each tag, said again in the same box, so pressing undo six times doesn't pile up six boxes.
let push = null, seq = 0;
const waiting = [];
export function toast(text, o = {}) {
  const x = { id: ++seq, text, ...o };
  if (push) push(x); else waiting.push(x);
  return x.id;
}
// The toasts stay in one box that moves to the top open dialog (a toast with Undo under a sheet could not be pressed, and a click
// there closed the sheet), else to a full-screen Present, else to the page. The box is moved, never drawn again, so a toast keeps
// its time and its place when a dialog opens or closes.
export function ToastHost() {
  const [list, setList] = useState([]), box = useRef(null);
  if (!box.current) { box.current = document.createElement('div'); box.current.style.display = 'contents'; }
  useEffect(() => {
    push = x => {
      setList(l => [...l.filter(y => !x.tag || y.tag !== x.tag).slice(-2), x]);
      setTimeout(() => setList(l => l.filter(y => y.id !== x.id)), x.ms || (x.undo ? 8000 : 4000));
    };
    waiting.splice(0).forEach(push);
    return () => { push = null; };
  }, []);
  useLayoutEffect(() => {
    // a dialog shown or closed moves it (useModal), and so does Present going full screen or back
    const b = box.current, place = () => (topDialog() || document.fullscreenElement || document.body).appendChild(b);
    place(); moved = place;
    document.addEventListener('fullscreenchange', place);
    return () => { document.removeEventListener('fullscreenchange', place); moved = () => {}; b.remove(); };
  }, []);
  const drop = id => setList(l => l.filter(y => y.id !== id));
  return createPortal(<div class="toasts" role="region" aria-label={t('toast.region')}>
    {list.map(x => <div class={'toast' + (x.undo || x.action ? '' : ' plain')} key={x.tag || x.id} role="status" aria-live="polite">
      <span>{x.text}</span>
      {x.undo && <button type="button" onClick={() => { drop(x.id); x.undo(); }}>{t('common.undo')}</button>}
      {x.action && <button type="button" onClick={() => { drop(x.id); x.action.run(); }}>{x.action.label}</button>}
      {(x.undo || x.action) && <button type="button" class="x" aria-label={t('common.dismiss')} onClick={() => drop(x.id)}><Icon name="x" size="xs" /></button>}
    </div>)}
  </div>, box.current);
}
