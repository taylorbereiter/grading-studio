// Sorting what a teacher brings in onto the class's roster (next/src/app/mark/arrive.js): the folder shapes schools' systems and
// people really make, each checked for who gets which file. Made-up students only.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const N = ['Aria Testwell', 'Bram Sample', 'Cleo Fixture', 'Dov Madeup', 'Esme Placeholder', 'Finn Example'];
let A; before(async () => { A = await import('../src/app/mark/arrive.js'); });
// { student: [paths under them] } when everything sure is placed, and what was left to ask
function sorted(paths, names = N, info, only) {
  const p = A.plan(paths, names, info), out = {};
  for (const e of A.place(paths.map(path => ({ path, was: path })), p, p.groups.map(g => (g.sure ? names[g.i] : null)), only && new Set(p.sets[only - 1].files))) (out[e.path.split('/')[0]] ||= []).push(e.path.split('/').slice(1).join('/'));
  return { p, out, ask: p.groups.filter(g => !g.sure) };
}
const each = (paths, more) => { const { p, out, ask } = sorted(paths, ...(more || [])); assert.deepEqual(Object.keys(out).sort(), [...N].sort()); assert.deepEqual(ask, []); return { p, out }; };

test('a folder per student, named as the roster has them, is left just as it is', () => {
  const p = A.plan(N.flatMap(n => [n + '/essay.pdf', n + '/notes.docx']), N);
  assert.equal(p.asIs, true); assert.equal(p.found, 6);
  assert.equal(A.plan(N.map(n => n.split(' ').reverse().join(', ') + '/essay.pdf'), N).asIs, true, 'family name first is the same folder');
});
test('files the teacher has put under their students stay there, whoever their own names say', () => {
  // two videos given to one student, one named after somebody else, and one after nobody
  const paths = ['Aria Testwell/speech - bram sample.url', 'Aria Testwell/cleo fixture.url', 'Dov Madeup/IMG_4032.url'];
  const p = A.plan(paths, N, null, true);
  assert.equal(p.asIs, true); assert.deepEqual(p.sets, []);
  assert.deepEqual(p.groups.map(g => [N[g.i], g.sure, g.files]), [['Aria Testwell', true, [0, 1]], ['Dov Madeup', true, [2]]]);
  // a name with a mark a folder can't have, and two names of the same words
  const names = ['Ana / Li', 'Li Ana'], q = A.plan(['Ana   Li/x.url', 'Li Ana/y.url'], names, null, true);
  assert.deepEqual(q.groups.map(g => [g.i, g.sure]), [[0, true], [1, true]]);
  assert.equal(A.plan(['Essay/Aria Testwell/a.pdf', 'Essay/Bram Sample/b.pdf'], N, null, true).depth, 1, 'folders that are not the students are read as ever');
});
test('student folders inside one, two or three more folders', () => {
  for (const top of ['Narrative essay/', 'Narrative essay/Submitted files/', 'Grade 9/Narrative essay/Submitted files/']) {
    const { p, out } = each(N.map(n => top + n + '/Version 1/essay.docx'));
    assert.equal(p.asIs, false); assert.deepEqual(out['Aria Testwell'], ['Version 1/essay.docx']); assert.deepEqual(p.sets, []);
  }
});
test('loose files with the name in each, in the ways people and systems write it', () => {
  const [f, l] = [n => n.split(' ')[0], n => n.split(' ')[1]];
  for (const style of [n => n + ' - Essay.docx', n => l(n) + ', ' + f(n) + ' essay final.pdf', n => 'Essay_' + f(n) + '_' + l(n) + '.pdf', n => (l(n) + f(n)).toLowerCase() + '_12345_67890_essay.pdf',
    n => f(n) + l(n) + '2.pdf', n => n.toUpperCase() + '.PDF', n => n + '_123456_assignsubmission_file_essay.pdf']) {
    each(N.map(style)); each(N.map(n => 'Narrative essay/' + style(n)));
  }
});
test('Moodle’s folder for each student, with a number and words after the name', () => { each(N.map((n, i) => n + '_' + (123450 + i) + '_assignsubmission_file_/essay.pdf')); });
test('a file name that names somebody else does not take a paper out of its student’s folder', () => {
  const { out } = each(N.map((n, i) => 'Essay/' + n + '/peer review of ' + N[(i + 1) % 6] + '.docx'));
  assert.deepEqual(out['Aria Testwell'], ['peer review of Bram Sample.docx']);
});
test('only a first name: put beside the one student it can be, and asked about', () => {
  const { p, ask } = sorted(N.map(n => 'essay final ' + n.split(' ')[0] + '.pdf'));
  assert.equal(ask.length, 6); assert.deepEqual(ask.map(g => N[g.i]), N); assert.equal(p.found, 0);
});
test('two students a file could be: asked, never guessed', () => {
  const names = ['Ann Lee', 'Ann Marie Lee', 'Bo Chen', 'Cy Chen'];
  const { out, ask } = sorted(['Ann Lee.pdf', 'Ann Marie Lee.pdf', 'Bo Chen.pdf', 'chen essay.pdf'], names);
  assert.deepEqual(Object.keys(out).sort(), ['Ann Lee', 'Ann Marie Lee', 'Bo Chen']);
  assert.equal(ask.length, 1); assert.equal(ask[0].i, -1); assert.deepEqual(ask[0].who, [2, 3]);
});
test('Chinese, accented, bracketed and hyphenated names', () => {
  const names = ['王小明', '陳美麗 (Amy Chen)', 'José Álvarez', 'Nguyễn Đức An', 'Mary-Jane O’Neil'];
  const { out, ask } = sorted(['作業/王小明作業.pdf', '作業/Amy Chen essay.pdf', '作業/Jose Alvarez.docx', '作業/nguyen duc an_final.pdf', '作業/ONeil MaryJane.pdf', '作業/Mary-Jane O_Neil.pdf'], names);
  assert.deepEqual(out['王小明'], ['王小明作業.pdf']); assert.deepEqual(out['陳美麗 (Amy Chen)'], ['Amy Chen essay.pdf']); assert.deepEqual(out['José Álvarez'], ['Jose Alvarez.docx']); assert.deepEqual(out['Nguyễn Đức An'], ['nguyen duc an_final.pdf']);
  assert.ok(ask.length <= 1);
});
test('a student number, and a spelling the teacher linked', () => {
  const info = { 'Aria Testwell': { id: '20260417' }, 'Bram Sample': { other: ['Bee Sampson'] } };
  const { out } = sorted(['20260417.pdf', 'Bee Sampson.pdf', 'Cleo Fixture.pdf'], N, info);
  assert.deepEqual(Object.keys(out).sort(), ['Aria Testwell', 'Bram Sample', 'Cleo Fixture']);
});
test('someone not on the roster, and a file that is nobody’s, are kept for the teacher to settle', () => {
  const { out, ask } = sorted([...N.map(n => 'Essay/' + n + '/essay.pdf'), 'Essay/Zed Unknown/essay.pdf', 'Essay/Zed Unknown/notes.pdf', 'Essay/task sheet.pdf']);
  assert.equal(Object.keys(out).length, 6);
  assert.deepEqual(ask.map(g => [g.label, g.files.length, g.i]), [['Zed Unknown', 2, -1], ['task sheet', 1, -1]]);
});
test('a class folder with several assignments: told apart, and the right one picked by its name', () => {
  const paths = ['Narrative essay', 'Poetry analysis', 'Reading log'].flatMap(a => N.map(n => 'Grade 9/' + a + '/' + n + '/work.docx'));
  const p = A.plan(paths, N); assert.deepEqual(p.sets.map(s => [s.name, s.n]), [['Narrative essay', 6], ['Poetry analysis', 6], ['Reading log', 6]]);
  assert.equal(A.likelySet(p.sets, 'Unit 2: Poetry analysis'), 1); assert.equal(A.likelySet(p.sets, 'Speech'), -1);
  assert.deepEqual(sorted(paths, N, null, 2).out['Dov Madeup'], ['work.docx']);
});
test('a system’s Submitted files beside Working files: the submitted side; and assignments inside each student’s folder', () => {
  const p = A.plan(['Submitted files', 'Working files'].flatMap(a => N.map(n => 'Student Work/' + a + '/' + n + '/essay.docx')), N);
  assert.equal(p.sets[A.likelySet(p.sets, 'Essay')].name, 'Submitted files');
  const q = A.plan(['Essay', 'Speech'].flatMap(a => N.map(n => 'Submitted files/' + n + '/' + a + '/Version 1/x.docx')), N);
  assert.deepEqual(q.sets.map(s => s.name), ['Essay', 'Speech']); assert.equal(q.depth, 1);
});
test('two sections in one folder are not two assignments', () => { assert.deepEqual(A.plan(N.map((n, i) => 'Period ' + (1 + i % 2) + '/' + n + '/essay.pdf'), N).sets, []); });
test('two files that would land on one path both stay', () => {
  const { out } = sorted(['A/Aria Testwell essay.pdf', 'B/Aria Testwell essay.pdf', 'A/Bram Sample.pdf']);
  assert.deepEqual(out['Aria Testwell'], ['Aria Testwell essay.pdf', 'Aria Testwell essay (2).pdf']);
});
test('a class with no roster, or a folder that names nobody, is left alone', () => {
  assert.equal(A.plan(['x/essay.pdf', 'y/essay.pdf'], []).asIs, true); assert.equal(A.plan(['IMG_2041.jpg', 'IMG_2042.jpg'], N).asIs, true);
});
test('from Home: the one class whose roster knows most of the papers', () => {
  const cs = [{ id: 1, names: ['Nia Elsewhere', 'Omar Stand-in'] }, { id: 2, names: N }, { id: 3, names: [] }];
  assert.equal(A.likelyClass(N.map(n => 'Essay/' + n + '.pdf'), cs).id, 2); assert.equal(A.likelyClass(['Essay/one.pdf'], cs), null);
  assert.equal(A.likelyClass(N.map(n => n + '.pdf'), [{ id: 1, names: N }, { id: 2, names: N.slice() }]), null, 'two sections with the same names: asked');
});
