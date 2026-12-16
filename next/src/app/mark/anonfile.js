// A student's file as the marking screen names it. While names are hidden (Hide names, batch.anon) a file is "File 1.pdf": its
// place among the student's own files and its kind, and nothing of its name. A file name often holds what covering names misses (a
// username, a school email, a student number, a nickname), and an assistant reading the page reads every label on it, so the whole
// name goes, not only the parts that match the student's name. The teacher's own rubric page keeps its name: those are the teacher's words.
// fileTag is the same idea for the page's own markers (data-page, data-fmenu and the like), which otherwise hold the file's path,
// and a path starts with the student's folder, which is their name. A tag starts with the paper's number (as in "Paper 3"), so two
// students' first files still differ.
import { t } from '../../i18n/t.js';
import { anonOn, anonOrder } from '../../engines/gdraw.js';
import { state } from '../../engines/gcore.js';
import './lines.js';

const theirs = f => !f.virtual && !f.rubric;
const EXT = /\.([A-Za-z0-9]{1,5})$/;
// the file a name stands for: one of the student's files (or one taken off them) by name or path, or a paper (st.layout) named
// after it. A file that isn't one of theirs now is just "File".
function fileOf(st, name) {
  const files = st.files || [];
  let f = files.find(x => x.name === name || x.path === name) || (st.gone || []).find(x => x.name === name || x.path === name);
  if (!f && st.layout) {
    const d = st.layout.find(x => x.name === name), p = d && (d.file || (d.pages && d.pages[0] && d.pages[0][0]));
    if (p) f = files.find(x => x.path === p);
  }
  return f || null;
}
export function fileLabel(st, name) {
  if (name == null || !st || !anonOn()) return name;
  const f = fileOf(st, name);
  if (f && !theirs(f)) return name;
  const k = (st.files || []).filter(theirs).indexOf(f), m = f && f.kind === 'link' ? null : EXT.exec(f ? f.name : String(name));
  return (k >= 0 ? t('mark.hn_file_n', { n: k + 1 }) : t('mark.hn_file')) + (m ? '.' + m[1].toLowerCase() : '');
}
// a file's path in the page's markers: the path itself, or "file-2" while names are hidden (her rubric page's path is in the
// student's folder too, so it becomes "rubric")
export function fileTag(st, path) {
  if (!st || !anonOn()) return path;
  const files = st.files || [], f = files.find(x => x.path === path), at = 'p' + (anonOrder().indexOf(state().batch.students.indexOf(st)) + 1) + '-';
  return at + (!f ? 'file' : theirs(f) ? 'file-' + (files.filter(theirs).indexOf(f) + 1) : 'rubric');
}
