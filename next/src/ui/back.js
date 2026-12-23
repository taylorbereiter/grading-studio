// The browser's Back, the phone's swipe and the installed app's Back close what is open on top (a dialog, a sheet, a menu) and
// leave the page where it is. While something is open the browser's history holds one step more for each open thing, at the same
// address; Back comes off a step and closes the top one. Closed any other way, its step is taken out again, so Back never needs
// pressing twice, and a page asked for from inside a dialog takes the step's place (move), so Back from there goes to the page
// under the dialog.
//   { gsBack: n }  a step for the nth open thing      { gsAt: 1 }  a page     nothing: a page only just gone to
// Taking a step out is not done at once by the browser (history.go), so what is asked for meanwhile waits for it (going, wanted).
const open = [];   // what is open, the last opened last: { leave(then), typed() }
let going = 0, wanted = null, url = '', timer = 0, late = 0, moving = false, mine = null, careful = false;
const depth = () => (history.state && history.state.gsBack) || 0;
const put = (how, state, to) => { try { history[how](state, '', to); return true; } catch (e) { console.error(e); return false; } };   // a browser may refuse too many at once
const later = ms => { clearTimeout(timer); timer = setTimeout(settle, ms); };

// One step for each open thing, no more and no fewer.
function settle() {
  timer = 0;
  if (going) return;   // arrive() asks again
  const n = open.length; let d = depth();
  if (d > n) return off(d - n);
  if (!history.state) put('replaceState', { gsAt: 1 });
  url = location.href;
  while (d < n && put('pushState', { gsBack: d + 1 })) d++;
}
function off(n) { going = 1; history.go(-n); clearTimeout(late); late = setTimeout(arrive, 1500, true); }
function arrive(forced) {
  clearTimeout(late); going = 0;
  const w = wanted; wanted = null;
  later(location.href === url ? 0 : 150);   // a page just come to is still being drawn, with the last one's dialogs in it
  if (w) forced === true ? raw(w[0]) : move(...w);
}
function raw(h, swap) { moving = true; try { if (swap) location.replace(h); else location.hash = h; } finally { moving = false; } mine = location.hash; }

// Goes to an address of the app. swap: in place of this one (Back does not return to it).
export function move(h, swap) {
  if (going) { wanted = [h, swap]; return; }
  if (location.hash === h) return;
  if (careful) { careful = false; return first(() => move(h, swap)); }
  const d = depth();
  if (d > 1 || (d && swap)) { wanted = [h, swap]; return off(swap ? d : d - 1); }
  raw(h, swap || d > 0);
}
// Back, asked for by a button; otherwise() when there is nothing in the app to go back to.
export function goBack(otherwise) {
  if (going) return void setTimeout(goBack, 30, otherwise);
  const n = depth() + 1, at = window.navigation && window.navigation.currentEntry;
  if (at ? at.index < n : history.length <= n) return otherwise();
  off(n);
}
// Something with typing in it is open: it asks before the page is left (then: what to do once it is closed).
function first(then) { const x = open.filter(y => y.typed()).pop(); if (x) x.leave(then); else then(); }
// run: a command picked in the command bar. A page it goes to asks first when typing is open under the bar.
export function carefully(run) { careful = true; try { run(); } finally { careful = false; } }

export const leaveTop = () => { const x = open[open.length - 1]; if (x) x.leave(); };

export function opened(x) { open.push(x); if (timer || going) later(0); else settle(); }
export function closed(x) {
  const i = open.indexOf(x); if (i < 0) return;
  open.splice(i, 1); later(0);
  const then = x.then; x.then = null; if (then) then();
}

function popped() {
  if (moving || (mine != null && location.hash === mine && !history.state)) { mine = null; return later(150); }
  const st = history.state, to = location.hash;
  if (going) { if (st) arrive(); else wanted = [to]; return; }   // no state: another page was asked for while a step was coming out
  if (!open.length) return depth() ? later(0) : undefined;       // Forward onto a step whose dialog has gone
  if (location.href === url) {
    // Back: what is above this step closes, the top one first. One that asks or can't close now stops the rest.
    for (const x of open.slice(depth()).reverse()) { const stop = x.typed(); x.tried = true; x.leave(); if (stop) break; }
    return later(60);
  }
  // Another page with something still open: from the address bar, or a Back that jumped over the steps (browsers do that when
  // nothing was touched since the last Back). With typing open the address goes back as it was, and it asks.
  if (!open.some(x => x.typed() || (st && x.tried))) return later(150);
  if (st) { put('pushState', { gsAt: 1 }, url); later(0); open[open.length - 1].leave(); }
  else { put('replaceState', { gsBack: open.length + 1 }, url); later(0); first(() => move(to)); }
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && window.addEventListener) {   // (the unit tests load this without a page)
  window.addEventListener('popstate', popped);
  window.addEventListener('hashchange', () => { mine = null; if (!history.state && !going) put('replaceState', { gsAt: 1 }); });
  // A link pressed while something is open, or just closed, goes the same way as any other page asked for.
  window.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (!going && !depth())) return;
    const a = e.target.closest && e.target.closest('a[href^="#/"]');
    if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
    e.preventDefault(); const h = a.getAttribute('href'); first(() => move(h));
  });
  // A page loaded again with a dialog open comes back without it, and without its step.
  if (document.readyState === 'complete') later(0); else window.addEventListener('load', () => later(0));
}
