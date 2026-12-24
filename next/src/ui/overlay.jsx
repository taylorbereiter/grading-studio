// Sheets (a panel from the right, from the bottom on a phone), dialogs (a short question in the middle) and toasts.
// Sheets and dialogs are the browser's own modal dialog: the page behind can't be reached, Escape closes, and focus goes back to
// what opened it. Tab and Shift+Tab are kept inside as well, so focus never leaves for the browser's own bar.
import { h, Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState, useId } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Button, IconButton } from './controls.jsx';
import { Icon } from './icons.js';
import { t } from '../i18n/t.js';
import { opened, closed } from './back.js';
export { leaveTop as closeTop } from './back.js';   // the top dialog closed as Escape would: for a Cancel button in one with typing in it (useModal, typed)

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
export function trapTab(e, root) {
  if (e.key !== 'Tab') return;
  const f = [...root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null || el === document.activeElement);
  if (!f.length) { e.preventDefault(); return; }
  const a = f[0], z = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === a || !root.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
  else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
}
// The dialogs open now, the last opened last, each with what takes the keyboard in it: the top of the browser's own top layer, where
// toasts go (ToastHost).
const up = new Map();
const topDialog = () => [...up.keys()].reverse().find(d => d.isConnected && d.open) || null;
let moved = () => {};
// Google's chooser (whole/pick.js) is drawn in the page, and a modal dialog lies over the whole page and takes every press: asked for
// from inside a dialog, the chooser would be behind it, where nothing in it can be pressed. So the open dialogs step aside while it is
// up. Gives the way back, which puts them as they were, with the keyboard where it was. (The browser keeps what was typed and how far
// each was scrolled.) A video playing in one is paused: she couldn't reach it.
let away = 0;
export function aside() {
  const at = document.activeElement;
  away++;
  for (const d of [...up.keys()].reverse()) if (d.isConnected && d.open) { d.querySelectorAll('video,audio').forEach(m => m.pause()); d.close(); }
  moved();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--away) return;
    for (const d of up.keys()) if (d.isConnected && !d.open) d.showModal();
    moved();
    const d = topDialog(), first = d && (d.contains(at) ? at : firstIn(d, up.get(d)));
    if (first) first.focus({ preventScroll: true });
  };
}
// The first thing to take the keyboard: what the caller names, a field marked autofocus, or the first control that isn't the
// header's Close (on that one the first Space or Enter would close the sheet before she starts; with nothing else the browser has
// already put it there).
const firstIn = (d, initial) => (initial && d.querySelector(initial)) || d.querySelector('[data-autofocus],[autofocus]') || [...d.querySelectorAll(FOCUSABLE)].find(el => !el.closest('dialog>header,.toasts'));
// Opens a <dialog> modal while open is true; Escape or a click on the dim area calls onClose (stay: Escape only, for a sheet with
// typing in it that a stray click beside it must not close). Gives focus back on closing.
// Shown in the same step that puts it on the page (a layout effect, not a later one): until showModal its fields are in the page
// but can't take the focus, so keys typed in that moment went to the page behind, where a plain key is a shortcut ('n', 't').
// typed: what she types in it, for a dialog that keeps nothing until its own Save: any value (null: nothing to ask about now), or
// true or false when the dialog knows itself.
// Once it isn't what it was at the start, every way out but onClose itself asks first: Escape, a click outside, Back, a link to
// another page, the header's Close, and a Cancel button that calls closeTop.
// stay: a click outside does nothing.
// esc: Escape is taken as it is pressed. A second Escape with nothing pressed in between closes a dialog without asking in some
// browsers, and gives the focus away. Not for a dialog whose own keys use Escape for something else first.
export function useModal(open, onClose, { initial, typed, esc, stay } = {}) {
  const ref = useRef(), back = useRef(null), node = useRef(null), shut = useRef(), now = useRef(), first = useRef(null), me = useRef(null);
  shut.current = onClose; now.current = typed;
  if (!me.current) {
    const x = me.current = {
      typed: () => (typeof now.current === 'boolean' ? now.current : now.current != null && first.current != null && JSON.stringify(now.current) !== first.current),
      leave: then => {
        const go = () => { x.then = then || null; shut.current && shut.current(); };
        if (x.typed() && ask) ask({ x, go }); else go();
      },
    };
  }
  useLayoutEffect(() => { if (!open) first.current = null; else if (first.current == null && typed != null) first.current = JSON.stringify(typed); });
  useLayoutEffect(() => { if (!open) return; const x = me.current; opened(x); return () => { closed(x); if (ask) ask(a => (a && a.x === x ? null : a)); }; }, [open]);
  useLayoutEffect(() => {
    const d = ref.current; if (!d) return;
    if (node.current !== d) up.delete(node.current);
    node.current = d;   // kept here: by the time the dialog leaves the page its ref is already cleared
    if (open && !d.open) {
      if (!up.has(d)) back.current = document.activeElement;
      up.set(d, initial);
      if (away) return;   // shown once Google's chooser has gone (aside)
      d.showModal(); moved();
      const first = firstIn(d, initial);
      if (first) first.focus();
    } else if (!open && up.delete(d)) {
      if (d.open) d.close();
      moved();
      if (!away && back.current && back.current.isConnected) back.current.focus();
    }
  });   // every render, not only when open changes: a dialog element made again by a redraw behind it is shown again
  // A dialog drawn only while it is wanted goes with its owner: it closes, and focus goes back to what opened it.
  useLayoutEffect(() => () => {
    const d = node.current, b = back.current; if (!d) return;
    up.delete(d);
    if (d.open) d.close();
    moved();
    if (b && b.isConnected && (d.contains(document.activeElement) || document.activeElement === document.body)) b.focus();
  }, []);
  const props = {
    ref,
    onCancel: e => { if (e.target !== ref.current) return; e.preventDefault(); me.current.leave(); },
    // The browser closes a dialog by itself on the second Escape (or a phone's Back) with nothing pressed in between, without
    // asking: it is put back as it was, and closed the way every other way out does.
    onClose: e => { const d = ref.current; if (!open || !d || d.open || away || e.target !== d || !d.isConnected) return; d.showModal(); moved(); me.current.leave(); },
    leave: () => me.current.leave(),
    onKeyDown: e => {
      if (esc && e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && e.target.closest('dialog') === ref.current) { e.preventDefault(); me.current.leave(); }
      else trapTab(e, ref.current);
    },
    onClick: e => { if (e.target === ref.current && !stay) { const r = ref.current.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) me.current.leave(); } },
  };
  return props;
}
export function Sheet({ open, title, onClose, wide, children, footer, icon, typed, stay }) {
  const id = useId(), p = useModal(open, onClose, { typed, stay, esc: true });
  return <dialog class={'sheet' + (wide ? ' wide' : '')} aria-labelledby={id} {...p}>
    {open && <>
      <header>{icon}<h2 id={id}>{title}</h2><IconButton icon="x" label={t('common.close')} onClick={p.leave} tip={false} /></header>
      <div class="body">{children}</div>{footer && <footer>{footer}</footer>}</>}
  </dialog>;
}
// A short question. actions: the buttons, the main one last.
export function Dialog({ open, title, onClose, children, actions, typed }) {
  const id = useId(), p = useModal(open, onClose, { typed, esc: true });
  return <dialog class="dlg" aria-labelledby={id} {...p} role={actions ? 'alertdialog' : 'dialog'}>
    {open && <><header><h2 id={id}>{title}</h2></header><div class="body">{children}</div>{actions && <footer>{actions}</footer>}</>}
  </dialog>;
}

// The question over a dialog with typing in it. One for the whole app, drawn beside the toasts; Escape and Back on it keep typing.
let ask = null;
function AskLeave() {
  const [a, setA] = useState(null);
  useLayoutEffect(() => { ask = setA; return () => { ask = null; }; }, []);
  const keep = () => setA(null);
  return a && <Dialog open title={t('common.leave_q')} onClose={keep}
    actions={<><Button onClick={keep} data-keep-typing>{t('common.keep_typing')}</Button><Button variant="primary" onClick={() => { setA(null); a.go(); }} data-leave>{t('common.leave')}</Button></>}>
    <p>{t('common.leave_say')}</p></Dialog>;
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
  return <><AskLeave />{createPortal(<div class="toasts" role="region" aria-label={t('toast.region')}>
    {list.map(x => <div class={'toast' + (x.undo || x.action ? '' : ' plain')} key={x.tag || x.id} role="status" aria-live="polite">
      <span>{x.text}</span>
      {x.undo && <button type="button" onClick={() => { drop(x.id); x.undo(); }}>{t('common.undo')}</button>}
      {x.action && <button type="button" onClick={() => { drop(x.id); x.action.run(); }}>{x.action.label}</button>}
      {(x.undo || x.action) && <button type="button" class="x" aria-label={t('common.dismiss')} onClick={() => drop(x.id)}><Icon name="x" size="xs" /></button>}
    </div>)}
  </div>, box.current)}</>;
}
