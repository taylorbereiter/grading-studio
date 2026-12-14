// A touch editor belongs to the visible part of the paper. The toolbar, student
// list, marks palette and score panel can all move when the phone turns or folds.
import { t } from '../../i18n/t.js';
import { input } from './focus.js';
import './lines.js';

// Space for one line and a full row of choices side by side, plus the footer.
const minimum = 94, gap = 4;
const between = (n, low, high) => Math.max(low, Math.min(n, high));
function anchor(source, mark) {
  if (!mark) return source.getBoundingClientRect(); // the selected words in a Word paper
  const page = source.canvas.getBoundingClientRect(), scale = source.s;
  const left = page.left + (mark.hl?.x ?? mark.ax ?? mark.x) * scale;
  const top = page.top + (mark.hl?.y ?? mark.ay ?? mark.y) * scale;
  return { left, top, bottom: top + (mark.hl?.h || mark.size || 0) * scale };
}

function size(el, width, height) {
  el.classList.add('on-paper');
  el.style.setProperty('--edit-w', width + 'px');
  el.style.setProperty('--edit-h', height + 'px');
}
function pin(el, x, y) { el.style.setProperty('--edit-at', y + 'px auto auto ' + x + 'px'); }

// The drag gesture and the tap fallback must agree, even on a short pull.
export const gripDragged = (start, end) => Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) >= 4;

// Moving the comment card leaves its mark on the paper. The position
// lives only as long as this editor. Pointer capture ends on release or cancel.
function addGrip(editor, schedule) {
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'edgrip';
  const label = editor.el.querySelector('.lbl'); // also hosts the interim words while dictating
  label.textContent = t('mark.move');
  grip.append(label);
  grip.title = t('mark.move_box');
  editor.el.prepend(grip);
  let dragged = false;
  const move = (x, y) => {
    editor.moved = { x, y, room: editor.room };
    schedule();
  };
  grip.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    if (e.pointerType === 'mouse') return;
    dragged = false;
    grip.setPointerCapture(e.pointerId);
    const { left, top } = editor.el.getBoundingClientRect();
    grip.onpointermove = next => {
      if (next.pointerId !== e.pointerId) return;
      if (!dragged && !gripDragged(e, next)) return;
      dragged = true;
      move(left + (next.clientX - e.clientX), top + (next.clientY - e.clientY));
    };
  };
  grip.onlostpointercapture = () => { grip.onpointermove = null; };
  // A single tap or a screen-reader activation also works without dragging.
  grip.onkeydown = e => { if (e.key === 'Enter') e.stopPropagation(); }; // Enter in the field commits the comment
  grip.onclick = e => {
    if (e.detail && (dragged || e.pointerType === 'mouse')) return;
    const rect = editor.el.getBoundingClientRect();
    move(rect.left, rect.top + rect.bottom < editor.top + editor.bottom ? editor.bottom : editor.top);
  };
}

function place(paper, editor) {
  const { el, source, mark, moved } = editor;
  const panel = paper.getBoundingClientRect(), view = window.visualViewport;
  const left = panel.left + 4, right = panel.right - 4;
  const typing = !!paper.closest('[data-mark-edit]');
  const top = Math.max(panel.top, typing ? view.offsetTop : 0) + 3;
  const bottom = Math.min(panel.bottom, typing ? view.offsetTop + view.height : innerHeight) - 3;
  if (bottom <= top || right <= left) return;
  const width = Math.min(450, right - left);
  let spot = anchor(source, mark);
  const above = spot.top - top > bottom - spot.bottom;
  // A keyboard may cover the actual mark. Move only this scroller, and only
  // enough to reveal it. viewport.js restores the original position on close.
  // A Move drag also calls place. Reveal on a keyboard or viewport change,
  // not every time the teacher moves a text box under the same keyboard.
  const reveal = typing && (!editor.typing || top !== editor.top || bottom !== editor.bottom);
  Object.assign(editor, { top, bottom, typing });
  if (reveal) {
    const last = bottom - (spot.bottom - spot.top);
    const reserve = Math.min(minimum + gap, Math.max(0, last - top));
    const shift = spot.top - between(spot.top, above ? top + reserve : top, above ? last : last - reserve);
    if (Math.abs(shift) >= 1) {
      paper.scrollTop += Math.round(shift);
      spot = anchor(source, mark);
    }
  }
  // Keep a strip of paper free to drag into, even if the keyboard has
  // just opened under a previously full-height card.
  const space = moved ? Math.min(moved.room, bottom - top - 32) : (above ? spot.top - top : bottom - spot.bottom) - gap;
  const room = Math.min(bottom - top, Math.max(minimum, space));
  const x = between(moved?.x ?? spot.left, left, right - width);
  const beside = h => between(moved?.y ?? (above ? spot.top - h - gap : spot.bottom + gap), top, bottom - h);
  if (!el.matches('.ed')) {
    el.classList.toggle('short', room < 240);
    el.classList.toggle('split', room < 150);
    size(el, width, room);
    editor.room = room;
    const y = beside(el.offsetHeight);
    if (moved) Object.assign(moved, { x, y });
    pin(el, x, y);
    return;
  }
  const handle = el.nextElementSibling, bar = handle.nextElementSibling;
  const tools = bar.offsetHeight + 4, limit = (typing ? room : bottom - top) - tools;
  // With the keyboard down the text stays on the paper, with its move and
  // wrapping handles. Its controls can flip below a line near the top edge.
  size(el, right - left - 10, limit);
  size(handle, 10, 28);
  size(bar, width, tools);
  const h = el.offsetHeight, w = el.offsetWidth;
  const under = typing || spot.top - tools < top;
  const y = typing ? beside(h + tools) : between(spot.top, top, bottom - h - (under ? tools : 0));
  const start = between(spot.left, left, right - w - 6);
  pin(el, start, y);
  pin(handle, start + w - 5, between(y + h / 2 - 14, top, bottom - 28));
  pin(bar, x, under ? y + h + gap : y - tools);
}

export function watchEditors(paper) {
  let current, frame;
  const update = () => {
    frame = 0;
    if (!current?.el.isConnected) { observer?.disconnect(); current = null; return; }
    if (innerWidth < 1024) place(paper, current);
  };
  const schedule = () => { if (current && !frame) frame = requestAnimationFrame(update); };
  const observer = window.ResizeObserver && new ResizeObserver(schedule);
  input.place = (el, source, mark) => {
    if (!input.touch || innerWidth >= 1024 || !window.visualViewport) return;
    current = { el, source, mark };
    if (el.matches('.pop')) addGrip(current, schedule);
    observer?.disconnect();
    observer?.observe(paper);
    observer?.observe(el);
    place(paper, current);
    return schedule;
  };
  paper.addEventListener('scroll', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('scroll', schedule);
  return () => {
    delete input.place;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    paper.removeEventListener('scroll', schedule);
    window.visualViewport?.removeEventListener('resize', schedule);
    window.visualViewport?.removeEventListener('scroll', schedule);
  };
}
