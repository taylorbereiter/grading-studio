// Clickable links inside student PDFs: extracts both PDF Link annotations and plain-text http(s) URLs from each rendered page,
// overlays accessible links directly on the PDF (clickable in Select mode or with Ctrl/Cmd in any tool, without getting in the way
// of marks), and shows a compact link strip above any PDF that contains links — with one-click inline playback for YouTube/video links.
import { h, Fragment } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import { Button, Icon, IconButton, Segmented, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { state, use } from '../../engines/gcore.js';
import * as D from '../../engines/gdraw.js';
import * as K from '../../engines/gmark.js';
import * as V from '../../engines/gmedia.js';
import { prefs } from '../../students/prefs.js';
import { copyText } from '../../services/clipboard.js';
import { PARTS } from '../router.js';
import { setPaperCache, buildEntry, fitScale, bmpKey } from './paper.js';
import { frameTicks, frameTicking, frameMedia } from './frame.js';
import './lines.js';
import './setup-lines.js';

// LRU cache of parsed student papers & rendered bitmaps, plugged into paper.js once this lazy part loads.
const MAX_CACHE = 8, cache = new Map();
let cacheBatch = null;
const fileSig = st => st.files.map(f => f.path + ':' + (f.data ? f.data.length : 0) + ':' + (f.edited || 0) + ':' + JSON.stringify(f.rot || 0) + ':' + JSON.stringify(f.skew || 0)).join('|') + JSON.stringify([st.layout, st.forder, st.inc]);
function dropEntry(st) {
  const e = cache.get(st); if (!e) return;
  cache.delete(st);
  for (const pg of e.pages || []) if (pg._task) { try { pg._task.cancel(); } catch {} pg._task = null; }
  for (const d of e.docs || []) try { d.destroy(); } catch {}
}
function syncBatch() {
  const b = state().batch;
  if (b !== cacheBatch) { for (const k of [...cache.keys()]) dropEntry(k); cacheBatch = b; }
}
function evict(keep) {
  if (cache.size <= MAX_CACHE) return;
  const cur = state().batch && state().batch.students[state().cur];
  const old = [...cache.entries()].filter(([k]) => k !== keep && k !== cur).sort((a, b) => a[1].t - b[1].t);
  while (cache.size > MAX_CACHE && old.length) dropEntry(old.shift()[0]);
}
async function changedBy(st, before) {
  let any = false;
  for (const f of st.files.filter(D.viewable)) try { if (await before(f)) any = true; } catch (e) { console.error(e); }
  return any;
}
function activate(e) {
  for (const pg of e.pages) {
    if (!pg.canvas || !pg.canvas.isConnected) { pg.bound = false; pg.canvas = pg.wrapEl = pg.wrap = null; }
    pg.extra = (pg.file.kami && pg.file.kami[pg.idx] && pg.file.kami[pg.idx].notes) || [];
    const vp = D.vpRot(pg.file, pg.idx, pg.page, 1);
    pg.W = vp.width; pg.H = vp.height; pg.side = D.sideScreen(vp.width);
  }
  use({ docs: e.docs, docMap: e.docMap, pages: e.pages, selected: null });
}
setPaperCache({
  peek(st) {
    syncBatch();
    const e = st && cache.get(st);
    if (!e || e.sig !== fileSig(st)) return null;
    e.t = Date.now();
    return e;
  },
  async open(st, live, before, { fresh = false } = {}, build) {
    syncBatch();
    if (fresh) dropEntry(st);
    const sig = fileSig(st), hit = !fresh && cache.get(st);
    // a paper read ahead (prefetchNext) or opened before is kept, but what has to happen as a paper opens still does: marks from other
    // apps made hers (gs.impAuto). When that changed it, its pages are read again, without the marks the other app drew.
    // (shown at once, as before: its pages are drawn only while they are the ones open)
    if (hit && hit.sig === sig) { hit.t = Date.now(); activate(hit); if (!before || !await changedBy(st, before)) return hit; if (!live()) return null; }
    if (hit) dropEntry(st);
    // Adopt the already-open student entry into cache if one was opened before this part loaded
    const s = state(), prevSt = s.batch && s.pages && s.pages[0] && s.batch.students.find(x => x.files.includes(s.pages[0].file));
    if (prevSt && prevSt !== st && !cache.has(prevSt) && s.docs && s.docs.length) {
      cache.set(prevSt, { docs: s.docs, docMap: s.docMap, pages: s.pages, cards: [], sig: '' , t: Date.now() - 1 });
    }
    use({ docs: [], docMap: new Map(), pages: [], selected: null });
    const e = await build(st, live, before);
    if (!e || !live()) return null;
    e.sig = sig; e.t = Date.now();
    cache.set(st, e); evict(st); activate(e);
    return e;
  },
});

// Toggles .link-mod on .mk-paper while Ctrl/Cmd is held so PDF links are clickable even in Pen/Highlighter mode.
export function watchMod(el) {
  const set = on => el.classList.toggle('link-mod', !!on);
  const kd = e => { if (e.key === 'Control' || e.key === 'Meta') set(true); };
  const ku = e => { if (e.key === 'Control' || e.key === 'Meta') set(false); };
  const bl = () => set(false);
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', bl);
  return () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', bl); };
}

// Quietly prefetches and pre-renders an adjacent student's first page into the LRU cache.
let preSeq = 0;
export function prefetchSoon(batch, cur, got, size, zoom, order) {
  if (!got || !size[0] || !order || !order.length) return;
  const pos = order.indexOf(cur), nextIdx = pos >= 0 ? order[pos + 1] : cur + 1;
  const st = nextIdx != null ? batch.students[nextIdx] : null;
  if (!st || st === batch.students[cur]) return;
  const tm = setTimeout(() => prefetchNext(st, size[0], size[1], zoom), 40);
  return () => clearTimeout(tm);
}
export async function prefetchNext(st, room, tall, zoom) {
  syncBatch();
  const b0 = state().batch, pdfjs = state().pdfjsLib;
  if (!b0 || !pdfjs || !st || !room || !st.files.some(D.viewable)) return;
  const my = ++preSeq, alive = () => my === preSeq && state().batch === b0;
  try {
    let entry = cache.get(st);
    const sig = fileSig(st);
    if (!entry || entry.sig !== sig) {
      if (entry) dropEntry(st);
      entry = await buildEntry(st, alive, null);
      if (!entry || !alive()) return;
      entry.sig = sig; entry.t = Date.now();
      cache.set(st, entry);
      evict(st);
    }
    const pg = entry.pages[0];
    if (!pg || !alive()) return;
    const dpr = window.devicePixelRatio || 1, s = fitScale(pg, room, tall, (state().disp || {}).fit, zoom), wantKey = bmpKey(pg, s, dpr);
    if (pg.bmp && pg._bk === wantKey) return;
    if (D.anonOn() && !pg.covers) {
      try { const CV = await PARTS.covers(); if (!alive()) return; pg.covers = await CV.pageCovers(pg); } catch { pg.covers = []; }
    }
    if (!alive()) return;
    const vp = D.vpRot(pg.file, pg.idx, pg.page, s * dpr);
    const bmp = document.createElement('canvas');
    bmp.width = Math.ceil(vp.width); bmp.height = Math.ceil(vp.height);
    const bctx = bmp.getContext('2d'); bctx.fillStyle = '#fff'; bctx.fillRect(0, 0, bmp.width, bmp.height);
    const task = pg._task = pg.page.render({ canvasContext: bctx, viewport: vp, transform: D.skewXf(pg.file, pg.idx, vp), annotationMode: pdfjs.AnnotationMode.ENABLE });
    try { await task.promise; } catch { return; }
    finally { if (pg._task === task) pg._task = null; }
    if (!alive()) return;
    pg.bmp = bmp; pg._bk = wantKey;
    D.loadLines(pg);
  } catch {}
}

const RATES = [1, 1.25, 1.5, 2];
const subs = new Set();
const notify = () => subs.forEach(f => f());
export const onLinks = f => { subs.add(f); return () => subs.delete(f); };

// Strict http(s) URL sanitizer: strips stray trailing punctuation while keeping balanced parentheses (e.g. Wikipedia URLs).
const URL_RX = /\b(?:https?:\/\/|www\.|(?:m\.)?youtube\.com\/|youtu\.be\/)[^\s<>"'`\u2018\u2019\u201C\u201D]+/gi;
function trimUrl(raw) {
  let s = String(raw || '').trim();
  while (s.length) {
    const c = s[s.length - 1];
    if (/[.,;:!?'"\u2019\u201D>]/.test(c)) { s = s.slice(0, -1); continue; }
    if (c === ')' && (s.match(/\(/g) || []).length < (s.match(/\)/g) || []).length) { s = s.slice(0, -1); continue; }
    if (c === ']' && (s.match(/\[/g) || []).length < (s.match(/\]/g) || []).length) { s = s.slice(0, -1); continue; }
    if (c === '}' && (s.match(/\{/g) || []).length < (s.match(/\}/g) || []).length) { s = s.slice(0, -1); continue; }
    break;
  }
  return s;
}
export function safeUrl(raw) {
  let s = trimUrl(raw);
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) {
    if (/^(?:www\.|(?:m\.)?youtube\.com\/|youtu\.be\/)/i.test(s)) s = 'https://' + s;
    else return '';
  }
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname || !u.hostname.includes('.')) return '';
    return u.href;
  } catch { return ''; }
}
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const shortLabel = url => {
  try {
    const u = new URL(url), host = u.hostname.replace(/^www\./, '');
    if (/^(?:m\.)?youtube\.com$/i.test(host) || /^youtu\.be$/i.test(host)) return 'YouTube';
    const path = (u.pathname === '/' ? '' : u.pathname) + (u.search ? u.search.slice(0, 18) : '');
    const s = host + path;
    return s.length > 36 ? s.slice(0, 35) + '…' : s;
  } catch { return url; }
};
const overlap = (a, b) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const area = x * y, minA = Math.min(a.w * a.h, b.w * b.h);
  return minA > 0 ? area / minA : 0;
};
const clampBox = (r, W, H) => {
  const x1 = Math.max(0, Math.min(W, Math.min(r[0], r[2])));
  const y1 = Math.max(0, Math.min(H, Math.min(r[1], r[3])));
  const x2 = Math.max(0, Math.min(W, Math.max(r[0], r[2])));
  const y2 = Math.max(0, Math.min(H, Math.max(r[1], r[3])));
  return x2 - x1 >= 2 && y2 - y1 >= 2 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
};

// Plain-text URL detection from PDF.js textContent, including URLs split across adjacent spans or wrapped across two lines.
function textLinks(tc, vp, W, H, existing) {
  const out = [];
  if (!tc || !tc.items || !tc.items.length) return out;
  const pdfjs = state().pdfjsLib;
  if (!pdfjs || !pdfjs.Util) return out;
  // Build positioned items in viewport coordinates
  const raw = [];
  for (const it of tc.items) {
    if (!it.str) continue;
    const tr = pdfjs.Util.transform(vp.transform, it.transform);
    const fh = Math.hypot(tr[2], tr[3]) || it.height || 10;
    if (fh < 2 || tr[0] <= 0) continue;
    const x = tr[4], y = tr[5] - fh * 0.85, w = Math.max(1, (it.width || 0) * vp.scale), h = fh * 1.15;
    raw.push({ str: it.str, x, y, w, h, base: tr[5], fh, eol: !!it.hasEOL });
  }
  if (!raw.length) return out;
  // Group into lines by baseline proximity
  const lines = [];
  for (const it of raw) {
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(it.base - prev.base) < Math.max(3, 0.45 * Math.min(it.fh, prev.fh)) && it.x >= prev.endX - prev.fh) {
      prev.items.push(it);
      prev.endX = Math.max(prev.endX, it.x + it.w);
    } else {
      lines.push({ base: it.base, fh: it.fh, endX: it.x + it.w, items: [it] });
    }
  }
  // Stitch consecutive lines into a single searchable string with span mappings; join wrapped URL continuations without space
  let text = '';
  const spans = [];
  for (let li = 0; li < lines.length; li++) {
    const ln = lines[li];
    ln.items.sort((a, b) => a.x - b.x);
    let lineStr = '';
    const lineSpans = [];
    for (let j = 0; j < ln.items.length; j++) {
      const it = ln.items[j], prev = j > 0 ? ln.items[j - 1] : null;
      if (prev && it.x - (prev.x + prev.w) > Math.max(1.5, it.fh * 0.18) && !/\s$/.test(lineStr) && !/^\s/.test(it.str)) lineStr += ' ';
      const a = lineStr.length;
      lineStr += it.str;
      lineSpans.push({ a, b: lineStr.length, it });
    }
    // Check if previous text ends with a URL fragment and this line starts with URL path/query continuation
    const prevEndsUrl = /(?:https?:\/\/|www\.|youtu\.be\/|youtube\.com\/)[^\s]+$/i.test(text);
    const nextStartsCont = /^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/.test(lineStr.trimStart()) && !/^(?:https?:\/\/|www\.)/i.test(lineStr.trimStart());
    const wrapped = li > 0 && prevEndsUrl && nextStartsCont && (ln.base - lines[li - 1].base) < ln.fh * 2.2 && (ln.items[0].x <= lines[li - 1].items[0].x + ln.fh * 3);
    if (li > 0 && !wrapped) text += '\n';
    const baseOff = text.length;
    const trimmed = wrapped ? lineStr.trimStart() : lineStr;
    const leadTrim = lineStr.length - trimmed.length;
    text += trimmed;
    for (const sp of lineSpans) {
      const a = Math.max(0, sp.a - leadTrim), b = Math.max(0, sp.b - leadTrim);
      if (b > a) spans.push({ a: baseOff + a, b: baseOff + b, it: sp.it, li });
    }
  }
  URL_RX.lastIndex = 0;
  let m;
  while ((m = URL_RX.exec(text))) {
    const trimmed = trimUrl(m[0]);
    const url = safeUrl(trimmed);
    if (!url) continue;
    const start = m.index, end = m.index + trimmed.length;
    // Collect bounding boxes per line so wrapped URLs get one clean hitbox per line
    const byLine = new Map();
    for (const sp of spans) {
      if (sp.b <= start || sp.a >= end) continue;
      const len = Math.max(1, sp.b - sp.a);
      const f0 = Math.max(0, (start - sp.a) / len), f1 = Math.min(1, (end - sp.a) / len);
      const x1 = sp.it.x + sp.it.w * f0, x2 = sp.it.x + sp.it.w * f1;
      const y1 = sp.it.y, y2 = sp.it.y + sp.it.h;
      const cur = byLine.get(sp.li);
      if (cur) { cur[0] = Math.min(cur[0], x1); cur[1] = Math.min(cur[1], y1); cur[2] = Math.max(cur[2], x2); cur[3] = Math.max(cur[3], y2); }
      else byLine.set(sp.li, [x1, y1, x2, y2]);
    }
    const host = hostOf(url), video = !!V.linkPlayer(url);
    for (const r of byLine.values()) {
      const box = clampBox(r, W, H);
      if (!box) continue;
      if (existing.some(e => overlap(e, box) > 0.35)) continue;
      out.push({ url, host, video, ...box });
    }
  }
  return out;
}

// Extracts and caches links for one page (annotations + plain-text URLs), respecting current rotation.
export async function loadPageLinks(pg) {
  if (!pg || !pg.page || !pg.file) return [];
  const rot = D.rotOf(pg.file, pg.idx);
  if (pg._lkRot === rot && pg.links) return pg.links;
  if (pg._lkRot === rot && pg._lkP) return pg._lkP;
  pg._lkRot = rot;
  const p = (async () => {
    const vp = D.vpRot(pg.file, pg.idx, pg.page, 1);
    const links = [];
    try {
      const annots = await pg.page.getAnnotations({ intent: 'display' });
      for (const a of annots || []) {
        if (a.subtype !== 'Link' || !a.rect) continue;
        const url = safeUrl(a.url || a.unsafeUrl);
        if (!url) continue;
        const box = clampBox(vp.convertToViewportRectangle(a.rect), vp.width, vp.height);
        if (!box) continue;
        links.push({ url, host: hostOf(url), video: !!V.linkPlayer(url), ...box });
      }
    } catch {}
    try {
      const tc = await (pg._tcP && pg._tcRot === rot ? pg._tcP : (pg._tcRot = rot, pg._tcP = pg.page.getTextContent()));
      links.push(...textLinks(tc, vp, vp.width, vp.height, links));
    } catch {}
    if (pg._lkRot === rot) { pg.links = links; notify(); }
    return links;
  })();
  pg._lkP = p;
  return p;
}

export function openExternal(url) {
  const clean = safeUrl(url);
  if (!clean) return;
  const w = window.open(clean, '_blank', 'noopener,noreferrer');
  if (w) w.opener = null;
}
export function copyLink(url) {
  const clean = safeUrl(url);
  if (!clean) return;
  copyText(clean).then(() => toast(t('setup.v_copied')), () => toast(t('setup.v_not_copied')));
}

// Clickable link overlay rendered inside .pg over the PDF page (leaving the comments margin untouched).
export function PageLinks({ pg, stamping }) {
  const [, bump] = useState(0);
  const rot = D.rotOf(pg.file, pg.idx);
  useEffect(() => {
    let live = true;
    loadPageLinks(pg);
    const off = onLinks(() => live && bump(n => n + 1));
    return () => { live = false; off(); };
  }, [pg, rot]);
  const list = pg.links;
  if (!list || !list.length || !pg.W || !pg.H) return null;
  const pageFrac = (pg.W / (pg.W + pg.side)) * 100;
  const menu = e => {
    if (!pg.canvas || !pg.s) return;
    const r = pg.canvas.getBoundingClientRect(), x = (e.clientX - r.left) / pg.s, y = (e.clientY - r.top) / pg.s;
    if (state().openStampMenu) { e.preventDefault(); e.stopPropagation(); K.commitEditors(); state().openStampMenu(pg, x, y, e.clientX, e.clientY); }
  };
  const down = e => {
    if (e.button !== 0) return;
    // Stamp sits over Select. A tap here must still reach Open link and Copy link.
    if (stamping && (e.pointerType === 'touch' || e.pointerType === 'pen')) return menu(e);
    // In Select mode without Ctrl/Cmd, if a teacher mark sits on top of this link, let the teacher pick their mark instead of opening the URL.
    if (!(e.ctrlKey || e.metaKey) && state().tool === 'select' && pg.canvas && pg.s) {
      const r = pg.canvas.getBoundingClientRect(), x = (e.clientX - r.left) / pg.s, y = (e.clientY - r.top) / pg.s;
      const hit = K.hitMark(pg, x, y, 4);
      if (hit) { e.preventDefault(); e.stopPropagation(); use({ selected: { page: pg, mark: hit } }); K.redrawAll(); return; }
    }
    e.stopPropagation();
  };
  return <div class="pg-links" style={{ width: pageFrac + '%' }}>
    {list.map((lk, i) => <a key={i} class="pg-link" href={lk.url} target="_blank" rel="noopener noreferrer" data-pdflink={lk.url}
      title={lk.url} aria-label={t('mark.m_open_link') + ': ' + lk.host}
      style={{ left: (lk.x / pg.W * 100) + '%', top: (lk.y / pg.H * 100) + '%', width: (lk.w / pg.W * 100) + '%', height: (lk.h / pg.H * 100) + '%' }}
      onPointerDown={down}
      onClick={e => {
        if (stamping && (e.pointerType === 'touch' || e.pointerType === 'pen')) e.preventDefault();
        if (!e.defaultPrevented) e.stopPropagation();
      }}
      onContextMenu={menu} />)}
  </div>;
}

// Inline collapsible video player for YouTube/Vimeo/Loom/Drive links found inside a student's PDF.
function InlineVideo({ url, st, M, onClose }) {
  const play = V.linkPlayer(url), ticks = !!play && (!play.frame || frameTicks(play.frame));
  const fr = useRef(null), vid = useRef(null), fm = useRef(null);
  const [rate, setRate] = useState(() => +prefs.get('gs.rate', 1) || 1);
  useEffect(() => {
    if (vid.current) { vid.current.playbackRate = rate; return; }
    const x = frameMedia(fr.current); if (!x) return;
    fm.current = x; x.playbackRate = rate;
    return () => { fm.current = null; };
  }, [url]);
  const media = () => vid.current || fm.current;
  const stamp = () => {
    const x = media(); if (!x || !M) return;
    const secs = Math.max(0, Math.floor(x.currentTime || 0));
    const ts = '[' + Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0') + ']';
    const cur = (st.grade.comment || '').trimEnd();
    M.setComment(cur ? cur + '\n' + ts + ' ' : ts + ' ');
    toast(t('setup.v_stamped'));
  };
  if (!play) return null;
  return <div class="pdflk-play" data-pdfplayer={url}>
    <div class="pdflk-frame">
      {play.frame ? <iframe ref={fr} src={ticks ? frameTicking(play.frame) : play.frame} title={shortLabel(url)} allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerpolicy="strict-origin-when-cross-origin" />
        : play.video ? <video ref={vid} controls preload="metadata" playsInline src={play.video} />
        : <audio ref={vid} controls src={play.audio} />}
    </div>
    <div class="pdflk-ctl">
      {ticks && <>
        <Button size="sm" onClick={() => { const x = media(); if (x) x.currentTime = Math.max(0, x.currentTime - 10); }}>{t('setup.v_back')}</Button>
        <Button size="sm" onClick={() => { const x = media(); if (x) x.currentTime = x.currentTime + 10; }}>{t('setup.v_ahead')}</Button>
        <Segmented size="sm" label={t('setup.v_speed')} value={String(rate)} onChange={v => { prefs.set('gs.rate', +v); setRate(+v); const x = media(); if (x) x.playbackRate = +v; }} options={RATES.map(x => ({ value: String(x), label: x + '×' }))} />
        {M && <Button size="sm" onClick={stamp} title={t('setup.v_stamp_tip')}>{t('setup.v_stamp')}</Button>}
      </>}
      <span class="grow" />
      <Button size="sm" onClick={() => openExternal(url)}>{t('setup.v_open')}</Button>
      <Button size="sm" variant="quiet" onClick={onClose} data-pdfplayer-close>{t('setup.v_close')}</Button>
    </div>
  </div>;
}

// Compact link bar directly under a PDF's header when any page contains links (zero footprint on link-free PDFs).
export function DocLinks({ st, pages, M }) {
  const [, bump] = useState(0), [playing, setPlaying] = useState(null);
  useEffect(() => {
    let live = true;
    const off = onLinks(() => live && bump(n => n + 1));
    return () => { live = false; off(); };
  }, []);
  useEffect(() => setPlaying(null), [st]);
  const seen = new Set(), items = [];
  for (const pg of pages || []) {
    for (const lk of pg.links || []) {
      if (seen.has(lk.url)) continue;
      seen.add(lk.url);
      items.push(lk);
    }
  }
  if (!items.length) return null;
  return <div class="pdflk-bar" role="region" aria-label={t('mark.pdf_links')} data-pdflinks-bar>
    <div class="pdflk-row">
      <span class="pdflk-lbl mute"><Icon name="link" size="xs" />{t('mark.pdf_links')}</span>
      {items.map(lk => <span key={lk.url} class="pdflk-chip">
        <a href={lk.url} target="_blank" rel="noopener noreferrer" title={lk.url} data-pdflink-chip={lk.url} onClick={e => e.stopPropagation()}>
          <Icon name={lk.video ? 'play' : 'link'} size="xs" /><span data-raw>{shortLabel(lk.url)}</span>
        </a>
        {lk.video && <button type="button" class={'pdflk-act' + (playing === lk.url ? ' on' : '')} aria-pressed={playing === lk.url ? 'true' : 'false'}
          onClick={() => setPlaying(p => (p === lk.url ? null : lk.url))} data-pdflink-play={lk.url}>{t(playing === lk.url ? 'setup.v_close' : 'setup.v_play')}</button>}
        <IconButton icon="copy" size="sm" label={t('mark.m_copy_link')} onClick={() => copyLink(lk.url)} />
      </span>)}
    </div>
    {playing && <InlineVideo url={playing} st={st} M={M} onClose={() => setPlaying(null)} />}
  </div>;
}
