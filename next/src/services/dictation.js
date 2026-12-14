// Loaded only on a mic press. One session is one edit, so neither tentative words nor individual
// recogniser fragments become saved comments or undo steps. Keyboard dictation is ordinary input.
import { listen } from './speech.js';
import { dictate } from './dictation-text.js';
import { getLocale, t } from '../i18n/t.js';
import { toast } from '../ui/overlay.jsx';
import { suggestion } from './dictation-review.js';

let current;
export function begin(job, done) {
  current?.finish();
  const { el, button, onInsert } = job;
  const lang = el.lang || el.parentElement?.closest('[lang]:not(html)')?.lang || getLocale();
  const plain = typeof job.value === 'string', phrases = [];
  let range = job.range, interim = '', ended = false, changed = false, observer, mic;
  if (!plain) {
    if (!el.isContentEditable) return done(true);
    if (!range || !el.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(el.lastElementChild?.matches('p,div,li') ? el.lastElementChild : el);
      range.collapse(false);
    }
  }
  const output = document.createElement('output');
  output.setAttribute('aria-live', 'polite');
  output.className = 'dictation-preview';
  output.dataset.raw = '';
  const valid = () => button.isConnected && el.isConnected && !el.disabled && !el.readOnly;
  const preview = () => {
    output.textContent = [dictate(phrases, '', '', lang), interim].filter(Boolean).join(' ');
    if (!output.textContent) return output.remove();
    if (!output.isConnected) (button.closest('dialog') || document.body).appendChild(output);
    const r = el.getBoundingClientRect();
    output.style.top = r.top > innerHeight - r.bottom ? '8px' : 'auto';
    output.style.bottom = output.style.top === 'auto' ? '8px' : 'auto';
    output.scrollTop = output.scrollHeight;
  };
  // Follow user edits, not focus. If an edit overlaps the selected text, never replace the new typing.
  const input = () => {
    changed = true;
    if (!plain) { range.collapse(false); return; }
    const old = job.value, next = el.value;
    let i = 0, j = 0;
    while (i < old.length && old[i] === next[i]) i++;
    while (j < old.length - i && j < next.length - i && old[old.length - 1 - j] === next[next.length - 1 - j]) j++;
    if (old.length - j <= job.a) { job.a += next.length - old.length; job.b += next.length - old.length; }
    else if (i < job.b) job.a = job.b = next.length - j;
    job.value = next;
  };
  const commit = () => {
    if (!phrases.length || !valid()) return;
    let before, after;
    if (plain) {
      if (job.value !== el.value) return; // replaced from outside (another record)
      before = el.value.slice(0, job.a); after = el.value.slice(job.b);
    } else {
      if (!el.contains(range.commonAncestorContainer)) return;
      const part = document.createRange();
      part.selectNodeContents(el); part.setEnd(range.startContainer, range.startOffset); before = part.toString();
      part.selectNodeContents(el); part.setStart(range.endContainer, range.endOffset); after = part.toString();
    }
    const text = dictate(phrases, before, after, lang);
    if (!text) return;
    let richNode;
    const put = () => {
      let inserted = false;
      const tag = e => { e.dictated = true; inserted = true; };
      el.addEventListener('input', tag, true);
      try {
        if (plain) {
          // Use the native undo stack only when the browser already has this exact selection.
          if (!changed && el.matches(':focus') && el.selectionStart === job.a && el.selectionEnd === job.b)
            document.execCommand('insertText', false, text);
          if (!inserted) el.setRangeText(text, job.a, job.b, changed ? 'preserve' : 'end');
        } else {
          const sel = getSelection();
          if (!changed && el.matches(':focus')) {
            sel.removeAllRanges(); sel.addRange(range);
            document.execCommand('insertText', false, text);
          }
          if (!inserted) {
            range.deleteContents();
            const fragment = document.createDocumentFragment();
            for (const [i, line] of text.split('\n').entries()) {
              if (i) fragment.append(document.createElement('br'));
              fragment.append(line);
            }
            const last = fragment.lastChild;
            if (fragment.childNodes.length === 1) richNode = last;
            range.insertNode(fragment); range.setStartAfter(last); range.collapse(true);
            if (!changed && sel.rangeCount && el.contains(sel.anchorNode)) { sel.removeAllRanges(); sel.addRange(range); }
          }
        }
        if (!inserted) el.dispatchEvent(new Event('input', { bubbles: true }));
      } finally { el.removeEventListener('input', tag, true); }
    };
    if (onInsert) onInsert(put); else put();
    if (!globalThis.Proofreader) return;
    if (!plain && !richNode) {
      const node = getSelection()?.anchorNode;
      if (node?.nodeType === 3 && el.contains(node) && node.data === text) richNode = node;
    }
    // Only offer a correction when the exact span can still be identified.
    const original = text.trim();
    let expected = text;
    const matches = () => valid() && !current && (plain ? el.value === before + expected + after :
      richNode && el.contains(richNode) && richNode.data === expected);
    if (!matches()) return;
    const replace = v => {
      if (!matches()) return false;
      if (plain) el.setRangeText(v, before.length, before.length + expected.length, 'end');
      else richNode.data = v;
      expected = v;
      el.dispatchEvent(Object.assign(new Event('input', { bubbles: true }), { dictated: true }));
      return true;
    };
    suggestion(globalThis.Proofreader, original, lang).then(fix => {
      if (!fix || !matches()) return;
      toast(original + ' → ' + fix, { ms: 20000, action: { label: t('dictate.apply'), run() {
        if (replace(text.replace(original, () => fix))) toast(t('dictate.applied'), { undo: () => replace(text) });
      } } });
    });
  };
  const pause = () => { if (phrases.length && !interim) phrases.at(-1).end = true; };
  const finish = (err, discard = false) => {
    if (ended) return;
    ended = true; current = null;
    observer?.disconnect(); output.remove();
    el.removeEventListener('input', input);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keys, true);
    window.removeEventListener('pagehide', leave);
    mic?.cancel();
    try {
      if (!discard) { interim = ''; pause(); commit(); }
    } finally { done(err); }
  };
  const leave = () => finish();
  const outside = e => { if (!button.contains(e.target) && !el.contains(e.target)) leave(); };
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
  window.addEventListener('pagehide', leave);
  observer = new MutationObserver(() => { if (!valid()) job.cancel(); });
  observer.observe(document.body, { childList: true, subtree: true });
  try {
    mic = listen({ lang, onEnd: finish, onPause: pause, onText: (words, mid) => {
      if (!valid()) return job.cancel();
      if (words.trim()) phrases.push({ words });
      interim = mid;
      preview();
    } });
    if (!mic) finish(true);
  } catch { finish(true); }
}
