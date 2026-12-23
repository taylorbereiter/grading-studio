// Two quick taps on the paper with Select in hand (mark/touch.js): the words across the screen without the page's margins, and two
// more for the whole page again. Where the words are is read off the page as it is drawn, so a scan works as typed pages do. Loaded
// when it is first asked for.
import { state } from '../../engines/gcore.js';

// the first and last part of the page's width with ink in it, as shares of the canvas; null for an empty page
function inkOf(canvas) {
  const pg = state().pages.find(p => p.canvas === canvas); if (!pg || !canvas.width) return null;
  const part = pg.W / (pg.W + pg.side), W = 240, H = 320, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(canvas, 0, 0, canvas.width * part, canvas.height, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, light = i => d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1;
  // the paper's own shade is its middle one: a scan is rarely white
  const paper = Array.from({ length: 1200 }, (_, i) => light(i * 64)).sort((a, b) => a - b)[600];
  let l = -1, r = -1;
  // the outer edge is left out: a scan has the shadow of the glass there
  for (let i = 5; i < W - 5; i++) { let n = 0; for (let j = 6; j < H - 6; j++) if (light(j * W + i) < paper - 24) n++; if (n > 2) { if (l < 0) l = i; r = i + 1; } }
  c.width = 0;
  return r - l < W / 8 ? null : { l: l / W * part, r: r / W * part };
}
export function textFit(area, canvas, at, zoom, setZoom) {
  if (!canvas.matches('canvas[data-page]')) return;
  if (zoom > 1.01) return setZoom(1, at);
  const ink = inkOf(canvas); if (!ink) return;
  const PAD = 8, cs = getComputedStyle(area), room = area.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2 * PAD, wide = canvas.getBoundingClientRect().width;
  const to = Math.min(3, zoom * room / ((ink.r - ink.l) * wide)); if (to < zoom * 1.05) return;
  setZoom(to, at);
  // once the page has taken its new size, its first words go to the left edge
  let n = 0; const slide = () => {
    const c = canvas.getBoundingClientRect();
    if (Math.abs(c.width - wide) < 1 && n++ < 30) return requestAnimationFrame(slide);
    area.scrollLeft += c.left + ink.l * c.width - area.getBoundingClientRect().left - parseFloat(cs.paddingLeft) - PAD;
  };
  requestAnimationFrame(slide);
}
