// The Drive sync (src/app/drive.js syncOnce and planSync, the same steps in the same order): the same work on every device she signs
// in on, through one hidden file in her own Drive (grading-studio-sync.json) and one for the Planner (grading-studio-plan.json).
// Both sides use the same merge, student by student. An open paper can
// also take an earlier copy over a direct link (live-work.js). If the
// common copy cannot settle a disagreement, the teacher is asked, and only
// what the question is about waits for the answer.
// What comes in is written through the two sides' own writes (students/write.js take*, planning/write.js takePlan, whole/carry.js),
// each marked from: 'sync' so it isn't taken for news.
import { G, GOK, gcid, gAuto, gLive, G_REDIRECT, gRedirect, SYNC_SCOPE, onGoogle, changed } from './google.js';
import { gToken, gRenew, whoAmI, dropQuiet, onQuiet } from './google-request.js';
import { gsync, resetQuota } from './drive-quota.js';
import { syncListing, syncRevision, syncGrading, syncPlanner } from '../engines/merge.js';
import { paperShape } from '../engines/live-merge.js';
import { localState, addedDates, applyRow } from './apply.js';
import { takeLs } from './carry.js';
import { carryLs } from './folder.js';
import { library, deleted } from '../students/index.js';
import { takeLibrary, takeTombs } from '../students/write.js';
import { lessons, kv, setupRecord, planTime, taughtIn, planCopy, planSeen, planBig } from '../planning/index.js';
import { takePlan, savePref } from '../planning/write.js';
import { setText as lsSet, json as lsJson, textStrict } from '../shared/ls.js';
import { devId, savedStamp } from '../shared/tabs.js';
import { viewLock } from '../shared/paper-lock.js';
import { onSaved } from '../shared/saved.js';
import { flushOpen, openWork, closingWork } from '../app/openwork.js';
import { sampleOn } from '../app/sample.js';
import { driveClock } from './drive-clock.js';
import {
  activePaper, liveScreen, planLive, applyLive, ownNews, rememberLive, resetLive, deferLive, clearDeferred,
  marking, direct, paperId, changePaper, afterClosing, startLive, pokeLive,
} from './live-work.js';

const SYNC_NAME = 'grading-studio-sync.json';
// A phone's screen (src/phone.js PHONE): it sends no papers and makes no copies of big lessons for itself.
import { PHONE } from '../shared/phone.js'; export { PHONE };
const engine = () => import('../engines/merge.js');
// stop: what keeps the marks from Drive just now: 'offline', 'signin', 'not' (Google doesn't answer, or the sync failed), or ''. It
// stays while the sync tries again, until a round is done (app/saving/sync-chip.jsx says it).
export const S = { state: '', stop: '', busy: null, again: false, file: null, libVer: 0, onDone: new Set(),
  get polling() { return clock.polling(); },
};
const coord = (k, v) => { try { lsSet(k, JSON.stringify(v)); } catch (e) { if (e && e.name === 'ReadOnly') throw e; } };
export const paused = () => /^signin/.test(S.state || '');
// The papers going up after the marks: sending, full (her Drive is full, so papers stay here), notsent, or '' when done.
export function setPapersState(s) {
  if (!S.questions && (S.state === 'synced' || S.state.startsWith('papers_'))) setState(s ? 'papers_' + s : 'synced');
}
function setState(s) { S.state = s; if (/^(offline|signin|not)$/.test(s)) S.stop = s === 'not' && S.questions ? '' : s; changed(); }
function going() { if (S.stop) { S.stop = ''; changed(); } }
onQuiet(() => { if ((S.busy || checking) && !S.stop) { S.stop = 'not'; changed(); } });
export const syncState = () => S.state;
export const syncAt = () => +lsJson('gs.syncAt', 0) || 0;
// a library save made here, not a merge's (so a save during a sync is merged in again rather than written over)
onSaved(e => { if (e.kind === 'library' && !e.from) S.libVer++; });

async function gradingRequest(...args) {
  const file = S.file;
  try { return await gsync(...args); }
  catch (e) {
    // Rediscover by name. Only a successful, complete and unambiguous
    // listing can authorize creating a file or opening its replacement.
    if (e.status === 404) e.missing = file;
    throw e;
  }
}
async function revision() {
  const r = await gradingRequest('files/' + S.file.id + '?fields=id,version', { cache: 'no-store' });
  return { version: syncRevision((await r.json()).version) };
}
// While grading, check both names in one request. A new phone can then
// reach a waiting laptop without either posting frequent presence writes.
// Multiple simultaneous signallers are the link's concern. The grading
// file must still be the one unambiguous copy we actually reconciled.
async function checkFiles() {
  if (!marking()) return revision();
  const name = 'grading-studio-signal.json';
  const query = encodeURIComponent("(name='" + SYNC_NAME + "' or name='" + name + "') and trashed=false");
  const result = await (await gsync('files?spaces=appDataFolder&fields=nextPageToken,incompleteSearch,files(id,name,version)&q=' + query, { cache: 'no-store' })).json();
  const files = result?.files?.filter(f => f.name === SYNC_NAME);
  const file = syncListing({ ...result, files });
  if (!file || file.id !== S.file?.id) throw Object.assign(new Error('Changed Drive listing'), { missing: S.file });
  const signal = result.files.filter(f => f.name === name).map(f => f.id + ':' + f.version);
  return { version: syncRevision(files[0].version), signal };
}
async function read(check) {
  const file = S.file || syncListing(await (await gsync('files?spaces=appDataFolder&fields=nextPageToken,incompleteSearch,files(id)&q=' + encodeURIComponent("name='" + SYNC_NAME + "' and trashed=false"))).json());
  check();
  if (!file) return null;
  S.file = file;
  file.ver = (await revision()).version;
  check();
  const r = await gradingRequest('files/' + file.id + '?alt=media', { cache: 'no-store' });
  const got = syncGrading(await r.json());
  check();
  file.tag = r.headers.get('ETag');
  return got;
}
async function write(body, check) {
  check();
  if (S.file) {
    const rev = await revision();
    check();
    if (!S.file.ver || rev.version !== S.file.ver) throw Object.assign(new Error('changed on another device'), { status: 412 });
    // The version read and PATCH are separate requests. Where Drive also
    // exposes a strong validator for the bytes we read, guard that gap too.
    const headers = { 'Content-Type': 'application/json' };
    if (S.file.tag?.startsWith('"')) headers['If-Match'] = S.file.tag;
    const r = await gradingRequest('https://www.googleapis.com/upload/drive/v3/files/' + S.file.id + '?uploadType=media&fields=id,version', { method: 'PATCH', headers, body });
    let v = ''; try { v = String((await r.clone().json()).version || ''); } catch {}
    check();
    // Only the upload response identifies OUR revision. A later GET might
    // already see another writer. If omitted, read the bytes again next time.
    S.file.ver = v && syncRevision(v);
    S.file.tag = null;
    return;
  }
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ name: SYNC_NAME, parents: ['appDataFolder'] })], { type: 'application/json' }));
  fd.append('file', new Blob([body], { type: 'application/json' }));
  const made = await (await gsync('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,version', { method: 'POST', body: fd })).json();
  check();
  S.file = { id: made.id, ver: made.version && syncRevision(made.version) };
}
const libNow = () => { const l = library.json(null); if (!l) return { classes: [], loose: { id: '', units: [] } }; l.classes ||= []; for (const c of l.classes) { c.units ||= []; c.names ||= []; } l.loose ||= { id: '', units: [] }; return l; };
const dvAdded = files => Object.fromEntries(Object.entries(files || {}).map(([id, f]) => [id, Object.fromEntries(Object.entries(f.added || {}).map(([k, r]) => [k, r.added || 0]))]));
// The papers part (late files come with the marks; papers wait until she opens them) is whole/papers.js's, once it is loaded.
export const P = { files: lsJson('gs.cloudP', null) || {}, sent: null, source: () => ({ papers: async () => null, edit: async () => null, added: async () => null }), upSoon: () => {} };
function cloud(files) { P.files = Object.fromEntries(Object.entries(files || {}).filter(([, f]) => f && f.papers)); coord('gs.cloudP', P.files); }
function filesOut(was, tomb) { const o = { ...(was || {}), ...(P.sent || {}) }; for (const id of Object.keys(o)) if (tomb[id]) delete o[id]; return o; }
// The timetable for Today on a device that has no Planner of its own. Lessons stay put.
async function planOf() {
  const su = await setupRecord.get();
  if (!su || !Array.isArray(su.classes) || !su.classes.length) return null;
  return { classes: su.classes.map(c => ({ id: c.id, name: c.name, color: c.color, meets: c.meets })), semStart: su.semStart || '', semEnd: su.semEnd || '', daysOff: su.daysOff || [] };
}

async function once(choice, check) {
  setState('syncing');
  // Negotiate alongside the initial read. No records are sent or
  // accepted until this paper has a reconciled copy (rememberLive).
  const account = G.email, enabled = () => G.email === account && visible() && gLive();
  const receipt = unconfirmed;
  startLive(enabled, liveEvents);
  await import('./papers.js');
  const ui = await liveScreen();
  if (!ui || !activePaper() || !ui.editing()) await flushOpen();
  const M = await engine();
  check();
  const got = await read(check), B = got && got.app === 'Grading Studio sync' ? { work: got.work || {}, meta: got.meta || {}, tomb: got.tomb || {}, added: dvAdded(got.files), edits: {}, lib: got.lib, ls: got.ls || {} } : null;
  // An unreadable Planner file must stop the sync before grading changes
  // this browser, too. Re-read the local lessons when we apply the result.
  const planner = await planBeforeMerge(got && got.planT);
  // The teacher may have left while Drive was answering. Wait for that
  // screen's last save before reading local records for a closed merge.
  if (closingWork()) await flushOpen();
  check();
  // A save completed by flushOpen is already in the snapshot we are
  // about to read. Only saves after this point need a follow-up sync.
  if (clock.pending()) clock.start();
  const A = await localState(), dev = devId(), now = Date.now();
  check();
  let rows = [], tomb = A.tomb;
  const deferred = new Set(), waiting = new Map();
  // Still to be answered: about one student (id -> their keys), a card in the Library (id -> Drive's own), a whole assignment.
  // held: the assignments that go up as Drive has them, or with only this device's newer records on top (ownNews).
  let asks = [];
  const students = {}, cards = {}, held = new Map();
  if (B) {
    B.edits = A.edits;   // Word edits stay on the computer they were made on
    await addedDates(A, B);
    check();
    const v0 = S.libVer, original = textStrict('gs.lib');
    // driveMerge can remap a class id in place. Retain the actual inputs
    // so even a row opened during a download is checked before the write.
    const before = A.work;
    A.work = Object.fromEntries(Object.entries(before).map(([id, w]) => [id, { ...w }]));
    const live = planLive(A, B);
    const { libm, plan, left } = M.driveMerge(A, B, libNow(), dev, now, choice && choice.email === G.email ? choice : null);
    rows = plan.rows; tomb = plan.tomb;
    // Here each keeps its own version, and in Drive the other's, so every device goes on as it was. A question about a setting holds
    // the whole assignment, and so does one about a student while the rubric or the files differ too: a score never goes up under
    // rows it wasn't given on. This device's own copy counts as well: rows changed only on the other device would move its scores onto
    // the new ones before she has answered. A download being forgotten is not held, or its papers would stay with a note refusing their saves.
    asks = [...left.lib, ...left.work];
    if (asks.length) S.questions = { email: G.email, asks };
    for (const q of left.lib) { cards[q.id] = q.there; if (q.part && q.batchId && !tomb[q.batchId]) held.set(q.batchId, got.work[q.batchId]); }
    for (const q of left.work) {
      const row = rows.find(r => r.id === q.id);
      if (q.part || [row.work, before[q.id]].some(w => paperShape(w) !== paperShape(got.work[q.id]))) held.set(q.id, got.work[q.id]);
      else (students[q.id] ||= []).push(q.key);
    }
    // Only a confirmed local commit can advance the checked revision.
    // A stroke or pending save puts the decision off, never the edit.
    const hold = activePaper(), open = hold?.id;
    const paper = rows.find(row => row.id === open);
    clearDeferred();
    if (live.joined) rows.find(row => row.id === live.id).toB = true;
    // Papers just brought in have no work on either side, so there is nothing for the screen to take.
    if (paper && !held.has(open) && (paper.work && paper.toA || paper.kind === 'gone')) {
      const applied = await applyLive(hold, paper, live, check);
      check();
      if (!applied) {
        // Leave just this download as it is here, and what is new here on
        // top of Drive's copy there. Continue with the rest of the library
        // and Planner. Never advance the common copy or acknowledge an
        // unfinished revision.
        deferred.add(open);
        held.set(open, paper.work ? ownNews(before[open], live.there, paper.rows) : got.work[open]);
        const about = paper.setIn?.length || paper.setBoth?.length ? null : paper.rows?.filter(r => r.pick === 'b').map(r => r.key);
        if (hold !== activePaper()) S.again = true;
        else if (applied === false) deferLive(hold, () => syncNow(choice), about);
        else afterClosing(() => syncNow(choice));
      }
    }
    const came = rows.filter(r => r.kind === 'new' || r.kind === 'gone' && r.onA || r.toA || (r.meta && JSON.stringify(r.meta) !== JSON.stringify(r.ma)));
    const expected = { ...A.tomb };
    for (const row of came) if (row.id !== open && row.kind !== 'askGone' && !held.has(row.id)) {
      const gone = row.kind === 'gone', id = row.id;
      const stamp = gone && savedStamp(id);
      if (gone) row.tomb = tomb[id];
      const applied = await applyRow(row, P.source(got.files || {}), 'sync', null, prev => {
        check();
        return id !== openWork() && JSON.stringify(prev) === JSON.stringify(before[id] || null) &&
          JSON.stringify(deleted.json({})?.[id]) === JSON.stringify(A.tomb[id]);
      });
      check();
      if (applied === false) {
        deferred.add(id);
        held.set(id, got.work[id]);
        waiting.set(id, stamp);
      } else if (gone) expected[id] = tomb[id];
    }
    // a library saved while the rows above were written: merged in again, so the copy taken before doesn't write over it
    if (S.libVer !== v0 || original !== textStrict('gs.lib')) {
      const again = M.mergeLib(libNow(), libm.lib, { a: A.work, b: B.work, dev, now });
      if (again.asks.length) { const e = new Error('Library changed'); e.status = 412; throw e; }
      libm.lib = again.lib; libm.toA = true;
    }
    if (libm.toA) takeLibrary(libm.lib);
    const here = { ...tomb };
    for (const id of deferred) {
      if (A.tomb[id]) here[id] = A.tomb[id];
      else delete here[id];
    }
    const local = JSON.stringify(deleted.json({}) || {});
    if (local !== JSON.stringify(expected)) throw Object.assign(new Error('Downloads changed'), { status: 412 });
    if (local !== JSON.stringify(here)) takeTombs(here);
    if (got.plan && JSON.stringify(got.plan) !== JSON.stringify(planCopy.json(null))) savePref('gs.planCopy', got.plan);
    for (const [k, v] of Object.entries(M.mergeLs(carryLs(), B.ls, k => Object.keys(here).some(id => k.includes(id))))) takeLs(k, v);
    if (got.pt) { const m = M.planTimeMerge(planTime.json(null), got.pt); if (m.toA) takeLs('gsp.planTime', JSON.stringify(m.out)); }
    if (got.tn) { const m = M.taughtInMerge(taughtIn.json(null), got.tn); if (m.toA) takeLs('gsp.taughtIn', JSON.stringify(m.out)); }
  }
  // What goes up: the merged copy. A row's own "papers" says where they are kept, so it stays on each device.
  const out = { app: 'Grading Studio sync', v: 1, t: now, lib: libNow(), work: {}, meta: {}, tomb, ls: carryLs() };
  if (Object.keys(cards).length) out.lib = JSON.parse(M.libHold(JSON.stringify(out.lib), cards));
  const ids = new Set([...Object.keys(A.work), ...Object.keys(A.meta), ...rows.map(r => r.id)]);
  for (const id of ids) {
    if (tomb[id]) continue;
    if (held.has(id)) {
      const w = held.get(id), m = got.meta[id];
      if (w) out.work[id] = w;
      if (m) out.meta[id] = w && w !== got.work[id] ? M.metaFor(null, m, w, id) : m;
      continue;
    }
    const row = rows.find(r => r.id === id);
    let w = row ? row.work : A.work[id], m = row ? row.meta : A.meta[id];
    // Taking a change in bumps the local work and list times. Do not echo
    // those times (or the open student) back and wake the other device.
    const there = got?.work[id], same = there && row && !row.toB && JSON.stringify(w?.gone) === JSON.stringify(there.gone);
    if (students[id] && !same) {
      w = { ...w, s: { ...w.s } };
      for (const key of students[id]) if (there.s[key]) w.s[key] = there.s[key]; else delete w.s[key];
      m = M.metaFor(row.ma, row.mb, w, id);
    }
    if (w) out.work[id] = same ? there : w;
    if (m) {
      const { papers, size, ...rest } = m;
      if (same && got.meta[id]) rest.t = got.meta[id].t;
      out.meta[id] = rest;
    }
  }
  delete out.ls['gs.lib'];
  // The other device may have repaired a missing local copy. Check the
  // merged result before either file can be uploaded.
  syncGrading(out);
  if (out.ls['gs.focus']) try { out.ls['gs.focus'] = JSON.stringify(M.focusShared(JSON.parse(out.ls['gs.focus']))); } catch {}
  out.plan = (await planOf()) || (got && got.plan) || null;
  check();
  out.planT = await planSync(got && got.planT, M, planner);
  check();
  out.files = filesOut(got && got.files, tomb);
  const pt = planTime.json(null); if (pt && typeof pt === 'object') out.pt = pt;
  const tn = M.taughtInMerge(taughtIn.json(null), null).out; if (Object.keys(tn.items).length) out.tn = tn;
  const body = JSON.stringify(out);
  if (!got || body !== JSON.stringify({ ...got, t: now })) await write(body, check);
  cloud(out.files);
  // the pictures of big lessons go up after the marks (a few seconds' worth each sync), and the copies made go in now
  if (P.liteMake && await P.liteMake()) {
    const t = await planSync(out.planT, M);
    if (t !== out.planT) { out.planT = t; await write(JSON.stringify(out), check); }
  }
  check();
  elsewhere = waiting;
  if (!held.has(paperId())) rememberLive(out);
  startLive(enabled, liveEvents);  // this sync may itself have renewed the key
  if (!asks.length) S.questions = null;
  if (!deferred.size && receipt === unconfirmed) unconfirmed = null;
  if (asks.length) {
    setState('not');
    P.upSoon();
    return false;
  }
  if (deferred.size || clock.pending() || unconfirmed != null) {
    setState('saving');
    return false;
  }
  coord('gs.syncAt', now);
  setState('synced');
  S.onDone.forEach(f => f());
  P.upSoon();
}
// The revision we have actually reconciled. Reading a new version number
// alone (or a failed download) is never enough to advance it.
let checked, parked, signalSeen, unconfirmed, pendingChoice, lostUntil = 0, checking = false, generation = 0;
let elsewhere = new Map();
async function otherWindowChanged() {
  if (!elsewhere.size) return false;
  // Some browsers can request a lock but cannot inspect the holders.
  // Retry the guarded merge on the next check in that case.
  let held;
  try { held = (await navigator.locks?.query?.())?.held; } catch {}
  if (!held) return true;
  for (const [id, stamp] of elsewhere) {
    if (stamp !== savedStamp(id) || !held.some(lock => lock.name === viewLock(id))) return true;
  }
  return false;
}
const visible = () => GOK && G.email && !sampleOn() && !document.hidden && navigator.onLine !== false;
// Take one initial reading of both versions even on a very fast link.
const settled = () => !!signalSeen && direct() && performance.now() >= lostUntil;
const clock = driveClock({ visible, marking, direct: settled, poll, send: () => syncNow() });
const liveEvents = {
  lost() { lostUntil = performance.now() + 7000; clock.activity(); },
  received() {
    // Let the sender upload the burst. If it disappeared before saving,
    // our next quiet check reconciles the durable local copy with Drive.
    unconfirmed = performance.now();
    if (S.state === 'synced') setState('saving');
    clock.activity();
  },
};
function failed(e) {
  console.warn(e);
  const auth = e?.why === 'signin' || e?.why === 'closed';
  setState(auth ? 'signin' : e?.why === 'away' ? 'away' : navigator.onLine === false ? 'offline' : 'not');
  // A failed final storage read is also an unfinished sync. Retry the
  // revision even if neither device makes another edit.
  if (!auth && e?.why !== 'away') clock.backoff(e?.retryAfter || 0);
}
async function poll() {
  if (!visible() || checking || S.busy || paused() || !gLive() || !S.file) return;
  const started = generation;
  checking = true;
  try {
    const { version: v, signal } = await checkFiles();
    const retry = await otherWindowChanged();
    if (started !== generation || !visible()) return;
    if (!S.busy) going();
    if (signal !== undefined) {
      // The initial listing commonly contains our own offer. The link
      // is already searching then. Don't restart it on that first sight.
      if (v !== checked && v !== parked) pokeLive();
      else if (signalSeen) {
        const fresh = signal.filter(x => !signalSeen.includes(x));
        if (fresh.length || signal.length !== signalSeen.length) pokeLive(fresh.length === 1 ? fresh[0] : undefined);
      }
      signalSeen = signal;
    }
    if (unconfirmed != null && settled() && performance.now() - unconfirmed < 5000) clock.watch();
    else if (v !== checked && v !== parked || unconfirmed != null || retry) { clock.activity(); syncNow(); }
    else clock.watch();
  } catch (e) {
    if (started !== generation || e.why === 'dropped') return;   // whoever dropped it syncs next
    if (e.missing && e.missing === S.file) { S.file = null; syncNow(); }
    else failed(e);
  }
  finally { checking = false; }
}
export function syncNow(choice) {
  if (!G.email || sampleOn()) return Promise.resolve();
  if (S.busy && choice) return S.busy.then(() => syncNow(choice));
  if (S.busy) { S.again = true; return S.busy; }
  // A manual decision can arrive while the quota timer is running.
  // Keep it for this account until a merge rechecks the exact questions.
  if (choice?.email === G.email) pendingChoice = choice;
  choice = pendingChoice;
  if (navigator.onLine === false) { setState('offline'); return Promise.resolve(); }
  if (clock.waiting()) { setState('saving'); clock.watch(); return Promise.resolve(); }
  clock.start();
  const started = ++generation, email = G.email;
  const check = () => {
    if (started !== generation || G.email !== email || sampleOn()) throw Object.assign(new Error('Signed out'), { why: 'signin' });
  };
  S.busy = (async () => {
    for (let tries = 1; started === generation; tries++) {
      try {
        const complete = await once(choice, check);
        if (started === generation) {
          pendingChoice = undefined;
          if (complete === false) parked = S.file?.ver;
          else { checked = S.file?.ver; parked = undefined; }
          clock.success();
          going();
        }
        return;
      } catch (e) {
        if (started !== generation) return;
        if (e.missing && e.missing === S.file && tries < 5) { S.file = null; continue; }
        // a request that had gone quiet was given up: this round starts again, so two never run at once
        if (e.why === 'dropped') { S.again = false; continue; }
        // the other device saved first: merge again with what it saved, a little later each time, and stop after a few tries
        if (e && e.status === 412 && tries < 5) { await new Promise(r => setTimeout(r, 500 * 2 ** tries + Math.random() * 500)); continue; }
        failed(e); return;
      }
    }
  })().finally(() => { S.busy = null; if (S.again) { S.again = false; syncNow(); } });
  return S.busy;
}
// A press on Sync now, and coming back: nothing old is waited for. On an iPhone with no key left the press goes to Google first.
export function pressSync(choice) {
  dropQuiet(); clock.hurry();
  return G_REDIRECT && G.email && !gLive() && navigator.onLine !== false && !sampleOn() ? gToken(true) : syncNow(choice);
}
export function syncSoon() {
  if (!G.email || sampleOn()) return;
  if (navigator.onLine === false) setState('offline');
  else if (!clock.waiting() && !paused()) setState('saving');
  clock.save();
}
export async function signIn() {
  if (sampleOn()) return 'sample';
  if (!gcid()) return 'setup';
  await gToken(true);
  await whoAmI();
  syncNow();
  return G.email;
}

/* the Planner through Drive (src/app/drive.js planSync, planHere, planApply): lessons, units, the timetable, the comment bank,
   activities and words, both ways, in a file of its own. What changed here since the last sync is found by comparing with what
   was seen then (gs.planSeen). A lesson too big to send stays on its own device; a phone gets a copy of it with its pictures in
   Drive, made by whole/papers.js (planLite) once that part is loaded. */
const PLAN_NAME = 'grading-studio-plan.json', PLAN_KEYS = ['setup', 'units', 'bank', 'activities', 'words', 'deflook'], PLAN_BIG = 2e6;
const PF = { file: null };
export function resetSync() {
  ++generation; checked = parked = signalSeen = unconfirmed = pendingChoice = undefined; lostUntil = 0; clock.reset(); resetQuota(); S.again = false;
  elsewhere.clear();
  resetLive();
  S.questions = S.file = PF.file = null;
  S.state = S.stop = '';
}
const planVer = async () => syncRevision((await (await gsync('files/' + PF.file.id + '?fields=id,version')).json()).version);
async function planRead() {
  if (!PF.file) PF.file = syncListing(await (await gsync('files?spaces=appDataFolder&orderBy=createdTime&fields=nextPageToken,incompleteSearch,files(id)&q=' + encodeURIComponent("name='" + PLAN_NAME + "' and trashed=false"))).json());
  if (!PF.file) return null;
  PF.file.ver = await planVer();
  return syncPlanner(await (await gsync('files/' + PF.file.id + '?alt=media')).json());
}
async function planWrite(body) {
  if (PF.file) {
    if (await planVer() !== PF.file.ver) throw Object.assign(new Error('changed on another device'), { status: 412 });
    await gsync('https://www.googleapis.com/upload/drive/v3/files/' + PF.file.id + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
  } else {
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify({ name: PLAN_NAME, parents: ['appDataFolder'] })], { type: 'application/json' }));
    fd.append('file', new Blob([body], { type: 'application/json' }));
    PF.file = { id: (await (await gsync('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body: fd })).json()).id };
  }
  PF.file.ver = await planVer();
}
const planOutV = (k, v) => k === 'units' && Array.isArray(v) ? v.map(u => { if (!u || typeof u !== 'object') return u; const { _file, _mod, ...x } = u; return x; }) : v;
export const shaLite = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length.toString(36); };
async function planHere() {
  let seen = planSeen.json(null) || { keys: {}, ids: [], gone: {}, t: {} };
  const all = (await lessons.entries()).map(([, v]) => v), kvs = {};
  for (const k of PLAN_KEYS) { const v = await kv.get(k); if (v !== undefined) kvs[k] = planOutV(k, v); }
  if (!all.length && !Object.keys(kvs).length && (seen.ids || []).length) seen = { keys: {}, ids: [], gone: { ...(seen.gone || {}) }, t: {} };
  const A = { lessons: {}, kv: {}, gone: { ...(seen.gone || {}) } }, ids = new Set(), big = new Set(), bigInfo = {}, bigL = {}, liteL = {};
  for (const l of all) {
    if (!l || !l.id) throw new Error('Unreadable lesson');
    const { _file, _mod, _sync, ...x } = l, j = JSON.stringify(x); ids.add(x.id);
    if (x._lite || j.includes('"src":"gsblob:')) { liteL[x.id] = x; continue; }
    if (j.length > PLAN_BIG) { big.add(x.id); bigL[x.id] = x; bigInfo[x.id] = { title: String(x.title || '').slice(0, 200), slots: Array.isArray(x.slots) ? x.slots.map(s => ({ classId: s && s.classId, date: s && s.date })) : [], updated: x.updated || 0 }; continue; }
    A.lessons[x.id] = x;
  }
  const lost = [];
  for (const id of seen.ids || []) if (!ids.has(id) && !A.gone['l:' + id] && !(PHONE && (seen.lite || []).includes(id))) lost.push(id);
  for (const [k, v] of Object.entries(kvs)) { const h = shaLite(JSON.stringify(v)); A.kv[k] = { v, t: seen.keys[k] === h ? (seen.t[k] || 0) : seen.at ? -1 : null }; }
  const mine = !seen.at ? !!(all.length || Object.keys(kvs).length) : lost.length > 0 || JSON.stringify(bigInfo) !== JSON.stringify(seen.big || {}) || Object.values(A.kv).some(x => x.t === -1) || [...ids].some(id => !(seen.ids || []).includes(id) && !liteL[id]) || Object.values(A.lessons).some(l => (l.updated || 0) > (seen.at || 0))
    || (!PHONE && [...big].some(id => !(seen.liteDone || []).includes(id)));
  return { A, seen, big, bigInfo, bigL, liteL, lost, mine };
}
// The copies of big lessons for a phone (whole/papers.js): { made: id -> { updated, lite }, due: [] }.
export const LITE = { made: new Map(), due: [] };
async function planBeforeMerge(remoteT) {
  const { mine, seen } = await planHere();
  if (!mine && remoteT && remoteT === seen.planT) return;
  return (await planRead()) ?? { lessons: {}, kv: {}, gone: {} };
}
async function planSync(remoteT, M, checked) {
  LITE.due = [];
  if (sampleOn()) return remoteT;
  const here = await planHere(); if (!here) return remoteT;
  const { A, seen, big, bigInfo, bigL, liteL, lost, mine } = here;
  if (!mine && remoteT && remoteT === seen.planT) return remoteT;
  const now = Date.now(), B = checked ?? (await planRead()) ?? { lessons: {}, kv: {}, gone: {} };
  for (const id of lost) A.gone['l:' + id] = now;
  for (const [k, x] of Object.entries(A.kv)) if (x.t === -1) x.t = now; else if (x.t === null) x.t = B.kv && B.kv[k] ? 0 : now;
  for (const id of big) { delete A.gone['l:' + id]; if (B.lessons && B.lessons[id]) A.lessons[id] = B.lessons[id]; }
  for (const id of Object.keys(liteL)) delete A.gone['l:' + id];
  const lite = {}, liteDone = [], waits = new Set();
  if (!PHONE) for (const id of big) {
    const u = bigL[id].updated || 0, m = LITE.made.get(id), d = B.lite && B.lite[id] && typeof B.lite[id] === 'object' && B.lite[id].id === id && (B.lite[id].updated || 0) === u ? B.lite[id] : null;
    if (m && m.updated === u) { if (m.lite) lite[id] = m.lite; liteDone.push(id); }
    else if (d && (seen.liteDone || []).includes(id)) { LITE.made.set(id, { updated: u, lite: d }); lite[id] = d; liteDone.push(id); }
    else { waits.add(id); LITE.due.push(bigL[id]); }
  }
  for (const id of LITE.made.keys()) if (!big.has(id)) LITE.made.delete(id);
  A.lite = lite;
  const Mg = M.mergePlan(A, B);
  const bigs = { ...(B.big && typeof B.big === 'object' ? B.big : {}) };
  for (const id of Object.keys(bigs)) if (Mg.gone['l:' + id] || (A.lessons[id] && !big.has(id))) delete bigs[id];
  for (const [id, b] of Object.entries(bigInfo)) bigs[id] = waits.has(id) ? { ...b, why: 'up' } : b;
  for (const id of Object.keys(bigs)) if (Mg.lite && Mg.lite[id] && (Mg.lite[id].updated || 0) >= ((bigs[id] && bigs[id].updated) || 0)) delete bigs[id];
  if (Object.keys(bigs).length) Mg.big = bigs;
  if (JSON.stringify(planBig.json(null) || {}) !== JSON.stringify(bigs)) savePref('gs.planBig', bigs);
  await planApply(A, Mg, big, liteL);
  const body = JSON.stringify(Mg), t = shaLite(body);
  const was = { keys: Object.fromEntries(Object.entries(Mg.kv).map(([k, x]) => [k, shaLite(JSON.stringify(x.v))])), t: Object.fromEntries(Object.entries(Mg.kv).map(([k, x]) => [k, x.t])), ids: [...new Set([...Object.keys(Mg.lessons), ...big])], gone: Mg.gone, big: bigInfo, lite: Object.keys(Mg.lite || {}), liteDone, at: now };
  savePref('gs.planSeen', { ...was, planT: null });
  if (JSON.stringify(B) !== body) await planWrite(body);
  savePref('gs.planSeen', { ...was, planT: t });
  return t;
}
async function planApply(A, M, big, liteL = {}) {
  const lite = PHONE && M.lite && typeof M.lite === 'object' ? M.lite : {}, had = {}, put = [];
  for (const id of new Set([...Object.keys(M.lessons), ...Object.keys(lite)])) {
    if (big.has(id)) continue;
    const f = M.lessons[id], c = lite[id] && typeof lite[id] === 'object' && lite[id].id === id ? lite[id] : null;
    const w = c && (!f || (c.updated || 0) > (f.updated || 0)) ? { ...c, _lite: 1 } : f, here = liteL[id] || A.lessons[id];
    if (!w || (liteL[id] && (w.updated || 0) < (liteL[id].updated || 0)) || JSON.stringify(here) === JSON.stringify(w)) continue;
    had[id] = here; put.push(w);
  }
  const del = Object.keys(M.gone).filter(k => k.startsWith('l:')).map(k => k.slice(2)).filter(id => (A.lessons[id] || liteL[id]) && !big.has(id));
  for (const id of del) had[id] = liteL[id] || A.lessons[id];
  const keys = Object.entries(M.kv).filter(([k, x]) => !A.kv[k] || JSON.stringify(A.kv[k].v) !== JSON.stringify(x.v)).map(([k, x]) => [k, x.v]);
  if (!put.length && !del.length && !keys.length) return;
  await takePlan({ put, del, keys, had, seenKv: Object.fromEntries(Object.entries(A.kv).map(([k, x]) => [k, x.v])), out: planOutV });
}

/* Full syncs still run on returning and every five minutes. Between those,
   only a local save or a changed revision needs the whole file. */
let started = false;
export function startDrive() {
  if (started || typeof window === 'undefined') return; started = true;
  const back = () => {
    if (!visible()) return;
    clock.activity(); dropQuiet(); clock.hurry();
    if (gAuto() && !G_REDIRECT && G.token && G.exp - Date.now() < 15 * 60000 && !back.busy) { back.busy = true; gRenew().catch(() => {}).finally(() => { back.busy = false; syncNow(); }); return; }
    syncNow();
  };
  const leave = () => { G.quiet = true; clock.stop(); if (clock.pending() && G.email && gLive() && !sampleOn()) syncNow(); };
  let opened = paperId();
  window.addEventListener('hashchange', () => {
    const id = paperId();
    if (id === opened) return;
    opened = id;
    signalSeen = undefined;
    clock.activity();
    changePaper(() => { if (visible() && gLive()) syncNow(); });
  });
  window.addEventListener('offline', () => { clock.stop(); if (G.email && !sampleOn()) setState('offline'); });
  window.addEventListener('online', back);
  window.addEventListener('focus', back);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { G.quiet = false; back(); } else leave(); });
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', e => { if (document.visibilityState === 'visible') { G.quiet = false; if (e.persisted) back(); } });
  setInterval(() => { if (G.email && GOK && document.visibilityState === 'visible' && gLive() && !S.busy && !sampleOn()) syncNow(); }, 5 * 60000);
  try { new BroadcastChannel('gs-plan-out').onmessage = () => syncSoon(); } catch {}
  // Signed in last time: reconnect quietly when the page opens. On an iPhone's home screen that's a trip to Google and back, once an hour at most.
  if (GOK && G.email && gcid() && !sampleOn()) setTimeout(() => {
    if (G_REDIRECT && !gLive()) {
      if (navigator.onLine === false) return setState('offline');
      let last = 0; try { last = +sessionStorage.getItem('gs.gQuiet') || 0; } catch {}
      if (Date.now() - last > 50 * 60000) { try { sessionStorage.setItem('gs.gQuiet', String(Date.now())); } catch {} return gRedirect(SYNC_SCOPE, true); }
      return setState('signin');
    }
    gToken(false).then(() => { changed(); syncNow(); }).catch(failed);
  }, 400);
  // Back from signing in on Google's page with no account kept yet: finish signing in.
  if (GOK && G_REDIRECT && G.token && !G.email) setTimeout(() => whoAmI().then(() => syncNow()).catch(e => console.error(e)), 400);
  onGoogle(() => {});
}
