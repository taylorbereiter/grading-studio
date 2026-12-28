// The marking screen owns this hold. Opening the same download again
// creates a different owner, even though the storage key is identical.
import { savedStamp, forgotSince } from '../shared/tabs.js';

let current = null, finishing = null, last = null;
const shut = [];
export const onShut = f => { shut.push(f); };   // told once a closed paper's last save is done, with no other open
export const openHold = () => current?.batch || null;
export const openWork = () => openHold()?.id || null;
export const closingWork = () => !!current?.closing;

export function setOpenWork(batch, save, unlock) {
  last = null;
  const previous = current;
  const screen = current = batch && { batch, save, unlock };
  // A failed close can reopen its unsaved batch from memory. The new
  // screen already holds the paper, so give up the previous share now.
  previous?.unlock?.();
  if (!screen) return;
  return async () => {
    if (current !== screen) return;
    // Keep the id until the final save finishes. Sync, folder reads
    // and a rapid reopen all wait for the same write.
    screen.closing = true;
    await flushOpen();
  };
}

export class UnsavedPaper extends Error {
  constructor() { super('Paper not saved'); }
}
async function save(screen) {
  // Marking handles storage errors itself so that Try again remains
  // available. A fulfilled promise alone does not mean the save worked.
  if ((await screen.save()) === false) throw new UnsavedPaper();
}
export async function flushOpen() {
  while (finishing) await finishing;
  const screen = current;
  if (!screen) return;
  if (!screen.closing) return save(screen);
  try {
    finishing = save(screen);
    await finishing;
    if (current !== screen) return;
    screen.unlock?.();
    const { id, seen, opened } = screen.batch;
    last = { id, seen, opened };
    current = null;
    for (const f of shut) f();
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
