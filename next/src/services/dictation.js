// Each final phrase goes through normal input immediately. Only tentative words stay in the mic.
import { listen } from './speech.js';
import { dictate, closingMark, pauseMark } from './dictation-text.js';
import { getLocale, t } from '../i18n/t.js';
import { toast } from '../ui/overlay.jsx';
import { suggestion } from './dictation-review.js';

let current;
export function begin(job, done) {
  current?.finish();
  const { el, button, onInsert } = job;
  const lang = el.lang || el.parentElement?.closest('[lang]:not(html)')?.lang || getLocale();
  const plain = typeof job.value === 'string', session = { dictation: true };
  let range = job.range, ended = false, changed = false, writing = false, observer, mic;
  let last = '', start, reviewable = true, paused = false;
  if (!plain) {
    if (!el.isContentEditable) return done(true);
    if (!range || !el.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(el.lastElementChild?.matches('p,div,li') ? el.lastElementChild : el);
      range.collapse(false);
    }
  }
  const output = document.createElement('span');
  output.setAttribute('aria-hidden', 'true');
  output.className = 'dictation-preview';
  output.dataset.raw = '';
  const preview = button.closest('.dfield') || button.closest('.pop')?.querySelector('.lbl') || button;
  const valid = () => button.isConnected && el.isConnected && !el.disabled && !el.readOnly;

  // Rebase our own caret after a hand edit. Never restore an earlier copy of the box.
  const input = () => {
    if (writing) return;
    changed = true; last = ''; reviewable = false;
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
    part.selectNodeContents(el); part.setEnd(range.startContainer, range.startOffset);
    const before = part.toString();
    part.selectNodeContents(el); part.setStart(range.endContainer, range.endOffset);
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
    const text = words ? mark + dictate([{ words }], before + mark, after, lang)
      : ours ? closingMark(before, after, lang) : '';
    if (!text) return;
    const put = () => {
      let inserted = false;
      const tag = e => { e.dictated = session; inserted = true; };
      el.addEventListener('input', tag, true);
      writing = true;
      try {
        if (plain) {
          if (/^[.,!?;:]/.test(text)) job.a -= before.match(/[ \t]*$/)[0].length;
          start ??= job.a;
          // Native undo where the browser already owns the right selection. Never focus to insert.
          if (!changed && el.matches(':focus') && el.selectionStart === job.a && el.selectionEnd === job.b)
            document.execCommand('insertText', false, text);
          if (!inserted) el.setRangeText(text, job.a, job.b, changed ? 'preserve' : 'end');
          job.value = el.value;
          job.a = job.b = Math.max(0, job.value.length - after.length - (text.endsWith(' ') ? 1 : 0));
          if (!changed) el.setSelectionRange(job.a, job.a);
        } else {
          const sel = getSelection();
          if (!changed && el.matches(':focus')) {
            sel.removeAllRanges(); sel.addRange(range);
            document.execCommand('insertText', false, text);
            if (inserted && sel.rangeCount) range = sel.getRangeAt(0).cloneRange();
          }
          if (!inserted) {
            range.deleteContents();
            const fragment = document.createDocumentFragment();
            for (const [i, line] of text.split('\n').entries()) {
              if (i) fragment.append(document.createElement('br'));
              fragment.append(line);
            }
            const tail = fragment.lastChild;
            range.insertNode(fragment); range.setStartAfter(tail); range.collapse(true);
            if (!changed && sel.rangeCount && el.contains(sel.anchorNode)) { sel.removeAllRanges(); sel.addRange(range); }
          }
        }
        if (!inserted) el.dispatchEvent(new Event('input', { bubbles: true }));
        last = text;
      } finally { writing = false; el.removeEventListener('input', tag, true); }
    };
    if (onInsert) onInsert(put); else put();
  };
  const review = () => {
    if (!globalThis.Proofreader || !reviewable || !plain || start == null || job.a <= start) return;
    const before = job.value.slice(0, start), text = job.value.slice(start, job.a), after = job.value.slice(job.a);
    const original = text.trim();
    let expected = text;
    const matches = () => valid() && !current && el.value === before + expected + after;
    const replace = v => {
      if (!matches()) return false;
      el.setRangeText(v, before.length, before.length + expected.length, 'end');
      expected = v;
      el.dispatchEvent(Object.assign(new Event('input', { bubbles: true }), { dictated: { dictation: true } }));
      return true;
    };
    suggestion(globalThis.Proofreader, original, lang).then(fix => {
      if (!fix || !matches()) return;
      toast(original + ' → ' + fix, { ms: 20000, action: { label: t('dictate.apply'), run() {
        if (replace(text.replace(original, () => fix))) toast(t('dictate.applied'), { undo: () => replace(text) });
      } } });
    });
  };
  const pause = () => { paused = !output.textContent && !!last; };
  const finish = (err, discard = false) => {
    if (ended) return;
    ended = true; current = null;
    observer?.disconnect(); output.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keys, true);
    window.removeEventListener('pagehide', leave, true);
    mic?.cancel();
    try { if (!discard && valid()) { insert(); if (!err) review(); } }
    finally { el.removeEventListener('input', input); done(err); }
  };
  const leave = () => finish();
  const outside = e => {
    if (button.contains(e.target) || el.contains(e.target)) return;
    // Saved comments can be added during dictation without firing input. insert() rechecks the actual value.
    if (button.closest('.pop')?.querySelector('.chips')?.contains(e.target) ||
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
      output.textContent = mid;
      if (mid) { preview.appendChild(output); output.scrollLeft = output.scrollWidth; } else output.remove();
    } });
    if (!mic) finish(true);
  } catch { finish(true); }
}
