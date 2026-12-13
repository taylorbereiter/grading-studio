/* ---------------- On a phone: what's left, quick scores, to-dos and the focus timer, nothing that needs the papers ----------------
   Grading Studio added to an iPhone's Home Screen (or opened in a phone's browser) shows a narrow version of the same app, with the
   same saved work. Papers stay on the computer: here the teacher sees what is left to score, types scores in for a whole class one
   student under another, ticks off to-dos and runs the focus timer. ?phone=1 in the address turns it on anywhere (to try it on a
   computer), ?phone=0 turns it off on a phone. */
var PHONE = (() => {   // var: the address is read (routeOf) before this file runs
  try {
    const q = new URLSearchParams(location.search).get('phone');
    if (q === '1' || q === '0') localStorage.setItem('gs.phone', q);
    const k = localStorage.getItem('gs.phone');
    if (k === '1' || k === '0') return k === '1';
  } catch {}
  // a phone's screen, not a narrow window on a computer
  return Math.min(screen.width, screen.height) < 600 && matchMedia('(pointer: coarse)').matches;
})();
if (PHONE) {
  document.documentElement.classList.add('gsphone');
  const nav = document.createElement('nav');
  nav.className = 'phnav'; nav.id = 'phNav'; nav.setAttribute('aria-label', 'Main');
  const ic = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
  nav.innerHTML = [['#/', 'Today', 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8'],
    ['#/plans', 'Plans', 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6'], ['#/scores', 'Scores', 'M4 5h16M4 12h16M4 19h10M17 17l2 2 3-4'], ['#/todo', 'To do', 'M5 12l4 4 10-10'], ['#/more', 'More', 'M4 6h16M4 12h16M4 18h16']]
    .map(([h, l, d]) => '<a href="' + h + '" data-phnav="' + h + '">' + ic(d) + '<span>' + l + '</span>' + (h === '#/more' ? '<i class="phbadge" hidden></i>' : '') + '</a>').join('');
  document.body.appendChild(nav);
  // A newer version: a bar just above the tabs on every screen, so Update now is one tap away (safe.js, updRender)
  const bar = document.createElement('div'); bar.className = 'phupd'; bar.id = 'phUpd'; bar.hidden = true; bar.setAttribute('role', 'status');
  document.body.appendChild(bar);
}
function phNavRender() {
  if (!PHONE) return;
  const v = routeNow().v, on = v === 'scores' ? '#/scores' : v === 'plans' ? '#/plans' : v === 'todo' ? '#/todo' : v === 'more' || v === 'settings' || v === 'help' ? '#/more' : '#/';
  for (const a of document.querySelectorAll('[data-phnav]')) { const me = a.dataset.phnav === on; a.classList.toggle('on', me); if (me) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
}
window.addEventListener('hashchange', phNavRender);

/* Scores: a class, then one of its assignments, then every student with a box for the score. Saved the same way as typing in the
   Gradebook (bkParse, bkPut), so the Gradebook, term grades and the sidebar's counts on the computer read them as typed in there. */
const ph = { cols: null, ver: -1, busy: null, lib: null, later: false };
async function phCols() {
  if (ph.cols && ph.ver === libVer && ph.lib === lib) return ph.cols;
  if (!ph.busy) { const at = lib; ph.busy = bkLoad().then(c => { ph.cols = c; ph.ver = libVer; ph.lib = at; ph.busy = null; return c; }); }
  return ph.busy;
}
const phHash = (c, key) => '#/scores' + (c ? '/' + encodeURIComponent(c.id) + (key ? '/' + encodeURIComponent(key) : '') : '');
// How far along a column is: students with a score, Missing or Excused, out of the roster.
function phCount(c, col) { let n = 0; for (const nm of c.names) { const x = col.cells.get(nm); if (x && (x.pct != null || x.st === 'missing' || x.st === 'excused' || x.xc || x.fb)) n++; } return n; }
async function phScoresRender(r) {
  const box = $('#phScores'); if (!box) return;
  const classes = lib.classes.filter(c => c.names.length);
  if (!classes.length) { box.innerHTML = '<p class="muted">Add a class with its roster on your computer first. It shows here once your work is synced.</p>'; return; }
  const c = classById(r.cls) || classById(store.get('gs.phCls', '')) || classes[0];
  store.set('gs.phCls', c.id);
  const chips = '<div class="phchips" role="group" aria-label="Class">' + classes.map(k => '<a class="phchip' + (k === c ? ' on' : '') + '" href="' + phHash(k) + '"' + (k === c ? ' aria-current="true"' : '') + '><i style="background:' + esc(classColor(k)) + '"></i><span data-raw>' + esc(k.name) + '</span></a>').join('') + '</div>';
  if (!ph.cols) box.innerHTML = chips + '<p class="muted">Looking through your saved work…</p>';
  const cols = bkClassCols(c, await phCols());
  if (!$('#phScores') || routeNow().v !== 'scores') return;
  const col = r.key && cols.find(x => x.key === r.key);
  if (col) return phOneRender(box, c, col);
  // newest first; the ones still waiting for scores at the top
  const rows = cols.slice().reverse().map(x => ({ x, n: phCount(c, x) })).sort((a, b) => (a.n >= c.names.length) - (b.n >= c.names.length));
  const fresh = c.units.flatMap(u => u.items).filter(it => !cols.some(x => x.it === it) && it.type !== 'fm' && !it.done);
  box.innerHTML = chips + phAttLink(c) + '<h2 class="tcap">Assignments</h2><div class="tcard phlist">' +
    (rows.length ? rows.map(({ x, n }) => '<a class="phitem" href="' + phHash(c, x.key) + '"><span class="phn"><b data-raw>' + esc(x.name) + '</b><small>' + esc([x.due ? 'due ' + bkDay(x.due) : '', x.d ? 'papers on your computer' : '', bkLabel(x.type, true)].filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="phc' + (n >= c.names.length ? ' done' : '') + '">' + (n >= c.names.length ? '✓' : n + ' / ' + c.names.length) + '</span></a>').join('') : '<p class="muted phpad">No scores in this class yet.</p>') + '</div>' +
    (fresh.length ? '<h2 class="tcap">Start typing scores for</h2><div class="tcard phlist">' + fresh.slice(-8).reverse().map(it => '<button class="phitem" data-phnew="' + esc(it.id) + '"><span class="phn"><b data-raw>' + esc(it.name) + '</b><small>' + esc(it.due ? 'due ' + bkDay(it.due) : 'no scores yet') + '</small></span><span class="phc">+</span></button>').join('') + '</div>' : '');
}
function phOneRender(box, c, col) {
  const max = col.typed && col.typed.max, s = (col.typed && col.typed.s) || {}, fm = col.type === 'fm' && !(col.typed && col.typed.lv);
  const see = !!col.dl && canOpen(keptMeta.get(col.dl));   // the papers are kept here, or waiting in her Drive
  const row = (n, i) => {
    const cell = col.cells.get(n), paper = col.d && cell && !cell.typed, r = s[n] || {};
    const val = paper ? (cell.total != null ? fmtNum(cell.total) + (cell.max ? ' / ' + fmtNum(cell.max) : '') : cell.pct != null ? cell.pct + '%' : cell.st || '') : bkCellVal(r, col);
    const st = (paper ? cell.st : r.st) || '';
    return '<div class="phstu' + (st ? ' st-' + st : '') + '"><span class="phname" data-raw>' + esc(bkWho(n, i)) + '</span>' +
      (fm && !paper ? '<button class="phfb" data-phfb="' + esc(n) + '" aria-pressed="' + !!r.fb + '">' + (r.fb ? '✓ Feedback complete' : 'Feedback complete?') + '</button>' : paper ? '<span class="phpaper" title="Scored on the paper, on your computer">' + esc(val) + '</span>' + (see ? '<button class="icon phsee" data-phsee="' + esc(n) + '" aria-label="' + esc('See the paper for ' + bkWho(n, i)) + '">' + PH_EYE + '</button>' : '') :
        '<input class="phin" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="' + esc(st === 'missing' || st === 'excused' ? '' : val) + '" placeholder="' + (st === 'missing' ? 'Missing' : st === 'excused' ? 'Excused' : '–') + '" data-phn="' + esc(n) + '" aria-label="' + esc('Score for ' + bkWho(n, i)) + '">' +
        kmWrap('⋯', 'class="icon phmore" aria-label="' + esc('More for ' + bkWho(n, i)) + '"', '<button class="mitem" data-phst="missing" data-phn="' + esc(n) + '">Missing</button><button class="mitem" data-phst="excused" data-phn="' + esc(n) + '">Excused</button><button class="mitem" data-phst="" data-phn="' + esc(n) + '">Clear</button>', 'right')) + '</div>';
  };
  box.innerHTML = '<div class="phtop"><a class="btn sm" href="' + phHash(c) + '">← <span data-raw>' + esc(c.name) + '</span></a></div>' +
    '<h2 class="phtitle" data-raw>' + esc(col.name) + '</h2><p class="muted phsub" id="phSub">' + esc([max ? 'Out of ' + fmtNum(+max) : '', '<n> of ' + c.names.length + ' done', fm ? 'Tap a student when their feedback is complete' : 'Saved as you type'].filter(Boolean).join(' · ')).replace('&lt;n&gt;', '<b id="phDone">' + phCount(c, col) + '</b>') + '</p>' +
    (col.d ? '<p class="muted phsub">Students with a scored paper show its score. Type one in for anyone without a paper.</p>' : '') +
    '<div class="tcard phstus" data-phcol="' + esc(col.key) + '">' + c.names.map(row).join('') + '</div>';
}
// A score typed in: kept when the box is left, and Next (Enter) goes to the student below.
function phPut(colKey, n, text, st) {
  const col = ph.cols && ph.cols.find(x => x.key === colKey); if (!col) return false;
  // a sync may have brought in a whole new library since the list was drawn: write into today's copy of the assignment, not the old one
  if (ph.lib !== lib && col.it) { const f = findItem(col.it.id); if (!f) return false; col.it = f.it; col.typed = f.it.typed || null; }
  if (!col.typed && col.d) col.typed = { max: bkColMax(col), s: {} };
  const r = ((col.typed || {}).s || {})[n] || {};
  const rec = st != null ? (st ? { v: null, st } : null) : bkParse(text, r, col);
  if (rec === undefined) { toast('That isn’t a score, so it was left as it was.'); return false; }
  if (!col.typed) col.typed = { max: null, s: {} };
  bkPut(col, n, rec); bkSaveLib(); ph.ver = libVer;
  return true;
}
document.addEventListener('change', e => {
  const i = e.target.closest && e.target.closest('.phin'); if (!i) return;
  const key = i.closest('[data-phcol]').dataset.phcol;
  if (phPut(key, i.dataset.phn, i.value)) phDone();
});
// After a sync brought in changes: draw Scores again, but not under the teacher's thumb. While a box has the keyboard it waits for them to leave the list.
function phSynced() {
  if (routeNow().v === 'att') return phAttRender(routeNow());
  if (routeNow().v !== 'scores') return;
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.phstus')) { ph.later = true; return; }
  ph.cols = null; ph.later = false; phScoresRender(routeNow());
}
document.addEventListener('focusout', () => setTimeout(() => {
  if (ph.later && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('.phstus'))) phSynced();
}, 0));
// The count at the top, without drawing the list again (that would take the keyboard away from the next student).
function phDone() {
  ph.ver = -1;
  const el = $('#phDone'); if (!el) return;
  el.textContent = [...document.querySelectorAll('.phstu')].filter(x => x.querySelector('.phpaper') || (x.querySelector('.phin') && (x.querySelector('.phin').value.trim() || x.matches('.st-missing,.st-excused'))) || x.querySelector('.phfb[aria-pressed="true"]')).length;
}
document.addEventListener('keydown', e => {
  const i = e.target.closest && e.target.closest('.phin'); if (!i || e.key !== 'Enter') return;
  e.preventDefault(); const all = [...document.querySelectorAll('.phin')], nx = all[all.indexOf(i) + 1];
  if (nx) nx.focus(); else i.blur();
});
document.addEventListener('click', e => {
  const s = e.target.closest('[data-phst]');
  if (s) { const key = s.closest('[data-phcol]').dataset.phcol; if (phPut(key, s.dataset.phn, '', s.dataset.phst)) { ph.cols = null; phScoresRender(routeNow()); } return; }
  const fb = e.target.closest('[data-phfb]');
  if (fb) { const key = fb.closest('[data-phcol]').dataset.phcol, col = ph.cols.find(x => x.key === key), r = ((col.typed || {}).s || {})[fb.dataset.phfb] || {}; if (!col.typed) col.typed = { max: null, s: {} }; bkPut(col, fb.dataset.phfb, { ...r, v: null, fb: !r.fb }); bkSaveLib(); const on = !r.fb; fb.setAttribute('aria-pressed', on); fb.textContent = on ? '✓ Feedback complete' : 'Feedback complete?'; phDone(); return; }
  const nw = e.target.closest('[data-phnew]');
  if (nw) {
    const f = findItem(nw.dataset.phnew); if (!f) return;
    askTextDlg('Out of how many points? Leave it empty to type percents.', '', { ok: 'Start' }).then(v => {
      if (v == null) return;
      const max = parseFloat(String(v).replace(',', '.'));
      f.it.typed = { max: max > 0 ? max : null, s: {} }; saveLib(); ph.cols = null;
      go(phHash(classById(f.c.id) || f.c, f.it.id));
    });
  }
});
/* Attendance: today's, for one class, one large row per student. A tap goes Present, Absent, Late and back to Present; ⋯ has Absent, excused,
   a note and Clear. Saved through attSet, attTake and attClear (attend.js), the same as the Attendance tab on the computer, so Undo and
   the merge between devices treat it the same (a class's day merges as a whole: changed on both before a sync, the later day stays). */
const PH_ATT_NEXT = { p: 'a', a: 'l', e: 'l', l: 'p' };
const phAttHash = c => '#/att/' + encodeURIComponent(c.id);
// On Scores, above a class's assignments: today's attendance for it.
function phAttLink(c) {
  if (!attOn()) return '';
  const d = attToday(), r = attRec(c, d);
  return '<div class="tcard phlist"><a class="phitem" href="' + phAttHash(c) + '" data-phattgo><span class="phn"><b>Attendance</b><small>' + esc(r ? attSay(attDayCount(c, d)) : 'Not taken yet') + '</small></span><span class="phc' + (r ? ' done' : '') + '" aria-hidden="true">' + (r ? '✓' : '›') + '</span></a></div>';
}
function phAttRender(r) {
  const box = $('#phAtt'); if (!box) return;
  if (!attOn()) return go('#/', true);
  const classes = lib.classes.filter(c => c.names.length);
  if (!classes.length) { box.innerHTML = '<p class="muted">Add a class with its roster on your computer first. It shows here once your work is synced.</p>'; return; }
  const c = classes.find(k => k.id === r.cls) || classes.find(k => k.id === store.get('gs.phCls', '')) || classes[0];
  store.set('gs.phCls', c.id);
  const d = attToday(), rec = attRec(c, d), day = $('#phAttDay');
  if (day) day.textContent = attLong(d);
  const chips = '<div class="phchips" role="group" aria-label="Class">' + classes.map(k => '<a class="phchip' + (k === c ? ' on' : '') + '" href="' + phAttHash(k) + '"' + (k === c ? ' aria-current="true"' : '') + '><i style="background:' + esc(classColor(k)) + '"></i><span data-raw>' + esc(k.name) + '</span></a>').join('') + '</div>';
  const row = (n, i) => {
    const st = attOf(c, d, n) || 'p', note = attNote(c, d, n), who = bkWho(n, i);
    return '<div class="phstu phattrow s' + st + '" data-phattrow="' + i + '"><button class="phatt" data-phatt="' + i + '" aria-label="' + esc(who + ': ' + ATT_WORD[st] + '. Tap to change') + '"><span class="phn"><b class="phname" data-raw>' + esc(who) + '</b>' + (note ? '<small data-raw>' + esc(note) + '</small>' : '') + '</span>' +
      '<span class="phattst">' + (rec || st !== 'p' ? esc(ATT_WORD[st]) : '') + '</span></button>' +
      kmWrap('⋯', 'class="icon phmore" aria-label="' + esc('More for ' + who) + '"', '<button class="mitem" data-phattset="e">Absent, excused</button><button class="mitem" data-phattnote>Note…</button><button class="mitem" data-phattset="p">Clear</button>', 'right') + '</div>';
  };
  box.innerHTML = chips + '<div class="phattbar" data-phattcls="' + esc(c.id) + '" data-day="' + esc(d) + '"><p class="phsub' + (rec ? '' : ' no') + '" id="phAttSum">' + esc(rec ? attSay(attDayCount(c, d)) : 'Not taken yet') + '</p>' +
    (rec ? kmWrap('⋯', 'class="icon phmore" aria-label="More for this day"', '<button class="mitem" data-phattclear>Clear this day</button>', 'right') : '<button class="btn primary" data-phattall>Everyone is here</button>') + '</div>' +
    '<div class="tcard phstus" data-phattcls="' + esc(c.id) + '">' + c.names.map(row).join('') + '</div>' +
    '<p class="muted phsub">Tap a student for Absent, again for Late, again for Present. Each tap is saved as you make it.</p>';
}
const phAttAt = el => { const b = el.closest('[data-phattcls]'), c = b && classById(b.dataset.phattcls), row = el.closest('[data-phattrow]'); return c ? { c, d: attToday(), n: row ? c.names[+row.dataset.phattrow] : null } : null; };
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target : null; if (!t || !t.closest('#phAtt')) return;
  const tap = t.closest('[data-phatt]'), set = t.closest('[data-phattset]'), x = (tap || set || t.closest('[data-phattall],[data-phattclear],[data-phattnote]')) && phAttAt(t);
  if (!x) return;
  // left open past midnight: the screen still shows yesterday, so it is drawn again for today and the tap writes nothing
  const bar = $('#phAtt .phattbar'); if (bar && bar.dataset.day !== x.d) return phAttRender(routeNow());
  if (tap) { attSet(x.c, x.d, x.n, PH_ATT_NEXT[attOf(x.c, x.d, x.n) || 'p']); phAttRender(routeNow()); const b = $('[data-phatt="' + tap.dataset.phatt + '"]'); if (b) b.focus(); return; }
  if (set && set.dataset.phattset === 'p' && !attRec(x.c, x.d)) return;   // nothing to clear on a day not taken
  if (set) { attSet(x.c, x.d, x.n, set.dataset.phattset, set.dataset.phattset === 'p' ? '' : undefined); return phAttRender(routeNow()); }
  if (t.closest('[data-phattall]')) { attTake(x.c, x.d); phAttRender(routeNow()); return toast('Saved: everyone is here.'); }
  if (t.closest('[data-phattclear]')) { attClear(x.c, x.d); return phAttRender(routeNow()); }
  if (t.closest('[data-phattnote]')) {
    const n = x.n;
    // the class as it is when the note is saved: a sync while the box was open may have replaced it
    askTextDlg('Note for ' + bkWho(n, x.c.names.indexOf(n)), attNote(x.c, x.d, n), { ok: 'Save' }).then(v => { if (v == null) return; const c = classById(x.c.id); if (!c) return; attSet(c, x.d, n, null, v); if (routeNow().v === 'att') phAttRender(routeNow()); });
  }
});
/* One student's paper, to look at (no marking here): from this browser if it keeps the papers, else just that student's files from her Drive. */
const PH_EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
async function phSee(col, c, n) {
  const d = col.d || {}, key = rosterPairs(c.names, Object.keys({ ...(d.s || {}), ...(d.read || {}) })).get(n) || n, cell = col.cells.get(n) || {};
  const box = document.createElement('div'); box.className = 'phview'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Paper for ' + n);
  const score = cell.total != null ? fmtNum(cell.total) + (cell.max ? ' / ' + fmtNum(cell.max) : '') : cell.pct != null ? cell.pct + '%' : '';
  box.innerHTML = '<header class="phvhead"><button class="btn sm" data-phvclose>Close</button><b data-raw>' + esc(n) + '</b><span class="phc">' + esc(score) + '</span></header><div class="phvbody"><p class="muted phpad">Getting the paper…</p></div>';
  document.body.appendChild(box);
  const body = box.querySelector('.phvbody');
  try {
    const m = keptMeta.get(col.dl), rec = m && m.papers ? await paperGet(col.dl) : null;
    const files = rec ? rec.entries.filter(e => e.data && (e.path.split('/')[0] === key || e.path.replace(/\.[^.]+$/, '') === key)) : await dvPullOne(col.dl, key);
    if (!box.isConnected) return;
    body.innerHTML = files.length ? '' : '<p class="muted phpad">No paper for this student in this download.</p>';
    for (const f of files) {
      const ext = (f.path.match(/\.([^.\/]+)$/) || [, ''])[1].toLowerCase();
      if (ext === 'pdf') {
        const doc = await pdfjsLib.getDocument({ data: f.data.slice(), isEvalSupported: false }).promise;
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p), w = body.clientWidth || 360, vp0 = page.getViewport({ scale: 1 }), k = w / vp0.width * Math.min(2, devicePixelRatio || 1), vp = page.getViewport({ scale: k });
          const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height; cv.className = 'phvpage'; cv.setAttribute('aria-label', 'Page ' + p);
          await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
          if (!box.isConnected) return; body.appendChild(cv);
        }
      } else if (/^(png|jpe?g|gif|webp|heic)$/.test(ext)) {
        const img = document.createElement('img'); img.className = 'phvpage'; img.alt = f.path; img.src = URL.createObjectURL(new Blob([f.data])); body.appendChild(img);
      } else body.insertAdjacentHTML('beforeend', '<p class="muted phpad">' + esc(f.path.split('/').pop()) + ' opens on your computer.</p>');
    }
    body.insertAdjacentHTML('beforeend', '<p class="muted phpad">Your marks on the paper show on your computer.</p>');
  } catch (e) { if (box.isConnected) body.innerHTML = '<p class="muted phpad">' + esc(e.message || 'The paper couldn’t be fetched.') + '</p>'; }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-phsee]');
  if (b) { const key = b.closest('[data-phcol]').dataset.phcol, col = ph.cols && ph.cols.find(x => x.key === key), c = classById(store.get('gs.phCls', '')); if (col && c) phSee(bkClassCols(c, [col])[0], c, b.dataset.phsee); return; }
  if (e.target.closest('[data-phvclose]')) e.target.closest('.phview').remove();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const v = document.querySelector('.phview'); if (v) v.remove(); } });
/* Use on your phone: a QR code for this page's own address (src/qr.js, made here), and the steps to put it on a phone's Home Screen and sign in. */
function phoneHowTo() {
  const url = location.origin + location.pathname.replace(/index\.html$/, ''), qr = qrSvg(url, 'QR code for Grading Studio');
  openDlg('<div class="bh"><h2>Use on your phone</h2></div><div class="bb phhow">' +
    (qr ? '<div class="phqr">' + qr + '</div>' : '') + '<p class="phurl" data-raw>' + esc(url) + '</p>' +
    '<ol class="phsteps">' +
    '<li>Point your phone’s camera at the code and tap the link, or type the address above.</li>' +
    '<li>On an iPhone: in Safari, tap Share, then Add to Home Screen.</li>' +
    '<li>On Android: in Chrome, tap the ⋮ menu, then Add to Home screen or Install app.</li>' +
    '<li>Open Grading Studio from your Home Screen and tap Sign in with Google. Use the same Google account as on this computer.</li>' +
    '</ol>' +
    '<p class="muted">If Google says it hasn’t verified the app, tap Advanced, then Go to Grading Studio. The sign-in key was made for your copy rather than reviewed by Google, and the app can only use its own hidden folder in your Drive.</p>' +
    '<p class="muted">Your classes, scores and to-dos then stay the same on both. You can type scores and look at papers on the phone; marking stays on the computer.</p>' +
    '</div><div class="bf"><button class="btn primary" data-cancel>Done</button></div>', true);
}
window.__gs = Object.assign(window.__gs || {}, { saveLib: () => saveLib(), gIn: s => gToken(true, s), gAge: ms => { G.exp -= ms; }, syncNow: () => syncNow(), syncPull: () => syncPull(), phone: () => PHONE, dvUp: async () => { while (DV.up) await DV.up; DV.up = dvUp().finally(() => { DV.up = null; }); return DV.up; }, dvPull: id => dvPull(id), phoneHowTo: () => phoneHowTo(), canOpen: id => canOpen(keptMeta.get(id)), updAs: st => { upd.on = true; upd.st = st; updRender(); }, syncSay: t => setSyncState(t), planLiteN: () => PLAN_LITE_T.n, planLiteBudget: ms => { PLAN_LITE_T.ms = ms; } });

/* Plans: the lessons from the Planner on her computer, day by day, to read (the Planner itself is where they are written). They come
   through her Google Drive with the rest of her work (drive.js, planSync), into this browser's own copy of the Planner's store. */
async function phPlansRender(r) {
  const box = $('#phPlans'); if (!box) return;
  if (r.id) return phLessonRender(box, r.id);
  const p = await planRead();
  if (!$('#phPlans') || routeNow().v !== 'plans' || routeNow().id) return;
  if (!p) { box.innerHTML = '<p class="muted">Your lesson plans show here once the Planner on your computer has a timetable. Sign in with Google here and on the computer.</p>'; return; }
  const days = [];
  for (let i = 0; i < 28 && days.length < 10; i++) { const at = Date.now() + i * 864e5, d = todayRows(p, at); if (d.off || d.rows.length) days.push({ at, ...d }); }
  const day = at => new Date(at).toLocaleDateString(LANG_LOCALE, { weekday: 'long', month: 'short', day: 'numeric' });
  const when = (c, m) => [c.name, m.start ? planTime(m.start) + (m.end ? '–' + planTime(m.end) : '') : ''].filter(Boolean).join(' · ');
  box.innerHTML = days.length ? days.map(d => '<h2 class="tcap" data-raw>' + esc(day(d.at)) + '</h2>' + (d.off ? '<p class="muted phpad" data-raw>' + esc(d.off) + '</p>' :
    '<div class="tcard phlist">' + d.rows.map(({ c, m, lessons }) => lessons.length ? lessons.map(l => '<a class="phitem" href="#/plans/' + encodeURIComponent(l.id) + '"><span class="phn"><b data-raw>' + esc(l.title) + '</b><small data-raw>' + esc(when(c, m)) + '</small></span><span class="phc"><i class="phdot" style="background:' + esc(c.color) + '"></i></span></a>').join('') :
      '<div class="phitem"><span class="phn"><b data-raw>' + esc(c.name) + '</b><small>' + esc((m.start ? planTime(m.start) + ' · ' : '') + 'No lesson planned') + '</small></span></div>').join('') + '</div>')).join('')
    : '<p class="muted">No classes in the next four weeks.</p>';
}
// A lesson too big to send comes as a copy made for the phone (drive.js, planLite): its pictures wait in her Drive's hidden folder
// (gsblob:<sha-256>:<bytes>:<type>), are fetched when the lesson is opened, and are kept in this browser from then on.
const PH_PICS = 'gs-lesson-pictures', phPicUrl = new Map();
const phBlobRef = src => { const m = /^gsblob:([0-9a-f]{64}):(\d+):(image\/[\w.+-]+)$/.exec(typeof src === 'string' ? src : ''); return m ? { hash: m[1], size: +m[2], type: m[3] } : null; };
async function phPic(ref) {
  if (phPicUrl.has(ref.hash)) return phPicUrl.get(ref.hash);
  const key = 'gs-pic/' + ref.hash; let blob = null;
  try { const hit = await (await caches.open(PH_PICS)).match(key); if (hit) blob = await hit.blob(); } catch {}
  if (!blob) {
    // only with a key Google already gave: drawing a lesson never opens Google's window or page
    if (navigator.onLine === false || !G.email || !G.token || Date.now() > G.exp - 60000) throw new Error('offline');
    blob = new Blob([await dvGet(ref)], { type: ref.type });
    try { await (await caches.open(PH_PICS)).put(key, new Response(blob)); } catch {}
  }
  const u = URL.createObjectURL(blob); phPicUrl.set(ref.hash, u); return u;
}
async function phPics(box) {
  for (const el of [...box.querySelectorAll('[data-gsblob]')]) {
    try {
      const u = await phPic(phBlobRef(el.dataset.gsblob)); if (!el.isConnected) continue;
      const img = document.createElement('img'); img.className = 'phimg'; img.alt = ''; img.src = u; img.style.cssText = 'max-width:100%;height:auto;display:block;margin:8px 0';
      el.replaceWith(img);
    } catch { if (el.isConnected) { el.classList.add('off'); el.textContent = 'The picture shows here once the phone is online and signed in to Google'; } }
  }
}
// One lesson to read: each slide's title and words, its picture, the teacher's notes under them, and the lesson's links. A picture kept
// in the lesson comes with it; one kept only in the computer's Planner folder stays there.
async function phLessonRender(box, id) {
  const db = await planDb(false); let l = null;
  if (db) { try { l = await idbP(db.transaction('lessons').objectStore('lessons').get(id)); } catch {} db.close(); }
  if (!$('#phPlans') || routeNow().id !== id) return;
  const back = '<p><a class="btn sm" href="#/plans">‹ Plans</a></p>', big = (store.get('gs.planBig', null) || {})[id];
  const tooBig = 'too big to send to the phone yet: its pictures and files come to more than 2 MB. Open it in the Planner on your computer.';
  // why 'up': the computer makes a copy for the phone once every picture is in her Drive, which didn't finish at its last sync
  const coming = big && big.why === 'up' ? 'on its way: its pictures go to your Google Drive first, and it comes with a sync after your computer has sent them.' : '';
  if (!l) { box.innerHTML = back + (big ? '<h2 class="phlt" data-raw>' + esc(big.title || 'Untitled lesson') + '</h2><p class="muted">This lesson is ' + (coming || tooBig) + '</p>' : '<p class="muted">This lesson isn’t on this phone. If it is still in the Planner on your computer, it comes with the next sync.</p>'); return; }
  const txt = s => esc(String(s || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()).replace(/\n/g, '<br>');
  const pic = src => typeof src === 'string' && /^(data:image\/|https:\/\/)/.test(src) ? '<img class="phimg" src="' + esc(src) + '" alt="" style="max-width:100%;height:auto;display:block;margin:8px 0">'
    : phBlobRef(src) ? '<span class="phpic" data-gsblob="' + esc(src) + '">Picture loading…</span>' : '';
  const web = u => typeof u === 'string' && /^https?:\/\//.test(u);
  const out = (u, t) => '<a class="phitem" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer"><span class="phn"><b data-raw>' + esc(t || u) + '</b><small data-raw>' + esc(u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]) + '</small></span><span class="phc" aria-hidden="true">↗</span></a>';
  const slides = Array.isArray(l.slides) ? l.slides : [];
  const slide = s => {
    const shots = (Array.isArray(s.ctx) ? s.ctx : []).filter(c => c && pic(c.src)), img = s.img && pic(s.img.src), away = (s.img && !img) || (Array.isArray(s.ctx) && s.ctx.length > shots.length);
    return '<li class="tcard"><b data-raw>' + txt(s.title) + '</b>' + (s.body ? '<p data-raw>' + txt(s.body) + '</p>' : '') + (img || '') + shots.map(c => pic(c.src)).join('') +
      (away ? '<small class="muted">A picture, on your computer</small>' : '') +
      (s.video && web(s.video.url) ? '<div class="phlist">' + out(s.video.url, s.video.title || 'Video') + '</div>' : '') +
      (s.notes ? '<p class="phsn" data-raw>' + txt(s.notes) + '</p>' : '') + '</li>';
  };
  const links = [...(web(l.atlas) ? [{ url: l.atlas, name: 'Unit plan page' }] : []), ...(Array.isArray(l.links) ? l.links : []).filter(x => x && web(x.url))];
  box.innerHTML = back + '<h2 class="phlt" data-raw>' + esc(l.title || 'Untitled lesson') + '</h2>' +
    (big && (big.updated || 0) > (l.updated || 0) ? '<p class="muted">The newest version of this lesson is ' + (coming || tooBig) + ' This is the last copy that ' + (coming ? 'came' : 'fit') + '.</p>' : '') +
    (l.note ? '<p class="phln" data-raw>' + txt(l.note) + '</p>' : '') +
    (links.length ? '<div class="tcard phlist">' + links.map(x => out(x.url, x.name)).join('') + '</div>' : '') +
    '<div id="phAfter"></div>' +
    (slides.length ? '<ol class="phslides">' + slides.map(slide).join('') + '</ol>' : '<p class="muted">No slides yet.</p>');
  phAfter.l = l; phAfter.at = null;
  phPics(box);
  await phAfterRender();
}
/* After class: where the class got to and a line for next time, from the phone. The phone never writes a lesson: the note waits in
   gsp.taughtIn, goes to her computer with the sync (drive.js, tn), and the Planner there puts it on the lesson the way its own
   "Where did the class get to?" does (src/planner/present.js, taughtFold). */
const phAfter = { l: null, at: null };
const phTinGet = () => { const T = store.get('gsp.taughtIn', null); return T && typeof T === 'object' && T.items && typeof T.items === 'object' ? T : { items: {} }; };
async function phAfterRender(keep) {
  const box = $('#phAfter'), l = phAfter.l; if (!box || !l) return;
  const today = attToday(), n = Array.isArray(l.slides) ? l.slides.length : 0;
  const slots = (Array.isArray(l.slots) ? l.slots : []).filter(x => x && x.date && x.date <= today).sort((a, b) => b.date.localeCompare(a.date) || String(a.classId).localeCompare(String(b.classId)));
  if (!n || !slots.length) { box.innerHTML = ''; return; }
  const p = plan || await planRead(), cls = id => ((p && p.classes) || []).find(c => c.id === String(id));
  if (!$('#phAfter') || phAfter.l !== l) return;
  const key = s => l.id + '|' + s.classId + '|' + s.date;
  if (phAfter.at == null || !slots[phAfter.at]) phAfter.at = 0;
  const s = slots[phAfter.at], T = phTinGet(), item = T.items[key(s)], had = (Array.isArray(l.taught) ? l.taught : []).find(t => t && t.classId === s.classId && t.date === s.date);
  const mine = item && (!had || (had.at || 0) < item.t) ? item : null, now = mine ? { slide: mine.slide, note: mine.x } : had ? { slide: had.slide, note: had.note } : { slide: n, note: '' };
  const slide = keep ? keep.slide : Math.max(1, Math.min(n, +now.slide || n)), note = keep ? keep.note : now.note || '';
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString(LANG_LOCALE, { weekday: 'short', month: 'short', day: 'numeric' });
  const who = x => [cls(x.classId) ? cls(x.classId).name : '', day(x.date)].filter(Boolean).join(' · ');
  box.innerHTML = '<h2 class="tcap">After class</h2><div class="tcard phafter">' +
    (slots.length > 1 ? '<div class="phchips" role="group" aria-label="Class">' + slots.map((x, i) => '<button class="phchip' + (i === phAfter.at ? ' on' : '') + '" data-phaslot="' + i + '" aria-pressed="' + (i === phAfter.at) + '">' + (cls(x.classId) ? '<i style="background:' + esc(cls(x.classId).color) + '"></i>' : '') + '<span data-raw>' + esc(who(x)) + '</span></button>').join('') + '</div>' : '<p class="phsub" data-raw>' + esc(who(s)) + '</p>') +
    '<div class="phastep"><span>Got to slide</span><button class="btn" data-phastep="-1" aria-label="One slide less"' + (slide <= 1 ? ' disabled' : '') + '>−</button><b id="phaSlide" data-raw>' + slide + '</b><span data-raw>of ' + n + '</span><button class="btn" data-phastep="1" aria-label="One slide more"' + (slide >= n ? ' disabled' : '') + '>+</button></div>' +
    '<textarea id="phaNote" class="phanote" maxlength="300" rows="2" placeholder="A line for next time, if you want one" aria-label="A line for next time">' + esc(note) + '</textarea>' +
    '<div class="phafoot"><small class="muted">' + (mine && !mine.f ? 'Saved on this phone. It goes onto the lesson with the next sync.' : had || mine ? 'On the lesson in your Planner.' : 'Goes onto the lesson in your Planner.') + '</small><button class="btn primary" data-phasave>Save</button></div></div>';
}
// A sync brought news of a note (put on the lesson on the computer): say so, unless she is typing in it. What is in the box and the
// slide she chose stay as they are, saved or not.
function phAfterSynced() {
  const a = document.activeElement; if (routeNow().v !== 'plans' || (a && a.closest && a.closest('#phAfter'))) return;
  const sl = $('#phaSlide'), nt = $('#phaNote');
  phAfterRender(sl && nt ? { slide: +sl.textContent, note: nt.value } : undefined);
}
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target : null; if (!t || !t.closest('#phAfter') || !phAfter.l) return;
  const sl = t.closest('[data-phaslot]');
  if (sl) { phAfter.at = +sl.dataset.phaslot; return phAfterRender(); }
  const st = t.closest('[data-phastep]'), n = phAfter.l.slides.length, cur = +($('#phaSlide') || {}).textContent || n, note = ($('#phaNote') || {}).value || '';
  if (st) return phAfterRender({ slide: Math.max(1, Math.min(n, cur + +st.dataset.phastep)), note });
  if (t.closest('[data-phasave]')) {
    const l = phAfter.l, today = attToday(), s = l.slots.filter(x => x && x.date && x.date <= today).sort((a, b) => b.date.localeCompare(a.date) || String(a.classId).localeCompare(String(b.classId)))[phAfter.at || 0]; if (!s) return;
    const T = phTinGet();
    T.items = { ...T.items, [l.id + '|' + s.classId + '|' + s.date]: { slide: cur, of: n, x: note.replace(/\s+/g, ' ').trim().slice(0, 300), t: Date.now() } };
    store.set('gsp.taughtIn', T); syncSoon();
    toast('Saved. It goes onto the lesson in your Planner.');
    phAfterRender();
  }
});

/* More: what isn't the day's work, in one place. Google and syncing, updates (the computer has these in its sidebar), help and settings. */
const phRow = (title, sub, btn) => '<div class="phitem"><span class="phn"><b>' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + (btn || '') + '</div>';
const phLink = (href, title) => '<a class="phitem" href="' + href + '"><span class="phn"><b>' + title + '</b></span><span class="phc" aria-hidden="true">›</span></a>';
function phMoreRender() {
  const box = $('#phMore'); if (!box || routeNow().v !== 'more') return;
  const next = updNext(), stale = updStale();
  const g = !GOK || !gcid() ? '' : '<h2 class="tcap">Google</h2><div class="tcard phlist">' + (G.email
    ? phRow('<span data-raw>' + esc(G.email) + '</span>', esc(syncState || (store.get('gs.syncAt') ? 'synced' : 'not synced')), syncPaused() ? '<button class="btn sm primary" data-gin>Sign in again</button>' : syncAsks ? '<button class="btn sm" data-drive-decide>Decide</button>' : '<button class="btn sm" data-phsync>Sync now</button>') +
      phRow('Use a different account', '', '<button class="btn sm" data-gout>Sign out</button>')
    : phRow('Sign in with Google', 'Use the same Google account as on your computer, and your work comes here.', '<button class="btn sm primary" data-gin>Sign in</button>')) + '</div>';
  const say = next || stale ? 'A new version is ready.' : !upd.on ? '' : upd.checking ? 'Checking…' : upd.err || upd.said || 'You have the newest version.';
  const btn = next ? '<button class="btn sm primary" data-phupd>Update now</button>' : stale ? '<button class="btn sm primary" data-phupd>Reload to update</button>' : upd.on ? '<button class="btn sm" data-phcheck' + (upd.checking ? ' disabled' : '') + '>Check for updates</button>' : '';
  const h = g + '<h2 class="tcap">Updates</h2><div class="tcard phlist">' + phRow('<span data-raw>Grading Studio ' + esc(gsData.APP_VERSION) + '</span>', esc(say), btn) + '</div>' +
    '<div class="tcard phlist">' + phLink('#/help', 'Help') + phLink('#/settings', 'Settings') + '</div>';
  if (box.dataset.h !== h) { box.dataset.h = h; box.innerHTML = h; }
}
function phUpdRender() {
  const next = updNext(), stale = updStale(), bar = $('#phUpd'), dot = document.querySelector('.phbadge'); if (!bar) return;
  const h = next || stale ? '<span>A new version is ready.</span><button class="btn sm" data-phupd>' + (next ? 'Update now' : 'Reload to update') + '</button>' : '';
  bar.hidden = !h; if (dot) dot.hidden = !h;
  if (bar.dataset.h !== h) { bar.dataset.h = h; bar.innerHTML = h; }
  phMoreRender();
}
// Today, when the phone isn't signed in (or Google wants her again): the one thing that brings her work here.
function phSignRender() {
  const el = $('#phSign'); if (!el || !PHONE) return;
  const h = !GOK || !gcid() ? '' : !G.email ? '<div class="tcard phsign"><b>Bring your work from your computer</b><p>Sign in with the same Google account as on your computer. Your classes, scores, plans and to-dos then come here.</p><button class="btn primary" data-gin>Sign in with Google</button></div>'
    : syncPaused() ? '<div class="tcard phsign"><b>Google wants you to sign in again</b><p>Your work here waits to sync until you do.</p><button class="btn primary" data-gin>Sign in again</button></div>' : '';
  el.hidden = !h;
  if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; }
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-phupd]')) return updNext() ? updApply() : location.reload();
  if (e.target.closest('[data-phcheck]')) { upd.checking = true; upd.err = ''; upd.said = ''; updRender(); updSend({ type: 'gs-check' }); return; }
  if (e.target.closest('[data-phsync]')) { setSyncState('syncing…'); syncNow(); }
});
// renderGoogle can run before this file has decided it's a phone: draw the Google card once now too.
if (PHONE) phSignRender();
