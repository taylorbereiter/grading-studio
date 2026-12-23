/* ---------------- where she is: every screen has its own address, the part after # ---------------- */
// #/help is Help, with /<answer> for one answer. #/todo is the to-do list, with /week for it laid out on the week. #/school is School resources, #/examples every example. #/ is Home, #/class/<id> a class (- for "No class") with /gradebook, /students, /students/<place on the roster>, /attendance (with /<day> or /all), /seating, /missing, /charts and /reports under it, #/settings Settings,
// #/a/<download> an open assignment (its papers), with /grades, /grades/sheet, /insights, /insights/consistency, /examples and /return under it.
// Back, Forward and Refresh follow it. Nothing here is saved: the address only says which screen to show.
const routeOf = hash => {
  let p; try { p = decodeURIComponent(String(hash || '').replace(/^#\/?/, '')).split('/'); } catch { p = ['']; }
  if (p[0] === 'class' && p[1]) {
    const c = p[1] === '-' ? lib.loose : classById(p[1]);
    if (c) {
      const tab = c !== lib.loose && (c.names.length || p[2] === 'gradebook') && classTabs().some(t => t[0] && t[0] === p[2]) ? p[2] : '';
      // one student: by place on the roster, never by name, since an address stays in the browser's history
      const stu = tab === 'students' && /^\d+$/.test(p[3] || '') && +p[3] >= 1 && +p[3] <= c.names.length ? +p[3] - 1 : null;
      // attendance: a day (YYYY-MM-DD), 'all' for looking back, or nothing for today
      const att = tab !== 'attendance' ? null : p[3] === 'all' ? 'all' : attDayOk(p[3]) ? p[3] : '';
      return { v: 'class', c, tab, stu, att };
    }
  }
  // from the Planner's sidebar, which knows a class only by the name on its timetable (spaces, dashes and capitals don’t count: “Course A 2” there is “CourseA2” here)
  if (p[0] === 'class-named' && p[1]) { const nk = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''), k = nk(p.slice(1).join('/')), c = k && lib.classes.find(c => nk(c.name) === k); return c ? { v: 'class', c, tab: '', stu: null, named: true } : { v: 'home', noClass: p.slice(1).join('/').slice(0, 60) }; }
  if (p[0] === 'plans' && PHONE) return { v: 'plans', id: p[1] || '' };
  if (p[0] === 'more' && PHONE) return { v: 'more' };
  if (p[0] === 'scores' && PHONE) return { v: 'scores', cls: p[1] || '', key: p[2] || '' };
  if (p[0] === 'att' && PHONE) return { v: 'att', cls: p[1] || '' };   // attendance on the phone, today's (phone.js)
  if (p[0] === 'todo') return { v: 'todo', week: p[1] === 'week' };
  if (p[0] === 'time') return { v: 'time' };
  if (p[0] === 'examples') return { v: 'examples' };
  if (p[0] === 'school') return { v: 'school' };
  if (p[0] === 'help') return { v: 'help', topic: HELP.some(t => t.id === p[1]) ? p[1] : '' };
  if (p[0] === 'settings') return { v: 'settings', sec: SET_SECS.some(x => x[0] === p[1]) ? p[1] : 'saving' };
  if (p[0] === 'a' && p[1]) {
    const tab = A_TABS.some(t => t[0] && t[0] === p[2]) ? p[2] : '', sub = tab && (A_SUBS[tab] || []).includes(p[3]) ? p[3] : '';
    return { v: 'a', id: 'gs.b.' + p[1], tab, sub };
  }
  return { v: 'home' };
};
const routeNow = () => routeOf(location.hash);
// Settings is one page per subject: #/settings is the first, #/settings/<key> the others.
const SET_SECS = [['saving', 'Saving and carrying', 'Folder, take-home file, new school year'], ['history', 'Go back in time', 'Your work as it was on an earlier day'], ['setup', 'My setup', 'Bring it in from an AI assistant, or copy it out'], ['classes', 'Classes and rosters', 'Names, students, ' + (sysName() ? sysName() + ' links' : 'class links')], ['terms', 'Terms and weights', 'Your terms and how each type counts'],
  ['grading', 'Grading scale and rubrics', 'Your saved scales and rubrics'], ['marking', 'Marking', 'Mark key, mark colors, Word papers, tablet and pencil'], ['timetable', 'Timetable and calendar', 'Class times and days off, in the Planner'],
  ['focus', 'Focus and goals', 'Work timer, breaks, a daily grading goal'], ['display', 'Display', 'Text size, zoom, dark mode'], ['claude', 'Working with AI', 'Optional. What an AI assistant can and can’t see'], ['keys', 'Keys', 'Every shortcut'], ['about', 'About and updates', 'Version, what’s new, install as an app']];
// Goals shows only once the teacher has a learning goal (goals.js)
const CLASS_TABS = [['', 'Assignments'], ['gradebook', 'Gradebook'], ['students', 'Students'], ['attendance', 'Attendance'], ['seating', 'Seating'], ['missing', 'Missing work'], ['charts', 'Charts'], ['goals', 'Goals'], ['reports', 'Report comments']];
// Assignments, Gradebook and Students are always in the tab row. The rest sit under More, and a teacher keeps the ones they use beside them (lib.me.tabs).
const TABS_FIRST = ['', 'gradebook', 'students'];
const tabsKept = () => (Array.isArray(me().tabs) ? me().tabs : []).filter(k => CLASS_TABS.some(t => t[0] === k) && !TABS_FIRST.includes(k));
function tabKeep(k) { const now = tabsKept(), on = !now.includes(k), l = (CLASS_TABS.find(t => t[0] === k) || [])[1]; if (!l) return; meSet({ tabs: on ? [...now, k] : now.filter(x => x !== k) }); renderLib(); toast(on ? l + ' stays in the tab row' : l + ' is under More'); }
// attendance is the teacher's to turn off
const classTabs = () => CLASS_TABS.filter(t => t[0] !== 'attendance' || attOn());
const classHash = (c, tab, stu) => '#/class/' + (c === lib.loose || !c.id ? '-' : encodeURIComponent(c.id)) + (tab ? '/' + tab + (stu != null ? '/' + (stu + 1) : '') : '');
// An open assignment has four screens: the papers (Mark), Grades, Insights and Return. Grades and Insights each have a second view.
const A_TABS = [['', 'Mark'], ['grades', 'Grades'], ['insights', 'Insights'], ['examples', 'Examples'], ['return', 'Return']], A_SUBS = { grades: ['sheet'], insights: ['consistency'] };
const batchHash = (id, tab) => '#/a/' + encodeURIComponent(String(id).replace(/^gs\.b\./, '')) + (tab ? '/' + tab : '');
// When the app reloads itself (work was put back or brought in), it starts again from Home, where that work is listed.
// A note for the page that loads next, in this tab only, says so; it's read once, here, and gone.
function reloadHome() { try { sessionStorage.setItem('gs.goHome', '1'); } catch {} location.reload(); }
try { if (sessionStorage.getItem('gs.goHome')) { sessionStorage.removeItem('gs.goHome'); if (location.hash) history.replaceState(null, '', location.pathname + location.search); } } catch {}
// Goes to a screen. replace: instead of the one she's on, so Back doesn't come back here.
function go(hash, replace) {
  if (location.hash !== hash && !(hash === '#/' && !location.hash)) {
    if (replace) { try { history.replaceState(null, '', hash); } catch { location.replace(hash); } }
    else location.hash = hash;
  }
  applyRoute();
}
let routeTok = 0, routeOpening = '', routeTab = null;
function applyRoute() {
  const r = routeNow();
  if (soloRoute(r)) return;   // only this student on screen (src/solo.js)
  // its own address from here on
  if (r.named) { go(classHash(r.c), true); return; }
  if (r.noClass) { toast('There is no class called “' + r.noClass + '” in grading yet. “Add a class” in the sidebar makes one.', 7000); go('#/', true); return; }
  if (r.v === 'a') {
    if (batch && batch.id === r.id) return showScreen(r);
    if (routeOpening !== r.id) openRoute(r.id);
    return;
  }
  routeTok++; routeOpening = ''; routeTab = null;
  if (dlgPage) dlgShut();
  // leaving the paper closes it, saved first. (Still hidden: a download on its way in, which shows itself when it's ready.)
  if (batch && !$('#app').hidden) { commitEditors(); saveNow(); closeDownload(true); }
  showScreen(r);
  if (r.v === 'class') renderLib();
}
// The address of an open assignment, with no paper on screen: after a refresh, or Back or Forward. Its kept papers open again where she left off.
async function openRoute(id) {
  const tok = ++routeTok, want = routeNow(); routeOpening = id;
  // a refresh on one of its tabs comes back to that tab, once the papers are open
  routeTab = want.v === 'a' && want.tab ? { id, tab: want.tab + (want.sub ? '/' + want.sub : '') } : null;
  if (dlgPage) dlgShut();
  if (batch && !$('#app').hidden) { commitEditors(); saveNow(); closeDownload(true); }
  showScreen({ v: 'opening' });
  // the list of kept work, and the PDF reader, which a click would have given time to start
  try { await keptFirst; await workerReady; } catch {}
  const stale = () => tok !== routeTok;
  if (stale()) return;
  const m = keptMeta.get(id);
  if (!m || !canOpen(m)) { routeOpening = ''; if (m) toast('The papers for this one aren’t kept in this browser. Drop the download in again.', 6000); return go('#/', true); }
  try { await reopenKept(id); } catch (e) { console.error(e); }
  if (stale()) return;
  routeOpening = '';
  // not opened (Not now, or its papers are gone)
  if (!batch || batch.id !== id) return go('#/', true);
  showScreen(routeNow());
}
let screenKey = '';
// A short number that changes when a roster does. The names themselves stay out of it.
const rosterSig = c => { let h = 5381; for (const ch of c.names.join('\n')) h = (h * 33 ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
function classLeave() { const box = $('#classes'); if (box.firstChild) { box.innerHTML = ''; delete box.dataset.h; } if (shellReady) classPanelGone(); }
function showScreen(r) {
  const grading = r.v === 'a' && !!batch;
  // papers opened past the welcome (dropped on the page): the questions wait on Home's card instead
  if (grading && !$('#welcome').hidden) wlClose();
  $('#shell').classList.toggle('grading', grading);
  $('#app').hidden = !grading; $('#start').hidden = grading;
  if (grading && $('#soloBar') && soloOn() && $('#soloBar').dataset.b !== batch.id) soloBar();   // src/solo.js
  for (const [id, v] of [['vHome', 'home'], ['vClass', 'class'], ['vSettings', 'settings'], ['vHelp', 'help'], ['vTodo', 'todo'], ['vTime', 'time'], ['vSchool', 'school'], ['vExamples', 'examples'], ['vOpening', 'opening'], ['vScores', 'scores'], ['vPlans', 'plans'], ['vMore', 'more'], ['vAtt', 'att']]) $('#' + id).hidden = grading || r.v !== v;
  if (r.v !== 'class') classLeave();
  // moving from one student to the next keeps her place on the page
  const key = grading ? 'a' : r.v + (r.c ? ':' + r.c.id + ':' + r.tab + (r.stu != null ? ':one' : '') : '');
  if (!grading && key !== screenKey) $('#shellMain').scrollTop = 0;
  screenKey = key;
  railRender();
  if (!grading && r.v === 'examples') exPageRender();
  if (!grading && r.v === 'scores') phScoresRender(r);
  if (!grading && r.v === 'plans') phPlansRender(r);
  if (!grading && r.v === 'more') phMoreRender();
  if (!grading && r.v === 'att') phAttRender(r);
  phNavRender();
  if (grading) tabShow(r); else if (dlgPage) dlgShut();
}
// How far along a kept download is, in the same words everywhere: on Home, on a class page and in the sidebar's counts.
// A formative activity (feedback only) counts the students whose feedback is complete, never scores.
const keptOf = m => Math.max(0, (m.n || 0) - (m.off || 0) - (m.none || 0));   // none: roster names with no paper and nothing said about them
function keptState(m) {
  const it = typeof cardOfKept === 'function' ? cardOfKept(m.id) : null, fm = !!it && it.type === 'fm';
  const of = keptOf(m), done = Math.min(of, (fm ? m.fb : m.scored) || 0), left = of - done, began = done || (!fm && m.partial);
  const back = !!keptBack(m), sent = back ? of : Math.min(of, m.sent || 0);
  return { of, done, left, fm, sent, word: fm ? 'feedback complete' : 'scored', pct: of ? Math.round(done / of * 100) : 0, label: !of ? '' : back ? 'Returned' : !left ? 'Ready to return' : began ? (fm ? 'Giving feedback' : 'Scoring') : 'Not started', cls: !of ? '' : back ? 'ret' : !left ? 'ok' : began ? 'on' : '' };
}
// When the work went back: the day she marked it returned, or the day the last student got theirs when everyone got theirs early. 0 if not.
// A download alone is never returned (m.ret, from before, is never read).
function keptBack(m) {
  if (m.back) return m.back;
  const of = keptOf(m);
  return of && (m.sent || 0) >= of ? m.sentT || m.t : 0;
}
// "12 of 20 scored", or "12 of 20 feedback complete" on a formative activity.
const keptSay = (m, st = keptState(m)) => st.done + ' of ' + st.of + ' ' + st.word + (st.fm ? (m.off ? ' · ' + m.off + ' missing or excused' : '') : keptMore(m));
const stateChip = st => (st.label ? '<span class="schip ' + st.cls + '">' + st.label + '</span>' : '') +
  // some got theirs early
  (st.sent && st.sent < st.of ? ' <span class="schip ret" title="Students who got theirs early, one at a time"><span>Returned</span>&nbsp;<span data-raw>' + st.sent + '/' + st.of + '</span></span>' : '');
const stateBar = st => st.of ? '<span class="sbar" role="img" aria-label="' + st.done + ' of ' + st.of + ' ' + st.word + '"><i style="width:' + st.pct + '%"></i></span>' : '';
function renderLib() {
  renderKept();
  const card = it => {
    const m = it.batchId ? keptMeta.get(it.batchId) : null, st = m ? keptState(m) : null;
    return '<div class="card" draggable="true" data-card="' + it.id + '" title="' + (m && canOpen(m) ? 'Open the papers' : it.typed && !it.batchId ? 'Scores typed in: open the gradebook' : 'Add this assignment’s papers') + '"><div class="cmain"><div class="t">' + esc(it.name) + '</div>' +
      (it.type || it.typed ? '<div class="bkpills">' + bkPill(it.type) + (it.typed && it.type !== 'xc' ? '<span class="bkpill typed">Typed in</span>' : '') + '</div>' : '') + lkCard(it) + '</div>' +
      '<div class="cdue">' + (it.due ? 'Due ' + bkDay(it.due) : '') + '</div>' +
      '<div class="cstate">' + (st ? stateBar(st) : '') + '<div class="m">' + esc(it.typed && !it.batchId ? 'Scores typed in' : batchSummary(it)) + '</div>' + (h => h ? '<div class="m">' + h + '</div>' : '')(tkAsgHtml(it.id)) + (st ? stateChip(st) : '') + '</div>' +
      '<div class="row">' + (m && canOpen(m) ? '<button class="btn sm" data-kopen="' + esc(it.batchId) + '" data-kasg="' + it.id + '">Open</button>'
        : '<button class="btn sm" data-open-asg="' + it.id + '">Add papers…</button>') +   // typed-in scores too: a late paper is marked here and the rest keep theirs
        kmWrap('⋯', 'class="icon kdots" aria-label="More for ' + esc(it.name) + '" title="More"', '<button class="mitem" data-edit-asg="' + it.id + '">Edit<small>Name, type, due date, unit, rubric</small></button>' +
          '<button class="mitem" data-qmake="' + it.id + '">' + (it.quiz && it.quiz.made ? 'Edit the quiz…' : 'Make a quiz…') + '<small>Questions with bubbles, printed and scored from the scan</small></button>' + (it.quiz && it.quiz.made ? '<button class="mitem" data-qread="' + it.id + '">Bring in the scanned quiz…<small>One scan of the whole stack</small></button>' : '') +
          (m && canOpen(m) ? '<button class="mitem" data-open-asg="' + it.id + '">Open other papers…<small>A newer download, or a different set of files</small></button>' : '') + lkMenu(it, holderById(it.classId) || lib.loose), 'right') + '</div></div>';
  };
  const unit = u => '<div class="unit" draggable="true" data-unit="' + u.id + '">' +
    '<div class="uhead" title="Drag to move this unit"><span class="nm">' + esc(u.name) + '</span><span class="ucount">' + u.items.length + (u.items.length === 1 ? ' assignment' : ' assignments') + '</span><span class="sp"></span>' +
    (u.atlas ? '<span class="atl"><a href="' + esc(u.atlas) + '" target="_blank" rel="noopener noreferrer" title="' + esc(u.atlas) + '">' + (unitLinkName() ? 'Open in ' + esc(unitLinkName()) : 'Unit plan') + ' ↗</a></span>' : '') +
    kmWrap('⋯', 'class="icon kdots" aria-label="More for ' + esc(u.name) + '" title="More"',
      '<button class="mitem" data-urename="' + u.id + '">Rename</button>' +
      '<button class="mitem" data-uatlas="' + u.id + '">' + (u.atlas ? 'Change the ' + esc(unitLinkName() || 'unit plan') + ' link' : 'Link to ' + esc(unitLinkName() || 'a unit plan') + '…') + '</button>' +
      '<hr><button class="mitem" data-udel="' + u.id + '">Delete unit</button>', 'right') + '</div>' +
    '<div class="cards">' + u.items.map(card).join('') + '</div>' +
    '<button class="addcard" data-additem="' + u.id + '">+ Assignment</button></div>';
  const r = routeNow(), c = r.v === 'class' ? r.c : null, tab = c ? r.tab : '';
  const tabs = (c, ci) => { if (ci < 0 || !c.names.length) return '';
    const all = classTabs().filter(t => t[0] !== 'goals' || tab === 'goals' || goalList().length), kept = tabsKept(), more = all.filter(t => !TABS_FIRST.includes(t[0]));
    const link = ([k, l]) => { const on = tab === k;
      return '<a class="ctab' + (on ? ' on' : '') + '" href="' + classHash(c, k) + '" data-ctab="' + k + '"' + (k === 'gradebook' ? ' data-book="' + esc(c.id) + '"' : k === 'students' ? ' data-people="' + ci + '"' : '') + (on ? ' aria-current="page"' : '') + '>' + l + '</a>'; };
    const pin = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z"/></svg>';
    return '<nav class="ctabs" aria-label="' + esc(c.name) + '">' + all.filter(t => TABS_FIRST.includes(t[0]) || kept.includes(t[0]) || t[0] === tab).map(link).join('') +
      (more.length ? kmWrap('More <span aria-hidden="true">▾</span>', 'class="ctmore" id="ctMore" title="The other pages of this class"', more.map(([k, l]) => { const on = kept.includes(k);
        return '<div class="ctrow"><a class="mitem' + (tab === k ? ' on' : '') + '" href="' + classHash(c, k) + '" data-ctab="' + k + '">' + l + '</a><button class="icon ctpin" data-ctpin="' + k + '" aria-pressed="' + on + '" title="' + (on ? 'Take ' + l + ' out of the tab row' : 'Keep ' + l + ' in the tab row') + '" aria-label="' + (on ? 'Take ' + l + ' out of the tab row' : 'Keep ' + l + ' in the tab row') + '">' + pin + '</button></div>'; }).join('') +
        '<p class="kmsay">The pin keeps a page in the tab row.</p>') : '') + '</nav>'; };
  // one button for what is set once: the school link, how the class is graded, the roster, its place in the sidebar
  const setup = (c, ci) => kmWrap('Class setup', 'class="btn sm" id="clsSetup"',
    '<button class="mitem" data-edit-class="' + ci + '">' + (c.names.length ? 'Edit roster' : 'Add roster') + '<small>Names, and the name of the class</small></button>' +
    (c.names.length ? '' : '<a class="mitem" href="' + classHash(c, 'gradebook') + '" data-bkfirst>Import scores…<small>From your old gradebook: a CSV or Excel file, or cells pasted</small></a>') +   // its students can become the roster (bookimport.js)
    ibClassItem(c, ci) +
    '<button class="mitem" data-lkedit="' + ci + '">Linked classes…</button>' +
    '<button class="mitem" data-mbset="' + ci + '">' + (mbOf(c) ? 'Change the ' + esc(sysLink()) + ' link' : 'Add the ' + esc(sysLink()) + ' link…') + '</button>' +
    '<hr><button class="mitem" data-cmove="' + ci + ':-1"' + (ci ? '' : ' disabled') + '>Move up in the sidebar</button><button class="mitem" data-cmove="' + ci + ':1"' + (ci < lib.classes.length - 1 ? '' : ' disabled') + '>Move down in the sidebar</button>', 'right');
  const block = (c, ci) => '<div class="cls" data-cls="' + esc(c.id) + '"><div class="clshead"><h1>' + esc(ci < 0 ? 'No class' : c.name) + '</h1>' + (ci < 0 ? '' : ibPill(c)) +
    (ci < 0 ? '<span class="muted">Assignments with no roster. Drag them onto a class in the sidebar, or use Edit to pick a class.</span><span class="sp"></span>' :
      '<span class="muted">' + (c.names.length ? c.names.length + ' students on the roster' : 'No roster yet') + '</span><span class="sp"></span>' + (mbOf(c) ? mbLink(c) : '') + (c.names.length ? '' : '<button class="btn sm primary" data-edit-class="' + ci + '">Add roster</button>') + setup(c, ci)) + '</div>' + lkHead(c) + tabs(c, ci) +
    (tab ? '<div class="cpanel" id="classPanel" data-sig="' + rosterSig(c) + '"></div>'
      : '<div class="ctools"><span class="sp"></span><button class="btn sm' + (ci >= 0 && !c.names.length ? '' : ' primary') + '" data-newasg="' + esc(c.id) + '">+ Assignment</button></div>' +
        '<div class="board">' + (c.units.map(unit).join('') || '<div class="empty-note">No units yet. Click + Unit.</div>') + '<button class="addunit" data-addunit="' + esc(c.id) + '">+ Unit</button></div>') + '</div>';
  // One class at a time: the one whose page she's on. The Gradebook, Students and Charts tabs draw themselves into the panel (classpage.js),
  // and keep what's in it while nothing around it has changed, so a list she's part-way through isn't redrawn under her.
  const box = $('#classes'), h = c ? block(c, c === lib.loose ? -1 : lib.classes.indexOf(c)) : '';
  const fresh = !tab || box.dataset.h !== h;
  if (fresh) { box.dataset.h = h; box.innerHTML = h; }
  if (r.v === 'class' && !c) go('#/', true);
  $('#classHint').hidden = !!tab;
  if (shellReady) classPanelDraw(fresh);
  railRender();
}
// Drag and drop: assignment cards between units (in any class), and units between classes.
let ldrag = null;
document.addEventListener('dragstart', e => {
  if (!$('#start') || $('#start').hidden) return;
  const card = e.target.closest('.card'), unit = e.target.closest('.unit');
  if (card) ldrag = { kind: 'card', id: card.dataset.card, el: card };
  else if (unit) ldrag = { kind: 'unit', id: unit.dataset.unit, el: unit };
  else return;
  e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ldrag.kind);
  setTimeout(() => ldrag && ldrag.el.classList.add('dragging'), 0);
});
function clearIns() { for (const x of document.querySelectorAll('.ins,.insEnd,.over')) x.classList.remove('ins', 'insEnd', 'over'); }
document.addEventListener('dragend', () => { if (ldrag) ldrag.el.classList.remove('dragging'); ldrag = null; clearIns(); });
function slot(list, e, horiz) {
  for (let k = 0; k < list.length; k++) { const r = list[k].getBoundingClientRect(); if (horiz ? e.clientX < r.left + r.width / 2 && e.clientY < r.bottom : e.clientY < r.top + r.height / 2) return k; }
  return list.length;
}
function libDragTarget(e) {
  if (!ldrag || !e.target.closest) return null;
  if (ldrag.kind === 'card') { const z = e.target.closest('.unit'); if (!z) return null; const cards = z.querySelector('.cards'); const list = [...cards.querySelectorAll('.card')]; return { unit: z.dataset.unit, k: slot(list, e, false), list, cards }; }
  if (ldrag.kind === 'unit') { const z = e.target.closest('.cls'); if (!z) return null; const board = z.querySelector('.board'), list = [...board.querySelectorAll('.unit')]; return { cls: z.dataset.cls, k: slot(list, e, false), list, cards: board }; }
}
// The same drag, onto a class in the sidebar: the assignment goes to that class's unit of the same name (made if it isn't there), a unit goes to the end of that class.
const railDragTarget = e => { const a = ldrag && e.target.closest && e.target.closest('#railClasses [data-railcls]'); return a ? holderById(a.dataset.railcls) : null; };
document.addEventListener('dragover', e => { const c = railDragTarget(e); if (!c) return; e.preventDefault(); e.stopPropagation(); clearIns(); e.target.closest('[data-railcls]').classList.add('over'); }, true);
document.addEventListener('drop', e => {
  const to = railDragTarget(e); if (!to) return;
  e.preventDefault(); e.stopPropagation(); clearIns();
  if (ldrag.kind === 'card') {
    const from = findItem(ldrag.id); if (!from || from.c === to) return;
    let u = to.units.find(x => x.name === from.u.name); if (!u) to.units.push(u = { id: uid(), name: from.u.name, items: [] });
    from.u.items.splice(from.u.items.indexOf(from.it), 1); u.items.push(from.it); from.it.classId = to.id;
    toast('Moved to ' + (to === lib.loose ? 'No class' : to.name));
  } else {
    const from = findUnit(ldrag.id); if (!from || from.c === to) return;
    from.c.units.splice(from.c.units.indexOf(from.u), 1); to.units.push(from.u);
    for (const it of from.u.items) it.classId = to.id;
    toast('Moved to ' + (to === lib.loose ? 'No class' : to.name));
  }
  ldrag = null; saveLib(); renderLib();
}, true);
document.addEventListener('dragover', e => {
  const t = libDragTarget(e); if (!t) return;
  e.preventDefault(); e.stopPropagation(); clearIns();
  if (t.list[t.k]) t.list[t.k].classList.add('ins'); else if (t.cards) t.cards.classList.add('insEnd');
}, true);
document.addEventListener('drop', e => {
  const t = libDragTarget(e); if (!t) return;
  e.preventDefault(); e.stopPropagation(); clearIns();
  let k = t.k;
  if (ldrag.kind === 'card') {
    const from = findItem(ldrag.id), to = findUnit(t.unit); if (!from || !to) return;
    const i = from.u.items.indexOf(from.it);
    from.u.items.splice(i, 1); if (from.u === to.u && i < k) k--;
    to.u.items.splice(k, 0, from.it);
    // moved to another class: it uses that class's roster
    from.it.classId = to.c.id;
  } else {
    const from = findUnit(ldrag.id), to = holderById(t.cls); if (!from || !to) return;
    const i = from.c.units.indexOf(from.u);
    from.c.units.splice(i, 1); if (from.c === to && i < k) k--;
    to.units.splice(k, 0, from.u);
    for (const it of from.u.items) it.classId = to.id;
  }
  ldrag = null; saveLib(); renderLib();
}, true);
// A ZIP dropped straight onto an assignment card opens it as that assignment.
document.addEventListener('dragover', e => {
  if (ldrag || batch) return;
  const card = e.target.closest('.card'); if (!card || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault(); e.stopPropagation(); clearIns(); card.classList.add('over');
}, true);
document.addEventListener('drop', async e => {
  if (ldrag || batch) return;
  const card = e.target.closest('.card'); if (!card || !e.dataTransfer || !e.dataTransfer.files.length) return;
  e.preventDefault(); e.stopPropagation(); clearIns(); $('#drop').classList.remove('over');
  const f = findItem(card.dataset.card); if (!f) return;
  const out = await entriesFromDrop(e.dataTransfer);
  intake(out.list, out.label, f.it);
}, true);

let asgTarget = null;
$('#asgDirIn').onchange = e => {
  const fs = [...e.target.files], top = fs.length ? (fs[0].webkitRelativePath || '').split('/')[0] : '';
  if (asgTarget && fs.length) intake(fs.map(f => ({ path: (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name, file: f })), top, asgTarget);
  e.target.value = '';
};
$('#asgIn').onchange = e => { const fs = [...e.target.files]; if (asgTarget && fs.length) intake(fs.map(f => ({ path: f.name, file: f })), fs.length === 1 ? fs[0].name.replace(/\.[^.]+$/, '') : '', asgTarget); e.target.value = ''; };
$('#start').addEventListener('click', async e => {
  let b = e.target.closest('button');
  // A click anywhere else on an assignment's row opens it: its papers if they are kept, its scores if they were typed in, else the way to add its papers.
  if (!b) {
    const card = !e.target.closest('a, input, select, textarea, .km') && e.target.closest('#classes .card[data-card]'), f = card && findItem(card.dataset.card);
    if (!f) return;
    if (f.it.typed && !f.it.batchId && f.c !== lib.loose && f.c.names.length) return go(classHash(f.c, 'gradebook'));
    b = card.querySelector('[data-kopen], [data-open-asg]'); if (!b || b.disabled) return;
  }
  if (b.dataset.addunit != null) { const c = holderById(b.dataset.addunit); const name = await askTextDlg('Unit name', 'Unit ' + (c.units.length + 1), { lg: 1, ok: 'Add unit' }); if (name && name.trim()) { c.units.push({ id: uid(), name: name.trim(), items: [] }); saveLib(); renderLib(); } return; }
  if (b.dataset.newasg != null) return editAssignment(null, null, b.dataset.newasg);
  if (b.dataset.ctpin != null) return tabKeep(b.dataset.ctpin);
  if (b.dataset.cmove) { const [ci, d] = b.dataset.cmove.split(':').map(Number), j = ci + d; if (j >= 0 && j < lib.classes.length) { [lib.classes[ci], lib.classes[j]] = [lib.classes[j], lib.classes[ci]]; saveLib(); renderLib(); const again = $('#classes [data-cmove="' + j + ':' + d + '"]'); if (again && !again.disabled) again.focus(); } return; }
  if (b.dataset.urename != null) { const f = findUnit(b.dataset.urename); if (!f) return; const name = await askTextDlg('Unit name', f.u.name, { lg: 1, ok: 'Rename' }); if (name && name.trim()) { f.u.name = name.trim(); saveLib(); renderLib(); } return; }
  if (b.dataset.uatlas != null) return askAtlas(b.dataset.uatlas);
  if (b.dataset.udel != null) {
    const f = findUnit(b.dataset.udel); if (!f) return; const u = f.u;
    if (u.items.length && !await askDlg('Delete “' + u.name + '” and its ' + u.items.length + ' assignment' + (u.items.length === 1 ? '' : 's') + '? Saved marks for those downloads stay in this browser.', { lg: 1, ok: 'Delete', danger: true })) return;
    const at = f.c.units.indexOf(u), n = u.items.length;
    f.c.units.splice(at, 1); saveLib(); renderLib();
    // A delete can be taken back for a few seconds: the unit goes back where it was, assignments and all.
    toastDo('Deleted “' + u.name + '”' + (n ? ' and its ' + n + (n === 1 ? ' assignment' : ' assignments') : ''), 'Undo', () => { if (!holders().includes(f.c) || f.c.units.includes(u)) return; f.c.units.splice(Math.min(at, f.c.units.length), 0, u); saveLib(); renderLib(); });
    return;
  }
  if (b.dataset.additem != null) return editAssignment(null, b.dataset.additem);
  if (b.dataset.editAsg) return editAssignment(b.dataset.editAsg);
  if (b.dataset.qmake) return openQuizMaker(b.dataset.qmake);
  if (b.dataset.qread) return qrScanIn(b.dataset.qread);
  // a button that is the assignment's own name keeps saying it
  if (b.dataset.kopen) { const f = b.dataset.kasg ? findItem(b.dataset.kasg) : null; const was = b.textContent, named = b.classList.contains('kname'); b.disabled = true; if (!named) b.textContent = 'Opening…'; return reopenKept(b.dataset.kopen, f ? f.it : null).finally(() => { b.disabled = false; if (!named) b.textContent = was; }); }
  // two clicks, so a stray click can't throw work away
  if (b.dataset.kforget) {
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Click again to forget it'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Forget'; } }, 4000); return; }
    return forgetKept(b.dataset.kforget);
  }
  if (b.dataset.openAsg) {
    asgTarget = findItem(b.dataset.openAsg).it;
    openDlg('<div class="bh"><h2>Open “' + esc(asgTarget.name) + '”</h2></div><div class="bb"><p style="margin-top:0">' + (sysName() ? 'Where is the ' + esc(sysName()) + ' download?' : 'Where are the papers?') + ' You can also drop the ZIP or the folder straight onto this assignment’s card.</p>' + (asgTarget.typed && asgTarget.type !== 'xc' ? '<p class="typednote muted" style="font-size:13px">Scores you typed in stay. A paper’s score takes the place of the typed one for that student only.</p>' : '') + ruHtml(asgTarget.setup, { now: 1 }) + '</div>' +
      '<div class="bf"><button class="btn" data-cancel>Cancel</button><button class="btn" data-pc>The ZIP or files…</button><button class="btn" data-dir>A whole folder…</button><button class="btn" data-scan>A scan of everyone’s papers…</button><button class="btn" data-match>Files to match to a roster…</button><button class="btn" data-nopaper title="For presentations, speeches and videos: a notes page for each student instead of a paper">No papers: presentations or videos…</button>' + (asgTarget.batchId ? '' : '<button class="btn" data-typeonly title="No papers at all: an empty column in the class gradebook to type each score into">No papers: just type the scores…</button>') + (gcid() ? '<button class="btn primary" data-dv>From Google Drive…</button>' : '') + '</div>', true, 'lg');
    ruWire($('#dlgBox'), asgTarget);
    $('#dlgBox').onclick = ev => { if (ev.target.closest('[data-cancel]')) return closeDlg(); if (ev.target.closest('[data-nopaper]')) { closeDlg(); return openStartNotes(asgTarget); } if (ev.target.closest('[data-typeonly]')) { closeDlg(); return bkTypeOnly(asgTarget); } if (ev.target.closest('[data-pc]')) { closeDlg(); $('#asgIn').click(); } if (ev.target.closest('[data-dir]')) { closeDlg(); pickDir('#asgDirIn'); } if (ev.target.closest('[data-scan]')) { closeDlg(); scanFor = asgTarget; $('#scanIn').click(); } if (ev.target.closest('[data-match]')) { const a = asgTarget; askFilesOrFolder('Match files to a roster', 'Each file is matched to a student by the name in its file name or folder name, and you can fix any match.', list => matchToRoster(list, a), 'lg'); } if (ev.target.closest('[data-dv]')) { closeDlg(); openFromDrive(asgTarget); } };
    return;
  }
  if (b.dataset.editClass != null) return editClass(+b.dataset.editClass);
  if (b.dataset.mbset != null) return askMb(+b.dataset.mbset);
});
// The unit's page in the school's curriculum tool, Atlas for one (web links only); empty removes it. Shown on the unit and in the top bar while grading.
async function askAtlas(unitId) {
  const f = findUnit(unitId); if (!f) return;
  let v = await askTextDlg('Paste the ' + (unitLinkName() ? unitLinkName() + ' link' : 'link to the unit plan') + ' for ' + f.u.name + ' (leave empty to remove it)', f.u.atlas || '', { lg: 1, ok: 'Save' });
  if (v == null) return; v = v.trim();
  if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
  if (v && !/^https?:\/\/[^\s]+$/i.test(v)) return toast('That doesn’t look like a web link');
  if (v) f.u.atlas = v; else delete f.u.atlas;
  saveLib(); if (batch) renderTopAtlas(); else renderLib();
}
function renderTopAtlas() {
  const el = $('#topAtlas'); if (!el) return;
  const f = batch && batch.assignment && findItem(batch.assignment.id);
  el.innerHTML = !f ? '' : f.u.atlas ? '<a href="' + esc(f.u.atlas) + '" target="_blank" rel="noopener noreferrer" title="' + esc(f.u.name) + (unitLinkName() ? ' in ' + esc(unitLinkName()) : ': its unit plan') + '">' + esc(unitLinkName() || 'Unit plan') + ' ↗</a>'
    : '<button class="link" data-uatlas="' + f.u.id + '" title="Link ' + esc(f.u.name) + ' to its ' + (unitLinkName() ? esc(unitLinkName()) + ' page' : 'unit plan') + '">+ ' + esc(unitLinkName() || 'Unit plan') + ' link</button>';
  // the class's page in the school's system, where the grades go
  const c = batchClass(), ci = c ? lib.classes.indexOf(c) : -1;
  // in the top bar, beside the Grades list
  const tm = $('#topMb'); if (tm) tm.innerHTML = c && mbOf(c) ? mbLink(c) : '';
  if (c) el.innerHTML += mbOf(c) ? ' <a href="' + esc(mbOf(c)) + '" target="_blank" rel="noopener" title="' + esc(c.name) + (sysName() ? ' on ' + esc(sysName()) : ': its class page') + '">' + esc(sysLink()) + ' ↗</a>' : ' <button class="link" data-mbset="' + ci + '" title="Link ' + esc(c.name) + ' to its ' + (sysName() ? esc(sysName()) + ' page' : 'page in your school’s system') + '">+ ' + esc(sysLink()) + ' link</button>';
}
$('#topAtlas').addEventListener('click', e => { const b = e.target.closest('[data-uatlas]'); if (b) askAtlas(b.dataset.uatlas); const m = e.target.closest('[data-mbset]'); if (m) askMb(+m.dataset.mbset); });
// The unit list follows the class picked; a class with no units gets a "Unit 1" when the assignment is saved.
// A new assignment can go to several classes at once: each ticked class gets its own card (its own roster and download),
// placed in that class's unit of the chosen name (made if missing). The copies share a group id, so the first rubric set
// up in one class is given to the copies that have none yet (shareRubric).
function editAssignment(id, unitId, clsId) {
  const f = id ? findItem(id) : null, start = f ? f : findUnit(unitId) || { c: (clsId != null ? holderById(clsId) : null) || lib.classes[0] || lib.loose, u: null };
  const it = f ? f.it : { id: uid(), name: '', classId: start.c.id };
  const classPick = f
    ? '<div class="field"><label for="aClass">Class</label><select id="aClass" class="btn" style="justify-content:flex-start">' + lib.classes.map(c => '<option value="' + c.id + '"' + (c === start.c ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '<option value=""' + (start.c === lib.loose ? ' selected' : '') + '>No class</option></select></div>'
    : '<div class="field"><label>Classes</label><div class="ctags" id="aClasses">' + holders().map(c => '<label class="ctag"><input type="checkbox" value="' + esc(c.id) + '"' + (c === start.c || lkSibs(start.c).includes(c) ? ' checked' : '') + '><span' + (c === lib.loose ? '' : ' data-raw') + '>' + esc(c === lib.loose ? 'No class' : c.name) + '</span></label>').join('') + '</div>' + (lkSibs(start.c).length ? '<p class="muted lkhint">Linked classes are ticked. Untick one to keep this assignment out of it.</p>' : '') + '</div>';
  openDlg('<div class="bh"><h2>' + (f ? 'Edit assignment' : 'New assignment') + '</h2></div><div class="bb">' +
    '<div class="field"><label for="aName">Name</label><input type="text" id="aName" value="' + esc(it.name) + '" placeholder="e.g. Ch 3 Analysis Paragraph"></div>' +
    classPick +
    '<div class="field"><label for="aUnit">Unit</label><select id="aUnit" class="btn" style="justify-content:flex-start"></select><p class="muted" id="aUnitNote" style="font-size:13px;margin:6px 0 0" hidden></p></div>' +
    '<div class="field"><label>Type</label><div class="pseg" role="group" id="aType">' + bkCats().map(([t, , s]) => '<button type="button" data-atype="' + esc(t) + '" aria-pressed="' + (it.type === t) + '">' + esc(s) + '</button>').join('') + '</div><p class="muted" style="font-size:12.5px;margin:4px 0 0">' + esc(bkCountSay()) + '</p></div>' +
    '<div class="field"><label for="aDue">Due</label><input type="date" id="aDue" class="btn" value="' + esc(it.due || '') + '"><p class="duehint" id="aDueSay">' + gpDueHint(it.due, f ? it.id : '') + '</p></div>' +
    ruHtml(f ? it.setup : null) + (f ? lkAlsoHtml(it) : '') + '</div>' +
    '<div class="bf">' + (f ? '<button class="btn" data-del style="margin-right:auto">Delete</button>' : '') + '<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-ok>Save</button></div>', true, 'lg');
  const ticked = () => [...document.querySelectorAll('#aClasses input:checked')].map(x => holderById(x.value)).filter(Boolean);
  const fillUnits = keep => {
    if (f) {
      const c = holderById($('#aClass').value);
      $('#aUnit').innerHTML = c.units.map(u => '<option value="' + u.id + '"' + (keep && u === keep ? ' selected' : '') + '>' + esc(u.name) + '</option>').join('') || '<option value="">Unit 1 (new)</option>';
      return;
    }
    // New: unit names from every ticked class, the one already picked kept if it's still there
    const cs = ticked(), was = $('#aUnit').value || (keep && keep.name) || '', names = [];
    for (const c of cs) for (const u of c.units) if (!names.includes(u.name)) names.push(u.name);
    $('#aUnit').innerHTML = names.map(n => '<option value="' + esc(n) + '"' + (n === was ? ' selected' : '') + '>' + esc(n) + '</option>').join('') || '<option value="">Unit 1 (new)</option>';
    const n = $('#aUnit').value || 'Unit 1', made = cs.filter(c => !c.units.some(u => u.name === n)).map(c => c === lib.loose ? 'No class' : c.name);
    const note = $('#aUnitNote');
    note.hidden = !(cs.length > 1 && made.length && made.length < cs.length);
    if (!note.hidden) note.textContent = made.join(', ') + (made.length === 1 ? ' has' : ' have') + ' no unit called “' + n + '” yet, so one is made there.';
    const ok = $('#dlgBox [data-ok]'); ok.textContent = cs.length > 1 ? 'Add to ' + cs.length + ' classes' : 'Save'; ok.disabled = !cs.length;
  };
  fillUnits(start.u);
  // what else is due that week (src/gradeplan.js)
  $('#aDue').oninput = () => { $('#aDueSay').innerHTML = gpDueHint($('#aDue').value, f ? it.id : ''); };
  const ru = ruWire($('#dlgBox'), it);
  if (f) $('#aClass').onchange = () => fillUnits(null);
  else { $('#aClasses').onchange = () => fillUnits(null); $('#aUnit').onchange = () => fillUnits(null); }
  // the box can be shut before this runs
  setTimeout(() => $('#aName')?.focus(), 0);
  $('#dlgBox').onclick = async e => {
    if (e.target.closest('[data-cancel]')) return closeDlg();
    const tb = e.target.closest('[data-atype]');
    if (tb) { const on = tb.getAttribute('aria-pressed') !== 'true'; for (const x of document.querySelectorAll('[data-atype]')) x.setAttribute('aria-pressed', String(on && x === tb)); return; }
    if (e.target.closest('[data-del]')) { if (!await askDlg('Delete “' + it.name + '”?', { lg: 1, ok: 'Delete', danger: true })) return; const at = f.u.items.indexOf(it); f.u.items.splice(at, 1); saveLib(); closeDlg(); renderLib(); toastDo('Deleted “' + it.name + '”', 'Undo', () => { if (!holders().some(c => c.units.includes(f.u)) || f.u.items.includes(it)) return; f.u.items.splice(Math.min(at, f.u.items.length), 0, it); saveLib(); renderLib(); }); return; }
    if (e.target.closest('[data-ok]')) {
      const name = $('#aName').value.trim(); if (!name) { $('#aName').focus(); return; }
      const ty = document.querySelector('[data-atype][aria-pressed="true"]'), due = $('#aDue').value;
      // every copy in every class gets the same type and date
      const setKind = a => { if (ty) a.type = ty.dataset.atype; else delete a.type; if (due) a.due = due; else delete a.due; };
      if (!f) {
        const cs = ticked(); if (!cs.length) return;
        const un = $('#aUnit').value || 'Unit 1', group = cs.length > 1 ? uid() : undefined;
        cs.forEach((c, k) => {
          let to = c.units.find(u => u.name === un);
          if (!to) c.units.push(to = { id: uid(), name: un, items: [] });
          const a = k ? { id: uid(), name, classId: c.id } : Object.assign(it, { name, classId: c.id });
          if (group) a.group = group;
          setKind(a);
          to.items.push(a);
        });
        saveLib(); closeDlg(); renderLib();
        if (ru.got()) ruPut(it, ru.got());
        if (cs.length > 1) toast('Added to ' + cs.map(c => c === lib.loose ? 'No class' : c.name).join(', ').replace(/, ([^,]*)$/, ' and $1'));
        return;
      }
      const c = holderById($('#aClass').value), was = { name: it.name, type: it.type, due: it.due };
      let to = c.units.find(u => u.id === $('#aUnit').value);
      if (!to) c.units.push(to = { id: uid(), name: 'Unit 1', items: [] });
      it.name = name; it.classId = c.id;
      setKind(it); lkAlsoDo(it, was, false);
      if (f.u !== to) f.u.items.splice(f.u.items.indexOf(it), 1);
      if (f.u !== to) to.items.push(it);
      const got = ru.got(), also = !!$('#aAlso') && $('#aAlso').checked;
      saveLib(); closeDlg(); renderLib();
      if (got && ruPut(it, got) && also) { for (const t of lkTwins(it)) t.it.setup = lkCopy(it.setup); saveLib(); }
      // a type changed while grading: the score panel follows
      if (batch) { renderGrade(); renderList(); }
    }
  };
}
// The first rubric set up for an assignment added to several classes goes to the copies that have no rubric yet.
function shareRubric(a) {
  if (!a || !a.group || !a.setup) return;
  for (const c of holders()) for (const u of c.units) for (const x of u.items) if (x !== a && x.group === a.group && !x.setup) x.setup = JSON.parse(JSON.stringify(a.setup));
}
// Class lists: pasted from a spreadsheet, or a .csv / .txt file. A student ID column (numbers) and an email column are kept
// beside the name as the student's details (see people.js), and never become part of the name.
const EMAIL_RX = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
// was: the names already on this roster (scores and details are kept under them). A line that is one of them stays exactly as it is,
// and the same student written "Testwell, Aria" keeps the spelling the roster has. Anyone new is written "Aria Testwell", unless this
// roster is kept family name first.
function parseRosterRows(text, was) {
  const out = [], have = new Set(was || []), commas = [...have].some(n => /,/.test(n)), pick = (list, d) => list.find(n => have.has(n)) || d;
  const turn = n => { const m = n.match(/^([^,]+),\s*([^,]+)$/); if (!m || /^(jr|sr|i{2,3}|iv)\.?$/i.test(m[2])) return n; const a = m[1].trim(), b = m[2].trim(), c = a + ', ' + b, f = b + ' ' + a; return pick([n, c, a + ' ' + b, f], commas ? c : f); };
  let head = null, idAt = -1, wide = 0, notId = [];
  for (const line of text.split(/\r?\n/)) {
    if (have.has(line.trim())) { out.push({ name: line.trim(), id: '', email: '' }); continue; }
    const tab = /\t/.test(line), parts = line.split(tab ? /\t/ : /,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.trim().replace(/^"|"$/g, '').trim()), all = parts.filter(Boolean);
    const num = c => /^\d[\d\s-]*$/.test(c), cells = all.filter(c => !num(c) && !EMAIL_RX.test(c)), at = rx => parts.findIndex(c => rx.test(c));
    // a header row; names are read by their headings (first and last in columns of their own, whichever comes first), and so is the ID
    if (all.some(c => /^(e-?mail( address)?|student id|student number|id|(full |student )?name)$/i.test(c)) || (cells.length && /^((first|last|given|family)( name)?|surname|name|students?|student name)(\s*,\s*(first|last|given|family)( name)?)?$/i.test(cells[0]))) {
      const f = at(/^(first|given)( name)?$/i), l = at(/^((last|family)( name)?|surname)$/i), n = at(/^((full |student )?name|students?)$/i);
      head = f >= 0 && l >= 0 ? [f, l] : n >= 0 ? [n] : []; idAt = at(/^(student )?(id|number)$/i); wide = parts.length;
      notId = parts.map(c => /^(no\.?|nr\.?|#|row|order|grade|year|class|section|homeroom)$/i.test(c)); continue;
    }
    if (!cells.length) continue;
    // under headings, a number in another column ("No.", 1 to 30) isn't an ID
    const own = head && parts.length === wide, got = own && head.map(i => parts[i]).filter(Boolean), [a, b] = cells;
    const id = own && idAt >= 0 ? (num(parts[idAt]) ? parts[idAt] : '') : parts.find((c, i) => num(c) && !(own && notId[i])), email = all.find(c => EMAIL_RX.test(c));
    const name = got && got.length > 1 ? pick([got.join(' '), got[1] + ' ' + got[0]], got.join(' ')) : got && got.length ? turn(got[0])
      : have.has(a) || !b ? turn(a) : /,/.test(a) ? turn(a) : !tab && /^[^,"]+,\s+\S/.test(line.trim()) && !/\d/.test(b) ? turn(a + ', ' + b) : pick([a + ' ' + b, b + ' ' + a, a + ', ' + b, b + ', ' + a], a + ' ' + b);
    out.push({ name, id: id ? id.replace(/\s+/g, '') : '', email: email || '' });
  }
  return out;
}
const parseRoster = text => parseRosterRows(text).map(r => r.name);
// A class's page in the school's system (ManageBac, Google Classroom, Canvas…), so it opens in one click from the class and its Grades list.
function mbUrl(v) { v = String(v || '').trim(); if (/^[\w.-]+\.[a-z]{2,}\//i.test(v)) v = 'https://' + v; return /^https?:\/\/[^\s"<>]+$/i.test(v) ? v : ''; }
// Links are also remembered by class name in this browser, so the Planner shows the same link for "11 EL-2" as grading does for "11EL-2".
const MB_KEY = 'gs.mblinks', mbNorm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function mbMap() { try { return JSON.parse(localStorage.getItem(MB_KEY) || '{}') || {}; } catch { return {}; } }
function mbRemember(name, url) { try { const m = mbMap(), k = mbNorm(name); if (!k) return; if (url) m[k] = url; else delete m[k]; localStorage.setItem(MB_KEY, JSON.stringify(m)); } catch { } }
const mbOf = c => (c && (mbUrl(c.mb) || mbUrl(mbMap()[mbNorm(c.name)]))) || '';
const mbLink = (c, cls) => mbOf(c) ? '<a class="' + (cls || 'btn sm') + ' mb-go" href="' + esc(mbOf(c)) + '" target="_blank" rel="noopener" title="Open ' + esc(c.name) + (sysName() ? ' on ' + esc(sysName()) : '’s class page') + '">' + esc(sysLink()) + ' ↗</a>' : '';
// On the class itself: the link, or a button to add one. ✎ changes it.
async function askMb(ci) {
  const c = lib.classes[ci]; if (!c) return;
  const v = await askTextDlg('Paste the ' + (sysName() ? sysName() + ' page' : 'web address of the class page') + ' for ' + c.name + ' (leave empty to remove it)', mbOf(c), { lg: 1, ok: 'Save' });
  if (v == null) return;
  const u = mbUrl(v); if (v.trim() && !u) return toast('That doesn’t look like a web link');
  if (u) c.mb = u; else delete c.mb; mbRemember(c.name, u);
  saveLib(); if (batch) renderTopAtlas(); else renderLib();
}
function editClass(ci) {
  let upRows = [];
  const c = ci >= 0 ? lib.classes[ci] : { id: uid(), name: '', names: [], units: [] };
  openDlg('<div class="bh"><h2>' + (ci >= 0 ? 'Edit roster' : 'New roster') + '</h2></div><div class="bb">' +
    '<div class="field"><label for="cName">Class name</label><input type="text" id="cName" value="' + esc(c.name) + '" placeholder="e.g. Period 2 Biology"></div>' +
    '<div class="field"><label for="cMb">' + esc(sysLink()) + ' link <span class="muted" style="font-weight:400">(optional)</span></label><input type="url" id="cMb" value="' + esc(mbOf(c)) + '" placeholder="Paste this class’s ' + (sysName() ? esc(sysName()) + ' page address' : 'page address in your school’s system') + '"></div>' +
    '<div class="field"><label for="cNames">Students, one per line, in the order you want' + (sysName() ? ' (' + esc(sysName()) + ' order works well)' : '') + '</label><textarea class="big" id="cNames" placeholder="Paste from a spreadsheet' + (sysName() ? ' or ' + esc(sysName()) : '') + ', or upload a file. Student ID and email columns are kept as each student’s details.">' + esc(c.names.join('\n')) + '</textarea></div>' +
    '<button class="btn sm" data-up>Upload a list (.csv or .txt)…</button><input type="file" id="cFile" accept=".csv,.txt,text/csv,text/plain" hidden>' +
    '<p class="muted" style="font-size:13px">Kept in this browser.' + (ci < 0 ? ' <button class="link" data-gcopen>Coming from Google Classroom? Bring the class over…</button>' : '') + '</p></div>' +
    '<div class="bf">' + (ci >= 0 ? '<button class="btn" data-del style="margin-right:auto">Delete</button>' : '') + '<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-ok>Save</button></div>', true, 'lg');
  $('#cFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; const rows = parseRosterRows(await f.text(), c.names); $('#cNames').value = rows.map(r => r.name).join('\n'); upRows = rows; e.target.value = ''; };
  $('#dlgBox').onclick = async e => {
    if (e.target.closest('[data-up]')) return $('#cFile').click();
    if (e.target.closest('[data-cancel]')) return closeDlg();
    if (e.target.closest('[data-gcopen]')) return gcOpen();
    if (e.target.closest('[data-del]')) { if (!await askDlg('Delete the ' + c.name + ' class? Its assignments move to “No class”.', { lg: 1, ok: 'Delete', danger: true })) return; const moved = c.units.slice(), wasIds = moved.map(u => u.items.map(it => it.classId)); for (const u of c.units) { for (const it of u.items) it.classId = ''; lib.loose.units.push(u); } lib.classes.splice(ci, 1); saveLib(); closeDlg(); renderLib(); if (!batch && routeNow().v !== 'class') go(lib.loose.units.some(u => u.items.length) ? classHash(lib.loose) : '#/', true);
      // Undo puts the class back in its place, with its roster, gradebook and units; its assignments leave “No class” again.
      toastDo('Deleted the ' + c.name + ' class', 'Undo', () => { if (lib.classes.includes(c)) return; lib.loose.units = lib.loose.units.filter(u => !moved.includes(u)); moved.forEach((u, k) => u.items.forEach((it, j) => { it.classId = wasIds[k][j] != null ? wasIds[k][j] : c.id; })); lib.classes.splice(Math.min(ci, lib.classes.length), 0, c); saveLib(); renderLib(); if (window.railRender) railRender(); });
      return; }
    if (e.target.closest('[data-ok]')) {
      const name = $('#cName').value.trim(); if (!name) { $('#cName').focus(); return; }
      const mb = mbUrl($('#cMb').value); if ($('#cMb').value.trim() && !mb) { toast('That ' + sysLink() + ' link isn’t a web address'); $('#cMb').focus(); return; }
      c.name = name; const rows = parseRosterRows($('#cNames').value, c.names.concat(upRows.map(u => u.name))).map(r => ({ ...(upRows.find(u => u.name === r.name) || {}), ...r, id: r.id || (upRows.find(u => u.name === r.name) || {}).id || '', email: r.email || (upRows.find(u => u.name === r.name) || {}).email || '' })), was = c.names, wasInfo = c.info; c.names = rows.map(r => r.name); keepInfo(c, was, rows); keepAtt(c, was, wasInfo);
      if (mb) c.mb = mb; else delete c.mb; mbRemember(name, mb);
      if (ci < 0) { Object.assign(c, classNewWay()); lib.classes.push(c); }
      saveLib(); closeDlg(); renderLib();
      if (ci < 0 && !batch) go(classHash(c));
    }
  };
}
// Matching folder names to roster names: every word of one appears in the other, in any order ("Doe, Sam" = "Sam Doe").
const LETTER_PLAIN = { ø: 'o', đ: 'd', ð: 'd', ł: 'l', ħ: 'h', ı: 'i', ŧ: 't', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th' };
const nameFold = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[øđðłħıŧæœßþ]/g, c => LETTER_PLAIN[c]);
const nameWords = s => (nameFold(s).match(/[a-z0-9]+|[^\x00-\x7f\s,.()_-]+/g) || []);
// The closest fit goes first, so a name inside another ("Wei Chen", "Wei Chen Lin") can't take the other's folder. A fit by some of the words has to be the only one both ways.
function rosterMatch(names) {
  const used = new Set(), map = new Map(), left = () => [...new Set(names)].filter(n => !map.has(n));
  const studs = batch.students.map(st => ({ st, w: new Set(nameWords(st.key)) }));
  const give = (n, x) => { used.add(x.st); map.set(n, x.st); };
  // a spelling she linked, or the student's ID in the folder name, is a sure match, even over an empty roster spot of the same name
  const c = classOfNames(names);
  if (c && c.info) for (const x of studs) { if (used.has(x.st) || (x.st.gap && !x.st.files.length)) continue; const h = infoHits(c, x.st.key).filter(n => !map.has(n)); if (h.length === 1) give(h[0], x); }
  for (const n of left()) { const x = studs.find(x => !used.has(x.st) && x.st.key === n); if (x) give(n, x); }
  for (const n of left()) {
    const w = new Set(nameWords(n)), hits = studs.filter(x => !used.has(x.st) && x.w.size === w.size && [...w].every(t => x.w.has(t)));
    if (w.size && hits.length === 1) give(n, hits[0]);
  }
  // Canvas names a student's files by their name with the words run together, family name first ("doejane"): one word that is the roster name's words joined.
  for (const n of left()) {
    const w = nameWords(n); if (w.length < 2 || w.length > 5) continue;
    const forms = new Set([w.join(''), w.slice(1).concat(w[0]).join(''), [w[w.length - 1]].concat(w.slice(0, -1)).join('')]);
    const hits = studs.filter(x => !used.has(x.st) && x.w.size === 1 && forms.has([...x.w][0]));
    if (hits.length === 1) give(n, hits[0]);
  }
  const fits = (w, x) => w.every(t => x.w.has(t)) || (x.w.size >= 2 && [...x.w].every(t => w.includes(t)));
  const rest = left().map(n => ({ n, w: nameWords(n) })).filter(r => r.w.length);
  for (const { n, w } of rest) {
    const hits = studs.filter(x => !used.has(x.st) && fits(w, x));
    if (hits.length === 1 && rest.filter(r => fits(r.w, hits[0])).length === 1) give(n, hits[0]);
  }
  return map;
}
// Someone on the roster with no folder. s: their saved record, if there is one.
const gapStudent = (key, s) => ({ key, files: [], grade: { rubric: [], points: '', comment: '', ...(s && s.g) }, layout: null, inc: (s && s.inc) || {}, gap: true });
// The order the student list, and so the Grade sheet, is really in.
function listOrder() {
  const c = batchClass();
  if (!c || !c.names.length) return 'folder order';
  return rosterMatch(c.names).size < batch.students.length ? 'roster order, then anyone not on it' : 'roster order';
}
// Students always go in the order of the class roster: matched names first, in roster order, then anyone the roster
// doesn't name, in folder order. With no class picked, the class whose roster names most of the folders is used.
function rosterSort() {
  if (!batch) return;
  let c = batchClass();
  if (!c && batch.classId !== '') {
    let best = null, bn = 0;
    for (const k of lib.classes) if (k.names.length) { const n = rosterMatch(k.names).size; if (n > bn) { bn = n; best = k; } }
    if (best && bn >= Math.max(2, batch.students.length / 2)) { c = best; batch.classId = best.id; }
  }
  // Everyone on the roster is in the list, even with nothing turned in yet; their paper can be added from their name.
  // A roster place-holder goes away if the roster changes, unless it has a file, score, comment or status: then it stays in the list, as not on the roster.
  batch.students = batch.students.filter(st => !(st.gap && !st.files.length && !gradeHasWork(st.grade) && !(c && c.names.includes(st.key))));
  if (c && c.names.length) {
    let have = rosterMatch(c.names);
    // an empty spot another folder now fills
    const spare = batch.students.filter(st => st.gap && !st.files.length && !gradeHasWork(st.grade) && have.has(st.key) && have.get(st.key) !== st);
    if (spare.length) { batch.students = batch.students.filter(st => !spare.includes(st)); have = rosterMatch(c.names); }
    const saved = newestWork(store.get(batch.id, null), batch.keptWork);
    for (const nm of c.names) if (!have.has(nm)) {
      const s = saved && saved.s && saved.s[nm];
      batch.students.push(gapStudent(nm, s));
    }
  }
  const byFolder = [...batch.students].sort((a, b) => natural(a.key, b.key));
  if (!c || !c.names.length) { batch.students = byFolder; return; }
  batch.students = byFolder;
  const m = rosterMatch(c.names), used = new Set(c.names.filter(n => m.has(n)).map(n => m.get(n)));
  batch.students = [...used].concat(byFolder.filter(st => !used.has(st)));
}
function setBatchName() { $('#batchName').innerHTML = '<span data-raw>' + esc(batch.name) + '</span> · ' + people(batch.students.length, 'student'); railRender(); }
function batchClass() { const id = batch && (batch.classId != null ? batch.classId : batch.assignment && batch.assignment.classId); return id ? classById(id) : null; }
function renderClassSel() {
  const sel = $('#classSel'), c = batchClass();
  sel.hidden = !lib.classes.length;
  sel.innerHTML = '<option value="">No roster</option>' + lib.classes.map(k => '<option value="' + k.id + '"' + (c && c.id === k.id ? ' selected' : '') + '>' + esc(k.name) + '</option>').join('');
}
$('#classSel').onchange = e => {
  batch.classId = e.target.value;
  const a = batch.assignment, f = a && findItem(a.id);
  // the assignment card moves to that class, into a unit of the same name
  if (f && f.c.id !== batch.classId) {
    const to = holderById(batch.classId);
    let u = to.units.find(x => x.name === f.u.name); if (!u) to.units.push(u = { id: uid(), name: f.u.name, items: [] });
    f.u.items.splice(f.u.items.indexOf(a), 1); u.items.push(a); a.classId = batch.classId; saveLib();
  } else if (a) { a.classId = batch.classId; saveLib(); }
  const st = batch.students[cur]; rosterSort(); cur = Math.max(0, batch.students.indexOf(st));
  setBatchName(); renderList(); renderTopAtlas(); openStudent(cur); saveSoon();
};

