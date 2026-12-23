// The last action on this marking screen, set in touch.js. A speech result can
// arrive after another pointer or a key, so remember how listening started.
export const input = { touch: false, micTouch: false };
export const keepTyping = () => input.touch && document.activeElement?.matches('input,textarea,[contenteditable=true]');
export function refocus(field, options) {
  if (!input.touch) field.focus(options);
}
// A button on the marking screen pressed with the mouse or a finger gives the keyboard back to the paper: Enter goes to the next paper
// to score and the arrow keys to the next student or the picked mark, instead of pressing that button (a score, Undo) again. So does a
// press on the paper itself. A button pressed from the keyboard (its click has no count) keeps it, and so do the top tabs, whose
// arrow keys walk them, except Mark: coming back to it (the router puts the focus on the tab she left by) is coming back to the paper.
export function giveBackKeys() {
  let keys = false;
  const done = e => {
    const b = document.activeElement, to = e.target;
    if (!b || !b.matches('.markscreen button') || b.closest('[role=menu],[role=dialog],dialog,.wordwrap,.edbar')) return;
    if (b.matches('.mk-top .tab') || !b.closest('.markscreen[data-tab=mark],.markscreen.solo')) return;
    if (e.type === 'pointerup' ? to.matches('canvas') && !b.closest('.mk-paper') : e.detail && (b.contains(to) ? !b.hasAttribute('aria-haspopup') : to.closest('[role=menu]'))) b.blur();
  };
  const how = e => { keys = e.type === 'keydown'; };
  const tab = e => { if (!keys && e.target.matches('.mk-top .tab[data-v=mark]')) e.target.blur(); };
  const L = [['click', done], ['pointerup', done], ['focusin', tab], ['keydown', how, true], ['pointerdown', how, true]];
  for (const l of L) document.addEventListener(...l);
  return () => { for (const l of L) document.removeEventListener(...l); };
}
// The canvas engine only needs a focus target when it finishes dragging a handle.
export const dragFocus = field => ({ focus: options => refocus(field, options) });
