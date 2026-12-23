// Scores pasted into Add scores: a column in roster order, or names with a score beside them. Read line by line, so one odd line never
// spoils the rest, and nothing blank or unreadable is ever put over a score that is there.
//   parse(text, name): the score a text stands for, undefined when it isn't one
//   match(texts): which roster name each of them belongs to (Map text -> name), all looked at together, so "Bram Lee Sample" is not
//   taken for Bram Sample when he is in the list himself
// Gives { put: Map name -> score, said: Map name -> its text, read, total, rows, named, left: names not on the roster, none: students
// with no score that could be read }.
const LETTER = /\p{L}/u, STATUS = /^(m(issing)?|e(xcused)?|l(ate)?)$/i, MAIL = /@/;
const scored = s => /^\+?\d/.test(s) || STATUS.test(s), blank = s => !s || /^[-–—]+$/.test(s);
function cellsOf(line) {
  const clean = c => c.trim().replace(/^"|"$/g, '').trim();
  if (/\t/.test(line)) return line.split('\t').map(clean);
  // a comma between digits is a decimal ("18,5"), not the end of a column
  const cells = line.split(/;|(?:(?<!\d),|,(?!\d))(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(clean);
  const m = cells.length === 1 && cells[0].match(/^(.*\p{L}.*?)[\s:]+(\d+(?:[.,]\d+)?%?|missing|excused)$/iu);
  return m ? [m[1], m[2]] : cells;
}
// what stands for "no score" in a column: on the first line it is the first student's, not a heading, which would move everyone up one
const NONE = /^(n\/?a|abs(ent)?|away|ill|sick|exempt|inc(omplete)?|pending|none|nil|(not|did not|didn.t) .*|no (score|mark|grade|work|paper|submission|show).*)$/i, ID = /^\d{4,}$/;
const words = list => list.filter(x => LETTER.test(x) && !MAIL.test(x)).join(' ');
export function readScores(text, names, parse, match) {
  let lines = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(cellsOf);
  // a column that is empty all the way down (one too many selected in the spreadsheet) isn't the scores
  let w = Math.max(...lines.map(c => c.length));
  const cut = () => { w--; lines = lines.map(c => c.slice(0, w)); };
  while (w > 1 && lines.every(c => !c[w - 1])) cut();
  // nor is an "out of" column after them: the same number beside every student, with scores that differ before it
  const both = lines.filter(c => c.length === w && c.slice(0, -1).some(x => LETTER.test(x) && !scored(x)) && /^\d/.test(c[w - 1])), at = k => new Set(both.map(c => c[w - k]));
  if (w > 2 && both.length > 1 && at(1).size === 1 && at(2).size > 1 && both.every(c => blank(c[w - 2]) || scored(c[w - 2]))) cut();
  const out = { put: new Map(), said: new Map(), read: 0, total: 0, rows: 0, named: false, left: [], none: [] };
  const row = c => { const last = c.length > 1 ? c[c.length - 1] : '', ends = c.length > 1 && (blank(last) || scored(last)); return { c, last, ends, all: words(ends ? c.slice(0, -1) : c) || (c.length > 1 && ID.test(c[0]) ? c[0] : ''), but: ends || c.length < 2 ? '' : words(c.slice(0, -1)) }; };
  const rows = lines.map(row), who = match([...new Set(rows.flatMap(r => [r.all, r.but]).filter(Boolean))]);
  out.named = rows.some(({ c, all, but }, i) => who.has(all) || who.has(but) || ((i > 0 || rows.length === 1) && c.length > 1 && ((LETTER.test(c[0]) && !scored(c[0])) || ID.test(c[0]))));
  const take = (n, v) => {
    const rec = blank(v) ? null : parse(v, n);
    if (rec) { out.put.set(n, rec); out.said.set(n, v); out.read++; } else out.none.push(n);
  };
  if (out.named) rows.forEach(({ c, last, ends, all, but }, i) => {
    if (!c.some(Boolean)) return;
    const n = who.get(all) || who.get(but);
    if (!n && !i && !ends) return;   // the headings
    out.total++;
    if (!n || out.put.has(n) || out.none.includes(n)) out.left.push(all || c.filter(Boolean).join(' ')); else take(n, ends ? last : '');
  });
  else {
    const top = lines[0][0], again = lines.slice(1).some(c => c[0].toLowerCase() === top.toLowerCase());
    if (lines.length > 1 && LETTER.test(top) && !scored(top) && (lines.length > names.length || !(again || NONE.test(top)))) lines.shift();   // the heading: "Score"
    while (lines.length > names.length && !lines[lines.length - 1].some(Boolean)) lines.pop();
    out.rows = lines.length; out.total = Math.min(lines.length, names.length);
    lines.slice(0, names.length).forEach((c, i) => { if (blank(c[0])) return; take(names[i], c[0]); });
  }
  return out;
}
