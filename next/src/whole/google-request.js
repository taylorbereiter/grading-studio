// Loaded with the first Drive operation. Redirect handling stays in google.js at startup.
import { G, gcid, PICK_SCOPE, SYNC_SCOPE, gHas, gAuto, G_REDIRECT, gRedirect, loadGis, keep, setEmail } from './google.js';

const err = why => Object.assign(new Error(why), { why });
// A fresh key; silent when she's already signed in to Google in this browser. full: 'pick' for drive.file, else only the hidden folder.
export async function gToken(interactive, full) {
  const scope = full ? PICK_SCOPE : SYNC_SCOPE;
  if (G.token && Date.now() < G.exp - 60000 && gHas(scope)) return G.token;
  if (!gcid()) throw err('setup');
  if (!interactive && !gAuto()) throw err('signin');
  if (!interactive && G.quiet) throw err('away');   // a tab being left never opens Google's window or page
  if (G_REDIRECT) { gRedirect(scope); throw err('signin'); }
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
  return new Promise((res, rej) => { G.waiters.push({ res, rej }); if (G.waiters.length === 1) G.client.requestAccessToken({ prompt: interactive && !G.email ? 'consent' : '' }); });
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
  const r = await fetch(url.startsWith('http') ? url : 'https://www.googleapis.com/drive/v3/' + url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + tk } });
  if (r.status === 401 && !again) { G.token = null; G.exp = 0; keep(); return gfetch(url, opt, interactive, sync, true); }
  if (!r.ok) {
    const e = err('drive'), after = r.headers.get('Retry-After');
    if (after) e.retryAfter = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    e.status = r.status; e.message = 'Google Drive said ' + r.status + ': ' + ((await r.text()).match(/"message":\s*"([^"]+)/) || [, ''])[1]; throw e;
  }
  return r;
}
export const gsync = (u, o, i) => gfetch(u, o, i, true);
export async function whoAmI() { const me = await (await gsync('about?fields=user(emailAddress)')).json(); setEmail(me.user.emailAddress); return G.email; }
