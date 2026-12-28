/* ---------------- export ---------------- */
let xBusy = false;
const xAll = () => !!store.get('gs.xall', false);
// Students who got theirs early (Export one student's paper) can be left out of the class return. Off: everyone goes, so nobody is missed.
const xEarly = () => !!store.get('gs.xearly', false);
const gotEarly = st => !!(st.grade && st.grade.sent);
// "Keep marks editable"   // "Also include files with no marks"
const xEdit = () => store.get('gs.xedit', true) !== false;
// A video never goes back, even one she added or with "include everything": the student has it, and a class of them is too big for a ZIP.
const vidFile = f => /\.(mp4|mov|m4v|webm|mkv|3gp|3g2|avi|wmv|flv|mpe?g|mts|m2ts|ogv)$/i.test(f.name);
// Word files you edited or scored, any file you added; with "include everything", every file.
// A student's copy of her own Word rubric goes back once she has highlighted or typed in it, and stays out while it's still blank.
const rawOut = f => !viewable(f) && !!f.data && f.kind !== 'link' && !vidFile(f) && (f.virtual ? f.kind === 'docx' && (!!f.edited || !!(wordScore(f) && f.wscore.total != null)) : xAll() || !!f.edited || !!f.added || !!(wordScore(f) && f.wscore.total != null));
// A PDF standing in for the student's own Word paper (wordpdf.js, or her own Replace with the same name) is still their paper, not a file she added.
function madeFromWord(f) {
  if (!f || !f.added || !batch || !batch.removed || !/\.pdf$/i.test(f.name)) return false;
  return Object.keys(batch.removed).some(k => { const r = batch.removed[k]; if (r.by !== f.path || r.back || !WORD_RX.test(k)) return false; const base = k.slice(k.lastIndexOf('/') + 1).replace(WORD_RX, ''); return f.name === base + '.pdf' || (f.name.startsWith(base + ' (added ') && /^ \(added \d+\)\.pdf$/.test(f.name.slice(base.length))); });
}
const docAdded = (st, d) => d.pages.some(([path]) => { const f = fileByPath(st, path); return !!f && !!f.added && !madeFromWord(f); });
// A file you moved to another student goes back in that student's folder.
const outPath = (st, path) => batch.moved && batch.moved[path] === st.key && path.includes('/') ? st.key + path.slice(path.indexOf('/')) : path;
const rawItem = (st, f, keepFolders) => { const fp = outPath(st, f.path); return { st, f, raw: true, path: (keepFolders ? fp : (fp.includes('/') ? st.key + ' - ' : '') + f.name).replace(/[\\:*?"<>|]+/g, '-') }; };
function exportPlan(keepFolders, early = !xEarly()) {
  const out = [];
  for (const st of batch.students) for (const f of st.files.filter(rawOut)) out.push(rawItem(st, f, keepFolders));
  for (const st of batch.students) for (const d of layoutOf(st)) {
    if (xAll() ? !(docIn(st, d) || docAuto(st, d)) : (!docIn(st, d) || !(docMarked(st, d) || docAdded(st, d) || tnOut(st) || quietDoc(st, d)))) continue;   // typed notes that go back, a score or a comment are something to return
    const first = outPath(st, d.pages[0][0]), dir = first.includes('/') ? first.slice(0, first.lastIndexOf('/') + 1) : '';
    let path = dir + d.name.replace(/\.(png|jpe?g|gif|webp|bmp|heic|heif|tiff?|avif)$/i, '.pdf');
    if (!/\.pdf$/i.test(path)) path += '.pdf';
    if (!keepFolders) path = (dir ? st.key + ' - ' : '') + path.split('/').pop();
    out.push({ st, d, path: path.replace(/[\\:*?"<>|]+/g, '-') });
  }
  for (const st of batch.students) quietOut(st, out, keepFolders);
  if (!early) for (let i = out.length - 1; i >= 0; i--) if (gotEarly(out[i].st)) out.splice(i, 1);
  if (xOne()) oneEach(out);
  wordPages(out);
  const used = new Set();
  for (const o of out) { let p = o.path, k = 2; while (used.has(p.toLowerCase())) p = o.path.replace(/(\.[^./]+)?$/, ' (' + k++ + ')$1'); used.add(p.toLowerCase()); o.path = p; }
  return out;
}
// Nobody she has graded is left out (files.js quietDoc adds a PDF or picture nothing is drawn on). A student with only a Word paper
// gets that one, and a student with no paper to send (a talk, or a paper handed in on paper) gets the feedback page on its own.
function quietOut(st, out, keepFolders) {
  const n = saidTry(st); if (n < 0) return;
  const mine = f => !!f && !f.virtual && tryOfFile(st, f) === n, on = d => d.pages.some(([path]) => mine(fileByPath(st, path)));
  if (out.some(o => o.st === st && (o.d ? on(o.d) : wordCanPdf(o.f) && mine(o.f)))) return;
  const w = st.files.find(f => wordCanPdf(f) && mine(f));
  if (w) return void out.push(rawItem(st, w, keepFolders));
  if (layoutOf(st).some(d => !docAuto(st, d) && !docIn(st, d) && on(d)) || out.some(o => o.st === st && o.d)) return;   // she left it out herself, or her rubric page carries it
  const p = st.files.length ? outPath(st, st.files[0].path) : batch.students.some(s => s.files.some(f => f.path.includes('/'))) ? st.key + '/' : '';
  const name = fileSafe(st.key + ' - ' + asgName()) + '.pdf';
  out.push({ st, d: { name, pages: [], words: [] }, path: ((keepFolders ? p.slice(0, p.lastIndexOf('/') + 1) : '') + name).replace(/[\\:*?"<>|]+/g, '-') });
}
// Which file a feedback page belongs to: one for each student, and one for each try of a retake.
const tryOut = o => tryOfFile(o.st, o.d ? (o.d.pages.length ? fileByPath(o.st, o.d.pages[0][0]) : (o.d.words || [])[0]) : o.f);
const fbKey = o => o.st.key + '\n' + tryOut(o);
// A Word file can't hold a feedback page, so a Word paper going back alone becomes pages, with that page (or typed notes) in front. It
// stays a Word file when it already says it all: scored on a rubric inside it, and nothing more to say. With One PDF for each student
// off, a Word file she edited still goes as itself too. With No names every Word paper becomes pages, so names in it can be covered.
function wordPages(out) {
  const bare = xNoNames();
  for (const o of out.slice()) {
    if (!o.raw || !wordCanPdf(o.f)) continue;
    const st = o.st, n = tryOfFile(st, o.f), k = fbKey(o), w = wordScore(o.f);
    const front = (fbOn() || tnOut(st)) && gradeSaid(st, n) && !out.some(x => x.st === st && x.d && fbKey(x) === k) &&
      !(w && w.total != null && !n && !tnOut(st) && !(st.grade.comment || '').trim() && tryGrade(st).total === w.total);
    if (!front && !bare) continue;
    const it = { st, d: { name: o.f.name, pages: [], words: [o.f] }, one: true, path: o.path.replace(/\.[^./]+$/, '') + '.pdf' };
    out.splice(out.indexOf(o), !bare && !xOne() && rawOut(o.f) ? 0 : 1, it);
  }
}
// One PDF a student (gs.xone, on unless the teacher turns it off): every paper of theirs, and the feedback page in front, in one file to open.
// Their own Word papers join it as pages (drawn the way Convert to PDF draws them, with the teacher's comments). A scored Word
// rubric and a file that isn't a paper still go beside it as they are. A retake's earlier try is its own PDF, with its own feedback page.
// A student with a single paper gets that paper, as before.
const xOne = () => store.get('gs.xone', true) !== false;
const canJoin = o => !!o.d || (o.raw && wordCanPdf(o.f));
function oneEach(out) {
  const groups = new Map();
  for (const o of out) {
    if (!canJoin(o)) continue;
    const tn = tryOut(o), k = fbKey(o);
    if (!groups.has(k)) groups.set(k, { st: o.st, tn, list: [] });
    groups.get(k).list.push(o);
  }
  for (const { st, tn, list } of groups.values()) {
    if (list.length < 2) continue;
    const first = list.find(o => o.d) || list[0], dir = first.path.includes('/') ? first.path.slice(0, first.path.lastIndexOf('/') + 1) : '';
    const name = fileSafe([st.key, asgName(), tn ? tr(tryName(tn)) : ''].filter(Boolean).join(' - ')) + '.pdf';
    const d = { name, pages: list.filter(o => o.d).flatMap(o => o.d.pages), words: list.filter(o => !o.d).map(o => o.f) };
    out.splice(out.indexOf(list[0]), 1, { st, d, one: true, path: dir + name });
    for (const o of list.slice(1)) out.splice(out.indexOf(o), 1);
  }
}
// A Word paper that couldn't be drawn into the PDF (over 60 pages, say) still goes back, as the Word file, next to it.
function oneLeftOver(o) {
  const dir = o.path.includes('/') ? o.path.slice(0, o.path.lastIndexOf('/') + 1) : '', stem = o.path.slice(dir.length).replace(/\.pdf$/i, '');
  return (o.d.left || []).map(f => ({ path: dir + stem + ' - ' + fileSafe(f.name), bytes: f.data }));
}
// Each returned file is named for its student, the assignment, and what it is: "Ana Lee - River essay - Graded.pdf", or
// "- Feedback" when there is no score (a formative, or a paper with comments only). Folders stay as they came in, so each file still
// lands in its student's folder. A student with two files of the same kind keeps the turned-in name on the end to tell them apart.
// Turned off (gs.xnames false), files keep the names they were turned in with, as before.
const xNames = () => store.get('gs.xnames', true) !== false;
// No names (gs.xnonames, off unless she turns it on): every returned file is named by the student's place in the roster
// ("07 - River essay - Graded.pdf", the roster's order, students with no paper still counted) and carries no name anywhere:
// no student folders, no name on the feedback page, typed names on the pages covered as an assistant's copy covers them,
// comments with a name scrubbed, no original pages attached, no grade sheet. For uploading back by the number, by hand or by a helper.
const xNoNames = () => store.get('gs.xnonames', false) === true;
const rosterNum = st => { const all = batch.students, i = all.indexOf(st); return String(i + 1).padStart(Math.max(2, String(all.length).length), '0'); };
const fileSafe = s => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
const asgName = () => { const a = batch.assignment, f = a && findItem(a.id); return (f && f.it && f.it.name) || (a && a.name) || batch.name; };
// Graded: a score in the panel, a grade on the paper itself (typed or boxed by hand), or a scored Word rubric.
function outWord(st) {
  if (fmNow()) return tr('Feedback');
  const g = gradeOf(st);
  const scored = (g.total != null && !g.partial) || st.files.some(f => (f.scan && f.scan.found && f.scan.found.length) || !!f.hand || (!!f.wscore && f.wscore.total != null));
  return scored ? tr('Graded') : tr('Feedback');
}
function outStem(st, rn) { return [(rn || rosterNames()).get(st) || st.key, asgName(), outWord(st)].map(fileSafe).filter(Boolean).join(' - '); }
function nameOut(items) {
  if (xNoNames() && items.length) {
    for (const o of items) { const e = (o.path.match(/\.[^./]+$/) || [''])[0]; o.path = [rosterNum(o.st), asgName(), outWord(o.st)].map(fileSafe).filter(Boolean).join(' - ') + e; }
    const used = new Set();
    for (const o of items) { let p = o.path, k = 2; while (used.has(p.toLowerCase())) p = o.path.replace(/(\.[^./]+)?$/, ' (' + k++ + ')$1'); used.add(p.toLowerCase()); o.path = p; }
    return items;
  }
  if (!xNames()) {
    // Canvas and Moodle put uploads back by the names they gave, loose as they gave them; bringing them in put each under its student
    for (const o of items) { const p = o.path.split('/'); if (p.length === 2 && (SRC_CANVAS.test(p[1]) || SRC_MOODLE.test(p[1]))) o.path = p[1]; }
    return items;
  }
  if (!items.length) return items;
  const rn = rosterNames(), by = new Map(), ext = p => (p.match(/\.[^./]+$/) || [''])[0];
  for (const o of items) { if (!by.has(o.st)) by.set(o.st, []); by.get(o.st).push(o); }
  for (const [st, list] of by) {
    const stem = outStem(st, rn);
    const named = list.map(o => {
      const dir = o.path.includes('/') ? o.path.slice(0, o.path.lastIndexOf('/') + 1) : '', e = ext(o.path);
      let base = o.path.slice(dir.length, o.path.length - e.length);
      // "Student - " that a loose export put in front
      if (base.startsWith(st.key + ' - ')) base = base.slice(st.key.length + 3);
      const twin = list.filter(x => ext(x.path).toLowerCase() === e.toLowerCase()).length > 1;
      return dir + stem + (twin && !base.startsWith(stem) ? ' - ' + fileSafe(base) : '') + e;
    });
    list.forEach((o, i) => { o.path = named[i]; });
  }
  const used = new Set();
  for (const o of items) { let p = o.path, k = 2; while (used.has(p.toLowerCase())) p = o.path.replace(/(\.[^./]+)?$/, ' (' + k++ + ')$1'); used.add(p.toLowerCase()); o.path = p; }
  return items;
}
// Builds one returned file from its pages (possibly from several turned-in files), baking in every mark.
// fb: the feedback page goes in front (src/feedback.js), when there is anything for it to say.
// tn: her typed notes go with this file when the assignment gives them back (typednotes.js): after the feedback page, or last without one.
async function flattenDoc(st, d, dpi, edit, key, fb, tn) {
  const bare = xNoNames(), rx = bare ? coverRx(st) : null, ro = bare ? (await classCommon(), nameless(st)) : null, alone = !d.pages.length && !(d.words || []).length;
  if (bare) edit = false;   // the original pages carry the name
  // a score stamp goes out saying the score as it is now
  syncScoreStamps(st);
  await workerReady;
  const srcs = new Map();
  const src = async path => {
    if (!srcs.has(path)) {
      const f = fileByPath(st, path);
      // less any marks from other apps that are hers now
      const bytes = await viewBytes(f);
      srcs.set(path, { f, js: await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise, lib: await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }) });
    }
    return srcs.get(path);
  };
  const out = await PDFLib.PDFDocument.create();
  // so a flattened file brought back in can say why its marks can't be changed
  out.setCreator('Grading Studio'); out.setProducer('Grading Studio');
  if (bare) { out.setTitle(''); out.setAuthor(''); }
  try {
    // no paper to send: the feedback page is the file, whatever the option says
    // the pages whose comments won't all fit beside them, and how many more pages those take: the feedback page's page numbers count them
    const over = [], hers = (f, p) => marksMine(f.marks[p] || [], f, st).concat((f.kami && f.kami[p] && f.kami[p].notes) || []);
    if (fb || alone) for (let k = 0; k < d.pages.length; k++) {
      const [path, p] = d.pages[k], ns = hers(fileByPath(st, path), p).filter(m => m.t === 'note'); if (ns.length < 2 && !ns.some(m => (m.text || '').length > 500)) continue;
      const { f, js } = await src(path), v = vpRot(f, p, await js.getPage(p + 1), 1); over[k] = morePages(bare ? scrubMarks(ns, rx) : ns, v.width, v.height);
    }
    const said = fb || alone ? fbData(st, d, over) : null, notes = !!tn && tnOut(st);
    // only Word papers: a Letter page
    let W0 = 612, H0 = 792;
    if ((said || notes) && d.pages.length) { const [p0, n0] = d.pages[0], { f: f0, js: j0 } = await src(p0), v0 = vpRot(f0, n0, await j0.getPage(n0 + 1), 1); W0 = v0.width; H0 = v0.height; }
    if (said && notes) said.tn = tnPagesOf(st, W0, H0).length;
    if (said) await fbAddPages(out, said, W0, H0, dpi, notes, alone);
    if (said && notes) await tnAddPages(out, st, W0, H0, dpi, !alone);
    for (const [path, p] of d.pages) {
      const { f, js, lib } = await src(path);
      if (bare) {   // the page as an assistant's copy draws it: her marks (names in them scrubbed), the lighting, and black boxes over names
        const r = await sharePage(st, f, js, p, dpi / 72, rx, ro, { light: !!lightOpts().exp, paged: true });
        out.addPage([r.W + r.side, r.H]).drawImage(await out.embedJpg(await canvasJpg(r.c, 0.88)), { x: 0, y: 0, width: r.W + r.side, height: r.H });
        r.c.width = r.c.height = 0; if (r.over.length) await moreAddPages(out, r.over, r.nums, r.W, r.H, dpi); continue;
      }
      const marks = hers(f, p);
      const Lx = lightOpts().exp ? lightForPage(st, f, p) : null;
      // A locked (encrypted) PDF can't be copied page for page; its copies come out blank, so those pages are redrawn instead.
      if (!marks.length && !(f.kami && f.kami[p]) && !Lx && !lib.isEncrypted && !skewOf(f, p)) {
        const [cp] = await out.copyPages(lib, [p]);
        if (rotOf(f, p)) cp.setRotation(PDFLib.degrees((cp.getRotation().angle + rotOf(f, p)) % 360));
        out.addPage(cp); continue;
      }
      const page = await js.getPage(p + 1);
      const vp1 = vpRot(f, p, page, 1), W = vp1.width, H = vp1.height;
      const side = marks.some(m => m.t === 'note') ? sideFor(W) : 0;
      const scale = dpi / 72;
      const c = document.createElement('canvas');
      c.width = Math.ceil((W + side) * scale); c.height = Math.ceil(H * scale);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, ...vpDraw(f, p, page, scale), annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
      scanClip(ctx, f, p, W * scale, c.width, c.height);
      // the page only, before her marks
      if (Lx) lightCanvas(ctx, Math.min(c.width, Math.ceil(W * scale)), c.height, Lx);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const { over: more = [] } = drawMarks(ctx, marks, W, H, side, null, true);
      const jpg = await canvasJpg(c, 0.88);
      const img = await out.embedJpg(jpg);
      out.addPage([W + side, H]).drawImage(img, { x: 0, y: 0, width: W + side, height: H });
      c.width = c.height = 0; page.cleanup();
      if (more.length) await moreAddPages(out, more, numbered(marks.filter(m => m.t === 'note'), true), W, H, dpi);
    }
    // One PDF a student: their Word papers follow, as pages. One that can't be drawn goes back as the Word file beside it (d.left).
    if (d.words && d.words.length) {
      // what was typed a moment ago is in the file first
      if (typeof wordSaves !== 'undefined') await Promise.all([...wordSaves].map(s => s()));
      d.left = [];
      for (const f of d.words) {
        try {
          const wb = await wordPagesPdf(f);
          if (bare) await wordBare(out, st, f, wb, dpi, rx, ro);
          else { const wl = await PDFLib.PDFDocument.load(wb); for (const cp of await out.copyPages(wl, wl.getPageIndices())) out.addPage(cp); }
        } catch (er) { if (bare) throw er; console.error(f.path, er); d.left.push(f); }   // with No names the Word file itself never goes: the name is in it
      }
    }
    // The mark key: what each proofreading mark on this file means, on its own page(s) after the last one, the last page's size.
    // Reopening an editable export rebuilds from the original pages, so the key never comes back in as a page.
    const rows = key ? keyRows(d.pages.flatMap(([path, p]) => fileByPath(st, path).marks[p] || [])) : [];
    if (rows.length && d.pages.length) {
      const [lp, lpn] = d.pages[d.pages.length - 1], { f: lf, js: ljs } = await src(lp), lv = vpRot(lf, lpn, await ljs.getPage(lpn + 1), 1);
      let W = lv.width, H = lv.height;
      if (W < 300 || H < 300 || W > 2000 || H > 2000) { W = 612; H = 792; }
      const scale = dpi / 72;
      for (let from = 0; from < rows.length;) {
        const c = document.createElement('canvas'); c.width = Math.ceil(W * scale); c.height = Math.ceil(H * scale);
        const ctx = c.getContext('2d'); ctx.setTransform(scale, 0, 0, scale, 0, 0);
        from += drawKeyPage(ctx, rows, from, W, H);
        out.addPage([W, H]).drawImage(await out.embedJpg(await canvasJpg(c, 0.9)), { x: 0, y: 0, width: W, height: H });
        c.width = c.height = 0;
      }
    }
    if (notes && !said) await tnAddPages(out, st, W0, H0, dpi, false);
    // the original pages and her own marks go along, so bringing the file back in opens it ready to change
    if (edit && d.pages.length) {
      const paths = [...new Set(d.pages.map(([path]) => path))];
      const info = { v: 1, pages: d.pages.map(([path, p]) => { const f = fileByPath(st, path); return [paths.indexOf(path), p, marksMine(f.marks[p] || [], f, st), rotOf(f, p), skewOf(f, p)]; }) };
      for (let k = 0; k < paths.length; k++) await out.attach(await viewBytes(fileByPath(st, paths[k])), 'gs-original-' + (k + 1) + '.pdf', { mimeType: 'application/pdf', description: 'Original pages, for reopening in Grading Studio' });
      await out.attach(new TextEncoder().encode(JSON.stringify(info)), 'grading-studio.json', { mimeType: 'application/json', description: 'Marks, for reopening in Grading Studio' });
    }
  } finally { for (const v of srcs.values()) v.js.destroy(); }
  const bytes = await out.save();
  if (!edit || !d.pages.length) return bytes;
  const tail = new TextEncoder().encode('\n' + GS_TAIL + '\n'), all = new Uint8Array(bytes.length + tail.length);
  all.set(bytes); all.set(tail, bytes.length); return all;
}
// What covering needs for a file that promises no names: typed names are found on its pages even when she covers names herself
// while marking (names.js nameFindOn), since nobody looks at these pages before they go.
const nameless = st => ({ ...shareOpts(st), find: true });
// A Word paper's pages with No names on: pictures with black boxes over the names, as its PDF pages have.
async function wordBare(out, st, f, bytes, dpi, rx, ro) {
  const js = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  try {
    for (let p = 0; p < js.numPages; p++) {
      const r = await sharePage(st, f, js, p, dpi / 72, rx, ro, { paged: true });
      out.addPage([r.W + r.side, r.H]).drawImage(await out.embedJpg(await canvasJpg(r.c, 0.88)), { x: 0, y: 0, width: r.W + r.side, height: r.H });
      r.c.width = r.c.height = 0; if (r.over.length) await moreAddPages(out, r.over, r.nums, r.W, r.H, dpi);
    }
  } finally { js.destroy(); }
}
// Saving into a folder always makes a new one in it ("Marked - Essay", then "Marked - Essay (2)"), so nothing already there is ever
// written over: with the turned-in names kept, a file's path is the original paper's own.
async function newFolder(dir, name) {
  for (let k = 1; ; k++) {
    const n = fileSafe(name) + (k > 1 ? ' (' + k + ')' : '');
    try { await dir.getDirectoryHandle(n); }
    catch (er) { if (er && er.name === 'NotFoundError') return dir.getDirectoryHandle(n, { create: true }); if (!er || er.name !== 'TypeMismatchError') throw er; }
  }
}
async function openExport() {
  saveNow(); commitEditors(); wordScoresAll();
  if (batch.lineBusy) await batch.lineRun;
  if (!scanned || scanP) {
    tabNext('return');
    const wait = waitDlg('Return marked files', 'Reading the files first…');
    await scanAll();
    // she closed it while it read
    if (!wait.isConnected) return;
  }
  let keep = true, dpi = 150;
  const plan = exportPlan(true);
  // got theirs early, and of those, left out now
  const early = [...new Set(exportPlan(true, true).map(o => o.st))].filter(gotEarly), nOut = xEarly() ? early.length : 0;
  const nStu = new Set(plan.map(o => o.st)).size, skipped = batch.students.length - nStu - nOut;
  // left out by her; the check above lists files with no marks
  const nLeft = batch.students.reduce((a, st) => a + layoutOf(st).filter(d => !docAuto(st, d) && !docIn(st, d)).length, 0);
  const nKey = plan.filter(o => o.d && keyRows(o.d.pages.flatMap(([path, p]) => fileByPath(o.st, path).marks[p] || [])).length).length;
  const optsOpen = !!store.get('gs.xopts', false);
  const canDir = !!(window.showDirectoryPicker && window.self === window.top);
  const earlyBox = early.length ? '<label class="chk xearly"><input type="checkbox" id="xEarly"' + (xEarly() ? ' checked' : '') + '> Leave out the ' + (early.length === 1 ? 'student who' : early.length + ' students who') + ' got theirs early</label><p class="xhint">' + early.slice(0, 4).map(st => esc(shownName(st, batch.students.indexOf(st)))).join(', ') + (early.length > 4 ? ' and ' + (early.length - 4) + ' more' : '') + '. ' + (xEarly() ? 'Untick to send theirs again with everyone else’s.' : 'Theirs go again with everyone else’s.') + '</p>' : '';
  const allBox = '<label class="chk"><input type="checkbox" id="xAll"' + (xAll() ? ' checked' : '') + '> Also send back files with no marks (Word files, other files and unmarked pages, never videos)</label>';
  tabNext('return');
  openDlg('<div class="bh"><h2>Return marked files</h2><button class="icon" data-close aria-label="Close">✕</button></div><div class="bb xp"><div class="rtmain">' +
    (plan.length
      ? '<p class="xbig">' + plan.length + (plan.length === 1 ? ' file' : ' files') + ' ready</p>' +
        '<p class="xsub">From ' + nStu + (nStu === 1 ? ' student' : ' students') + ', in their own folders, ready to ' + (sysName() ? 'upload back on ' + esc(sysName()) : 'hand back') + '.' +
          (skipped ? ' ' + skipped + ' ' + (skipped === 1 ? 'student has' : 'students have') + ' no score, comment or marks, so they’re left out.' : '') +
          (nLeft ? ' ' + nLeft + (nLeft === 1 ? ' file you left out isn’t' : ' files you left out aren’t') + ' in it.' : '') + '</p>' +
        earlyBox +
        exportCheckHtml(exportCheck()) +
        '<button class="btn primary xgo" data-go="zip">Download ZIP</button><div id="rtState">' + returnedHtml() + '</div>' +
        ((canDir || G.email) ? '<p class="xalt">or ' + [canDir ? '<button class="link" data-go="dir">save into a folder…</button>' : '', G.email ? '<button class="link" data-go="drive">save to Google Drive</button>' : ''].filter(Boolean).join(' or ') + '</p>' : '') +
        '<div class="prog" hidden><i></i></div><p class="muted" id="xStatus" style="font-size:13px"></p>' +
        '<details class="xopts" id="xOpts"' + (optsOpen ? ' open' : '') + '><summary>Options: <span id="xOptsSay"></span></summary>' +
          '<label class="chk"><input type="checkbox" id="xKeep" checked> Keep student folders</label>' +
          '<label class="chk"><input type="checkbox" id="xOne"' + (xOne() ? ' checked' : '') + '> One PDF for each student</label><p class="xhint">Their marked papers in one file, the feedback page first. Word papers become pages too. A Word rubric you scored still goes as a Word file.</p>' +
          '<label class="chk"><input type="checkbox" id="xNames"' + (xNames() ? ' checked' : '') + '> Name each file by student and assignment</label><p class="xhint" id="xNamesSay"></p>' +
          '<label class="chk"><input type="checkbox" id="xSheet" checked> Add the grade sheet (a crop of each typed grade, in ' + listOrder() + ')</label>' +
          '<label class="chk"><input type="checkbox" id="xEdit"' + (xEdit() ? ' checked' : '') + '> Keep marks editable</label><p class="xhint">Bring a file back in later and change its marks. Files are about twice as big.</p>' +
          '<label class="chk"><input type="checkbox" id="xKey"' + (keyOn() ? ' checked' : '') + '> Add a key to the marks used on each paper</label><p class="xhint">' + (!nKey ? 'No file has proofreading marks yet. ' : nKey === plan.length ? (nKey === 1 ? 'The file gets one. ' : 'All ' + nKey + ' files get one. ') : nKey + ' of the ' + plan.length + ' files ' + (nKey === 1 ? 'gets' : 'get') + ' one. ') + '<button class="link" data-mkey>Change what they mean…</button></p>' +
          '<label class="chk"><input type="checkbox" id="xFb"' + (fbOn() ? ' checked' : '') + '> Put a feedback page in front of each paper</label><p class="xhint">The score, each rubric row with what its level means, your comment, and the comments on the paper with their page numbers.</p>' +
          allBox +
          '<div class="chk" style="cursor:default">Sharpness <span class="seg" id="xDpi"><button data-dpi="150" aria-pressed="true">Standard</button><button data-dpi="220" aria-pressed="false">Extra sharp</button></span></div>' +
        '</details>' +
        '<p class="xfoot">Your original files don’t change. A file you marked anywhere goes back whole, every page in order. Word rubrics you scored go back as Word files. ' + (xAll() ? 'Files with no marks go too.' : 'Files with no marks stay out.') + ' Comments go in a right-hand margin.</p>'
      : (nOut ? '<p style="margin-top:0">Everyone with marked work got theirs early.</p>' + earlyBox : '<p style="margin-top:0">Nothing is marked yet. Mark a paper and it will show up here.</p>') + exportCheckHtml(exportCheck()) + allBox + '<div id="rtState">' + returnedHtml() + '</div>') +
    '</div>' + returnSideHtml() + '</div><div class="bf"><button class="btn" data-close>Close</button></div>', true, 'lg');
  const box = $('#dlgBox');
  // The Options line says what's on, so she doesn't have to open it to know.
  const optsSay = () => {
    const el = $('#xOptsSay'); if (!el) return;
    const on = [];
    if ($('#xOne').checked) on.push('one PDF a student');
    if ($('#xKeep').checked) on.push('student folders');
    if ($('#xNames').checked) on.push('files named by student');
    if ($('#xSheet').checked) on.push('grade sheet');
    if ($('#xEdit').checked) on.push('marks stay editable');
    if ($('#xKey').checked) on.push('mark key');
    if ($('#xFb').checked) on.push('feedback page');
    if (xAll()) on.push('files with no marks too');
    if (dpi > 150) on.push('extra sharp');
    // one piece each, so each can be put into the app's language
    el.innerHTML = on.length ? on.map(x => '<span>' + x + '</span>').join(', ') : 'none';
  };
  // An example name from the first file on the list, so she sees what students will get.
  const namesSay = () => {
    const el = $('#xNamesSay'); if (!el) return;
    const o = plan[0]; if (!o) { el.textContent = ''; return; }
    // names hidden while she marks: no name here either
    const one = anonOn() ? [tr('Student name'), asgName(), outWord(o.st)].map(fileSafe).join(' - ') + '.pdf' : nameOut([{ ...o }])[0].path.split('/').pop();
    el.textContent = xNames() ? 'Like “' + one + '”. Graded when it has a score, Feedback when it doesn’t.' : 'Files keep the names they were turned in with.';
  };
  optsSay(); namesSay();
  const xo = $('#xOpts'); if (xo) xo.ontoggle = () => store.set('gs.xopts', xo.open);
  box.onchange = e => { optsSay(); if (e.target.id === 'xEdit') store.set('gs.xedit', e.target.checked); if (e.target.id === 'xKey') setKey(v => { v.on = e.target.checked; }); if (e.target.id === 'xFb') store.set('gs.xfb', e.target.checked); if (e.target.id === 'xNames') { store.set('gs.xnames', e.target.checked); namesSay(); } if (e.target.id === 'xAll') { store.set('gs.xall', e.target.checked); renderTools(); openExport(); } if (e.target.id === 'xEarly') { store.set('gs.xearly', e.target.checked); openExport(); } if (e.target.id === 'xOne') { store.set('gs.xone', e.target.checked); renderTools(); openExport(); } };
  box.onclick = async e => {
    if (e.target.closest('[data-close]')) return closeDlg();
    const ck = e.target.closest('[data-chk]'); if (ck) { return toPaper(+ck.dataset.chk, ck.dataset.file || undefined); }
    if (e.target.closest('[data-chksheet]')) return openSheet();
    if (returnSideClick(e)) return;
    if (e.target.closest('[data-mkey]')) { if (xBusy) return toast('The last export is still going. It will say when it’s done.'); closeDlg(); return openMarkKey(openExport); }
    const d = e.target.closest('[data-dpi]');
    if (d) { dpi = +d.dataset.dpi; for (const x of $('#xDpi').children) x.setAttribute('aria-pressed', x === d); optsSay(); return; }
    const go = e.target.closest('[data-go]'); if (!go) return;
    if (xBusy) return toast('The last export is still going. It will say when it’s done.');
    keep = $('#xKeep').checked;
    // one feedback page a student, on the first of their files; typed notes once a student
    const withSheet = $('#xSheet').checked, editable = $('#xEdit').checked, withKey = $('#xKey').checked, withFb = $('#xFb').checked, fbGiven = new Set(), tnGiven = new Set();
    // Closing the box doesn't stop the export: it finishes, and the last word comes up on its own.
    const say = (t, last) => { const el = $('#xStatus'); if (el) el.textContent = t; else if (last) toast(t, 6000); };
    let dir = null;
    if (go.dataset.go === 'dir') {
      try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'grading-studio' }); }
      catch (er) { if (er && er.name !== 'AbortError') toast('This browser didn’t allow saving to a folder. Use Download ZIP.'); return; }
    }
    for (const b of box.querySelectorAll('[data-go]')) b.disabled = true;
    const bar = box.querySelector('.prog'); bar.hidden = false;
    xBusy = true;
    const files = {}, failed = [];
    let items = [], into = null;
    // One file that can't be made or written is noted for the end, and the rest carry on.
    const putOut = async (path, make, st) => {
      try {
        const bytes = await make();
        if (dir) {
          const parts = path.split('/'); let h = await (into ||= newFolder(dir, 'Marked - ' + batch.name));
          for (const part of parts.slice(0, -1)) h = await h.getDirectoryHandle(part, { create: true });
          const w = await (await h.getFileHandle(parts[parts.length - 1], { create: true })).createWritable(); await w.write(bytes); await w.close();
        } else files[path] = [bytes, { level: 0 }];
        return true;
      } catch (er) { console.error(path, er); failed.push({ path, st, why: exportWhy(er, !!dir) }); return false; }
    };
    try {
      // Grades are read and cropped first, from the files as they are now; then everything is flattened.
      say('Reading the grades…');
      await scanAll((n, t) => { bar.firstChild.style.width = (30 * n / t) + '%'; });
      items = nameOut(exportPlan(keep));
      if (withSheet && !xNoNames()) {   // the grade sheet lists every name
        const name = ('Grade sheet - ' + batch.name + '.pdf').replace(/[\\/:*?"<>|]+/g, '-');
        await putOut(name, buildSheetPdf);
      }
      let nOut = 0;
      for (let i = 0; i < items.length; i++) {
        say('Baking in marks ' + (i + 1) + ' of ' + items.length + '…');
        bar.firstChild.style.width = (30 + 70 * i / items.length) + '%';
        // one feedback page a student, and a retake's earlier try has its own
        const fk = fbKey(items[i]);
        if (await putOut(items[i].path, () => items[i].raw ? items[i].f.data : flattenDoc(items[i].st, items[i].d, dpi, editable, withKey, withFb && !fbGiven.has(fk) && !!fbGiven.add(fk), !tnGiven.has(items[i].st) && !!tnGiven.add(items[i].st)), items[i].st)) nOut++;
        if (items[i].one) for (const x of oneLeftOver(items[i])) if (await putOut(x.path, () => x.bytes, items[i].st)) nOut++;
      }
      await unopenable(failed);
      bar.firstChild.style.width = '100%';
      let done = '';
      if (!dir && !Object.keys(files).length) say('Nothing could be exported.', true);
      else if (go.dataset.go === 'drive') {
        const plain = {}; for (const [k, v] of Object.entries(files)) plain[k] = v[0];
        const fname = 'Marked - ' + batch.name;
        await saveToDrive(fname, plain, (n, t) => { say('Saving to Google Drive ' + n + ' of ' + t + '…'); });
        say(done = 'Done. Saved to Google Drive in “' + fname + '”' + (saveToDrive.where !== 'next' ? ', in My Drive.' : batch.drive.kind === 'folder' ? ', inside the folder you opened.' : batch.drive.kind === 'zip' ? ', next to the ZIP you opened.' : ', next to the papers you opened.'), true);
      } else {
        if (!dir) saveBlob('Marked - ' + batch.name + '.zip', new Blob([fflate.zipSync(files)], { type: 'application/zip' }));
        say(done = 'Done. ' + nOut + (nOut === 1 ? ' file' : ' files') + (dir ? ' saved into “' + dir.name + '”, in the folder “' + ((await (into || Promise.resolve()).catch(() => null)) || dir).name + '”.' : ' in the ZIP.'), true);
      }
      if (nOut && (dir || Object.keys(files).length)) setReturned(nOut, done);
      exportReport(failed);
    } catch (er) {
      console.error(er); say('Something went wrong: ' + (er.message || er), true);
    }
    xBusy = false;
    for (const b of box.querySelectorAll('[data-go]')) b.disabled = false;
  };
}
// Export one student's paper on its own, right after marking it, so their feedback can go out now.
// Same rules as Export marked (a file with any mark goes back whole, scored Word rubrics as Word files) and her saved export options.
function sentWhen(t) {
  const d = new Date(t), now = new Date(), hm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? hm : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + hm;
}
function oneOutHtml(st) {
  // the same height with nothing to export, so Previous and Next stay where they were
  if (!st.files.length) return '<div class="oneout" aria-hidden="true"><span class="link oneout-gap">&nbsp;</span></div>';
  const nm = anonOn() ? 'this' : esc(st.key) + '’s', g = st.grade;
  return '<div class="oneout"><button class="link" id="oneOutBtn" title="Download just this student’s marked file, ready to upload. Uses the options on the Return tab.">Export ' + nm + ' paper now</button>' +
    '<p class="oneout-say' + (g.sent ? ' ok' : '') + '" id="oneOutSay">' + (g.sent ? '✓ Exported at ' + esc(sentWhen(g.sent)) + '. Export again after any change.' : '') + '</p></div>';
}
async function exportOne(st) {
  if (xBusy) return toast('The last export is still going. It will say when it’s done.');
  const btn = $('#oneOutBtn'), say = t => { const el = $('#oneOutSay'); if (el) { el.className = 'oneout-say'; el.textContent = t; } };
  saveNow(); commitEditors(); wordScoresAll();
  if (batch.lineBusy) await batch.lineRun;
  const b0 = batch, mine = () => nameOut(exportPlan(false, true).filter(o => o.st === st));
  let items = mine();
  // a typed grade alone counts as a mark
  if ((!items.length || st.files.some(f => viewable(f) && f.kami === undefined)) && (!scanned || scanP)) { say('Reading the paper first…'); await scanAll(); if (batch !== b0) return; items = mine(); }
  const who = anonOn() ? 'this paper' : st.key + '’s paper';
  if (!items.length) { renderGrade(); return toast('Nothing on ' + who + ' is marked yet. Mark it, then export.'); }
  xBusy = true; if (btn) btn.disabled = true;
  const files = {}, failed = [];
  let tnGiven = false; const fbGiven = new Set();
  try {
    for (let i = 0; i < items.length; i++) {
      say(items.length > 1 ? 'Baking in marks ' + (i + 1) + ' of ' + items.length + '…' : 'Baking in marks…');
      const o = items[i];
      // her own download names each file for its student
      const base = o.path.split('/').pop(), name = xNoNames() || xNames() || base.includes(st.key) ? base : st.key + ' - ' + base;
      try {
        files[name] = o.raw ? o.f.data : await flattenDoc(st, o.d, 150, xEdit(), keyOn(), fbOn() && !fbGiven.has(fbKey(o)) && !!fbGiven.add(fbKey(o)), !tnGiven && (tnGiven = true));
        if (o.one) for (const x of oneLeftOver(o)) files[x.path.split('/').pop()] = x.bytes;
      }
      catch (er) { console.error(o.path, er); failed.push({ path: o.path, st, why: exportWhy(er, false) }); }
    }
    const names = Object.keys(files);
    if (!names.length) throw new Error('the file couldn’t be made');
    if (names.length === 1) await saveBlob(names[0], new Blob([files[names[0]]], { type: /\.pdf$/i.test(names[0]) ? 'application/pdf' : 'application/octet-stream' }));
    else { const z = {}; for (const n of names) z[n] = [files[n], { level: 0 }]; await saveBlob((xNoNames() ? fileSafe(rosterNum(st) + ' - ' + asgName()) : xNames() ? outStem(st) : st.key + ' - ' + batch.name) + '.zip', new Blob([fflate.zipSync(z)], { type: 'application/zip' })); }
    if (batch !== b0) return;
    if (!failed.length) { st.grade.sent = Date.now(); saveSoon(); }   // they don't have all of it yet
    toast(anonOn() ? (names.length === 1 ? 'Saved this student’s file.' : 'Saved ' + names.length + ' files for this student in one ZIP.') : names.length === 1 ? 'Saved “' + names[0] + '”.' : 'Saved ' + names.length + ' files for ' + (anonOn() ? 'this student' : st.key) + ' in one ZIP.', 5000);
    if (failed.length) sayDlg(failed.length + (failed.length === 1 ? ' file couldn’t' : ' files couldn’t') + ' be made: ' + failed.map(f => f.path.split('/').pop() + ' (' + f.why + ')').join(', ') + '. The rest downloaded.');
  } catch (er) { console.error(er); toast('Something went wrong: ' + (er.message || er), 6000); }
  finally { xBusy = false; }
  if (batch === b0) { renderList(); if (batch.students[cur] === st) renderGrade(); }
}
// Inside a published claude.ai page, files are offered through its downloads prompt; as a local file, a normal download.
const downloadsP = window.claude && typeof window.claude.use === 'function' ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function saveBlob(name, blob) {
  name = name.replace(/[\\/:*?"<>|]+/g, '-');
  const dl = await downloadsP;
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); return; }
    catch (e) { if (e && e.code === 'declined') return; if (e && e.code === 'rate_limited') { toast('One moment, then try again'); return; } }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]+/g, '-');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

