// Days off in Settings > Timetable: a break is one row with a first and last day, kept in the timetable as one entry a day
// ({ date, label }), as every screen and the previous version read it. A row keeps the entries it was made from until its dates change.
// Its own day sums, so Settings doesn't bring the calendar's.

const day = s => new Date(s + 'T12:00:00Z'), dow = d => day(d).getUTCDay();
const plus = (s, n) => { const d = day(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nextSchoolDay = d => { let x = plus(d, 1); while (dow(x) % 6 === 0) x = plus(x, 1); return x; };
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '');

// Entries one after the other (a weekend may lie between them) under one name are one row: { date, to, label, days }.
export function breaksOf(list) {
  const out = [];
  for (const x of list || []) {
    const r = out[out.length - 1], last = r && (r.to || r.date);
    if (last && isDate(last) && isDate(x.date) && r.label === x.label && (x.date === plus(last, 1) || x.date === nextSchoolDay(last))) { r.days = [...(r.days || [r.date]), x.date]; r.to = x.date; }
    else out.push({ ...x });
  }
  return out;
}
// The entries again: every weekday from the first day to the last, and a weekend day a class meets on.
export function daysOf(rows, classes) {
  const met = new Set((classes || []).flatMap(c => (c.meets || []).map(m => +m.dow))), out = [], had = new Set();
  for (const r of rows || []) {
    if (!isDate(r.date)) continue;
    let days = r.days;
    if (!days) {
      days = [];
      if (isDate(r.to) && r.to > r.date) for (let d = r.date, n = 0; d <= r.to && n < 366; d = plus(d, 1), n++) if (dow(d) % 6 || met.has(dow(d))) days.push(d);
      if (!days.length) days = [r.date];
    }
    for (const date of days) if (!had.has(date)) { had.add(date); out.push({ date, label: (r.label || '').trim() }); }
  }
  return out;
}
// A new time for a class: the last one's hours on the next weekday not already taken at that hour.
export function nextMeet(meets) {
  const m = meets[meets.length - 1]; if (!m) return { dow: 1, start: '08:00', end: '09:00', label: '' };
  const days = []; for (let d = +m.dow; days.length < 5;) days.push(d = d >= 5 ? 1 : d + 1);
  return { dow: days.find(d => !meets.some(x => +x.dow === d && x.start === m.start)) || days[0], start: m.start, end: m.end || '', label: '' };
}
