// Typing on the slide itself (src/planner/lessons.js startEdit, editorCommit, onLessonsKey; rich.js rtEditor): each box on the big
// slide in the editor can be clicked, or reached with Tab and opened with Enter, and typed in where it is, at the slide's own size,
// font and place. The box is laid over the slide exactly where the Planner's own drawing puts it (the slide is drawn scaled, so the
// box is scaled the same way and its lines break where the slide's do); what is typed goes into the lesson's own fields with every
// key, through the editor's setSlide, so the boxes beside the slide follow, undo takes it back and the save is the editor's.
//   Escape (or Enter in a one-line box) ends typing and leaves the keyboard on the box; Tab in a one-line box goes on typing in the
//   next box (Shift+Tab the one before);
//   in the slide's text, Tab indents and the text tools and their keys work as they do beside the slide (plan/richbox.jsx).
//   The picture box chooses a picture (lesson-edit2.jsx Drops), the video box opens the video link.
// Loaded with the editor's second part (lesson-edit2.jsx), so the editor's first part stays inside its budget. The planner's tools (T)
// and the text box's own reading, writing, keys and tools (R, plan/richbox.jsx) come in from the editor, so this part carries none.
import { h, Fragment } from 'preact';
import { useState, useRef, useLayoutEffect, useEffect } from 'preact/hooks';
import { t } from '../../i18n/t.js';
import './edit-lines.js';
import './les-lines.js';
import './lines.js';

// The boxes with the Planner's formatting (rich.js RT_KEYS); the others are plain lines, as the Planner types them in a text area.
const RICH = ['body', 'body2', 'foot'];
const TEXT = [...RICH, 'title', 'sub', 'source', 'tag', 'h1', 'h2', 'cite', 'word', 'pos'];
const NAME = { img: 'plan.picture', video: 'les.video', source: 'plan.picture_source' };
const PH = { title: 'edit.ph_title', body: 'edit.ph_text', img: 'edit.ph_pic', video: 'edit.ph_video', source: 'edit.ph_source' };
// What a box shows of the slide, and the change to the slide that typing it makes (lessons.js editorCommit). sub0: the title
// slide's subtitle when she typed none (the classes and the dates), kept as no subtitle of her own.
const valueOf = (s, k, sub0) => k === 'title' ? s.title || '' : k === 'source' ? (s.img && s.img.source) || '' : k === 'sub' ? s.body || sub0 : s[k] || '';
function patchOf(s, k, v, sub0) {
  if (k === 'title') return { title: v.replace(/\n+/g, ' ') };
  if (k === 'source') return { img: { ...s.img, source: v.replace(/\n+/g, ' ') } };
  if (k === 'sub' || k === 'body') return { body: k === 'sub' && v === sub0 ? '' : v };
  return { [k]: (RICH.includes(k) ? v.trim() && v : v.replace(/\n+/g, ' ')) || undefined };
}
const boxes = host => [...host.querySelectorAll('.slidebox .ls-ed[data-k]')];
const textOf = el => el ? [...el.childNodes].map(n => n.nodeType === 3 ? n.nodeValue : n.tagName === 'BR' ? '\n' : n.textContent).join('') : '';

// One box being typed in, over its place on the slide.
function Typing({ host, k, s, E, T, R, d, at, live, onPatch, onEnd }) {
  const rich = RICH.includes(k), el = useRef(), root = useRef(), lk = useRef(), last = useRef(null), P = useRef();
  const base = () => host.current && host.current.querySelector('.slidebox [data-k="' + k + '"]');
  const sub0 = useRef(null);
  if (sub0.current == null) { sub0.current = ''; if (k === 'sub') try { const x = document.createElement('div'); x.innerHTML = E.slideHtml({ ...s, body: '' }, d, false); sub0.current = textOf(x.querySelector('.ls-sub')); } catch { } }
  P.current = { s, onPatch };
  const value = valueOf(s, k, sub0.current);
  // Laid exactly over the box: the slide's scale, the look's colors and fonts, the box's own classes and place.
  const grow = () => { const e = el.current; if (rich || !e) return; const b = base(); e.style.height = b ? b.style.height || '' : ''; if (e.scrollHeight > e.clientHeight) e.style.height = e.scrollHeight + 'px'; };
  const place = () => {
    const b = base(), sb = host.current && host.current.querySelector('.slidebox'), l0 = sb && sb.querySelector('.ls-lk'); if (!b || !sb) return;
    root.current.style.transform = 'scale(' + sb.clientWidth / 1280 + ')';
    if (l0) { lk.current.className = l0.className; lk.current.setAttribute('style', l0.getAttribute('style') || ''); }
    el.current.className = (rich ? 'ls-rted ' : 'ls-ta ') + b.className.replace(/\bls-ed\b/, '');
    el.current.setAttribute('style', b.getAttribute('style') || '');
    grow();
  };
  const show = () => live.current.show && live.current.show(rich ? R.rtState(el.current) : {}, rich);
  const put = v => { const e = el.current; if (rich) e.innerHTML = T.rtHtml(v, true) || R.rtEmpty(); else { e.value = v; grow(); } last.current = v; };
  const changed = () => {
    const e = el.current, p = patchOf(P.current.s, k, rich ? R.rtValue(e) : e.value, sub0.current), now = valueOf({ ...P.current.s, ...p }, k, sub0.current);
    last.current = now; if (!rich) { if (e.value !== now) e.value = now; grow(); }
    P.current.onPatch(p); show();
  };
  // Set up before the page is painted, so keys typed straight after the click land in the box.
  useLayoutEffect(() => {
    const e = el.current, want = live.current.want || {}; live.current.want = null;
    place(); put(value); e.focus({ preventScroll: true });
    const sel = getSelection(), r = document.createRange();
    if (rich) {
      const hit = at && !want.cmd && document.caretRangeFromPoint && document.caretRangeFromPoint(at.x, at.y);
      if (hit && e.contains(hit.startContainer)) { r.setStart(hit.startContainer, hit.startOffset); r.collapse(true); } else { r.selectNodeContents(e); if (!want.cmd) r.collapse(false); }
      sel.removeAllRanges(); sel.addRange(r);
    } else e.setSelectionRange(e.value.length, e.value.length);
    if (want.text) { if (rich) document.execCommand('insertText', false, want.text); else e.setRangeText(want.text, e.value.length, e.value.length, 'end'); changed(); }
    if (want.cmd && rich) { R.rtRun(e, want.cmd); changed(); }
    live.current.typing = { el: e, rich, changed };
    show();
    return () => { if (live.current.typing && live.current.typing.el === e) { live.current.typing = null; live.current.show && live.current.show({}, false); } };
  }, []);
  // Each drawing: kept over its box (a new text size, the box moved), and a change that came from elsewhere (undo, the box beside
  // the slide, another window) shown, never one typed here that is only on its way.
  useLayoutEffect(() => { place(); if (value !== last.current) put(value); });
  const blur = e => {
    const to = e && e.relatedTarget;
    if (to && to.closest && to.closest('.slidetools, .ed-stagebar, .edframe')) return;
    setTimeout(() => { const e2 = el.current, a = document.activeElement; if (e2 && a !== e2 && !(a && a.closest && a.closest('.slidetools, .ed-stagebar, .edframe'))) onEnd(); }, 0);
  };
  const key = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return onEnd(k); }
    if (rich) { if (R.rtKeys(e, el.current)) changed(); return; }
    if (e.key === 'Enter') { e.preventDefault(); return onEnd(k); }
    if (e.key === 'Tab') {   // straight on to typing in the box before or after it on the slide, as slide editors do
      const all = boxes(host.current), j = all.findIndex(b => b.dataset.k === k) + (e.shiftKey ? -1 : 1);
      if (all[j]) { e.preventDefault(); onEnd(all[j].dataset.k, true); }
    }
  };
  const common = { ref: el, 'data-k': k, spellcheck: true, 'aria-label': t(NAME[k] || BOX_LINE[k] || 'edit.box_body'), onBlur: blur, onKeyDown: key, onInput: changed, onKeyUp: show, onMouseUp: show };
  return <div class="ls-slide edtype" ref={root} data-raw><div ref={lk}>
    {rich ? <div contentEditable="true" role="textbox" aria-multiline="true" onPaste={e => { if (R.rtPaste(e)) changed(); }} {...common} /> : <textarea rows={1} {...common} />}
  </div></div>;
}
const BOX_LINE = { title: 'edit.box_title', body: 'edit.box_body', body2: 'edit.box_body2', sub: 'edit.box_sub', tag: 'edit.box_tag', foot: 'edit.box_foot', h1: 'edit.box_h1', h2: 'edit.box_h2', cite: 'edit.box_cite', word: 'edit.box_word', pos: 'edit.box_pos' };

// The boxes on the slide: named, reached with Tab, an empty one saying what to do, and the one clicked typed in.
// k: { s, d, E, T, R, setSlide, setBox, setVid } from the editor, read at the moment. live: shared with the text tools above the slide.
export function OnSlide({ host, live, k }) {
  const K = useRef(k); K.current = k;
  const [ty, setTy] = useState(null), n = useRef(0), back = useRef('');
  // Switching slides closes any open on-slide editor cleanly so it never bleeds onto the new slide.
  useEffect(() => { setTy(null); }, [k.s && k.s.id]);
  const start = (key, o) => { const { s } = K.current; if (!TEXT.includes(key) || (key === 'source' && !s.img)) return; if (K.current.setBox) K.current.setBox(key); live.current.want = o && (o.text || o.cmd) ? o : null; setTy({ k: key, id: ++n.current, at: o && o.x != null ? o : null }); };
  live.current.start = cmd => { const b = host.current && host.current.querySelector('.slidebox .ls-ed[data-k="body"]:not(.ls-sub), .slidebox .ls-ed[data-k="body2"]'); if (b) start(b.dataset.k, { cmd }); };
  // Ends this box's typing (and no newer one's); with a box's key, the keyboard goes to that box on the slide, or (go) typing goes
  // straight on in it when it is a box of words (a picture or video box keeps the keyboard, to be opened with Enter).
  const end = (id, to, go) => { const { s } = K.current; if (go && TEXT.includes(to) && !(to === 'source' && !s.img)) return start(to); setTy(c => (c && c.id === id ? null : c)); if (to) back.current = to; };
  useLayoutEffect(() => {
    const el = host.current; if (!el) return;
    const click = e => {
      const b = e.target.closest && e.target.closest('.slidebox .ls-ed[data-k]');
      if (!b) { if (e.target.closest && e.target.closest('.slidebox') && !e.target.closest('.edframe') && K.current.setBox) K.current.setBox(''); return; }
      if (b.dataset.k === 'video') return K.current.setVid(true);
      // the whole slide comes into view (with the room round it for the box's frame), however far down the page she was; the
      // place clicked moves with it, so the cursor still goes where she clicked
      const desk = el.closest('.ed-desk') || el, r0 = b.getBoundingClientRect(); if (desk.scrollIntoView) desk.scrollIntoView({ block: 'nearest' });
      const r1 = b.getBoundingClientRect();
      start(b.dataset.k, { x: e.clientX + r1.left - r0.left, y: e.clientY + r1.top - r0.top });
    };
    const key = e => {
      const b = e.target; if (!b.matches || !b.matches('.slidebox .ls-ed[data-k]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const media = b.dataset.k === 'img' || b.dataset.k === 'video';
      if (e.key === 'Enter' || (media && e.key === ' ')) { e.preventDefault(); return media ? b.click() : start(b.dataset.k); }
      // a letter typed on a box starts typing in it with that letter (and never reaches the page's one-key shortcuts)
      if (e.key.length === 1 && e.key !== ' ' && !media) { e.preventDefault(); e.stopPropagation(); start(b.dataset.k, { text: e.key }); }
    };
    el.addEventListener('click', click); el.addEventListener('keydown', key);
    return () => { el.removeEventListener('click', click); el.removeEventListener('keydown', key); };
  }, [host.current]);
  useLayoutEffect(() => {
    const el = host.current; if (!el) return;
    for (const b of boxes(el)) {
      const key = b.dataset.k, ph = b.querySelector('.ls-ph');
      b.tabIndex = 0; b.setAttribute('role', 'button'); b.setAttribute('aria-label', t(NAME[key] || BOX_LINE[key] || 'edit.box_body'));
      if (ph) ph.textContent = t(PH[key] || BOX_LINE[key] || 'edit.ph_text');
    }
    if (back.current && !ty) { const b = el.querySelector('.slidebox [data-k="' + back.current + '"]'); back.current = ''; if (b) b.focus({ preventScroll: true }); }
  });
  const { s, d, E, T, R, setSlide } = k;
  return ty && <>
    <style>{'.ed-stagewrap .slidebox [data-k="' + ty.k + '"]{visibility:hidden}'}</style>
    <Typing key={ty.id} host={host} k={ty.k} s={s} d={d} E={E} T={T} R={R} at={ty.at} live={live} onPatch={p => setSlide(p)} onEnd={(to, go) => end(ty.id, to, go)} />
  </>;
}

// The text tools above the slide (rich.js rtToolHtml, always there and lit while the slide's text is being typed in): on the box
// being typed in, or with none, on all of the slide's text.
export function SlideTools({ live, R }) {
  const [on, setOn] = useState({}), [lit, setLit] = useState(false);
  live.current.show = (o, l) => { setOn(o); setLit(l); };
  const run = cmd => { const ty = live.current.typing; if (ty && ty.rich) { R.rtRun(ty.el, cmd); ty.changed(); } else if (live.current.start) live.current.start(cmd); };
  return <div class={'slidetools' + (lit ? ' live' : '')}><R.RtTools on={on} run={run} label={t('edit.box_tools')} rove data-focus="slide-tools" /></div>;
}
