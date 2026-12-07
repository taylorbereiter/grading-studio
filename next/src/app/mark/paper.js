// A student's paper on the marking screen: their pages, each a canvas, drawn the way the current app draws them (src/app/student.js
// openStudent, src/app/arrange.js renderPage and draw). Supports an optional LRU cache hook (installed by mark/pdflinks.jsx once
// loaded), cancelable PDF.js render tasks, bitmap reuse on matching scale/rotation/skew/anon, and parallel page fetching.
import { use, state, batch as B } from '../../engines/gcore.js';
import * as D from '../../engines/gdraw.js';
import { PARTS } from '../router.js';

let pdfjs = null, viewW = null, cacheHook = null, pgSeq = 0;
export const setPaperCache = h => { cacheHook = h; };
export async function libs() {
  if (!pdfjs) { const m = await PARTS.pdf(); pdfjs = m.pdfjs(); use({ pdfjsLib: pdfjs }); }
  return pdfjs;
}
function viewWorker() { try { if (!viewW || viewW.destroyed) viewW = new pdfjs.PDFWorker({ name: 'papers' }); return viewW; } catch { return undefined; } }
const stopTasks = pgs => { for (const pg of pgs || []) { if (pg._zT) { clearTimeout(pg._zT); pg._zT = 0; } if (pg._task) { try { pg._task.cancel(); } catch {} pg._task = null; } } };

export const peekPages = st => (cacheHook ? cacheHook.peek(st) : null);

export async function buildEntry(st, live, before) {
  await libs();
  const docs = [], docMap = new Map(), pages = [], cards = [];
  const kill = () => { for (const d of docs) try { d.destroy(); } catch {} return null; };
  for (const f of st.files.filter(D.viewable)) {
    try {
      if (before) { try { await before(f); } catch (e) { console.error(e); } if (!live()) return kill(); }
      const raw = f.data;
      const doc = await pdfjs.getDocument({ data: (await D.viewBytes(f)).slice(), isEvalSupported: false, worker: viewWorker() }).promise;
      if (!live() || f.data !== raw) { doc.destroy(); return kill(); }
      docs.push(doc); docMap.set(f.path, doc); f.numPages = doc.numPages;
    } catch (e) { console.error(e); f.bad = true; }
  }
  for (const it of D.fileSeq(st)) {
    if (it.f) { cards.push({ kind: 'file', f: it.f }); continue; }
    const d = it.d, on = D.docIn(st, d), auto = D.docAuto(st, d);
    const doc = { kind: 'doc', d, di: it.di, on, auto, pages: [] };
    cards.push(doc);
    if (!on && !auto) continue;
    const specs = d.pages.map(([path, p]) => ({ p, f: D.fileByPath(st, path), pd: docMap.get(path) })).filter(x => x.f && x.pd && x.p < x.pd.numPages);
    const got = await Promise.all(specs.map(x => x.pd.getPage(x.p + 1).catch(() => null)));
    if (!live()) return kill();
    got.forEach((page, i) => {
      if (!page) return;
      const { f, p } = specs[i], vp = D.vpRot(f, p, page, 1);
      const pg = { _id: ++pgSeq, file: f, idx: p, page, W: vp.width, H: vp.height, side: D.sideScreen(vp.width), marks: () => (f.marks[p] ||= []), extra: (f.kami && f.kami[p] && f.kami[p].notes) || [], out: !on };
      if (!pages.some(q => q.file === f)) pg.impTop = true;
      pages.push(pg); doc.pages.push(pg);
    });
  }
  return { docs, docMap, pages, cards };
}

export async function openPages(st, live, before, opts) {
  stopTasks(state().pages);
  if (cacheHook) return cacheHook.open(st, live, before, opts, buildEntry);
  for (const d of state().docs) d.destroy();
  use({ docs: [], docMap: new Map(), pages: [], selected: null });
  const e = await buildEntry(st, live, before);
  if (!e || !live()) return null;
  use({ docs: e.docs, docMap: e.docMap, pages: e.pages, selected: null });
  return e;
}

export function fitScale(pg, room, tall, fit, zoom) {
  let s = (room - 4) / (pg.W + pg.side);
  if (fit === 'page') s = Math.min(s, (tall - 40) / pg.H);
  s = Math.min(s, 1000 / pg.W);
  return Math.max(0.3, Math.min(2.2, s)) * (zoom || 1);
}
export const bmpKey = (pg, s, dpr) => Math.round(s * dpr * 1000) + '|' + D.rotOf(pg.file, pg.idx) + '|' + D.skewOf(pg.file, pg.idx) + '|' + (D.anonOn() ? 1 : 0);
const shown = (pg, job) => job === pg.job && !!state().batch && state().pages.includes(pg);
export async function renderPage(pg, s, dpr = window.devicePixelRatio || 1) {
  if (!state().batch) return;
  const job = pg.job = (pg.job || 0) + 1, c = pg.canvas, anon = D.anonOn();
  pg.s = s;
  c.width = Math.ceil((pg.W + pg.side) * s * dpr); c.height = Math.ceil(pg.H * s * dpr);
  c.style.width = (pg.W + pg.side) * s + 'px'; c.style.height = pg.H * s + 'px';
  if (anon && !pg.covers) pg.bmp = null;
  if (!pg.bmp) { const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#F6F7F9'; x.fillRect(Math.round(pg.W * s * dpr), 0, c.width, c.height); }
  D.draw(pg);
  const k = bmpKey(pg, s, dpr);
  if (pg._zT) { clearTimeout(pg._zT); pg._zT = 0; }
  if (pg.bmp && pg._bk === k && (!anon || pg.covers)) { D.loadLines(pg); await D.stickersReady; if (shown(pg, job)) D.draw(pg); return; }
  if (pg._task) { try { pg._task.cancel(); } catch {} pg._task = null; }
  // During continuous pinch/wheel zoom, stretch the existing bitmap at 60fps and sharpen once the gesture pauses.
  const now = Date.now(), rapid = !!(pg.bmp && (!anon || pg.covers) && pg._rAt && now - pg._rAt < 140);
  pg._rAt = now;
  if (rapid) {
    await new Promise(r => { pg._zT = setTimeout(() => { pg._zT = 0; r(); }, 120); });
    if (!shown(pg, job)) return;
  }
  if (anon && !pg.covers) {
    try { const C = await PARTS.covers(); if (job !== pg.job) return; pg.covers = await C.pageCovers(pg); } catch (e) { console.error(e); pg.covers = []; }
    if (!shown(pg, job)) return;
  }
  const pos = state().pages.indexOf(pg);
  if (pos >= 2) await new Promise(r => setTimeout(r, Math.min(80, pos * 12)));
  if (!shown(pg, job)) return;
  const vp = D.vpRot(pg.file, pg.idx, pg.page, s * dpr), bmp = document.createElement('canvas');
  bmp.width = Math.ceil(vp.width); bmp.height = Math.ceil(vp.height);
  const bctx = bmp.getContext('2d'); bctx.fillStyle = '#fff'; bctx.fillRect(0, 0, bmp.width, bmp.height);
  const task = pg._task = pg.page.render({ canvasContext: bctx, viewport: vp, transform: D.skewXf(pg.file, pg.idx, vp), annotationMode: pdfjs.AnnotationMode.ENABLE });
  try { await task.promise; } catch (e) { if ((e && e.name === 'RenderingCancelledException') || !shown(pg, job)) return; console.error(e); } finally { if (pg._task === task) pg._task = null; }
  if (!shown(pg, job)) return;
  D.loadLines(pg); pg.bmp = bmp; pg._bk = k;
  await D.stickersReady;
  if (shown(pg, job)) D.draw(pg);
}
export const redraw = pg => D.draw(pg);
export const redrawAll = () => { for (const pg of state().pages) D.draw(pg); };
