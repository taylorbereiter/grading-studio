// Tablets (src/touch.js): a finger that moves the page, a pencil that draws, and a palm that does nothing. A page's canvas takes
// every pointer itself (touch-action: none), which is right for a mouse and a pencil but leaves a finger unable to scroll the paper.
// So a finger on a page is given one of two jobs:
//   - two fingers always move the page and pinch to zoom;
//   - one finger draws with the tool in hand, until a pencil has been used in this browser (gs.penSeen). From then on one finger
//     moves the page and the pencil does the marking. Settings > Marking > Tablet and pencil can fix it either way (gs.touch:
//     'auto', 'move' or 'draw').
// While the pencil is down, and for a moment after it lifts, a touch on the page is the side of her hand and does nothing. Nothing
// here runs for a mouse or a trackpad. installTouch(area, { zoom, setZoom, commit }) is called by the marking screen's paper; it returns
// the function that takes it all away again. Two quick taps on the paper with Select in hand call double(canvas, where).
import { prefs } from '../../students/prefs.js';
import { input, keepTyping } from './focus.js';
import { gripDragged, watchEditors } from './editor-view.js';

// The report can finish checking files between a touch and its click. Start
// tracking on the marking screen, before the report module itself has loaded.
const presses = new Set();
let releaseFrame, pendingReport;
export function updateReport(change) {
  if (presses.size || releaseFrame) pendingReport = change;
  else change();
}
function lift(e) {
  if (e.type === 'blur') presses.clear();
  else if (!presses.delete(e.pointerId)) return;
  if (presses.size || releaseFrame) return;
  // The compatibility click still needs the original target after pointerup.
  releaseFrame = requestAnimationFrame(() => {
    releaseFrame = 0;
    if (presses.size) return;
    const change = pendingReport; pendingReport = null;
    change?.();
  });
}

// A touch on an editor control leaves the keyboard as it is. Cancel only the
// default focus transfer, including the compatibility mousedown after a tap.
// Mouse and keyboard activation on the very same device keep their normal route.
export function listenForInput() {
  const keep = e => {
    if (!input.touch || e.target.closest('input,textarea,[contenteditable=true]')) return;
    if (e.target.closest('.mk-paper .pop,.mk-paper .edbar,.mk-paper .edh,.qmned,.mk-cbox,.mk-cbank,.mk-notes,.mk-calc') ||
        (keepTyping() && e.target.closest('.mk-tools,.mk-menu,.mk-fly')) ||
        (document.activeElement?.matches('.tned') && e.target.closest('.pop[role=menu]'))) e.preventDefault();
  };
  const start = e => {
    input.touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (e.target.closest?.('.mic')) input.micTouch = input.touch;
    if (e.type === 'pointerdown') {
      if (input.touch) presses.add(e.pointerId);
      keep(e);
    }
  };
  document.addEventListener('pointerdown', start, true);
  document.addEventListener('pointerup', lift, true);
  document.addEventListener('pointercancel', lift, true);
  window.addEventListener('blur', lift);
  document.addEventListener('keydown', start, true);
  document.addEventListener('mousedown', keep, true);
  return () => {
    document.removeEventListener('pointerdown', start, true);
    document.removeEventListener('pointerup', lift, true);
    document.removeEventListener('pointercancel', lift, true);
    window.removeEventListener('blur', lift);
    cancelAnimationFrame(releaseFrame); releaseFrame = 0; presses.clear(); pendingReport = null;
    document.removeEventListener('keydown', start, true);
    document.removeEventListener('mousedown', keep, true);
  };
}

// A newly opened editor without autofocus can start below the fold. Reveal it
// inside its own panel, without scrolling the paper or the window.
export function revealEditor(el) {
  const panel = el.closest('.qmbody,.mk-sbody');
  if (!panel) return;
  const r = el.getBoundingClientRect(), b = panel.getBoundingClientRect();
  if (r.top < b.top || r.height > b.height) panel.scrollTop += r.top - b.top;
  else if (r.bottom > b.bottom) panel.scrollTop += r.bottom - b.bottom;
}

export const touchMode = () => { const v = prefs.get('gs.touch', 'auto'); return v === 'move' || v === 'draw' ? v : 'auto'; };
let penSeen = prefs.get('gs.penSeen', false) === true, penDown = 0, penUpAt = -1e9;   // a pencil used here once is remembered
// For the checks: starting again as a browser that never saw a pencil.
export function touchReset() { prefs.del('gs.penSeen'); penSeen = false; penDown = 0; penUpAt = -1e9; }

// Safari may send a MouseEvent with no pointerType for a long touch. An explicit
// pointer type wins, and a menu key or Shift+F10 clears the last touch on keydown.
export function touchMenu(e) {
  return e.pointerType ? e.pointerType === 'touch' || e.pointerType === 'pen' : e.sourceCapabilities?.firesTouchEvents ?? input.touch;
}

export function installTouch(P, { zoom, setZoom, commit, selecting, stamping, double }) {
  const stopWatching = watchEditors(P);
  const tch = { f: new Map(), mode: '', z0: 1, d0: 0, glide: 0, v: [0, 0], last: 0, far: 0 };
  const fingerMoves = () => { const m = touchMode(); return m === 'move' || (m === 'auto' && penSeen); };
  const pts = () => [...tch.f.values()];
  const mid = () => { const p = pts(); return { x: p.reduce((a, q) => a + q.x, 0) / p.length, y: p.reduce((a, q) => a + q.y, 0) / p.length }; };
  const dist = () => { const p = pts(); return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
  const dropAll = () => { for (const c of P.querySelectorAll('canvas')) c.dispatchEvent(new Event('gsdrop')); };
  // Lets the page go on moving for a moment after a quick flick, as a finger expects.
  const glide = () => {
    cancelAnimationFrame(tch.glide);
    let [vx, vy] = tch.v, t0 = performance.now();
    if (Math.hypot(vx, vy) < 0.35) return;
    const step = t => { const dt = Math.min(40, t - t0); t0 = t; P.scrollLeft -= vx * dt; P.scrollTop -= vy * dt; const k = Math.pow(0.995, dt); vx *= k; vy *= k; if (Math.hypot(vx, vy) > 0.03) tch.glide = requestAnimationFrame(step); };
    tch.glide = requestAnimationFrame(step);
  };
  const down = e => {
    cancelAnimationFrame(tch.glide);
    // A drag to highlight words can suppress the next compatibility mouse
    // click. Remember only a fresh finger press inside the open card.
    tch.press = e.isPrimary && e.pointerType === 'touch' && e.target.closest('.pop.on-paper') ? e : null;
    tch.tap = null;
    if (e.pointerType === 'pen') {
      // Her hand often lands a moment before the pencil does. Whatever it began (a line, or moving the page) stops here.
      if (!penSeen) { penSeen = true; prefs.set('gs.penSeen', true); }
      penDown++;
      if (tch.f.size) { if (!tch.mode) dropAll(); tch.mode = 'lift'; }
      return;
    }
    if (e.pointerType !== 'touch') return;
    if (e.target.tagName !== 'CANVAS') return;   // anywhere else the browser scrolls and taps as usual
    // The side of her hand: while the pencil is down and just after, or a touch far wider than a fingertip.
    if (penDown > 0 || performance.now() - penUpAt < 500 || Math.max(e.width || 0, e.height || 0) > 60) { e.stopPropagation(); e.preventDefault(); return; }
    tch.f.set(e.pointerId, { x: e.clientX, y: e.clientY, at: { x: e.clientX, y: e.clientY, t: e.timeStamp } });
    if (tch.f.size === 2) {
      // A second finger: whatever the first one began to draw is taken back, and the two move and zoom the page.
      dropAll(); tch.mode = 'two'; tch.z0 = zoom(); tch.d0 = dist(); tch.v = [0, 0];
      e.stopPropagation(); e.preventDefault();
    } else if (tch.f.size > 2) { e.stopPropagation(); e.preventDefault(); }
    else if (fingerMoves() && !stamping()) { tch.mode = 'one'; tch.v = [0, 0]; tch.far = 0; tch.last = e.timeStamp; commit(); e.stopPropagation(); e.preventDefault(); }
    else {
      // On a small touch screen Select is the initial tool. Let a tap select a mark or open a note,
      // but a drag on blank paper must scroll even before a pencil has ever been used.
      tch.mode = '';
      tch.pan = touchMode() === 'auto' && innerWidth < 1024 && selecting();
    }
  };
  const move = e => {
    // Returning to the starting point after a drag is still a drag.
    const press = tch.press;
    if (press?.pointerId === e.pointerId && press.target.closest('.edgrip') && gripDragged(press, e)) tch.press = null;
    const f = tch.f.get(e.pointerId); if (!f) return;
    if (!tch.mode) {
      if (tch.pan && selecting() && Math.hypot(e.clientX - f.x, e.clientY - f.y) > 8) {
        tch.mode = 'one'; tch.far = 8; tch.v = [0, 0]; tch.last = e.timeStamp;
      }
      f.x = e.clientX; f.y = e.clientY; return;
    }
    const was = mid(); f.x = e.clientX; f.y = e.clientY; const now = mid(), dx = now.x - was.x, dy = now.y - was.y;
    e.stopPropagation();
    if (tch.mode === 'lift') return;
    // One finger has to travel a little before the page follows, so a hand that only rests on the screen moves nothing.
    if (tch.mode === 'one' && tch.far < 8) { tch.far += Math.hypot(dx, dy); return; }
    if (tch.mode === 'one' || tch.f.size >= 2) { P.scrollLeft -= dx; P.scrollTop -= dy; }
    if (tch.mode === 'one') { const dt = Math.max(1, e.timeStamp - tch.last); tch.last = e.timeStamp; tch.v = [tch.v[0] * 0.6 + dx / dt * 0.4, tch.v[1] * 0.6 + dy / dt * 0.4]; }
    if (tch.mode === 'two' && tch.f.size === 2 && tch.d0 > 20) { const k = dist() / tch.d0; if (Math.abs(k - 1) > 0.04 || zoom() !== tch.z0) setZoom(tch.z0 * k); }
  };
  const up = e => {
    const press = tch.press;
    tch.press = null;
    // The grip captures the pointer even when the press began on its label.
    const grip = press?.target.closest('.edgrip');
    if (press && e.type === 'pointerup' && e.pointerId === press.pointerId &&
        (grip ? grip.contains(e.target) && !gripDragged(press, e) :
          e.target === press.target && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) <= 8)) {
      if (e.target.matches('textarea') && document.activeElement !== e.target) e.target.focus({ preventScroll: true });
      const action = e.target.closest('button,.chip');
      if (action?.matches('.edgrip,.mic,.chip,[data-a=ok],[data-a=star]') && e.timeStamp - press.timeStamp < 500 &&
          action.contains(document.elementFromPoint(e.clientX, e.clientY))) tch.tap = action;
    }
    if (e.pointerType === 'pen') { penDown = Math.max(0, penDown - 1); penUpAt = performance.now(); return; }
    const f = tch.f.get(e.pointerId), was = tch.once; tch.once = null;
    if (!tch.f.delete(e.pointerId)) return;
    const near = (q, ms, d) => q && e.timeStamp - q.t < ms && Math.hypot(e.clientX - q.x, e.clientY - q.y) < d;
    if (e.type === 'pointerup' && !tch.f.size && (!tch.mode || (tch.mode === 'one' && tch.far < 8)) && near(f.at, 300, 10) && selecting()) {
      if (near(was, 450, 30)) double(e.target, { x: e.clientX, y: e.clientY }); else tch.once = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    }
    if (tch.mode === 'one' && e.type === 'pointerup' && e.timeStamp - tch.last < 80) glide();
    if (tch.mode) e.stopPropagation();
    if (!tch.f.size) tch.mode = '';
    else if (tch.mode === 'two') tch.mode = 'lift';   // one of two fingers lifted: the other neither draws nor drags the page about
  };
  // The browser can also send contextmenu on a slow stroke. Catch it before the
  // canvas or PDF link's right-click handler, leaving selectable text alone.
  const context = e => {
    if (!touchMenu(e) || !e.target.closest('canvas[data-page],.pg-link')) return;
    e.preventDefault(); e.stopPropagation();
  };
  // A menu or an editor can appear under the finger before the compatibility
  // click. A lift must not choose a stamp, insert a saved comment or start typing.
  const release = e => {
    // A fresh tap gets one action even when the browser drops its click.
    // Only replace a click when we can cancel the browser's own.
    const tap = tch.tap;
    tch.tap = null;
    if (e.cancelable && !e.defaultPrevented && tap?.contains(e.target)) { e.preventDefault(); tap.click(); }
    if (e.cancelable && e.target.matches('canvas,.pg-link') && document.querySelector('.mk-menu,.mk-paper .pop,.mk-paper .ed')) e.preventDefault();
  };
  P.addEventListener('contextmenu', context, true);
  P.addEventListener('touchend', release, { passive: false });
  P.addEventListener('pointerdown', down, true);
  addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  return () => {
    cancelAnimationFrame(tch.glide);
    stopWatching();
    P.removeEventListener('contextmenu', context, true);
    P.removeEventListener('touchend', release); P.removeEventListener('pointerdown', down, true);
    removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
  };
}
