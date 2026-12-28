// Builds the new app at the main address (the switch): the pages (index.html, planner.html, gallery.html, proof.html), their code
// (dist/), the root's service worker (sw.js, from next/src/sw.js), version.json and the install card (manifest.webmanifest). The
// previous version's build (build.js) writes classic/ and is not touched; nothing here goes into its pages or its size budgets.
// next/ keeps only a page that sends old bookmarks to the root (next/index.html) and a worker that retires itself (next/sw.js).
//
//   node next/build.js          (npm run next:build)
//
// ES modules, split into chunks by esbuild, Preact for the screens. Every page of the new app starts with the same few lines
// as the current app's (src/samplemode.js), so the sample keeps its own names here too. The output is committed, since the
// site is served from the repository, and CI checks it is what next/src builds.
const fs = require('fs'), path = require('path'), esbuild = require('esbuild');
const ROOT = path.join(__dirname, '..'), NEXT = __dirname, OUT = ROOT, DIST = path.join(OUT, 'dist');
// The version number, shared with the previous version (package.json).
const VERSION = require(path.join(ROOT, 'package.json')).version;

// The current app's languages, each by its code and its own name (the same list as build.js LANGS), for the Language setting.
function langList() {
  const src = fs.readFileSync(path.join(ROOT, 'build.js'), 'utf8'), L = JSON.parse(/const LANGS = (\[.*\]);/.exec(src)[1].replace(/'/g, '"'));
  return L.map(([code, file, obj]) => {
    const text = fs.readFileSync(path.join(ROOT, 'src/lang-' + file + '.js'), 'utf8').replace(/^\/\*[\s\S]*?\*\/[ \t]*\r?\n/, '') + '\nreturn ' + obj + ';';
    return [code, new Function(text)().name];
  });
}
// The saved-work format the current app writes (src/migrate.js DATA_V). The new app never changes the format: it writes only to
// saved work at this version, so it never writes over work a newer version has changed.
function dataVersion() {
  const src = fs.readFileSync(path.join(ROOT, 'src/migrate.js'), 'utf8'), m = /const MIGRATIONS = \[([\s\S]*?)\n  \];/.exec(src);
  if (!m) throw new Error('src/migrate.js: MIGRATIONS not found');
  return Math.max(1, ...[...m[1].matchAll(/^\s*\{\s*to:\s*(\d+)/gm)].map(x => +x[1]));
}
// version.json: every file the root's worker (next/src/sw.js) keeps, with its SHA-256, so a version is only ever taken whole. Its
// notes are what a page of the previous version still open shows beside Update now (src/whatsnew.json). The list is called sums, not
// files as the previous version's was: that version's worker, still at the root until the browser fetches this sw.js, takes a
// version.json without files as no version at all, so it can never keep this index.html for itself without the dist/ it needs.
function writeVersion() {
  const crypto = require('crypto'), sum = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(OUT, f))).digest('hex');
  const files = {};
  for (const f of ['index.html', 'planner.html', 'manifest.webmanifest', ...fs.readdirSync(path.join(ROOT, 'icons')).filter(f => f.endsWith('.png')).sort().map(f => 'icons/' + f)]) files[f] = sum(f);
  for (const f of fs.readdirSync(DIST).sort()) if (!/^(meta\.json|gallery|proof)/.test(f)) files['dist/' + f] = sum('dist/' + f);
  const build = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 12);
  const notes = require(path.join(ROOT, 'src/whatsnew.json'))[VERSION] || [];
  fs.writeFileSync(path.join(OUT, 'version.json'), JSON.stringify({ version: VERSION, build, notes, sums: files }, null, 1) + '\n');
}
// What only the root page carries: the install card and the icon, the daily count of browsers (src/visits.js, as the previous
// version's pages at the web address do), and Google's sign-in coming back for the previous version. Google returns only to the
// root; classic/ leaves a note in the tab (gs.gBack, src/app/drive.js), and the key in the address goes straight on to classic/.
function rootHead() {
  const site = require(path.join(ROOT, 'site.json')), src = fs.readFileSync(path.join(ROOT, 'src/visits.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/\s*/, '');
  if (src.split("'/*@@HOME@@*/'").length !== 2) throw new Error('src/visits.js: the address is not in it once');
  const visits = '<script>' + src.replace("'/*@@HOME@@*/'", () => JSON.stringify([site.address, site.movingTo].filter(Boolean))).trim() + '</script>';
  // The note carries the sign-in's state (classic:<state>), so only the sign-in that left it is sent on.
  const back = '<script>try{var gsS=sessionStorage,gsH=location.hash,gsM=/(?:^#|&)state=([^&]*)/.exec(gsH);if(/(^#|&)(access_token|error)=/.test(gsH)&&gsM&&[gsS.getItem("gs.gBack"),gsS.getItem("sample:gs.gBack")].indexOf("classic:"+decodeURIComponent(gsM[1]))>=0){gsS.removeItem("gs.gBack");gsS.removeItem("sample:gs.gBack");location.replace("classic/"+gsH)}}catch(e){}</script>';
  // The previous version, when this device chose it (Settings, About and updates: gsc.opensIn, never synced or carried): the page
  // goes on to classic/ before anything loads. Not a sign-in coming back (back, above, owns those) and not ?new, which opens this
  // app once and leaves the choice. An address of the previous version's (src/app/screens.js routeOf, src/phone.js) goes with it,
  // so an old bookmark opens that screen there; one only this app knows opens that version's Home. Storage that throws opens this app.
  // The rest of this page is written off as hidden text, so none of this app runs (nor touches saved work) while the browser leaves.
  const opensIn = '<script>try{if(localStorage.getItem("gsc.opensIn")==="classic"&&!/(^#|&)(access_token|error)=/.test(location.hash)&&!/[?&]new(=|&|$)/.test(location.search)){location.replace("classic/"+(/^#\\/?((a|class|class-named|plans|more|scores|att|todo|time|examples|school|help|settings)(\\/|$)|$)/.test(location.hash)?location.hash:""));document.write("<plaintext hidden>")}}catch(e){}</script>';
  return back + opensIn + '<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icons/icon-192.png"><link rel="apple-touch-icon" href="icons/icon-192.png"><meta name="theme-color" content="#FFFFFF">' + visits;
}
// planner.html: the Planner's own page is the previous version's (classic/planner.html). Its addresses, kept in bookmarks and in the
// installed app's history (src/planner/rail.js arriveAt: week, lesson/<id>, plan/<class>/<day>, present/<id>/<class>, rubrics,
// timetable), go on to the root as they are: the router knows week, lesson/<id> and plan/<class>/<day>, and app/old-routes.js
// sends the rest to the matching screen, so the Planner's addresses are mapped in one place.
// A device that chose the previous version (gsc.opensIn, as rootHead) goes on to classic/planner.html with the same address instead.
const PLANNER_PAGE = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Grading Studio</title>\n' +
  '<script>(function(){var h=location.hash.replace(/^#\\/?/,""),c;try{c=localStorage.getItem("gsc.opensIn")==="classic"&&!/[?&]new(=|&|$)/.test(location.search)}catch(e){}location.replace(c?"classic/planner.html"+location.hash:"./"+location.search+"#/"+(h||"week"))})()</script>\n</head><body><p><a href="./#/week">Grading Studio</a></p></body></html>\n';
const MANIFEST = { name: 'Grading Studio', short_name: 'Grading Studio', description: 'Mark papers, plan lessons and hand work back. Everything stays on this computer.',
  start_url: './', scope: './', display: 'standalone', background_color: '#F4F5F7', theme_color: '#FFFFFF',
  icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };

// next/src/engines/merge.js: the current app's merge code (src/merge.js, which touches neither the page nor storage), made into a
// module so the new app stamps and merges saved work with the very same functions. Made here, never edited by hand.
function writeEngines() {
  const src = fs.readFileSync(path.join(ROOT, 'src/merge.js'), 'utf8');
  const out = '// MADE BY next/build.js FROM src/merge.js. Do not edit: change src/merge.js and build again.\n/* eslint-disable */\n' + src +
    '\nexport { syncListing, syncRevision, syncGrading, syncPlanner, driveMerge, folderDocument, checkDownloads, checkBackup, checkedDownload, checkArchive, removalStatus, hashOf, recHash, revsOf, stampData, workCounts, workVec, libPrev, stampLib, mergeLib, mergeWork, mergeStates, mergeLs, focusShared, planTimeMerge, taughtInMerge, vJoin, tabDiffers, tabMerge, mergePlan, metaFor, libLinked, libFollow, libHold, snapKeep };\n';
  fs.mkdirSync(path.join(NEXT, 'src/engines'), { recursive: true });
  const f = path.join(NEXT, 'src/engines/merge.js');
  if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== out) fs.writeFileSync(f, out);
  // Use the identical safety-copy reader and writer in Classic and the new app.
  const safety = '// MADE BY next/build.js FROM src/safety-copy.js. Do not edit.\n' + fs.readFileSync(path.join(ROOT, 'src/safety-copy.js'), 'utf8') + '\nexport { makeSafetyCopies };\n';
  const sf = path.join(NEXT, 'src/engines/safety-copy.js');
  if (!fs.existsSync(sf) || fs.readFileSync(sf, 'utf8') !== safety) fs.writeFileSync(sf, safety);
  writePlanner();
  writeActivities(); writePbank();
  writeGrading();
  return out;
}
// next/src/engines/planner.js: the Planner's engines (next/docs/engines.md, "Planning engines"), cut by name out of src/planner by
// next/tools/lift.js with everything they use. Made here, never edited by hand.
// Only what the new app calls: every name here comes with everything it uses, and each planning screen loads all of it, inside the
// 60 KB screen budget (next/budgets.json route). A screen that needs another engine adds its name here.
const PLANNER_ROOTS = [
  // the timetable and the school week
  'L', 'plWeekOffs', 'mondayOf', 'meetingsOn', 'partnerSlots', 'unitAt', 'unitEnd',
  // lessons and slides: the model, the deck rules (28 to 36 pt, agenda on slide 2), drawing and measuring a slide
  'lid', 'LAYOUTS', 'deckAgenda', 'deckSizes', 'deckAdd', 'deckSizeSay', 'normSlide', 'normLesson', 'deckStart', 'slideHtml', 'slideFit',
  // files: the lesson's file in the Planner folder
  'lessonForFile', 'fileBase', 'b64ToU8', 'mimeOf',
  // the assistant: the lesson as one message, the .zip that comes back, versions
  'lessonText', 'lessonZipAsk', 'lessonContext', 'lessonBack', 'ZIP_SKIP', 'baseName', 'MAX_FILE', 'snap', 'MAX_VERSIONS',
  // a lesson's materials and links
  'uniqueName', 'normLinks', 'lkUrl', 'lkHost',
  // units
  'normUnit',
  // where each class got to, for the phone's notes put on their lessons (planning/taught-fold.js)
  'normTaught', 'rtParse', 'rtInlineHtml',
];
const PPTX_ROOTS = ['tplPreview', 'buildPptx', 'tplLayouts'];
const TOOLS_ROOTS = ['pptxToSlides', 'docxOf', 'shareLesson', 'finSig', 'docClean', 'DOC_CSS', 'shrinkPic', 'imgSrc',
  // slide looks and the editor's text tools: per-box sizes, biggest that fits, moving a box, lists and formatting (src/planner/boxes.js, rich.js)
  'LOOKS', 'lookOf', 'ownTpl', 'PT', 'BOX_KEYS', 'boxSizes', 'boxUsual', 'boxSize', 'boxOver',
  'rtHtml', 'rtLineHtml', 'rtRead', 'rtTidy', 'rtRenumber', 'rtCurLines', 'rtLvl', 'rtSetKind', 'rtSetLvl', 'RT_NOCOLOR',
  // notebook and the unit a lesson is in
  'nbClean', 'nbText', 'lessonUnit', 'videoFrom', 'ytId', 'ytStart'];
const PFOLDER_ROOTS = ['plAi', 'FOLDER_MARK', 'folderReadme', 'unitBase', 'unitForFile', 'bankBase', 'bankForFile', 'slideKey', 'deckClean', 'meetsOn', 'mbUrl', 'ymd', 'parseYmd'];
const PLANNER_DENY = ['$', 'toast', 'openDlg', 'closeDlg', 'lTx', 'kvGet', 'kvSet', 'kvDel', 'lPut', 'lDelete', 'lOpenDb', 'saveBlob', 'renderLessons', 'renderWeek',
  'renderEditor', 'renderStage', 'renderUnits', 'renderUnit', 'renderSemester', 'renderBank', 'renderLibrary', 'renderActivities', 'openLesson', 'folderWriteSoon',
  'unitWriteSoon', 'bankWriteSoon', 'copyText', 'refreshThumb'];
// next/src/engines/activities.js: the Planner's activity bank (src/planner/activities.js), lifted the same way into its own module so
// only Library > Activities loads its words. normSlide and lid come from the planner engine, so a slide made here is the Planner's own.
function writeActivities() {
  const { lift } = require('./tools/lift.js');
  const out = lift({ roots: ['ACTIVITIES', 'PARTS', 'KINDS', 'BOOK', 'actVideo', 'actSlide', 'normActivity'], deny: PLANNER_DENY,
    header: '// MADE BY next/build.js FROM src/planner/activities.js (next/tools/lift.js). Do not edit: change the source and build again.\n/* eslint-disable */\n',
    given: ['normSlide', 'lid'], preamble: "import { normSlide, lid } from './planbase.js';\n" });
  const f = path.join(NEXT, 'src/engines/activities.js');
  if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== out) fs.writeFileSync(f, out);
}
// next/src/engines/pbank.js: the rubric bank's rules (src/planner/bank.js): tidying a rubric or a scale as the Planner saves it, presets and
// rescaling. L and lid come from the planner engine; the new app puts the bank in L.bank before calling, as the Planner does.
function writePbank() {
  const { lift } = require('./tools/lift.js');
  const out = lift({ roots: ['tidyBank', 'normScale', 'scaleTop', 'normRef', 'normRubric', 'normBankScale', 'presetScale', 'rescale', 'bTop', 'bMax', 'bLevels', 'bOneTop', 'bRowScale', 'B_TOP', 'B_TOP_MAX', 'bankNatural', 'bankRubrics', 'bankScales'], deny: PLANNER_DENY,
    header: '// MADE BY next/build.js FROM src/planner/bank.js (next/tools/lift.js). Do not edit: change the source and build again.\n/* eslint-disable */\n',
    given: ['L', 'lid'], preamble: "import { L, lid } from './planbase.js';\n" });
  const f = path.join(NEXT, 'src/engines/pbank.js');
  if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== out) fs.writeFileSync(f, out);
}
function writePlanner() {
  const { lift, depthOf } = require('./tools/lift.js');
  const head = '// MADE BY next/build.js FROM src/planner/*.js (next/tools/lift.js). Do not edit: change the source and build again.\n/* eslint-disable */\n';
  const out = lift({ roots: PLANNER_ROOTS, deny: PLANNER_DENY,
    header: '// MADE BY next/build.js FROM src/planner/*.js (next/tools/lift.js). Do not edit: change the source and build again.\n' +
      '// L holds what the Planner keeps in memory: the new app puts the timetable in L.setup (and lessons, units) before calling.\n/* eslint-disable */\n',
    given: ['myActivities'],
    // The teacher's own activities come from L.activities (the new app reads them with the rest), not from the Planner's database.
    preamble: "const myActivities = async () => ((L && L.activities) || []).filter(a => a && a.name);\n" });
  const decl = new Set([...out.matchAll(/^(?:async )?function\*? ?(\w+)|^(?:const|let|var) (\w+)/gm)].map(m => m[1] || m[2]));
  for (const ln of out.split('\n')) if (/^(?:const|let|var) /.test(ln)) for (const x of ln.matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=(?!=|>)/g)) if (depthOf(ln.slice(0, x.index)) === 0) decl.add(x[1]);
  // next/src/engines/planpptx.js: PowerPoint template preview/layouts and .pptx export (pulls fflate ZIP only when needed).
  const pptx = lift({ roots: PPTX_ROOTS, deny: PLANNER_DENY, header: '', given: [...decl] });
  const pptxUsed = [...decl].filter(n => new RegExp('\\b' + n.replace(/\$/g, '\\$') + '\\b').test(pptx));
  const pptxOut = head + "import { zipSync, unzipSync } from 'fflate';\nconst fflate = { zipSync, unzipSync };\nimport { " + pptxUsed.join(', ') + " } from './planbase.js';\n" + pptx;
  // next/src/engines/plantools.js: what the lesson's own tools need beyond that (reading a finished .pptx, a lesson file to share,
  // a document as .docx, rich slide text, looks, a class's lasting links). Lifted the same way into its own module, loaded only by
  // the lesson tools screen; every name the planner engine already holds is imported from it, so both share one L.
  const tools = lift({ roots: TOOLS_ROOTS, deny: PLANNER_DENY, header: '', given: [...decl] });
  const used = [...decl].filter(n => new RegExp('\\b' + n.replace(/\$/g, '\\$') + '\\b').test(tools));
  // Only Present needs to choose which of today's classes is meeting now.
  const present = lift({ roots: ['prSlotNow'], deny: PLANNER_DENY, given: ['meetingsOn'], header: head,
    preamble: "import { meetingsOn } from './planbase.js';" });
  const presentFile = path.join(NEXT, 'src/engines/present.js');
  if (!fs.existsSync(presentFile) || fs.readFileSync(presentFile, 'utf8') !== present) fs.writeFileSync(presentFile, present);
  const toolsOut = head + "import * as fflate from 'fflate';\nimport { " + used.join(', ') + " } from './planbase.js';\n" + tools;
  // next/src/engines/pfolder.js: the Planner folder's own words and file shapes (src/planner/lessons.js folderReadme, units.js
  // unitBase, bank.js bankForFile) and what reading a teacher profile there needs, loaded only when a Planner folder is linked.
  // Only L is shared with the planner engine (the rest is copied in), so the screens that load that engine carry none of this.
  const pfOut = head + "import { L } from './planbase.js';\n" + lift({ roots: PFOLDER_ROOTS, deny: PLANNER_DENY, header: '', given: ['L'] });
  const pff = path.join(NEXT, 'src/engines/pfolder.js');
  if (!fs.existsSync(pff) || fs.readFileSync(pff, 'utf8') !== pfOut) fs.writeFileSync(pff, pfOut);
  const exported = new Set(PLANNER_ROOTS), extra = [...new Set([...used, ...pptxUsed])].filter(n => !exported.has(n));
  const baseOut = extra.length ? out + 'export { ' + extra.join(', ') + ' };\n' : out;
  const bf = path.join(NEXT, 'src/engines/planbase.js');
  if (!fs.existsSync(bf) || fs.readFileSync(bf, 'utf8') !== baseOut) fs.writeFileSync(bf, baseOut);
  const xf = path.join(NEXT, 'src/engines/planpptx.js');
  if (!fs.existsSync(xf) || fs.readFileSync(xf, 'utf8') !== pptxOut) fs.writeFileSync(xf, pptxOut);
  const barrelOut = head + "export * from './planbase.js';\nexport * from './planpptx.js';\n";
  const f = path.join(NEXT, 'src/engines/planner.js');
  if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== barrelOut) fs.writeFileSync(f, barrelOut);
  const tf = path.join(NEXT, 'src/engines/plantools.js');
  if (!fs.existsSync(tf) || fs.readFileSync(tf, 'utf8') !== toolsOut) fs.writeFileSync(tf, toolsOut);
  // The slide's own look (what slideHtml draws), taken from the Planner page's stylesheet: the rules about the slide and its text,
  // not the editor around it. The two sizes the slide borrows from the current app's tokens come with it.
  const page = fs.readFileSync(path.join(ROOT, 'src/planner/planner.html'), 'utf8'), st = page.slice(page.indexOf('<style>') + 7, page.indexOf('</style>'));
  const KEEP = /\.(ls-(slide|bg|body|bx|fade|full|fullsrc|lk|ph|pic|play|rule|shape|src|sub|t|trule|tslide|ttl|vid|vlink|wood)|rt|lk-[a-z]+|rt-[a-z]+)(?![\w-])/;
  const DROP = /\.(ls-(stage|mini|ta|rted|frame|ed|over|grip|grips|boxback|stagewrap)|pl-|rt-(tools|tb|pal|sw|sep))|::?(hover|focus)/;
  const css = '.ls-slide{--text-heading:24px;--text-display:28px}\n' + st.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('/*') && KEEP.test(l) && !DROP.test(l)).join('\n');
  const g = path.join(NEXT, 'src/engines/slidecss.js'), js = '// MADE BY next/build.js FROM src/planner/planner.html. Do not edit.\nexport default ' + JSON.stringify(css) + ';\n';
  if (!fs.existsSync(g) || fs.readFileSync(g, 'utf8') !== js) fs.writeFileSync(g, js);
}

// The grading engines (stage 4, next/docs/engines.md "Grading engines, as lifted"): cut by name out of the grading page's source (the
// files build.js joins inside gsData.boot, in its order) by next/tools/lift.js, the same way as the Planner's. Never edited by hand.
//
// The grading page keeps its open work in top-level variables (batch, cur, setup, lib…). Here they are the engine's own state: they
// are declared once, in gcore.js, and the marking screen hands them in with use({ batch, setup, lib, … }) before it calls an engine,
// so the lifted text stays the current app's text, and a mark is drawn, scored and exported by the very same lines in both apps.
// Each later module imports what it uses from the modules before it; esbuild refuses a module that assigns to one of those, so
// only gcore.js can change the state.
//
// store: the current app's get/set over localStorage. Here it is engines/gstore.js, which goes through whatever the screen gives it
// (students/prefs.js: registered keys only, writes only with the lock), and reads nothing before that.
const GRADING_STATE = {
  batch: 'null', cur: '0', setup: 'null', lib: '{ classes: [], loose: { id: "", units: [] } }', tool: "'pen'", selected: 'null', zoom: '1',
  pages: '[]', docs: '[]', docMap: 'new Map()', undoStack: '[]', redoStack: '[]', bank: '[]', disp: 'null',
  inkColor: "'red'", hlColor: "'yellow'", penW: '2', checkInk: "'green'", CHECK_INK: "'#1E8A4C'", ptsInk: "''", once: 'null', onceEl: 'null',
  LANG_LOCALE: 'undefined', tr: '(s) => s', libVer: '0', keptMeta: 'new Map()',
  // the Grades tab's order (src/app/dialogs.js gradesOrder): roster or folder
  gradesOrder: "'roster'",
  // the screen's own: a change was made (the screen saves it through students/write.js), and what to redraw
  saveSoon: '() => {}',
  // the libraries, loaded by the screen when a paper needs them (each has its own budget) and handed in
  pdfjsLib: 'null', PDFLib: 'null', fflate: 'null', mammoth: 'null', html2canvas: 'null', workerReady: 'Promise.resolve()',
  // the iPhone photo decoder (libheif-js, src/engines/heic.js): its own chunk, fetched only when an HEIC picture is read
  // (with pdf-lib, which the photo's page is made with, when the screen hasn't loaded it yet)
  heicLoad: "() => import('./heic.js').then(async m => { if (!PDFLib) PDFLib = await m.pdflib(); return m.heic(); })",
  // Hooks: what the lifted marking code calls that belongs to the screen. The marking screen hands in its own with use({ ... });
  // until it does, each is quiet. writeWork is where a lifted saveNow hands the work it built: the screen saves it through
  // students/write.js saveWork. The window checks (tabLive and the rest) are students/write.js's, so here they let the save through.
  toast: '() => {}', renderList: '() => {}', renderTools: '() => {}', renderGrade: '() => {}', openStudent: '() => {}', renderPage: '() => {}',
  gradeMarksChanged: '() => {}', gradeShown: '() => {}', openImported: '() => {}', rescanFile: '() => {}', editText: '() => {}', openNote: '() => {}',
  openStampMenu: '() => {}', placeScore: '() => {}', stopScorePlace: '() => {}', scanNote: '() => {}', refound: '() => {}', endOnce: '() => {}', setTool: '() => {}',
  lightPagesChanged: '() => {}',
  // the teacher's own assistant by name, for what is made for it (Share with your assistant): handed in by the dialog
  aiSay: "() => 'your assistant'",
  // group work: the partner new marks and notes are just for (src/groups.js groupJust), one for every module that reads it
  groupJust: 'null',
  scorePlacing: 'null', activeEditor: 'null',
  writeWork: '() => {}', tabLive: '() => true', tabForgot: '() => false', tabLetGo: '() => {}', tabsBehind: '() => false', saveBehind: '() => {}', stampWork: '() => {}',
};
// What the lifted code calls that belongs to the screen (a toast, a redraw): quiet here, the new screen says and draws things itself.
const GRADING_STUBS = { pickedUpNew: '() => false', histFill: '() => {}', nameFlagsShow: '() => {}', renderKept: '() => {}', groupNoteRefresh: '() => {}', groupBandRefresh: '() => {}' };
const GRADING_DENY = ['$', 'openDlg', 'closeDlg', 'sayDlg', 'saveLib', 'keepWork', 'go', 'routeNow', 'paperPut', 'folderSaved', 'syncSoon', 'homeRender'];
// Names that are only local variables in what is lifted (an unrelated top-level declaration has the same name).
const GRADING_LOCAL = ['inside', 'num', 'average'];
// Each module: [file, roots, preamble, given, uses, real]. Later modules may use anything the earlier ones declare. real: names on
// GRADING_LOCAL that this module's code does use as top-level declarations (the grade sheet's num).
// The music's mood ids, derived from src/lofi.js LOFI_STYLES at build time so gmark and gfocus never drift from the source
// without lifting the Web Audio synth (src/lofi.js). Stops the build if LOFI_STYLES cannot be read.
function lofiMoodIds() {
  const src = fs.readFileSync(path.join(ROOT, 'src/lofi.js'), 'utf8');
  const m = /^const LOFI_STYLES = (\[[\s\S]*?\n\]);/m.exec(src);
  if (!m) throw new Error('src/lofi.js: LOFI_STYLES not found');
  const list = new Function('return ' + m[1])();
  if (!Array.isArray(list) || !list.length || list.some(x => !x || typeof x.id !== 'string' || !x.id))
    throw new Error('src/lofi.js: LOFI_STYLES ids could not be read');
  return 'const LOFI_STYLES = [' + list.map(x => "'" + x.id.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'").join(', ') + '].map(id => ({ id }));';
}
const LOFI_MOOD_IDS = lofiMoodIds();
const GRADING = [
  ['gcore', [
    // grade maths (src/app/start.js, grades.js, ib.js, quiz.js)
    'setupOver', 'DEFAULT_SETUP', 'setupMax', 'rowsMax', 'rowTop', 'rowHalf', 'rowSteps', 'rowLevels', 'rowsTop', 'rowsSay', 'rowScaleOf', 'SCALE12', 'SCALE_FIVES',
    'RUBRIC_STEPS', 'maxPoints', 'roundPct', 'pointsWith', 'pointsFor', 'percentFor', 'percentWith', 'gradeOf', 'tryGrade', 'scoreOf', 'ownGrade', 'withTries',
    'retakeRule', 'RETAKE_RULES', 'addXc', 'xcSay', 'mcSay', 'creditSay', 'fmtNum', 'fmtPct', 'noScore',
    // the marks' colours
    'COLORS', 'HL', 'NOTE_COLORS', 'TEXT_COLORS', 'PTS_AMBER', 'QZ_GOLD', 'ptsColor', 'totalInk', 'setCheckInk',
  ]],
  ['ganon', [
    // hiding student names and matching them against the class roster (src/app/anon.js, src/names.js, src/people.js, src/app/screens.js):
    // reads the single batch/lib state from gcore.js so drawing and Grades/Insights/Return always agree without loading the drawing engine.
    'anonOn', 'anonOrder', 'shownName', 'anonRx', 'coverRx', 'namesNow', 'scrub', 'scrubMarks', 'batchClass', 'rosterMatch', 'WORD_RX',
  ], '', [], ['gcore']],
  ['gpaint', [
    // drawing marks, stamps and lighting on a page (src/app/draw.js, marking.js, stamps.js, lighting.js): kept separate from file-layout
    // and arrange helpers (gdraw.js) so marking tools and Settings > Marking don't carry file/layout/arrange/typed-notes code.
    'FONT', 'AT_END', 'drawMarks', 'layoutNotes', 'textLayout', 'wrapText', 'bboxOf', 'sideFor', 'sideScreen', 'drawStamp', 'stampBox', 'strokePath', 'drawHls', 'hlSheet',
    'stickersReady', 'STICKERS', 'lightLut', 'lightCanvas', 'draw', 'marksMine', 'impHas', 'vpRot', 'vpDraw', 'skewXf', 'rotOf', 'skewOf',
    'pageLit', 'lightLive', 'lightFor', 'lightOpts', 'pageOwnL', 'LIGHT0', 'lightOn',
  ], "import STICKER_SRC from './stickers.js';\n", ['STICKER_SRC'], ['gcore', 'ganon']],
  ['gdraw', [
    // page/file layout, Arrange pages, PDF text-line extraction, lighting editor helpers and imported-annotation stripping
    // (src/app/files.js, arrange.js, lighting.js, marking.js, imported.js, typednotes.js); re-exports ganon and gpaint for callers.
    'loadLines', 'viewBytes', 'fileSeq', 'layoutOf', 'docIn', 'docAuto', 'fileByPath', 'viewable',
    'defaultLayout', 'seqSig', 'setPageLit', 'lightAuto', 'lightKey', 'setPageOwnL',
  ], "export * from './ganon.js';\nexport * from './gpaint.js';\n", [], ['gcore', 'ganon', 'gpaint']],
  ['gkey', [
    // the mark key's wording (src/stamps.js): proofreading and punctuation marks and what each means, for Settings > Marking, which so
    // doesn't load the marking engine, and for the marking engine
    'PROOF', 'PUNCT', 'markLabel0', 'MARK_KEY', 'MARK_MEAN',
  ], '', [], ['gcore']],
  ['gopen', [
    // opening a kept download as the current app does (src/app/open.js intake, with fromKeep): its files, students and saved work
    'paperGet', 'keptBytes', 'srcRead', 'spellLikeSaved', 'groupRaw', 'houseFile', 'makeFile', 'batchIdOf', 'revsBase', 'restore', 'rosterSort', 'loadAdded', 'loadEdits',
    'applyRubricPage', 'rubricMissing', 'loadRefs', 'photoTurns', 'natural', 'newestWork', 'cardOfKept', 'findItem', 'holders', 'rubricsDiffer', 'workScored', 'rubricFitting',
    'junk', 'unzipInto', 'unzipFile', 'zipLost', 'qmkFor', 'revsOf', 'partHashes', 'batchClass',
    // a newer copy of a download (src/carryover.js): the comparing and mapping; what writes is in app/mark/carry.js through students/write.js
    'compareFiles', 'compareNames', 'matchLevel', 'mapBoxes', 'mapLit', 'mapPaths', 'rubricNamed', 'sameBytes', 'nfc', 'carryRoster', 'lostPages', 'studentOf', 'hasGsTail', 'underId', 'REF_KEY', 'isNotes',
  ]],
  ['gmark', [
    // marking a page as the current app does (src/app/paper.js bindPage, src/marking.js, src/stamps.js): the pen, highlighter,
    // shapes, checks, eraser, moving and resizing marks, undo and redo; and saveNow, which builds the record to save
    'bindPage', 'undo', 'redo', 'snap', 'changed', 'pushUndo', 'gradeSnap', 'fieldSnap', 'commitEditors', 'stepSize', 'saveNow', 'placeStamp', 'redrawAll',
    'hitMark', 'moveMark', 'keepOnPage', 'keepInside', 'deleteSelected', 'gripDrag', 'r1', 'clamp',
    'turnMarks', 'stepOf', 'reshape', 'thumbCache', 'setRot',
    // the right-click menu's marks (src/stamps.js openStampMenu; the menu itself is the new screen's)
    'circleWord', 'highlightWord', 'textBoxHere',
    // scoring (src/grades.js, src/app/panels.js): the score changes as the current app makes them
    'scoreTouched', 'setStatus', 'touchGrade', 'nextUnscored', 'stampName', 'isSticker', 'isProof', 'PROOF', 'PUNCT', 'BRAINROT', 'wordUnder', 'newCheckSize', 'stickerAspect', 'RECENT_STAMPS',
    // the screen's own keys and stamps (src/app/wiring.js keydown, src/app/calc.js placeScore, src/app/panels.js): a picked mark resized,
    // the highlighter's snap, the score and a row's score put on the paper
    'canResize', 'setHlMode', 'hlMode', 'hlBarClick', 'critStampOf', 'scoreStampText', 'stampOwner', 'newStampSize', 'fmNow',
    // one undo step for several students' grades (src/anchors.js setAnchor: a level moved from one paper to another)
    'groupStep', 'gradeStep',
  ], "// a focus session on these papers with shortest first on picks the next paper (src/gradeplan.js gpShortNext): the new app has the plan\nconst gpReady = true;\n// the session as it runs (src/focus.js fcRun): a planning key the students side reads but never writes (shared/keys.js)\nconst fcRun = () => { try { const r = JSON.parse(localStorage.getItem('gsp.focusRun') || 'null'); return r && r.st ? r : null; } catch { return null; } };\n// The music's moods, by id (derived from src/lofi.js LOFI_STYLES by next/build.js): fcConf only checks a mood is one, so marking tools don't carry src/lofi.js.\n" + LOFI_MOOD_IDS + "\n", ['gpReady', 'fcRun', 'LOFI_STYLES'], ['gcore', 'ganon', 'gpaint', 'gkey']],
  ['gexport', [
    // what goes back to students (src/app/export.js, src/feedback.js, src/exportreport.js, src/anchors.js): which files, their names,
    // each paper with its marks baked in, the feedback page; the grades read off the papers and the grade sheet (src/app/gradesheet.js);
    // the Grades tab's rows (src/app/dialogs.js) and Returned (src/tabs.js)
    'exportPlan', 'nameOut', 'fbKey', 'newFolder', 'xNoNames', 'rosterNum', 'outStem', 'flattenDoc', 'oneLeftOver', 'xOne', 'xNames', 'xEdit', 'xAll', 'xEarly', 'gotEarly', 'canvasJpg', 'exportWhy', 'fbOn', 'keyOn', 'asgName', 'fileSafe', 'outWord',
    'scanAll', 'buildSheetPdf', 'parseGrade', 'foundLabel', 'manyReads', 'readsCount', 'disagreeNote',
    // the files nothing could be drawn from (src/exportreport.js unopenable); the check before returning's unmarked files are in
    // next/src/app/mark/out.js (src/grades.js unmarkedFile), so the drawing engine doesn't grow for them
    'unopenable', 'wordFound', 'wordScore',
    'gradeRows', 'tableHead', 'tableRow', 'gradesSummary', 'cellCopy', 'totalText', 'statusText', 'rowShown', 'scoreText', 'cellOut', 'csvCell', 'tsvLine', 'bandOf', 'ibSetup',
    'meGrade', 'pctAvgText', 'setKey', 'keyRows', 'classStats', 'leftOutText', 'spreadBins', 'onThisScale', 'partNote', 'STATUS_LABEL', 'triesSay',
    'anchorDocs', 'anchorDocPdf', 'anchorFile', 'anchorsHere', 'ANCHORS', 'anchorOf', 'anchorLabel', 'setAnchor', 'anchorCoverOn',
    'wordPagesPdf', 'WP_MAX', 'scanFile',
    // the Grade sheet's rows and what she says about a grade read off a paper (src/app/gradesheet.js, src/grades.js)
    'sheetRows', 'appScored', 'appShots', 'rowGraded', 'splitReads', 'readKey', 'readingDoubt', 'quietReads', 'paperScore', 'rivalReads', 'paperBytes', 'fileIn',
    // a paper's pages drawn as an assistant or the same-score view sees them (src/app/claude.js sharePage, shareDocs)
    'sharePage', 'shareDocs', 'classCommon', 'nameFreeText', 'shareOpts', 'nameFindOn',
  ], "// the Grade sheet's choices, which the current app keeps in module variables: read and set from the Grades tab\nexport function sheetSet(o) { if ('all' in o) sheetAll = !!o.all; if ('found' in o) sheetFound = !!o.found; if ('out' in o) sheetShowOut = !!o.out; }\nexport const sheetNow = () => ({ all: sheetAll, found: sheetFound, out: sheetShowOut });\n", [], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gopen'], ['num', 'inside']],
  ['greport', [
    // the opening report (src/intake.js openingFacts, checkStack): what opened, what didn't and why, who has nothing, and anything odd
    'openingFacts', 'checkStack', 'checkFile', 'repHead', 'zipSay', 'troubleOf', 'troubleText', 'hash', 'textOf',
    // files sorted to students by the names in their file names (src/app/bringin.js sortGuess, guessAmong: Bring in files, Match files to a roster)
    'sortGuess', 'guessAmong', 'nameWords',
  ], '', ['drop'], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gopen'], ['num', 'inside']],   // drop: only ever rtfText's own counter here
  ['gfiles', [
    // a student's files changed on the marking screen (src/app/kept.js addFiles, src/app/replace.js, src/app/bringin.js bringIn):
    // what a file added, removed, brought back or replaced does to the student, and how files are sorted to students by name
    'goneNow', 'markCount', 'replacedOf', 'freshRows', 'guessNewName', 'fileShown', 'sortTag', 'madeFromWord', 'setDocIn', 'gradeWords', 'wordsJoin', 'moveFileNow', 'gradeHasWork', 'pasteTextPdf', 'pasteClean', 'pasteName', 'outPages',
    // marks from other apps (src/imported.js): read off a file and made hers; what changes the file is in app/mark/change.js
    'impRead', 'impCount', 'gsFlatCheck', 'impKind',
    // splitting a scan (src/app/scansplit.js, src/scans.js): each page read as it comes, the page's turn and straightening, the
    // blank-page check, and what was decided going along with each student's new file; the dialog itself is app/mark/split.jsx
    'scanLook', 'scanDarken', 'spView', 'spXf', 'scanSplitSays', 'scanHint', 'scanHintsAll', 'scanBytes', 'spRange', 'spWho', 'spAll', 'spLight', 'splitIntoNames', 'rosterMatch', 'splitInk', 'scanRescans',
    // the strip above a scanned page (src/scans.js scanNote): Turn it, Straighten, Put back, Fix the lighting
    'scanTurn', 'scanStraighten', 'scanLight', 'scanLightBack', 'scanAsks',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gopen', 'greport'], ['num', 'inside']],
  ['gmedia', [
    // video and audio papers (src/video.js, src/app/media.js, src/app/readings.js): links and how they play, a kept video's id, a video
    // turned for one filmed sideways, transcripts read from what she pastes or made in this browser by the speech engine, notes pages
    'linkClean', 'linkOf', 'linkPlayer', 'linkTitle', 'linkHost', 'linkBytes', 'vidRef', 'drvRef', 'keptId', 'linkKey', 'vrotKey', 'vrotOf', 'frameTicks', 'fmtSize',
    'MEDIA_RX', 'VIDEO_RX', 'MIME', 'extOf', 'fmtTime', 'trLines', 'trText', 'trParse', 'trMakeable', 'transcribe', 'asrStop', 'asrStandIn',
    'notesPdf', 'npRows', 'npFileName', 'isNotes', 'notesFileOf', 'NP_TAIL', 'vidBytes', 'sameVideo',
    // clips: a part of a video to show the class, two times and a label kept in batch.clips (src/video.js clipStrip, clipShow)
    'clipSecs', 'clipFrame', 'clipSpan', 'clipsOf', 'clipFile',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw']],
  ['gnotes', [
    // typed notes (src/typednotes.js): the page she types on, drawn from the blocks and read back by walking it, the bar, the margin's
    // times and marks, Enter, a paste read from an inert copy, each change one undo step; and the Timer's clock for a talk given live
    // (src/sidepane.js). The listeners that src/typednotes.js puts on the page are the new screen's (app/mark/typed.js).
    'tnDraw', 'tnLoad', 'tnPaint', 'tnMore', 'tnBar', 'tnGutter', 'tnShowTime', 'tnAllHid', 'tnApply', 'tnStyle', 'tnList', 'tnMark', 'tnIndent', 'tnHl',
    'tnTime', 'tnEnter', 'tnInsert', 'tnFromHtml', 'tnParse', 'tnText', 'tnSync', 'tnPos', 'tnSetPos', 'tnRestore', 'tnReadAll', 'tnBack', 'tnPut', 'tnSnap',
    'tnStored', 'tnHidden', 'tnTimesOn', 'tnBackOn', 'tnSizeOf', 'tnHead', 'TN_SIZE', 'tnView',
    'spClockOf', 'spClockMs', 'spClockGo', 'spTalk',
  ], `// The page the notes are drawn in, and what gives a new paragraph its time (a playing video, or the Timer): the screen hands them in.
let tnHostEl = null, tnNowFn = () => null;
export const tnUse = o => { if ('host' in o) tnHostEl = o.host; if ('now' in o) tnNowFn = o.now; };
const tnHost = () => tnHostEl;
const tnEd = () => (tnHostEl ? tnHostEl.querySelector('.tned') : null);
const tnNow = st => tnNowFn(st);
// The blocks on the page, read and set by the screen's listeners (src/typednotes.js sets them from its own).
export const tnGetL = () => tnL;
export const tnSetL = v => { tnL = v; };
export const tnGetSt = () => tnSt;
export const tnQuietSet = v => { tnQuiet = v; };
export const tnIsQuiet = () => tnQuiet;
export const tnRngSet = r => { tnRng = r; };
`, ['tnHost', 'tnEd', 'tnNow'], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gmark', 'gmedia']],
  ['ggroup', [
    // group work (src/groups.js): partners put together on one paper, left again, the way a group is graded (one grade, a group score
    // adjusted for one partner, or own scores with shared notes), each change put back whole by its snapshot; and a scan's shared pages
    'groupAdd', 'groupSync', 'groupLeave', 'groupSetOwn', 'groupSnapOf', 'groupMates', 'groupNames', 'groupFromSplit', 'splitMates', 'shareCopies', 'copyFrom', 'groupPaper',
    'adjReset', 'adjName', 'adjSay',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gmark']],
  ['gcalc', [
    // the calculator (src/app/calc.js): its own small reader of sums (no eval), the keys it takes, and the words on a score sticker
    'calcEval', 'calcFmt', 'calcKeyOf', 'stickerText',
  ], '', [], ['gcore']],
  ['gsnip', [
    // a screenshot (src/snip.js): one page drawn fresh from its file with name covers painted in, the area's rectangle, and the
    // picture put on the clipboard (or saved where the browser can't copy pictures); the layer and the area picture are the screen's
    'snipPage', 'snipRect', 'copyPicture', 'canvasPng', 'nameFindOn', 'fileRx',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw']],
  ['gword', [
    // a Word paper on the marking screen (src/app/word.js, src/wordnotes.js): drawn from its own XML, typed in, cells shaded, boxes
    // ticked, comments named Teacher added and taken off, and the file written back; the screen around it is the new app's
    'openWord', 'wordBytes', 'renderWord', 'wApplyPara', 'wToggle', 'wShadeCell', 'CELL_COLORS', 'wordScore', 'wordCanPdf',
    'wCommentAdd', 'wCommentDrop', 'wCommentSet', 'wCommentEls', 'wCommentText', 'wCommentMap', 'wPickWords', 'wId',
    'wComments', 'wCommentsKeep', 'wSplitSpan', 'wNotesPaint', 'wCommentState', 'wCommentPut',
    // scoring on her own Word rubric (src/app/wordrubric.js): the boxes read as a rubric, the score they give, the Total line written in
    'rubricModel', 'rubricScore', 'isShaded', 'RUB_HL', 'fillTotalBlank', 'wordLineHers', 'rubricToGrade', 'wordScoreGone', 'scaleDiffers',
    'wordTabOn', 'tryOfFile', 'liftStatus', 'ownGrade', 'hasOwnScore', 'wordFound', 'wordTableRead', 'readKey', 'rubricKey',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw'], ['num', 'inside']],
  ['gsetup', [
    // Rubric setup (src/rubrics.js, src/goals.js, src/rubricup.js): what each score means kept tidy, the learning goals a row can be
    // tagged with, and rows read out of a rubric she brings in (Word or PDF); the dialog and its one undo step are the new app's
    'tidyLevels', 'levelIn', 'goalList', 'goalById', 'goalName', 'goalsTidy', 'ruFromWord', 'ruFromPdf', 'rubricRowsInto',
    // an IB MYP class's task (src/ib.js): the class's criteria, the ones this task assesses, and its levels in the list and on a stamp
    'classWay', 'ibCrit', 'IB_TOP', 'ibTaskClass', 'ibTaskLevels', 'ibListSay', 'ibStampText',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gword']],
  ['ginsight', [
    // Insights > Consistency (src/insight.js): whether her scores drifted as she went, read the same way, rubric row by row, and
    // the papers that share a score; the chart, the list and the side-by-side pages are the new app's
    'consData', 'driftRead', 'rowDrifts', 'roughly', 'roughGap', 'roughStep', 'DRIFT_MIN', 'DRIFT_SURE', 'sameLabel',
    // Past work beside this one (src/insight.js): other downloads' scores and comments for this student, matched through the roster
    'histLoad', 'histFind', 'histHas', 'pastScore', 'workTime',
    // Only this student's Other work (src/people.js classWork, read in mark/solowork.jsx): the kept downloads, their class, the roster match
    'earlierWork', 'hasWork', 'pastClass', 'rosterPairs', 'nameFit', 'nameNear',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gopen', 'gexport'], ['average']],
  ['gnames', [
    // hiding names while marking and Check the covers (src/app/anon.js, src/app/claude.js checkCovers, src/insight.js cover*, src/names.js):
    // the shuffled order, which papers she has looked at, her own cover boxes and the ones she took off, and what the name search found;
    // the switch, the dialog and the page she boxes on are the new app's, and saving goes through the marking screen
    'anonShuffle', 'coverList', 'coverOk', 'coverMark', 'coverAgain', 'coverName', 'coverFirst', 'coverLine', 'boxKey', 'shareState', 'sameSpot',
    'findNames', 'nameFlag', 'nameFlagged', 'namesLooking', 'wordNoName', 'stillCounting', 'ensureCounts', 'anonCovers',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gopen', 'greport', 'gexport']],
  ['gshare', [
    // Share with your assistant (src/app/claude.js makeSharePackage, parseFeedback; src/marksout.js; src/insight.js SHARE_ASK): the ZIP of
    // papers as pictures under random codes with names covered, the Marks only file, and reading the reply back by code. The dialog
    // is the new app's (app/mark/share.jsx); the assistant's name comes from the screen (aiSay, handed in with use)
    'makeSharePackage', 'parseFeedback', 'codeOf', 'marksFileText', 'makeMarksFile', 'marksOpts', 'marksEmpty', 'SHARE_ASK', 'MARKS_ASK', 'shareDocs',
  ], '', [], ['gcore', 'ganon', 'gpaint', 'gdraw', 'gopen', 'greport', 'gexport', 'gnames']],
  ['gquiz', [
    // Quick mark (src/quiz.js, src/ib.js ibQz*): a paper quiz's boxes, each answer cut from its page, the marks given on the paper
    // and the total stamped; the boxes editor, the cards and their keys are the new app's
    'QZ_PAD', 'QZ_HOW', 'QZ_KIND', 'QZ_ANS', 'QZ_AT', 'quizOn', 'quizMax', 'quizLabel', 'qzHow', 'qzByPts', 'qzSteps', 'qzWordsOk', 'qzWordsMine', 'qzWordsAll', 'qzStepWords', 'qzWord',
    'quizPages', 'quizMarks', 'quizCount', 'quizPart', 'quizSum', 'quizWho', 'qzDoc', 'qzClose', 'qzForget', 'qzShift', 'qzSz', 'qzOwn', 'qzSpot', 'qzCropKey',
    'qzPage', 'qzRect', 'qzCut', 'qzCrop', 'qzPageSize', 'quizSet', 'quizScore', 'qzLook', 'qzPaper', 'qzAnsMode', 'qzAnsText', 'qzAnsWant', 'qzAnsAt', 'qzAnsSpot',
    'qzAnsOld', 'qzMoved', 'qzAnsLab', 'qzAns', 'qzAnsOf', 'qzTotal', 'qzRedoPaper', 'qzDropGone', 'qzNoteOf', 'qzNoteSet', 'qzMarkInk', 'qzAnswerPic',
    'ibQzOn', 'ibQzOf', 'ibQzUsed', 'ibQzMax', 'ibQzRaw', 'ibQzTable', 'ibQzLevel', 'ibQzEven', 'ibQzParts', 'ibQzScore', 'ibQzSay',
  ], "// the papers' documents are let go once the answers being cut from them are done, so a cut under way isn't cancelled\nexport const qzLetGo = () => qzQueue.then(() => qzClose());\n", [], null],
  ['gex', [
    // strong examples from a paper (src/examples.js): one Quick mark answer cut from the clean page with every cover painted in, the
    // pages of a paper that can be kept, the score written on a picture; the boxes, the dialog and the saving are the new app's
    'exAnswerPic', 'exCovers', 'exItems', 'exScoreText', 'exScoreMarks', 'exScoreOn', 'exScoreTop', 'exJpg', 'coverRx', 'exWho', 'exFrom', 'exTitleNow',
  ], '', [], null],
  ['gqmake', [
    // A quiz made here (src/quizmake.js, src/quizread.js): typed questions printed with bubbles and a code on each page, the code
    // read back to send each scanned page to its student, and the bubbles read and scored; the maker, the print window and the
    // answers to check are the new app's
    'QMK_T', 'QMK_L', 'qmkNew', 'qmkNew0', 'qmkPts', 'qmkLetters', 'QMK_CSS', 'qmkBits', 'qmkQ', 'qmkPageHtml', 'qmkPages', 'qmkLayout', 'qmkBoxes',
    'QR_REG', 'qrGrey', 'qrFind', 'qrH', 'qrMean', 'qrRing', 'qrCode', 'qrPageCode', 'qrSplitPage', 'qrSplitSays', 'qrStudent', 'qrDecide', 'qzAutoLetters', 'qrScoreOf',
  ], '', [], null],
  ['gways', [
    // the teacher's usual way of grading (src/app/library.js GRADE_WAYS, meGrade): what a new assignment starts with, read from the
    // library the settings screen has in hand (useLib), not the marking screen's
    'GRADE_WAYS', 'gradeWay', 'meGrade', 'ME_OLD',
  ], `let lib = { me: null };
export const useLib = l => { lib = l || { me: null }; };
`, ['lib'], ['gcore']],
  ['gpaper', ['queuePapers'], '', [], []],   // same atomic paper replacement in either app
  ['gkept', [
    // where each kept download stands and Today's groups (src/app/screens.js keptState, keptBack; src/app/kept.js cardOfKept;
    // src/today.js homeGroups; src/shell.js classLeft), for Home and the sidebar, read from the library and kept rows they are
    // handed (useKept), not the marking screen's
    'keptState', 'keptBack', 'cardOfKept', 'homeGroups', 'classLeft',
  ], `let lib = { classes: [], loose: { units: [] } }, keptMeta = new Map();
export const useKept = (l, k) => { lib = l; keptMeta = k; };
`, ['lib', 'keptMeta'], ['gcore']],
  ['gbook', [
    // the gradebook (src/book.js): its columns read from saved work and typed scores, each cell, each term, the weighted term grade
    // with extra credit, and a typed score parsed and put the way the current app puts it; the table and its keys are the new app's
    'BK_TYPES', 'bkConf', 'bkCats', 'bkType', 'bkIsType', 'bkIsDef', 'bkLabel', 'bkTermOf', 'bkMean', 'bkCellOf', 'bkTypedCell', 'bkLoad', 'bkClassCols', 'bkCounts', 'bkGrade', 'bkXcTo', 'pastScore',
    'bkTabs', 'bkTermNow', 'bkClassAvg', 'bkBands', 'bkGroups', 'bkCountTypes', 'pctAvgText', 'bkParse', 'bkCellVal', 'bkColMax', 'bkPut', 'typedStamp', 'isoDay', 'bkDay', 'BK_DEF', 'rosterPairs', 'bkTypeUse',
    // IB classes (src/ib.js): an MYP class's criteria, boundaries, evidence and the level she sets; a DP class's 1 to 7 and predicted grades
    'IB_TOP', 'IB_BANDS', 'IB_GROUPS', 'IB_WAYS', 'IB_BOUNDS_DP', 'ibLetter', 'classWay', 'ibGroup', 'ibGroupCrit', 'ibBoundsFor', 'ibBoundsClean', 'ibCrit', 'ibBounds', 'ibGradeOf', 'ibLevel', 'ibBandName', 'ibTerm', 'ibEvidence', 'ibConf', 'ibCols', 'ibEvFor', 'ibMid',
    // missing work (src/missing.js): who owes what, and who was reminded
    'MIS_WORDS', 'misConf', 'misCols', 'misOwes', 'misByStu', 'misByCol', 'misNudge', 'misLate', 'misDue',
    // the roster (src/app/screens.js, src/people.js, src/attend.js): a pasted list read, and a student's details and days kept through an edit
    'mbParts', 'mbSorted', 'MB_ORDERS', 'parseRosterRows', 'keepInfo', 'keepAtt', 'infoOf', 'setInfo', 'blankInfo', 'attDays', 'attCount', 'attOf', 'attNote', 'classNewWay',
    // attendance (src/attend.js): a day taken, one student set, a day cleared, the day before or after on the class's timetable;
    // seating (src/seating.js): the room, who sits where, kept in a seat; the name picker's groups (src/pickshare.js)
    'ATT_WAYS', 'attRec', 'attDayOk', 'attSet', 'attTake', 'attClear', 'attDayCount', 'attUnknown', 'attMeets', 'attStep', 'csvSafe',
    'SEAT_ROOMS', 'SEAT_MAX_W', 'SEAT_MAX_H', 'seatXY', 'seatKeys', 'seatRoom', 'seatOf', 'seatSave', 'seatList', 'seatFill', 'seatPut', 'seatSetRoom',
    'pkNice', 'pkShort', 'pkShuffle', 'pkCount', 'pkGroups',
    // missing-work reminders (src/missing.js): one student's email, one to everyone who owes an assignment, the link, reminded today
    'misDraft', 'misGroup', 'misHref', 'misPlain', 'misEmail', 'misLine', 'misFill', 'misClassName', 'rptCall',
    // learning goals (src/goals.js): each goal's percent for each student and the class, from the rows and questions tagged with it
    'goalList', 'goalData', 'GOAL_LOW',
    // report comments (src/reports.js): what the gradebook knows about a student this term, and a draft from her own sentences
    'RPT_WORDS', 'RPT_SLOTS', 'RPT_PROS', 'RPT_LEN', 'rptConf', 'rptEntry', 'rptPut', 'rptPro', 'rptFacts', 'rptDraft', 'rptText', 'bkScored', 'bkIn', 'ibLvAt', 'ibPredOf',
    // linked classes (src/linked.js): sections of one course, copies of one assignment, and the cards made twice that look alike
    'lkKey', 'lkSibs', 'lkTwins', 'lkCopy', 'lkJoin1', 'lkLev', 'lkLike', 'lkSuggest',
    // charts (src/classpage.js): rubric rows across the summatives, for the class and one student
    'chRowAvgs', 'chSums', 'chRowTop',
  ], `// The class page hands in which class the gradebook is on (src/book.js keeps it in bk.cls); saving is the screen's, through
// students/write.js: what the lifted code changes is the library it was handed inside saveLibrary.
export const bkUse = o => Object.assign(bk, o);
// Its own library, setup and kept rows (bookUse), so a class page or Home reading the book never changes the marking screen's.
let lib = { classes: [], loose: { id: '', units: [] } }, setup = null, keptMeta = new Map();
export const bookUse = o => { if ('lib' in o) lib = o.lib; if ('setup' in o) setup = o.setup; if ('keptMeta' in o) keptMeta = o.keptMeta; };
// A retake's counting rule (gcore retakeRule) is read from the library: this one, for just the moment of the call.
import { withTries as coreTries, state as coreState, set as coreSet } from './gcore.js';
const withTries = (...a) => { const was = coreState().lib; coreSet.lib(lib); try { return coreTries(...a); } finally { coreSet.lib(was); } };
const saveLib = () => {}, bkSaveLib = () => {}, renderLib = () => {}, seatDraw = () => {};
// The Planner's timetable as attendance reads it (src/today.js plan: { classes: [{ name, meets: [{ dow }] }], daysOff: [{ date }] }), handed in by the page.
let plan = null;
export const planUse = p => { plan = p; };
`, ['lib', 'setup', 'keptMeta', 'withTries', 'saveLib', 'bkSaveLib', 'renderLib', 'seatDraw', 'plan'], ['gcore']],
  ['gtodo', [
    // To do (src/todo.js): her lines and their categories, a typed line read for its day, class, student and School people, a
    // repeating line's next day, the groups by day, and each change saved the way the current app saves it (tdSave keeps lib.todo
    // tidy); the page, the week and the lines the app adds from saved work are the new app's (app/todo/, crossings.js)
    'TD_CAT0', 'TD_DAY', 'tdData', 'tdSave', 'tdItems', 'tdItem', 'tdPut', 'tdAutoPut', 'tdCats', 'tdCat', 'tdGuess', 'tdCatOf', 'tdCatSave', 'tdCatPut', 'todoCatAdd', 'todoCatMove',
    'tdToday', 'tdAt', 'tdAdd', 'tdGap', 'tdNextMon', 'tdWordDay', 'tdReadDay', 'tdKey', 'tdReadWho', 'tdReadPpl', 'todoRead', 'todoAdd', 'tdNext', 'todoTick', 'tdGroups', 'tdSort', 'tdDoneToday',
  ], `// The library she is changing (inside students/write.js saveLibrary), the timetable for "each time this class meets", and the
// people on the School page, handed in by the page. Saving is the page's: tdSave changes lib.todo of the library handed in.
let lib = { classes: [], loose: { id: '', units: [] } }, plan = null, people = [];
export const todoUse = o => { if ('lib' in o) lib = o.lib; if ('plan' in o) plan = o.plan; if ('people' in o) people = o.people || []; };
const saveLib = () => {}, todoRender = () => {}, schPeople = () => people;
`, ['lib', 'plan', 'saveLib', 'todoRender', 'schPeople', 'setup'], []],
  ['gcount', [
    // Papers marked today (src/focus.js fcSeen, fcGain, fcCame): what each save of work tells the timer's log, and a running session,
    // so a paper counts only when it is marked, wherever. Small, apart from the timer: students/write.js loads it with a save.
    'fcSeen', 'fcGain', 'fcCame', 'fcLog', 'fcLogSet', 'fcToday', 'fcMon', 'fcRun', 'fcPut', 'fcOwnRun', 'FC_P0', 'FC_KEY', 'fcDone', 'fcKnown', 'fcPapersOf', 'fcPapersBy', 'fcFrom',
  ], `// The library, the kept rows (all of them, as they stand before this save) and the store, handed in by students/count.js.
import { useKept } from './gkept.js';
let lib = { classes: [], loose: { id: '', units: [] } }, keptMeta = new Map(), keptRead = false;
let store = { get: (k, d) => d, set: () => {}, del: () => {} };
export function countUse(o) { if ('lib' in o) lib = o.lib; if ('keptMeta' in o) { keptMeta = o.keptMeta; keptRead = true; } if ('store' in o) store = o.store; useKept(lib, keptMeta); }
const FC_ON = true;
`, ['lib', 'keptMeta', 'keptRead', 'store', 'FC_ON', 'useKept'], ['gkept']],
  ['gfocus', [
    // Focus and time (src/focus.js, src/tracker.js, src/gradeplan.js): the timer's settings and log, a session from start to its end and
    // break, papers counted only as they are marked (fcSeen, fcGain, fcCame on each save of work), the session goal, the time tracker's
    // days and sums, time added by hand, and the grading plan's free periods, due work and pace. The drawing is the new app's
    // (app/focus/); the music is engines/glofi.js, loaded when it plays.
    'FC_LENS', 'FC_BRKS', 'FC_AWAY', 'TK_IDLES', 'TK_PES', 'FC_DOWS', 'fcGoalMax', 'fcConf', 'fcConfSet',
    'fcPapersToday', 'fcSecsToday', 'fcWeekPapers', 'fcWeekMins', 'fcWeekPapersNow', 'fcGoalNow', 'fcGoalDay', 'fcRunSet', 'fcElapsed', 'fcIdle',
    'fcBusy', 'fcLeft', 'fcGot', 'fcN', 'fcClock', 'fcWorks', 'fcWork', 'fcPicked', 'fcSgSuggest', 'fcSgNow', 'fcSgN', 'fcSgMet', 'fcDaysTo', 'fcStart',
    'fcLesStart', 'fcPlanAdd', 'fcLesSecs', 'fcRecord', 'fcExt', 'fcPause', 'fcResume', 'fcMore', 'fcBreak', 'fcStop', 'fcClose', 'fcTick', 'fcTickOn', 'fcDrain', 'fcUp',
    'focusOn', 'fcS', 'fcFrac',
    'tkPlan', 'tkDay', 'tkPeriod', 'tkSum', 'tkDur', 'tkAsg', 'tkAddTime', 'tkCsvText', 'tkFlush', 'tkShare', 'tkMonday', 'tkYmd',
    'gpPaces', 'gpPaceN', 'gpKept', 'gpLeft', 'gpDue', 'gpSum', 'gpGaps', 'gpFreeNow', 'gpFreeLen', 'gpBack', 'gpPlanWeek', 'gpLesWorked', 'gpLesPace', 'gpAdd',
  ], `// What the lifted timer reads and writes, handed in by students/focus.js: the library (lib.me.focus is her settings), the kept rows, the
// timetable, and the store (gs.focus on the students side, gsp.focusRun, gsp.focusQ, gsp.planTime and gsp.timeCount on the planning
// side). What it calls that draws or moves between screens are the hooks (H), quiet until the new app hands its own in.
import { useKept } from './gkept.js';
import { todoUse } from './gtodo.js';
import { countUse } from './gcount.js';
let lib = { classes: [], loose: { id: '', units: [] } }, keptMeta = new Map(), keptRead = false, plan = null, LANG_LOCALE = undefined;
let store = { get: (k, d) => d, set: () => {}, del: () => {} }, canOpen = m => !!m && !!m.papers;
const H = { render() {}, clock() {}, title() {}, goTo() {}, lesOpen() {}, chime() {}, wake() {}, page() {} };
export function focusUse(o) {
  if ('lib' in o) lib = o.lib; if ('keptMeta' in o) { keptMeta = o.keptMeta; keptRead = true; } if ('plan' in o) plan = o.plan; if ('store' in o) store = o.store;
  if ('canOpen' in o) canOpen = o.canOpen; if ('locale' in o) LANG_LOCALE = o.locale; if ('hooks' in o) Object.assign(H, o.hooks);
  useKept(lib, keptMeta); todoUse({ lib, plan }); countUse({ lib, keptMeta, store });
}
// Something pressed, typed or scrolled (src/tracker.js tkLast): the new app's shell tells it.
export const fcActive = t => { tkLast = t; };
export const fcActiveAt = () => tkLast;
export const tkPending = () => tkPend;
export const tkCount = (k, secs) => { tkPend.g += secs; tkPend.a[k] = (tkPend.a[k] || 0) + secs; };
const FC_ON = true, tkReady = true, gpReady = true, batch = null, cur = 0, $ = () => ({ hidden: true });
const fcRender = () => H.render(), fcClockDraw = () => H.clock(), fcTitle = () => H.title(), fcGoTo = n => H.goTo(n), fcLesOpen = () => H.lesOpen();
const fcChime = () => H.chime(), fcAudioWake = () => H.wake(), tkPageRender = () => H.page(), renderProg = () => {}, routeNow = () => ({});
// a library saved before she was asked anything reads as the first teacher's words (src/app/library.js me), so a timer setting
// changed there keeps them rather than leaving only the timer's
const ME_OLD = { sys: 'ManageBac', unit: 'Atlas', scale12: true, ai: 'Claude' };
const me = () => lib.me || ME_OLD, meDrop = (k, v) => { const m = { ...me() }; if (v) m[k] = v; else delete m[k]; lib.me = m; };
// The music's moods, by id (derived from src/lofi.js LOFI_STYLES by next/build.js): fcConf only checks a mood is one.
${LOFI_MOOD_IDS}
const tr = s => s;
`, ['lib', 'keptMeta', 'keptRead', 'plan', 'LANG_LOCALE', 'store', 'canOpen', 'FC_ON', 'tkReady', 'gpReady', 'batch', 'cur', '$', 'fcRender', 'fcClockDraw', 'fcTitle',
    'fcGoTo', 'fcLesOpen', 'fcChime', 'fcAudioWake', 'tkPageRender', 'renderProg', 'routeNow', 'ME_OLD', 'me', 'meDrop', 'LOFI_STYLES', 'tr', 'useKept', 'todoUse', 'countUse', 'once'], ['gkept', 'gtodo', 'gcount']],
  ['gpanel', ['stpPanelRecord', 'stpPanelWidth'], '', [], []],
  ['gstp', [
    // My setup (src/setupin.js): a setup pasted back from an assistant read key by key, never running anything and never taking a
    // student in (stpParse, stpRead); the Planner's timetable with its classes and calendar laid over (stpPlanNext); this teacher's
    // setup copied out in the same format (stpExport); and the prompt that describes the format (stpPrompt). The preview, bringing it
    // in and undo are the new app's (app/setup/).
    'stpParse', 'stpRead', 'stpPlanNext', 'stpExport', 'stpPrompt', 'stpKey', 'STP_V', 'stpApply', 'stpUndo', 'stpUndoRec', 'stpMarkNow', 'stpTodoNext', 'stpIbChanges', 'stpOwnTypes', 'stpPersonHere',
    // what the preview compares with (the new app's own words, app/setup/diff.js)
    'me', 'meGrade', 'bkConf', 'retakeRule', 'savedRubrics', 'goalList', 'fcConf', 'tdCats', 'TD_CAT0', 'tabsKept', 'attOn', 'stpPlanGet', 'sysName', 'unitLinkName', 'mbOrder', 'mbOf', 'BK_TYPES', 'CLASS_TABS', 'STP_LAYOUTS', 'lkKey', 'stpMonday', 'aiUrlClean', 'GP_DAYS', 'gradeWay',
  ], `// What My setup reads, handed in by app/setup/stp.js (stpUse): the library, the students' store, her saved comments, the School
// page's people and spots, and how points are coloured and the student list shown.
let lib = { classes: [], loose: { id: '', units: [] } }, bank = [], ptsInk = '', listPts = false, people = [], roles = null, setup = null;
let store = { get: (k, d) => d, set: () => {}, del: () => {} };
export function stpUse(o) { if ('lib' in o) lib = o.lib; if ('bank' in o) bank = o.bank || []; if ('store' in o) store = o.store; if ('ptsInk' in o) ptsInk = o.ptsInk || ''; if ('listPts' in o) listPts = !!o.listPts; if ('people' in o) people = o.people || []; if ('roles' in o) roles = o.roles || null; }
const schPeople = () => people, schNow = () => ({ roles }), go = () => {}, saveLib = () => {};
const tr = s => s; // The setup screen supplies its translated undo result.
// What bringing a setup in does that is the page's: the School page's people (H.school(fn) changes them), the Planner's timetable
// (H.planPut), and what the page says (H.said). Quiet until the page hands its own in.
const H = { school() {}, async planPut() {}, said() {} };
export const stpHooks = o => Object.assign(H, o);
// what the engine was handed, for the preview
export const libNow = () => lib, bankNow = () => bank;
const schChange = f => H.school(f), stpPlanPut = s => H.planPut(s), stpAfter = () => {}, toast = s => H.said(s), bankJob = () => Promise.resolve(), bankRead = () => {}, batch = null, fcCardRender = () => {}, fcRender = () => {}, listDraw = () => {}, renderPage = () => {}, once = () => {};
// only words in the lifted text ("a few pages", a local cur), never the marking screen's
const cur = 0, pages = [];
`, ['lib', 'bank', 'ptsInk', 'listPts', 'people', 'roles', 'setup', 'store', 'schPeople', 'schNow', 'go', 'saveLib', 'cur', 'pages', 'H', 'schChange', 'stpPlanPut', 'stpAfter', 'toast', 'bankJob', 'bankRead', 'batch', 'fcCardRender', 'fcRender', 'listDraw', 'renderPage', 'once', 'tr'], ['gpanel']],
  ['gyear', [
    // a new school year (src/newyear.js): the year's names and its file's name, what is about a student, and the next year's library
    // (the same classes, units and cards, with no student in them unless the class lists are kept). The box and the steps are whole/'s.
    'nyLib', 'nyNames', 'nyAbout', 'nyStrip', 'nyDay', 'nyLabel', 'nyNext', 'nyGuess', 'nyFileName', 'NY_YEAR_ONLY',
  ], `// The library the year's name is guessed from, handed in by whole/newyear.js (yearUse).
let lib = { classes: [], loose: { id: '', units: [] } };
export const yearUse = l => { lib = l || lib; };
`, ['lib', 'setup'], []],
  ['glofi', [
    // lo-fi music while a session runs (src/lofi.js): made in the browser as it plays, nothing fetched
    'LOFI_STYLES', 'lofi', 'lofiCompose', 'lofiPlay', 'lofiPause', 'lofiNext', 'lofiStop', 'lofiVolume', 'lofiStyle', 'lofiAmb', 'lofiRender',
  ], '', [], []],
  // the QR code of this page's own address for Use on your phone (src/qr.js)
  ['gqr', ['qrSvg'], '', [], []],
  ['gbki', [
    // a gradebook imported from a spreadsheet (src/bookimport.js): the file read (CSV, TSV, Excel or pasted cells), its rows and
    // columns found, each column matched to an assignment already in the class, a category to a type; the screen is the new app's
    'bkiParse', 'bkiXlsx', 'bkiCell', 'bkiDate', 'bkiWide', 'bkiRead', 'bkiGuess', 'bkiFit', 'bkiMatch', 'bkiCatGuess', 'BKI_SUM', 'normName', 'gcRead', 'gcNameOf',
  ], "// the teacher's types as the class page's gradebook reads them (gbook's own library), not a copy reading the marking screen's\nimport { bkCats } from './gbook.js';\n",
  // given: bkCats from gbook; mis, te and td only look used (a local td, the word "mis" in a pattern)
  ['bkCats', 'mis', 'te', 'td'], ['gcore', 'gbook']],
];
function writeGrading() {
  const { lift } = require('./tools/lift.js');
  const head = '// MADE BY next/build.js FROM the grading page\'s source (next/tools/lift.js). Do not edit: change the source and build again.\n/* eslint-disable */\n';
  const names = Object.keys(GRADING_STATE);
  const core = "import { store, kdo, kget, idbDo } from './gstore.js';\n" + names.map(n => 'let ' + n + ' = ' + GRADING_STATE[n] + ';').join('\n') + '\n' +
    Object.entries(GRADING_STUBS).map(([n, v]) => 'const ' + n + ' = ' + v + ';').join('\n') + '\n' +
    '// The open work, handed in by the marking screen: use({ batch, setup, lib, … }). Only the names above.\n' +
    'export function use(o) {\n' + names.map(n => "  if ('" + n + "' in o) " + n + ' = o.' + n + ';').join('\n') + '\n}\n' +
    'export const state = () => ({ ' + names.join(', ') + ' });\n' +
    '// A later module that assigns one of these (the marking code clears what is picked) calls its setter instead; see setters() below.\n' +
    'export const set = { ' + names.map(n => n + ': v => (' + n + ' = v)').join(', ') + ' };\n';
  const declared = [...names, 'store', 'kdo', 'kget', 'idbDo', ...Object.keys(GRADING_STUBS)], made = {}, texts = {}, needs = {};
  const sticker = Object.fromEntries(fs.readdirSync(path.join(ROOT, 'src/stickers')).filter(f => f.endsWith('.webp')).sort().map(f => [f.slice(0, -5), f]));
  // The decoder's licence (LGPL) travels with it, as it does in the current app's page.
  const heif = path.join(ROOT, 'node_modules', 'libheif-js');
  writeIf('src/engines/heic-license.js', '// MADE BY next/build.js FROM node_modules/libheif-js. Loaded with the decoder, never on its own.\nexport default ' + JSON.stringify('libheif-js ' + require(path.join(heif, 'package.json')).version + ': libheif (https://github.com/strukturag/libheif), libde265 (https://github.com/strukturag/libde265), built by https://github.com/catdad-experiments/libheif-js\n' + fs.readFileSync(path.join(heif, 'libheif-wasm', 'LICENSE'), 'utf8')) + ';\n');
  writeIf('src/engines/stickers.js', '// MADE BY next/build.js FROM src/stickers/. Each sticker is its own file, fetched when a page with stickers is drawn.\n' +
    Object.entries(sticker).map(([k, f], i) => 'import s' + i + " from '../../../src/stickers/" + f + "';").join('\n') + '\n// The bundler gives each file a name next to this chunk; the page is a folder up, so each is read from where this module is.\nconst at = f => new URL(f, import.meta.url).href;\nexport default { ' + Object.keys(sticker).map((k, i) => JSON.stringify(k) + ': at(s' + i + ')').join(', ') + ' };\n');
  for (const [file, roots, preamble = '', given = [], uses = null, real = []] of GRADING) {
    // uses: the earlier modules this one may import from (all of them when not given). Anything else it needs it lifts for itself,
    // so a part loaded on its own (the marking tools) doesn't bring a module it barely uses (opening a download).
    const may = uses ? declared.filter(n => !made[n] || uses.includes(made[n])) : declared;
    let out = lift({ files: 'grading', scoped: true, roots, deny: GRADING_DENY, ignore: GRADING_LOCAL.filter(n => !real.includes(n)), given: [...may, ...given], header: '', preamble: '' });
    out = engineWords(file, out);
    if (file === 'gmark') {
      // The direct link and a full save must describe the same student.
      // Lift saveNow's own serializer once, including scan and import rules.
      const loop = '  for (const st of batch.students) {\n', key = 'data.s[st.key] = ';
      const start = out.indexOf(loop, out.indexOf('function saveNow(')), end = out.indexOf('  }\n  data.scan = scanSave();', start);
      const student = out.slice(start + loop.length, end);
      if (start < 0 || end < 0 || student.split(key).length !== 2) throw new Error('lift: student save changed');
      out = out.slice(0, start) + loop + '    const r = studentRecord(st); if (r) data.s[st.key] = r;\n' + out.slice(end)
        + '\nfunction studentRecord(st) {\n' + student.replace(key, 'return ').replace(/^  /gm, '') + '}\n';
      (needs[file] ||= new Set()).add('studentRecord');
    }
    if (file === 'gnotes') {
      // actStep swaps its callbacks on redo. Give both directions the
      // same mutable snapshot so incoming lines can be rebased on either
      // stack without changing the typed-notes editor or stored record.
      const before = 'const before = JSON.stringify(st.grade.tn || null); let after = before;';
      const step = "const u = actStep(() => { after = JSON.stringify(st.grade.tn || null); put(before); }, () => put(after), 'typed notes');";
      if (!out.includes(before) || !out.includes(step)) throw new Error('lift: typed notes undo changed');
      out = out.replace('  ' + before + '\n', '').replace(step, [
        'const swap = () => { const next = JSON.stringify(st.grade.tn || null); put(swap.before); swap.before = next; };',
        'swap.before = JSON.stringify(st.grade.tn || null); swap.notes = st;',
        "const u = actStep(swap, swap, 'typed notes');",
      ].join('\n  '));
    }
    const own = [...out.matchAll(/^(?:async )?function\*? ?(\w+)|^(?:const|let|var) (\w+)/gm)].map(m => m[1] || m[2]);
    // const a = 1, b = 2 on one line declares b too (as lift.js reads it), so a later module imports b instead of declaring the line again
    const { depthOf } = require('./tools/lift.js');
    for (const ln of out.split('\n')) if (/^(?:const|let|var) /.test(ln)) for (const x of ln.matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=(?!=|>)/g)) if (depthOf(ln.slice(0, x.index)) === 0 && !own.includes(x[1])) own.push(x[1]);
    // a name right after a dot is a property, except after a spread (...vpDraw(…))
    const used = may.filter(n => !given.includes(n) && new RegExp('(?<![\\w$])(?<![^.]\\.)' + n.replace(/\$/g, '\\$') + '(?![\\w$])').test(out));
    const imports = {};
    for (const n of used) { const from = file === 'gcore' ? null : (made[n] || 'gcore'); if (from && from !== file) { (imports[from] ||= []).push(n); (needs[from] ||= new Set()).add(n); } }
    // a name the module declares for itself in its preamble (given) is its own: assigning it is not gcore's setter
    if (file !== 'gcore') out = setters(out, names.filter(n => !given.includes(n)));
    let pre = file === 'gcore' ? core : Object.entries(imports).map(([f, l]) => 'import { ' + l.join(', ') + " } from './" + f + ".js';").join('\n') + '\n';
    if (file === 'gcore') pre += 'export { ' + names.join(', ') + ', store, kdo, kget, idbDo, ' + Object.keys(GRADING_STUBS).join(', ') + ' };\n';
    else if (/(?<![.\w$])set\./.test(out)) pre = pre.replace(/^import \{ ([^}]*) \} from '\.\/gcore\.js';/m, (m, l) => "import { " + l + ", set } from './gcore.js';") || pre;
    if (file !== 'gcore' && /(?<![.\w$])set\./.test(out) && !/import \{[^}]*\bset\b[^}]*\} from '\.\/gcore\.js'/.test(pre)) pre = "import { set } from './gcore.js';\n" + pre;
    // The one change to what is lifted: the current app has the decoder in its page, so heicToPdf reads it at once; here it is
    // fetched when the first iPhone photo arrives, so heicToPdf waits for it (an await on the same call, in an async function).
    if (file === 'gopen') { const n = out.split('const lib = heicLoad(),').length - 1; if (n !== 1) throw new Error('lift: heicToPdf changed'); out = out.replace('const lib = heicLoad(),', 'const lib = await heicLoad(),'); }
    out = head + preamble + pre + out;
    for (const n of own) { if (made[n]) continue; made[n] = file; declared.push(n); }
    texts[file] = { out, roots };
  }
  // A module may not assign a name it imports from another lifted module (only gcore's state has setters): that throws when it runs.
  for (const [file, { out }] of Object.entries(texts)) for (const m of out.matchAll(/^import \{ ([^}]*) \} from '\.\/(g\w+)\.js';$/gm)) {
    if (m[2] === 'gcore') continue;
    const rest = out.slice(m.index + m[0].length), q = n => n.replace(/\$/g, '\\$');
    for (const n of m[1].split(',').map(x => x.trim())) if (!new RegExp('\\b(?:const|let|var)\\s+(?:[^;]*?[,\\s])?' + q(n) + '\\s*[=,;]').test(rest) && new RegExp('(?<!(?:const|let|var)\\s+)(?<![\\w$.])' + n.replace(/\$/g, '\\$') + '\\s*(?:[-+*/|&]?=(?!=)|\\+\\+|--)').test(out.slice(m.index + m[0].length))) throw new Error('lift: ' + file + ' assigns ' + n + ', which belongs to ' + m[2]);
  }
  for (const [file, { out, roots }] of Object.entries(texts)) {
    const coreOut = [...names, 'store', 'kdo', 'kget', 'idbDo', ...Object.keys(GRADING_STUBS)];
    const extra = [...(needs[file] || [])].filter(n => !roots.includes(n) && !(file === 'gcore' && coreOut.includes(n)));
    writeIf('src/engines/' + file + '.js', extra.length ? out + 'export { ' + extra.join(', ') + ' };\n' : out);
  }
}
// The engines' own words in the language. The current app put what its engines draw into the language in two ways: drawn text
// (the feedback page, a notes page, an answer note) through tr(s), and the rest (the typed notes' bar, "Paper 3", a printed quiz)
// by watching the page. Here tr is gcore's, which app/engine-lines.js sets to look each line up by its English (next/lang/engine.en.json),
// and the words that went the second way are wrapped in tr(...) as they are lifted. Each change names the text it expects, and the
// build stops when the source no longer has it, so a change there can't leave words in English unnoticed.
const ENGINE_TR = {
  // a paper while names are hidden, and a student's second paper in Check the covers
  ganon: [["anonOn() ? 'Paper ' + (anonPos(i) + 1) : st.key", "anonOn() ? tr('Paper ' + (anonPos(i) + 1)) : st.key"]],
  gnames: [["(k ? ' (paper ' + (k + 1) + ')' : '')", "(k ? ' ' + tr('(paper ' + (k + 1) + ')') : '')"]],
  // Past work beside this one: a download whose name is gone
  ginsight: [["m.name || 'An earlier download'", "m.name || tr('An earlier download')"]],
  // Quick mark: the usual words for a question's steps, and the words on top of an answer's picture
  gquiz: [
    ["if (n === 3) return ['Not shown', 'Partial', 'Full'];", "if (n === 3) return [tr('Not shown'), tr('Partial'), tr('Full')];"],
    ["k === 0 ? 'Not shown' : k === n - 1 ? 'Full' : ''", "k === 0 ? tr('Not shown') : k === n - 1 ? tr('Full') : ''"],
    ["'Question ' + quizLabel(q, qi) + ' · ' + (qzByPts(q) ? 'scored 0 to ' + fmtNum(pts) : fmtNum(pts) + (pts === 1 ? ' point' : ' points') + ', right or wrong')",
      "tr('Question ' + quizLabel(q, qi)) + ' · ' + (qzByPts(q) ? tr('scored 0 to ' + fmtNum(pts)) : pts === 1 ? tr(fmtNum(pts) + ' point, right or wrong') : tr(fmtNum(pts) + ' points, right or wrong'))"],
    ["'Answer key: ' + q.key", "tr('Answer key: ' + q.key)"],
    ["'Scale: ' + qzSteps(pts).map((v, i) => fmtNum(v) + (words[i] ? ' ' + words[i] : '')).join(', ')", "tr('Scale: ' + qzSteps(pts).map((v, i) => fmtNum(v) + (words[i] ? ' ' + words[i] : '')).join(', '))"],
  ],
  // a quiz made here, as printed
  gqmake: [
    ["m.items.length + ' questions · ' + fmtNum(qmkPts(m)) + ' points</div>", "tr(m.items.length + ' questions') + ' · ' + tr(fmtNum(qmkPts(m)) + ' points') + '</div>"],
    ["'<div class=\"qfname\"><span>Name</span>", "'<div class=\"qfname\"><span>' + tr('Name') + '</span>"],
    ["'<p class=\"qfhow\">Fill each bubble completely with a dark pencil or pen. To change an answer, erase it fully or cross it out and fill the new one.</p>'",
      "'<p class=\"qfhow\">' + tr('Fill each bubble completely with a dark pencil or pen. To change an answer, erase it fully or cross it out and fill the new one.') + '</p>'"],
    ["<div class=\"qffoot\">Page ' + (pg + 1) + ' of ' + of + '</div></div>'", "<div class=\"qffoot\">' + tr('Page ' + (pg + 1) + ' of ' + of) + '</div></div>'"],
    ["'<span class=\"qffor\">Teacher</span>'", "'<span class=\"qffor\">' + tr('Teacher') + '</span>'"],
    ["'<div class=\"qfhint\">Fill every answer that applies.</div>'", "'<div class=\"qfhint\">' + tr('Fill every answer that applies.') + '</div>'"],
    ["esc(q.text || (q.t === 'sa' ? 'Your question' : 'Your question'))", "esc(q.text || tr('Your question'))"],
  ],
  // typed notes: the margin, the bar as it changes, and a paragraph just for one partner (the bar itself is tnFrame, below)
  gnotes: [
    ["if (x.o) el.title = 'Just for ' + tnWho(x.o);", "if (x.o) el.title = tr('Just for ' + tnWho(x.o));"],
    ["el.title = 'Just for ' + tnWho(o);", "el.title = tr('Just for ' + tnWho(o));"],
    ["btn('tnhid', 'tnts', 'Show this time')", "btn('tnhid', 'tnts', tr('Show this time'))"],
    ["btn('tnhide', 'tnts', 'Hide this time')", "btn('tnhide', 'tnts', tr('Hide this time'))"],
    ["vid ? 'Play the video from here' : 'The time on the Timer'", "vid ? tr('Play the video from here') : tr('The time on the Timer')"],
    ["m.title = TN_K[x.k][0];", "m.title = tr(TN_K[x.k][0]);"],
    ["w = { '': 'Normal text', h: 'Heading', h2: 'Small heading' }[sty]", "w = tr({ '': 'Normal text', h: 'Heading', h2: 'Small heading' }[sty])"],
    ["allw = tnAllHid() ? 'Show all times' : 'Hide all times'", "allw = tnAllHid() ? tr('Show all times') : tr('Hide all times')"],
    ["ck.title = c.at ? 'Pause the Timer' : 'Start the Timer';", "ck.title = c.at ? tr('Pause the Timer') : tr('Start the Timer');"],
    ["fs = back ? 'Goes back to the student with the paper' : 'Only for you. Not given back.'", "fs = back ? tr('Goes back to the student with the paper') : tr('Only for you. Not given back.')"],
    ["sws = back && sz ? TN_SIZE[sz][1] : ''", "sws = back && sz ? tr(TN_SIZE[sz][1]) : ''"],
  ],
};
// The typed notes' bar (src/typednotes.js tnFrame) is one HTML text: each word between tags and each title and aria-label in it goes
// through tr, as do a button's title (b(…, 'Bold', …)) and the marks' and sizes' names (w). Letters alone (B, I, U) are not words.
const TN_FRAME_WORDS = 33;
function engineWords(file, out) {
  for (const [from, to] of ENGINE_TR[file] || []) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error('lift: ' + file + ' has ' + n + ' of ' + JSON.stringify(from.slice(0, 60)) + ' (next/build.js ENGINE_TR)');
    out = out.replace(from, () => to);
  }
  if (file !== 'gnotes') return out;
  const at = out.indexOf('\nfunction tnFrame() {'), end = out.indexOf('\n}\n', at);
  if (at < 0 || end < 0) throw new Error('lift: gnotes has no tnFrame');
  let n = 0;
  const word = s => /[A-Za-z]{2}/.test(s);
  const body = out.slice(at, end)
    .replace(/'((?:[^'\\\n]|\\.)*)'/g, (lit, s) => "'" + s
      .replace(/>([^<>]+)</g, (m, x) => (word(x) ? (n++, ">' + tr('" + x + "') + '<") : m))
      .replace(/\b(title|aria-label)="([^"]+)"/g, (m, a, x) => (word(x) ? (n++, a + "=\"' + tr('" + x + "') + '\"") : m)) + "'")
    .replace(/\bb\(('[^']*'), '([^']+)'/g, (m, a, x) => (n++, 'b(' + a + ", tr('" + x + "')"))
    .replace(/' \+ w \+ '/g, () => (n++, "' + tr(w) + '"));
  if (n !== TN_FRAME_WORDS) throw new Error('lift: gnotes tnFrame has ' + n + ' words for tr, not ' + TN_FRAME_WORDS + ' (next/build.js TN_FRAME_WORDS)');
  return out.slice(0, at) + body + out.slice(end);
}
// Only gcore may change the open work's state (esbuild refuses an assignment to an import). Where a later module's lifted code
// assigns one of gcore's names (\`selected = null\`), the assignment becomes that name's setter (\`set.selected(null)\`), which
// gcore exports. The value runs to the end of the expression: a ; or , or closing bracket at its own depth, or the end of the line.
function setters(text, names) {
  const rx = new RegExp('(?<![.\\w$])(' + names.join('|') + ')\\s*=(?![=>])', 'g');
  let out = '', at = 0, m;
  while ((m = rx.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 12), m.index);
    if (/\b(let|const|var)\s+$/.test(before)) continue;   // a declaration of its own (never in what is lifted now, but not an assignment)
    // the top-level declaration it is in declares a variable of that name for itself (let n = 1, pages;) or takes it as a parameter
    const top = (() => { const head = text.slice(0, m.index), all = [...head.matchAll(/^(?:async )?function |^(?:const|let|var) /gm)], st = all.length ? all[all.length - 1].index : 0; const nx = text.slice(m.index).search(/\n(?:async )?function |\n(?:const|let|var) /); return text.slice(st, nx < 0 ? text.length : m.index + nx); })();
    const n = m[1].replace(/\$/g, '\\$');
    if (new RegExp('\\b(?:let|const|var)\\s+(?:[\\w$]+(?:\\s*=\\s*[^,;]*)?\\s*,\\s*)*' + n + '\\s*(?:[,;=]|$)', 'm').test(top) || [...top.matchAll(/function\s*[\w$]*\s*\(([^)]*)\)/g)].some(f => new RegExp('(?<![\\w$])' + n + '(?![\\w$])').test(f[1]))) continue;
    let i = m.index + m[0].length, depth = 0, q = null;
    for (; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; continue; }
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { if (!depth) break; depth--; }
      else if (!depth && (c === ';' || c === ',' || c === '\n')) break;
    }
    out += text.slice(at, m.index) + 'set.' + m[1] + '(' + text.slice(m.index + m[0].length, i).trim() + ')';
    at = i; rx.lastIndex = i;
  }
  return out + text.slice(at);
}
function writeIf(rel, text) { const f = path.join(NEXT, rel); if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text) fs.writeFileSync(f, text); }

const LAZY_CSS = ['plan-css', 'mark-css', 'class-css', 'todo-css'];
const CSS_ORDER = ['tokens', 'parts-css', 'shell-css', 'plan-css', 'mark-css', 'class-css', 'todo-css', 'focus-css', 'pages-css'];
const LAZY_CSS_SRC = { 'plan-css': 'src/app/plan.css', 'mark-css': 'src/app/mark.css', 'class-css': 'src/app/class.css', 'todo-css': 'src/app/todo.css' };
const EAGER_CSS_SRC = ['src/ui/parts.css', 'src/app/shell.css', 'src/app/focus/focus.css', 'src/app/pages.css'];
const UTIL_SEL_RX = /^\.(?:dot(?:\.big)?|grow|sub|t3|t4|saved(?:\s+\.i|\s+\.sv-w|:has\(\.sv-w\)\s+\.i)?|slidebox(?:\s+\.ls-slide)?|st(?:\.st-(?:ready|none|new))?|aimark(?:\s+\.mute)?|link(?::hover)?|home\s+\.first|vh|nb-vid)$/;

function splitTopCss(s) {
  const out = []; let cur = '', par = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') par++; else if (ch === ')' && par > 0) par--;
    if (ch === ',' && par === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
function parseCssSelectors(css) {
  const nc = css.replace(/\/\*[\s\S]*?\*\//g, ''), sels = [];
  let cur = '', depth = 0;
  for (let i = 0; i < nc.length; i++) {
    const ch = nc[i];
    if (ch === '{') {
      const t = cur.trim();
      if (/^@(?:media|supports|container|layer)\b/.test(t)) { cur = ''; continue; }
      if (depth === 0 && t && !t.startsWith('@')) {
        for (const p of splitTopCss(t)) {
          const s = p.trim(); if (!s) continue;
          const noFn = s.replace(/:(?:not|is|where|has)\([^()]*\)/g, '');
          const srcSel = /\.[a-zA-Z_-]|\[data-|#[a-zA-Z_-]/.test(noFn) ? noFn : s;
          const classes = [...new Set([...srcSel.matchAll(/\.([a-zA-Z_-][\w-]*)/g)].map(m => m[1]))];
          const head = srcSel.split(/[\s>+~]/)[0];
          const headClasses = [...new Set([...head.matchAll(/\.([a-zA-Z_-][\w-]*)/g)].map(m => m[1]))];
          sels.push({
            classes,
            headClasses,
            attrs: [...new Set([...srcSel.matchAll(/\[(data-[a-zA-Z0-9_-]+)/g)].map(m => m[1]))],
            ids: [...new Set([...srcSel.matchAll(/#([a-zA-Z_-][\w-]*)/g)].map(m => m[1]))],
          });
        }
      }
      depth++; cur = '';
    } else if (ch === '}') { if (depth > 0) depth--; cur = ''; } else if (depth === 0) cur += ch;
  }
  return sels;
}
function extractEmittedDom(src) {
  const cls = new Set(), prefixes = new Set(), attrs = new Set(), ids = new Set();
  const addTokens = s => { for (const w of s.split(/\s+/)) if (/^[a-zA-Z_-][\w-]*$/.test(w)) cls.add(w); };
  const addPrefixes = expr => {
    for (const q of expr.matchAll(/['"`]([^'"`]*?)['"`]\s*\+/g)) {
      const m = /(?:^|[\s])([a-zA-Z_-][\w-]*-)$/.exec(q[1]);
      if (m) prefixes.add(m[1]);
    }
    for (const q of expr.matchAll(/`([^`]*\$\{[^`]+)`/g)) {
      for (const m of q[1].matchAll(/(?:^|[\s])([a-zA-Z_-][\w-]*-)\$\{/g)) prefixes.add(m[1]);
    }
  };
  for (const m of src.matchAll(/\bclass(?:Name)?\s*=\s*["']([^"']+)["']/g)) addTokens(m[1]);
  for (const m of src.matchAll(/\bclass(?:Name)?\s*=\s*\{([^}]+)\}/g)) {
    addPrefixes(m[1]);
    for (const q of m[1].matchAll(/['"`]([^'"`]+)['"`]/g)) for (const w of q[1].split(/[\s${}?:()]+/)) if (/^[a-zA-Z_-][\w-]*$/.test(w)) cls.add(w);
  }
  for (const m of src.matchAll(/classList\.(?:add|toggle|remove|contains)\s*\(([^)]+)\)/g)) {
    addPrefixes(m[1]);
    for (const q of m[1].matchAll(/['"]([a-zA-Z_-][\w-]*)['"]/g)) cls.add(q[1]);
  }
  for (const m of src.matchAll(/\.className\s*=\s*([^;,\n]+)/g)) {
    addPrefixes(m[1]);
    for (const q of m[1].matchAll(/['"]([^'"]+)['"]/g)) addTokens(q[1]);
  }
  for (const m of src.matchAll(/\bel\(\s*['"][a-z0-9-]+['"]\s*,\s*['"]([^'"]+)['"]/g)) addTokens(m[1]);
  for (const m of src.matchAll(/class=\\?"([^"\\']+?)\\?"/g)) addTokens(m[1]);
  for (const m of src.matchAll(/\b(data-[a-zA-Z0-9_-]+)/g)) attrs.add(m[1]);
  for (const m of src.matchAll(/\.dataset\.([a-zA-Z0-9_]+)/g)) attrs.add('data-' + m[1].replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
  for (const m of src.matchAll(/\bid\s*=\s*["']([a-zA-Z_-][\w-]*)["']/g)) ids.add(m[1]);
  return { cls, prefixes, attrs, ids };
}
// Build-time fail-closed coverage verifier: throws if any boot module or any route/part uses a root class,
// dynamic class prefix, or complete selector from a lazy sheet that is not requested by that route/part.
function verifyCssCoverage({ lazyHeadClasses, lazySels, baseCssCls, baseDom, bootSources, entries }) {
  const errors = [];
  for (const { file, src } of bootSources) {
    const e = extractEmittedDom(src);
    for (const sheet of LAZY_CSS) {
      const owned = lazyHeadClasses[sheet];
      for (const c of e.cls) if (owned.has(c) && !baseCssCls.has(c)) errors.push(`boot ${file} uses .${c} from lazy ${sheet}`);
      for (const p of e.prefixes) for (const c of owned) if (c.startsWith(p) && !baseCssCls.has(c)) { errors.push(`boot ${file} uses prefix "${p}*" matching .${c} from lazy ${sheet}`); break; }
    }
  }
  for (const { label, mask, sources } of entries) {
    const cls = new Set(), prefixes = new Set(), attrs = new Set(), ids = new Set();
    for (const { src } of sources) {
      const e = extractEmittedDom(src);
      e.cls.forEach(x => cls.add(x)); e.prefixes.forEach(x => prefixes.add(x)); e.attrs.forEach(x => attrs.add(x)); e.ids.forEach(x => ids.add(x));
    }
    const allCls = new Set([...baseDom.cls, ...cls]), allAttrs = new Set([...baseDom.attrs, ...attrs]), allIds = new Set([...baseDom.ids, ...ids]);
    for (let li = 0; li < LAZY_CSS.length; li++) {
      if (mask & (1 << li)) continue;
      const sheet = LAZY_CSS[li], owned = lazyHeadClasses[sheet];
      for (const c of cls) if (owned.has(c) && !baseCssCls.has(c)) errors.push(`${label} uses .${c} from lazy ${sheet} without requesting it`);
      for (const p of prefixes) for (const c of owned) if (c.startsWith(p) && !baseCssCls.has(c)) { errors.push(`${label} uses prefix "${p}*" matching .${c} from lazy ${sheet} without requesting it`); break; }
      for (const sel of lazySels[sheet]) {
        if (!sel.classes.length && !sel.attrs.length && !sel.ids.length) continue;
        if (!sel.classes.every(c => allCls.has(c)) || !sel.attrs.every(a => allAttrs.has(a)) || !sel.ids.every(i => allIds.has(i))) continue;
        if (sel.classes.some(c => cls.has(c) && !baseCssCls.has(c)) || sel.attrs.some(a => attrs.has(a) && a !== 'data-raw') || sel.ids.some(i => ids.has(i))) {
          errors.push(`${label} matches selector (${sel.classes.join('.') || sel.attrs.join(',') || sel.ids.join(',')}) in lazy ${sheet} without requesting it`);
          break;
        }
      }
    }
  }
  if (errors.length) throw new Error('Lazy CSS coverage check failed:\n  ' + errors.slice(0, 20).join('\n  '));
}
function extractPlanUtilCss() {
  const raw = fs.readFileSync(path.join(NEXT, 'src/app/plan.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const kept = [];
  let cur = '', depth = 0, body = '', capture = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '{') {
      if (depth === 0) {
        const sel = cur.trim();
        if (/^@(?:media|supports|container|layer)\b/.test(sel)) { cur = ''; continue; }
        capture = sel && !sel.startsWith('@') && sel.split(',').every(p => UTIL_SEL_RX.test(p.trim()));
        body = sel + '{';
      } else if (capture) body += ch;
      depth++; cur = '';
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      if (capture) { body += ch; if (depth === 0) { kept.push(body.replace(/\s+/g, ' ').replace(/\s*([{:;,}])\s*/g, '$1')); capture = false; } }
      cur = '';
    } else if (depth === 0) cur += ch;
    else if (capture) body += ch;
  }
  return kept.join('');
}

async function build() {
  writeEngines();
  fs.rmSync(DIST, { recursive: true, force: true });
  const uiDir = path.join(NEXT, 'src/ui');
  const uiSubs = ['controls.jsx', 'popups.jsx', 'overlay.jsx', 'services.jsx', 'icons.js', 'looks.js'];
  const uiOwner = {};
  for (const f of uiSubs) {
    const src = fs.readFileSync(path.join(uiDir, f), 'utf8');
    for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+(\w+)/gm)) if (!uiOwner[m[1]]) uiOwner[m[1]] = f;
    for (const m of src.matchAll(/^export\s*\{([^}]+)\}(?!\s*from)/gm)) for (const part of m[1].split(',')) {
      const name = (part.split(/\s+as\s+/)[1] || part).trim(); if (name && !uiOwner[name]) uiOwner[name] = f;
    }
  }
  const rewriteUiBarrel = (filePath, src) => {
    if (path.dirname(filePath) === uiDir || !/from\s*['"][.\/]+ui\/(?:index\.js|services\.jsx)['"]/.test(src)) return src;
    return src.replace(/import\s*\{([^}]+)\}\s*from\s*(['"])([.\/]+ui\/)(?:index\.js|services\.jsx)\2/g, (full, names, q, pre) => {
      const groups = {};
      for (const raw of names.split(',')) {
        const s = raw.trim(); if (!s) continue;
        const orig = s.split(/\s+as\s+/)[0].trim(), f = uiOwner[orig];
        if (!f) return full;
        (groups[f] ||= []).push(s);
      }
      return Object.entries(groups).map(([f, list]) => `import { ${list.join(', ')} } from ${q}${pre}${f}${q}`).join(';\n');
    });
  };
  const sharedOpts = {
    // pdf.js's worker, as text, so the Beside drawer's Books can start it from a blob: address (it loads only when a book is opened).
    plugins: [{ name: 'lines-json', setup(b) {
      // The English area already ships with its screen. Ship only each translation's values, in the same key
      // order in all eight languages. Null keeps the slot for an untranslated (identical-to-English) line.
      const { english, CODES, PACKS } = require('./tools/lang-areas.js'), englishAreas = english();
      // app/lang-packs.js: how each pack of a language's areas is fetched, a chunk each, and which pack an area is in.
      b.onLoad({ filter: /[\\/]next[\\/]src[\\/]app[\\/]lang-packs\.js$/ }, () => ({ loader: 'js', contents: 'export const PACK_OF=' + JSON.stringify(Object.fromEntries(Object.entries(PACKS).flatMap(([p, l]) => l.map(x => [x, p])))) +
        ',PACKS={' + CODES.flatMap(c => Object.keys(PACKS).map(p => JSON.stringify(c + '/' + p) + ':()=>import("gs-lang:' + c + '/' + p + '")')).join(',') + '};' }));
      b.onResolve({ filter: /^gs-lang:/ }, a => ({ path: a.path.slice(8), namespace: 'gs-lang' }));
      b.onLoad({ filter: /./, namespace: 'gs-lang' }, a => {
        const [c, p] = a.path.split('/');
        return { loader: 'js', resolveDir: path.join(NEXT, 'lang', c), contents: PACKS[p].map((x, i) => `import a${i} from './${x}.json';`).join('') + 'export default{' + PACKS[p].map((x, i) => x + ':a' + i).join(',') + '};' };
      });
      b.onLoad({ filter: /[\\/]next[\\/]lang[\\/](zh-Hant|zh-Hans|es|fr|de|pt-BR|ja|ko)[\\/]\w+\.json$/ }, a => {
        const area = path.basename(a.path, '.json'), english = englishAreas[area];
        const translated = JSON.parse(fs.readFileSync(a.path, 'utf8'));
        for (const key of Object.keys(translated)) {
          if (!Object.hasOwn(english, key) && !(area === 'core' && key === '@locale')) throw new Error(a.path + ': unknown line ' + key);
        }
        // one text, a line to a line: an empty one is not translated, and a count's two forms are split by ¦ (one alone when they are the same);
        // ¶ is a line's own new line. The language's locale follows the last line (core only). src/i18n/unpack-area.js reads it back.
        const values = Object.keys(english).sort().map(key => {
          if (!Object.hasOwn(translated, key)) return '';
          const v = translated[key], two = v && typeof v === 'object', parts = two ? [v.one, v.other] : [v];
          if (parts.some(x => typeof x !== 'string' || !x || /[¶¦]/.test(x)) || (two && Object.keys(v).join() !== 'one,other') || two !== (typeof english[key] === 'object')) throw new Error(a.path + ': cannot pack ' + key);
          return (two && v.one === v.other ? v.one : parts.join('¦')).replace(/\n/g, '¶');
        }).join('\n');
        return { loader: 'js', contents: 'export default ' + JSON.stringify(values + (translated['@locale'] ? '\n' + translated['@locale'] : '')) + ';' };
      });
    } }, { name: 'keys-strip', setup(b) {
      // Runtime only needs key names, sides, kinds, formats and DB store names — not documentation prose (keys.js stays full on disk for tests and docs).
      b.onLoad({ filter: /[\\/]next[\\/]src[\\/]shared[\\/]keys\.js$/ }, async a => {
        const k = await import(require('url').pathToFileURL(a.path).href);
        const sym = { students: 'S', planning: 'P', shared: 'H', work: 'W', pref: 'F', coord: 'C', cache: 'A', legacy: 'L', json: 'J', text: 'T' };
        const enc = list => '[' + list.map(e => '[' + JSON.stringify(e[0]) + ',' + sym[e[1]] + ',' + sym[e[2]] + ',' + sym[e[3]] + ']').join(',') + ']';
        const dbs = '{' + Object.entries(k.DATABASES).map(([n, d]) => JSON.stringify(n) + ':{version:' + d.version + ',side:' + sym[d.side] + ',stores:{' + Object.keys(d.stores).map(s => JSON.stringify(s) + ':1').join(',') + '}}').join(',') + '}';
        const caches = '[' + k.CACHES.map(e => '[' + JSON.stringify(e[0]) + ',' + sym[e[1]] + ',' + sym[e[2]] + ']').join(',') + ']';
        return { loader: 'js', contents:
          'const S="students",P="planning",H="shared",W="work",F="pref",C="coord",A="cache",L="legacy",J="json",T="text";\n' +
          'export const LOCAL=' + enc(k.LOCAL) + ';\n' +
          'export const SESSION=' + enc(k.SESSION) + ';\n' +
          'export const DATABASES=' + dbs + ';\n' +
          'export const CACHES=' + caches + ';\n' +
          'export function entryFor(key,list=LOCAL){let best=null;for(const e of list)if(e[0]===key||(e[0].endsWith(".")&&key.startsWith(e[0])&&(!best||e[0].length>best[0].length))){if(e[0]===key)return e;best=e;}return best;}\n' +
          'export const toEntry=e=>e&&{name:e[0],side:e[1],kind:e[2],format:e[3]};\n' };
      });
    } }, { name: 'ui-barrel', setup(b) {
      // Rewrite named imports from ui/index.js directly to their sub-modules so esbuild splitting doesn't bundle
      // unused ui/services.jsx or ui/popups.jsx into screens that only use controls/overlay/icons.
      b.onLoad({ filter: /[\\/]next[\\/]src[\\/].*\.jsx?$/ }, a => {
        if (path.dirname(a.path) === uiDir) return null;
        const src = fs.readFileSync(a.path, 'utf8'), out = rewriteUiBarrel(a.path, src);
        return out === src ? null : { contents: out, loader: a.path.endsWith('.jsx') ? 'jsx' : 'js' };
      });
    } }, { name: 'pdf-worker', setup(b) {
      // The path is kept relative to the repository so the build is the same on every machine.
      b.onResolve({ filter: /^pdfjs-worker-text$/ }, () => ({ path: 'node_modules/pdfjs-dist/build/pdf.worker.min.js', namespace: 'pdfw' }));
      b.onLoad({ filter: /.*/, namespace: 'pdfw' }, a => ({ contents: fs.readFileSync(path.join(ROOT, a.path), 'utf8'), loader: 'text' }));
    } }],
    loader: { '.woff2': 'file', '.json': 'json', '.webp': 'file' }, assetNames: '[name]-[hash]',
    outdir: DIST, bundle: true, format: 'esm', target: ['chrome109', 'safari16'], minify: !process.env.GS_NEXT_DEBUG,
    entryNames: '[name]', absWorkingDir: ROOT, legalComments: 'none', logLevel: 'warning', logOverride: { 'import-is-undefined': 'error' },
    // An array-valued define injects its initializer into every chunk. Only the language picker needs the list.
    jsxFactory: 'h', jsxFragment: 'Fragment', define: { __GS_LANGS_JSON__: JSON.stringify(JSON.stringify(langList())), __GS_DATA_V__: String(dataVersion()), __GS_APP_VERSION__: JSON.stringify(VERSION), __GS_GCID__: JSON.stringify(process.env.GCID || require('../site.json').googleClientId || ''),
      // where this copy lives and where it is moving to (site.json), only while a move is on, as build.js writes it for the current app
      __GS_MOVE__: (site => JSON.stringify(site.movingTo ? { address: site.address || '', movingTo: site.movingTo } : null))(require('../site.json')) },
  };
  // Build main, proof, and gallery in one splitting graph (with virtual:first-hub isolating main.js's first-load chunks)
  // so proof and gallery share chunks with main and all four outputs stay in meta.json on the exact same budget population as main.
  const mainEntries = { main: path.join(NEXT, 'src/main.js'), proof: path.join(NEXT, 'src/proof.js'), gallery: path.join(NEXT, 'src/gallery/main.jsx'),
    'parts-css': path.join(NEXT, 'src/ui/parts.css'), 'gallery-css': path.join(NEXT, 'src/gallery/gallery.css'), 'shell-css': path.join(NEXT, 'src/app/shell.css'), 'plan-css': path.join(NEXT, 'src/app/plan.css'), 'mark-css': path.join(NEXT, 'src/app/mark.css'), 'class-css': path.join(NEXT, 'src/app/class.css'), 'todo-css': path.join(NEXT, 'src/app/todo.css'), 'focus-css': path.join(NEXT, 'src/app/focus/focus.css'), 'pages-css': path.join(NEXT, 'src/app/pages.css') };
  // Pass 1 (in-memory): find the exact set of source modules statically loaded by main.js so we can route lazy chunks'
  // static imports of those modules through one shared hub, collapsing ~40 tiny first-load chunks into ~11 files.
  const probe = await esbuild.build({ ...sharedOpts, entryPoints: mainEntries, splitting: true, chunkNames: 'chunk-[hash]', metafile: true, write: false });
  // Derive content-hashed filenames for lazy route CSS and fail-closed CHUNK_CSS / PART_CSS maps from the actual module graph.
  const crypto = require('crypto');
  const cssFiles = {};
  for (const name of LAZY_CSS) {
    const f = probe.outputFiles.find(x => path.basename(x.path) === name + '.css');
    const hash = crypto.createHash('sha256').update(f.contents).digest('hex').slice(0, 8);
    cssFiles[name] = name + '-' + hash + '.css';
  }
  const planUtilCss = extractPlanUtilCss();
  const baseCssCls = new Set();
  for (const sel of parseCssSelectors(planUtilCss)) for (const c of sel.classes) baseCssCls.add(c);
  for (const rel of EAGER_CSS_SRC) {
    for (const sel of parseCssSelectors(fs.readFileSync(path.join(NEXT, rel), 'utf8'))) for (const c of sel.classes) baseCssCls.add(c);
  }
  const lazySels = Object.fromEntries(LAZY_CSS.map(n => [n, parseCssSelectors(fs.readFileSync(path.join(NEXT, LAZY_CSS_SRC[n]), 'utf8'))]));
  const lazyHeadClasses = Object.fromEntries(LAZY_CSS.map(n => [n, new Set(lazySels[n].flatMap(s => s.headClasses))]));
  const routerSrc = fs.readFileSync(path.join(NEXT, 'src/app/router.js'), 'utf8');
  const parseRouterMap = varName => {
    const m = new RegExp('export const ' + varName + '\\s*=\\s*\\{([\\s\\S]*?)\\n\\};').exec(routerSrc), out = {};
    for (const row of m[1].matchAll(/(\w+)\s*:\s*\(\)\s*=>\s*import\(\s*['"]([^'"]+)['"]\s*\)/g)) out[row[1]] = row[2];
    return out;
  };
  const partsMap = parseRouterMap('PARTS'), chunksMap = parseRouterMap('CHUNKS');
  const AREA_SHEET = [
    [/^next\/src\/app\/plan\//, 0], [/^next\/src\/app\/screens\/(?:calendar|lesson|present|library)/, 0],
    [/^next\/src\/app\/mark\//, 1], [/^next\/src\/app\/screens\/mark/, 1],
    [/^next\/src\/app\/class\//, 2], [/^next\/src\/app\/screens\/class/, 2],
    [/^next\/src\/app\/screens\/todo/, 3],
  ];
  const collectReachable = (metaOuts, startChunk, stopSet, firstSet, firstInps) => {
    const visited = new Set(), files = new Set();
    const walk = c => {
      if (!c || visited.has(c) || firstSet.has(c)) return;
      visited.add(c);
      const o = metaOuts[c]; if (!o) return;
      for (const inp of Object.keys(o.inputs || {})) if (!inp.includes(':') && !firstInps.has(inp)) files.add(inp);
      for (const imp of o.imports || []) {
        if (!imp.path.endsWith('.js')) continue;
        if (imp.kind === 'dynamic-import' && stopSet.has(imp.path)) continue;
        walk(imp.path);
      }
    };
    walk(startChunk);
    return files;
  };
  const deriveCssMaps = () => {
    const outs = probe.metafile.outputs, firstSet = new Set(['dist/main.js']);
    { const w = k => { const o = outs[k]; if (!o) return; for (const imp of o.imports || []) if (imp.kind === 'import-statement' && !firstSet.has(imp.path)) { firstSet.add(imp.path); w(imp.path); } }; w('dist/main.js'); }
    const firstInps = new Set();
    for (const c of firstSet) for (const inp of Object.keys(outs[c]?.inputs || {})) if (!inp.includes(':')) firstInps.add(inp);
    const baseDom = { cls: new Set(['i']), attrs: new Set(['data-raw']), ids: new Set() };
    for (const inp of firstInps) {
      if (!inp.startsWith('next/src/') || !/\.(?:js|jsx)$/.test(inp)) continue;
      const e = extractEmittedDom(fs.readFileSync(path.join(ROOT, inp), 'utf8'));
      e.cls.forEach(x => baseDom.cls.add(x)); e.attrs.forEach(x => baseDom.attrs.add(x)); e.ids.forEach(x => baseDom.ids.add(x));
    }
    const entryToChunk = new Map();
    for (const [f, o] of Object.entries(outs)) if (o.entryPoint) entryToChunk.set(o.entryPoint.replace(/\\/g, '/'), f);
    const resolveRel = rel => path.relative(ROOT, path.resolve(NEXT, 'src/app', rel)).replace(/\\/g, '/');
    const stopSet = new Set([...Object.values(partsMap), ...Object.values(chunksMap)].map(r => entryToChunk.get(resolveRel(r))).filter(Boolean));
    const forEntries = map => {
      const res = {};
      for (const [key, rel] of Object.entries(map)) {
        const start = entryToChunk.get(resolveRel(rel)); if (!start) continue;
        const files = collectReachable(outs, start, stopSet, firstSet, firstInps);
        const cls = new Set(), prefixes = new Set(), attrs = new Set(), ids = new Set();
        let mask = 0;
        for (const f of files) {
          if (!f.startsWith('next/src/') || !/\.(?:js|jsx)$/.test(f) || f.endsWith('engines/slidecss.js')) continue;
          for (const [rx, li] of AREA_SHEET) if (rx.test(f)) mask |= (1 << li);
          const e = extractEmittedDom(fs.readFileSync(path.join(ROOT, f), 'utf8'));
          e.cls.forEach(x => cls.add(x)); e.prefixes.forEach(x => prefixes.add(x)); e.attrs.forEach(x => attrs.add(x)); e.ids.forEach(x => ids.add(x));
        }
        const allCls = new Set([...baseDom.cls, ...cls]), allAttrs = new Set([...baseDom.attrs, ...attrs]), allIds = new Set([...baseDom.ids, ...ids]);
        for (let li = 0; li < LAZY_CSS.length; li++) {
          if (mask & (1 << li)) continue;
          const sheet = LAZY_CSS[li], owned = lazyHeadClasses[sheet];
          // Fail closed: any root class token, dynamic prefix matching a root class, or complete selector -> load sheet.
          let hit = false;
          for (const c of cls) if (owned.has(c) && !baseCssCls.has(c)) { hit = true; break; }
          if (!hit) for (const p of prefixes) for (const c of owned) if (c.startsWith(p) && !baseCssCls.has(c)) { hit = true; break; }
          if (!hit) for (const sel of lazySels[sheet]) {
            if (!sel.classes.length && !sel.attrs.length && !sel.ids.length) continue;
            if (!sel.classes.every(c => allCls.has(c)) || !sel.attrs.every(a => allAttrs.has(a)) || !sel.ids.every(i => allIds.has(i))) continue;
            if (sel.classes.some(c => cls.has(c) && !baseCssCls.has(c)) || sel.attrs.some(a => attrs.has(a) && a !== 'data-raw') || sel.ids.some(i => ids.has(i))) { hit = true; break; }
          }
          if (hit) mask |= (1 << li);
        }
        if (mask) res[key] = mask;
      }
      return res;
    };
    return { chunkCss: forEntries(chunksMap), partCss: forEntries(partsMap), baseDom };
  };
  const { chunkCss, partCss, baseDom } = deriveCssMaps();
  const cssMapJson = JSON.stringify({ CSS_ORDER, LAZY_CSS, CSS_FILES: cssFiles, CHUNK_CSS: chunkCss, PART_CSS: partCss });
  const firstFiles = new Set();
  {
    const outs = probe.metafile.outputs, seen = new Set(['dist/main.js']);
    const walk = k => {
      const o = outs[k]; if (!o) return;
      for (const inp of Object.keys(o.inputs || {})) if (!inp.endsWith('next/src/main.js') && !inp.includes(':')) firstFiles.add(path.resolve(ROOT, inp));
      for (const imp of o.imports || []) if (imp.kind === 'import-statement' && !seen.has(imp.path)) { seen.add(imp.path); walk(imp.path); }
    };
    walk('dist/main.js');
  }
  // Map every static import from non-first files into firstFiles to a single virtual hub module (preserving live ESM bindings and tree-shaking).
  const hubExports = new Map();
  let hubSeq = 0;
  const hubFor = abs => { let e = hubExports.get(abs); if (!e) { e = { id: 'f' + (++hubSeq), named: new Set(), ns: false, def: false }; hubExports.set(abs, e); } return e; };
  const resolveImport = (fromFile, spec) => {
    if (spec.startsWith('.')) {
      const base = path.resolve(path.dirname(fromFile), spec);
      for (const cand of [base, base + '.js', base + '.jsx', path.join(base, 'index.js')]) if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
      return null;
    }
    if (spec === 'preact' || spec === 'preact/hooks' || spec === 'preact/compat') {
      const sub = spec === 'preact' ? 'dist/preact.mjs' : spec === 'preact/hooks' ? 'hooks/dist/hooks.mjs' : 'compat/dist/compat.mjs';
      const p = path.join(ROOT, 'node_modules/preact', sub);
      return fs.existsSync(p) ? p : null;
    }
    return null;
  };
  const rewriteToHub = (filePath, src) => src.replace(/^import\s+([^\n;]+?)\s+from\s+(['"])([^'"]+)\2\s*;?/gm, (full, clause, q, spec) => {
    const target = resolveImport(filePath, spec);
    if (!target || !firstFiles.has(target)) return full;
    const c = clause.trim(), e = hubFor(target), specs = [];
    if (c.startsWith('* as ')) {
      e.ns = true;
      specs.push(`${e.id}_ns as ${c.slice(5).trim()}`);
    } else if (c.startsWith('{')) {
      for (const raw of c.slice(1, -1).split(',')) {
        const s = raw.trim(); if (!s) continue;
        const [orig, alias] = s.split(/\s+as\s+/).map(x => x.trim());
        e.named.add(orig);
        specs.push(`${e.id}_${orig} as ${alias || orig}`);
      }
    } else {
      const comma = c.indexOf(',');
      const defName = (comma < 0 ? c : c.slice(0, comma)).trim();
      e.def = true;
      specs.push(`${e.id}_def as ${defName}`);
      if (comma >= 0) {
        const rest = c.slice(comma + 1).trim();
        if (rest.startsWith('* as ')) { e.ns = true; specs.push(`${e.id}_ns as ${rest.slice(5).trim()}`); }
        else if (rest.startsWith('{')) for (const raw of rest.slice(1, -1).split(',')) {
          const s = raw.trim(); if (!s) continue;
          const [orig, alias] = s.split(/\s+as\s+/).map(x => x.trim());
          e.named.add(orig);
          specs.push(`${e.id}_${orig} as ${alias || orig}`);
        }
      }
    }
    return `import { ${specs.join(', ')} } from "virtual:first-hub";`;
  });
  const rewritten = new Map(), mainAbs = path.resolve(NEXT, 'src/main.js'), keysAbs = path.resolve(NEXT, 'src/shared/keys.js');
  for (const inp of Object.keys(probe.metafile.inputs || {})) {
    if (inp.includes(':') || !/\.(?:js|jsx)$/.test(inp) || !inp.startsWith('next/src/')) continue;
    const abs = path.resolve(ROOT, inp);
    if (abs === keysAbs || !fs.existsSync(abs)) continue;
    const orig = fs.readFileSync(abs, 'utf8');
    let out = rewriteUiBarrel(abs, orig);
    if (!firstFiles.has(abs) && abs !== mainAbs) out = rewriteToHub(abs, out);
    else if (abs === mainAbs) out = 'import "virtual:first-hub";\n' + out;
    if (out !== orig) rewritten.set(abs, out);
  }
  const hubLines = [];
  for (const [abs, e] of hubExports) {
    // Kept relative to ROOT with forward slashes (resolveDir: ROOT below) so meta.json is identical on every machine.
    const spec = JSON.stringify('./' + path.relative(ROOT, abs).replace(/\\/g, '/'));
    if (e.ns) hubLines.push(`export * as ${e.id}_ns from ${spec};`);
    if (e.def) hubLines.push(`export { default as ${e.id}_def } from ${spec};`);
    if (e.named.size) hubLines.push(`export { ${[...e.named].map(n => `${n} as ${e.id}_${n}`).join(', ')} } from ${spec};`);
  }
  const hubSource = hubLines.join('\n');
  const hubPlugin = { name: 'first-hub', setup(b) {
    b.onResolve({ filter: /^virtual:first-hub$/ }, () => ({ path: 'virtual:first-hub', namespace: 'firsthub' }));
    b.onLoad({ filter: /[\\/]next[\\/]src[\\/].*\.jsx?$/ }, a => {
      const out = rewritten.get(path.resolve(a.path));
      return out != null ? { contents: out, loader: a.path.endsWith('.jsx') ? 'jsx' : 'js' } : null;
    });
    b.onLoad({ filter: /.*/, namespace: 'firsthub' }, () => ({ contents: hubSource, loader: 'js', resolveDir: ROOT }));
  } };
  const mainPlugins = sharedOpts.plugins.filter(p => p.name !== 'ui-barrel');
  mainPlugins.splice(2, 0, hubPlugin);
  const r = await esbuild.build({
    ...sharedOpts,
    define: { ...sharedOpts.define, __GS_CSS_MAP_JSON__: JSON.stringify(cssMapJson) },
    plugins: mainPlugins,
    entryPoints: mainEntries,
    splitting: true, chunkNames: 'chunk-[hash]', metafile: true,
  });
  // Independent build-time CSS coverage verification against the final emitted bundle graph.
  {
    const outs = r.metafile.outputs, firstSet = new Set(['dist/main.js']);
    { const w = k => { const o = outs[k]; if (!o) return; for (const imp of o.imports || []) if (imp.kind === 'import-statement' && !firstSet.has(imp.path)) { firstSet.add(imp.path); w(imp.path); } }; w('dist/main.js'); }
    const firstInps = new Set();
    for (const c of firstSet) for (const inp of Object.keys(outs[c]?.inputs || {})) if (!inp.includes(':')) firstInps.add(inp);
    const readSrcs = set => [...set].filter(f => f.startsWith('next/src/') && /\.(?:js|jsx)$/.test(f) && !f.endsWith('engines/slidecss.js')).map(f => ({ file: f, src: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
    const entryToChunk = new Map();
    for (const [f, o] of Object.entries(outs)) if (o.entryPoint) entryToChunk.set(o.entryPoint.replace(/\\/g, '/'), f);
    const resolveRel = rel => path.relative(ROOT, path.resolve(NEXT, 'src/app', rel)).replace(/\\/g, '/');
    const stopSet = new Set([...Object.values(partsMap), ...Object.values(chunksMap)].map(rel => entryToChunk.get(resolveRel(rel))).filter(Boolean));
    const entries = [];
    for (const [kind, map, cssMask] of [['CHUNKS', chunksMap, chunkCss], ['PARTS', partsMap, partCss]]) {
      for (const [k, rel] of Object.entries(map)) {
        const start = entryToChunk.get(resolveRel(rel)); if (!start) continue;
        entries.push({ label: `${kind}.${k}`, mask: cssMask[k] || 0, sources: readSrcs(collectReachable(outs, start, stopSet, firstSet, firstInps)) });
      }
    }
    verifyCssCoverage({ lazyHeadClasses, lazySels, baseCssCls, baseDom, bootSources: readSrcs(firstInps), entries });
  }
  for (const name of LAZY_CSS) {
    const srcPath = path.join(DIST, name + '.css'), dstPath = path.join(DIST, cssFiles[name]);
    const actualHash = crypto.createHash('sha256').update(fs.readFileSync(srcPath)).digest('hex').slice(0, 8);
    if (name + '-' + actualHash + '.css' !== cssFiles[name]) throw new Error('Lazy CSS hash drift for ' + name);
    fs.renameSync(srcPath, dstPath);
    const oldKey = 'dist/' + name + '.css', newKey = 'dist/' + cssFiles[name];
    if (r.metafile.outputs[oldKey]) { r.metafile.outputs[newKey] = r.metafile.outputs[oldKey]; delete r.metafile.outputs[oldKey]; }
  }
  const rp = await esbuild.build({ ...sharedOpts, entryPoints: { parts: path.join(NEXT, 'src/ui/index.js') }, metafile: true });
  Object.assign(r.metafile.outputs, rp.metafile.outputs);
  // Each language's chunk with its letters written as themselves, not as \\u escapes: about 10 KB smaller squeezed. Only these
  // chunks: done for the whole app it makes some screens larger. A module is always read as UTF-8, so the letters arrive whole.
  for (const [f, o] of Object.entries(r.metafile.outputs)) {
    if (!Object.keys(o.inputs).some(i => /next\/lang\/(zh-Hant|zh-Hans|es|fr|de|pt-BR|ja|ko)\/\w+\.json$/.test(i))) continue;
    const at = path.join(ROOT, f), s = fs.readFileSync(at, 'utf8');
    const out = s.replace(/\\u([0-9A-F]{4})/g, (m, x) => { const c = parseInt(x, 16); return c < 0x80 || (c >= 0xD800 && c < 0xE000) ? m : String.fromCharCode(c); });
    fs.writeFileSync(at, out); o.bytes = Buffer.byteLength(out);
  }
  fs.writeFileSync(path.join(DIST, 'meta.json'), JSON.stringify(r.metafile, null, 1) + '\n');
  // The tokens, as a stylesheet: made from next/src/ui/tokens.js, the one place colours and sizes are written.
  const tokens = await import(require('url').pathToFileURL(path.join(NEXT, 'src/ui/tokens.js')).href);
  fs.writeFileSync(path.join(DIST, 'tokens.css'), tokens.css());
  const sample = fs.readFileSync(path.join(ROOT, 'src/samplemode.js'), 'utf8').replace(/^[ \t]*\/\/.*\r?\n/gm, '');
  const page = (title, entry, body) => '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + title + '</title>\n' +
    '<script>' + sample + '</script>\n' +
    '<style>:root{--bg:#F4F5F7;--ink:#1B1F24;--muted:#5B6470;--line:#E4E6EA}:root[data-theme="dark"]{--bg:#14181F;--ink:#E8EAED;--muted:#A3ABB5;--line:#2A3039}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}.wrap{max-width:640px;margin:0 auto;padding:48px 16px}h1{font-size:24px;margin:0 0 12px}p{color:var(--muted)}.state{color:var(--ink);border-top:1px solid var(--line);padding-top:12px}</style>\n' +
    '<script>try{if(JSON.parse(localStorage.getItem("gs.theme"))==="dark")document.documentElement.dataset.theme="dark"}catch(e){}</script>\n' +
    '<script type="module" src="dist/' + entry + '.js"></script></head><body>' + body + '</body></html>\n';
  // Pages with the parts: the tokens and parts stylesheets, and the teacher's theme put on before anything is drawn (read only).
  const look = '<script>(function(){var L=' + JSON.stringify(tokens.LOOKS) + ',v=null;try{v=JSON.parse(localStorage.getItem("gs.look"))}catch(e){}if(L.indexOf(v)<0){var d=null;try{d=JSON.parse(localStorage.getItem("gs.theme"))}catch(e){}v=d==="dark"?"midnight":' + JSON.stringify(tokens.DEFAULT_LOOK) + '}document.documentElement.dataset.look=v})()</script>\n';
  // Settings > Display > Phone layout off (gs.phone "0", as the current app keeps it): a phone lays the page out as a computer would.
  const PHONE_VIEW = '<script>try{if(localStorage.getItem("gs.phone")==="0"&&Math.min(screen.width,screen.height)<600)document.querySelector("meta[name=viewport]").content="width=1100"}catch(e){}</script>\n';
  const partsPage = (title, entry, css, style, body, utilCss = '') => '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><link rel="icon" href="data:,"><title>' + title + '</title>\n' +
    '<script>' + sample + '</script>\n' + look + (entry === 'main' ? PHONE_VIEW : '') +
    '<link rel="stylesheet" href="dist/tokens.css"><link rel="stylesheet" href="dist/parts-css.css">' +
    css.map(c => (c === 'shell-css' && utilCss ? '<link rel="stylesheet" href="dist/' + c + '.css"><style id="gs-util">' + utilCss + '</style>' : '<link rel="stylesheet" href="dist/' + c + '.css">')).join('') +
    (style ? '<style>' + style + '</style>' : '') + '\n' +
    '<script type="module" src="dist/' + entry + '.js"></script></head><body>' + body + '</body></html>\n';
  fs.writeFileSync(path.join(OUT, 'index.html'), partsPage('Grading Studio', 'main', ['shell-css', 'focus-css', 'pages-css'], '.wrap{max-width:640px;margin:0 auto;padding:48px 16px}h1{font-size:var(--t5);margin:0 0 12px}.wrap p{color:var(--mute)}.state{color:var(--ink);border-top:1px solid var(--line);padding-top:12px}', '<div id="app"></div>', planUtilCss).replace('<link rel="icon" href="data:,">', () => rootHead()));
  fs.writeFileSync(path.join(OUT, 'gallery.html'), partsPage('Parts gallery', 'gallery', ['gallery-css'], '', '<div id="app"></div>'));
  fs.writeFileSync(path.join(OUT, 'proof.html'), page('Saved-work proof', 'proof', '<p>Saved-work proof page. Used by the checks, not by teachers.</p>'));
  fs.writeFileSync(path.join(OUT, 'planner.html'), PLANNER_PAGE);
  fs.writeFileSync(path.join(OUT, 'manifest.webmanifest'), JSON.stringify(MANIFEST, null, 1) + '\n');
  fs.writeFileSync(path.join(OUT, 'sw.js'), fs.readFileSync(path.join(NEXT, 'src/sw.js'), 'utf8'));
  writeVersion();
  const sizes = Object.entries(r.metafile.outputs).map(([f, o]) => path.basename(f) + ' ' + (o.bytes / 1024).toFixed(1) + ' KB').join(', ');
  console.log('new app: ' + sizes);
}
module.exports = { writeEngines, parseCssSelectors, extractEmittedDom, verifyCssCoverage };
if (require.main === module) build().catch(e => { console.error(e); process.exit(1); });
