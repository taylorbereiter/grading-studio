/* ---------------- saved-data versions: a safety copy, then any format changes, before the app starts ---------------- */
// Saved work has a format version, kept in localStorage as gs.dataV. No key means 1, the format from before versions.
// To change how work is stored, add a step to MIGRATIONS with the next number:
//   { to: 2, name: 'What changes', run: async m => { await m.eachWork(d => { d.newThing ||= {}; }); } }
// Rules for a step:
// - Additive only. Old keys stay readable, and the app must still cope with a record that hasn't got the new thing.
// - Safe to run twice on the same record. Restoring an old backup can leave old and new records side by side, and the step runs again.
// - Change data only through m (below), so a failure can be undone. Papers (the files as opened) never change.
// A safety copy of everything but the papers is made first, all or nothing. If it can't be made, nothing changes.
// An update cut short (a closed tab, a crash) starts again with the copy it already has: another would only copy half-changed work.
// TRY_KEY names that copy while a try is under way. The app starting normally clears it: she may have worked since, so that copy is too old to go back to.
// If a step fails, everything goes back as it was and the version stays put. The next load tries again, and its fresh copy takes the failed try's place.
// A step that's still going after STUCK_MS offers a way out. Stopping it puts everything back, and it waits for the next app version or a new step.
// The whole app waits for this in gsData.boot. With nothing to do it starts right away, in the same tick.
const gsData = (() => {
  'use strict';
  const APP_VERSION = '/*@@VERSION@@*/';   // from package.json, the one place it's set
  const MIGRATIONS = [
  ];
  const DATA_V = Math.max(1, ...MIGRATIONS.map(s => s.to));
  const STUCK_MS = 30000, TRY_KEY = 'gsm.try';
  const info = { note: '' };   // shown once the app is up
  const endTry = () => { try { localStorage.removeItem(TRY_KEY); } catch {} };
  let stopped = false;   // she stopped a stuck update: a step still running can't change anything from here on
  const live = () => { if (stopped) throw new Error('This update was stopped'); };

  const version = () => { let v = 0; try { v = +JSON.parse(localStorage.getItem('gs.dataV')); } catch {} return v >= 1 ? v : 1; };
  const { STORES, lsKeys, withDb, readAll, writeAll, markCopy, snapshot, snapshots, readCopy, putBack, putBackData, forget } = makeSafetyCopies({ APP_VERSION, version, live });

  /* format changes */
  const m = {
    lsKeys,
    lsGet: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    lsSet: (k, v) => { live(); localStorage.setItem(k, JSON.stringify(v)); },   // throws when full, which stops the update and undoes it
    // fn changes a record in place. Records aren't deleted here on purpose.
    async eachRecord(dbName, name, fn) {
      if (name === 'papers') throw new Error('Papers never change');
      if (!STORES.some(([d, n]) => d === dbName && n === name)) throw new Error('A step can only change what a safety copy holds');
      live();
      await withDb(dbName, async db => {
        if (!db.objectStoreNames.contains(name)) return;
        const all = await readAll(db, name);
        for (let i = 0; i < all.k.length; i++) await fn(all.v[i], all.k[i]);
        live();
        await writeAll(db, name, o => all.k.forEach((k, i) => o.put(all.v[i], k)));
      });
    },
    // Each download's marks and scores live in two places, and both need the same change.
    async eachWork(fn) {
      for (const k of lsKeys('gs.b.')) { const d = m.lsGet(k); if (d) { await fn(d, k); m.lsSet(k, d); } }
      await m.eachRecord('grading-studio-keep', 'work', fn);
    },
  };
  // Which safety copy this try goes back to if it has to.
  async function prepare() {
    const last = (await snapshots()).find(s => s.state);   // the newest copy made for an update
    if (last && last.state === 'stopped' && last.app === APP_VERSION && last.toV === DATA_V) return { hold: true };
    if (last && last.state === 'running' && version() < last.toV && localStorage.getItem(TRY_KEY) === last.id) return { id: last.id };
    const snap = await snapshot('Before updating how your work is saved', DATA_V, { state: 'running', replace: last && (last.state === 'failed' || last.state === 'stopped') ? last.id : null });
    if (snap) try { localStorage.setItem(TRY_KEY, snap.id); } catch {}
    return snap ? { id: snap.id } : {};   // no copy means a brand-new browser: going back means going back to nothing
  }
  async function migrate(stop) {
    const from = version(), todo = MIGRATIONS.filter(s => s.to > from).sort((a, b) => a.to - b.to);
    if (!todo.length) return;   // another tab got here first
    let p;
    try { p = await Promise.race([prepare(), stop]); }
    catch (e) {
      console.error(e);
      info.note = stopped ? 'You stopped an update to how your work is saved before it changed anything. Your work is safe. It will try again next time you open this page.'
        : e && e.name === 'QuotaExceededError' ? 'There’s an update to how your work is saved, but this computer doesn’t have room for a safety copy first, so nothing was changed. Your work is safe. Free up some disk space and reload this page.'
        : 'There’s an update to how your work is saved, but the safety copy that comes first couldn’t be made, so nothing was changed. Your work is safe. Reload this page to try again.';
      return;
    }
    if (p.hold) { info.note = 'An update to how your work is saved got stuck, so it’s on hold and your work is just as it was. Nothing is lost. It will try again when Grading Studio gets a new version.'; return; }
    for (const s of todo) {
      try { await Promise.race([s.run(m), stop]); localStorage.setItem('gs.dataV', JSON.stringify(s.to)); }
      catch (e) {
        console.error('Saved-data update failed: ' + s.name, e);
        endTry();
        try {
          await putBackData(p.id ? await readCopy(p.id) : { ls: {}, stores: {} });
          if (p.id) await markCopy(p.id, stopped ? 'stopped' : 'failed');
          info.note = stopped ? 'You stopped an update to how your work is saved, so everything was put back exactly as it was. Nothing is lost. It will try again when Grading Studio gets a new version.'
            : 'An update to how your work is saved didn’t finish, so everything was put back exactly as it was. Nothing is lost.';
        } catch (e2) { console.error(e2); info.note = 'An update to how your work is saved didn’t finish, and neither did putting it back. A safety copy is kept: use Put back under Saving and carrying on this page.'; }
        return;
      }
    }
    endTry();
    if (p.id) await markCopy(p.id, 'done');
  }
  function boot(start) {
    let pending = false;
    try { pending = MIGRATIONS.some(s => s.to > version()); if (version() > DATA_V) info.note = 'A newer copy of Grading Studio last saved your work in this browser. Your work is safe, but please open the newest copy to keep working on it.'; } catch {}
    if (!pending) { endTry(); return start(); }
    const el = document.getElementById('bootNote'), say = t => { if (el) { el.textContent = t; el.hidden = false; } };
    let stop; const stopP = new Promise((_, rej) => { stop = rej; }); stopP.catch(() => {});
    say('Updating how your work is saved. One moment…');
    let t = setTimeout(() => say('Another Grading Studio tab is updating your work. Look in that tab, or close it, and this one will carry on.'), STUCK_MS);   // only one tab at a time gets past the lock
    const run = () => {
      clearTimeout(t); say('Updating how your work is saved. One moment…');
      t = setTimeout(() => {
        say('This is taking longer than it should. You can keep waiting, or stop the update: your work goes back exactly as it was, and you can carry on.');
        const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'bootStop'; b.textContent = 'Stop and put my work back';
        b.onclick = () => { b.disabled = true; b.textContent = 'Putting your work back…'; stopped = true; stop(new Error('Stopped')); };
        if (el) el.append(' ', b);
      }, STUCK_MS);
      return migrate(stopP);
    };
    const done = () => { clearTimeout(t); if (el) { el.textContent = ''; el.hidden = true; } start(); };
    (navigator.locks ? navigator.locks.request('gs-migrate', run) : run()).then(done, e => { console.error(e); done(); });
  }
  return { APP_VERSION, DATA_V, info, version, boot, snapshot, snapshots, readCopy, putBack, putBackData, forget };
})();
