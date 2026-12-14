// A software keyboard can cover part of the layout viewport without changing dvh.
// Leave pinch zoom to the browser and keep large screens on the normal CSS path.
const view = window.visualViewport, root = document.documentElement;
let frame, width = innerWidth, before;
const editable = 'input:not([type=checkbox],[type=radio],[type=file],[type=range],[type=color]),select,textarea,[contenteditable=true]';
function remember(e) {
  const field = e.target.closest?.(editable);
  if (!field || innerWidth >= 1024 || view.scale !== 1 || root.hasAttribute('data-covered')) return;
  // pointerdown precedes the browser's focus scroll. Also cover programmatic entry.
  if (e.type === 'focusin' && before?.field === field) return;
  const pane = field.closest('.mk-paper,.qmbody,.mk-sbody');
  before = { field, pane, x: scrollX, y: scrollY, left: pane?.scrollLeft, top: pane?.scrollTop };
}
function restore() {
  const { x, y, pane, left, top } = before; before = null;
  if (pane?.isConnected) { pane.scrollTop = top; pane.scrollLeft = left; }
  // A layout pan can outlast the last visual viewport resize by a frame.
  const reset = () => { if (!before && (scrollY !== y || scrollX !== x)) scrollTo(x, y); };
  reset(); requestAnimationFrame(reset);
}
function measure() {
  frame = 0;
  const compact = innerWidth < 1024 && view.scale === 1;
  const covered = compact && view.height < innerHeight - 1;
  root.style.setProperty('--view-h', compact ? view.height + 'px' : '');
  // WebKit may report the old pan for a frame after the keyboard has closed.
  root.style.setProperty('--view-top', covered ? view.offsetTop + 'px' : '');
  const was = root.hasAttribute('data-covered'), field = document.activeElement;
  root.toggleAttribute('data-covered', covered);
  const editing = field?.matches(editable);
  const editor = editing && field.closest('.mk-paper .pop,.mk-paper .ed,.qmned,.mk-sbody');
  // Done can remove the field before the closing animation starts.
  root.toggleAttribute('data-mark-edit', covered && (editing ? !!editor : root.hasAttribute('data-mark-edit')));
  if (covered && editor) {
    // Rewrapping can change the height and the last line without an input event.
    // Read the caret after the paper editor has used the new viewport this frame.
    if (field.tagName === 'TEXTAREA') requestAnimationFrame(() => {
      if (document.activeElement !== field || field.selectionStart !== field.value.length) return;
      // An empty field has no last line yet. A wrapped placeholder must start at the top.
      field.scrollTop = field.value ? field.scrollHeight : 0;
    });
    const body = field.closest('.mk-sbody');
    if (body) {
      const r = field.getBoundingClientRect(), b = body.getBoundingClientRect();
      const target = field.closest('.tnpage') || field;
      if (target !== field || r.top < b.top || r.bottom > b.bottom) body.scrollTop += target.getBoundingClientRect().top - b.top - 6;
    }
  } else if (was && !covered && before && view.scale === 1) {
    restore();
  } else if ((covered || (compact && width !== innerWidth)) && editing && !editor) {
    field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  width = innerWidth;
}
function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
document.addEventListener('pointerdown', remember, true);
document.addEventListener('focusin', e => { remember(e); schedule(); });
document.addEventListener('focusout', () => { if (!root.hasAttribute('data-covered')) before = null; });
view.addEventListener('resize', schedule);
view.addEventListener('scroll', schedule);
window.addEventListener('resize', schedule);
measure();
