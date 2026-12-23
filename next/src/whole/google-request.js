// Loaded with the first Drive operation. Redirect handling stays in google.js at startup.
import { G, gcid, PICK_SCOPE, SYNC_SCOPE, gHas, gAuto, G_REDIRECT, gRedirect, loadGis, keep, setEmail } from './google.js';

const err = why => Object.assign(new Error(why), { why });
// How long Google may say nothing. A phone that slept or changed network in the middle of a request can leave one that is never
// answered and never fails, and nothing else syncs while one is waited for.
const QUIET = 20000, flying = new Set(), noticed = new Set();
export const onQuiet = f => noticed.add(f);   // told when a request has said nothing for a third of its time
const sizeOf = b => typeof b === 'string' ? b.length : b instanceof FormData ? [...b.values()].reduce((n, x) => n + sizeOf(x), 0) : b?.size || 0;
// The whole answer, read here, so that one that stops half way ends too. A file being sent says nothing until it is all there: it
// gets longer, by its size (a slow phone line, 20 KB a second).
async function timed(url, opt) {
  const stop = new AbortController(), wait = { sent: opt.method === 'POST', allow: QUIET + sizeOf(opt.body) / 20 };
  let timer, early;
  const stopWaiting = () => { clearTimeout(timer); clearTimeout(early); };
  const heard = () => {
    wait.at = Date.now(); stopWaiting();
    timer = setTimeout(() => wait.end('quiet'), wait.allow);
    early = setTimeout(() => noticed.forEach(f => f()), wait.allow / 3);
  };
  wait.end = why => { wait.why ||= err(why); stop.abort(wait.why); };
  flying.add(wait);
  try {
    heard();
    const r = await fetch(url, { ...opt, signal: stop.signal });
    wait.allow = QUIET;
    if (!r.body) return r;
    const parts = [], from = r.body.getReader();
    for (;;) { heard(); const { done, value } = await from.read(); if (done) break; parts.push(value); }
    return new Response(new Blob(parts), { status: r.status, statusText: r.statusText, headers: r.headers });
  } catch (e) { throw wait.why || e; }
  finally { stopWaiting(); flying.delete(wait); }
}
// Back in the app, back online, or Sync now pressed: a request already quiet for a good while is given up now rather than at its own
// limit. Never one that makes a file, which may have been made: asking again at once could leave Drive with two.
export function dropQuiet() { for (const w of [...flying]) if (!w.sent && Date.now() - w.at > w.allow / 3) w.end('dropped'); }
// A fresh key; silent when she's already signed in to Google in this browser. full: 'pick' for drive.file, else only the hidden folder.
export async function gToken(interactive, full) {
  const scope = full ? PICK_SCOPE : SYNC_SCOPE;
  if (G.token && Date.now() < G.exp - 60000 && gHas(scope)) return G.token;
  if (!gcid()) throw err('setup');
  if (!interactive && !gAuto()) throw err('signin');
  if (!interactive && G.quiet) throw err('away');   // a tab being left never opens Google's window or page
  // On an iPhone a new key means leaving the app for Google's page: only ever at a press, never from a sync under her marking.
  // The page is on its way out after that, so nothing says the sign-in failed meanwhile.
  if (G_REDIRECT) { if (interactive) { gRedirect(scope); await new Promise(r => setTimeout(r, 10000)); } throw err('signin'); }
  await loadGis();
  if (!G.client || G.cscope !== scope) {
    G.cscope = scope;
    G.client = google.accounts.oauth2.initTokenClient({
      client_id: gcid(), scope, hint: G.email || undefined, include_granted_scopes: true,
      callback: r => { const w = G.waiters.splice(0); if (r.error) w.forEach(x => x.rej(err('signin'))); else { G.token = r.access_token; G.exp = Date.now() + (r.expires_in || 3600) * 1000; G.scope = r.scope || scope; keep(); w.forEach(x => x.res(G.token)); } },
      error_callback: e => { const w = G.waiters.splice(0); w.forEach(x => x.rej(err(e && e.type === 'popup_closed' ? 'closed' : 'signin'))); },
    });
  }
  // one window at a time: a second ask while Google's window is open waits for the same answer
  return new Promise((res, rej) => {
    const w = { res, rej }; G.waiters.push(w);
    // With no press behind it there may be no window to see or close, so it doesn't wait for ever
    if (!interactive) setTimeout(() => { const i = G.waiters.indexOf(w); if (i >= 0) { G.waiters.splice(i, 1); rej(err('signin')); } }, QUIET);
    if (G.waiters.length === 1) G.client.requestAccessToken({ prompt: interactive && !G.email ? 'consent' : '' });
  });
}
// A new key before this one runs out, for what this one already covers. The old one stays in use if Google doesn't answer.
export async function gRenew() {
  const was = { token: G.token, exp: G.exp, scope: G.scope }, all = PICK_SCOPE.split(' ').every(x => (was.scope || '').split(' ').includes(x));
  G.exp = 0;
  try { return await gToken(false, all ? 'pick' : false); } catch (e) { if (!G.exp) Object.assign(G, was); throw e; }
}
// Every call but the sync's own (sync true) is for files she picked or the app made (drive.file).
export async function gfetch(url, opt = {}, interactive, sync, again) {
  const tk = await gToken(interactive, sync === true ? false : 'pick');
  const r = await (sync === true ? timed : fetch)(url.startsWith('http') ? url : 'https://www.googleapis.com/drive/v3/' + url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + tk } });
  if (r.status === 401 && !again) { G.token = null; G.exp = 0; keep(); return gfetch(url, opt, interactive, sync, true); }
  if (!r.ok) {
    const e = err('drive'), after = r.headers?.get('Retry-After');
    if (after) e.retryAfter = after;
    e.status = r.status; e.message = 'Google Drive said ' + r.status + ': ' + ((await r.text()).match(/"message":\s*"([^"]+)/) || [, ''])[1]; throw e;
  }
  return r;
}
export const gsync = (u, o, i) => gfetch(u, o, i, true);
export async function whoAmI() { const me = await (await gsync('about?fields=user(emailAddress)')).json(); setEmail(me.user.emailAddress); return G.email; }
