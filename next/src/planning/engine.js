// The Planner's engines (engines/planbase.js, made from the current Planner's own code) with this teacher's plan in their memory.
// A screen calls engine(plan) and uses what comes back: L.setup, L.lessons, L.units and the default look are the plan it was given.
// The teacher's own slide template gives slides their background picture (tplPreview in engines/planpptx.js), worked out again only when it changes.
import * as E from '../engines/planbase.js';
import { loadPlanPptx } from './plan.js';

let tpl = null, tplRev = 0, tplP = null;
const tplSubs = new Set();
const notifyTpl = () => { tplRev++; tplSubs.forEach(f => f(tplRev)); };
export const tplRevision = () => tplRev;
export const onTpl = f => { tplSubs.add(f); return () => tplSubs.delete(f); };
export const tplReady = () => tplP || Promise.resolve();
export function engine(p) {
  if (p) {
    E.L.setup = p.setup; E.L.lessons = p.lessons; E.L.units = p.units; E.L.defLook = p.deflook; E.L.activities = p.activities; E.L.words = p.words || null;
    const t = (p.setup && p.setup.template) || null;
    if (t !== tpl) {
      tpl = t;
      E.L.tplImg = null;
      notifyTpl();
      if (t) {
        const my = t;
        const pr = loadPlanPptx().then(async m => {
          if (tpl !== my) return;
          await m.tplPreview();
          if (tpl !== my) return;
          notifyTpl();
        }).catch(e => {
          console.error(e);
          if (tpl === my) tpl = null;
        }).finally(() => { if (tplP === pr) tplP = null; });
        tplP = pr;
      }
    }
  }
  return E;
}
export { loadPlanPptx };
