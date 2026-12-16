// Each final phrase goes through normal input immediately. Only tentative words stay in the mic.
import { listen } from './speech.js';
import { dictate, closingMark, pauseMark } from './dictation-text.js';
import { getLocale } from '../i18n/t.js';

function lineAt(el, node) {
  while (node && node !== el && node.parentNode !== el) node = node.parentNode;
  return node?.matches?.('p,div,li') ? node : el;
}

// The slide and typed-notes serializers read one top-level element per line and ignore inline br tags.
// Split the current line at the insertion point, retaining any styled text after the caret.
function insertRange(el, range, text) {
  range.deleteContents();
  const lines = text.split('\n');
  let block = lineAt(el, range.startContainer);
  const structured = block !== el && block.matches('.rt,.tnp') && lines.length > 1;
  let suffix;
  if (structured) {
    const rest = range.cloneRange();
    rest.setEnd(block, block.childNodes.length);
    suffix = rest.extractContents();
  }
  for (const [i, line] of lines.entries()) {
    if (i && structured) {
      const next = document.createElement('div');
      next.className = block.matches('.tnp') ? 'tnp' : 'rt rt-p l0';
      block.after(next); block = next;
      range.setStart(block, 0); range.collapse(true);
    } else if (i) {
      const br = document.createElement('br');
      range.insertNode(br); range.setStartAfter(br); range.collapse(true);
    }
    const tail = document.createTextNode(line);
    range.insertNode(tail); range.setStartAfter(tail); range.collapse(true);
    if (structured && !block.textContent && !block.querySelector('br')) block.append(document.createElement('br'));
  }
  if (suffix) block.append(suffix);
}

let current;
export function begin(job, done) {
  current?.finish();
  const { el, button, onInsert } = job;
  const lang = el.lang || el.parentElement?.closest('[lang]:not(html)')?.lang || getLocale();
  const plain = typeof job.value === 'string', session = { dictation: true };
  let range = job.range, ended = false, changed = false, writing = false, observer, mic;
  let last = '', paused = false;
  if (!plain) {
    if (!el.isContentEditable) return done(true);
    if (!range || !el.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(el.lastElementChild?.matches('p,div,li') ? el.lastElementChild : el);
      range.collapse(false);
      const line = range.endContainer;
      if (line.lastChild?.nodeName === 'BR' && !line.textContent) { range.setStartBefore(line.lastChild); range.collapse(true); }
    }
  }
  const output = document.createElement('span');
  output.setAttribute('aria-hidden', 'true');
  output.className = 'dictation-preview';
  output.dataset.raw = '';
  const preview = button.closest('.dfield') || button.closest('.pop')?.querySelector('.lbl') || button;
  const field = preview.classList.contains('dfield');
  const maxHeight = el.style.maxHeight;
  const show = mid => {
    if (!mid) {
      output.textContent = ''; output.remove();
      if (field) el.style.maxHeight = maxHeight;
      return;
    }
    if (field && !output.isConnected) el.style.maxHeight = el.getBoundingClientRect().height + 'px';
    output.textContent = mid;
    if (!output.isConnected) preview.appendChild(output);
    output.scrollLeft = output.scrollWidth;
  };
  const valid = () => button.isConnected && el.isConnected && !el.disabled && !el.readOnly;

  // Rebase our own caret after a hand edit. Never restore an earlier copy of the box.
  const input = () => {
    if (writing) return;
    changed = true; last = '';
    if (!plain) { range.collapse(false); return; }
    const old = job.value, next = el.value;
    let i = 0, j = 0;
    while (i < old.length && old[i] === next[i]) i++;
    while (j < old.length - i && j < next.length - i && old[old.length - 1 - j] === next[next.length - 1 - j]) j++;
    if (old.length - j <= job.a) { job.a += next.length - old.length; job.b += next.length - old.length; }
    else if (i < job.b) job.a = job.b = next.length - j;
    job.value = next;
  };
  const context = () => {
    if (plain) return [el.value.slice(0, job.a), el.value.slice(job.b)];
    const part = document.createRange();
    part.selectNodeContents(lineAt(el, range.startContainer)); part.setEnd(range.startContainer, range.startOffset);
    const before = part.toString();
    part.selectNodeContents(lineAt(el, range.endContainer)); part.setStart(range.endContainer, range.endOffset);
    return [before, part.toString()];
  };
  const insert = words => {
    if (!valid() || (!plain && !el.contains(range.commonAncestorContainer))) return;
    if (plain && job.value !== el.value) input();
    const [before, after] = context();
    // A pause may only append to our own unchanged final phrase, and only with evidence from what follows.
    const ours = last && before.endsWith(last);
    const mark = paused && ours && words ? pauseMark(before, after, words, lang) : '';
    paused = false;
    let text = words ? mark + dictate([{ words }], before + mark, after, lang)
      : ours ? closingMark(before, after, lang) : '';
    if (!text) return;
    if (el.tagName === 'INPUT') text = text.replace(/\n+/g, ' ');
    const put = () => {
      let inserted = false;
      const tag = e => { e.dictated = session; inserted = true; };
      el.addEventListener('input', tag, true);
      writing = true;
      try {
        if (plain) {
          if (/^[.,!?;:]/.test(text)) job.a -= before.match(/[ \t]*$/)[0].length;
          // Native undo where the browser already owns the right selection. Never focus to insert.
          if (!changed && el.matches(':focus') && el.selectionStart === job.a && el.selectionEnd === job.b)
            document.execCommand?.('insertText', false, text);
          if (!inserted) el.setRangeText(text, job.a, job.b, changed ? 'preserve' : 'end');
          job.value = el.value;
          job.a = job.b = Math.max(0, job.value.length - after.length - (text.endsWith(' ') ? 1 : 0));
          if (!changed) el.setSelectionRange(job.a, job.a);
        } else {
          const sel = getSelection();
          if (!changed && el.matches(':focus') && !(text.includes('\n') && el.matches('.rtbox,.tned'))) {
            sel.removeAllRanges(); sel.addRange(range);
            document.execCommand?.('insertText', false, text);
            if (inserted && sel.rangeCount) range = sel.getRangeAt(0).cloneRange();
          }
          if (!inserted) {
            insertRange(el, range, text);
            if (!changed && sel.rangeCount && el.contains(sel.anchorNode)) { sel.removeAllRanges(); sel.addRange(range); }
          }
        }
        if (!inserted) el.dispatchEvent(new Event('input', { bubbles: true }));
        last = plain ? text : text.split('\n').at(-1);
      } finally { writing = false; el.removeEventListener('input', tag, true); }
    };
    if (onInsert) onInsert(put); else put();
  };
  const pause = () => { paused = !output.textContent && !!last; };
  const finish = (err, discard = false) => {
    if (ended) return;
    ended = true; current = null;
    observer?.disconnect(); show();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keys, true);
    window.removeEventListener('pagehide', leave, true);
    mic?.cancel();
    try { if (!discard && valid()) insert(); }
    finally { el.removeEventListener('input', input); done(err); }
  };
  const leave = () => finish();
  const outside = e => {
    if (button.contains(e.target) || el.contains(e.target)) return;
    // Saved comments can be added during dictation without firing input. insert() rechecks the actual value.
    const card = button.closest('.pop');
    if (card?.querySelector('.edgrip')?.contains(e.target) || card?.querySelector('.chips')?.contains(e.target) ||
      button.closest('.mk-cbox')?.nextElementSibling?.matches('.mk-cbank') && e.target.closest('.mk-cbank')) return;
    leave();
  };
  const keys = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') finish(null, true);
    else if (e.key === 'Enter' && !e.shiftKey && !button.contains(e.target)) leave();
  };
  current = job;
  job.finish = leave;
  job.cancel = () => finish(null, true);
  job.stop = () => mic?.stop();
  el.addEventListener('input', input);
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', keys, true);
  window.addEventListener('pagehide', leave, true);
  observer = new MutationObserver(() => { if (!valid()) job.cancel(); });
  observer.observe(document.body, { childList: true, subtree: true });
  try {
    mic = listen({ lang, onEnd: finish, onPause: pause, onText: (words, mid) => {
      if (!valid()) return job.cancel();
      if (words.trim()) insert(words);
      show(mid);
    } });
    if (!mic) finish(true);
  } catch { finish(true); }
}
