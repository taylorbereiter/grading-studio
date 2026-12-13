// Remove from this computer (src/takehome.js removeHere): all student work leaves this browser, the Planner's stays. The caller has
// asked her to type REMOVE and has every other window stop first. A linked folder isn't touched: this browser stops saving to it.
import { F, carryLs } from './folder.js';
import { localState } from './apply.js';
import { removalStatus } from '../engines/merge.js';
import { removeAllWork } from '../students/write.js';
import { dropSchoolFilesAndFocus } from '../planning/remove.js';
import { lastBackup } from '../students/index.js';

// What the box warns about: how many downloads, and whether anything changed since the last take-home file.
export async function removeInfo() {
  const state = removalStatus(await localState(), carryLs(), +lastBackup.json(0) || 0);
  return { ...state, folder: F.state !== 'none' ? F.name : '' };
}
export async function removeHere(stamp) {
  const verify = async () => {
    if (!stamp || stamp !== (await removeInfo()).stamp) throw Object.assign(new Error('Work changed during confirmation'), { changed: true });
  };
  if (F.mod && F.state !== 'none') await F.mod.unlink(verify); else await verify();
  await removeAllWork();
  await dropSchoolFilesAndFocus();
}
