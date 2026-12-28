// Readings, Quick mark and Check the covers. Keep page-sized slots
// for scrolling, but only draw visible pages and a short distance ahead.
import { displayScale, releaseCanvas } from './canvas.js';

export function previewWidth({ W, H }, width, limit = 4_000_000) {
  const k = displayScale(W, H, width / W, limit);
  return k === width / W ? width : Math.max(1, Math.floor(W * k));
}

// A preview may have left the screen while getPage was still resolving.
export function previewRequest() {
  let stopped = false;
  return {
    cancel() { stopped = true; },
    track(task, canvas) {
      this.cancel = () => { task.cancel(); releaseCanvas(canvas); };
      if (stopped) this.cancel();
    },
  };
}

// Readings and the Grade sheet can draw directly into the visible canvas.
// Release a cancelled target immediately, even if PDF.js is still unwinding.
export async function paintPreview(canvas, page, options, request) {
  canvas.width = Math.ceil(options.viewport.width);
  canvas.height = Math.ceil(options.viewport.height);
  try {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const task = page.render({ canvasContext: ctx, ...options });
    request?.track(task, canvas);
    await task.promise;
    return ctx;
  } catch (e) {
    releaseCanvas(canvas);
    throw e;
  } finally { page.cleanup(); }
}

// Serialize the preview work across dialogs, including PDF loading.
let pending = Promise.resolve();
export function drawPreview(fn) {
  const job = pending.then(fn);
  pending = job.catch(() => {});
  return job;
}
export function previews(pixels = 12_000_000, minSlots = 3) {
  const slots = new Map();
  let observer;
  const discard = slot => {
    slot.request?.cancel?.();
    slot.request = null; slot.stale = slot.busy = false;
    if (slot.canvas) {
      releaseCanvas(slot.canvas);
      if (slot.canvas !== slot.el) slot.canvas.remove();
      slot.canvas = null;
    }
  };
  function update(changes) {
    for (const entry of changes) {
      const slot = slots.get(entry.target);
      if (slot) slot.near = entry.isIntersecting;
    }
    // A drag owns its canvas until pointerup or cancellation. Charge its
    // existing pixels first, even if a fold has scrolled it out of view.
    let left = pixels, held = 0, near = 0;
    for (const s of slots.values()) {
      if (s.held != null) { left -= s.canvas.width * s.canvas.height; held++; }
      else if (s.near) near++;
    }
    const limit = Math.max(0, Math.floor(Math.min(pixels / minSlots, left / Math.max(1, minSlots - held, near))));
    for (const slot of slots.values()) {
      if (slot.held != null) continue;
      if (!slot.near || (slot.canvas ? slot.canvas.width * slot.canvas.height : slot.limit) > limit) discard(slot);
      if (!limit || !slot.near || ((slot.canvas || slot.request) && !slot.stale)) continue;
      slot.request?.cancel?.();
      slot.limit = limit; slot.stale = false; slot.busy = true;
      const request = slot.request = previewRequest();
      drawPreview(async () => {
        if (slot.request !== request) return;
        try {
          const canvas = await slot.draw(limit, request);
          if (slot.request !== request || !slot.el.isConnected) return releaseCanvas(canvas);
          request.cancel = null; slot.busy = false;
          // drawn again while the next drag is on the old picture: that one stays until the drag ends
          if (slot.held != null) { slot.stale = true; return releaseCanvas(canvas); }
          if (canvas) {
            if (slot.canvas && slot.canvas !== canvas) releaseCanvas(slot.canvas);
            slot.canvas = canvas;
            if (canvas !== slot.el) slot.el.replaceChildren(canvas);
          }
        } catch (e) {
          if (slot.request === request) {
            console.error(e);
            slot.failed?.();
          }
        }
      });
    }
  }
  function watch(el, draw, failed) {
    observer ||= new IntersectionObserver(update, { root: el.closest('.qbpages,.cc-body,.bxpages,.cs-cols'), rootMargin: '240px 0px' });
    const slot = { el, draw, failed };
    const hold = e => {
      if (slot.canvas && (slot.canvas.hasPointerCapture(e.pointerId) || el.hasPointerCapture(e.pointerId))) slot.held = e.pointerId;
    };
    const end = e => {
      if (slot.held !== e.pointerId) return;
      slot.held = null;
      update([]);
    };
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'];
    el.addEventListener('pointerdown', hold);
    for (const name of ends) el.addEventListener(name, end);
    slots.set(el, slot); observer.observe(el);
    const stop = () => {
      el.removeEventListener('pointerdown', hold);
      for (const name of ends) el.removeEventListener(name, end);
      observer?.unobserve(el); discard(slot); slots.delete(el);
      if (!slots.size) { observer?.disconnect(); observer = null; }
    };
    // Draw it again: the picture there now stays until the new one is ready.
    stop.again = () => { slot.stale = true; update([]); };
    return stop;
  }
  return { watch, ready: () => [...slots.values()].every(s => s.near === false || (s.canvas && !s.stale && !s.busy)) };
}

// A reading and the example preview can both be open above a paper.
export const paperPreviews = previews(4_000_000, 1);
