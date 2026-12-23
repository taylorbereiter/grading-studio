// A lesson moved to another period and said so, with Undo: the calendar's drag, and Move to another day in a lesson's menu.
import { toast } from '../../ui/index.js';
import { t, date } from '../../i18n/t.js';
import { at, moveLesson } from './lessons.js';
import { saveFailed } from './save.js';
import './lines.js';

// move(from, to, back) makes the move and gives back the lesson, nothing when it is there already, false when a save was refused and said (the open lesson's page moves
// its own copy; everywhere else the stored one is moved).
export async function moveSaid(l, from, to, move = (a, b, back) => moveLesson(l, a, b, back)) {
  try {
    const got = await move(from, to); if (got === false) return;
    if (!got) return toast(t('plan.already_there'));
    toast(t('plan.moved', { day: date(at(to.date), { weekday: 'long', day: 'numeric', month: 'short' }) }), { undo: () => move(to, from, true).catch(saveFailed) });
  } catch (e) { saveFailed(e); }
}
