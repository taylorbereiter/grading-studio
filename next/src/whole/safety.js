// Safety copies (src/migrate.js gsData.snapshot, snapshots, readCopy, putBack, putBackData, forget): a few whole copies of her
// work kept inside this browser, made before anything risky (bringing work in, going back in time, a new year), to put back. Each is
// every gs.* setting and the stores below, never the papers (large, and they never change). The same database and records as the
// current app (grading-studio-safety: meta, and data as "id" plus slices "id|0", "id|1"…), so either app puts back the other's.
// Putting one back replaces everything at once: the caller has every other window stop first (shared/tabs.js), as the current app does.
import { DATA_V } from '../students/write.js';
import { textStrict } from '../shared/ls.js';
import { makeSafetyCopies } from '../engines/safety-copy.js';
import { openExistingStrict as openOld } from '../shared/idb.js';

export const version = () => +JSON.parse(textStrict('gs.dataV') ?? '1');
export const { snapshot, snapshots, readCopy, putBack, putBackData, forget } = makeSafetyCopies({ APP_VERSION: 'new app', version, openOld });
export { DATA_V };
