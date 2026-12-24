// Partners put together (src/groups.js, src/video.js openPartners, pvApply): Group work… on a file, Partners and videos…, and the
// partners ticked in Add, A video…. Each is one undo step that puts the groups, the grades and the marks back whole (change.js
// groupDo). Loaded with the box that uses it.
import { state } from '../../engines/gcore.js';
import * as G from '../../engines/ggroup.js';
import * as K from '../../engines/gmark.js';
import * as V from '../../engines/gmedia.js';
import { syncScoreStamps } from '../../engines/gopen.js';
import { addFiles, videoAdd, groupDo, groupWho } from './change.js';

const b = () => state().batch;
const links = st => st.files.filter(f => f.kind === 'link');
const copyOf = (st, f, to) => to.files.find(x => x.from === st.key && x.name === f.name);
// f of st's, given to a partner: a copy of their own, once. The same link, however it was written, is the same video.
async function partnerCopy(st, f, to) {
  const have = f.kind === 'link' ? to.files.find(x => x.kind === 'link' && V.linkKey(x) === V.linkKey(f)) || copyOf(st, f, to) : copyOf(st, f, to);
  return have || (await addFiles(to, [{ path: f.name, file: new File([f.data], f.name), from: st.key }]))[0] || null;
}
// Partners join st's group (add). With their own scores each keeps the score and comment they had: joining copies st's over them, and
// only the notes are shared. A score stamp on the paper then says its own partner's score again.
function join(st, own, add, partners) {
  const was = own ? [...new Set([st, ...G.groupMates(st), ...partners])].map(s => [s, JSON.stringify(s.grade)]) : [];
  add();
  if (!own) return;
  G.groupSetOwn(st, true);
  for (const [s, g] of was) {
    const tn = s.grade.tn, old = JSON.parse(g), moved = JSON.stringify(old.tn ?? null) !== JSON.stringify(tn ?? null);
    delete old.adj; if (tn == null) delete old.tn; else old.tn = tn;
    s.grade = old;
    if (moved) K.touchGrade(s);
    syncScoreStamps(s);
  }
}

// Group work… on a file: the partner gets their own copy of it (and of the group's video), and, marked once, joins the group.
export async function groupGive(st, f, to, once, own) {
  await partnerCopy(st, f, to);
  if (!once) return;
  for (const l of links(st)) await partnerCopy(st, l, to);
  groupDo(groupWho(st, to), () => join(st, own, () => G.groupAdd(st, f, to, copyOf(st, f, to)), [to]), 'group');
}
// The switch Mark and grade once for the group: on, everyone with a copy joins; off, everyone is graded on their own again.
export function groupOnce(st, f, on, own) {
  const has = G.shareCopies(st, f);
  groupDo(groupWho(st, ...has), () => {
    if (on) join(st, own, () => { for (const s of has) G.groupAdd(st, f, s, copyOf(st, f, s)); }, has);
    else for (const s of G.groupMates(st)) G.groupLeave(s, true);
  }, 'group');
}

// Setup > Partners and videos…: for each group, the video added to the one it belongs to, the partners given their own copies (a notes
// page they have is used), and then every group made at once.
// groups: [{ k: [keys, the first is the one whose video the group shares], url, file, drive }]. own: partners get their own scores.
const paperOf = st => V.notesFileOf(st) || G.groupPaper(st);
const fileOfGroup = st => { const g = (b().groups || []).find(x => x.k.includes(st.key)), p = g && g.p && g.p[st.key]; return p ? st.files.find(f => f.path === p) || null : null; };
export async function partnersApply(groups, own) {
  const joins = [];
  for (const g of groups) {
    const all = g.k.map(k => b().students.find(s => s.key === k)).filter(Boolean), first = all[0], fresh = g.url || g.file || g.drive; if (!first) continue;
    if (fresh) await videoAdd(first, { url: g.url, file: g.file, drive: g.drive || null, name: 'Presentation video', kind: '' });
    // the group marks one paper: the first one's, or else that of the first partner who has one
    const st = fresh || paperOf(first) ? first : all.find(paperOf) || first;
    const partners = all.filter(s => s !== st && !G.groupMates(st).includes(s));
    // everyone gets the first one's video, those who were partners already too: the box says it is the same for all of them
    for (const to of new Set([...all, ...G.groupMates(first)])) if (to !== first) for (const f of links(first)) await partnerCopy(first, f, to);
    const anchor = fileOfGroup(st) || paperOf(st) || links(st)[0] || st.files.find(f => f.kind === 'media');
    if (!anchor || !partners.length) continue;
    const pairs = [];
    for (const to of partners) {
      for (const f of links(st)) if (f !== anchor) await partnerCopy(st, f, to);
      pairs.push([to, anchor.kind === 'media' ? null : (V.isNotes(anchor.data) && !anchor.added && V.notesFileOf(to)) || await partnerCopy(st, anchor, to)]);
    }
    joins.push({ st, anchor, pairs });
  }
  const sts = joins.flatMap(j => [j.st, ...j.pairs.map(p => p[0])]);
  if (sts.length) groupDo(groupWho(...sts), () => {
    for (const { st, anchor, pairs } of joins) join(st, own, () => { for (const [to, theirs] of pairs) G.groupAdd(st, anchor, to, theirs); }, pairs.map(p => p[0]));
    G.groupSync();
  }, 'group');
  return groups.length;
}
