// A Drive video on the marking screen (src/app/drive.js driveBytes, driveStreamOk, driveVideos, pickVidDir; src/video.js drvGet): played
// straight from Drive, a little at a time, through the new app's service worker (next/sw.js gs-drive/<id>), or brought down whole to be
// kept in this browser for offline. The worker asks the page for her key when it has none (gs-drive-token); this never opens a sign-in.
import { G, gcid, gHas, gLive, PICK_SCOPE } from './google.js';
import { gToken, gfetch } from './google-request.js';
import { driveVideoDir } from '../planning/index.js';
import { savePref } from '../planning/write.js';
import { pick, pickFolder, VIDEO } from './pick.js';

// Signed in for the chooser's files right now, so a video can play or come down without asking anything.
export const pickReady = () => gLive() && gHas(PICK_SCOPE);
let on = false, asking = null;
// The worker in charge of this page. After a hard refresh (Ctrl+Shift+R) the browser leaves the page with none, though it is running, and
// no Drive video would play until the next ordinary load: it is asked to take this page again (sw.js gs-drive-claim).
async function worker() {
  const sw = typeof navigator !== 'undefined' && navigator.serviceWorker; if (!sw) return null;
  if (sw.controller) return sw.controller;
  const reg = await sw.getRegistration().catch(() => null); if (!reg || !reg.active) return null;
  return new Promise(res => {
    const end = () => { clearTimeout(to); sw.removeEventListener('controllerchange', end); res(sw.controller || null); }, to = setTimeout(end, 1500);
    sw.addEventListener('controllerchange', end); reg.active.postMessage({ type: 'gs-drive-claim' });
  });
}
// Whether this page's service worker plays Drive videos (the web address, not a preview).
export function streamOk() {
  return asking || (asking = worker().then(w => (!w || on ? !!w : new Promise(res => {
    const ch = new MessageChannel(), done = v => { clearTimeout(to); on = v; res(v); }, to = setTimeout(() => done(false), 1500);
    ch.port1.onmessage = e => done(!!(e.data && e.data.drive));
    try { w.postMessage({ type: 'gs-drive-ok' }, [ch.port2]); } catch { done(false); }
  }))).finally(() => { asking = null; }));
}
export const streamUrl = id => 'gs-drive/' + encodeURIComponent(id);
// The worker's ask for her key (whole/index.js passes it on).
export function answer(e) {
  const d = e.data || {}, p = e.ports && e.ports[0]; if (!p) return;
  if (d.fresh) { G.token = null; G.exp = 0; }
  (gcid() && gHas(PICK_SCOPE) ? gToken(false, 'pick') : Promise.reject(new Error('signin'))).then(t => p.postMessage({ token: t, exp: G.exp }), () => p.postMessage({ token: null }));
}
// One picked video's bytes, a piece at a time. onStep(got, total). interactive: only after a press.
export async function bytes(id, onStep, interactive) {
  const r = await gfetch('files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', {}, interactive, 'pick');
  const total = +r.headers.get('content-length') || 0, rd = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (onStep) onStep(got, total); }
  return new Blob(parts, { type: r.headers.get('content-type') || '' });
}
// Still in her Drive? Throws with the status when not.
export const check = id => gfetch('files/' + encodeURIComponent(id) + '?fields=id&supportsAllDrives=true', {}, false, 'pick');
export async function pickVidDir(labels) {
  const [d] = await pick({ folder: true, mimes: VIDEO, labels });
  if (d) savePref('gs.gVidDir', { id: d.id, name: d.name });
  return d || null;
}
// Videos she picks, opening in her videos folder once she has one. One chooser: the videos themselves, or their folder, which then
// opens for her to pick from (pick.js pickFolder) and is the videos folder from then on.
// Through vidPick so the first load doesn't grow (app/mark/vdir.jsx): { dir: true } is Change folder, { now: true } the folder kept
export async function videos(o = {}) {
  if (o.dir) return pickVidDir();
  if (o.now) return driveVideoDir.json(null);
  const was = driveVideoDir.json(null), at = was && was.id ? { parent: was.id, parentName: was.name } : {};
  const { list, dir } = await pickFolder({ ...at, multi: !!o.multi, mimes: VIDEO, vids: true, title: o.title, labels: o.labels });
  if (dir) savePref('gs.gVidDir', { id: dir.id, name: dir.name });
  return o.multi ? list : list.slice(0, 1);
}
