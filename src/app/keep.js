/* ---------------- keeping work in this browser ---------------- */
let saveT, saveDue = false;
function saveSoon() { groupSync(); clearTimeout(saveT); saveSeq++; saveDue = true; saveT = setTimeout(saveNow, 500); const el = $('#saveState'); if (el && batch) { el.textContent = 'Saving…'; el.dataset.st = 'Saving…'; } }
function saveNow(leaving) {
  if (!batch || !tabLive()) return;
  clearTimeout(saveT); saveDue = false;
  if (batch.revs && tabForgot(batch)) return tabLetGo();
  const data = { t: Date.now(), carry: batch.carry, cur, ck: batch.students[cur] && batch.students[cur].key, setup, cls: batch.classId, share: batch.share, drive: batch.drive, light: batch.light, lightOpt: batch.lightOpt, lightPg: batch.lightPg, lightPgL: batch.lightPgL, anon: batch.anon, moved: batch.moved, removed: batch.removed, refSkip: batch.refSkip, quiz: batch.quiz, groups: groupsSave(false), ...(groupsSave(true) ? { groupsOwn: groupsSave(true) } : {}), returned: batch.returned || undefined, read: (batch.read = paperReads()), s: {} };
  if (batch.vrot) data.vrot = batch.vrot;   // videos turned the right way up (video.js); no key at all without one
  if (batch.clips && batch.clips.length) data.clips = batch.clips;   // parts of videos to show the class (video.js); no key at all without one
  if (batch.goal) data.goal = batch.goal;   // a learning goal for the whole score (goals.js); no key at all without one
  for (const st of batch.students) {
    const held = rubricHeld(st);   // marks on a rubric copy whose file is missing from this browser just now stay saved
    const f = { ...held.f };
    for (const fl of st.files.concat(st.gone || [])) if (Object.values(fl.marks).some(a => a.length)) f[fl.path] = fl.marks;   // a removed file keeps its marks for Bring back
    const g = st.grade;
    const hb = { ...held.h };
    for (const fl of st.files) if (fl.hand) hb[fl.path] = fl.hand;
    const inc = st.inc && Object.keys(st.inc).length ? st.inc : undefined;
    const tr = { ...held.tr }; for (const fl of st.files) if (fl.tr) tr[fl.path] = fl.tr;
    const im = { ...held.im }, imn = []; for (const fl of st.files) { if (impHas(fl)) im[fl.path] = fl.imp; if (fl.impNo) imn.push(fl.path); }
    const rt = { ...held.r, ...scanOwn(st, 'rot', 'didTurn', rotToSave) }, sk = { ...held.sk, ...scanOwn(st, 'skew', 'didSkew') };
    if (Object.keys(im).length || imn.length || Object.keys(rt).length || Object.keys(sk).length || Object.keys(tr).length || Object.keys(hb).length || st.layout || st.forder || inc || Object.keys(f).length || g.rubric.some(v => v != null) || g.points !== '' || g.comment || hasSheet(g) || g.status || g.at)
      data.s[st.key] = { f, g, h: hb, L: layoutKept(st) || undefined, Lp: st.layout ? 1 : undefined, o: st.forder || undefined, inc, tr: Object.keys(tr).length ? tr : undefined, r: Object.keys(rt).length ? rt : undefined, sk: Object.keys(sk).length ? sk : undefined, im: Object.keys(im).length ? im : undefined, imn: imn.length ? imn : undefined };
  }
  data.scan = scanSave();
  // Someone with work saved who isn't on the list just now (no paper, and not on the roster here) keeps it: they'd only be off the list until the roster comes.
  const listed = new Set(batch.students.map(st => st.key));
  for (const [k, r] of Object.entries(batch.lastS || {})) if (!listed.has(k)) data.s[k] = r;
  batch.lastS = data.s;
  if (!saveBad.has(batch.id)) batch.wasOk = batch.revs;   // a change whose save failed still has to count as this tab's own, until one works
  const was = batch.wasOk;
  stampWork(batch, data);
  if (tabsBehind(batch)) return saveBehind(batch, data, was, leaving);
  return writeWork(batch, data);
}
// "Picked up where you left off" is said once for an assignment in each visit, and only on the assignment's own screens:
// the last assignment is also opened quietly behind Today, a class page or Settings, where the note meant nothing.
function pickedUpNew(id) {
  if (!/^#\/a\//.test(location.hash)) return false;
  try { const said = JSON.parse(sessionStorage.getItem('gs.pickedUp') || '[]'); if (said.includes(id)) return false; sessionStorage.setItem('gs.pickedUp', JSON.stringify(said.concat(id).slice(-40))); } catch (e) {}
  return true;
}
// What a save keeps for a student whose rubric copy isn't on the paper (its file is missing from this browser): the work saved on
// that copy last time, so it is there again once the file is chosen again. Without this a save keeps only the files on the paper.
function rubricHeld(st) {
  const out = { f: {}, h: {}, tr: {}, r: {}, sk: {}, im: {} }, prev = batch.lastS && batch.lastS[st.key];
  if (!prev || !setup.rubricPage || st.files.some(f => f.virtual)) return out;
  const here = new Set(st.files.concat(st.gone || []).map(f => f.path));
  for (const k of Object.keys(out)) for (const [p, v] of Object.entries(prev[k] || {})) if (rubricPath(p) && !here.has(p)) out[k][p] = v;
  return out;
}
// The same for where the rubric copy's pages sat: put back into the layout to save, near the place they had.
function layoutKept(st) {
  const prev = batch.lastS && batch.lastS[st.key];
  if (!st.layout || !prev || !prev.L || !setup.rubricPage || st.files.some(f => f.virtual)) return st.layout;
  const here = new Set(st.files.map(f => f.path)), on = new Set(st.layout.flatMap(d => d.pages.map(([q, p]) => q + '|' + p)));
  let L = null;
  prev.L.forEach((d, i) => (d.pages || []).forEach(([q, p], k) => {
    if (!rubricPath(q) || here.has(q) || on.has(q + '|' + p)) return;
    L = L || st.layout.map(x => ({ ...x, pages: x.pages.slice() }));
    const doc = L[Math.min(i, L.length - 1)]; if (!doc) return;
    doc.pages.splice(Math.min(k, doc.pages.length), 0, [q, p]);
  }));
  return L || st.layout;
}
function restore() {
  const data = srcJoin(newestWork(store.get(batch.id, null), batch.keptWork));
  if (!data) return;
  if (data.carry) batch.carry = data.carry;
  if (data.setup && data.setup.spot) setup.spot = data.setup.spot;
  batch.moved = data.moved || {};
  // Someone with no folder is only here because of the work on them: a paper that was moved to them, or a score, comment or status. They come back before anything is put on them.
  for (const [path, key] of Object.entries(batch.moved)) {
    if (!batch.students.some(s => s.key === key) && batch.students.some(s => s.files.some(f => f.path === path))) batch.students.push(gapStudent(key));
    moveFileNow(path, key);
  }
  for (const [key, s] of Object.entries(data.s)) if (gradeHasWork(s.g) && !batch.students.some(st => st.key === key)) batch.students.push(gapStudent(key));
  let n = 0;
  for (const st of batch.students) {
    const s = data.s[st.key]; if (!s) continue;
    if (s.o) st.forder = s.o;
    st.grade = { rubric: [], points: '', comment: '', ...s.g };
    for (const fl of st.files) { if (s.f[fl.path]) fl.marks = s.f[fl.path]; if (s.h && s.h[fl.path]) fl.hand = s.h[fl.path]; if (s.tr && s.tr[fl.path]) fl.tr = s.tr[fl.path]; if (s.r && s.r[fl.path]) fl.rot = s.r[fl.path]; if (s.sk && s.sk[fl.path]) fl.skew = s.sk[fl.path]; if (s.im && s.im[fl.path]) fl.imp = s.im[fl.path]; if (s.imn && s.imn.includes(fl.path)) fl.impNo = 1; }
    { const vf = st.files.find(fl => fl.virtual), at = vf && !s.f[vf.path] && rubricHeldAt(st, s, vf.path); if (at) { vf.marks = s.f[at]; if (s.h && s.h[at]) vf.hand = s.h[at]; } }
    if (s.L) { st.layout = s.L.map(d => ({ ...d, pages: d.pages.filter(([path]) => st.files.some(f => f.path === path)) })); st.layoutOld = !s.Lp; }
    if (s.inc) st.inc = s.inc;
    n++;
  }
  batch.removed = data.removed || {};
  for (const [path, r] of Object.entries(batch.removed)) { if (r.back) continue; const st = batch.students.find(x => x.files.some(f => f.path === path)); if (st) goneNow(st, fileByPath(st, path)); }
  // A file moved on one computer and marked on the other: the marks follow the file.
  for (const [path, key] of Object.entries(batch.moved)) {
    const st = batch.students.find(x => x.key === key), fl = st && st.files.find(f => f.path === path);
    if (!fl || Object.values(fl.marks).some(a => a.length)) continue;
    for (const [k, r] of Object.entries(data.s)) if (k !== key && r.f && r.f[path]) { fl.marks = r.f[path]; break; }
  }
  scanRestore(data.scan);
  if (data.share) batch.share = data.share;
  if (data.read) batch.read = data.read;
  if (data.light) batch.light = data.light;
  if (data.lightOpt) batch.lightOpt = data.lightOpt;
  if (data.lightPg) batch.lightPg = data.lightPg;
  if (data.lightPgL) batch.lightPgL = data.lightPgL;
  if (data.anon) batch.anon = data.anon;
  if (data.refSkip) batch.refSkip = data.refSkip;
  if (data.quiz) batch.quiz = data.quiz;
  if (data.goal) batch.goal = data.goal;
  if (data.returned) batch.returned = data.returned;
  batch.groups = [...(data.groups || []), ...(data.groupsOwn || []).map(g => ({ ...g, own: g.own || 1 }))];
  batch.clips = data.clips || [];
  if (data.vrot) batch.vrot = data.vrot; else delete batch.vrot;
  groupSync();
  if (data.drive && !batch.drive) batch.drive = data.drive;
  batch.restoredCur = Math.min(data.cur || 0, batch.students.length - 1); batch.restoredKey = data.ck;
  if (n && pickedUpNew(batch.id)) setTimeout(() => { if (/^#\/a\//.test(location.hash)) toast('Picked up where you left off (' + n + (n === 1 ? ' student' : ' students') + ' started)'); }, 300);
}

