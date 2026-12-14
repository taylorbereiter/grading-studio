// The Planner's engines (engines/planbase.js, made from the current Planner's own code) with this teacher's plan in their memory.
// A screen calls engine(plan) and uses what comes back: L.setup, L.lessons, L.units and the default look are the plan it was given.
// The teacher's own slide template gives slides their background picture (tplPreview in engines/planpptx.js), worked out again only when it changes.
import * as E from '../engines/planbase.js';
import { loadPlanPptx } from './plan.js';

let tpl = null, tplRev = 0, tplP = null, tplGen = 0, pending = false, failed = false;
let queued = false, retryOnline = false, retryRoute = false, triedOnline = false, triedRoute = false;
const tplSubs = new Set();
const scheduleNotify = () => {
  tplRev++;
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    tplSubs.forEach(f => f(tplRev));
  });
};
function onRetryOnline() {
  retryOnline = false;
  triedOnline = true;
  if (tpl && failed && !tplP) startLoad(tpl, ++tplGen, true);
}
function onRetryRoute() {
  retryRoute = false;
  triedRoute = true;
  if (tpl && failed && !tplP) startLoad(tpl, ++tplGen, true);
}
function clearRetries() {
  if (typeof window === 'undefined') return;
  if (retryOnline) { window.removeEventListener('online', onRetryOnline); retryOnline = false; }
  if (retryRoute) { window.removeEventListener('hashchange', onRetryRoute); retryRoute = false; }
}
function armRetries() {
  if (typeof window === 'undefined') return;
  if (!triedOnline && !retryOnline) { retryOnline = true; window.addEventListener('online', onRetryOnline, { once: true }); }
  if (!triedRoute && !retryRoute) { retryRoute = true; window.addEventListener('hashchange', onRetryRoute, { once: true }); }
}
function startLoad(my, gen, isRetry = false) {
  pending = true;
  failed = false;
  const pr = loadPlanPptx().then(async m => {
    if (tpl !== my || tplGen !== gen) return;
    const prev = E.L.tplImg;
    const wasPending = pending;
    await m.tplPreview();
    if (tpl !== my || tplGen !== gen) return;
    pending = false;
    failed = false;
    triedOnline = false;
    triedRoute = false;
    clearRetries();
    if (E.L.tplImg !== prev || (wasPending && !E.L.tplImg)) scheduleNotify();
  }).catch(e => {
    if (tpl === my && tplGen === gen) {
      pending = false;
      failed = true;
      if (!isRetry) console.error(e);
      armRetries();
    }
  }).finally(() => { if (tplP === pr) tplP = null; });
  tplP = pr;
  return pr;
}

export const tplRevision = () => tplRev;
export const onTpl = f => { tplSubs.add(f); return () => tplSubs.delete(f); };
export const tplReady = () => tplP || Promise.resolve();
export const tplPending = () => pending;
export const tplWaiting = () => Boolean(tpl && !E.L.tplImg && (pending || failed));
export function engine(p) {
  if (p) {
    E.L.setup = p.setup; E.L.lessons = p.lessons; E.L.units = p.units; E.L.defLook = p.deflook; E.L.activities = p.activities; E.L.words = p.words || null;
    const t = (p.setup && p.setup.template) || null;
    if (t !== tpl) {
      tpl = t;
      tplGen++;
      triedOnline = false;
      triedRoute = false;
      clearRetries();
      if (t) {
        startLoad(t, tplGen);
      } else {
        const had = Boolean(E.L.tplImg || pending || failed);
        E.L.tplImg = null;
        pending = false;
        failed = false;
        tplP = null;
        if (had) scheduleNotify();
      }
    }
  }
  return E;
}
export { loadPlanPptx };
