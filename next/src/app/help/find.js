// Every Help answer in the command bar (src/help.js helpFindRows): loaded the first time the bar opens, each row opening its answer.
// And the settings people look for by name (the feature list's row 6: take-home, bring in, new year, archived year, remove, where
// saved, go back, updates, text size, full screen, language, Word papers, mark colours, name covers, tablet), each opening its group.
// And, read again each time the bar opens (src/shell.js findRows): every assignment and class page, the common jobs (rows 3 and 5),
// every student, and every keyboard shortcut that can run now, so a marking tool or paper action is found by its name (row 4). The students of
// the open assignment are the marking screen's own commands (screens/mark.jsx).
import { addCommand, loadWhenOpened } from '../../services/commands.js';
import { t } from '../../i18n/t.js';
import { go, PARTS, current } from '../router.js';
import { TOPICS } from './topics.js';
import { loadPlan } from '../../planning/plan.js';
import { toast } from '../../ui/index.js';
import { currentLook, saveLook } from '../../services/theme.js';
import { assistant, KNOWN } from '../../services/assistant.js';
import { json } from '../../shared/ls.js';

// The light look she had before the dark one (kept in this browser), else the usual one.
const lightLook = () => { try { const v = localStorage.getItem('gsn.lightLook'); if (v && v !== 'midnight') return v; } catch { } return 'graphite'; };
import './lines.js';
import '../saving/lines.js';
import '../screens/prefs-lines.js';
import '../mark/setup-lines.js';
import '../class/lines.js';

// Settings by name: [group, its title, the lines with more words it is found by]. The words a teacher types are seldom the title's
// ("bigger text", "sign out"), so each row also answers to the Help answer's words on the same subject.
const SETTINGS = [
  ['classes', 'settings.classes'], ['classes', 'class.sc_h', 'help.add_class_w'], ['classes', 'prefs.su_h', 'help.my_setup_w'], ['classes', 'setup.sg_att_h', 'help.attendance_w'], ['classes', 'setup.sg_mail_h'], ['classes', 'prefs.sys_h'], ['classes', 'setup.sg_unit_h'],
  ['grading', 'settings.grading'], ['grading', 'setup.sg_way_h', 'help.grading_way_w'], ['grading', 'class.st_terms_h', 'help.terms_w', 'help.types_w'], ['grading', 'class.st_bank_h', 'help.grading_way_w', 'help.rubric_setup_w'], ['grading', 'prefs.goal_h', 'help.learning_goals_w'],
  ['grading', 'prefs.prog_h'], ['grading', 'prefs.dp_h'],
  ['display', 'settings.display'], ['display', 'prefs.size_h', 'help.font_w'], ['display', 'prefs.full_h', 'help.full_screen_w'], ['display', 'settings.language', 'help.language_w'], ['display', 'prefs.phone_h'],
  ['marking', 'settings.marking'], ['marking', 'setup.sg_inks_h', 'help.mark_colors_w'], ['marking', 'setup.sg_names_h', 'help.names_w'], ['marking', 'setup.sg_disp_h', 'help.font_w'], ['marking', 'setup.sg_cb_h', 'help.comment_w'], ['marking', 'setup.sg_mk_h'],
  ['marking', 'prefs.tch_h', 'help.tablet_w'], ['marking', 'prefs.word_h', 'help.word_files_w'], ['marking', 'prefs.back_h', 'help.return_w'],
  ['focus', 'settings.focus', 'help.focus_w'], ['ai', 'settings.ai', 'help.ai_beside_w'],
  ['saving', 'settings.saving', 'help.sync_w'], ['saving', 'prefs.sv_sign_in', 'help.sync_w'], ['saving', 'prefs.sv_sync_now', 'help.sync_w'], ['saving', 'prefs.ph_use', 'help.sync_w'], ['saving', 'saving.take', 'help.other_computer_w'], ['saving', 'saving.bring', 'help.other_computer_w'],
  ['saving', 'saving.y_start', 'help.new_year_w'], ['saving', 'saving.y_open', 'help.new_year_w'], ['saving', 'saving.rm', 'help.remove_w'], ['saving', 'saving.where_h', 'help.where_saved_w'], ['saving', 'saving.hist_h', 'help.go_back_w'], ['saving', 'saving.safe_h'],
  ['about', 'settings.about'], ['about', 'update.title', 'help.updates_w', 'help.offline_w'], ['about', 'update.opens_previous', 'help.updates_w'],
];
// A setting picked in Find opens its page with its own card in view, ready for the keyboard. The page's parts arrive one by one, so
// it is looked for a few times, and left alone once she does something herself.
function openSetting(g, title) {
  go('settings', g);
  let mine = true; const until = Date.now() + 4000, off = () => { mine = false; }, evs = ['pointerdown', 'keydown', 'wheel'];
  evs.forEach(e => addEventListener(e, off, { once: true, capture: true }));
  const done = () => evs.forEach(e => removeEventListener(e, off, { capture: true }));
  const look = () => {
    const at = current();
    if (!mine || Date.now() > until || (at.chunk === 'settings' && at.params.group && at.params.group !== g)) return done();
    const h = at.chunk === 'settings' && [...document.querySelectorAll('.setbody h2, .setbody h3')].find(x => x.textContent.trim() === title);
    if (!h) return void setTimeout(look, 80);
    done(); (h.closest('.card') || h).scrollIntoView({ block: 'start' }); h.tabIndex = -1; h.focus({ preventScroll: true });
  };
  setTimeout(look, 80);
}
export function addHelpCommands(keys) {
  addFindRows(keys);
  for (const x of TOPICS) addCommand({ id: 'help-' + x.id, label: () => t(x.q), also: x.w ? t(x.w) : '', group: t('help.cmd_group'), icon: 'help', run: () => go('help', x.id) });
  for (const [g, line, ...words] of SETTINGS) addCommand({ id: 'set-' + line, label: () => t(line), also: [t('nav.settings'), ...words.map(w => t(w))].join(' '), group: t('nav.settings'), icon: 'settings', run: () => openSetting(g, t(line)) });
}

let mine = [], latestRefresh = 0;
// [id, line, icon, address, group]: the time tracker and the shortcut list (the main screens are the shell's own), the calendar's views, the timetable and Library's tabs
const NAV = [['time', 'nav.time', 'clock'], ['keys', 'keys.title', 'keyboard', 'help/keys'],
  ['cal-class', 'plan.by_class', 'cal', 'calendar/class', 'nav.calendar'], ['cal-time', 'plan.by_time', 'week', 'calendar/time', 'nav.calendar'], ['cal-month', 'plan.month', 'cal', 'calendar/month', 'nav.calendar'],
  ['timetable', 'settings.timetable', 'cal', 'settings/timetable', 'nav.settings'], ['lib-activities', 'plan.lib_activities', 'spark', 'library', 'nav.library'], ['lib-past', 'plan.lib_past', 'slides', 'library/past', 'nav.library'],
  ['lib-units', 'plan.lib_units', 'cal', 'library/units', 'nav.library'], ['lib-rubrics', 'plan.lib_rubrics', 'grades', 'library/rubrics', 'nav.library']];
const JOBS = [['help.cmd_open_work', 'upload', 'files'], ['help.cmd_open_folder', 'folder', 'folder'], ['help.cmd_split', 'image', 'scan'], ['help.cmd_match', 'people', 'match'], ['help.cmd_new_asg', 'plus', 'asg'], ['help.cmd_add_class', 'plus', 'new'], ['help.cmd_gc', 'school', 'new']];
// Open student work, Open a folder of papers, Split a scan (src/shell.js: press('#pickFiles'), '#pickFolder', '#pickScan'): Home's
// Bring in papers picker of that kind, with no assignment. Pressed in the same turn as Find's press when Home is open; else once Home
// has drawn it, while the browser still counts the press (a picker needs one).
const homePick = k => {
  const sel = '[data-hbring-in="' + k + '"]', at = Date.now(), now = () => { const i = document.querySelector(sel); if (i) { i.value = ''; i.click(); } return !!i; };
  if (current().chunk === 'home' && now()) return;
  go('home');
  const again = () => { if (!now() && Date.now() - at < 4000) setTimeout(again, 50); };
  again();
};
// each class's pages, and the ones inside them (the current app's class tools: attendance, seating, charts, goals, report comments, missing work)
const PAGES = [['work', 'help.cmd_p_work'], ['people', 'help.cmd_p_people'], ['grades', 'help.cmd_p_grades'], ['todo', 'help.cmd_p_todo'], ['course'],
  ['people/attendance', 'help.cmd_p_att'], ['people/seating', 'help.cmd_p_seat'], ['grades/charts', 'help.cmd_p_charts'], ['grades/goals', 'help.cmd_p_goals'],
  ['grades/reports', 'help.cmd_p_reports'], ['todo/missing', 'help.cmd_p_missing']];
// Settings' rest, ready before a row needs it: a window opened after waiting for a file is stopped by the browser.
let more = null;
async function findRows() {
  const refreshId = ++latestRefresh;
  const [rows, kept, names, S, allCls, pl] = await Promise.all([
    PARTS.asgRows().then(m => m.assignmentRows()), PARTS.asgRows().then(m => m.keptRows()).catch(() => []), PARTS.asgRows().then(m => m.studentRows()), import('../sample.js'),
    import('../../crossings.js').then(m => m.classesForHome()).catch(() => []), loadPlan().catch(() => null),
  ]);
  if (!more) PARTS.setmore().then(m => { more = m; }, e => console.error(e));
  if (refreshId !== latestRefresh) return;
  // Keep the current commands selectable until their replacements are ready: nothing below waits, so the old rows go and the new ones come together.
  const firstCls = allCls.filter(c => !c.loose);
  mine.forEach(f => f()); mine = [];
  const add = c => mine.push(addCommand(c));
  for (const r of rows) add({ id: 'asg-' + r.id, label: r.name || t('help.cmd_asg'), also: (r.cls || t('help.cmd_no_class')) + ' ' + r.unit, tags: [r.left && t('help.cmd_left_w'), r.back && t('help.cmd_back_w')].filter(Boolean).join(' '), group: t('help.cmd_asg'), icon: 'grades', run: () => go('mark', r.id) });
  for (const r of kept) add({ id: 'kept-' + r.id, label: r.name || t('help.cmd_a_download'), also: t('help.cmd_kept'), group: t('help.cmd_asg'), icon: 'grades', run: () => go('mark', r.id) });
  // Never over a marking screen: it has its own students, and may have their names hidden.
  for (const r of names) add({ id: 'st-' + r.clsId + '-' + r.n, label: r.name, also: r.cls, group: t('class.students'), icon: 'people', ask: true, when: () => current().chunk !== 'mark', run: () => go('class', r.clsId, 'people', String(r.n)) });
  // the time tracker, the shortcut list, the calendar's views, Library's tabs, every lesson (newest day first) and every class
  for (const [id, line, icon, ...to] of NAV) add({ id: 'go-' + id, label: () => t(line), also: to[1] ? t(to[1]) : '', group: t(to[1] || 'cmd.group_go'), icon, run: () => go(...(to[0] || id).split('/')) });
  const cls = id => (((pl && pl.setup && pl.setup.classes) || []).find(c => c.id === id) || {}).name || '';
  for (const l of (pl && pl.lessons) || []) {
    const s = [...(l.slots || [])].sort((a, b) => b.date.localeCompare(a.date))[0];
    add({ id: 'lesson-' + l.id, label: l.title || t('plan.untitled'), also: (s ? cls(s.classId) + ' ' + s.date : '') + ' ' + t('plan.lessons'), group: t('plan.lessons'), icon: 'slides', run: () => go('lesson', l.id) });
  }
  for (const c of allCls) add({ id: 'class-' + (c.id || '-'), label: c.loose ? t('nav.no_class') : c.name, also: t('nav.classes'), group: t('nav.classes'), icon: 'people', run: () => go('class', c.id || '-') });
  for (const c of firstCls) for (const [k, line] of PAGES) add({ id: 'cp-' + c.id + '-' + k.replace('/', '-'), label: line ? t(line, { name: c.name }) : c.name + ': ' + t('plan.course_line'), group: t('help.cmd_pages'), icon: 'people', run: () => go('class', c.id, ...k.split('/')) });
  for (const [k, icon, to] of JOBS) add({ id: 'job-' + k, label: t(k), group: t('cmd.group_do'), icon, run: () => (to === 'new' ? go('class', 'new') : ['files', 'folder', 'scan'].includes(to) ? homePick(to) : go('class', to === 'asg' && /^class\//.test(current().pattern || '') && current().params.id !== 'new' ? current().params.id : firstCls[0] ? firstCls[0].id : '-', 'work', to === 'asg' ? 'new' : to === 'match' ? 'match' : null)) });
  add(S.sampleOn() ? { id: 'job-sample', label: t('help.cmd_leave_sample'), group: t('cmd.group_do'), icon: 'x', run: S.leaveSample } : { id: 'job-sample', label: t('help.cmd_sample'), group: t('cmd.group_do'), icon: 'spark', run: () => S.enterSample() });
  // Go to: To do by week and the strong examples; a dark or a light look in one press; a screenshot from any screen; her assistant beside the app
  add({ id: 'go-todo-week', label: t('help.cmd_todo_week'), also: t('nav.todo'), group: t('cmd.group_go'), icon: 'week', run: () => go('todo', 'week') });
  add({ id: 'go-examples', label: t('help.cmd_examples'), also: t('nav.library'), group: t('cmd.group_go'), icon: 'image', run: () => go('library', 'examples') });
  const dark = currentLook() === 'midnight';
  add({ id: 'look-dark', label: t(dark ? 'help.cmd_light' : 'help.cmd_dark'), also: t('look.title'), group: t('nav.settings'), icon: dark ? 'sun' : 'moon', run: () => { if (!dark) try { localStorage.setItem('gsn.lightLook', currentLook()); } catch { } if (!saveLook(dark ? lightLook() : 'midnight')) toast(t('look.not_kept')); } });
  if (current().chunk !== 'mark') add({ id: 'snip', label: t('help.cmd_snip'), also: t('help.cmd_snip_also'), group: t('cmd.group_do'), icon: 'crop', run: () => PARTS.snip().then(m => m.startSnip({ toast })).catch(e => console.error(e)) });
  const ai = assistant();
  // the others she switches to (Settings > Working with AI), each made the one in use and opened, as the sidebar's list does (src/beside.js)
  if (ai.link) { const w = json('gs.words') || {}, off = Array.isArray(w.off) ? w.off : [];
    for (const n of new Set(KNOWN.map(x => x[0]).concat(Object.keys(w.urls || {})))) if (n !== ai.name && !off.includes(n)) add({ id: 'ai-to-' + n, label: () => t('help.cmd_switch_ai', { name: n }), group: t('cmd.group_do'), icon: 'assist',
      run: () => PARTS.setmore().then(m => m.switchAi(n).then(() => { const a = assistant(); if (a.link) m.openBeside(a.link, a.tab); })).catch(e => console.error(e)) }); }
  if (ai.link) add({ id: 'ai-beside', label: ai.name ? t('help.cmd_beside', { name: ai.name }) : t('help.cmd_beside_generic'), group: t('cmd.group_do'), icon: 'assist', run: () => (more ? more.openBeside(ai.link, ai.tab) : window.open(ai.link, '_blank', 'noopener')) });
  for (const s of keyList()) if (!s.hidden && !/^(command-bar|fold|undo|redo|mark-(next|prev|score|nudge.*))$/.test(s.id)) add({ id: 'key-' + s.id, label: t(s.label), also: s.group ? t(s.group) : '', group: t('cmd.group_do'), icon: 'keyboard', keys: s.keys[0], when: s.when, run: () => s.run({ shiftKey: false, preventDefault() {} }) });
}
const refresh = () => findRows().catch(e => console.error(e));
// keys: every shortcut as registered (services/shortcuts.js), handed in by the shell
let keyList = () => [];
export function addFindRows(keys) { if (keys) keyList = keys; refresh(); loadWhenOpened(refresh, true); }
