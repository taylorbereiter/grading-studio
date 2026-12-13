// A score sheet stays open across saves from other tabs. These actions replace
// whole columns, so compare those columns with the ones the teacher saw on
// opening. A refresh of the class behind the dialog must not move this baseline.
import { useState } from 'preact/hooks';
import { t } from '../../i18n/t.js';
import { toast } from '../../ui/index.js';
import { change, classIn } from '../../students/book.js';
import './lines.js';

const value = it => JSON.stringify([it.typed, it.name, it.type, it.due, it.crit, it.xcTo]);
export function useScoreSave(c) {
  const [before] = useState(() => new Map(c.units.flatMap(u => u.items.map(it => [it.id, value(it)]))));
  return async (ids, label, fn) => {
    let stale = false;
    try {
      await change(label, l => {
        const current = classIn(l, c.id);
        const items = current && current.units.flatMap(u => u.items);
        if (!current || ids.some(id => {
          const item = items.find(it => it.id === id);
          return !item || before.get(id) !== value(item);
        })) {
          stale = true;
          throw new Error('Gradebook changed');
        }
        fn(l);
      }, true);
      return true;
    } catch (e) {
      toast(t(stale ? 'class.score_stale' : 'class.score_failed'));
      return false;
    }
  };
}
