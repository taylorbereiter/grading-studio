/* ---------------- drawing (shared by the screen and the export) ---------------- */
const FONT = 'Helvetica, Arial, "PingFang TC", "Microsoft JhengHei", sans-serif';
const measureCtx = document.createElement('canvas').getContext('2d');
const sideFor = W => Math.round(Math.max(200, W * 0.4));
// On screen the comment margin is narrower than in the exported file, so the student's page gets the width. Comments wrap to fit either.
const sideScreen = W => Math.round(Math.max(150, W * 0.25));
// Arabic, Hebrew and the like: a paragraph whose first letter is one of theirs runs from right to left.
const isRtl = s => { const c = /\p{L}/u.exec(s); return !!c && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(c[0]); };
// One line of words in a space w wide. Right-to-left words start at its right edge, with their full stop at the left.
function inkLine(ctx, s, x, y, w, rtl) {
  if (!rtl) return ctx.fillText(s, x, y);
  const was = ctx.textAlign; ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.fillText(s, x + w, y); ctx.direction = 'ltr'; ctx.textAlign = was;
}
// The lines' own .rtl says which of them belong to a right-to-left paragraph.
function wrapText(ctx, text, maxW) {
  const lines = []; lines.rtl = [];
  for (const para of String(text).split('\n')) {
    const at = lines.length, r = isRtl(para);
    if (!para.trim()) { lines.push(''); lines.rtl.push(false); continue; }
    let line = '';
    for (const tok of para.match(/\S+\s*|\s+/g) || []) {
      const t = line + tok;
      if (ctx.measureText(t.trimEnd()).width <= maxW) { line = t; continue; }
      if (line) { lines.push(line.trimEnd()); line = ''; }
      if (ctx.measureText(tok.trimEnd()).width <= maxW) { line = tok; continue; }
      for (const ch of tok) { if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ''; } line += ch; }
    }
    if (line.trim()) lines.push(line.trimEnd());
    for (let i = at; i < lines.length; i++) lines.rtl[i] = r;
  }
  return lines;
}
const rgb = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
function textLayout(m, W) {
  measureCtx.font = m.size + 'px ' + FONT;
  const room = Math.max(40, W - m.x - 6), maxW = m.bw ? Math.max(24, Math.min(m.bw, room)) : room;
  const lines = wrapText(measureCtx, m.text || '', maxW);
  const w = m.bw ? maxW : Math.max(10, ...lines.map(l => measureCtx.measureText(l).width));
  const ink = Math.max(10, ...lines.map(l => measureCtx.measureText(l).width)), rtl = lines.some(l => l) && lines.every((l, i) => !l || lines.rtl[i]);
  // ix: how far into the box the words start (right-to-left words keep to the right of a wide one); edW: how wide the box is while she types in it
  return { lines, w, h: Math.max(1, lines.length) * m.size * 1.25, maxW, ink, rtl, ix: rtl ? w - ink : 0, edW: rtl && !m.bw ? Math.min(maxW, w + 2) : maxW };
}
// Comment boxes in the right margin, each with a line to its spot (the look Taylor liked from Kami's flattened files).
// paged, for a file that goes back: the words never go under 8, and the comments that don't fit are in boxes.over, for a page of their
// own (feedback.js moreAddPages). On the screen they go down to 6, then the longest are cut short with … (a click opens the whole comment).
function layoutNotes(notes, W, H, side, paged) {
  let M = 10, pad = 7, gap = 8, foot = 0, over = []; const boxX = W + 12, boxW = side - 22;
  // ry is the height the line runs across the page at: its spot, unless she dragged the line up or down off the words (n.ly).
  const list = notes.map(n => ({ n, ax: n.ax, ay: n.ay, ry: noteRunY(n, H) })).sort((p, q) => p.ry - q.ry || p.ax - q.ax);
  let fs = 10, boxes = [];
  const run = () => {
    const lh = fs * 1.3;
    measureCtx.font = fs + 'px ' + FONT;
    boxes = list.map(o => { const lines = wrapText(measureCtx, o.n.text, boxW - pad * 2 - (o.n.qza ? 4 : 0)); return { ...o, lines, lh, h: Math.max(1, lines.length) * lh + pad * 2 }; });
    return stack();
  };
  const stack = () => {
    let y = M;
    for (const b of boxes) { b.y = Math.max(b.ry - 10, y); y = b.y + b.h + gap; }
    let bottom = H - M - foot;
    for (let i = boxes.length - 1; i >= 0; i--) { if (boxes[i].y + boxes[i].h > bottom) boxes[i].y = bottom - boxes[i].h; bottom = boxes[i].y - gap; }
    return !boxes.length || boxes[0].y >= M - 0.5;
  };
  const least = paged ? 8 : 6; let fits;
  while (!(fits = run()) && fs > least) fs -= 0.5;
  if (!fits && paged) {
    foot = 16;
    const keep = new Set(); let y = M;
    for (const b of boxes.slice().sort((p, q) => noteSort(p.n, q.n))) { if (y + b.h > H - M - foot) over.push(b.n); else { keep.add(b); y += b.h + gap; } }
    boxes = boxes.filter(b => keep.has(b)); stack();
  } else if (!fits) {
    const cut = n => { for (const b of boxes) { if (b.lines.length > n) { const r = b.lines.rtl; b.lines = b.lines.slice(0, n); b.lines.rtl = r; b.lines[n - 1] = b.lines[n - 1].slice(0, -1).trimEnd() + '…'; } b.h = Math.max(1, b.lines.length) * b.lh + pad * 2; } return stack(); };
    for (let n = Math.max(...boxes.map(b => b.lines.length)) - 1; n > 0 && !fits; n--) fits = cut(n);
    if (!fits) { pad = 2; gap = 2; fits = cut(1); }
    if (!fits) boxes.forEach((b, i) => { b.y = M + i * (H - 2 * M - b.h) / (boxes.length - 1); });   // more than a page can hold one line each: every one still shows its top edge
  }
  for (const b of boxes) { b.x = boxX; b.w = boxW; b.y = Math.max(b.y, M / 2); b.fs = fs; b.pad = pad; }
  boxes.over = over;
  return boxes;
}
// Down the page, then across: the order the comments are numbered in. A comment on words carries its number on them. When some of a
// page's comments go over to a page of their own (all), every one is numbered, so each can be found; a quiz answer has its label instead.
const noteSort = (p, q) => p.ay - q.ay || p.ax - q.ax;
const numbered = (notes, all) => notes.filter(n => all ? !n.qza : n.hl).sort(noteSort);
const noteRunY = (n, H) => n.ly == null ? n.ay : Math.max(0, Math.min(H, n.ly));
// The line from a comment's spot to its box: across the page at ry, then up or down to the box in the margin.
function noteLeader(ctx, b, W) {
  const midY = b.y + Math.min(b.h / 2, 12);
  ctx.beginPath(); ctx.moveTo(b.ax, b.ay);
  if (Math.abs(b.ry - b.ay) > 0.5) ctx.lineTo(Math.min(b.ax + 6, W), b.ry);
  ctx.lineTo(W + 4, b.ry); ctx.lineTo(b.x, midY); ctx.stroke();
}
function drawCheck(ctx, m) {
  const s = m.size || 22;
  ctx.save(); ctx.strokeStyle = CHECK_INK; ctx.lineWidth = s * 0.13; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(m.x - s * 0.4, m.y); ctx.lineTo(m.x - s * 0.1, m.y + s * 0.3); ctx.lineTo(m.x + s * 0.45, m.y - s * 0.35); ctx.stroke();
  ctx.restore();
}
const noteInk = n => { const [r, g, b] = rgb(n.color), dk = v => Math.round(v * 0.72); return 'rgb(' + dk(r) + ',' + dk(g) + ',' + dk(b) + ')'; };
// A comment's highlight is a lighter tint of the highlight color, so it reads as different from a plain highlight.
const noteTint = hex => { const c = rgb(hex).map(v => Math.round(v + (255 - v) * 0.45)); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); };
function numberBadge(ctx, cx, cy, n, col) {
  if (!n) return;
  const t = String(n), r = t.length > 1 ? 6 : 5.2;
  ctx.save(); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '700 ' + (t.length > 1 ? 6.5 : 7.5) + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(t, cx, cy + 0.3); ctx.restore();
}
// A quiz answer note's question name (Q3) in a gold pill: at the start of its line and on its box, so each answer plainly
// belongs to its question, on the screen and in the exported file.
// Its question's name: kept on the note, or, on a note made before that, found from the quiz.
const ansLab = n => !n.qza ? '' : n.qzl || (() => { const Q = typeof batch !== 'undefined' && batch && batch.quiz, q = Q && (Q.qs || []).find(x => x.id === n.qza); return q ? qzAnsLab(q) : ''; })();
function qzPill(ctx, cx, cy, t, col) {
  ctx.save(); ctx.font = '700 7px ' + FONT;
  const w = Math.max(11, ctx.measureText(t).width + 6), h = 10, x = cx - w / 2, y = cy - h / 2, r = h / 2;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(x - 1.2, y - 1.2, w + 2.4, h + 2.4, r + 1.2); ctx.fill();
  ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, cx, cy + 0.3);
  ctx.restore();
  return w;
}
function noteMarkings(ctx, n, num) {
  const rects = n.rects || [n.hl], col = noteInk(n);
  ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.lineCap = 'butt';
  for (const r of rects) { ctx.beginPath(); ctx.moveTo(r.x, r.y + r.h + 0.4); ctx.lineTo(r.x + r.w, r.y + r.h + 0.4); ctx.stroke(); }
  ctx.restore();
  const last = rects[rects.length - 1];
  numberBadge(ctx, last.x + last.w + 1, last.y - 1, num, col);
}
// ctx is in PDF points (page at 0,0, margin to the right of W). Returns the comment boxes for hit testing.
function drawMarks(ctx, marks, W, H, side, screen, paged) {
  const notes = marks.filter(m => m.t === 'note');
  if (side) {
    ctx.fillStyle = '#F6F7F9'; ctx.fillRect(W, 0, side, H);
    ctx.strokeStyle = '#E1E4EA'; ctx.lineWidth = 0.75; ctx.beginPath(); ctx.moveTo(W + 0.4, 0); ctx.lineTo(W + 0.4, H); ctx.stroke();
    if (screen && !notes.length) {
      ctx.fillStyle = '#A3A9B6'; ctx.font = '9px ' + FONT; ctx.textAlign = 'center';
      ctx.fillText('Comments appear here', W + side / 2, 22); ctx.textAlign = 'left';
    }
  }
  // highlights under everything, multiplied so the writing stays dark. Where they overlap, the newest one wins (hlLayer).
  drawHls(ctx, marks.filter(m => m.t === 'hl' || (m.t === 'note' && m.hl)).map(m => m.t === 'hl' ? m : { color: noteTint(m.hc || HL.yellow), ...m.hl, rects: m.rects }));
  for (const m of marks) {
    if (m.t === 'pen') {
      ctx.save(); ctx.strokeStyle = m.color; ctx.lineWidth = m.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (hasPress(m.pts)) strokeWide(ctx, m.pts, m.w);
      else { strokePath(ctx, m.pts); ctx.stroke(); }
      ctx.restore();
    } else if (m.t === 'text' && !(screen && screen.editing === m)) {
      const L = textLayout(m, W);
      ctx.fillStyle = m.color; ctx.font = m.size + 'px ' + FONT; ctx.textBaseline = 'top';
      L.lines.forEach((ln, i) => inkLine(ctx, ln, m.x, m.y + i * m.size * 1.25 + m.size * 0.1, L.w, L.lines.rtl[i]));
      ctx.textBaseline = 'alphabetic';
    } else if (m.t === 'check') drawCheck(ctx, m);
    else if (m.t === 'stamp') drawStamp(ctx, m);
    else if (m.t === 'oval') {
      ctx.save(); ctx.strokeStyle = m.color; ctx.lineWidth = m.sw || 1.6;
      ctx.beginPath(); ctx.ellipse(m.x + m.w / 2, m.y + m.h / 2, Math.max(1, m.w / 2), Math.max(1, m.h / 2), 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  }
  // A comment's words: a lighter tint, a line under them in the comment's color, and its number, the same as on its card.
  let boxes = side && notes.length ? layoutNotes(notes, W, H, side, paged) : [];
  const over = boxes.over || [], order = side ? numbered(notes, over.length) : [];
  for (const n of notes) if (n.hl) noteMarkings(ctx, n, order.indexOf(n) + 1);
  if (side && notes.length) {
    for (const b of boxes) {
      const [r, g, bl] = rgb(b.n.color), dk = v => Math.round(v * 0.72), col = 'rgb(' + dk(r) + ',' + dk(g) + ',' + dk(bl) + ')';
      const qa = ansLab(b.n), hot = qa && screen && screen.hot === b.n;
      if (hot && b.n.qzr) {   // the pointer is on this answer: its question's box shows, outlined in gold
        const [x, y, w, h] = b.n.qzr;
        ctx.save(); ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + bl + ',0.10)'; ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.setLineDash([4, 2]); ctx.strokeRect(x, y, w, h); ctx.restore();
      }
      ctx.strokeStyle = col; ctx.lineWidth = screen && screen.line === b.n ? 1.4 : hot ? 1.8 : qa ? 1.1 : 0.7;
      noteLeader(ctx, b, W);
      if (!qa && over.length && !b.n.hl) numberBadge(ctx, b.ax, b.ay, order.indexOf(b.n) + 1, col);
      else if (!qa) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(b.ax, b.ay, 2.2, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#fff'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + bl + ',0.14)'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = col; ctx.lineWidth = 0.9; ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = col; ctx.fillRect(b.x, b.y, 2.5, b.h);
      ctx.fillStyle = '#1B1F27'; ctx.font = b.fs + 'px ' + FONT;
      b.lines.forEach((ln, i) => {
        const x = b.x + b.pad, y = b.y + b.pad + b.fs * 0.95 + i * b.lh, k = i ? -1 : ln.indexOf(':');
        if (!b.n.qza || k < 1) return inkLine(ctx, ln, x, y, b.w - b.pad * 2, b.lines.rtl[i]);
        // a quiz answer note: its label (Answer:) in bold gold, the answer after it in the usual dark text
        ctx.fillStyle = col; ctx.font = '700 ' + b.fs + 'px ' + FONT; ctx.fillText(ln.slice(0, k + 1), x, y);
        const w = ctx.measureText(ln.slice(0, k + 1)).width;
        ctx.fillStyle = '#1B1F27'; ctx.font = b.fs + 'px ' + FONT; ctx.fillText(ln.slice(k + 1), x + w, y);
      });
      if (b.n.hl || over.length) numberBadge(ctx, b.x + 1.25, b.y, order.indexOf(b.n) + 1, col);
      if (hot) { ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.strokeRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2); ctx.restore(); }
    }
    // those with no room here: each has its number (or a quiz answer its label) at its spot, and the margin says where the words are
    for (const n of over) { if (ansLab(n)) qzPill(ctx, n.ax, n.ay, ansLab(n), noteInk(n)); else if (!n.hl) numberBadge(ctx, n.ax, n.ay, order.indexOf(n) + 1, noteInk(n)); }
    if (over.length) {
      const say = tr('More comments on the next page.');
      ctx.font = '700 8.5px ' + FONT; ctx.fillStyle = '#3F444C'; ctx.fillText(say, W + 12, H - 9, side - 22);
    }
    // the pills last, over every line, so none is hidden where lines cross
    for (const b of boxes) {
      const lab = ansLab(b.n); if (!lab) continue;
      const col = noteInk(b.n);
      qzPill(ctx, b.ax, b.ay, lab, col);
      ctx.save(); ctx.font = '700 7px ' + FONT; const w = Math.max(11, ctx.measureText(lab).width + 6); ctx.restore();
      qzPill(ctx, b.x + b.w - w / 2 - 3, b.y, lab, col);
    }
  }
  if (screen && screen.sel) {
    const bb = bboxOf(screen.sel, W);
    if (bb) {
      ctx.save(); ctx.strokeStyle = '#1F6FB2'; ctx.setLineDash([3, 2]); ctx.lineWidth = 0.8; ctx.strokeRect(bb.x - 3, bb.y - 3, bb.w + 6, bb.h + 6);
      if (screen.sel.t === 'text') drawGrips(ctx, screen.sel, W, screen.s || 1);   // drag these edges to set where the text wraps
      if (canResize(screen.sel)) drawCorner(ctx, screen.sel, W, screen.s || 1);   // and this corner to make it bigger or smaller
      ctx.restore();
    }
  }
  return boxes;
}
function bboxOf(m, W) {
  if (m.t === 'pen') {
    let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
    for (const [x, y] of m.pts) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); }
    const w = m.w * (hasPress(m.pts) ? PRESS_MAX : 1);
    return { x: x1 - w / 2, y: y1 - w / 2, w: x2 - x1 + w, h: y2 - y1 + w };
  }
  if (m.t === 'hl' || m.t === 'oval') return { x: m.x, y: m.y, w: m.w, h: m.h };
  if (m.t === 'text') { const L = textLayout(m, W); return { x: m.x, y: m.y, w: L.w, h: L.h }; }
  if (m.t === 'check') { const s = m.size || 22; return { x: m.x - s * 0.45, y: m.y - s * 0.4, w: s * 0.95, h: s * 0.75 }; }
  if (m.t === 'stamp') return stampBox(m);
  if (m.t === 'note') return m.hl ? { ...m.hl } : { x: m.ax - 5, y: m.ay - 5, w: 10, h: 10 };
  return null;
}
// A text box never runs off the page: it stays inside on the right, keeping its width if it has one, and moves up from the bottom edge.
// One line of words only needs room for the words: near the edge the empty part of its box gives way, and m.bwFull remembers the width to go back to.
function keepOnPage(m, W, H) {
  if (m.bw) {
    const want = m.bwFull || m.bw, one = textLayout({ ...m, x: 0, bw: want }, 1e6), need = one.lines.length === 1 ? Math.min(m.bw, Math.ceil(one.ink) + 1) : m.bw;
    m.x = r1(clamp(m.x, 0, Math.max(0, W - need - 6)));
    m.bw = r1(Math.min(want, W - m.x - 6));
    if (m.bw < want) m.bwFull = want; else delete m.bwFull;
  } else { delete m.bwFull; m.x = r1(clamp(m.x, 0, W - 30)); }
  m.y = r1(clamp(m.y, 0, Math.max(0, H - textLayout(m, W).h - 2)));
}
function distToSeg(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  let t = L ? ((px - a[0]) * dx + (py - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}
function hitMark(pg, x, y, slop) {
  const marks = marksMine(pg.marks(), pg.file, batch.students[cur]);
  for (const b of pg.boxes || []) if (!b.n.ro && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.n;
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    const shape = hitShape(m, x, y, slop, pg.W);
    if (shape) return m;
    if (shape === null) {
      const bb = bboxOf(m, pg.W);
      if (bb && x >= bb.x - slop && x <= bb.x + bb.w + slop && y >= bb.y - slop && y <= bb.y + bb.h + slop) return m;
    }
  }
  return null;
}

