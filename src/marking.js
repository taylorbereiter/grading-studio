/* ---------------- marking: smoother ink, a highlighter that knows the page's lines, easier text boxes ---------------- */
// Pen and freehand highlight are stored as plain points and drawn by strokePath, so the screen, the export and a
// reopened export all draw exactly the same line. All the smoothing happens before the points are kept.
// A highlight is still { t: 'hl', color, x, y, w, h }, the box around it. Two optional extras, kept in step with that box:
//   rects: [{ x, y, w, h }, ...]  several typed lines, one mark (a comment's highlight can have these too, with m.hl as the box)
//   pts: [[x, y], ...], sw        a freehand stroke, sw points wide

// The curve through a stroke's points. Old pen marks have always been drawn this way.
function strokePath(ctx, p) {
  ctx.beginPath();
  ctx.moveTo(p[0][0], p[0][1]);
  if (p.length === 1) ctx.lineTo(p[0][0] + 0.01, p[0][1]);
  for (let i = 1; i < p.length - 1; i++) { const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2; ctx.quadraticCurveTo(p[i][0], p[i][1], mx, my); }
  if (p.length > 1) ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
}
// A pencil that tells how hard it is pressed: each point then keeps that as a third number, 0 to 1 ([x, y, p]), and the line is
// drawn wider where she pressed. A mouse, a finger and a pencil that can't tell draw the even line they always have, with
// points of two numbers. A build from before this draws a pressed line evenly: it reads the first two numbers and no more.
const keepP = (n, q) => q.length > 2 ? [n[0], n[1], q[2]] : n;
const pressOn = () => store.get('gs.press', true) !== false;
const pressOf = e => e.pointerType === 'pen' && e.pressure > 0 ? Math.round(clamp(e.pressure, 0.05, 1) * 100) / 100 : null;
const hasPress = p => p.some(q => q.length > 2);
// How wide the line is at a point: the pen's own width at an even press, about a third of it at the lightest and nearly double at the hardest.
const pressW = (w, q) => w * (0.35 + 1.3 * (q[2] == null ? 0.5 : q[2]));
const PRESS_MAX = 1.65;
// The same curve as strokePath, a piece at a time, each piece as wide as the press there.
function strokeWide(ctx, p, w) {
  if (p.length === 1) { ctx.lineWidth = pressW(w, p[0]); ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); ctx.lineTo(p[0][0] + 0.01, p[0][1]); ctx.stroke(); return; }
  let sx = p[0][0], sy = p[0][1];
  for (let i = 1; i < p.length; i++) {
    const last = i === p.length - 1, ex = last ? p[i][0] : (p[i][0] + p[i + 1][0]) / 2, ey = last ? p[i][1] : (p[i][1] + p[i + 1][1]) / 2;
    ctx.lineWidth = (pressW(w, p[i - 1]) + pressW(w, p[i])) / 2;
    ctx.beginPath(); ctx.moveTo(sx, sy);
    if (last) ctx.lineTo(ex, ey); else ctx.quadraticCurveTo(p[i][0], p[i][1], ex, ey);
    ctx.stroke(); sx = ex; sy = ey;
  }
}
// Painted by drawHls. One fill or one stroke, so lines that overlap don't darken where they meet.
function fillHl(ctx, m) {
  if (m.pts) { ctx.save(); ctx.strokeStyle = m.color; ctx.lineWidth = m.sw; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; strokePath(ctx, m.pts); ctx.stroke(); ctx.restore(); return; }
  ctx.fillStyle = m.color;
  if (!m.rects) { ctx.fillRect(m.x, m.y, m.w, m.h); return; }
  ctx.beginPath(); for (const r of m.rects) ctx.rect(r.x, r.y, r.w, r.h); ctx.fill();
}
// Highlighting over a highlight swaps its color, the way a real highlighter can't but she expects: the same color
// again stays the same, and a new color covers the old one instead of mixing with it. So all of a page's highlights
// are painted plainly onto one sheet, newest on top, and that sheet is multiplied onto the page once.
let hlSheet = null;
function drawHls(ctx, hls) {
  if (!hls.length) return;
  if (hls.length === 1) { ctx.save(); ctx.globalCompositeOperation = 'multiply'; fillHl(ctx, hls[0]); ctx.restore(); return; }
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  if (!hlSheet) hlSheet = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(cw, ch) : document.createElement('canvas');
  // Don't briefly allocate a square with both long edges when turning a page.
  if (hlSheet.width !== cw || hlSheet.height !== ch) { hlSheet.width = hlSheet.height = 0; hlSheet.width = cw; hlSheet.height = ch; }
  const hc = hlSheet.getContext('2d');
  hc.setTransform(1, 0, 0, 1, 0, 0); hc.clearRect(0, 0, cw, ch);
  hc.setTransform(ctx.getTransform());
  for (const m of hls) fillHl(hc, m);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(hlSheet, 0, 0); ctx.restore();
  if (!ctx.canvas.isConnected) hlSheet.width = hlSheet.height = 0;
}
const rectBox = rs => { const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y)); return { x, y, w: r1(Math.max(...rs.map(r => r.x + r.w)) - x), h: r1(Math.max(...rs.map(r => r.y + r.h)) - y) }; };
// moveMark and turnMarks handle the box; these are the extras.
function moveExtras(m, dx, dy) {
  if (m.rects) m.rects = m.rects.map(r => ({ ...r, x: r1(r.x + dx), y: r1(r.y + dy) }));
  if (m.pts) m.pts = m.pts.map(([x, y]) => [r1(x + dx), r1(y + dy)]);
}
const inRect = (r, x, y, slop) => x >= r.x - slop && x <= r.x + r.w + slop && y >= r.y - slop && y <= r.y + r.h + slop;
function strokeHit(p, x, y, reach) {
  for (let j = 0; j < p.length; j++) if (distToSeg(x, y, p[j], p[Math.min(j + 1, p.length - 1)]) <= reach) return true;
  return false;
}
// Hit test for the marks whose outline isn't their box. Returns null for the rest, which go by their box.
function hitShape(m, x, y, slop, W) {
  if (m.t === 'pen') return strokeHit(m.pts, x, y, m.w * (hasPress(m.pts) ? PRESS_MAX : 1) / 2 + slop);
  if (m.pts) return strokeHit(m.pts, x, y, m.sw / 2 + slop);
  if (m.rects) return m.rects.some(r => inRect(r, x, y, slop));
  if (m.t === 'text' && !(selected && selected.mark === m && !selected.fresh)) { const L = textLayout(m, W); return inRect({ x: m.x + L.ix, y: m.y, w: Math.max(L.ink, 30), h: L.h }, x, y, slop); }   // the words, not the empty part of a wide box
  return null;
}

/* ---------------- ink: every point of a fast stroke, without the jaggies ---------------- */
// Two steps, tried against simulated mouse and trackpad input: this is about 70% smoother than before on slow writing, and small loops stay round.
// First a short string pulls the line along, so the pixel steps of a mouse and small shake never get through. It works the same at any speed.
// Then a One Euro filter: a slow hand gets heavy smoothing, a fast hand almost none, so the line keeps up. All in screen pixels and seconds.
const INK_STRING = 0.8, INK_SLOW_HZ = 6, INK_SPEED = 0.08, INK_DRIFT_HZ = 12;
function inkFilter() {
  let sx, sy, x0, y0, t0, vx = 0, vy = 0;
  const pull = (hz, dt) => { const r = 2 * Math.PI * hz * dt; return r / (r + 1); };
  return (x, y, t) => {
    if (x0 == null) { sx = x0 = x; sy = y0 = y; t0 = t; return [x, y]; }
    const d = Math.hypot(x - sx, y - sy);
    if (d > INK_STRING) { sx += (x - sx) * (d - INK_STRING) / d; sy += (y - sy) * (d - INK_STRING) / d; }
    const dt = clamp((t - t0) / 1000, 0.001, 0.05), av = pull(INK_DRIFT_HZ, dt);
    vx += av * ((sx - x0) / dt - vx); vy += av * ((sy - y0) / dt - vy);
    const a = pull(INK_SLOW_HZ + INK_SPEED * Math.hypot(vx, vy), dt);
    x0 += a * (sx - x0); y0 += a * (sy - y0); t0 = t;
    return [x0, y0];
  };
}
// Fewer points for the same line, so a page of handwriting doesn't fill the browser's storage. tol is how far the line may shift,
// and gap is the longest piece between points: the curve rounds a corner by about as much as the pieces beside it are long.
function thinStroke(p, tol, gap) {
  if (p.length < 3) return p;
  const out = [p[0]];
  let a = 0;
  for (let i = 1; i < p.length - 1; i++) {
    let ok = Math.hypot(p[i + 1][0] - p[a][0], p[i + 1][1] - p[a][1]) <= gap;
    for (let j = a + 1; ok && j <= i; j++) ok = distToSeg(p[j][0], p[j][1], p[a], p[i + 1]) <= tol;
    if (!ok) { out.push(p[i]); a = i; }
  }
  out.push(p[p.length - 1]);
  return out;
}
const inkBegin = (m, x, y, e, s) => { const f = inkFilter(); f(x * s, y * s, e.timeStamp); const pr = m.t === 'pen' && pressOn() ? pressOf(e) : null; if (pr != null) m.pts[0].push(pr); return { m, f, raw: null, press: pr != null, pr }; };
// One pointer move, which can stand for many points of a fast stroke. at turns an event into page points.
function inkMove(pg, g, e, at) {
  const p = g.m.pts, s = pg.s, n0 = p.length, was = g.raw, all = e.getCoalescedEvents ? e.getCoalescedEvents() : [], list = all.length ? all : [e];
  const step = Math.min(0.7, 1 / s);
  for (const q of list) {
    const [ax, ay] = at(q), x = clamp(ax, 0, pg.W), y = clamp(ay, 0, pg.H), [fx, fy] = g.f(x * s, y * s, q.timeStamp);
    g.raw = [r1(x), r1(y)];
    if (g.press) { const pr = pressOf(q); if (pr != null) g.pr = pr; g.raw.push(g.pr); }
    if (e.shiftKey) continue;
    const last = p[p.length - 1];
    if (Math.hypot(fx / s - last[0], fy / s - last[1]) > step) p.push(g.press ? [r1(fx / s), r1(fy / s), g.pr] : [r1(fx / s), r1(fy / s)]);
  }
  if (e.shiftKey) {   // Shift: a straight line, level or upright when it's close
    const pt = g.raw, dx = Math.abs(pt[0] - p[0][0]), dy = Math.abs(pt[1] - p[0][1]);
    if (dy < dx * 0.15) pt[1] = p[0][1]; else if (dx < dy * 0.15) pt[0] = p[0][0];
    g.m.pts = [p[0], pt]; g.raw = null; g.straight = true;
    draw(pg, [g.m]);
    return;
  }
  if (g.straight) { g.straight = false; draw(pg, [g.m]); return; }   // Shift let go: the straight line just drawn goes away
  // Only the end of the stroke changes, so only that part of the page is drawn again.
  const pad = (g.m.t === 'pen' ? g.m.w * (g.press ? PRESS_MAX : 1) : g.m.sw) / 2 + 2, near = p.slice(Math.max(0, n0 - 3)).concat(was ? [was] : [], g.raw ? [g.raw] : []);
  const xs = near.map(q => q[0]), ys = near.map(q => q[1]), x1 = Math.min(...xs) - pad, y1 = Math.min(...ys) - pad;
  // The line runs on to the pointer, so it never seems to lag behind the hand.
  if (g.raw) p.push(g.raw);
  draw(pg, [g.m], { x: x1, y: y1, w: Math.max(...xs) + pad - x1, h: Math.max(...ys) + pad - y1 });
  if (g.raw) p.pop();
}
function inkEnd(pg, g) {
  const p = g.m.pts;
  if (g.raw && !g.straight) { const l = p[p.length - 1]; if (l[0] !== g.raw[0] || l[1] !== g.raw[1]) p.push(g.raw); }   // ends where she let go
  g.m.pts = thinStroke(p, Math.min(0.12, 0.4 / pg.s), 6);
  if (g.press) {
    // A press that never changed is a pencil that can't tell: the line is kept as an even one. Otherwise the press is evened out a little, so the width doesn't step.
    const q = g.m.pts, v = q.map(a => a[2] == null ? 0.5 : a[2]);
    if (Math.max(...v) - Math.min(...v) < 0.06) g.m.pts = q.map(a => [a[0], a[1]]);
    else g.m.pts = q.map((a, i) => [a[0], a[1], Math.round((v[Math.max(0, i - 1)] + v[i] * 2 + v[Math.min(v.length - 1, i + 1)]) / 4 * 100) / 100]);
  }
}

/* ---------------- the page's typed lines, for the highlighter ---------------- */
// Lines come from the PDF's own text, in the turned page's points. Sideways text can't be dragged along, so it doesn't count.
function loadLines(pg) {
  const rot = rotOf(pg.file, pg.idx);
  if (pg.tlRot === rot) return;
  pg.tlRot = rot; pg.tl = null;
  const vp = vpRot(pg.file, pg.idx, pg.page, 1);
  pg.page.getTextContent().then(tc => { if (pg.tlRot === rot) pg.tl = groupLines(textItems(tc, vp)); }, () => { if (pg.tlRot === rot) pg.tl = []; });
}
function textItems(tc, vp) {
  const out = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim() || !(it.width > 0)) continue;
    const t = pdfjsLib.Util.transform(vp.transform, it.transform), fh = Math.hypot(t[2], t[3]);
    if (fh < 3 || t[0] <= 0 || Math.abs(t[1]) > t[0] * 0.2) continue;
    out.push({ str: it.str, x: t[4], y: t[5], w: it.width * vp.scale, fh, font: (tc.styles && tc.styles[it.fontName] && tc.styles[it.fontName].fontFamily) || 'sans-serif' });
  }
  return out;
}
// Where each word of a piece of text starts and ends. The PDF only gives the whole piece's width, so a like font shares it out.
const HL_WORD_RX = /[⺀-鿿豈-﫿＀-￯]|[^\s⺀-鿿豈-﫿＀-￯]+/g;
function itemWords(it) {
  measureCtx.font = '20px ' + it.font;
  const k = it.w / (measureCtx.measureText(it.str).width || 1), out = [];
  for (const w of it.str.matchAll(HL_WORD_RX)) out.push({ x0: it.x + measureCtx.measureText(it.str.slice(0, w.index)).width * k, x1: it.x + measureCtx.measureText(it.str.slice(0, w.index + w[0].length)).width * k, one: w[0].length === 1 && w[0].charCodeAt(0) >= 0x2E80 });
  return out;
}
// Pieces on one baseline make a row. A wide gap splits a row, so columns and table cells stay apart. Reading order: down the page, then across.
function groupLines(items) {
  const rows = [];
  for (const it of items.slice().sort((a, b) => a.y - b.y)) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(it.y - r.y) < 0.4 * Math.min(it.fh, r.fh)) { r.its.push(it); r.fh = Math.max(r.fh, it.fh); } else rows.push({ y: it.y, fh: it.fh, its: [it] });
  }
  const segs = [];
  for (const r of rows) {
    const words = r.its.flatMap(itemWords).sort((a, b) => a.x0 - b.x0), joined = [];
    for (const w of words) {   // a word can be split into several pieces; side by side, they are one word
      const l = joined[joined.length - 1];
      if (l && !l.one && !w.one && w.x0 - l.x1 < 0.12 * r.fh) l.x1 = Math.max(l.x1, w.x1); else joined.push({ ...w });
    }
    let s = null;
    for (const w of joined) {
      if (!s || w.x0 - s.x1 > Math.max(2.5 * r.fh, 24)) { s = { x0: w.x0, x1: w.x1, top: r.y - 0.82 * r.fh, bot: r.y + 0.24 * r.fh, fh: r.fh, words: [] }; segs.push(s); }
      s.x1 = Math.max(s.x1, w.x1); s.words.push([w.x0, w.x1]);
    }
  }
  return segs;
}
const segFar = (s, x, y) => [y < s.top ? s.top - y : y > s.bot ? y - s.bot : 0, x < s.x0 ? s.x0 - x : x > s.x1 ? x - s.x1 : 0];
// The line under the pointer: close to it going down the page, and a loose fit across, since a line can end anywhere.
// While dragging (keep is set), how far past a line's end the pointer has gone only counts so much: level with a short line, it stays on that line.
function nearestSeg(segs, x, y, keep) {
  let best = -1, bd = 1e9;
  segs.forEach((s, i) => { const [dy, dx] = segFar(s, x, y), across = keep == null ? dx * 0.2 : Math.min(dx * 0.2, s.fh * 0.35), d = dy + across - (i === keep ? s.fh * 0.3 : 0); if (d < bd) { bd = d; best = i; } });   // a wobbly drag stays on its line
  return best;
}
// Where a highlight starts decides what it does: on or beside a typed line it snaps, anywhere else it's freehand.
function lineAt(pg, x, y) {
  if (hlMode === 'free' || !pg.tl || !pg.tl.length) return -1;
  const i = nearestSeg(pg.tl, x, y);
  if (i < 0) return -1;
  const [dy, dx] = segFar(pg.tl[i], x, y);
  return dy <= pg.tl[i].fh * 0.75 && dx <= 24 ? i : -1;
}
const wordAt = (s, x) => { let b = s.words[0], bd = 1e9; for (const w of s.words) { const d = x < w[0] ? w[0] - x : x > w[1] ? x - w[1] : 0; if (d < bd) { bd = d; b = w; } } return b; };
// The boxes from one spot to another, like selecting text: from the first word to the end of its line, whole lines between, then on to the last word.
function snapRects(segs, a, ax, b, bx) {
  if (b < a) { [a, ax, b, bx] = [b, bx, a, ax]; }
  const L = Math.min(segs[a].x0, segs[b].x0), R = Math.max(segs[a].x1, segs[b].x1), out = [];
  for (let i = a; i <= b; i++) {
    const s = segs[i];
    if (i !== a && i !== b && (s.x1 < L || s.x0 > R)) continue;   // another column
    let x0 = i === a ? wordAt(s, ax)[0] : s.x0, x1 = i === b ? wordAt(s, bx)[1] : s.x1;
    if (a === b) { const u = wordAt(s, Math.min(ax, bx)), v = wordAt(s, Math.max(ax, bx)); x0 = u[0]; x1 = v[1]; }
    out.push({ x: r1(x0 - 1), y: r1(s.top), w: r1(x1 - x0 + 2), h: r1(s.bot - s.top) });
  }
  return out;
}
function setRects(m, rects) {
  Object.assign(m, rectBox(rects));
  if (rects.length > 1) m.rects = rects; else delete m.rects;
  return m;
}

/* ---------------- the highlighter ---------------- */
const HL_WIDTHS = { 8: 'S', 14: 'M', 22: 'L' };
let hlMode = store.get('gs.hlMode', 'auto'), hlW = store.get('gs.hlW', 14);   // 'auto' snaps to typed lines where there are any; 'free' never does
function hlBegin(pg, x, y, e) {
  const color = HL[hlColor];
  if (hlMode === 'box') return { boxHl: true, x0: x, y0: y, m: { t: 'hl', color, x: r1(x), y: r1(y), w: 0, h: 0 } };   // a box dragged over anything: scans, tables, odd layouts
  const a = lineAt(pg, x, y);
  if (a >= 0) return { snapHl: true, a, x0: x, y0: y, m: setRects({ t: 'hl', color }, snapRects(pg.tl, a, x, a, x)) };
  return { ...inkBegin({ t: 'hl', color, sw: hlW, pts: [[r1(x), r1(y)]], x, y, w: 0, h: 0 }, x, y, e, pg.s), x0: x, y0: y };
}
function hlMove(pg, g, e, at) {
  if (g.boxHl) {
    const [x, y] = at(e), x1 = clamp(x, 0, pg.W), y1 = clamp(y, 0, pg.H);
    Object.assign(g.m, { x: r1(Math.min(g.x0, x1)), y: r1(Math.min(g.y0, y1)), w: r1(Math.abs(x1 - g.x0)), h: r1(Math.abs(y1 - g.y0)) });
    draw(pg, [g.m]); return;
  }
  if (!g.snapHl) { inkMove(pg, g, e, at); return; }
  const [x, y] = at(e), b = nearestSeg(pg.tl, clamp(x, 0, pg.W), clamp(y, 0, pg.H), g.a);
  setRects(g.m, snapRects(pg.tl, g.a, g.x0, b, x));
  draw(pg, [g.m]);
}
function hlEnd(pg, g) {
  if (g.snapHl) return;
  if (g.boxHl) { if (g.m.w < 4 && g.m.h < 4) Object.assign(g.m, { x: r1(g.x0 - 30), y: r1(g.y0 - 7), w: 60, h: 14 }); else { g.m.w = Math.max(g.m.w, 4); g.m.h = Math.max(g.m.h, 4); } return; }   // a click: the usual strip
  const m = g.m;
  inkEnd(pg, g);
  if (m.pts.length < 2 || Math.max(...m.pts.map(q => Math.hypot(q[0] - g.x0, q[1] - g.y0))) < 3) {   // a click: one line-height strip, as it has always been
    delete m.pts; delete m.sw;
    Object.assign(m, { x: r1(g.x0 - 30), y: r1(g.y0 - 7), w: 60, h: 14 });
    return;
  }
  const xs = m.pts.map(q => q[0]), ys = m.pts.map(q => q[1]), x = r1(Math.min(...xs) - m.sw / 2), y = r1(Math.min(...ys) - m.sw / 2);
  Object.assign(m, { x, y, w: r1(Math.max(...xs) + m.sw / 2 - x), h: r1(Math.max(...ys) + m.sw / 2 - y) });
}
function setHlMode(mode, say) {
  hlMode = mode; store.set('gs.hlMode', mode); renderTools();
  if (say) toast(mode === 'box' ? 'Highlight: box. Drag over what you want highlighted.' : mode === 'free' ? 'Highlight: freehand' : 'Highlight: snaps to typed lines. Freehand where there are none.');
}
const nextHlMode = () => hlMode === 'box' ? 'auto' : hlMode === 'free' ? 'box' : 'free';   // H with the highlighter in hand: Snap, Free, Box, round again
const hlBar = () => '<span class="seg" style="margin-left:4px"><button data-hlm="auto" aria-pressed="' + (hlMode !== 'free') + '" title="Snaps to typed lines. Goes freehand on scans and handwriting. Press H again to switch.">Snap</button><button data-hlm="free" aria-pressed="' + (hlMode === 'free') + '" title="Always draw it by hand. Hold Shift for a straight line. Press H again to switch." aria-label="Freehand">Free</button><button data-hlm="box" aria-pressed="' + (hlMode === 'box') + '" title="Drag a box over anything to highlight it. Good for scans and odd layouts. Press H again to switch.">Box</button></span>' +
  (hlMode === 'box' ? '' : '<span class="seg" style="margin-left:4px"><button data-hlw title="How wide a freehand highlight is. Click to change.">' + (HL_WIDTHS[hlW] || 'M') + '</button></span>');
function hlBarClick(e) {
  const m = e.target.closest('[data-hlm]'); if (m) { setHlMode(m.dataset.hlm); return true; }
  if (e.target.closest('[data-hlw]')) { hlW = hlW === 14 ? 22 : hlW === 22 ? 8 : 14; store.set('gs.hlW', hlW); renderTools(); return true; }
  return false;
}
// A comment dragged over typed words highlights those words; anywhere else it's the drag box, as before.
function noteHlBegin(pg, g) {
  const a = lineAt(pg, g.x0, g.y0);
  if (a >= 0) { g.snapA = a; g.m = setRects({ t: 'hl', color: HL[hlColor] }, snapRects(pg.tl, a, g.x0, a, g.x0)); }
}
function noteHlMove(pg, g, x, y) {
  setRects(g.m, snapRects(pg.tl, g.snapA, g.x0, nearestSeg(pg.tl, x, y, g.snapA), x));
}
// The line to the margin leaves from just under the words, so it doesn't read as crossing them out.
function noteFromSnap(g, color) {
  const rects = g.m.rects || [{ x: g.m.x, y: g.m.y, w: g.m.w, h: g.m.h }], last = rects[rects.length - 1];
  const m = { t: 'note', color, ax: r1(last.x + last.w), ay: r1(last.y + last.h), hl: rectBox(rects), hc: g.m.color, text: '' };
  if (rects.length > 1) m.rects = rects;
  return m;
}

/* ---------------- text boxes: handles, and less re-selecting ---------------- */
// A new box is a sensible width, or whatever's left of the page near the right edge.
const newTextW = (pg, x) => r1(Math.min(Math.max(200, pg.W * 0.4), pg.W - x - 6));
const textGrips = (m, W) => { const bb = bboxOf(m, W); return { l: bb.x - 3, r: bb.x + bb.w + 3, top: bb.y, bottom: bb.y + bb.h }; };
function drawGrips(ctx, m, W, s) {   // the same size on screen at any zoom
  const h = textGrips(m, W), gw = 7 / s, gh = 22 / s, y = (h.top + h.bottom) / 2 - gh / 2;
  ctx.setLineDash([]); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1F6FB2'; ctx.lineWidth = 1.5 / s;
  for (const x of [h.l, h.r]) { ctx.beginPath(); ctx.roundRect(x - gw / 2, y, gw, gh, gw / 2); ctx.fill(); ctx.stroke(); }
}
// Which grip of the picked text box is at this spot: 'l', 'r' or nothing.
function gripAt(pg, x, y) {
  if (!selected || selected.page !== pg || selected.mark.t !== 'text') return '';
  const h = textGrips(selected.mark, pg.W), near = 8 / pg.s;
  if (y < h.top - near || y > h.bottom + near) return '';
  return Math.abs(x - h.r) < near ? 'r' : Math.abs(x - h.l) < near ? 'l' : '';
}
function gripBegin(pg, side) {
  const m = selected.mark, bb = bboxOf(m, pg.W);
  return { resize: m, moved: false, side, right: bb.x + bb.w };
}
function gripMove(pg, g, x) {
  const m = g.resize;
  delete m.bwFull;   // she's set the width herself
  if (g.side === 'l') { m.x = r1(clamp(x + 3, 0, g.right - 24)); m.bw = r1(g.right - m.x); }   // the grips sit 3 points outside the box
  else m.bw = r1(clamp(x - 3 - m.x, 24, pg.W - m.x - 6));
}
/* ---------------- resizing: a corner handle on a picked sticker, mark, check, circle or text box ---------------- */
// Drag the square at its bottom-right corner to make it bigger or smaller; + and − do the same from the keyboard.
const RESIZABLE = new Set(['stamp', 'check', 'text', 'oval']);
const canResize = m => !!m && RESIZABLE.has(m.t) && !m.ro;
function cornerPt(m, W) { const bb = bboxOf(m, W), o = m.t === 'text' ? 4 : 3; return [bb.x + bb.w + o, bb.y + bb.h + o]; }
function drawCorner(ctx, m, W, s) {   // the same size on screen at any zoom
  const [x, y] = cornerPt(m, W), h = 9 / s;
  ctx.setLineDash([]); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1F6FB2'; ctx.lineWidth = 1.5 / s;
  ctx.beginPath(); ctx.roundRect(x - h / 2, y - h / 2, h, h, 2 / s); ctx.fill(); ctx.stroke();
}
function cornerAt(pg, x, y) {
  if (!selected || selected.page !== pg || !canResize(selected.mark) || pg.editing === selected.mark) return null;
  const m = selected.mark, [cx, cy] = cornerPt(m, pg.W);
  if (Math.hypot(x - cx, y - cy) > 9 / pg.s) return null;
  const mid = [m.x, m.y];   // text grows from its top-left corner, stickers, marks and checks from their middle (circles use the drag itself)
  return { scale: m, moved: false, mid, d0: Math.max(4, Math.hypot(x - mid[0], y - mid[1])), size0: m.size || (m.t === 'check' ? 22 : 16), bw0: m.bw, x0: x, y0: y, w0: m.w, h0: m.h };
}
const SIZE_RANGE = m => m.t === 'text' ? [8, 40] : m.t === 'check' ? SIZE_LIMITS.check : SIZE_LIMITS[sizeKind(m.k)];
function setMarkSize(m, size, W, H, g) {
  const [a, b] = SIZE_RANGE(m), was = m.size;
  m.size = m.t === 'text' ? Math.round(clamp(size, a, b)) : r1(clamp(size, a, b));
  if (m.t === 'text') { const bw0 = g ? g.bw0 : m.bw, s0 = g ? g.size0 : was; if (bw0) { delete m.bwFull; m.bw = r1(clamp(bw0 * m.size / s0, 24, W - m.x - 6)); } keepOnPage(m, W, H); }
}
function cornerMove(pg, g, x, y) {
  const m = g.scale;
  if (m.t === 'oval') { m.w = r1(clamp(g.w0 + x - g.x0, 6, pg.W - m.x)); m.h = r1(clamp(g.h0 + y - g.y0, 6, pg.H - m.y)); return; }
  setMarkSize(m, g.size0 * Math.hypot(x - g.mid[0], y - g.mid[1]) / g.d0, pg.W, pg.H, g);
}
// The next one of its kind comes out this size too.
function rememberSize(m) {
  if (m.t === 'stamp') rememberStampSize(m);
  else if (m.t === 'text') { disp.tsize = m.size; store.set('gs.disp', disp); }
  else if (m.t === 'check') rememberSizeOf('$check', m.size);
}
// + and − on a picked mark: a step bigger or smaller.
function stepSize(dir) {
  if (!selected || !canResize(selected.mark)) return false;
  const pg = selected.page, m = selected.mark;
  snap(pg);
  if (m.t === 'oval') { const f = dir > 0 ? 1.15 : 1 / 1.15, cx = m.x + m.w / 2, cy = m.y + m.h / 2; m.w = r1(clamp(m.w * f, 6, pg.W)); m.h = r1(clamp(m.h * f, 6, pg.H)); m.x = r1(clamp(cx - m.w / 2, 0, pg.W - m.w)); m.y = r1(clamp(cy - m.h / 2, 0, pg.H - m.h)); }
  else if (m.t === 'text') setMarkSize(m, m.size + 2 * dir, pg.W, pg.H);
  else setMarkSize(m, m.size * (dir > 0 ? 1.15 : 1 / 1.15), pg.W, pg.H);
  rememberSize(m); changed(pg);
  return true;
}
// With any drawing tool, a click on a sticker, mark, check or circle line picks it up (Select, ready to move or resize),
// and a click on her own text box goes to the Text tool to type in it. Pen strokes and highlights never do this, so drawing over them works as before.
// Only a click: a stroke begun on one draws over it (src/app/paper.js bindPage), so this only says what the click would pick up. With the
// Check tool a check is picked up by its own strokes, so checks can sit close together.
function clickToPick(pg, x, y) {
  if (tool === 'select' || tool === 'erase') return null;
  const hit = hitMark(pg, x, y, 2);
  if (!hit || hit.ro) return null;
  if (hit.t === 'text') return tool === 'text' ? null : hit;
  if (hit.t === 'oval') {   // only its line: drawing inside a circle still draws
    const rx = hit.w / 2, ry = hit.h / 2, d = Math.hypot((x - hit.x - rx) / rx, (y - hit.y - ry) / ry);
    if (Math.abs(d - 1) * Math.min(rx, ry) > 4) return null;
  } else if (hit.t === 'check') {
    const s = hit.size || 22;
    if (tool === 'check' && !strokeHit([[hit.x - s * 0.4, hit.y], [hit.x - s * 0.1, hit.y + s * 0.3], [hit.x + s * 0.45, hit.y - s * 0.35]], x, y, s * 0.065 + 2)) return null;
  } else if (hit.t !== 'stamp') return null;
  return hit;
}
function pickToGrab(pg, hit, x, y, edit) {
  selected = { page: pg, mark: hit };
  redrawAll();
  return { move: hit, x, y, moved: false, edit };
}
const editMark = (pg, m) => { if (m.t === 'text') editText(pg, m); else if (m.t === 'note') openNote(pg, m); };
// What the pointer can do here, shown by its shape. Empty: leave it as the tool set it.
// The comment whose line is under the pointer. In the margin any tool can grab it; across the page only Select and Comment
// can, so the pen still writes over a line. Not right at the spot, where dragging moves the comment itself.
function noteLineAt(pg, x, y) {
  const tol = Math.max(3, 5 / (pg.s || 1)), W = pg.W;
  for (const b of pg.boxes || []) {
    if (b.n.ro) continue;
    if (x <= W + 4) {
      if ((tool === 'select' || tool === 'note') && x >= b.ax + 8 && Math.abs(y - b.ry) <= tol) return b.n;
      continue;
    }
    const x1 = W + 4, y1 = b.ry, x2 = b.x, y2 = b.y + Math.min(b.h / 2, 12), dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L)) : 0;
    if (Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= tol) return b.n;
  }
  return null;
}
// A quiz answer note under the pointer: its box in the margin, or the pill where its line starts.
function ansNoteAt(pg, x, y) {
  for (const b of pg.boxes || []) if (b.n.qza && !b.n.ro && (x >= b.x && x <= b.x + b.w && y >= b.y - 5 && y <= b.y + b.h)) return b.n;
  return ansPillAt(pg, x, y);
}
// The pill where an answer note's line starts can be dragged with any tool but the eraser, to point the note somewhere else.
function ansPillAt(pg, x, y) {
  const tol = Math.max(7, 9 / (pg.s || 1));
  for (const b of pg.boxes || []) if (b.n.qza && !b.n.ro && Math.abs(x - b.ax) <= tol + 4 && Math.abs(y - b.ay) <= tol) return b.n;
  return null;
}
function hoverCursor(pg, x, y) {
  const hot = ansNoteAt(pg, x, y);
  if ((pg.noteOn || null) !== hot) { pg.noteOn = hot; draw(pg); }   // its question's box and its line light up, to show which answer is whose
  if (tool !== 'erase' && !once && ansPillAt(pg, x, y)) return 'move';
  const ln = tool !== 'erase' && !once ? noteLineAt(pg, x, y) : null;
  if ((pg.lineOn || null) !== ln) { pg.lineOn = ln; draw(pg); }   // the line thickens under the pointer, to show it can be dragged
  if (ln && (tool !== 'note' || x > pg.W)) return 'ns-resize';   // with Comment, a click on the words it crosses comments on them
  if (tool !== 'erase' && cornerAt(pg, x, y)) return 'nwse-resize';
  const grip = gripAt(pg, x, y);
  if (tool === 'select') return grip ? 'ew-resize' : hitMark(pg, x, y, 4) ? (x > pg.W ? 'pointer' : 'move') : 'default';
  if (tool === 'text') { const h = hitMark(pg, x, y, 3); return grip ? 'ew-resize' : h && h.t === 'text' ? 'move' : h && x > pg.W ? 'pointer' : 'text'; }
  if (tool === 'note') { const h = hitMark(pg, x, y, 3); return h && h.t === 'note' ? (x > pg.W ? 'pointer' : 'move') : 'crosshair'; }
  if (tool === 'hl') return hlMode !== 'box' && lineAt(pg, x, y) >= 0 ? 'text' : 'crosshair';   // the text I-beam only where Snap really follows the words; Free and Box draw, so a crosshair
  return '';
}
// The Move grip on the bar above a box being typed in. fit lays the box out again.
function gripDrag(e, bar, pg, m, fit, ta) {
  const r = pg.canvas.getBoundingClientRect(), s = pg.s, ox = (e.clientX - r.left) / s - m.x, oy = (e.clientY - r.top) / s - m.y;
  bar.setPointerCapture(e.pointerId);
  const mv = ev => { m.x = r1((ev.clientX - r.left) / s - ox); m.y = r1((ev.clientY - r.top) / s - oy); keepOnPage(m, pg.W, pg.H); fit(); };
  const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); ta.focus(); };
  bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
Object.assign(window.__gs, { nextHlMode, stepSize, cornerAt, ui: () => ({ tool, picked: selected ? JSON.parse(JSON.stringify(selected.mark)) : null, editing: !!activeEditor }), inkFilter, thinStroke, groupLines, snapRects, strokePath, hlMode: () => hlMode, setHlMode, draw, bboxOf, hitMark, drawMarks, sharePage });
