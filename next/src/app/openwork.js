// The marking screen owns this hold. Opening the same download again
// creates a different owner, even though the storage key is identical.
import { savedStamp, forgotSince } from '../shared/tabs.js';

let current = null, finishing = null, last = null;
export const openHold = () => current?.batch || null;
export const openWork = () => openHold()?.id || null;
export const closingWork = () => !!current?.closing;

export function setOpenWork(batch, save) {
  last = null;
  const screen = current = batch && { batch, save };
  if (!screen) return;
  return async () => {
    if (current !== screen) return;
    // Immediately stop live delivery, but keep the id until the final
    // save finishes. Sync, folder reads and a rapid reopen join that save.
    screen.closing = true;
    await flushOpen();
  };
}

export async function flushOpen() {
  while (finishing) await finishing;
  const screen = current;
  if (!screen) return;
  if (!screen.closing) return screen.save();
  try {
    finishing = screen.save();
    await finishing;
    if (current !== screen) return;
    const { id, seen, opened } = screen.batch;
    last = { id, seen, opened };
    current = null;
  } finally { finishing = null; }
}

// Library can still make an example from the paper left in memory.
// Never use that cache to hold up sync, or after a newer save came in.
export function exampleWork() {
  if (current) return openWork();
  try { if (last && savedStamp(last.id) === last.seen && !forgotSince(last.id, last.opened)) return last.id; }
  catch {}  // no evidence the cached paper is still current
  return null;
}
