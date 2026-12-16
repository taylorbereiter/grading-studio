// A student's pages and the optional cache of parsed PDFs (mark/pdflinks.jsx).
// The marking screen sizes and draws the pages in paper-view.js.
import { use, state } from '../../engines/gcore.js';
import * as D from '../../engines/gdraw.js';
import { prefs } from '../../students/prefs.js';
import { PARTS } from '../router.js';
import { releaseCanvas } from './canvas.js';
// Live sync updates marks in place. Offscreen pages pick them up when they
// return, and visible pages use the same covers-before-content check.
export { draw as redraw } from '../../engines/gdraw.js';

let pdfjs = null, viewW = null, cacheHook = null, pgSeq = 0;
export const setPaperCache = h => { cacheHook = h; };
export async function libs() {
  if (!pdfjs) { const m = await PARTS.pdf(); pdfjs = m.pdfjs(); use({ pdfjsLib: pdfjs }); }
  return pdfjs;
}
function viewWorker() { try { if (!viewW || viewW.destroyed) viewW = new pdfjs.PDFWorker({ name: 'papers' }); return viewW; } catch { return undefined; } }

export const peekPages = st => (cacheHook ? cacheHook.peek(st) : null);

// Derive this from the actual record, including in-place changes, undo and
// incoming edits. No particular dialog has to remember to bump a version.
export function coverKey(pg) {
  if (!D.anonOn()) return '';
  const { batch, cur } = state(), sh = batch.share, k = pg.file.path + '|' + pg.idx;
  return JSON.stringify([batch.students[cur]?.key, !!prefs.get('gs.nameFind', false), sh?.boxes?.[k], sh?.off?.[k]]);
}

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
      const pg = { _id: ++pgSeq, file: f, idx: p, page, W: vp.width, H: vp.height, side: D.sideScreen(vp.width), marks: () => (f.marks[p] ||= []), extra: (f.kami && f.kami[p] && f.kami[p].notes) || [], out: !on,
        // Even a direct draw from the marking tools must see a stale mask
        // as unknown. reshape clears covers before it asks for a refresh.
        get covers() { return this._covers && this.coverKey === coverKey(this) ? this._covers : null; },
        set covers(list) {
          this._covers = list;
          if (!list) { stopPage(this); releaseBitmap(this); releaseCanvas(this.canvas); }
        },
        // Both the lighting engine and a page turn can replace this copy.
        get adj() { return this._adj; },
        set adj(c) { if (this._adj !== c) releaseCanvas(this._adj); this._adj = c; },
      };
      if (!pages.some(q => q.file === f)) pg.impTop = true;
      pages.push(pg); doc.pages.push(pg);
    });
  }
  return { docs, docMap, pages, cards };
}

export async function openPages(st, live, before, opts) {
  for (const pg of state().pages) releasePage(pg);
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

// A cached student owns the parsed PDFs and page geometry. Only the active
// paper owns display pixels. In particular, don't wait for GC on cancellation.
export function stopPage(pg) {
  try { pg._task?.cancel(); } catch {}
  pg._task = null;
  releaseCanvas(pg.target); pg.target = null;
  pg.wanted = null;
}
export function releaseBitmap(pg) {
  releaseCanvas(pg.bmp);
  pg.bmp = pg.adj = pg.adjSrc = pg._bk = null;
}
export function releasePage(pg) {
  // This also cancels any render and releases both pictures synchronously.
  pg.covers = null;
  // The shared highlighter scratch sheet has already been composited.
  releaseCanvas(D.hlSheet);
  pg.page.cleanup();
}
