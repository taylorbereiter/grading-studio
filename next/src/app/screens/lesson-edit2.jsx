// The lesson editor's second part (router.js PARTS edit2), loaded when the editor opens: what the editor does beyond typing, kept
// out of lesson-edit.jsx so both stay inside the route budget. The planner engine and its tools come in from the editor (E, T), so
// this part carries only its own code and lines.
//
// A Video slide's link (src/planner/lessons.js videoDlg, setVideo): a YouTube link or any web link, where it starts, and taking it off.
// Kept on the slide as the current Planner keeps it: s.video = { url, title, by, start, thumb }.
import { h, Fragment } from 'preact';
import { useState, useEffect, useRef, useLayoutEffect } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Button, IconButton, Icon, TextInput, Sheet, Checkbox, toast, closeTop, useBack } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import '../plan/les-lines.js';
import '../plan/edit-lines.js';
import '../plan/lines.js';
import { ExamplePicker } from '../plan/example-pick.jsx';
import { isExample, exampleSize } from '../plan/examples.js';
import { LazyDrive } from '../drive-lazy.js';
import { TextBox } from '../../ui/services.jsx';
import { planTime } from '../../planning/index.js';
import { pieces, isMac } from '../../services/shortcuts.js';
import { SlideTools } from '../plan/onslide.jsx';

const mmss = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
// The link to open: a YouTube video starts where the slide says (lessons.js videoLink).
export const videoLink = (T, v) => { const id = T.ytId(v.url); return id ? 'https://www.youtube.com/watch?v=' + id + (v.start ? '&t=' + v.start + 's' : '') : v.url; };
// A link on a slide (lessons.js setVideo): the same link keeps what was found before; a new one asks YouTube for its title and picture.
export async function videoPatch(T, s, url, start) {
  const v = s.video && s.video.url === url ? { ...s.video } : await T.videoFrom(url);
  if (start != null) v.start = start;
  const p = { video: v, layout: 'video' };
  if (!s.title && v.title) p.title = v.title.length > 48 ? v.title.slice(0, 46).trim() + '…' : v.title;
  return p;
}

// Under the slide's boxes on a Video slide: add or change the link, and watch it.
export function VideoRow({ s, T, onOpen }) {
  return <div class="row vidrow"><Button size="sm" icon="play" onClick={onOpen} data-focus="video-link">{s.video ? t('les.video_change') : t('les.video_add')}</Button>
    {s.video && <a class="btn sm quiet" href={videoLink(T, s.video)} target="_blank" rel="noopener" data-focus="video-watch">{t('les.video_watch')}<Icon name="arrow" size="xs" /></a>}</div>;
}

export function VideoSheet({ s, T, onPatch, onClose }) {
  const v = s.video || {}, [u, setU] = useState(v.url || ''), [st, setSt] = useState(v.start ? mmss(v.start) : ''), [busy, setBusy] = useState(false);
  useEffect(() => { setU(v.url || ''); setSt(v.start ? mmss(v.start) : ''); }, [s.id]);
  const use = async () => {
    let x = u.trim(); if (x && !/^https?:\/\//i.test(x)) x = 'https://' + x;
    if (!/^https?:\/\/[^\s]+\.[^\s]+/.test(x)) return toast(t('les.video_bad'));
    const m = /^\s*(?:(\d+):)?(\d+)\s*$/.exec(st), start = m ? (+m[1] || 0) * 60 + +m[2] : 0;
    setBusy(true); try { onPatch(await videoPatch(T, s, x, start)); onClose(); } finally { setBusy(false); }
  };
  return <Sheet open title={t('les.video')} icon={<Icon name="play" />} onClose={onClose} footer={<>
    {s.video && <Button variant="quiet" icon="trash" onClick={() => { onPatch({ video: undefined }); onClose(); }} data-focus="video-off">{t('les.video_off')}</Button>}
    <span class="grow" /><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" onClick={use} disabled={busy} data-focus="video-use">{t('les.video_use')}</Button></>}>
    <TextInput label={t('les.video_url')} placeholder={t('les.video_url_ph')} value={u} onInput={setU} onKeyDown={e => { if (e.key === 'Enter') use(); }} data-focus="video-url" autoFocus />
    <TextInput label={t('les.video_start')} placeholder="0:00" value={st} onInput={setSt} data-focus="video-start" />
    <p class="mute">{t('les.video_about')}</p>
  </Sheet>;
}

// The look of every slide in the lesson (src/planner/looks.js lookDlg): colors and background; layouts and text stay.
// k: what the editor hands over (the plan, the engine and its tools, the slide drawing, the kv write, the looks' lines).
export function LookSheet({ k: { p, T, Slide, saveKv, LOOK_LINE }, d, s, onPick, onClose }) {
  const cur = T.lookOf(d), [mine, setMine] = useState(p.deflook === cur);
  const pick = k => { onPick(k); if (mine) saveKv('deflook', k).catch(e => console.error(e)); toast(t('edit.look_set', { name: t(LOOK_LINE[k]) })); };
  return <Sheet open wide title={t('edit.look')} icon={<Icon name="image" />} onClose={onClose} footer={<><Checkbox label={t('edit.look_default')} checked={mine} onChange={v => { setMine(v); saveKv('deflook', v ? T.lookOf(d) : '').catch(e => console.error(e)); }} /><span class="grow" /><Button onClick={onClose}>{t('common.close')}</Button></>}>
    <p class="mute">{t('edit.look_about')}</p>
    <div class="looks">{Object.keys(T.LOOKS).filter(k => k !== 'wood' || T.ownTpl()).map(k => <button type="button" class={'look' + (k === cur ? ' on' : '')} aria-pressed={String(k === cur)} onClick={() => pick(k)} data-look={k}>
      <Slide slide={s} lesson={{ ...d, look: k }} plan={p} width={164} /><span>{t(LOOK_LINE[k])}{k === 'wood' ? ' ' + t('edit.look_yours') : ''}</span></button>)}</div>
  </Sheet>;
}
export function Tips({ onClose }) {
  return <Sheet open title={t('edit.tips')} icon={<Icon name="info" />} onClose={onClose} footer={<><span class="grow" /><Button variant="primary" onClick={onClose}>{t('common.close')}</Button></>}>
    <ul class="tips">{['edit.tip_box', 'edit.tip_move', 'edit.tip_lists', 'edit.tip_format', 'edit.tip_keys', 'edit.tip_undo', 'edit.tip_pic', 'edit.tip_comment'].map(k => <li>{t(k)}</li>)}</ul>
  </Sheet>;
}

// A picture from this computer, made small enough to keep in a lesson as the current Planner does (src/planner/lessons.js shrinkPic):
// 1600 px is plenty for a slide.
async function shrinkPic(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((res, rej) => { const x = new Image(); x.onload = () => res(x); x.onerror = rej; x.src = url; });
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    return { src: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(url); }
}
export function PictureField({ s, setSlide }) {
  const [picking, setPicking] = useState(false);
  const file = async e => { const f = e.currentTarget.files[0]; e.currentTarget.value = ''; if (!f) return; try { setSlide({ img: { ...(await shrinkPic(f)), source: s.img ? s.img.source : '' } }, true); } catch { } };
  const ex = s.img && isExample(s.img.src);
  return <div class="picfield"><span class="lab">{t('plan.picture')}</span>
    {ex && <p class="mute">{t('plan.example_ref')}</p>}
    <div class="row"><label class="btn sm"><Icon name="upload" />{s.img ? t('plan.replace_picture') : t('plan.choose_picture')}<input type="file" accept="image/*" class="vh" onChange={file} /></label><LazyDrive />
      <Button size="sm" icon="image" onClick={() => setPicking(true)} data-focus="add-example">{t('plan.add_example')}</Button>
      {s.img && <Button size="sm" variant="quiet" icon="trash" onClick={() => setSlide({ img: undefined }, true)}>{t('plan.remove_picture')}</Button>}</div>
    {s.img && !ex && <TextInput label={t('plan.picture_source')} value={s.img.source || ''} onInput={v => setSlide({ img: { ...s.img, source: v.replace(/\n+/g, ' ') } })} />}
    <ExamplePicker open={picking} onClose={() => setPicking(false)} onPick={async ref => { setPicking(false); const z = await exampleSize(ref); setSlide({ img: { src: ref, w: z.w, h: z.h, source: '' } }, true); }} />
  </div>;
}

// The frame round the box picked on the slide (src/planner/boxes.js boxFrame): drag the bar to move it, a corner or side to resize it,
// snapped to 4 slide units and kept on the slide. Kept on the slide as s.box[k] = { x, y, w, h } in 1280 x 720 slide units.
// As in slide editors, a box whose middle comes near the slide's middle (across or down) is pulled onto it, and a thin guide line
// across the whole slide shows it is centred; the lines go when the box is let go.
const BOX_MIN_W = 80, BOX_MIN_H = 36, PULL = 10;
// The box pulled onto the slide's middle: moved as a whole, or the side being dragged set so the box is centred on that line.
function pull(hd, b) {
  let { x, y, w, h } = b, gx = false, gy = false;
  const axis = (p, q, mid, min, lo, hi) => {   // p: start, q: size, the side dragged (lo: the start side, hi: the end side)
    if (Math.abs(p + q / 2 - mid) >= PULL) return null;
    if (hd === 'move') return [Math.round(mid - q / 2), q];
    if (hi) { const nq = 2 * (mid - p); return nq >= min && p + nq <= 2 * mid ? [p, nq] : null; }
    if (lo) { const e = p + q, np = 2 * mid - e; return np >= 0 && e - np >= min ? [np, e - np] : null; }
    return null;
  };
  const ax = axis(x, w, 640, BOX_MIN_W, hd.includes('w'), hd.includes('e')); if (ax) { [x, w] = ax; gx = true; }
  const ay = axis(y, h, 360, BOX_MIN_H, hd.includes('n'), hd.includes('s')); if (ay) { [y, h] = ay; gy = true; }
  return { x, y, w, h, gx, gy };
}
const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const sameBox = (a, b) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.kk === b.kk);
export function Frame({ host, k, name, moved, onDone, onBack }) {
  const [r, setR] = useState(null), [g, setG] = useState(null), drag = useRef(null), tick = useRef(0);
  // the box being typed in on the slide moves with the frame while it is dragged (plan/onslide.jsx), else the slide's own box
  const find = () => { const el = host.current && (host.current.querySelector('.edtype [data-k="' + k + '"]') || host.current.querySelector('.ls-slide [data-k="' + k + '"]')), sb = host.current && host.current.querySelector('.slidebox'); return el && sb ? { el, kk: sb.clientWidth / 1280 } : null; };
  // Measured when the frame opens or the box is put back, and after that only when the slide itself is drawn again or changes
  // size (once a frame at most), never on every drawing of the editor round it.
  useLayoutEffect(() => {
    const el = host.current; if (!el) return;
    let id = 0;
    const measure = () => { id = 0; if (drag.current) return; const f = find(), n = f ? { x: f.el.offsetLeft, y: f.el.offsetTop, w: f.el.offsetWidth, h: f.el.offsetHeight, kk: f.kk } : null; setR(p => sameBox(p, n) ? p : n); };
    const soon = () => { if (!id) id = requestAnimationFrame(measure); };
    measure();
    // the frame's own drawing is inside the same place: its changes are not news
    const mo = new MutationObserver(list => { if (list.some(m => { const x = m.target.nodeType === 1 ? m.target : m.target.parentElement; return !x || !x.closest('.edframe, .edguide'); })) soon(); });
    mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] });
    const sb = el.querySelector('.slidebox'), ro = sb && typeof ResizeObserver === 'function' ? new ResizeObserver(soon) : null;
    if (ro) ro.observe(sb);
    return () => { mo.disconnect(); if (ro) ro.disconnect(); if (id) cancelAnimationFrame(id); };
  }, [k, host, moved]);
  useEffect(() => () => cancelAnimationFrame(tick.current), []);
  if (!r) return null;
  // Where the pointer has got to is put on the slide once a frame, however many moves the pointer sends in between.
  const paint = () => { tick.current = 0; const D = drag.current; if (!D || !D.now) return; const { x, y, w, h } = D.now; Object.assign(D.el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }); setR({ ...D.now, kk: D.kk }); setG(o => o && D.g && o.gx === D.g.gx && o.gy === D.g.gy ? o : D.g); };
  const down = (e, hd) => {
    const f = find(); if (!f) return; e.preventDefault(); e.stopPropagation();
    drag.current = { hd, el: f.el, kk: f.kk, x0: e.clientX, y0: e.clientY, b: { x: r.x, y: r.y, w: r.w, h: r.h }, now: null };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { }
  };
  const move = e => {
    const D = drag.current; if (!D) return;
    const dx = (e.clientX - D.x0) / D.kk, dy = (e.clientY - D.y0) / D.kk, sn = v => Math.round(v / 4) * 4; let { x, y, w, h } = D.b;
    if (D.hd === 'move') { x += dx; y += dy; }
    else { if (D.hd.includes('e')) w += dx; if (D.hd.includes('s')) h += dy; if (D.hd.includes('w')) { x += dx; w -= dx; } if (D.hd.includes('n')) { y += dy; h -= dy; }
      if (w < BOX_MIN_W) { if (D.hd.includes('w')) x -= BOX_MIN_W - w; w = BOX_MIN_W; } if (h < BOX_MIN_H) { if (D.hd.includes('n')) y -= BOX_MIN_H - h; h = BOX_MIN_H; } }
    x = Math.max(0, Math.min(1280 - w, sn(x))); y = Math.max(0, Math.min(720 - h, sn(y))); w = Math.min(1280 - x, sn(w)); h = Math.min(720 - y, sn(h));
    const p = pull(D.hd, { x, y, w, h });
    D.now = { x: p.x, y: p.y, w: p.w, h: p.h }; D.g = p.gx || p.gy ? { gx: p.gx, gy: p.gy } : null; if (!tick.current) tick.current = requestAnimationFrame(paint);
  };
  const up = () => { if (tick.current) { cancelAnimationFrame(tick.current); paint(); } const D = drag.current; drag.current = null; setG(null); if (D && D.now) onDone(D.now); };
  const kk = r.kk;
  return <>{g && g.gx && <i class="edguide v" style={{ left: 640 * kk + 'px', height: 720 * kk + 'px' }} aria-hidden="true" />}
    {g && g.gy && <i class="edguide h" style={{ top: 360 * kk + 'px', width: 1280 * kk + 'px' }} aria-hidden="true" />}
    <div class="edframe" style={{ left: r.x * kk + 'px', top: r.y * kk + 'px', width: r.w * kk + 'px', height: r.h * kk + 'px' }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    <span class={'grips' + (r.y * kk < 30 ? ' in' : '')}><b class="grip" onPointerDown={e => down(e, 'move')} data-h="move" title={t('edit.box_drag')}><Icon name="grip" size="xs" />{name}</b>
      {moved && <button type="button" class="grip back" onPointerDown={e => e.stopPropagation()} onClick={onBack} data-focus="box-back">{t('edit.box_back')}</button>}</span>
    {HANDLES.map(hd => <i class={'hd hd-' + hd} onPointerDown={e => down(e, hd)} data-h={hd} aria-hidden="true" />)}
  </div></>;
}

// Beside the lesson's name: the time spent planning it (src/planner/plantime.js ptBadge, from a minute), whether it is saved
// (lessons.js #lsSaved). Whether the name and the title slide's title are kept the same is in the lesson's ⋯ menu (lesson-side.jsx).
export const titleSlideOf = d => d.slides.find(s => s.layout === 'title');
const plainTitle = x => String(x || '').replace(/\\([*_{])/g, (m, c) => '\u0000' + '*_{'.indexOf(c)).replace(/\*\*|__|\*|\{\/\}|\{(red|orange|green|blue|purple|gray)\}/g, '').replace(/\u0000(\d)/g, (m, i) => '*_{'[i]).replace(/\s+/g, ' ').trim();
// The lesson's name was typed: the title slide follows (lessons.js titleToSlide). A title slide's title was typed: the name follows.
export function linkTitles(n, i) {
  const s = !n.titleApart && titleSlideOf(n); if (!s) return n;
  if (i == null) s.title = n.title;
  else if (n.slides[i] === s) { const x = plainTitle(s.title); if (x) n.title = x; }
  return n;
}
const planSecs = id => { const P = planTime.json(null) || {}; let s = 0; for (const d of Object.values((P && P.days) || {})) if (d && d.a && d.a[id]) s += +d.a[id] || 0; return s; };
export function TopExtras({ d, saving }) {
  const secs = planSecs(d.id), m = Math.round(secs / 60), hr = Math.floor(m / 60);
  // A line of its own, always there: Saving… and Saved (and the planning time when it comes) never move the editor under them.
  return <span class="edstat">
    {secs >= 60 && <span class="mute ptime" data-focus="plan-time" title={t('les.plan_time_tip')}>{hr ? (m % 60 ? t('les.plan_hr_min', { h: hr, m: m % 60 }) : t('les.plan_hr', { h: hr })) : t('les.plan_min', { n: m })}</span>}
    <span class="mute savest" role="status" data-focus="save-state">{saving ? t('les.saving') : t('les.saved')}</span>
  </span>;
}

// Dragging and pasting in the editor (src/planner/lessons.js onLessonDrop, dropFromWeb, addVideoLink, the paste listener, startEdit):
//   a thumbnail dragged onto another moves that slide there;
//   pictures let go on the slide or a thumbnail go on that slide (a slide that can't hold one gets a picture slide after it),
//   several pictures make a slide each;
//   a picture or link from another tab: the picture is fetched where the site allows it; a YouTube link makes a video slide;
//   pasting a picture puts it on a slide, pasting a YouTube link makes a video slide;
//   clicking the picture box on the slide chooses a picture.
// A .pptx or .zip is left to the lesson page (the finished deck). k: { d, i, at, setCur, E, T } from the editor, read at the moment.
const PIC = ['picture', 'fullpic', 'textpic', 'picprompt'], canPic = s => PIC.includes(s.layout);
// Where a picture goes (lessons.js pictureSlide): the slide if it can hold one, a text slide turned into text + picture, or a new
// picture slide after it. Returns the index it went to.
function picAt(E, sl, i) {
  const s = sl[i]; if (canPic(s)) return i;
  if (s.layout === 'content' || s.layout === 'text') { s.layout = s.body.trim() ? 'textpic' : 'picture'; return i; }
  sl.splice(i + 1, 0, E.normSlide({ layout: 'picture', fmt: 2 })); return i + 1;
}
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

// A slide copied with Ctrl+C when no words are picked out (lessons.js copySlide), pasted after the slide in view, in this lesson or
// another. The slide goes on the clipboard itself beside its plain words, so the last thing copied anywhere is what gets pasted;
// this tab also remembers it (gsn.clipSlide) for a browser that hands back only the words. Its comments and its id stay behind.
const SLIDE_TYPE = 'text/x-gs-slide', CLIP_KEY = 'gsn.clipSlide';
let CLIP = null;
const flat = x => String(x || '').replace(/\s+/g, ' ').trim();
const typingIn = a => !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || !!a.isContentEditable);
const overOpen = () => !!document.querySelector('dialog[open], [role="menu"], .present');
const picked = () => { try { return !!String(window.getSelection() || ''); } catch { return false; } };
function clipPut(s) {
  const { id, talk, ...slide } = JSON.parse(JSON.stringify(s));
  CLIP = { slide, text: flat([plainTitle(s.title), s.body].filter(Boolean).join('\n')) };
  try { sessionStorage.setItem(CLIP_KEY, JSON.stringify(CLIP)); } catch { try { sessionStorage.removeItem(CLIP_KEY); } catch { } }
  return CLIP;
}
function clipGet() {
  if (CLIP) return CLIP;
  try { const c = JSON.parse(sessionStorage.getItem(CLIP_KEY)); if (c && c.slide && typeof c.slide === 'object') return c; } catch { }
  return null;
}
// The copied slide after slide i, as a slide of its own (the engine checks every field of it, as it does a lesson brought in).
function pasteSlide(K, slide) {
  const { at, i, E } = K.current; if (!slide || typeof slide !== 'object') return false;
  at(sl => sl.splice(i + 1, 0, E.normSlide({ ...slide, id: E.lid(), talk: [], fmt: 2 })), i + 1);
  toast(t('plan.slide_added')); return true;
}
// Slide j goes; Undo on the message puts that very slide back where it was, whatever else was changed in between.
function removeSlide(K, j) {
  const { d, at } = K.current, gone = d.slides[j]; if (!gone || d.slides.length < 2) return;
  at(sl => sl.splice(j, 1), Math.max(0, j - 1));
  toast(t('plan.slide_removed'), { undo: () => { const k = K.current; if (!k.d.slides.some(x => x.id === gone.id)) k.at(sl => sl.splice(Math.min(j, sl.length), 0, gone), j); } });
}
// The keys as this computer names them (services/shortcuts.js), for a menu's hints.
const hint = combo => pieces(combo).join(isMac() ? ' ' : '+');

// A thumbnail's own menu (a right-click on it, or the menu key), where the pointer is: drawn as every menu is (ui/parts.css .pop),
// over everything, with the arrow keys, Home, End and Escape, and closed by a press anywhere else.
function SlideMenu({ at, items, onClose }) {
  const box = useRef(null);
  useBack(true, () => onClose(true));
  const real = () => [...box.current.querySelectorAll('.mi:not([aria-disabled="true"])')];
  useLayoutEffect(() => {
    const b = box.current, w = b.offsetWidth, hh = b.offsetHeight;
    b.style.left = Math.max(8, Math.min(at.x, innerWidth - w - 8)) + 'px';
    b.style.top = Math.max(8, at.y + hh > innerHeight - 8 ? at.y - hh : at.y) + 'px';
    const first = real()[0]; if (first) first.focus({ preventScroll: true });
    const away = e => { if (!b.contains(e.target)) onClose(); }, gone = () => onClose(), since = Date.now();
    // the slides scroll the thumbnail into view as the menu opens: that is not her scrolling away from it
    const moved = e => { if (Date.now() - since > 300 && !b.contains(e.target)) onClose(); };
    document.addEventListener('pointerdown', away, true); window.addEventListener('scroll', moved, true); window.addEventListener('resize', gone); window.addEventListener('blur', gone);
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('scroll', moved, true); window.removeEventListener('resize', gone); window.removeEventListener('blur', gone); };
  }, [at]);
  const key = e => {
    const it = real(), n = it.indexOf(document.activeElement), go = j => { e.preventDefault(); if (it.length) it[(j + it.length) % it.length].focus(); };
    e.stopPropagation();
    if (e.key === 'ArrowDown') go(n + 1); else if (e.key === 'ArrowUp') go(n - 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(it.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); onClose(true); } else if (e.key === 'Tab') { e.preventDefault(); onClose(true); }
  };
  return createPortal(<div ref={box} class="pop slidemenu" role="menu" aria-label={t('plan.slide_actions')} onKeyDown={key} onContextMenu={e => e.preventDefault()} data-slidemenu={at.j}>
    {items.map(x => x.sep ? <div class="sep" role="separator" /> : <button type="button" class="mi" role="menuitem" aria-disabled={x.disabled ? 'true' : undefined} tabIndex={-1} onClick={() => { if (x.disabled) return; onClose(!x.away); x.onSelect(); }} data-act={x.id}>
      <Icon name={x.icon} /><span class="mt"><b>{x.label}</b></span>{x.kbd && <kbd>{x.kbd}</kbd>}</button>)}
  </div>, document.body);
}

export function Drops({ root, k }) {
  const K = useRef(k); K.current = k;
  const file = useRef(null), [menu, setMenu] = useState(null);
  useEffect(() => {
    const el = root.current; if (!el) return;
    const pics = async (list, j, source) => {
      const got = []; for (const f of list) { try { got.push(await shrinkPic(f)); } catch { } }
      if (!got.length) return;
      const { at, E } = K.current; let last = j;
      at(sl => { got.forEach((g, n) => { last = n ? last + 1 : picAt(E, sl, j); if (n) sl.splice(last, 0, E.normSlide({ layout: 'picture', fmt: 2 })); sl[last] = { ...sl[last], img: { ...g, source: n ? '' : source || '' } }; }); });
      K.current.setCur(last);
      if (got.length > 1) toast(t('les.pics_n', { n: got.length }));
    };
    // A video link (lessons.js addVideoLink): on this slide when it is an empty video or text slide, otherwise on a new one after it.
    const video = async (url, plain) => {
      const { d, i, at, E, T } = K.current, s = d.slides[i];
      if (plain && !T.ytId(url)) { if (s.layout !== 'video') return toast(t('les.links_on_video')); }
      const here = (s.layout === 'video' && (!s.video || plain)) || ((s.layout === 'content' || s.layout === 'text') && !s.body.trim() && !s.title.trim());
      const j = here ? i : i + 1, p = await videoPatch(T, here ? s : { title: '' }, url, null);
      at(sl => { if (!here) sl.splice(j, 0, E.normSlide({ layout: 'video', fmt: 2 })); sl[j] = { ...sl[j], ...p }; }, j);
    };
    const fromWeb = async dt => {
      const { T } = K.current, html = dt.getData('text/html') || '', uri = (dt.getData('text/uri-list') || '').split('\n').find(x => x && !x.startsWith('#')) || dt.getData('text/plain') || '';
      const img = ((/<img[^>]+src="([^"]+)"/i.exec(html) || [])[1] || '').replace(/&amp;/g, '&'), link = (/<a[^>]+href="([^"]+)"/i.exec(html) || [])[1] || uri;
      if (T.ytId(link) || T.ytId(uri)) return video(T.ytId(link) ? link : uri);
      const src = img || (/\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(uri) ? uri : '');
      if (!src) { if (/^https?:\/\//.test(uri)) return video(uri.trim(), true); return; }
      try { const r = await fetch(src, /^data:/.test(src) ? undefined : { mode: 'cors' }); if (!r.ok) throw 0; const b = await r.blob(); if (!/^image\//.test(b.type)) throw 0;
        await pics([b], K.current.i, /^data:/.test(src) ? '' : hostOf(link && !T.ytId(link) ? link : src)); }
      catch { toast(t('les.pic_blocked'), { ms: 8000 }); }
    };
    const kinds = e => [...((e.dataTransfer && e.dataTransfer.types) || [])];
    const files = e => [...((e.dataTransfer && e.dataTransfer.files) || [])];
    const ours = e => { const ty = kinds(e); return ty.includes('text/x-slide') || ty.includes('Files') || ty.includes('text/uri-list') || ty.includes('text/html'); };
    // A thumbnail being dragged shows where it will land: a line above the thumbnail under the pointer when the pointer is in its
    // top half, below it in the bottom half (left and right where the slides run across, on a phone), and that is where it goes.
    let src = null, line = null;   // the thumbnail picked up; { th, to } the line showing and the place it stands for
    const thumbAt = e => (e.target.closest && e.target.closest('.ed-list [data-slide-i]')) || null;
    const landing = (th, e, a) => {
      const j = +th.dataset.slideI, r = th.getBoundingClientRect(), across = getComputedStyle(th.closest('.ed-list')).flexDirection === 'row';
      const after = across ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
      return { after, to: a == null ? j : after ? (a < j ? j : j + 1) : (a < j ? j - 1 : j) };
    };
    const unline = () => { if (line) line.th.classList.remove('drop-before', 'drop-after'); line = null; };
    const calm = () => { unline(); if (src) src.classList.remove('dragging'); src = null; el.classList.remove('dropping'); };
    const start = e => { const th = thumbAt(e); if (!th) return; e.dataTransfer.setData('text/x-slide', th.dataset.slideI); e.dataTransfer.effectAllowed = 'move'; src = th; th.classList.add('dragging'); };
    const over = e => {
      if (!ours(e)) return; e.preventDefault();
      const moving = kinds(e).includes('text/x-slide'); el.classList.toggle('dropping', !moving);
      if (!moving) return;
      const th = thumbAt(e);
      if (!th) { if (!(e.target.closest && e.target.closest('.ed-list'))) unline(); return; }   // between two thumbnails the line stays
      const a = src ? +src.dataset.slideI : null, l = landing(th, e, a);
      if (line && line.th !== th) unline();
      if (l.to === a) return unline();   // it would land where it already is
      line = { th, to: l.to }; th.classList.toggle('drop-before', !l.after); th.classList.toggle('drop-after', l.after);
    };
    const leave = e => { if (!e.relatedTarget || !el.contains(e.relatedTarget)) { el.classList.remove('dropping'); unline(); } };
    const drop = async e => {
      const held = line, mine = !!src; calm();
      const fs = files(e); if (fs.some(f => /\.(pptx|zip)$/i.test(f.name))) return;   // the lesson page takes those
      if (!ours(e)) return;
      e.preventDefault(); e.stopPropagation();
      const th = thumbAt(e), j = th ? +th.dataset.slideI : K.current.i;
      const from = e.dataTransfer.getData('text/x-slide');
      if (from !== '') {
        if (!mine) return;   // a thumbnail from another window's lesson is not one of these slides
        const a = +from, n = K.current.d.slides.length, to = th ? landing(th, e, a).to : held && e.target.closest && e.target.closest('.ed-list') ? held.to : a;
        if (!(a >= 0 && a < n) || to === a || to < 0 || to >= n) return;
        K.current.at(sl => { const [x] = sl.splice(a, 1); sl.splice(to, 0, x); }, to); return;
      }
      // read now: the browser hands what was dragged over only while the drop is happening
      const got = {}; for (const x of ['text/html', 'text/uri-list', 'text/plain']) got[x] = e.dataTransfer.getData(x);
      const im = fs.filter(f => /^image\//.test(f.type));
      if (im.length) { const h = got['text/html'], src = (/<img[^>]+src="([^"]+)"/i.exec(h || '') || [])[1] || got['text/uri-list'] || ''; return pics(im, j, hostOf(src.replace(/&amp;/g, '&'))); }
      if (!fs.length) { if (th) K.current.setCur(j); return fromWeb({ getData: x => got[x] || '' }); }
    };
    const paste = e => {
      const a = e.target;
      if (!el.isConnected || overOpen() || typingIn(a)) return;
      const cd = e.clipboardData; if (!cd) return;
      const f = [...cd.files].filter(x => /^image\//.test(x.type));
      if (f.length) { e.preventDefault(); return pics(f.slice(0, 1), K.current.i, ''); }
      const s = (cd.getData('text/plain') || '').trim();
      // a slide copied here or in another window: the clipboard holds the slide itself
      let own = null; try { own = JSON.parse(cd.getData(SLIDE_TYPE) || 'null'); } catch { }
      if (own && pasteSlide(K, own)) return e.preventDefault();
      if (K.current.T.ytId(s)) { e.preventDefault(); return video(s); }
      // only its words came back (or nothing at all): the slide this tab remembers, while the clipboard still holds those words
      const c = clipGet(); if (c && (!s || flat(s) === c.text) && pasteSlide(K, c.slide)) e.preventDefault();
    };
    // A right-click on a thumbnail (Shift keeps the browser's own menu): that slide comes into view and its menu opens there.
    const ctx = e => {
      const th = thumbAt(e); if (!th || e.shiftKey) return;
      e.preventDefault(); e.stopPropagation();
      const j = +th.dataset.slideI, r = th.getBoundingClientRect(), byKey = !e.clientX && !e.clientY;
      K.current.setCur(j); setMenu({ j, x: byKey ? r.left + r.width / 2 : e.clientX, y: byKey ? r.top + r.height / 2 : e.clientY });
    };
    const click = e => { const b = e.target.closest && e.target.closest('.ed-stagewrap .ls-slide [data-k="img"]'); if (b && file.current) file.current.click(); };
    const on = { dragstart: start, dragover: over, dragleave: leave, drop, dragend: calm, click, contextmenu: ctx };
    for (const x in on) el.addEventListener(x, on[x]);
    document.addEventListener('paste', paste);
    Drops.pics = pics;
    return () => { calm(); for (const x in on) el.removeEventListener(x, on[x]); document.removeEventListener('paste', paste); };
  }, [root.current]);
  // The menu's lines are about the slide it was opened on (menu.j), whichever slide is in view by the time one is pressed.
  let items = null;
  if (menu && menu.j < k.d.slides.length) {
    const j = menu.j, n = k.d.slides.length, at = (f, to) => K.current.at(f, to), E = k.E;
    items = [{ id: 'add', label: t('plan.add_slide'), icon: 'plus', kbd: hint('ctrl+m'), onSelect: () => at(sl => sl.splice(j + 1, 0, E.normSlide({ layout: E.deckAdd(), fmt: 2 })), j + 1) },
      { id: 'addly', label: t('les.add_layout'), icon: 'slides', away: true, onSelect: () => k.setLy('add') },
      { id: 'dup', label: t('plan.duplicate'), icon: 'copy', kbd: hint('mod+d'), onSelect: () => at(sl => sl.splice(j + 1, 0, { ...JSON.parse(JSON.stringify(sl[j])), id: E.lid(), talk: [] }), j + 1) },
      { id: 'layout', label: t('les.layout_for'), icon: 'replace', away: true, onSelect: () => k.setLy('change') }, { sep: true },
      { id: 'up', label: t('plan.move_up'), icon: 'chu', kbd: hint('mod+arrowup'), disabled: j < 1, onSelect: () => at(sl => { const [x] = sl.splice(j, 1); sl.splice(j - 1, 0, x); }, j - 1) },
      { id: 'down', label: t('plan.move_down'), icon: 'chd', kbd: hint('mod+arrowdown'), disabled: j >= n - 1, onSelect: () => at(sl => { const [x] = sl.splice(j, 1); sl.splice(j + 1, 0, x); }, j + 1) }, { sep: true },
      { id: 'ask', label: t('plan.redo_with', { name: k.ai }), icon: 'assist', away: true, onSelect: () => k.onAsk(j) }, { sep: true },
      { id: 'del', label: t('common.delete'), icon: 'trash', kbd: hint('delete'), disabled: n < 2, onSelect: () => removeSlide(K, j) }];
  }
  // Closing gives the keyboard back to the thumbnail, unless what was pressed opens something of its own.
  const shut = back => { setMenu(null); if (back === true) requestAnimationFrame(() => { const b = root.current && root.current.querySelector('.ed-list .th.on'); if (b) b.focus({ preventScroll: true }); }); };
  return <>
    <input type="file" accept="image/*" class="vh" ref={file} tabIndex={-1} aria-hidden="true" data-pic-box onChange={e => { const f = e.currentTarget.files[0]; e.currentTarget.value = ''; if (f) Drops.pics([f], K.current.i, ''); }} />
    {items && <SlideMenu at={menu} items={items} onClose={shut} />}
  </>;
}

// The layout gallery (src/planner/looks.js addSlideDlg): every layout as a small slide in the lesson's look, in the current Planner's
// three groups. mode 'add' puts a new slide after this one; 'change' changes this one and keeps its words. The small slides show this
// slide's own words in each layout (change) or the layout's name (add), so no sample text needs a line in every language.
const GROUPS = [['les.ly_start', ['title', 'agenda', 'objectives', 'warmup', 'exit']], ['les.ly_teach', ['steps', 'discuss', 'content', 'twocol', 'text', 'passage', 'vocab']], ['les.ly_pics', ['picture', 'fullpic', 'textpic', 'picprompt', 'video']]];
export function LayoutSheet({ k: { p, E, Slide, LAYOUT_LINE }, d, s, mode, onPick, onExample, onClose }) {
  const change = mode === 'change', name = x => LAYOUT_LINE[x] ? t(LAYOUT_LINE[x]) : x;
  const shown = x => change ? { ...s, layout: x } : E.normSlide({ layout: x, title: name(x), fmt: 2 });
  return <Sheet open wide title={change ? t('les.layout_for') : t('les.add_a_slide')} icon={<Icon name="plus" />} onClose={onClose} footer={<><span class="grow" /><Button onClick={onClose}>{t('common.cancel')}</Button></>}>
    {change && <p class="mute">{t('les.layout_keeps')}</p>}
    {GROUPS.map(([g, ks]) => <section><h3 class="sub">{t(g)}</h3><div class="looks">{ks.filter(x => E.LAYOUTS[x]).map(x => <button type="button" class={'look' + (change && x === s.layout ? ' on' : '')} aria-pressed={change ? String(x === s.layout) : undefined} onClick={() => { onPick(x); onClose(); }} data-layout={x}>
      <Slide slide={shown(x)} lesson={d} plan={p} width={164} /><span>{name(x)}</span></button>)}</div></section>)}
    {!change && <section><h3 class="sub">{t('les.from_examples')}</h3><Button size="sm" icon="image" onClick={onExample} data-focus="ex-slides">{t('les.pick_example')}</Button></section>}
  </Sheet>;
}

// Strong examples onto slides (src/planner/plexamples.js plxToSlides): one slide a page, after this one. A whole paper fills the slide
// (Full picture), an answer or part sits under a title. Kept by reference, as every example in the new app is (plan/examples.js).
export function ExampleSlides({ k: { E, at, i }, onClose }) {
  return <ExamplePicker open many onClose={onClose} onPick={async (refs, r, pages, label) => {
    onClose();
    const sizes = await Promise.all(refs.map(ref => exampleSize(ref).catch(() => ({ w: 16, h: 10 })))), many = refs.length > 1 || r.pages > 1;
    at(sl => refs.forEach((ref, j) => sl.splice(i + 1 + j, 0, { ...E.normSlide({ layout: r.kind === 'paper' ? 'fullpic' : 'picture', title: r.kind === 'paper' ? t('les.ex_slide_n', { name: label }) : t('les.ex_slide'), size: 28, fmt: 2 }),
      img: { src: ref, w: sizes[j].w, h: sizes[j].h, source: r.title + ' · ' + label + (many ? ', ' + t('plan.page_n', { n: pages[j] + 1 }) : '') } })), i + refs.length);
    toast(refs.length === 1 ? t('les.ex_added') : t('les.ex_added_n', { n: refs.length }));
  }} />;
}

// The editor's keys when no box has the cursor and nothing is open over it (src/planner/lessons.js editor keys), as slide editors
// have them: the arrows, Page Up and Page Down move between slides, Home and End go to the first and the last; Ctrl+D (Cmd on a
// Mac) duplicates the slide, Ctrl+M adds one after it, Ctrl+Up and Ctrl+Down move it; Ctrl+C copies it (Ctrl+V pastes it, in Drops
// above). With the keyboard on a thumbnail, Delete or Backspace removes that slide and Enter goes to its title.
// k: what the editor hands over, read at the moment a key comes.
export function SlideKeys({ n, i, setCur, k }) {
  // Where she is now, read when the key comes (two quick presses can arrive before the editor draws the first).
  const at = useRef(i); at.current = i;
  const K = useRef(k); K.current = { ...k, n, i };
  useEffect(() => {
    let keyed = 0;
    const key = e => {
      if (e.defaultPrevented || e.isComposing || typingIn(e.target) || overOpen()) return;
      const q = K.current, c = e.key, low = c.length === 1 ? c.toLowerCase() : c, onThumb = () => { const a = document.activeElement; return !!a && !!a.matches && a.matches('.ed-list .th'); };
      if (e.metaKey || e.ctrlKey) {
        if (e.altKey || e.shiftKey) return;
        if (low === 'c') { if (!picked()) { clipPut(q.s); keyed = Date.now(); toast(t('plan.copied')); } return; }   // the copy goes on: see copied below
        if (low === 'd') { e.preventDefault(); q.dup(); toast(t('plan.slide_duplicated')); }
        else if (low === 'm') { e.preventDefault(); q.add(); toast(t('plan.slide_added')); }
        else if (c === 'ArrowUp' || c === 'ArrowDown') { e.preventDefault(); q.move(c === 'ArrowUp' ? -1 : 1); }
        return;
      }
      if (e.altKey) return;
      if ((c === 'Delete' || c === 'Backspace') && onThumb()) { e.preventDefault(); if (q.n > 1) removeSlide(K, q.i); return; }
      if (c === 'Enter' && onThumb()) {
        e.preventDefault();
        const g = q.grid && q.grid.current, on = g && g.querySelector('.ed-stagewrap .slidebox .ls-ed[data-k="title"]'), f = g && g.querySelector('.ed-form [data-box="title"]');
        if (on) on.click(); else if (f) (f.matches('input,textarea') ? f : f.querySelector('input,textarea') || f).focus();
        return;
      }
      const dn = c === 'ArrowDown' || c === 'ArrowRight' || c === 'PageDown', up = c === 'ArrowUp' || c === 'ArrowLeft' || c === 'PageUp';
      if (!dn && !up && c !== 'Home' && c !== 'End') return;
      e.preventDefault(); at.current = c === 'Home' ? 0 : c === 'End' ? q.n - 1 : Math.max(0, Math.min(q.n - 1, at.current + (dn ? 1 : -1))); setCur(at.current);
    };
    // The browser's own copy (the keys, or its menu): the slide goes on the clipboard, as itself for this app and as its plain
    // words for anywhere else.
    const copied = e => {
      if (e.defaultPrevented || typingIn(e.target) || typingIn(document.activeElement) || overOpen() || picked() || !e.clipboardData) return;
      const cl = clipPut(K.current.s);
      try { e.clipboardData.setData('text/plain', cl.text); e.clipboardData.setData(SLIDE_TYPE, JSON.stringify(cl.slide)); e.preventDefault(); } catch { }
      if (Date.now() - keyed > 1000) toast(t('plan.copied'));
    };
    document.addEventListener('keydown', key); document.addEventListener('copy', copied);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('copy', copied); };
  }, []);
  return null;
}

// Typing on the slide itself, and the text tools above it (plan/onslide.jsx).
export { OnSlide, SlideTools } from '../plan/onslide.jsx';

// The bar right above the slide, as slide editors have it, so nothing about the slide needs a look away from it: the text tools; the
// text size of the box picked on the slide (or the slide's text) a step smaller or bigger through the sizes the timetable allows, and
// Biggest that fits when it runs over; the layout; and on a picture or video slide, its picture or link. Pressing any of them keeps
// the cursor in the box being typed in on the slide (the press never takes the keyboard), so the words change as she watches.
// k: what the editor hands over (the slide, the tools, the boxes on the slide and the one picked, and the editor's own size, fit,
// layout, picture and video doings).
export function StageBar({ live, R, k: { s, T, keys, box, sizeOf, setSize, fit, over, setLy, setVid, pickPic, host, LAYOUT_LINE } }) {
  const kk = keys.includes(box) ? box : keys.includes('body') ? 'body' : keys[0] || '';
  // the size it has now: set on the slide, the layout's usual one, or (a template's own) read off the slide as drawn
  let cur = kk ? sizeOf(kk) || T.boxUsual(s, kk) : 0;
  if (kk && !cur) { const el = host.current && host.current.querySelector('.slidebox .ls-slide [data-k="' + kk + '"]'); if (el) cur = Math.round(parseFloat(getComputedStyle(el).fontSize) / T.PT) || 0; }
  const list = kk ? T.boxSizes(s, kk).slice().sort((a, b) => a - b) : [];
  const up = cur ? list.find(v => v - cur > .01) : 0, dn = cur ? list.slice().reverse().find(v => cur - v > .01) : 0;
  const step = (icon, to, id) => <IconButton icon={icon} size="sm" label={to ? t('plan.text_size') + ': ' + t('plan.pt', { n: to }) : t('plan.text_size')} disabled={!to} onClick={() => setSize(kk, to)} data-stage={id} />;
  const name = LAYOUT_LINE[s.layout] ? t(LAYOUT_LINE[s.layout]) : s.layout;
  // a press anywhere on the bar keeps the keyboard where it is (on the slide's box being typed in); the keys still reach every control
  return <div class="ed-stagebar" onMouseDown={e => { if (!(e.target.closest && e.target.closest('input, select, textarea'))) e.preventDefault(); }}>
    <SlideTools live={live} R={R} />
    <span class="grow" />
    {kk && <span class="sbx" role="group" aria-label={t('plan.text_size')}>{step('minus', dn, 'smaller')}
      <span class="sbpt" title={t('plan.text_size')}>{cur ? t('plan.pt', { n: cur }) : t('edit.size_usual')}</span>{step('plus', up, 'bigger')}
      {over && over === kk && <Button size="sm" variant="quiet" onClick={() => fit(kk)} data-stage="fit">{t('edit.size_fit')}</Button>}</span>}
    {kk && <span class="sbsep" />}
    {/* the same doing as the Layout button on the shelf below the slide; this one, right above the slide and never moved by what
        the slide holds, is the one found first */}
    <Button size="sm" variant="quiet" icon="slides" onClick={() => setLy('change')} title={t('les.layout_for')} data-focus="layout" data-stage="layout">{words.layoutN(name)}</Button>
    {PIC.includes(s.layout) && <Button size="sm" variant="quiet" icon="image" onClick={pickPic} data-stage="picture">{s.img ? t('plan.replace_picture') : t('plan.choose_picture')}</Button>}
    {s.layout === 'video' && <Button size="sm" variant="quiet" icon="play" onClick={() => setVid(true)} data-stage="video">{s.video ? t('les.video_change') : t('les.video_add')}</Button>}
  </div>;
}

// What she wants on this slide, for the assistant and never shown (the slide's ask, src/planner/lessons.js), from the slide's actions.
export function AskSheet({ s, ai, onSave, onClose }) {
  const [v, setV] = useState(s.ask || '');
  return <Sheet open title={t('les.slide_ask', { name: ai })} icon={<Icon name="assist" />} onClose={onClose} typed={v} footer={<><span class="grow" /><Button onClick={closeTop}>{t('common.cancel')}</Button><Button variant="primary" onClick={() => { onSave(v.trim()); onClose(); }} data-focus="ask-save">{t('common.save')}</Button></>}>
    <TextBox label={t('les.slide_ask', { name: ai })} value={v} onInput={setV} rows={4} data-focus="slide-ask" autoFocus />
  </Sheet>;
}

// The editor's own words that live in the lesson lines (lesson.en.json), so the editor's route needn't carry that file.
export const words = { layoutN: name => t('les.layout_n', { name }), addLayout: () => t('les.add_layout'), openComments: n => t('les.open_comments', { n }), slideAsk: name => t('les.slide_ask', { name }) };
