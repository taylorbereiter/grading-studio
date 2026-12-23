/* ================= Present: teach from the lesson =================
   The lesson's slides fill the screen. One key away: the agenda (tick items off as the class goes), a countdown the
   class can watch, the speaker notes, a blank screen, and how long the class has left by the timetable.
   P picks a student at random and G deals the class into groups (src/pickshare.js), from the roster the grading page
   keeps for this; the names are shown and never kept here.
   Afterwards one line says where the class got to. It is kept on the lesson as "taught", so it goes to the Planner
   folder with the lesson and shows on the week.
   The timer outlives the stage: finishing, or leaving full screen by accident, leaves it running in a small box in the
   corner of the Planner, and presenting again shows it on the slides once more. It is kept in this browser (gsp.presentTimer)
   so a refresh does not lose it either.
   Pop out (W) puts the slides in a window of their own, to drag to a second screen or projector: that window shows only what
   the class sees (the slide, a blank screen, the agenda, the timer, the names picked) and this one keeps the bar, the notes
   and the timer's menu. The keys work in either window.
   This reads the lesson and the timetable and nothing else. Its buttons carry data-pr and are handled here. */
const PR = { on: false, askMs: 2 * 60 * 1000 };   // askMs: presenting for at least this long asks where the class got to
const PR_I = {
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  prev: '<path d="M14.5 6l-6 6 6 6"/>', next: '<path d="M9.5 6l6 6-6 6"/>',
  agenda: '<path d="M9.5 7H19M9.5 12H19M9.5 17H19M5 7h.01M5 12h.01M5 17h.01"/>',
  timer: '<circle cx="12" cy="13.5" r="6.5"/><path d="M12 10v3.5l2.3 1.4M10 3.5h4"/>',
  notes: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M8.5 9h7M8.5 13h7M8.5 17h4"/>',
  blank: '<rect x="3.5" y="5" width="17" height="12" rx="1.5"/><path d="M9 20.5h6"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  pick: '<circle cx="12" cy="8" r="3.5"/><path d="M5 19.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  groups: '<circle cx="7" cy="8" r="2.5"/><circle cx="17" cy="8" r="2.5"/><circle cx="12" cy="16" r="2.5"/>',
  out: '<path d="M14 4h6v6M20 4l-8 8M18 13.5v5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10.5"/>',
  link: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7l-.9.9M13.5 10.5a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l.9-.9"/>'
};
const prIcon = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + PR_I[k] + '</svg>';
const prToday = () => ymd(new Date());
const prMin = t => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const prNowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const prSameSlot = (a, b) => !!a && !!b && a.classId === b.classId && a.date === b.date;

/* ---------- which class this is, and how long it has ---------- */
// The meeting a slot stands for: the one on now, else the next one that day, else the last.
function prMeeting(slot) {
  if (!slot) return null;
  const ms = meetingsOn(slot.date).filter(x => x.c.id === slot.classId).map(x => x.m).filter(m => m.start && m.end);
  if (!ms.length) return null;
  const now = prNowMin();
  return ms.find(m => prMin(m.start) <= now && now < prMin(m.end)) || ms.find(m => prMin(m.start) > now) || ms[ms.length - 1];
}
// Of the classes this lesson is on today: the one meeting now (or about to), else the next, else the one just over.
function prSlotNow(l) {
  const today = l.slots.filter(s => s.date === prToday()); if (!today.length) return null;
  const now = prNowMin();
  const rank = s => { const m = prMeeting(s); if (!m) return [3, 0]; const a = prMin(m.start), b = prMin(m.end); return a - 10 <= now && now < b ? [0, a] : now < a ? [1, a] : [2, -b]; };
  return today.map(s => ({ s, r: rank(s) })).sort((x, y) => x.r[0] - y.r[0] || x.r[1] - y.r[1])[0].s;
}
function prClock() {
  const d = new Date(), t = (d.getHours() % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0');
  const m = PR.slot && PR.slot.date === prToday() ? prMeeting(PR.slot) : null; if (!m) return t;
  const now = prNowMin(), a = prMin(m.start), b = prMin(m.end);
  if (now < a) return t + ' · starts at ' + hm(m.start);
  if (now >= b) return t + ' · class ended at ' + hm(m.end);
  return t + ' · ' + Math.ceil(b - now) + ' min left';
}
const prSlideName = s => plainTitle(s.title) || LAYOUTS[s.layout];

/* ---------- the note on where a class got to ("taught", kept on the lesson) ---------- */
// [{ classId, date, slide, of, note, at, agenda: [done, of] }]: one for each class and day; slide counts from 1.
function normTaught(a) {
  const seen = new Map();
  for (const t of Array.isArray(a) ? a : []) {
    if (!t || typeof t !== 'object' || !/^\d{4}-\d\d-\d\d$/.test(t.date)) continue;
    const of = Math.max(1, Math.round(+t.of) || Math.round(+t.slide) || 1), slide = t.slide === 0 ? 0 : Math.max(1, Math.min(of, Math.round(+t.slide) || 1));   // 0: a note was written, where the class got to wasn't
    const o = { classId: typeof t.classId === 'string' ? t.classId : '', date: t.date, slide, of, note: String(t.note || '').replace(/\s+/g, ' ').trim().slice(0, 300), at: +t.at || 0 };
    if (Array.isArray(t.agenda) && Math.round(+t.agenda[1]) > 0) { const n = Math.round(+t.agenda[1]); o.agenda = [Math.max(0, Math.min(n, Math.round(+t.agenda[0]) || 0)), n]; }
    seen.set(o.classId + '|' + o.date, o);
  }
  return [...seen.values()].sort((x, y) => x.date.localeCompare(y.date) || x.at - y.at);
}
const taughtAt = (l, classId, date) => (l.taught || []).find(t => t.classId === classId && t.date === date);
const taughtWhere = t => !t.slide ? 'taught' : t.slide >= t.of ? 'finished all ' + t.of + ' slides' : 'got to slide ' + t.slide + ' of ' + t.of;
const taughtWho = t => (t.classId ? className(t.classId) + ' · ' : '') + shortDate(t.date);
// On the week: one quiet word on the lesson's card for that class and day.
function taughtChip(l, classId, date) {
  const t = taughtAt(l, classId, date); if (!t) return '';
  return '<span class="pl-taught" title="' + esc(taughtWho(t) + ': ' + taughtWhere(t) + (t.note ? '. ' + t.note : '')) + '">Taught' + (!t.slide ? '' : ' · ' + (t.slide >= t.of ? 'finished' : 'to slide ' + t.slide + ' of ' + t.of)) + '</span>';
}
// On the week: today's lesson can be presented from its card.
function presentCardBtn(l, classId, date) {
  return date === prToday() ? '<button class="ls-dl ls-go" data-pr="go" data-id="' + esc(l.id) + '" data-c="' + esc(classId) + '" data-d="' + date + '" title="Present this lesson" aria-label="Present ' + esc(l.title) + '">' + prIcon('play') + '</button>' : '';
}
// In the lesson: every note, once the lesson's day has come.
function taughtHtml(l) {
  const ts = l.taught || [], due = l.slots.some(s => s.date <= prToday());
  if (!ts.length && !due) return '';
  return '<div class="pl-fin" id="plTaught"><div class="pl-fin-h"><h3>Taught</h3><span class="muted sp-small">' + (ts.length ? 'Where each class got to.' : 'Nothing noted yet. Presenting the lesson on its day asks at the end.') +
    '</span><span class="sp"></span><button class="btn sm ghost" data-pr="note">' + (ts.length ? 'Add a note' : 'Note where the class got to') + '</button></div>' +
    (ts.length ? '<div class="pl-tgs">' + ts.map((t, i) => '<div class="pl-tg"><b>' + esc(taughtWho(t)) + '</b><span class="w">' + taughtWhere(t) + (t.agenda ? ' · agenda ' + t.agenda[0] + ' of ' + t.agenda[1] : '') + '</span><span class="nt">' + esc(t.note) + '</span>' +
      '<button class="btn sm ghost" data-pr="tedit" data-i="' + i + '">Edit</button><button class="btn sm ghost" data-pr="tdel" data-i="' + i + '">Remove</button></div>').join('') + '</div>' : '') + '</div>';
}
// For Claude, with the rest of the lesson's text.
function taughtText(l) {
  return (l.taught || []).map(t => 'Taught: ' + (t.classId ? className(t.classId) + ', ' : '') + longDate(t.date) + ': ' + taughtWhere(t) + (t.agenda ? ' (agenda: ' + t.agenda[0] + ' of ' + t.agenda[1] + ' done)' : '') + (t.note ? '. Note: ' + t.note : '') + '\n').join('');
}
function taughtRedraw(l) { if (L.view === 'edit' && L.open === l) renderEditor(); else if (L.view === 'week') renderWeek(); }
// pre: { slot, slide, agenda } from presenting, { edit: the note } to change one, or nothing to add one by hand.
function taughtDlg(l, pre) {
  pre = pre || {};
  const today = prToday(), n = l.slides.length;
  const slots = l.slots.length ? l.slots.slice().sort((a, b) => a.date.localeCompare(b.date)) : [{ classId: (pre.edit || {}).classId || '', date: (pre.edit || {}).date || today }];
  const want = pre.edit || pre.slot || prSlotNow(l) || slots.filter(s => s.date <= today).pop() || slots[0];
  let at = slots.findIndex(s => prSameSlot(s, want)); if (at < 0) { slots.push({ classId: want.classId, date: want.date }); at = slots.length - 1; }
  const had = taughtAt(l, slots[at].classId, slots[at].date);
  const slide = Math.max(1, Math.min(n, pre.slide || (had ? had.slide : n)));
  const who = s => (s.classId ? className(s.classId) + ' · ' : '') + shortDate(s.date);
  openDlg('<div class="bh"><h2>Where did the class get to?</h2></div><div class="bb pl-tgd">' +
    (slots.length > 1 ? '<label class="ls-f">Class <select id="tgC" class="btn">' + slots.map((s, i) => '<option value="' + i + '"' + (i === at ? ' selected' : '') + '>' + esc(who(s)) + '</option>').join('') + '</select></label>' : '<p class="who">' + esc(who(slots[0])) + '</p>') +
    '<label class="ls-f">Got to <select id="tgS" class="btn">' + l.slides.map((s, i) => '<option value="' + (i + 1) + '"' + (i + 1 === slide ? ' selected' : '') + '>Slide ' + (i + 1) + ' · ' + esc(prSlideName(s)) + (i === n - 1 ? ' (the end)' : '') + '</option>').join('') + '</select></label>' +
    '<label class="ls-f">A line for next time <input id="tgN" class="btn" maxlength="200" autocomplete="off" placeholder="Optional. For example: start with the exit ticket" value="' + esc((had || {}).note || '') + '"></label>' +
    '</div><div class="bf"><button class="btn" data-x>Not now</button><button class="btn primary" data-ok>Save</button></div>', true);
  const box = $('#dlgBox'); $('#tgN').focus();
  const save = async () => {
    const s = slots[$('#tgC') ? +$('#tgC').value : 0], num = +$('#tgS').value || 1;
    const t = { classId: s.classId, date: s.date, slide: num, of: n, note: $('#tgN').value, at: Date.now() };
    if (pre.agenda && pre.agenda[1]) t.agenda = pre.agenda; else { const old = taughtAt(l, s.classId, s.date); if (old && old.agenda) t.agenda = old.agenda; }
    l.taught = normTaught([...(l.taught || []).filter(x => !(pre.edit && x === pre.edit)), t]);
    closeDlg(); await lPut(l); taughtRedraw(l); toast('Noted on the lesson');
  };
  // Another class picked: show what was already noted for it.
  box.onchange = e => { if (e.target.id !== 'tgC') return; const s = slots[+e.target.value], h = taughtAt(l, s.classId, s.date); if (h) { $('#tgS').value = h.slide || 1; $('#tgN').value = h.note; } };
  box.onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'tgN') { e.preventDefault(); save(); } };
  box.onclick = e => { if (e.target.closest('[data-x]')) return closeDlg(); if (e.target.closest('[data-ok]')) save(); };
}

/* ---------- notes from the phone (gsp.taughtIn) ---------- */
// The phone never writes a lesson. Its "After class" note waits in gsp.taughtIn ({ items: { '<lesson>|<class>|<date>': { slide, of, x, t, f } } }),
// comes here with the grading page's sync (src/app/drive.js, tn), and is put on the lesson here, as if noted in taughtDlg: unless a note
// for that class and day was written here later. Once put on (or passed over), it is marked f: 1, so a note removed here stays removed.
const TAUGHT_IN = 'gsp.taughtIn';
let taughtFolding = null;
function taughtFold() { if (!taughtFolding) taughtFolding = taughtFoldNow().catch(() => { }).finally(() => { taughtFolding = null; }); return taughtFolding; }
async function taughtFoldNow() {
  const read = () => { try { const T = JSON.parse(localStorage.getItem(TAUGHT_IN) || 'null'); return T && typeof T === 'object' && T.items && typeof T.items === 'object' ? T : null; } catch { return null; } };
  const T = read(); if (!T || !L.db) return;
  const done = [], put = new Set();
  for (const [k, v] of Object.entries(T.items)) {
    if (!v || typeof v !== 'object' || v.f || !(+v.t > 0)) continue;
    const i = k.indexOf('|'), j = k.lastIndexOf('|'); if (i < 0 || j <= i) continue;
    const l = L.lessons.find(x => x.id === k.slice(0, i)); if (!l) continue;   // not here (yet): it waits
    const classId = k.slice(i + 1, j), date = k.slice(j + 1), had = taughtAt(l, classId, date);
    if (!had || (had.at || 0) < +v.t) {
      const t = { classId, date, slide: v.slide, of: v.of, note: v.x, at: +v.t }; if (had && had.agenda) t.agenda = had.agenda;
      const says = t.slide || t.note || t.agenda;   // a note emptied again, with no place chosen, is no record
      if (says || had) { l.taught = normTaught([...(l.taught || []).filter(x => x !== had), ...(says ? [t] : [])]); put.add(l); }
    }
    done.push([k, v.t]);
  }
  if (!done.length) return;
  for (const l of put) await lPut(l);
  const now = read() || { items: {} };   // read again: the sync may have brought more while the lessons were saved
  for (const [k, t] of done) if (now.items[k] && now.items[k].t === t) now.items[k] = { ...now.items[k], f: 1 };
  try { localStorage.setItem(TAUGHT_IN, JSON.stringify(now)); } catch { }
  for (const l of put) taughtRedraw(l);
}
window.addEventListener('storage', e => { if (e.key === TAUGHT_IN && e.newValue) taughtFold(); });

/* ---------- starting ---------- */
// Where to begin: the slide asked for; or, from slide 1, the slide this class stopped on last time if it stopped partway.
function prResume(l, slot) {
  const ts = (l.taught || []).filter(t => t.slide > 0 && (!slot || t.classId === slot.classId)), t = ts[ts.length - 1];
  return t && t.slide < l.slides.length && t.slide < t.of ? t : null;
}
async function presentStart(l, o) {
  if (!l || PR.on) return;
  o = o || {};
  try { editorCommit(); } catch { }
  const slot = o.slot && l.slots.some(s => prSameSlot(s, o.slot)) ? o.slot : prSlotNow(l);
  const back = prResume(l, slot), i = o.at > 0 ? Math.min(o.at, l.slides.length - 1) : back ? back.slide - 1 : 0;
  const ag = l.slides.find(s => s.layout === 'agenda');
  Object.assign(PR, { on: true, l, i, far: i, slot, began: Date.now(), ended: false, blank: false, notes: false, agenda: false, menu: false, links: false, ticks: new Set(), num: '', keep: false, video: false, full: false, back: document.activeElement,
    items: ag ? rtParse(ag.body).filter(x => x.text.trim()) : null, agTitle: ag ? plainTitle(ag.title) || 'Agenda' : '' });
  const el = PR.el = document.createElement('div');
  el.id = 'present'; el.className = 'pr'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Presenting ' + l.title);
  const b = (p, icon, label, key, cls) => '<button data-p="' + p + '"' + (cls ? ' class="' + cls + '"' : '') + ' title="' + label + ' (' + key + ')"' + (cls === 'ic' ? ' aria-label="' + label + '"' : '') + '>' + prIcon(icon) + (cls === 'ic' ? '' : '<span class="lb">' + label + '</span>') + '</button>';
  el.innerHTML = '<div class="pr-stage" id="prStage"><div class="pr-fit" id="prFit"></div></div>' +
    '<div class="pr-notes" id="prNotes" hidden></div>' +
    '<aside class="pr-agenda" id="prAgenda" aria-label="Agenda" hidden></aside>' +
    '<button class="pr-chip" id="prChip" data-p="chip" hidden></button>' +
    '<div class="pr-cover" id="prCover" hidden></div>' +
    '<div class="pr-menu" id="prMenu" role="group" aria-label="Timer" hidden></div>' +
    '<div class="pr-menu pr-links" id="prLinks" role="group" aria-label="Links" hidden></div>' +
    '<div class="pr-hint" id="prHint" hidden></div><div class="pr-say" id="prSay" aria-live="polite"></div>' +
    '<div class="pr-bar" id="prBar" role="toolbar" aria-label="Presenting">' + b('prev', 'prev', 'Previous slide', '←', 'ic') + '<span class="pr-count" id="prCount"></span>' + b('next', 'next', 'Next slide', '→', 'ic') + '<span class="pr-sep"></span>' +
    b('agenda', 'agenda', 'Agenda', 'A') + b('timer', 'timer', 'Timer', 'T') + b('pick', 'pick', 'Pick a name', 'P') + b('groups', 'groups', 'Groups', 'G') + b('notes', 'notes', 'Notes', 'N') + (lkAny(l, slot) ? b('links', 'link', 'Links', 'L') : '') + b('blank', 'blank', 'Blank', 'B') + b('out', 'out', 'Pop out', 'W') + b('full', 'full', 'Full screen', 'F') +
    '<span class="pr-sep"></span><span class="pr-time" id="prTime"></span><button data-p="end" class="pr-end" title="Finish (Esc)">Finish</button></div>';
  document.body.appendChild(el);
  document.addEventListener('keydown', prKey, true);
  document.addEventListener('fullscreenchange', prFull);
  window.addEventListener('resize', prFit);
  el.addEventListener('click', prClick);
  el.addEventListener('pointermove', prWake);
  PR.tickT = setInterval(prTick, 250);
  prFloat(); prShow(); prTick(); prWake(); el.focus();
  if (!o.window) try { await el.requestFullscreen(); } catch { }
  prFit();
  try { PR.lock = await navigator.wakeLock.request('screen'); } catch { }
  prHint(back && !(o.at > 0) ? 'Picking up at slide ' + back.slide + ', where ' + (back.classId ? className(back.classId) : 'the class') + ' stopped on ' + shortDate(back.date) + '. Home goes to slide 1.'
    : (document.fullscreenElement === el ? '' : 'F for full screen · ') + '→ next · A agenda · T timer · P pick a name · W pop out · Esc to finish', back && !(o.at > 0) ? 7000 : 4500);
}
// planner.html#present/<lesson id>/<class id>: the lesson opens and presents, in the window (a page can't go full screen by itself).
function presentArrive(rest) {
  const [id, classId] = rest.split('/'), l = L.lessons.find(x => x.id === id); if (!l) return;
  openLesson(l);
  presentStart(l, { slot: classId ? { classId, date: prToday() } : null, window: true });
}

/* ---------- drawing ---------- */
function prFit() { prFitIn($('#prStage'), $('#prFit')); prOutFit(); }
function prFitIn(st, f) {
  if (!st || !f) return;
  const k = Math.min(st.clientWidth / 1280, st.clientHeight / 720) || 1;
  f.style.setProperty('--k', k); f.style.width = 1280 * k + 'px'; f.style.height = 720 * k + 'px';
}
function prShow() {
  const l = PR.l, n = l.slides.length, s = l.slides[PR.i];
  PR.video = false;
  $('#prFit').innerHTML = '<div class="ls-slide">' + slideHtml(s, l, false) + '</div>';
  slideFit($('#prFit'), 'show');   // text that runs past its box is made smaller, never cut off
  PR.outSlide = true;   // the class screen takes the new slide too
  prPaint();
}
// Everything around the slide. The slide itself is left alone, so a video on it keeps playing.
function prPaint() {
  const l = PR.l, n = l.slides.length, s = l.slides[PR.i];
  $('#prCount').textContent = (PR.i + 1) + ' / ' + n;
  const c = $('#prCover');
  c.hidden = !PR.ended && !PR.blank;
  c.innerHTML = PR.ended && !PR.blank ? '<b>End of the lesson</b><span>Click, or press Esc, to finish</span>' : '';
  const nt = $('#prNotes'); nt.hidden = !PR.notes; nt.classList.toggle('none', !s.notes.trim()); nt.textContent = s.notes.trim() || 'No speaker notes on this slide.';
  PR.el.style.setProperty('--nb', PR.notes ? nt.offsetHeight + 'px' : '0px');   // the bar sits above the notes
  for (const [p, on] of [['agenda', PR.agenda], ['notes', PR.notes], ['blank', PR.blank], ['out', !!PR.out]]) PR.el.querySelector('[data-p="' + p + '"]').setAttribute('aria-pressed', String(!!on));
  PR.el.querySelector('[data-p="timer"]').setAttribute('aria-expanded', String(!!PR.menu));
  PR.el.querySelector('[data-p="full"] .lb').textContent = document.fullscreenElement === PR.el ? 'Leave full screen' : 'Full screen';
  PR.el.querySelector('[data-p="out"]').title = PR.out ? 'Close the class screen window (W)' : 'Show the slides in their own window, for a second screen (W)';
  $('#prSay').textContent = PR.blank ? 'The screen is blank' : PR.ended ? 'End of the lesson' : 'Slide ' + (PR.i + 1) + ' of ' + n + (prSlideName(s) ? ': ' + prSlideName(s) : '');
  prAgenda(); prFit(); prOutSync();
}
function prAgenda() {
  const a = $('#prAgenda'); a.hidden = !PR.agenda; if (!PR.agenda) return;
  const it = PR.items || [], top = it.map((x, i) => ({ x, i })).filter(o => o.x.lvl === 0), now = top.find(o => !PR.ticks.has(o.i));
  let h = '';
  if (top.length) {
    h = '<h2>' + esc(PR.agTitle) + '</h2>' + it.map((x, i) => x.lvl ? '<div class="pr-asub">' + rtInlineHtml(x.text) + '</div>'
      : '<button class="pr-ai' + (PR.ticks.has(i) ? ' done' : '') + (now && now.i === i ? ' now' : '') + '" data-ag="' + i + '" aria-pressed="' + PR.ticks.has(i) + '"><span class="bx">' + prIcon('check') + '</span><span class="tx">' + rtInlineHtml(x.text) + '</span></button>').join('');
  } else {
    // No agenda slide, or an empty one: the slides by name, to jump to.
    h = '<h2>Slides</h2><p class="pr-anone">This lesson has no agenda yet. Its slides:</p>' + PR.l.slides.map((s, i) => '<button class="pr-ai' + (i === PR.i ? ' now' : '') + '" data-goto="' + i + '"><span class="tx">' + (i + 1) + '. ' + esc(prSlideName(s)) + '</span></button>').join('');
  }
  a.innerHTML = h + '<div class="pr-aclock" id="prAClock">' + esc(prClock()) + '</div>';
  prOutSync();
}
let prHintT;
function prHint(msg, ms) {
  const h = $('#prHint'); if (!h) return;
  h.textContent = msg; h.hidden = !msg; clearTimeout(prHintT);
  if (msg) prHintT = setTimeout(() => { const x = $('#prHint'); if (x) x.hidden = true; }, ms || 3500);
}
// The bar and the mouse pointer go away when the mouse has been still for a moment.
function prWake() {
  if (!PR.on) return;
  PR.el.classList.remove('idle'); clearTimeout(PR.idleT);
  PR.idleT = setTimeout(() => { if (PR.on && !PR.menu && !PR.links && !PR.el.querySelector('.pr-bar:hover')) PR.el.classList.add('idle'); }, 2600);
}

/* ---------- moving ---------- */
function prGo(i) {
  const n = PR.l.slides.length;
  if (PR.blank) PR.blank = false;
  if (i >= n) { if (PR.ended) return presentEnd(); PR.ended = true; PR.far = n - 1; return prShow(); }
  PR.ended = false; PR.i = Math.max(0, i); PR.far = Math.max(PR.far, PR.i); prShow();
}
const prNext = () => prGo(PR.ended ? PR.l.slides.length : PR.i + 1);
const prPrev = () => prGo(PR.ended ? PR.l.slides.length - 1 : PR.i - 1);
function prToggle(k) {
  if (k === 'blank') PR.blank = !PR.blank; else if (k === 'notes') PR.notes = !PR.notes; else if (k === 'agenda') PR.agenda = !PR.agenda;
  prPaint();
}
async function prFullToggle() {
  try { if (document.fullscreenElement === PR.el) { PR.keep = true; await document.exitFullscreen(); } else await PR.el.requestFullscreen(); } catch { }
}
// Esc in full screen is taken by the browser to leave full screen: that is the teacher finishing.
function prFull() {
  if (!PR.on) return;
  // Only a stage that was full screen can be left that way: a late event from the last time it was shown doesn't count.
  const full = document.fullscreenElement === PR.el, was = PR.full; PR.full = full;
  if (was && !full && !PR.keep && !PR.video && !PR.out) return presentEnd();   // with the class screen open, this window is only the teacher's
  PR.keep = false; prPaint();
}
// A video slide plays in place (YouTube, on the web address); anything else opens in its own tab.
function prPlay() {
  const s = PR.l.slides[PR.i], v = s.video, box = PR.el.querySelector('.pr-fit .ls-vid'); if (!v || !box) return;
  const id = ytId(v.url);
  if (id && /^https?:$/.test(location.protocol)) {
    PR.video = true;
    const f = '<iframe src="https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0' + (v.start ? '&start=' + v.start : '') + '" title="' + esc(v.title || 'Video') + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    // With the class screen open, the video plays there only, so the sound comes once.
    const ob = PR.out && !PR.out.closed && PR.out.document.querySelector('.pr-fit .ls-vid');
    if (ob) { ob.innerHTML = f; box.innerHTML = '<div class="pr-vout">Playing on the class screen</div>'; } else box.innerHTML = f;
  } else { PR.keep = true; window.open(videoLink(v), '_blank', 'noopener'); }
}

/* ---------- a name at random, and groups ---------- */
// The class being taught, by the name on the timetable; the grading page's class of the same name has the roster.
function prPick(mode) {
  if (PK.on) return;
  const rolls = pkRolls();
  if (!rolls.length) return prHint('No rosters yet. Add a class and its students on the grading side, and they can be picked here.', 6000);
  if (PR.menu) prMenu(false);
  const ids = PR.slot ? [PR.slot.classId] : PR.l.slots.map(s => s.classId), want = ids.map(id => pkNorm(className(id)));
  const at = rolls.findIndex(r => want.includes(pkNorm(r.name)));
  if (at < 0 && PR.slot) prHint('No roster for ' + className(PR.slot.classId) + ' on the grading side yet. Showing ' + rolls[0].name + '.', 6000);
  pkOpen({ host: PR.el, classes: rolls, at: Math.max(0, at), mode, keys: true, onClose: () => { if (PR.on) { PR.el.focus(); prWake(); } } });
}

/* ---------- the timer ---------- */
const prSound = () => { try { return localStorage.getItem('gsp.presentSound') !== '0'; } catch { return true; } };
function prChime() {
  if (!prSound()) return;
  try {
    // a timer brought back after a refresh has no sound yet: made now (the browser may still keep it quiet until a click)
    const C = PR.ac = PR.ac || new (window.AudioContext || window.webkitAudioContext)(); if (C.state === 'suspended') C.resume();
    const t0 = C.currentTime;
    [[0, 660], [.4, 660], [.8, 880]].forEach(([d, f]) => {
      const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(.3, t0 + d + .03); g.gain.exponentialRampToValueAtTime(.0001, t0 + d + .35);
      o.connect(g); g.connect(C.destination); o.start(t0 + d); o.stop(t0 + d + .4);
    });
  } catch { }
}
function prTimerStart(sec) {
  sec = Math.max(1, Math.min(180 * 60, Math.round(sec)));
  PR.timer = { end: Date.now() + sec * 1000, left: sec, total: sec, paused: false, done: false };
  try { PR.ac = PR.ac || new (window.AudioContext || window.webkitAudioContext)(); } catch { }
  prTimerSave(); if (PR.on) prMenu(false); prTick();
}
function prTimerPause() {
  const t = PR.timer; if (!t || t.done) return;
  if (t.paused) { t.end = Date.now() + t.left * 1000; t.paused = false; } else { t.left = Math.max(0, Math.ceil((t.end - Date.now()) / 1000)); t.paused = true; }
  prTimerSave(); prTick(); if (PR.on && PR.menu) prMenu(true);
}
// More time or less, while it runs or while it is paused. Taking away more than is left ends it: time's up.
function prTimerAdd(sec) {
  const t = PR.timer; if (!t || t.done) return sec > 0 ? prTimerStart(sec) : undefined;
  if (t.paused) t.left = Math.max(0, Math.min(180 * 60, t.left + sec));
  else { const left = Math.max(0, Math.ceil((t.end - Date.now()) / 1000)); t.end = Date.now() + Math.max(0, Math.min(180 * 60, left + sec)) * 1000; }
  if (t.paused && !t.left) { t.paused = false; t.end = Date.now(); }
  prTimerSave(); prTick(); if (PR.on && PR.menu && t.done) prMenu(true);
}
// Back to the time it was started with, and running.
function prTimerRestart() {
  const t = PR.timer; if (!t) return;
  prTimerStart(t.total); prMenu(true);
}
function prTimerStop() { PR.timer = null; prTimerSave(); prTick(); if (PR.on && PR.menu) prMenu(true); }
// Kept in this browser, so the timer outlives the stage and a refresh. Only times: nothing about the class.
const PR_TKEY = 'gsp.presentTimer';
function prTimerSave() {
  try { if (PR.timer && !PR.timer.done) localStorage.setItem(PR_TKEY, JSON.stringify(PR.timer)); else localStorage.removeItem(PR_TKEY); } catch { }
}
function prTimerLoad() {
  let t = null; try { t = JSON.parse(localStorage.getItem(PR_TKEY) || 'null'); } catch { }
  const num = v => typeof v === 'number' && isFinite(v);
  if (!t || typeof t !== 'object' || !num(t.end) || !num(t.left) || !num(t.total) || t.done) return;
  // one that ran out while the page was closed is over; one that ran out a moment ago still says so
  if (!t.paused && t.end < Date.now() - 60 * 1000) { try { localStorage.removeItem(PR_TKEY); } catch { } return; }
  PR.timer = { end: t.end, left: Math.max(0, Math.round(t.left)), total: Math.max(1, Math.round(t.total)), paused: !!t.paused, done: false };
}
// The time left, worked out from the clock; the sound once when it runs out.
function prTimerStep() {
  const t = PR.timer; if (!t || t.paused || t.done) return t;
  t.left = Math.max(0, Math.ceil((t.end - Date.now()) / 1000));
  if (!t.left) { t.done = true; prTimerSave(); prChime(); if (PR.on && PR.menu) prMenu(true); }
  return t;
}
// Away from the slides, the timer is a small box in the corner of the Planner: click the time to pause or go on, × to stop.
function prFloat() {
  let f = document.getElementById('prFloat');
  const t = PR.on ? null : prTimerStep();
  if (!t) { if (f) f.remove(); return; }
  if (!f) {
    f = document.createElement('div'); f.id = 'prFloat'; f.className = 'prf'; f.setAttribute('role', 'timer');
    f.innerHTML = '<button class="prf-t" data-prf="go"></button><button class="prf-x" data-prf="x" title="Stop the timer" aria-label="Stop the timer">×</button>';
    document.body.appendChild(f);
  }
  const txt = t.done ? 'Time’s up' : mmss(t.left) + (t.paused ? '<small>Paused</small>' : ''), b = f.querySelector('.prf-t');
  if (b.dataset.h !== txt) { b.dataset.h = txt; b.innerHTML = txt; }
  f.className = 'prf' + (t.done ? ' done' : t.paused ? ' paused' : '');
  b.setAttribute('aria-label', t.done ? 'Time’s up. Click to clear' : mmss(t.left) + ' left on the timer. Click to ' + (t.paused ? 'go on' : 'pause'));
  b.title = t.done ? 'Clear' : t.paused ? 'Go on' : 'Pause';
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-prf]'); if (!b || PR.on) return;
  if (b.dataset.prf === 'x' || (PR.timer && PR.timer.done)) prTimerStop(); else prTimerPause();
  prFloat();
});
prTimerLoad();
setInterval(() => { if (!PR.on && (PR.timer || document.getElementById('prFloat'))) prFloat(); }, 250);
// Minutes and seconds typed in the menu. A seconds box over 59 is fine: 90 seconds is 1:30.
function prOwnSec() {
  const m = Math.max(0, +($('#prOwn') || {}).value || 0), s = Math.max(0, +($('#prOwnS') || {}).value || 0);
  return Math.round(m * 60 + s);
}
function prOwnStart() {
  const sec = prOwnSec();
  if (!(sec > 0)) return $('#prOwn').focus();
  try { localStorage.setItem('gsp.presentOwn', String(sec)); } catch { }
  prTimerStart(sec);
}
const prOwnLast = () => { try { return +localStorage.getItem('gsp.presentOwn') || 0; } catch { return 0; } };
// The countdown in the corner, or big in the middle of the screen for the back of the room. The choice is kept.
const prBig = () => { try { return localStorage.getItem('gsp.presentBig') === '1'; } catch { return false; } };
function prBigToggle() {
  try { localStorage.setItem('gsp.presentBig', prBig() ? '0' : '1'); } catch { }
  prTick(); if (PR.menu) prMenu(true);
}
function prTick() {
  if (!PR.on) return;
  if (PR.out) prOutSync();
  const clock = prClock(), tm = $('#prTime'), ac = $('#prAClock');
  if (tm && tm.textContent !== clock) tm.textContent = clock;
  if (ac && ac.textContent !== clock) ac.textContent = clock;
  const t = prTimerStep(), chip = $('#prChip');
  if (!t) { if (!chip.hidden) chip.hidden = true; return; }
  const txt = t.done ? 'Time’s up' : mmss(t.left) + (t.paused ? '<small>Paused</small>' : '');
  if (chip.dataset.h !== txt) { chip.dataset.h = txt; chip.innerHTML = txt; }
  chip.hidden = false; chip.className = 'pr-chip' + (prBig() ? ' big' : '') + (t.done ? ' done' : t.paused ? ' paused' : '');
  chip.setAttribute('aria-label', t.done ? 'Time’s up. Click to clear' : mmss(t.left) + ' left. Click to ' + (t.paused ? 'go on' : 'pause'));
}
function prMenu(open) {
  PR.menu = !!open;
  const m = $('#prMenu'); m.hidden = !PR.menu;
  PR.el.querySelector('[data-p="timer"]').setAttribute('aria-expanded', String(PR.menu));
  if (!PR.menu) return prWake();
  const t = PR.timer, run = t && !t.done;
  const last = prOwnLast(), lm = last ? Math.floor(last / 60) : '', ls = last ? last % 60 : '';
  m.innerHTML = '<h3>' + (run ? 'Timer · started at ' + mmss(t.total) : 'Start a timer the class can see') + '</h3>' +
    (run ? '<div class="pr-adj" role="group" aria-label="Change the time">' +
        '<button data-ta="-60" aria-label="One minute less">−1 min</button><button data-ta="-10" aria-label="Ten seconds less">−10 s</button>' +
        '<button data-ta="10" aria-label="Ten seconds more">+10 s</button><button data-ta="60" aria-label="One minute more">+1 min</button></div>' +
        '<div class="pr-run"><button data-p="tpause">' + (t.paused ? 'Go on' : 'Pause') + '</button><button data-p="trestart" title="Back to ' + mmss(t.total) + '">Restart</button><button data-p="tstop">Stop</button></div>'
      : '<div class="pr-mins"><button data-ts="30" aria-label="30 seconds">0:30</button>' + [1, 2, 3, 5, 10, 15].map(n => '<button data-tm="' + n + '" aria-label="' + n + ' minute' + (n === 1 ? '' : 's') + '">' + n + '</button>').join('') + '</div>' +
        '<div class="pr-own"><label><input type="number" id="prOwn" min="0" max="180" step="1" inputmode="numeric" value="' + lm + '" aria-label="Minutes"> min</label>' +
        '<label><input type="number" id="prOwnS" min="0" max="59" step="5" inputmode="numeric" value="' + ls + '" aria-label="Seconds"> sec</label><span class="sp"></span><button data-p="town">Start</button></div>') +
    '<label class="pr-snd"><input type="checkbox" id="prBigC"' + (prBig() ? ' checked' : '') + '> Show it big in the middle of the screen</label>' +
    '<label class="pr-snd"><input type="checkbox" id="prSnd"' + (prSound() ? ' checked' : '') + '> A sound when the time is up</label>';
  m.querySelector('#prBigC').onchange = () => prBigToggle();
  m.querySelector('#prSnd').onchange = e => { try { localStorage.setItem('gsp.presentSound', e.target.checked ? '1' : '0'); } catch { } };
}

/* ---------- the mouse and the keys ---------- */
function prClick(e) {
  prWake();
  const t = e.target;
  if (PK.on && (t.closest('#pkStage') || !t.isConnected)) return;   // the name picker looks after its own (and a button it has just drawn again is off the page)
  // A button pressed with the mouse gives the keys back to the slides, so Space still means the next slide.
  if (e.detail && t.closest('#prBar,#prChip')) PR.el.focus();
  if (t.closest('#prMenu')) {
    const b = t.closest('button'); if (!b) return;
    if (b.dataset.tm) return prTimerStart(+b.dataset.tm * 60);
    if (b.dataset.ts) return prTimerStart(+b.dataset.ts);
    if (b.dataset.ta) return prTimerAdd(+b.dataset.ta);
    if (b.dataset.p === 'town') return prOwnStart();
    if (b.dataset.p === 'tpause') return prTimerPause();
    if (b.dataset.p === 'trestart') return prTimerRestart();
    if (b.dataset.p === 'tstop') return prTimerStop();
    return;
  }
  if (t.closest('#prLinks')) { const b = t.closest('[data-url]'); if (b) prLinkOpen(b.dataset.url); return; }
  const p = (t.closest('[data-p]') || {}).dataset;
  if (PR.menu && !(p && p.p === 'timer')) { prMenu(false); if (!p) return; }
  if (PR.links && !(p && p.p === 'links')) { prLinks(false); if (!p) return; }
  if (p) {
    if (p.p === 'prev') return prPrev();
    if (p.p === 'next') return prNext();
    if (p.p === 'agenda' || p.p === 'notes' || p.p === 'blank') return prToggle(p.p);
    if (p.p === 'timer') return prMenu(!PR.menu);
    if (p.p === 'links') return prLinks(!PR.links);
    if (p.p === 'pick' || p.p === 'groups') return prPick(p.p);
    if (p.p === 'full') return prFullToggle();
    if (p.p === 'out') return prOut();
    if (p.p === 'end') return presentEnd();
    if (p.p === 'chip') return PR.timer && PR.timer.done ? prTimerStop() : prTimerPause();
    return;
  }
  if (t.closest('#prBar')) return;
  const ag = t.closest('#prAgenda');
  if (ag) {
    const a = t.closest('[data-ag]'), g = t.closest('[data-goto]');
    if (a) { const i = +a.dataset.ag; if (PR.ticks.has(i)) PR.ticks.delete(i); else PR.ticks.add(i); return prAgenda(); }
    if (g) return prGo(+g.dataset.goto);
    return;
  }
  if (t.closest('#prNotes')) return;
  if (PR.blank) return prToggle('blank');
  if (PR.ended) return presentEnd();
  if (t.closest('.pr-fit .ls-vid') && PR.l.slides[PR.i].video) { if (!PR.video) prPlay(); return; }
  if (t.closest('.pr-fit a[href]')) return;
  prNext();
}
function prKey(e) {
  if (!PR.on) return;
  e.stopPropagation();   // nothing behind the stage gets a key
  if (PK.on) { pkKey(e); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key, own = e.target && (e.target.id === 'prOwn' || e.target.id === 'prOwnS');
  if (own) { if (k === 'Enter') { e.preventDefault(); prOwnStart(); } else if (k === 'Escape') { e.preventDefault(); prMenu(false); PR.el.focus(); } return; }
  if (k === 'Tab') return prWake();
  if ((k === ' ' || k === 'Enter') && e.target && e.target.closest && e.target.closest('#present button,#present input')) return;   // the button in hand does its own thing
  const stop = () => e.preventDefault();
  if (PR.menu) {
    stop();
    if (/^[1-9]$/.test(k)) return prTimerStart(+k * 60);
    if (PR.timer && !PR.timer.done && (k === '+' || k === '=' || k === '-')) return prTimerAdd(k === '-' ? -60 : 60);
    if (k === 'Escape' || k.toLowerCase() === 't') return prMenu(false);
    return;
  }
  if (PR.links) {   // the list of links is open: a number opens that one, Esc or L closes the list
    stop();
    if (/^[1-9]$/.test(k)) { const x = prLinkAt(+k); return x ? prLinkOpen(x.url) : undefined; }
    if (k === 'Escape' || k.toLowerCase() === 'l') return prLinks(false);
    return;
  }
  if (PR.blank) { stop(); return prToggle('blank'); }
  if (/^\d$/.test(k)) { stop(); PR.num = (PR.num + k).slice(-3); clearTimeout(PR.numT); PR.numT = setTimeout(() => { PR.num = ''; }, 2500); return prHint('Slide ' + PR.num + ': press Enter', 2500); }
  if (k === 'Enter' && PR.num) { stop(); const i = +PR.num - 1; PR.num = ''; prHint(''); return prGo(Math.min(i, PR.l.slides.length - 1)); }
  PR.num = '';
  if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ' || k === 'Enter') { stop(); return prNext(); }
  if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') { stop(); return prPrev(); }
  if (k === 'Home') { stop(); return prGo(0); }
  if (k === 'End') { stop(); return prGo(PR.l.slides.length - 1); }
  if (k === 'Escape') { stop(); return presentEnd(); }
  const c = k.toLowerCase();
  if (c === 'a') { stop(); return prToggle('agenda'); }
  if (c === 'n') { stop(); return prToggle('notes'); }
  if (c === 'b' || k === '.') { stop(); return prToggle('blank'); }
  if (c === 't') { stop(); return prMenu(true); }
  if (c === 'l' && lkAny(PR.l, PR.slot)) { stop(); return prLinks(true); }
  if (PR.timer && !PR.timer.done && (k === '+' || k === '=' || k === '-')) { stop(); return prTimerAdd(k === '-' ? -60 : 60); }
  if (c === 'f') { stop(); return prFullToggle(); }
  if (c === 'w') { stop(); return prOut(); }
  if (c === 'p') { stop(); return prPick('pick'); }
  if (c === 'g') { stop(); return prPick('groups'); }
}

/* ---------- the class screen: the slides in a window of their own, for a second screen ---------- */
// The window is opened empty from this page, so it is the same site: this page writes into it and keeps it in step. It holds
// copies only; everything is run from here, and its keys and clicks come back here.
function prOut() {
  if (PR.out) { prOutShut(); prHint('The class screen is closed.'); return prShow(); }
  let w = null;
  try { w = window.open('', 'gsClassScreen', 'popup,width=960,height=560'); } catch { }
  if (!w) return prHint('The browser stopped the window from opening. Allow pop-ups for this page, then try again.', 7000);
  const html = document.documentElement, d = w.document;
  const css = [...document.querySelectorAll('style,link[rel="stylesheet"]')].map(x => x.outerHTML).join('');
  d.open();
  d.write('<!doctype html><html lang="' + esc(html.lang || 'en') + '"' + (html.dataset.theme ? ' data-theme="' + esc(html.dataset.theme) + '"' : '') + '><head><meta charset="utf-8"><title>' + esc(PR.l.title) + ' · class screen</title>' + css +
    '<style>html,body{margin:0;height:100%;overflow:hidden;background:var(--stage)}</style></head><body>' +
    '<div class="pr pr-out" id="present" tabindex="-1" aria-label="' + esc(PR.l.title) + '"><div class="pr-stage" id="prStage"><div class="pr-fit" id="prFit"></div></div>' +
    '<aside class="pr-agenda" id="prAgenda" hidden></aside><div class="pr-chip" id="prChip" hidden></div><div class="pr-cover" id="prCover" hidden></div><div id="prPk" class="pr-pk"></div>' +
    '<button class="pr-outfs" id="prOutFs" title="Full screen (F)">Full screen</button></div></body></html>');
  d.close();
  PR.out = w; PR.outSlide = true; PR.outPk = null;
  d.addEventListener('keydown', prOutKey, true);
  d.addEventListener('click', prOutClick);
  d.addEventListener('pointermove', prOutWake);
  d.addEventListener('fullscreenchange', () => { const b = d.getElementById('prOutFs'); if (b) b.hidden = !!d.fullscreenElement; prOutFit(); });
  w.addEventListener('resize', prOutFit);
  // This window is the teacher's now: out of full screen, with the notes showing.
  if (document.fullscreenElement === PR.el) { PR.keep = true; document.exitFullscreen().catch(() => { PR.keep = false; }); }
  PR.notes = true; PR.el.classList.add('out');
  prPaint(); prOutWake(); prOutPlace(w);
  prHint('Drag the new window to the class screen, then click Full screen there. The keys work in either window.', 8000);
}
// On a computer with two screens, the browser can be asked to put the window on the other one. It may ask first; a no changes nothing.
async function prOutPlace(w) {
  try {
    if (!window.screen.isExtended || !window.getScreenDetails) return;
    const sd = await window.getScreenDetails(), s = sd.screens.find(x => x !== sd.currentScreen);
    if (!s || w.closed) return;
    w.moveTo(s.availLeft, s.availTop); w.resizeTo(s.availWidth, s.availHeight);
  } catch { }
}
function prOutShut() {
  const w = PR.out; if (!w) return;
  PR.out = null; PR.outPk = null;
  try { if (!w.closed) w.close(); } catch { }
  if (PR.el) { PR.el.classList.remove('out'); if (PR.on) prPaint(); }
}
function prOutFit() {
  const w = PR.out; if (!w || w.closed) return;
  prFitIn(w.document.getElementById('prStage'), w.document.getElementById('prFit'));
}
// Copies what the class sees into the window: the slide when it changes, and the blank screen, timer, agenda and names as they are.
function prOutSync() {
  const w = PR.out; if (!w || !PR.el) return;
  if (w.closed) { PR.out = null; PR.el.classList.remove('out'); prHint('The class screen window was closed.'); return prShow(); }
  const d = w.document, g = id => d.getElementById(id); if (!g('prFit')) return;
  if (PR.outSlide) { PR.outSlide = false; g('prFit').innerHTML = $('#prFit').innerHTML; prOutFit(); }
  for (const id of ['prCover', 'prChip', 'prAgenda']) {
    const a = $('#' + id), b = g(id); if (!a || !b) continue;
    if (b.hidden !== a.hidden) b.hidden = a.hidden;
    if (b.className !== a.className) b.className = a.className;
    if (!a.hidden && b.innerHTML !== a.innerHTML) b.innerHTML = a.innerHTML;
  }
  const pk = PR.el.querySelector('#pkStage'), h = pk ? pk.outerHTML : '';
  if (PR.outPk !== h) { PR.outPk = h; g('prPk').innerHTML = h; }
}
let prOutIdleT;
function prOutWake() {
  const w = PR.out, e = w && !w.closed && w.document.getElementById('present'); if (!e) return;
  e.classList.remove('idle'); clearTimeout(prOutIdleT);
  prOutIdleT = setTimeout(() => e.classList.add('idle'), 2600);
}
function prOutFull() {
  const d = PR.out && PR.out.document; if (!d) return;
  try { if (d.fullscreenElement) d.exitFullscreen(); else d.getElementById('present').requestFullscreen(); } catch { }
}
// Keys in the class screen run the lesson as they do here; F makes that window full screen.
function prOutKey(e) {
  if (!PR.on) return;
  if (!PK.on && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); return prOutFull(); }
  prKey(e);
}
// A click on the class screen: the agenda's buttons do what they do here; anywhere else on the slide is the next slide.
function prOutClick(e) {
  if (!PR.on) return;
  prOutWake();
  const t = e.target;
  if (t.closest('#prOutFs')) return prOutFull();
  if (t.closest('#prPk,#prChip')) return;
  const a = t.closest('[data-ag],[data-goto]');
  if (a) { const m = PR.el.querySelector(a.dataset.ag != null ? '[data-ag="' + a.dataset.ag + '"]' : '[data-goto="' + a.dataset.goto + '"]'); if (m) m.click(); return; }
  if (t.closest('#prAgenda') || t.closest('.pr-fit a[href]')) return;
  if (PR.menu) prMenu(false);
  if (PR.links) prLinks(false);
  if (PR.blank) return prToggle('blank');
  if (PR.ended) return presentEnd();
  if (t.closest('.pr-fit .ls-vid') && PR.l.slides[PR.i].video) { if (!PR.video) prPlay(); return; }
  prNext();
}
// Leaving or reloading the Planner takes the class screen with it.
window.addEventListener('pagehide', () => { try { if (PR.out && !PR.out.closed) PR.out.close(); } catch { } });

/* ---------- finishing ---------- */
async function presentEnd() {
  if (!PR.on) return;
  const { l, i, far, slot, began, el, back, ticks, items } = PR;
  PR.on = false; pkClose(); prOutShut();
  clearInterval(PR.tickT); clearTimeout(PR.idleT); clearTimeout(prHintT); clearTimeout(PR.numT);
  document.removeEventListener('keydown', prKey, true); document.removeEventListener('fullscreenchange', prFull); window.removeEventListener('resize', prFit);
  const lock = PR.lock, full = document.fullscreenElement === el;
  PR.lock = PR.el = null;   // the timer, and its sound, go on (prFloat)
  if (!gsFull.drop(el)) {   // with the whole Planner in full screen under it, back to that (src/fullscreen.js)
    el.remove();   // a full-screen stage taken off the page leaves full screen by itself
    try { if (full && document.fullscreenElement) await document.exitFullscreen(); } catch { }
  }
  try { if (lock) await lock.release(); } catch { }
  prFloat();
  if (L.view === 'edit' && L.open === l) { L.cur = Math.min(i, l.slides.length - 1); renderEditor(); }
  if (back && back.isConnected && back.focus) try { back.focus({ preventScroll: true }); } catch { }
  // Taught on its day, for more than a moment: one line on where the class got to.
  const top = (items || []).filter(x => x.lvl === 0).length, done = (items || []).filter((x, k) => x.lvl === 0 && ticks.has(k)).length;
  if (slot && slot.date === prToday() && l.slots.some(s => prSameSlot(s, slot)) && Date.now() - began >= PR.askMs) taughtDlg(l, { slot, slide: far + 1, agenda: done ? [done, top] : null });
}

/* ---------- the buttons in the Planner ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-pr]'); if (!b || PR.on) return;
  const a = b.dataset.pr, l = a === 'go' ? L.lessons.find(x => x.id === b.dataset.id) : L.open;
  if (!l) return;
  if (a === 'present') return presentStart(l, { at: L.cur });
  if (a === 'go') return presentStart(l, { slot: { classId: b.dataset.c, date: b.dataset.d } });
  if (a === 'note') return taughtDlg(l);
  const t = (l.taught || [])[+b.dataset.i]; if (!t) return;
  if (a === 'tedit') return taughtDlg(l, { edit: t });
  if (a === 'tdel') {
    l.taught = l.taught.filter(x => x !== t); if (!l.taught.length) delete l.taught;
    lPut(l); taughtRedraw(l);
    return undoToast('Note removed', () => { l.taught = normTaught([...(l.taught || []), t]); lPut(l); taughtRedraw(l); });
  }
});
window.__present = { PR, start: presentStart, end: presentEnd, timer: prTimerStart, normTaught, taughtDlg, taughtFold, out: prOut };
