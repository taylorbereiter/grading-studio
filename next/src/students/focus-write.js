// Focus writes that change the library or a lesson (split from students/focus.js so read-only screens such as Time and Home
// do not pull library undo/merge or Planner lesson-write code).
import * as E from '../engines/gfocus.js';
import * as C from './counts.js';
import { libraryChange } from './undo.js';
import { lessons } from '../planning/index.js';
import { saveLesson } from '../planning/write.js';

// A change to her settings (lib.me.focus), one step Undo takes back. fcConfSet keeps only what differs from the usual.
export async function focusConf(label, part) {
  await libraryChange(label, lib => { E.focusUse({ lib }); E.fcConfSet(part); }, true);
  E.focusUse({ lib: C.readLibrary() });
  E.tkShare();
}
// A lesson planned in a session: ready to teach, or not after all (src/planner/plfocus.js pfReadySet), saved on the lesson.
export async function lessonReady(id, on) {
  const l = await lessons.get(id); if (!l) return null;
  const was = l.ready ? { ...l.ready } : null;
  if (on) l.ready = { at: Date.now() }; else delete l.ready;
  await saveLesson(l);
  return was;
}
