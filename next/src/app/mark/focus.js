// The last action on this marking screen, set in touch.js. A speech result can
// arrive after another pointer or a key, so remember how listening started.
export const input = { touch: false, micTouch: false };
export const keepTyping = () => input.touch && document.activeElement?.matches('input,textarea,[contenteditable=true]');
export function refocus(field, options) {
  if (!input.touch) field.focus(options);
}
// The canvas engine only needs a focus target when it finishes dragging a handle.
export const dragFocus = field => ({ focus: options => refocus(field, options) });
