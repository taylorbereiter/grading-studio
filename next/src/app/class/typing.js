// What is said after a score is typed, in the gradebook, on a phone and in Add scores: that it is above what the work is out of (kept
// as typed, with one press to read it as a percent), or that it was rounded, since typed scores go in half points.
import { t } from '../../i18n/t.js';
import { toast } from '../../ui/index.js';
import { engine as B } from '../../students/book.js';
import { fmtNum } from '../../engines/gcore.js';
import './lines.js';

// What a column's scores are out of: null for percents and for levels.
export function maxOf(col) {
  if (col.typed) return col.typed.lv ? null : +col.typed.max || null;
  for (const k of col.cells ? col.cells.values() : []) if (k && k.max) return +k.max;
  return null;
}
// Did a number she typed change on the way in? A percent kept as the score itself ("73%" in a points column) isn't rounded here.
export function wasRounded(text, rec) {
  if (!rec) return false;
  for (const m of String(text).matchAll(/(\d+(?:[.,]\d+)?)\s*(%?)/g)) { if (m[2] && rec.p != null) continue; const x = +m[1].replace(',', '.') * 2; if (Math.abs(x - Math.round(x)) > 1e-9) return true; }
  return false;
}
export const overMax = (rec, max) => !!(rec && max && rec.p == null && rec.v > max);
export const sayOver = (name, rec, max) => t('class.over_max', { name, n: fmtNum(rec.v), max: fmtNum(max) });
// put(rec): writes this student's score again. old.r: their record before, for Undo here (the app's own Undo takes back whatever came
// last, which by then may be the next student's score).
export function tellTyped({ name, text, rec, old, col, max, put }) {
  if (overMax(rec, max)) {
    const p = rec.v <= 100 && B.bkParse(rec.v + '%', rec, { ...col, typed: { ...(col.typed || {}), max } });
    return toast(sayOver(name, rec, max), { ms: 10000, undo: () => put(old.r), ...(p ? { action: { label: t('class.make_pct', { n: fmtNum(rec.v) }), run: () => put(p) } } : {}) });
  }
  if (wasRounded(text, rec)) toast(t('class.rounded', { n: B.bkCellVal(rec, col) }));
}
export const badScore = col => toast(col.typed && col.typed.lv ? t('class.level_whole', { n: B.IB_TOP }) : t('class.not_a_score'));
