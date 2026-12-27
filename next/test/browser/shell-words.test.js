// Finding things by the words a teacher uses, To do agreeing with the sidebar, Settings and Help naming the same places, and a class
// that isn't on the timetable yet. Made-up classes, students and work only (test/helpers/steady.js). npm run next:browser.
const { test, before, after } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs');
const { launch } = require('../../../test/helpers/chrome.js');
const { plant } = require('../../../test/helpers/app.js');
const { gradingSeed, PLAN_SETUP, STEADY } = require('../../../test/helpers/steady.js');

const onDisk = require('./site-path');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp' };
let slow = null;   // words of the files to send late
function serveSite() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<!doctype html><title>blank</title>'); }
    if (p === '/next/') p = '/next/index.html';
    const ok = /^\/next\/(index\.html|sw\.js|version\.json|dist\/[\w-]+\.(js|css|woff2|webp))$/.test(p) || onDisk.extra(p), f = onDisk(p);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const body = fs.readFileSync(f), send = () => { res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body); };
    if (slow && f.endsWith('.js') && slow.test(body.toString('utf8'))) setTimeout(send, 1500); else send();
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { srv.unref(); r({ url: 'http://localhost:' + srv.address().port + '/', close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }) }); }));
}
let browser, srv;
before(async () => { srv = await serveSite(); browser = await launch(); });
after(async () => { await browser.close(); await srv.close(); });

const kv = setup => ({ version: 1, stores: { lessons: [], kv: setup ? [['setup', setup]] : [] } });
const copy = x => JSON.parse(JSON.stringify(x));
// The made-up work with one set part marked (2 of its 6 papers left), kept in this browser, and one more handed back.
function seedOf({ setup = PLAN_SETUP, look, lang } = {}) {
  const s = gradingSeed(), m = s.idb['grading-studio-keep'].stores.meta, w = JSON.parse(s.ls['gs.b.n2']), names = Object.keys(w.s);
  for (const n of names.slice(4)) delete w.s[n];
  s.ls['gs.b.n2'] = JSON.stringify(w);
  for (const [id, r] of m) { r.papers = r.n; if (id === 'gs.b.n2') r.scored = 4; else r.sent = r.n; }
  s.idb['gs-lessons'] = kv(setup);
  if (look) s.ls['gs.look'] = JSON.stringify(look); if (lang) s.ls['gs.lang'] = JSON.stringify(lang);
  return s;
}
async function open(hash, sel, opt = {}) {
  const errors = [], ctx = await browser.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.emulateTimezone('UTC'); await p.evaluateOnNewDocument(STEADY); await p.setViewport({ width: opt.w || 1440, height: opt.h || 900 });
  await p.goto(srv.url + 'blank'); await plant(p, opt.seed || seedOf(opt)); if (opt.also) await p.evaluate(opt.also);
  await p.goto(srv.url + 'next/#/' + hash); await p.waitForSelector(sel, { timeout: 60000 });
  return { p, errors, done: async () => { assert.deepEqual(errors, []); await ctx.close(); } };
}
const shows = (p, words, sel = 'main') => p.waitForFunction((w, s) => [...document.querySelectorAll(s)].some(e => e.textContent.includes(w)), { timeout: 20000 }, words, sel);
const lists = async p => { if (!await p.$('dialog.cmd[open]')) { await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await p.waitForSelector('dialog.cmd[open] input'); } };
// What Find lists for some words: [heading, row], the lesson search left out (it is offered whatever is typed).
async function found(p, q) {
  await p.$eval('dialog.cmd[open] input', (e, q) => { e.value = q; e.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  await p.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r, 30))));
  return p.evaluate(() => { let g = ''; const out = []; for (const li of document.querySelectorAll('dialog.cmd ul.res > li')) { if (li.classList.contains('gh')) g = li.textContent; else out.push([g, li.querySelector('.ri + span').textContent]); } return out; }).then(l => l.filter(r => !/[“„«「‘"]\s?/.test(r[1].slice(0, r[1].indexOf(q)).slice(-2))));
}
// Every row is in once the assignments and the students are (they are read as the box opens).
const full = p => p.waitForFunction(() => { const i = document.querySelector('dialog.cmd[open] input'); if (!i) return false; i.value = 'Bram Sample'; i.dispatchEvent(new Event('input', { bubbles: true })); return [...document.querySelectorAll('dialog.cmd ul.res .row')].some(e => e.textContent.trim() === 'Bram Sample'); }, { timeout: 20000, polling: 100 });

/* ---------- To do ---------- */
test('a set with some papers marked is on the To do list and in the week, as the sidebar counts it, and goes when Papers to mark is off', async () => {
  const { p, done } = await open('todo', '[data-td-list]');
  await shows(p, 'Finish marking Poetry analysis');
  const row = await p.$$eval('[data-td-row]', l => l.map(e => e.textContent).find(x => x.includes('Finish marking Poetry analysis')));
  assert.match(row, /2 of 6 left/); assert.match(row, /Continue/);
  const due = () => p.$$eval('[data-td-group="late"] [data-td-row], [data-td-group="now"] [data-td-row]', l => l.length);
  const side = () => p.evaluate(() => +([...document.querySelectorAll('[data-shell-nav] a')].find(a => /#\/todo$/.test(a.hash)).textContent.match(/\d+/) || [0])[0]);
  await p.waitForFunction(() => /\d/.test([...document.querySelectorAll('[data-shell-nav] a')].find(a => /#\/todo$/.test(a.hash)).textContent));
  const n = await side(); assert.ok(n > 0); assert.equal(await due(), n, 'the list has as many as the sidebar counts');
  await p.evaluate(() => { location.hash = '#/todo/week'; }); await p.waitForSelector('[data-td-week]');
  await shows(p, 'Finish marking Poetry analysis', '[data-td-week]');
  const off = await open('todo', '[data-shell-nav]', { also: () => { const l = JSON.parse(localStorage['gs.lib']); l.todo = { off: { mark: 1 } }; localStorage['gs.lib'] = JSON.stringify(l); } });
  await off.p.waitForSelector('[data-td-list], [data-td-none]'); await new Promise(r => setTimeout(r, 600));
  assert.ok(!(await off.p.$$eval('[data-td-row]', l => l.map(e => e.textContent).join())).includes('Poetry analysis'));
  await off.done(); await done();
});

/* ---------- Find ---------- */
// What each everyday phrase has to bring up: part of a row's own words.
const SAYS = {
  'grading scale': 'How you usually grade', 'change grading scale': 'How you usually grade', 'grade scale': 'How you usually grade', 'letter grades': 'How you usually grade', percent: 'How you usually grade',
  'sign in': 'Sign in with Google', 'google drive': 'Saving and sync', sync: 'Saving and sync', 'sync phone': 'Use on your phone', backup: 'Where your work is saved', 'back up': 'Saving and sync', 'settings backup': 'Saving and sync', logout: 'Saving and sync', 'sign out': 'Saving and sync',
  export: 'How do I hand marked papers back?', 'export grades': 'How do I get scores into my school', gradebook: 'Where is the gradebook?', 'final grade': 'Where is the gradebook?', 'return papers': 'Handing back', 'returned papers': 'Handing back', 'give back': 'Narrative essay',
  upload: 'How do I open a set of papers?', import: 'How do I open a set of papers?', 'add student': 'How do I add a class and its roster?', 'class list': 'Classes and rosters', roster: 'Classes and rosters', 'delete class': 'Classes and rosters', 'rename class': 'Classes and rosters',
  rubric: 'How do I score with a rubric?', 'dark mode': 'Dark mode', theme: 'Change the theme', 'font size': 'App text size', 'bigger text': 'App text size', timetable: 'Timetable', schedule: 'How do I set up my timetable?', 'bell schedule': 'Where can I keep my school', 'late penalty': 'A student handed in late', 'late work': 'A student handed in late',
  comments: 'Saved comments', 'comment bank': 'Saved comments', print: 'Can I print a page about a student', pdf: 'Word papers', undo: 'Go back in time', 'hide names': 'Name covers', anonymous: 'Name covers', language: 'Language', shortcuts: 'Keyboard shortcuts', stickers: 'What are the marking tools?', highlighter: 'What are the marking tools?', 'pen color': 'Mark colors',
  quiz: 'How do I mark a paper quiz quickly?', attendance: 'Attendance', 'seating chart': 'Can I make a seating chart', 'parent email': 'How do I remind students', email: 'Email opens in', mail: 'Email opens in', timer: 'Focus timer', missing: 'missing work', folder: 'Open a folder of papers',
  'old version': 'Previous version', 'previous version': 'Previous version', classic: 'Previous version', ManageBac: 'How do I get scores into my school', weights: 'Terms and weights', categories: 'Terms and weights', holiday: 'How do I set up my timetable?', 'term dates': 'Terms and weights', semester: 'Terms and weights', archive: 'Open an archived year',
  privacy: 'Does student work leave my computer?', notifications: 'Focus and goals', reset: 'Start a new school year', unmarked: 'Poetry analysis', 'finish marking': 'Poetry analysis', absent: 'Attendance', spreadsheet: 'Where is the gradebook?', csv: 'Can I bring in scores from my old gradebook?', download: 'How do I open a set of papers?',
  phone: 'Phone layout', ipad: 'Tablet and pencil', pencil: 'Tablet and pencil', 'apple pencil': 'Tablet and pencil', 'extra credit': 'How do I give extra credit?', average: 'Places in an average', zoom: 'How do I zoom or turn a page?',
};
test('Find: every everyday phrase a teacher tried brings up the setting, answer or assignment it means', async () => {
  const { p, done } = await open('home', '[data-shell-nav]');
  await lists(p); await full(p);
  const bad = [];
  for (const [q, want] of Object.entries(SAYS)) { const r = await found(p, q); if (!r.some(x => x[1].includes(want))) bad.push(q + ' -> ' + want + ' (got ' + r.map(x => x[1]).join(' | ') + ')'); }
  assert.deepEqual(bad, []);
  // "sign" inside "assignment" is no reason to be first
  assert.equal((await found(p, 'sign in'))[0][1], 'Sign in with Google');
  await done();
});
test('Find: words that no one row has all of bring the closest ones, under their own heading; nothing like it says so', async () => {
  const { p, done } = await open('home', '[data-shell-nav]');
  await lists(p); await full(p);
  const r = await found(p, 'how do i change the grading scale');
  assert.ok(r.length > 0 && r.length <= 8); assert.ok(r.every(x => x[0] === 'Closest matches')); assert.ok(r.some(x => x[1] === 'How you usually grade'));
  assert.deepEqual(await found(p, 'xyzzyx'), []);
  await done();
});
// The same everyday words as a teacher would type them in each language, and the group of Settings (or the line) that has to come up.
const WORDS = {
  'zh-Hant': { '更改評分標準': 'setup.sg_way_h', '登入': 'prefs.sv_sign_in', '登出': 'settings.saving', '同步手機': 'settings.saving', '備份': 'saving.where_h', '匿名': 'setup.sg_names_h', '隱藏姓名': 'setup.sg_names_h', '字型大小': 'prefs.size_h', '舊版': 'update.opens_previous', '上一版': 'update.opens_previous', '刪除班級': 'class.sc_h', '學期日期': 'class.st_terms_h', '筆的顏色': 'setup.sg_inks_h', '通知': 'settings.focus', '貼紙': 'help.tools_q', '匯出成績': 'help.copy_grades_q', '遲交扣分': 'help.late_work_q', '期末成績': 'help.gradebook_q', '未批改': 'Poetry analysis', '已發還': 'Narrative essay' },
  'zh-Hans': { '更改评分标准': 'setup.sg_way_h', '登录': 'prefs.sv_sign_in', '退出登录': 'settings.saving', '同步手机': 'settings.saving', '备份': 'saving.where_h', '匿名': 'setup.sg_names_h', '字体大小': 'prefs.size_h', '旧版': 'update.opens_previous', '删除班级': 'class.sc_h', '学期日期': 'class.st_terms_h', '笔的颜色': 'setup.sg_inks_h', '通知': 'settings.focus', '贴纸': 'help.tools_q', '导出成绩': 'help.copy_grades_q', '迟交扣分': 'help.late_work_q', '期末成绩': 'help.gradebook_q', '未批改': 'Poetry analysis', '已发回': 'Narrative essay' },
  es: { 'escala de calificación': 'setup.sg_way_h', 'iniciar sesion': 'prefs.sv_sign_in', 'cerrar sesión': 'settings.saving', 'sincronizar teléfono': 'settings.saving', 'anónimo': 'setup.sg_names_h', 'ocultar nombres': 'setup.sg_names_h', 'tamaño de letra': 'prefs.size_h', 'versión anterior': 'update.opens_previous', 'eliminar clase': 'class.sc_h', 'fechas': 'class.st_terms_h', 'color del bolígrafo': 'setup.sg_inks_h', notificaciones: 'settings.focus', privacidad: 'help.privacy_q', pegatinas: 'help.tools_q', 'nota final': 'help.gradebook_q', 'sin corregir': 'Poetry analysis', devueltos: 'Narrative essay' },
  fr: { 'échelle de notation': 'setup.sg_way_h', 'se connecter': 'prefs.sv_sign_in', 'déconnexion': 'settings.saving', 'synchroniser téléphone': 'settings.saving', anonyme: 'setup.sg_names_h', 'masquer les noms': 'setup.sg_names_h', 'taille de police': 'prefs.size_h', 'version précédente': 'update.opens_previous', 'supprimer classe': 'class.sc_h', 'dates périodes': 'class.st_terms_h', 'couleur du stylo': 'setup.sg_inks_h', notifications: 'settings.focus', 'vie privée': 'help.privacy_q', autocollants: 'help.tools_q', 'note finale': 'help.gradebook_q', 'non corrigées': 'Poetry analysis', 'copies rendues': 'Narrative essay' },
  de: { notenskala: 'setup.sg_way_h', anmelden: 'prefs.sv_sign_in', abmelden: 'settings.saving', 'handy synchronisieren': 'settings.saving', anonym: 'setup.sg_names_h', 'namen verbergen': 'setup.sg_names_h', 'schriftgröße': 'prefs.size_h', 'alte version': 'update.opens_previous', 'klasse löschen': 'class.sc_h', endnote: 'help.gradebook_q', stiftfarbe: 'setup.sg_inks_h', benachrichtigungen: 'settings.focus', 'privatsphäre': 'help.privacy_q', sticker: 'help.tools_q', unkorrigiert: 'Poetry analysis', 'zurückgegeben': 'Narrative essay' },
  'pt-BR': { 'escala de notas': 'setup.sg_way_h', login: 'prefs.sv_sign_in', logout: 'settings.saving', 'sincronizar celular': 'settings.saving', 'anônimo': 'setup.sg_names_h', 'ocultar nomes': 'setup.sg_names_h', 'tamanho da fonte': 'prefs.size_h', 'versão anterior': 'update.opens_previous', 'excluir turma': 'class.sc_h', 'cor da caneta': 'setup.sg_inks_h', 'notificações': 'settings.focus', privacidade: 'help.privacy_q', adesivos: 'help.tools_q', 'nota final': 'help.gradebook_q', 'sem corrigir': 'Poetry analysis', devolvidos: 'Narrative essay' },
  ja: { '評価基準を変更': 'setup.sg_way_h', 'ログイン': 'prefs.sv_sign_in', 'ログアウト': 'settings.saving', 'スマホを同期': 'settings.saving', '匿名': 'setup.sg_names_h', '名前を隠す': 'setup.sg_names_h', '文字の大きさ': 'prefs.size_h', '以前のバージョン': 'update.opens_previous', 'クラスを削除': 'class.sc_h', '学期の日付': 'class.st_terms_h', 'ペンの色': 'setup.sg_inks_h', '通知': 'settings.focus', 'プライバシー': 'help.privacy_q', 'ステッカー': 'help.tools_q', '最終成績': 'help.gradebook_q', '未採点': 'Poetry analysis', '返却済み': 'Narrative essay' },
  ko: { '채점 기준 변경': 'setup.sg_way_h', '로그인': 'prefs.sv_sign_in', '로그아웃': 'settings.saving', '휴대폰 동기화': 'settings.saving', '익명': 'setup.sg_names_h', '이름 숨기기': 'setup.sg_names_h', '글꼴 크기': 'prefs.size_h', '이전 버전': 'update.opens_previous', '학급 삭제': 'class.sc_h', '학기 날짜': 'class.st_terms_h', '펜 색상': 'setup.sg_inks_h', '알림': 'settings.focus', '프라이버시': 'help.privacy_q', '스티커': 'help.tools_q', '최종 성적': 'help.gradebook_q', '미채점': 'Poetry analysis', '돌려준 제출물': 'Narrative essay' },
};
const { readLang } = require('../../tools/lang-areas.js');
test('Find: the same words in each of the eight languages', { timeout: 110000 }, async () => {
  const bad = [];
  for (const [code, words] of Object.entries(WORDS)) {
    const L = readLang(code), { p, done } = await open('home', '[data-shell-nav]', { lang: code });
    await lists(p); await full(p);
    for (const [q, key] of Object.entries(words)) { const r = await found(p, q), want = L[key] || key; assert.ok(/ /.test(key) || L[key], key);
      if (!r.some(x => x[1] === want)) bad.push(code + ': ' + q + ' -> ' + want + ' (got ' + r.map(x => x[1]).join(' | ') + ')'); }
    await done();
  }
  assert.deepEqual(bad, []);
});
test('Find: a student opens on their own page from Home; the marking screen lists none of the class pages\' names', async () => {
  const { p, done } = await open('home', '[data-shell-nav]');
  await lists(p); await full(p);
  assert.deepEqual(await found(p, 'cleo'), [['Students', 'Cleo Fixture']]);
  assert.ok(!(await found(p, '')).some(r => r[0] === 'Students'), 'the box opens without a list of every student');
  await found(p, 'cleo'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => location.hash === '#/class/c1/people/3'); await shows(p, 'Cleo Fixture', 'main h2, main h3, main b');
  await done();
});
test('Find: a setting opens with its own card in view and focused', async () => {
  const { p, done } = await open('home', '[data-shell-nav]');
  await lists(p); await full(p);
  assert.equal((await found(p, 'pen color')).filter(r => r[0] === 'Settings')[0][1], 'Mark colors');
  await found(p, 'apple pencil');
  await p.evaluate(() => [...document.querySelectorAll('dialog.cmd ul.res .row')].find(e => e.textContent.trim() === 'Tablet and pencil').click());
  await p.waitForFunction(() => location.hash === '#/settings/marking' && document.activeElement && document.activeElement.textContent === 'Tablet and pencil', { timeout: 10000 });
  assert.ok(await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
  await done();
});

/* ---------- Help and Settings name the same places ---------- */
test('Help: terms and assignment types open the page that has them, and so does the old address; phone and Google are answered', async () => {
  const { p, done } = await open('settings/terms', '[data-stterms]');
  assert.equal(await p.evaluate(() => location.hash), '#/settings/grading');
  assert.equal(await p.$eval('.setnav [aria-current]', e => e.textContent), 'Grading, scales and terms');
  for (const id of ['terms', 'types']) {
    await p.evaluate(id => { location.hash = '#/help/' + id; }, id);
    await p.waitForSelector('main a[href="#/settings/grading"]'); assert.ok((await p.$eval('main', e => e.textContent)).includes('Grading, scales and terms'));
    await p.click('main a[href="#/settings/grading"]'); await p.waitForSelector('[data-stterms]');
  }
  await p.evaluate(() => { location.hash = '#/help'; }); await p.waitForSelector('main input[type=search], main input');
  for (const q of ['phone', 'Google', 'sync']) {
    await p.$eval('main input', (e, q) => { e.value = q; e.dispatchEvent(new Event('input', { bubbles: true })); }, q);
    await shows(p, 'How do I keep my laptop and phone the same?');
  }
  await p.evaluate(() => { location.hash = '#/help/sync'; }); await shows(p, 'Sign in with Google'); assert.ok(await p.$('main a[href="#/settings/saving"]'));
  await done();
});
test('Help says what signing in with Google sends, and never that nothing leaves the computer', () => {
  for (const code of ['en', 'zh-Hant', 'zh-Hans', 'es', 'fr', 'de', 'pt-BR', 'ja', 'ko']) {
    const L = code === 'en' ? require('../../lang/help.en.json') : readLang(code);
    assert.match(L['help.privacy_a2'], /Google (Drive|ドライブ)/, code); assert.match(L['help.where_saved_a2'], /Google/, code); assert.match(L['help.where_saved_a3'], /Google/, code);
  }
});

/* ---------- a class that isn't on the timetable ---------- */
test('a class with no timetable opens on its assignments, with the way to add its students; the Course line is still a press away', async () => {
  const seed = seedOf({ setup: null }), l = JSON.parse(seed.ls['gs.lib']); l.classes.push({ id: 'c3', name: 'Grade 9 Drama', names: [], units: [] }); seed.ls['gs.lib'] = JSON.stringify(l);
  const { p, done } = await open('class/c3', '[data-newasg]', { seed });
  await p.waitForSelector('[data-add-roster]');
  const tab = () => p.$eval('.classpage [role=tab][aria-selected=true]', e => e.textContent);
  assert.match(await tab(), /^Assignments/);
  await p.evaluate(() => [...document.querySelectorAll('.classpage [role=tab]')].find(e => e.textContent.startsWith('Course line')).click());
  await shows(p, 'This class isn’t on your timetable'); assert.match(await tab(), /^Course line/);
  await p.click('[data-add-roster]'); await p.waitForFunction(() => location.hash === '#/class/c3/people'); await p.waitForSelector('[data-roster-edit]');
  assert.equal(await p.$('[data-add-roster]'), null);
  await done();
  // so does one that is on it, and its Course line shows its weeks
  const b = await open('class/c1', '.classpage [role=tab]'); assert.match(await b.p.$eval('.classpage [role=tab][aria-selected=true]', e => e.textContent), /^Assignments/);
  await b.p.evaluate(() => { location.hash = '#/class/c1/course'; }); await b.p.waitForSelector('.weeks, .cl-side');
  assert.equal(await b.p.$('[data-add-roster]'), null); await b.done();
});
test('an empty timetable offers the classes she already has; pressing it leaves only the times, kept by Save', async () => {
  const { p, done } = await open('settings/timetable', '[data-ttmine]', { setup: null });
  assert.equal(await p.$eval('[data-ttmine]', e => e.textContent), 'Use my classes: Grade 9 English, Grade 10 Literature');
  await p.setViewport({ width: 390, height: 844 });   // a phone's width: every name can be read
  assert.ok(await p.$eval('[data-ttmine]', e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && e.scrollWidth <= e.clientWidth; }));
  await p.click('[data-ttmine]'); await p.waitForSelector('.ttclasses'); assert.equal(await p.$('[data-ttmine]'), null);
  assert.deepEqual(await p.$$eval('.ttclasses .ccrow', l => l.map(e => e.querySelector('input').value)), ['Grade 9 English', 'Grade 10 Literature']);
  await p.click('[data-focus="save-timetable"]'); await p.waitForFunction(() => document.querySelector('[data-focus="save-timetable"]').disabled && !document.querySelector('.savebar [role=status]').textContent);
  await p.reload(); await p.waitForSelector('.ttclasses'); assert.equal((await p.$$('.ttclasses .ccrow')).length, 2);
  await done();
});
test('a browser with no lessons yet: reading never makes that store, so reloading in the middle of it cannot leave the Timetable blank', async () => {
  const { p, done } = await open('settings/timetable', '[data-ttmine]', { setup: null, also: () => new Promise(r => { const q = indexedDB.deleteDatabase('gs-lessons'); q.onsuccess = q.onerror = () => r(); }) });
  await p.evaluateOnNewDocument(() => { window.__opened = []; const was = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, ...v) { window.__opened.push(n + (v.length ? '@' + v[0] : '')); return was.call(this, n, ...v); }; });
  for (let i = 0; i < 8; i++) { await p.reload({ waitUntil: 'domcontentloaded' }); await new Promise(r => setTimeout(r, (i * 37) % 200)); }
  await p.reload(); await p.waitForSelector('[data-ttmine]');
  assert.ok(!(await p.evaluate(() => window.__opened)).includes('gs-lessons'));
  // and the first save makes it, as before
  await p.click('[data-ttmine]'); await p.click('[data-focus="save-timetable"]'); await p.waitForFunction(() => document.querySelector('[data-focus="save-timetable"]').disabled && !document.querySelector('.savebar [role=status]').textContent);
  await p.reload(); await p.waitForSelector('.ttclasses'); assert.equal((await p.$$('.ttclasses .ccrow')).length, 2);
  await done();
});

/* ---------- how it looks ---------- */
const lum = c => { const f = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
// The words' contrast with what is behind them, faded parents counted.
const contrast = (p, sel) => p.$eval(sel, e => {
  const n = c => { const x = document.createElement('canvas').getContext('2d'); x.canvas.width = x.canvas.height = 1; x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b, o = 1) => [0, 1, 2].map(i => a[i] * a[3] * o + b[i] * (1 - a[3] * o));
  const up = []; for (let x = e; x; x = x.parentElement) up.unshift(x);
  let bg = [255, 255, 255], op = 1; for (const x of up) { const s = getComputedStyle(x); op *= +s.opacity; bg = over(n(s.backgroundColor), bg); }
  return [over(n(getComputedStyle(e).color), bg, op), bg];
}).then(([a, b]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); });
test('Home after a class: Take attendance is a button that reads as clearly as before, and so do its name and time', async () => {
  const setup = copy(PLAN_SETUP); setup.classes[0].meets[1] = { dow: 2, start: '08:00', end: '09:00' };
  for (const look of ['graphite', 'midnight']) {
    const { p, done } = await open('home', '.now .day li.past [data-tatt]', { setup, look });
    for (const s of ['.now .day li.past [data-tatt]', '.now .day li.past .p', '.now .day li.past .tm']) { const c = await contrast(p, s); assert.ok(c >= 4.5, look + ' ' + s + ' ' + c.toFixed(2)); }
    assert.ok(await p.$('.now .day li.past [data-tatt].btn'));
    await done();
  }
});
test('Settings: one choice to a line in Focus and Marking, a gap between every two cards, and the black dot shows in Midnight', async () => {
  const { p, done } = await open('settings/focus', '.setbody .cb', { look: 'midnight' });
  const lines = sel => p.$$eval(sel, l => l.map(e => e.getBoundingClientRect()).map(r => [r.top, r.bottom, r.left]));
  const apart = r => r.slice(1).every((x, i) => x[0] >= r[i][1]);
  const cb = await lines('.setbody .card:first-of-type .cb'); assert.ok(cb.length >= 4 && apart(cb), JSON.stringify(cb));
  for (const g of ['marking', 'grading']) {
    await p.evaluate(g => { location.hash = '#/settings/' + g; }, g); await p.waitForSelector(g === 'marking' ? '[data-stpress]' : '[data-stterms]');
    const cards = (await lines('.setbody .card')).sort((a, b) => a[0] - b[0]); assert.ok(cards.length > 4 && cards.slice(1).every((x, i) => x[0] - cards[i][1] >= 15), g + ' ' + JSON.stringify(cards));
    if (g === 'marking') { const s = await lines('.setbody .st-col .sw, .setbody .st-col .switch'); assert.ok(s.length >= 4 && apart(s), JSON.stringify(s));
      assert.ok(await p.$$eval('.sg-sw', l => l.length > 10 && l.every(e => /rgba?\(255, 255, 255/.test(getComputedStyle(e).boxShadow)))); }
  }
  await done();
});
test('the sample strip: its words keep their distance from the edge on every page, read clearly in Midnight, and are never in English when the app is not', { timeout: 110000 }, async () => {
  const { p, done } = await open('home', '[data-shell-nav]', { look: 'midnight', lang: 'de', also: () => localStorage.setItem('gs.sampleOn', '1') });
  await p.waitForFunction(() => localStorage.getItem('gs.sampleBuilt'), { timeout: 90000, polling: 200 });
  await p.waitForSelector('.strip.sample .sampletry a');
  // the sample keeps its own settings: the language and the look are set again inside it
  await p.evaluate(() => { localStorage.setItem('gs.lang', '"de"'); localStorage.setItem('gs.look', '"midnight"'); });
  const c = await contrast(p, '.sampletry a'); assert.ok(c >= 4.5, 'link ' + c.toFixed(2));
  await p.evaluate(() => { window.__said = []; });
  await p.evaluateOnNewDocument(() => { window.__said = []; new MutationObserver(() => { const s = document.querySelector('.strip.sample'); if (s) window.__said.push(s.textContent); }).observe(document, { childList: true, subtree: true, characterData: true }); });
  slow = /Zum Ausprobieren/;
  try {
    for (const at of ['library', 'settings/marking', 'calendar']) {
      await p.goto(srv.url + 'blank'); await p.goto(srv.url + 'next/#/' + at); await p.waitForSelector('.strip.sample .sampletry a', { timeout: 30000 });
      const said = await p.evaluate(() => window.__said); assert.ok(said.length && !said.some(x => /Things to try|made up/.test(x)), at + ': ' + said[0]);
      assert.equal(await p.$eval('.strip.sample', e => getComputedStyle(e).paddingLeft), '20px', at);
    }
  } finally { slow = null; }
  await done();
});
