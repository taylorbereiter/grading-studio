// Partners put together (src/groups.js, src/video.js openPartners, pvApply): Group work… on a file, Partners and videos…, and the
// partners ticked in Add, A video…. Each is one undo step that puts the groups, the grades and the marks back whole (change.js
// groupDo). Loaded with the box that uses it.
import { state } from '../../engines/gcore.js';
import * as G from '../../engines/ggroup.js';
import * as K from '../../engines/gmark.js';
import * as V from '../../engines/gmedia.js';
import { syncScoreStamps } from '../../engines/gopen.js';
import { toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { addFiles, videoAdd, groupDo, groupWho, afterSplit } from './change.js';
import { fileLabel } from './anonfile.js';
import { blobOf } from './far.js';
import './setup-lines.js';
import './video-lines.js';

const b = () => state().batch;
const links = st => st.files.filter(f => f.kind === 'link');
// The same link, however it was written, is the same video.
const sameLink = (files, f) => files.find(x => x.kind === 'link' && x.data && V.linkKey(x) === V.linkKey(f)) || (V.vidRef(f.data) ? null : V.sameVideo({ files: files.filter(x => x.data) }, { url: V.linkOf(f.data) }));
// to's own copy of st's f, or their own link to the same video
export const copyOf = (st, f, to) => (f.kind === 'link' && sameLink(to.files, f)) || G.copyFrom(st, f, to);
export const sayNotKept = (st, made) => { if (made.notKept) toast(t('setup.f_not_kept', { name: fileLabel(st, made.notKept[0]) })); };
async function partnerCopy(st, f, to) {
  const have = copyOf(st, f, to); if (have) return have;
  const made = await addFiles(to, [{ path: f.name, file: new File([await blobOf(f)], f.name), from: st.key }]);
  sayNotKept(to, made);
  return made[0] || null;
}
// A score stamp on the paper says the score of the one whose paper it is, once they share or part.
const stamps = st => { for (const s of [st, ...G.groupMates(st)]) syncScoreStamps(s); };

// Group work… on a file: the partner gets their own copy of it (and of the group's video), and, marked once, joins the group.
// own: a new group gets its own scores; one that is there keeps the way it is graded.
export async function groupGive(st, f, to, once, own) {
  const bb = b(), theirs = await partnerCopy(st, f, to);
  if (once) for (const l of links(st)) if (b() === bb) await partnerCopy(st, l, to);
  if (once && b() === bb) groupDo(groupWho(st, to), () => { G.groupAdd(st, f, to, theirs, own); stamps(st); }, 'group');
}
// The switch Mark and grade once for the group: on, everyone given a copy joins; off, everyone is graded on their own again.
export function groupOnce(st, f, on, own) {
  const has = G.shareCopies(st, f);
  groupDo(groupWho(st, ...has), () => {
    if (on) { for (const s of has) G.groupAdd(st, f, s, G.copyFrom(st, f, s), own); stamps(st); }
    else for (const s of G.groupMates(st)) G.groupLeave(s, true);
  }, 'group');
}

// Setup > Partners and videos…: for each group, the video added to the one it belongs to, the partners given their own copies (a notes
// page they have is used), and then every group made at once.
// groups: [{ k: [keys, the first is the one whose video the group shares], url, file, drive, page: a notes page made with it }].
// own: partners get their own scores. Groups saved with their own scores keep them either way.
const paperOf = st => V.notesFileOf(st) || G.groupPaper(st);
const groupOf = st => (b().groups || []).find(x => x.k.includes(st.key));
const fileOfGroup = st => { const g = groupOf(st), p = g && g.p && g.p[st.key]; return p ? st.files.find(f => f.path === p) || null : null; };
// a video file from this computer that went in before something later in the same save failed: saving again doesn't put it in twice
const went = new WeakMap();
const tookOff = (from, f, to) => (f.kind === 'link' ? sameLink(to.gone || [], f) : null) || (to.gone || []).some(x => x.from === from.key && x.name === f.name);
export async function partnersApply(groups, own) {
  const bb = b(), joins = [];
  // She opened another assignment while the files went in: what is left waits for this one, and nothing goes to the one on screen.
  const away = () => {
    if (b() === bb) return false;
    afterSplit({ id: bb.id, pv: { groups, own } });
    toast(t('video.pv_wait', { name: bb.name }), { ms: 8000 });
    return true;
  };
  for (const g of groups) {
    const named = g.k.map(k => bb.students.find(s => s.key === k)).filter(Boolean), first = named[0]; if (!first) continue;
    const all = [...new Set([...named, ...G.groupMates(first)])], fresh = !!(g.url || g.file || g.drive);
    let vid = null;
    if (fresh && !(g.file && went.get(g.file) === first)) {
      const r = await videoAdd(first, { url: g.url, file: g.file, drive: g.drive || null, name: 'Presentation video', kind: '' });
      vid = r.had || r.made[0];
      if (g.file && r.made.length) went.set(g.file, first);
      if (away()) return groups.length;
      sayNotKept(first, r.made);
    }
    // the group marks one paper: the first one's, or else that of the first partner who has one
    const st = fresh || paperOf(first) ? first : all.find(paperOf) || first, mates = G.groupMates(st);
    const partners = all.filter(s => s !== st && !mates.includes(s));
    const anchor = fileOfGroup(st) || paperOf(st) || links(st)[0] || st.files.find(f => f.kind === 'media');
    // Everyone gets the first one's video, those who were partners already too: the box says it is the same for all of them. One she
    // took off a partner's paper stays off.
    const were = new Set([...G.groupMates(first), ...mates]);
    for (const to of new Set([...all, ...mates])) if (to !== first) for (const f of [...links(first), ...(g.page ? [g.page] : [])]) {
      if (f === anchor || (f !== vid && f !== g.page && were.has(to) && tookOff(first, f, to))) continue;
      await partnerCopy(first, f, to); if (away()) return groups.length;
    }
    if (!anchor || !partners.length) continue;
    const pairs = [];
    for (const to of partners) {
      for (const f of links(st)) if (f !== anchor) { await partnerCopy(st, f, to); if (away()) return groups.length; }
      pairs.push([to, anchor.kind === 'media' ? null : (V.isNotes(anchor.data) && !anchor.added && V.notesFileOf(to)) || await partnerCopy(st, anchor, to)]);
      if (away()) return groups.length;
    }
    joins.push({ st, anchor, pairs, own: own || all.some(s => (groupOf(s) || {}).own) });
  }
  if (joins.length) groupDo(groupWho(...joins.flatMap(j => [j.st, ...j.pairs.map(p => p[0])])), () => {
    for (const { st, anchor, pairs, own: apart } of joins) {
      if (own && (groupOf(st) || {}).own === 2) G.groupSetOwn(st, true);   // she chose their own scores over one adjusted for a partner
      for (const [to, theirs] of pairs) G.groupAdd(st, anchor, to, theirs, apart);
      stamps(st);
    }
    G.groupSync();
  }, 'group');
  return groups.length;
}
