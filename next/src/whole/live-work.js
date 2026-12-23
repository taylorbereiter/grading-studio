// Drive and the optional direct link use the same evidence and the
// same locked read / merge / in-place application on an open paper.
import { liveHistory, paperShape, studentShape, validStudent, validVector } from '../engines/live-merge.js';
import { mergeWork } from '../engines/merge.js';
import { receiveWork } from '../students/write.js';
import { openHold, closingWork } from '../app/openwork.js';
import { current } from '../app/router.js';
import { connected, clearStatus, needsClose, status } from '../app/mark/live-state.js';

const history = liveHistory();
export const paperId = () => { const r = current(); return r.chunk === 'mark' && r.params.id; };
export const marking = () => !!paperId();
export const direct = () => status().direct;
let screen, pending, onClose, connection, shape, students;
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
export function afterClosing(resume) { onClose = resume; needsClose(true); }
export function resetLive() {
  connection?.stop();
  connection = shape = students = null;
  clearStatus();
  history.clear();
  pending?.off();
  pending = onClose = null;
}
export function rememberLive(out) {
  const id = paperId();
  // A later local edit may have defeated a pending deletion.
  onClose = null;
  needsClose(false);
  history.remember(id, out.work[id]);
  shape = id && out.work[id] && paperShape(out.work[id]);
  students = out.work[id]?.s;
  if (shape != null) connection?.drain?.();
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
  // Files that came, and what was looked at on the pages, are read on opening.
  if (b.id !== live.id || !row.work || row.extra || row.setIn?.includes('scan')) return;
  const taken = await receiveWork(b, prev => {
    check();
    if (b !== activePaper() || JSON.stringify(prev) !== live.before) return false;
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

// What only this device changed still goes up while a change from the other
// one waits: this device's newer records on top of Drive's own copy. A
// student who changed in both places stays as Drive has them, and nothing
// goes up under a rubric or a list of files Drive doesn't have.
export function ownNews(here, there, rows) {
  const shape = paperShape(here), ours = rows.filter(r => r.pick === 'a' && r.by === 'order');
  if (!there || !ours.length || shape !== paperShape(there)) return there;
  const s = { ...there.s };
  for (const { key } of ours) {
    s[key] = here.s[key];
    history.note({ batch: paperId(), shape, student: key, record: here.s[key] });
  }
  return { ...there, s, t: Math.max(here.t || 0, there.t || 0) };
}

// While a stroke, a box, or a save is open, wait locally. No repeated
// media requests while the teacher is writing. Always re-read both
// copies when resuming. Changes of paper structure wait for closing.
// keys: the students the change is about.
export function deferLive(b, resume, keys) {
  pending?.off();
  const wait = () => {
    try { if (b === activePaper() && !screen.ready(b, keys)) return; }
    catch {}  // retry through the full sync's read-error handling
    clearDeferred();
    resume();
  };
  const off = screen.wakeOnChange(wait);
  const timer = setTimeout(wait, 150);
  pending = { resume, off() { clearTimeout(timer); off(); } };
}
export function clearDeferred() {
  pending?.off();
  pending = null;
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
function listen(link, ui, enabled, events) {
  const report = () => {
    const was = direct();
    connected(enabled() && link.state() === 'direct');
    if (was && !direct()) events.lost();
  };
  const unwatch = link.onState?.(report);
  report();
  const active = () => shape != null && enabled() && link.state() === 'direct' && !onClose && activePaper();
  const off = ui.publish(active, key => key == null ? shape : studentShape(students?.[key]), message => {
    history.note(message);
    try { link.send(message); } catch (e) { console.warn(e); }
  });
  const queue = [];
  let running, retry, stopped;
  async function drain() {
    if (running || stopped) return;
    running = true;
    retry?.(); retry = null;
    let msg;
    const done = () => queue.splice(queue.indexOf(msg), 1);
    try {
      while (!stopped && queue.length) {
        if (shape == null) break;
        // A box in use holds back its own student. The others' records go
        // past, each student's still in the order they came.
        const b = active();
        msg = queue[b ? queue.findIndex(m => ui.ready(b, [m.student])) : 0];
        if (!msg) break;
        // Partners share one grade: one of them alone would be overwritten by the other's older one, so Drive brings them together.
        if (!b || b.id !== msg.batch || !b.students.some(s => s.key === msg.student) || b.groups?.some(g => g.k.includes(msg.student))) { done(); continue; }
        let record;
        const applied = await receiveWork(b, prev => {
          if (stopped || b !== active() || paperShape(prev) !== msg.shape) return;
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
        if (applied === false) break;   // something began during the read
        if (applied && !stopped) {
          history.note(msg);
          if (record !== msg.record) history.note({ ...msg, record });
          events.received();
        }
        done();
      }
    } catch (e) { console.warn(e); if (msg) done(); }
    finally {
      running = false;
      if (queue.length && shape != null && !stopped) {
        retry = ui.wakeOnChange(drain);
      }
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
    stop() { stopped = true; retry?.(); off(); unwatch?.(); unlisten?.(); link.stop(); },
  };
}

export function pokeLive(signal) {
  try { connection?.link?.poke?.(signal); } catch (e) { console.warn(e); }
}
export async function startLive(enabled, events) {
  if (connection || !marking() || !enabled()) return;
  const session = connection = { stop() {} };
  try {
    const [ui, transport] = await Promise.all([liveScreen(), import('./live-transport.js')]);
    if (session !== connection || !ui) return;
    session.link = transport.connect();
    Object.assign(session, listen(session.link, ui, enabled, events));
    session.link.start?.();
  } catch (e) {
    if (session === connection) { session.stop(); connection = null; }
    console.warn(e);
  }
}
