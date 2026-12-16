// Shared hooks for screens that read Focus data (split from aside.jsx/start.jsx so Time and Settings > Focus do not pull
// the Focus aside/start panel).
import { useState, useEffect } from 'preact/hooks';
import { focusRead } from '../../students/focus.js';
import { onSaved } from '../../shared/saved.js';
import { onFocus } from './bus.js';

// Redrawn whenever the timer changes (the runner says so), and every half minute for the clock and the free periods.
export function useFocusTick() {
  const [, bump] = useState(0);
  useEffect(() => { const off = onFocus(() => bump(n => n + 1)), iv = setInterval(() => bump(n => n + 1), 30000); return () => { off(); clearInterval(iv); }; }, []);
}
// The timer's engine read once, and again after a save or a change in another window.
export function useFocusData() {
  const [v, set] = useState(null);
  useFocusTick();
  useEffect(() => {
    let live = true, tm = 0;
    const read = () => focusRead().then(x => live && set(x), e => console.error(e));
    const soon = () => { clearTimeout(tm); tm = setTimeout(read, 120); };
    read();
    const off = onSaved(soon), st = e => { if (!e.key || /^(gsp\.focusRun|gs\.focus|gs\.lib|gsp\.planTime)$/.test(e.key)) soon(); };
    window.addEventListener('storage', st);
    return () => { live = false; off(); window.removeEventListener('storage', st); clearTimeout(tm); };
  }, []);
  return v;
}
