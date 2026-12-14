// Undo and redo remember whole pages and grades. Carry a remote change
// through those snapshots without adding a step to the teacher's list.
// Match equal marks by occurrence, including a stamp used twice.
const key = m => JSON.stringify(m);
function pool(marks) {
  const map = new Map();
  for (const m of marks) {
    const k = key(m);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(m);
  }
  return m => map.get(key(m))?.shift();
}

// Retain objects the selection or another tool still points at.
export function retain(current, incoming) {
  const take = pool(current);
  return incoming.map(m => take(m) || m);
}

function pageStep(current, incoming, before) {
  const take = pool(current), restored = new Set(before.filter(m => !take(m)));
  const kept = pool(before), seen = pool(current);
  let undone = 0;
  const result = incoming.filter(m => {
    if (!seen(m) || kept(m)) return true;
    undone++;
    return false;
  });
  // A local move we could no longer undo (its result was itself erased
  // or moved elsewhere) must not bring back the old position as a copy.
  const changed = current.length - before.length + restored.size;
  if (undone === changed && restored.size) {
    // Put erased ink back in its original drawing order relative to
    // surviving ink, including highlights beneath a handwritten note.
    const present = pool(result);
    let at = 0;
    for (const m of before) {
      if (restored.has(m)) result.splice(at++, 0, m);
      else {
        const found = present(m);
        if (found) at = result.indexOf(found) + 1;
      }
    }
  }
  return result;
}
function gradeStep(current, incoming, before) {
  for (const k of new Set([...Object.keys(current), ...Object.keys(incoming)])) {
    if (key(current[k]) === key(incoming[k])) continue;
    if (k === 'rubric' || k === 'atR') {
      // One tap changes one criterion. Keep the local step's earlier
      // values for all rows the other device left alone.
      const rows = k === 'rubric' ? [...(before[k] || [])] : { ...before[k] };
      for (const i of new Set([...Object.keys(current[k] || {}), ...Object.keys(incoming[k] || {})])) {
        if ((current[k]?.[i] ?? null) === (incoming[k]?.[i] ?? null)) continue;
        if (incoming[k]?.[i] != null) rows[i] = incoming[k][i];
        else delete rows[i];
      }
      before[k] = rows;
      continue;
    }
    if (k in incoming) before[k] = incoming[k];
    else delete before[k];
  }
  return before;
}
function* backwards(steps) {
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i].group) yield* backwards(steps[i].group);
    else yield steps[i];
  }
}
// A turn needs known page dimensions. Straightening also moves ink
// through a non-right angle. Leave it to the closed-paper merge.
export function canRebase(state, file, idx) {
  const loaded = state.pages.some(p => p.file === file && p.idx === idx && p.W && p.H);
  for (const stack of [state.undoStack, state.redoStack]) for (const u of backwards(stack)) {
    if (u.file !== file || u.idx !== idx || u.rot === undefined) continue;
    if (!loaded || (u.skew || 0) !== (file.skew?.[idx] || 0)) return false;
  }
  return true;
}
export function rebase(state, object, page, current, incoming, turn) {
  const grade = page == null;
  for (const stack of [state.undoStack, state.redoStack]) {
    let old = current, next = incoming;
    let rot = object.rot?.[page] || 0;
    let { W, H } = !grade && state.pages?.find(p => p.file === object && p.idx === page) || {};
    for (const step of backwards(stack)) {
      if (grade && step.act?.back.notes === object && key(old.tn) !== key(next.tn)) {
        const swap = step.act.back, before = JSON.parse(swap.before);
        const lines = pageStep(old.tn?.l || [], next.tn?.l || [], before?.l || []);
        const notes = lines.length ? { ...before, l: lines } : null;
        swap.before = key(notes);
        step.t = 0;  // new typing must start its own undo step
        old = { ...old, tn: before || undefined };
        next = { ...next, tn: notes || undefined };
        continue;
      }
      if (grade ? step.grade !== object : step.file !== object || step.idx !== page) continue;
      const before = JSON.parse(step.before);
      if (!grade && step.rot !== undefined && step.rot !== rot) {
        // Re-express both sides of the edit in this snapshot's orientation
        // before comparing marks. Never rotate the live arrays in place.
        old = JSON.parse(key(old)); next = JSON.parse(key(next));
        const turns = ((step.rot - rot + 360) % 360) / 90;
        const dir = turns === 3 ? -1 : 1;
        for (let n = turns === 3 ? 1 : turns; n > 0; n--) {
          turn(old, W, H, dir); turn(next, W, H, dir);
          [W, H] = [H, W];
        }
        rot = step.rot;
      }
      next = grade ? gradeStep(old, next, { ...before }) : pageStep(old, next, before);
      step.before = key(next);
      old = before;
    }
  }
}
