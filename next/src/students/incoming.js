// Loaded with the full merge. Ordinary grading writes (and Planner)
// have no reason to bring in cross-window checks for an incoming row.
import { quick, quickList, newestWork, deleted } from './index.js';
import { check, oneAtATime, takeTombs, dropDownload } from './write.js';
import { textStrict } from '../shared/ls.js';
import { writeMany } from '../shared/idb.js';
import { saved } from '../shared/saved.js';
import * as tabs from '../shared/tabs.js';
import { viewLock } from '../shared/paper-lock.js';
import { staleRow } from './workrows.js';

// A download's merged marks and scores: the full copy, the other windows told (this one too: hold.seen), the quick copy dropped.
const changedWork = () => Object.assign(new Error('Changed while syncing'), { status: 412 });
function watchCopy(id) {
  const before = textStrict(id), stamp = tabs.savedStamp(id);
  return () => textStrict(id) === before && tabs.savedStamp(id) === stamp;
}
function checkedWork(id, current, take) {
  if (!current) return take();
  return oneAtATime(async () => {
    // A closing window writes outside gs-save. Its quick copy and
    // stamp must stay the same from BEFORE the read through the put.
    const unchanged = watchCopy(id);
    const prev = await newestWork(id);
    if (!unchanged() || !current(prev)) throw changedWork();
    return take(unchanged);
  });
}
export function takeWork(id, data, from = 'sync', current) {
  return checkedWork(id, current, unchanged => putIncoming(id, data, from, unchanged));
}
async function putIncoming(id, data, from, unchanged = watchCopy(id)) {
  check(id);
  let prior, interrupted;
  try {
    await writeMany('grading-studio-keep', ['work'], ({ work }) => {
      const read = work.get(id);
      read.onsuccess = () => { prior = read.result; };
      // Stop a race seen before commit in this transaction. Only the
      // smaller window during commit needs the guarded rollback below.
      work.put(data, id).onsuccess = () => {
        try { if (!unchanged()) interrupted = changedWork(); }
        catch (e) { interrupted = e; }
        if (interrupted) work.transaction.abort();
      };
    });
  } catch (e) { throw interrupted || e; }
  if (!unchanged()) {
    // A closing window can only make a quick copy, without the lock.
    // Undo our put before retrying: a fast remote clock could otherwise
    // make it win over that last edit. Never roll back a third writer.
    await writeMany('grading-studio-keep', ['work'], ({ work }) => {
      const read = work.get(id);
      read.onsuccess = () => {
        if (JSON.stringify(read.result) !== JSON.stringify(data)) return;
        if (prior === undefined) work.delete(id);
        else work.put(prior, id);
      };
    });
    staleRow(id);   // read in between, it was the row just taken back
    throw changedWork();
  }
  const st = tabs.stamp(id, data.t);
  quick.remove(id.replace(/^gs\.b\./, ''));
  const idx = quickList.json({}) || {}; if (id in idx) { delete idx[id]; quickList.setJson(idx); }
  saved({ kind: 'work', id, side: 'students', from, data });
  return st;
}

// Never acknowledge a remote deletion ahead of a save already queued
// in this browser. An open window can also have an edit still in memory.
// In that case park just this deletion until its save or close.
export async function takeGone(id, tomb, from, current) {
  const locks = globalThis.navigator?.locks;
  if (current && !locks?.request) await tabs.finish();
  return checkedWork(id, current, unchanged => {
    const remove = () => {
      check(id);
      const tb = deleted.json({}) || {};
      tb[id] = tomb;
      takeTombs(tb, from);
      return dropDownload(id, from);
    };
    if (!current || !locks?.request) return remove();
    return locks.request(viewLock(id), { ifAvailable: true }, async lock => {
      if (!lock) return false;
      const latest = await newestWork(id);
      if (!unchanged() || !current(latest)) throw changedWork();
      return remove();
    });
  });
}
