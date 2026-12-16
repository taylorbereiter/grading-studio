// One slide, drawn by the current Planner's own drawing code (engines/planner.js slideHtml) with its own stylesheet, scaled to the
// width asked for. The teacher's words in it are escaped by slideHtml and marked as hers (data-raw). edit: drawn as the Planner's
// editor draws it, each box marked to be clicked and typed in (the lesson editor's plan/onslide.jsx names the boxes).
import { h } from 'preact';
import { useState, useEffect, useRef, useLayoutEffect, useMemo } from 'preact/hooks';
import CSS from '../../engines/slidecss.js';
import { engine, tplRevision, onTpl, tplWaiting } from '../../planning/engine.js';
import { isExample, exampleUrl, loadExample } from './examples.js';

// The current Planner's page sets p{margin:0 0 6px}; slides drawn here need the same, or a short box like the exit ticket's tag clips.
// While a teacher's custom template preview is still loading, hide the built-in .ls-wood layer so slides never flash the default background.
export const SLIDE_CSS = CSS + '.ls-slide p{margin:0 0 6px}.ls-slide.tpl-wait .ls-wood{display:none}';
let put = false;
function sheet() { if (put) return; put = true; const s = document.createElement('style'); s.dataset.slides = ''; s.textContent = SLIDE_CSS; document.head.appendChild(s); }
const HTML_CACHE = new WeakMap();
function cachedHtml(E, shown, lesson, edit, tRev) {
  if (!shown) return '';
  const look = (lesson && lesson.look) || '', sub = shown.layout === 'title' && !shown.body ? JSON.stringify(lesson && lesson.slots || '') : '';
  const key = (edit ? '1|' : '0|') + look + '|' + (E.L.defLook || '') + '|' + tRev + '|' + sub;
  let by = HTML_CACHE.get(shown);
  if (by && by.has(key)) return by.get(key);
  let html = ''; try { html = E.slideHtml(shown, lesson, !!edit); } catch (e) { console.error(e); }
  if (!by) HTML_CACHE.set(shown, by = new Map());
  if (by.size > 6) by.clear();
  by.set(key, html);
  return html;
}
// fill: as wide as the space it is in (up to width), measured, so the scale always matches the box.
export function Slide({ slide, lesson, plan, width = 320, label, fill, edit, ...rest }) {
  sheet();
  const box = useRef(null), [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    if (!fill || !box.current || !box.current.parentNode) return;
    const el = box.current.parentNode; let raf = 0;
    const m = () => { const w = Math.floor(el.clientWidth); setRoom(prev => prev === w ? prev : w); };
    m(); if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; m(); }); });
    ro.observe(el); return () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, [fill]);
  if (fill && room) width = Math.min(width, room);
  // A strong example is drawn from the examples database, never kept in the lesson (plan/examples.js).
  const ex = slide && slide.img && isExample(slide.img.src) ? slide.img.src : '', [exTick, redraw] = useState(0);
  useLayoutEffect(() => { if (ex && exampleUrl(ex) == null) loadExample(ex).then(() => redraw(n => n + 1)); }, [ex]);
  const exSrc = ex ? exampleUrl(ex) || '' : '';
  const shown = useMemo(() => (ex ? { ...slide, img: { ...slide.img, src: exSrc } } : slide), [slide, ex, exSrc]);
  const [tRev, setTRev] = useState(tplRevision);
  useEffect(() => { const off = onTpl(setTRev); setTRev(tplRevision()); return off; }, []);
  const E = engine(plan), k = width / 1280, rev = tplRevision(), wait = tplWaiting();
  const html = useMemo(() => cachedHtml(E, shown, lesson, !!edit, rev), [E, shown, lesson && lesson.look, E.L.defLook || '', rev, tRev, shown && shown.layout === 'title' && !shown.body ? lesson && lesson.slots : null, !!edit, exTick]);
  const inner = useMemo(() => ({ __html: html }), [html]);
  // In view/Present/thumbnail mode, expand overflowing boxes into free space below and step font size down so words never clip.
  useLayoutEffect(() => { if (edit) return; const el = box.current && box.current.querySelector('.ls-slide'); if (el) try { E.slideFit(el, 'show'); } catch {} }, [E, html, edit]);
  return <div class="slidebox" ref={box} style={{ width: width + 'px', height: Math.round(width * 720 / 1280) + 'px' }} role="img" aria-label={label} {...rest}>
    <div class={'ls-slide' + (wait ? ' tpl-wait' : '')} data-raw style={{ transform: 'scale(' + k + ')', transformOrigin: '0 0' }} dangerouslySetInnerHTML={inner} />
  </div>;
}
