// Drive and the optional direct link use the same evidence and the
// same locked read / merge / in-place application on an open paper.
import { liveHistory, paperShape, validVector } from '../engines/live-merge.js';
import { mergeWork } from '../engines/merge.js';
import { receiveWork } from '../students/write.js';
import { openHold } from '../app/openwork.js';
import { current } from '../app/router.js';
import { connected, clearStatus } from '../app/mark/live-state.js';

const history = liveHistory();
export const paperId = () => { const r = current(); return r.chunk === 'mark' && r.params.id; };
export const marking = () => !!paperId();
let screen, pending, timer, onClose, connection, shape;
export const liveScreen = async () => marking() && (screen ||= await import('../app/mark/live.js'));
export const activePaper = () => openHold()?.id === paperId() ? openHold() : null;
export function changePaper(resume) {
  const before = onClose;
  resetLive();
  if (before || marking()) (before || resume)();
}
export function afterClosing(resume) { onClose = resume; }
export function resetLive() {
  connection?.stop();
  connection = shape = null;
  clearStatus();
  history.clear();
  clearTimeout(timer);
  pending = onClose = null;
}
export function rememberLive(out) {
  const id = paperId();
  if (!onClose) {
    history.remember(id, out.work[id]);
    shape = id && out.work[id] && paperShape(out.work[id]);
  }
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

const map = x => x && typeof x === 'object' && !Array.isArray(x);
function accepts({ student, record, v } = {}) {
  const g = record?.g;
  return typeof student === 'string' && student && !Object.hasOwn(Object.prototype, student) &&
    validVector(v) && JSON.stringify(v) === JSON.stringify(record?.v) &&
    map(g) && Array.isArray(g.rubric) && typeof g.comment === 'string' &&
    map(record.f) && Object.values(record.f).every(pages => map(pages) &&
      Object.entries(pages).every(([n, marks]) => /^\d+$/.test(n) && Array.isArray(marks) && marks.every(map)));
}

// The transport knows nothing about work. Offer a single versioned record
// to the SAME merge as Drive. No acknowledgements, operations or side log:
// old messages lose by order, conflicts wait for the full-file choices,
// and a dropped message will turn up again in the durable copy.
function listen(link, ui, enabled, syncSoon) {
  const report = () => connected(enabled() && link.state() === 'direct');
  const unwatch = link.onState?.(report);
  report();
  const active = () => enabled() && link.state() === 'direct' && !onClose && activePaper();
  const off = ui.publish(active, () => shape, message => {
    history.note(message);
    try { link.send(message); } catch (e) { console.warn(e); }
  });
  const queue = [];
  let running, retry, stopped, delay = 40;
  async function drain() {
    if (running || stopped) return;
    running = true;
    clearTimeout(retry);
    try {
      while (!stopped && queue.length) {
        const msg = queue[0], b = active();
        if (!b || b.id !== msg.batch || !b.students.some(s => s.key === msg.student)) { queue.shift(); continue; }
        if (!ui.ready(b)) break;
        let record;
        const applied = await receiveWork(b, prev => {
          if (stopped || b !== active() || paperShape(prev) !== msg.shape) return;
          if (!ui.ready(b)) return false;
          const remote = { ...prev, s: { [msg.student]: msg.record } };
          const merged = mergeWork(prev, history.combine(b.id, prev, remote) || remote);
          if (merged.ask.length || !merged.toA) return;
          record = merged.work.s[msg.student];
          merged.work.t = Date.now();
          return ui.prepare(b, prev, merged.work);
        });
        if (applied === false) break;
        if (applied && !stopped) {
          history.note(msg);
          if (record !== msg.record) history.note({ ...msg, record });
          syncSoon();
        }
        queue.shift();
      }
    } catch (e) { console.warn(e); queue.shift(); }
    finally {
      running = false;
      if (queue.length && !stopped) {
        retry = setTimeout(drain, delay);
        delay = Math.min(250, delay * 2);
      } else delay = 40;
    }
  }
  link.onRecord(msg => {
    if (stopped || !msg || msg.batch !== paperId() || !accepts(msg)) return;
    // Bound the memory used behind a long edit. The fallback is a normal
    // sync even if we must skip an intermediate snapshot.
    if (queue.length >= 16) queue.splice(1, 1);
    queue.push(msg);
    drain();
  });
  return () => { stopped = true; clearTimeout(retry); off(); unwatch?.(); link.stop(); };
}

export async function startLive(enabled, syncSoon) {
  if (connection || !marking() || !enabled() || shape == null) return;
  const session = connection = { stop() {} };
  try {
    const [ui, transport] = await Promise.all([liveScreen(), import('./live-transport.js')]);
    if (session !== connection || !ui) return;
    session.stop = listen(transport.connect(), ui, enabled, syncSoon);
  } catch (e) {
    if (session === connection) connection = null;
    console.warn(e);
  }
}
