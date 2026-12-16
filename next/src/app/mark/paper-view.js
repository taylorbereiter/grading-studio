// Keep the paper's geometry and event targets in the document, even for a
// 100-page file. Only the pages in view and their nearest neighbours own pixels.
import { state } from '../../engines/gcore.js';
import * as D from '../../engines/gdraw.js';
import { PARTS } from '../router.js';
import { coverKey, releaseBitmap, releasePage, stopPage } from './paper.js';
import { displayScale, releaseCanvas } from './canvas.js';

// 5 MP shared by the fronts. Each may also have a PDF bitmap (or its render
// target) and a lighting copy, both smaller than the front with its margin.
// Including a scratch sheet for overlapping highlights and 4 MP for attached
// readings, this stays under 24 MP. Leave room to scroll away from a held pen.
// This is only the display. Prints, exports and pictures use the original PDF.
const PIXELS = 5_000_000, PER_PAGE = 4_500_000;
function backing(pg, limit, dpr = window.devicePixelRatio || 1) {
  const w = pg.W + pg.side, h = pg.H;
  const k = displayScale(w, h, pg.s * dpr, limit);
  const width = Math.ceil(w * k), height = Math.ceil(h * k);
  const covers = coverKey(pg);
  const key = [width, height, D.rotOf(pg.file, pg.idx), D.skewOf(pg.file, pg.idx), covers].join('|');
  return { k, width, height, key, covers };
}
function size(pg, s) {
  pg.s = s;
  pg.canvas.style.width = (pg.W + pg.side) * s + 'px';
  pg.canvas.style.height = pg.H * s + 'px';
}

// The CSS size follows the finger immediately. Change the backing store only
// once the fold or pinch has settled. Copy the old image before letting it go.
function prepare(pg, goal) {
  const c = pg.canvas;
  stopPage(pg);
  if (pg.coverKey !== goal.covers || (goal.covers && !pg.covers)) pg.covers = null;
  pg.coverKey = goal.covers;
  releaseCanvas(c);
  c.width = goal.width; c.height = goal.height;
  if (pg.bmp) D.draw(pg);
  else {
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#F6F7F9'; ctx.fillRect(Math.round(pg.W * goal.k), 0, c.width, c.height);
  }
  releaseBitmap(pg);
  pg.wanted = goal;
}

async function paint(pg, goal) {
  const live = () => pg.wanted === goal && pg.canvas?.isConnected && state().batch && state().pages.includes(pg) && goal.covers === coverKey(pg);
  let bmp;
  try {
    if (!live()) return;
    if (goal.covers && !pg.covers) {
      const C = await PARTS.covers();
      if (!live()) return;
      const covers = await C.pageCovers(pg);
      if (!live()) return;
      pg.covers = covers;
    }
    const vp = D.vpRot(pg.file, pg.idx, pg.page, goal.k);
    bmp = pg.target = document.createElement('canvas');
    bmp.width = Math.ceil(vp.width); bmp.height = Math.ceil(vp.height);
    const ctx = bmp.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, bmp.width, bmp.height);
    const task = pg._task = pg.page.render({ canvasContext: ctx, viewport: vp, transform: D.skewXf(pg.file, pg.idx, vp),
      annotationMode: state().pdfjsLib.AnnotationMode.ENABLE });
    await task.promise;
    await D.stickersReady;
    if (!live()) return;
    pg.bmp = bmp; pg._bk = goal.key;
    pg.target = pg._task = null;
    D.draw(pg);
    // Keep the message in place while a scroll or fold retries a failed page.
    pg.setBad?.(false);
  } catch (e) {
    if (live() && e?.name !== 'RenderingCancelledException') {
      // Leave only this sheet blank. Never fall back to the uncovered PDF.
      releasePage(pg);
      pg.setBad?.(true);
      console.error(e);
    }
  } finally {
    if (pg.bmp !== bmp) releaseCanvas(bmp);
    if (pg.wanted === goal) pg.target = pg._task = pg.wanted = null;
  }
}

export function paperView() {
  const mounted = new Map(), visible = new Set(), active = new Set(), waiting = new Set();
  let observer, timer, busy = 0, hidden = false;
  const pump = () => {
    while (busy < 2 && waiting.size && !timer) {
      const pg = waiting.values().next().value;
      waiting.delete(pg);
      if (!pg.wanted) continue;
      busy++;
      const goal = pg.painting = pg.wanted;
      paint(pg, goal).finally(() => {
        if (pg.painting === goal) pg.painting = null;
        busy--; pump();
      });
    }
  };
  function refresh() {
    if (timer && !hidden) return;
    const goals = new Map(), pages = state().pages;
    let left = PIXELS;
    // A live stroke is drawn directly into its canvas. Never clear or repaint
    // that canvas under the pointer, even if scrolling takes it out of view.
    for (const pg of active) if (pg.held) left -= pg.canvas.width * pg.canvas.height;
    const shown = [...visible].filter(pg => !hidden && !pg.held && pg.s && pages.includes(pg));
    left = Math.max(0, left);
    const share = Math.min(PER_PAGE, Math.floor(left / Math.max(1, shown.length)));
    for (const pg of shown) {
      const goal = backing(pg, share);
      if (goal.k > 0) { goals.set(pg, goal); left -= goal.width * goal.height; }
    }
    for (const pg of shown) {
      const i = pages.indexOf(pg);
      for (const next of [pages[i + 1], pages[i - 1]]) {
        if (!next?.s || !mounted.has(next.canvas) || next.held || goals.has(next)) continue;
        const goal = backing(next, PER_PAGE);
        if (goal.k && goal.width * goal.height <= left) { goals.set(next, goal); left -= goal.width * goal.height; }
      }
    }
    waiting.clear();
    for (const pg of active) if (!goals.has(pg) && !pg.held) { releasePage(pg); active.delete(pg); }
    // Shrink before growing. No momentary overlap of the old and new budgets.
    const delta = ([pg, g]) => g.width * g.height - pg.canvas.width * pg.canvas.height;
    for (const [pg, goal] of [...goals].sort((a, b) => delta(a) - delta(b))) {
      active.add(pg);
      if ((pg._bk === goal.key || pg.wanted?.key === goal.key) && (!goal.covers || pg.covers)) continue;
      prepare(pg, goal);
    }
    for (const pg of goals.keys()) if (pg.wanted && pg.painting !== pg.wanted) waiting.add(pg);
    pump();
  }
  function mount(pg, canvas, setBad) {
    pg.setBad = setBad;
    mounted.set(canvas, pg);
    if (!observer) observer = new IntersectionObserver(changes => {
      for (const e of changes) {
        const page = mounted.get(e.target);
        if (page) (e.isIntersecting ? visible.add(page) : visible.delete(page));
      }
      refresh();
    }, { root: canvas.closest('.mk-paper') });
    observer.observe(canvas);
    D.loadLines(pg);
    // Only an actual gesture captures the mouse. A press in the paper's
    // margin can end outside the canvas without ever sending it a pointerup.
    const hold = e => { if (!pg.held && pg.bmp) pg.held = { id: e.pointerId }; };
    const up = e => {
      if (pg.held && (e.pointerId == null || pg.held.id === e.pointerId)) { pg.held = null; refresh(); }
    };
    canvas.addEventListener('gotpointercapture', hold);
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture', 'gsdrop'];
    for (const name of ends) canvas.addEventListener(name, up);
    pg.refresh = () => { size(pg, pg.s); D.loadLines(pg); refresh(); };
    return () => {
      canvas.removeEventListener('gotpointercapture', hold);
      for (const name of ends) canvas.removeEventListener(name, up);
      observer.unobserve(canvas);
      mounted.delete(canvas); visible.delete(pg); active.delete(pg); waiting.delete(pg);
      if (!mounted.size) { clearTimeout(timer); timer = 0; observer.disconnect(); observer = null; }
      releasePage(pg);
      pg.held = pg.refresh = pg.canvas = pg.wrap = pg.wrapEl = pg.setBad = null;
      pg.bound = false; pg.s = 0;
    };
  }
  function fit(pg, s) {
    if (pg.s === s) return;
    if (pg.s) {
      stopPage(pg);
      clearTimeout(timer);
      timer = setTimeout(() => { timer = 0; refresh(); }, 120);
    }
    size(pg, s);
    if (!timer && visible.has(pg)) refresh();
  }
  function sync(on = hidden) {
    let changed = hidden !== on;
    hidden = on;
    for (const pg of active) if (pg.coverKey !== coverKey(pg)) {
      pg.covers = null;
      changed = true;
    }
    if (changed) refresh();
  }
  return { mount, fit, sync };
}

// The pixel comparison with Classic requests a specific page at its scale.
export async function renderPage(pg, s, dpr) {
  size(pg, s);
  const goal = backing(pg, PIXELS, dpr);
  prepare(pg, goal);
  await paint(pg, goal);
}
