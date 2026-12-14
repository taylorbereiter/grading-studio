// Drive and the optional direct link use the same evidence and the
// same locked read / merge / in-place application on an open paper.
import { liveHistory } from '../engines/live-merge.js';
import { receiveWork } from '../students/write.js';
import { openHold } from '../app/openwork.js';
import { current } from '../app/router.js';

const history = liveHistory();
export const paperId = () => { const r = current(); return r.chunk === 'mark' && r.params.id; };
export const marking = () => !!paperId();
let screen, pending, timer, onClose;
export const liveScreen = async () => marking() && (screen ||= await import('../app/mark/live.js'));
export const activePaper = () => openHold()?.id === paperId() ? openHold() : null;
export function changePaper(resume) {
  const before = onClose;
  resetLive();
  if (before || marking()) (before || resume)();
}
export function afterClosing(resume) { onClose = resume; }
export function resetLive() {
  history.clear();
  clearTimeout(timer);
  pending = onClose = null;
}
export function rememberLive(out) {
  const id = paperId();
  if (!onClose) history.remember(id, out.work[id]);
}
export function planLive(A, B) {
  const id = paperId(), here = A.work[id];
  if (!id || !here) return {};
  const joined = history.combine(id, here, B.work[id]);
  if (joined) B.work = { ...B.work, [id]: joined };
  return { id, joined, before: JSON.stringify(here) };
}
export async function applyLive(b, row, live) {
  const ui = await liveScreen();
  if (!ui) return false;
  if (b.id !== live.id || !row.work || row.extra || row.setIn?.length || row.setBoth?.length) return;
  return receiveWork(b, prev => {
    if (b !== activePaper() || JSON.stringify(prev) !== live.before) return false;
    if (!ui.ready(b)) return false;
    return ui.prepare(b, prev, row.work);
  });
}

// While a stroke, a box, or a save is open, wait locally. No repeated
// media requests while the teacher is writing. Always re-read both
// copies when resuming. Changes of paper structure wait for closing.
export function deferLive(b, resume) {
  clearTimeout(timer);
  pending = b;
  let delay = 100;
  const wait = () => {
    if (b !== activePaper() || screen?.ready(b)) {
      pending = null;
      resume();
    } else timer = setTimeout(wait, delay = Math.min(2000, delay * 2));
  };
  timer = setTimeout(wait, 150);
}
export const waitingLive = () => !!pending && pending === activePaper() && !screen?.ready(pending);
