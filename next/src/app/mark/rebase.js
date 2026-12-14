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
export function rebase(state, object, page, current, incoming) {
  const grade = page == null;
  for (const stack of [state.undoStack, state.redoStack]) {
    let old = current, next = incoming;
    for (const step of backwards(stack)) {
      if (grade ? step.grade !== object : step.file !== object || step.idx !== page) continue;
      const before = JSON.parse(step.before);
      next = grade ? gradeStep(old, next, { ...before }) : pageStep(old, next, before);
      step.before = key(next);
      old = before;
    }
  }
}
