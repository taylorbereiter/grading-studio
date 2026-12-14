// Drive and the optional direct link use the same evidence and the
// same locked read / merge / in-place application on an open paper.
import { liveHistory, paperShape, validStudent, validVector } from '../engines/live-merge.js';
import { mergeWork } from '../engines/merge.js';
import { receiveWork } from '../students/write.js';
import { openHold, closingWork } from '../app/openwork.js';
import { current } from '../app/router.js';
import { connected, clearStatus } from '../app/mark/live-state.js';

const history = liveHistory();
export const paperId = () => { const r = current(); return r.chunk === 'mark' && r.params.id; };
export const marking = () => !!paperId();
let screen, pending, timer, onClose, connection, shape;
export const liveScreen = async () => marking() && (screen ||= await import('../app/mark/live.js'));
export function activePaper() {
  const b = openHold();
  return b && !closingWork() && b.id === paperId() ? b : null;
}
export function changePaper(resume) {
  const before = onClose || pending?.resume;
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
    if (shape != null) connection?.drain?.();
  }
}
export function planLive(A, B) {
  const id = paperId(), here = A.work[id];
  if (!id || !here) return {};
  const there = B.work[id];
  for (const work of [here, there]) if (work && !Object.values(work.s).every(validStudent)) throw new Error('Unreadable student record');
  const joined = history.combine(id, here, there);
  if (joined) B.work = { ...B.work, [id]: joined };
  return { id, joined, there, before: JSON.stringify(here) };
}
export async function applyLive(b, row, live, check) {
  const ui = await liveScreen();
  if (!ui || b !== activePaper()) return false;
  if (b.id !== live.id || !row.work || row.extra || row.setIn?.length || row.setBoth?.length) return;
  const taken = await receiveWork(b, prev => {
    check();
    if (b !== activePaper() || JSON.stringify(prev) !== live.before) return false;
    if (!ui.ready(b)) return false;
    return ui.prepare(b, prev, row.work);
  });
  if (taken) {
    // If our upload loses a race, the received record can be the exact
    // parent of the other writer's next change.
    if (live.joined) for (const [student, record] of Object.entries(live.there.s)) {
      if (record !== live.joined.s[student]) history.note({ batch: b.id, shape: paperShape(live.there), student, record });
    }
    pokeLive();
  }
  return taken;
}

// While a stroke, a box, or a save is open, wait locally. No repeated
// media requests while the teacher is writing. Always re-read both
// copies when resuming. Changes of paper structure wait for closing.
export function deferLive(b, resume) {
  clearTimeout(timer);
  pending = { b, resume };
  let delay = 100;
  const wait = () => {
    if (!waitingLive()) {
      pending = null;
      resume();
    } else timer = setTimeout(wait, delay = Math.min(2000, delay * 2));
  };
  timer = setTimeout(wait, 150);
}
export function waitingLive() {
  if (!pending || pending.b !== activePaper()) return false;
  try { return !screen?.ready(pending.b); }
  catch { return false; }  // retry through the full sync's read-error handling
}

function accepts({ student, record, v } = {}) {
  const g = record?.g;
  return typeof student === 'string' && student && !Object.hasOwn(Object.prototype, student) &&
    validVector(v) && JSON.stringify(v) === JSON.stringify(record?.v) &&
    validStudent(record) && record.f && Array.isArray(g?.rubric) && typeof g.comment === 'string';
}

// The transport knows nothing about work. Offer a single versioned record
// to the SAME merge as Drive. No acknowledgements, operations or side log:
// old messages lose by order, conflicts wait for the full-file choices,
// and a dropped message will turn up again in the durable copy.
function listen(link, ui, enabled, syncSoon) {
  const report = () => connected(enabled() && link.state() === 'direct');
  const unwatch = link.onState?.(report);
  report();
  const active = () => shape != null && enabled() && link.state() === 'direct' && !onClose && activePaper();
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
        if (shape == null) break;
        const msg = queue[0], b = active();
        if (!b || b.id !== msg.batch || !b.students.some(s => s.key === msg.student)) { queue.shift(); continue; }
        if (!ui.ready(b)) break;
        let record;
        const applied = await receiveWork(b, prev => {
          if (stopped || b !== active() || paperShape(prev) !== msg.shape) return;
          if (!ui.ready(b)) return false;
          const key = msg.student, here = prev.s[key];
          const remote = { ...prev, s: { [key]: msg.record } };
          const incoming = history.combine(b.id, prev, remote) || remote;
          // Only this student's vector was sent. Avoid hashing everyone
          // else's papers or merging any settings on a pen stroke.
          const merged = mergeWork({ s: here ? { [key]: here } : {} }, { s: incoming.s });
          if (merged.ask.length || !merged.toA) return;
          record = merged.work.s[key];
          const data = { ...prev, t: Date.now(), s: { ...prev.s, [key]: record } };
          return ui.prepare(b, prev, data, key);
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
      if (queue.length && shape != null && !stopped) {
        retry = setTimeout(drain, delay);
        delay = Math.min(250, delay * 2);
      } else delay = 40;
    }
  }
  const unlisten = link.onRecord(msg => {
    if (stopped || !msg || msg.batch !== paperId() || !accepts(msg)) return;
    // Bound the memory used behind a long edit. The fallback is a normal
    // sync even if we must skip an intermediate snapshot.
    if (queue.length >= 16) queue.splice(1, 1);
    queue.push(msg);
    drain();
  });
  return {
    drain,
    stop() { stopped = true; clearTimeout(retry); off(); unwatch?.(); unlisten?.(); link.stop(); },
  };
}

export function pokeLive(signal) {
  try { connection?.link?.poke?.(signal); } catch (e) { console.warn(e); }
}
export async function startLive(enabled, syncSoon) {
  if (connection || !marking() || !enabled()) return;
  const session = connection = { stop() {} };
  try {
    const [ui, transport] = await Promise.all([liveScreen(), import('./live-transport.js')]);
    if (session !== connection || !ui) return;
    session.link = transport.connect();
    Object.assign(session, listen(session.link, ui, enabled, syncSoon));
    session.link.start?.();
  } catch (e) {
    if (session === connection) { session.stop(); connection = null; }
    console.warn(e);
  }
}
