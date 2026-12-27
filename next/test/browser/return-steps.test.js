// The Return tab from top to bottom, as a teacher goes down it: four steps in order, each student named once in the check, the options
// one to a line, any one student's paper from a list, and words that match what the files will be. Then the files themselves: a page
// with more comments than its margin holds loses none of them, and Arabic runs from right to left. Made-up students only.
const { test } = require('../../../test/helpers/ci-cases');
const assert = require('node:assert/strict');
const { makePaper } = require('../../../test/helpers/fixtures.js');
const { start, save, say, ret, ways, text, opt, isOn, zipped, row0, drawn, inked, ink } = require('./returnkit.js');

const twoPapers = async () => ({ 'Aria Testwell/Notes.pdf': await makePaper({ title: 'Aria Testwell notes' }) });
const wide = p => p.evaluate(() => { const m = document.querySelector('.mk-ret'), r = m.getBoundingClientRect(); return [...m.querySelectorAll('*')].filter(e => e.getClientRects().length && e.getBoundingClientRect().right > r.right + 1).map(e => e.className || e.tagName); });

test('Return goes down in four steps, a student with two things to look at is one row, and a name opens that student', { timeout: 120000 }, async () => {
  const a = await start({ files: await twoPapers() }), { p } = a;
  await ret(a);
  const steps = await p.$$eval('[data-rtstep]', l => l.map(e => ({ h: e.querySelector('h3').textContent, x: e.getBoundingClientRect().x, y: e.getBoundingClientRect().y })));
  assert.deepEqual(steps.map(s => s.h), ['1Check', '2What each student gets', '3Get the files', '4Hand them back']);
  for (let i = 1; i < steps.length; i++) { assert.equal(steps[i].x, steps[0].x, 'one column'); assert.ok(steps[i].y > steps[i - 1].y, 'in order'); }
  const where = await p.evaluate(() => Object.fromEntries(['#xCheck', '.xopts', '[data-go="zip"]', '[data-go="dir"]', '[data-doreturn]'].map(s => [s, document.querySelector(s).closest('[data-rtstep]').dataset.rtstep])));
  assert.deepEqual(where, { '#xCheck': '1', '.xopts': '2', '[data-go="zip"]': '3', '[data-go="dir"]': '3', '[data-doreturn]': '4' });
  // Ria and Omar aren't scored, and Omar's paper has no marks either; Nora has no paper; Aria's second paper has no marks
  assert.equal(await text(p, '#xCheck summary'), '4 students need a look');
  assert.equal(await p.$eval('#xCheck', e => e.open), true, 'open without a click');
  assert.deepEqual(await p.$$eval('[data-ckrow]', l => l.map(e => e.innerText.replace(/\s+/g, ' ').trim())), ['Ria Sample Not scored yet', 'Omar Khalid Not scored yet', 'Nora Blank No paper']);
  assert.equal(await text(p, '[data-xanyway]'), '4 students still need a look. You can download anyway.');
  // Download is the main button until the files are saved, then Mark as returned is
  const main = () => p.$$eval('.rtstep .btn', l => l.filter(e => /\bpri/.test(e.className)).map(e => e.textContent.trim()));
  assert.deepEqual(await main(), ['Download ZIP']);
  await zipped(a); await p.waitForFunction(() => /files saved today at/.test(document.querySelector('#rtState').textContent));
  assert.deepEqual(await main(), ['Mark as returned']);
  await p.click('[data-ckrow] [data-chk="4"]');
  await p.waitForFunction(() => window.__mark.state().batch.students[window.__mark.state().cur].key === 'Omar Khalid' && !/return/.test(location.hash));
  // nothing left to look at: one line says so
  for (const k of ['Ria Sample', 'Omar Khalid']) await say(p, k, 3);
  await p.evaluate(() => { const b = window.__mark.state().batch; b.students = b.students.filter(x => x.key !== 'Nora Blank'); });
  await save(p); await ret(a); await opt(p, 'Also send back', true);
  assert.equal(await text(p, '#xCheck'), '✓ Everyone is scored and ready.');
  assert.deepEqual(a.errors, []); await a.close();
});

test('papers with no marks are listed as not going back, and one button sends them too', { timeout: 120000 }, async () => {
  const a = await start({ files: await twoPapers() }), { p } = a;
  await ret(a);
  assert.equal(await text(p, '[data-group="unmarked"] p'), 'Not going back, no marks on them (2) Send these too');
  assert.deepEqual(await p.$$eval('[data-group="unmarked"] li', l => l.map(e => e.innerText.replace(/\s+/g, ' ').trim())), ['Aria Testwell Notes.pdf', 'Omar Khalid Essay.pdf']);
  const hint = await p.evaluate(() => document.querySelector('.mk-ret').textContent); assert.match(hint, /Their marked papers in one file, the feedback page first\./); assert.doesNotMatch(hint, /all their papers in one file/i);
  const key = 'Aria Testwell/Aria Testwell - Book review - Graded.pdf';
  const before = await zipped(a); assert.equal((await drawn(p, before[key])).length, 3, 'the feedback page and the two pages of the marked essay');
  await p.click('[data-cksend]'); await p.waitForFunction(() => !document.querySelector('[data-group="unmarked"]'));
  assert.equal(await isOn(p, 'Also send back files with no marks'), true, 'the option it ticks');
  await p.waitForFunction(() => /^5 files/.test(document.querySelector('#rtReady').textContent));
  const z = await zipped(a); assert.equal((await drawn(p, z[key])).length, 4, 'and the page with no marks');
  assert.ok(Object.keys(z).some(k => /^Omar Khalid\//.test(k)), Object.keys(z).join());
  assert.deepEqual(a.errors, []); await a.close();
});

test('one student at a time: any student from a list, without leaving Return, and the button says it is working', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await row0(a, 'Zoe Zephyr'); await ret(a); await ways(p);
  const at = () => p.$eval('[data-rtwho]', e => e.selectedOptions[0].textContent);
  assert.equal(await at(), 'Zoe Zephyr', 'the student last open');
  assert.equal(await text(p, '#rtOne label'), 'Student ' + (await p.$$eval('[data-rtwho] option', l => l.map(e => e.textContent).join(' '))));
  assert.deepEqual(await p.$$eval('[data-rtwho] option', l => l.map(e => e.textContent)), ['Zoe Zephyr', 'Aria Testwell', 'Dov Madeup', 'Ria Sample', 'Omar Khalid'], 'everyone with a paper');
  await p.evaluate(() => { const e = document.querySelector('[data-rtwho]'); e.value = [...e.options].find(o => o.textContent === 'Aria Testwell').value; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForFunction(() => document.querySelector('[data-rtwho]').selectedOptions[0].textContent === 'Aria Testwell');
  await p.evaluate(() => { const b = document.querySelector('[data-rtone]'); window.__said = []; new MutationObserver(() => window.__said.push([b.textContent.trim(), b.disabled])).observe(b, { childList: true, characterData: true, subtree: true, attributes: true }); });
  const one = await a.dl.next(() => p.click('[data-rtone]'));
  assert.equal(one.name, 'Aria Testwell - Book review - Graded.pdf');
  await p.waitForFunction(() => !document.querySelector('[data-rtone]').disabled);
  const said = await p.evaluate(() => window.__said); assert.ok(said.some(([w, off]) => off && /^Making the files?…$/.test(w)), JSON.stringify(said));
  assert.equal(await text(p, '[data-rtone]'), 'Download this paper');
  await p.waitForFunction(() => /Aria Testwell/.test(document.querySelector('#rtOne').textContent) && /downloaded/.test(document.querySelector('#rtOne').textContent));
  assert.match(await p.evaluate(() => location.hash), /\/return$/); assert.equal(await at(), 'Aria Testwell');
  assert.deepEqual(a.errors, []); await a.close();
});

test('the options are one to a line, in three groups, and nothing is wider than the screen, on a laptop and a phone', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await ret(a);
  assert.equal(await text(p, '[data-xoptssay]'), 'One PDF each: feedback page, marked paper Change Options: student folders, files named by student, grade sheet, marks stay editable, mark key'.replace(' Change', '') + ' Change');
  await p.click('[data-xoptssay]'); await p.waitForFunction(() => document.querySelector('.xopts').open);
  assert.deepEqual(await p.$$eval('.xopts fieldset', l => l.map(f => [f.querySelector('legend').textContent, f.querySelectorAll('label.cb').length])), [['In each file', 4], ['File names', 3], ['Also include', 2]]);
  assert.equal(await p.$$eval('.xopts .sharp [role=radio], .sharp button', l => new Set(l.map(e => e.textContent.trim())).size), 2, 'and the sharpness');
  for (const [width, height] of [[1440, 900], [1280, 720], [390, 844]]) {
    await p.setViewport({ width, height }); await p.waitForFunction(w => innerWidth === w, {}, width);
    const over = await p.evaluate(() => { const l = [...document.querySelectorAll('.xopts label.cb, .xopts .hint')].map(e => ({ t: e.textContent.slice(0, 30), r: e.getBoundingClientRect() })), bad = [];
      for (const a of l) for (const b of l) if (a !== b && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) bad.push(a.t + ' / ' + b.t);
      for (const f of document.querySelectorAll('.xopts fieldset')) { const tops = [...f.querySelectorAll('label.cb')].map(e => Math.round(e.getBoundingClientRect().top)); if (new Set(tops).size !== tops.length) bad.push('two on a line in ' + f.querySelector('legend').textContent); }
      return bad; });
    assert.deepEqual(over, [], width + ' wide'); assert.deepEqual(await wide(p), [], width + ' wide');
  }
  assert.deepEqual(a.errors, []); await a.close();
});

test('the ready line says where the files will be: a folder each, all together, or numbered with no names', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a, line = () => text(p, '[data-xfrom]');
  await ret(a);
  assert.equal(await line(), 'For 4 students, one folder each.');
  await opt(p, 'Keep student folders', false); await p.waitForFunction(() => /all in one folder/.test(document.querySelector('[data-xfrom]').textContent));
  assert.equal(await line(), 'For 4 students, all in one folder.'); assert.ok(!Object.keys(await zipped(a)).some(k => k.includes('/')));
  await opt(p, 'No names', true); await p.waitForFunction(() => /no names/.test(document.querySelector('[data-xfrom]').textContent));
  assert.equal(await line(), 'For 4 students, numbered, no names.');
  assert.deepEqual(a.errors, []); await a.close();
});

// 26 comments of two lines on Aria's first page, and one on Zoe's that is longer than a page, with a short one under it.
const crowd = p => p.evaluate(() => {
  const S = k => window.__mark.state().batch.students.find(x => x.key === k);
  S('Aria Testwell').files[0].marks[0] = Array.from({ length: 26 }, (_, i) => ({ t: 'note', color: i % 2 ? '#1F6FB2' : '#D7263D', ax: 200 + (i % 5) * 40, ay: 110 + i * 22, text: 'Comment ' + (i + 1) + ': this sentence, Aria, needs a stronger verb and a clear link to your main claim.' }));
  S('Aria Testwell').files[0].marks[1] = [{ t: 'note', color: '#D7263D', ax: 200, ay: 120, text: 'A word on page two.' }];
  S('Aria Testwell').grade.anchor = 'high';
  S('Zoe Zephyr').files[0].marks[0] = [{ t: 'note', color: '#D7263D', ax: 200, ay: 120, text: Array.from({ length: 90 }, (_, i) => 'Sentence' + (i + 1) + ' of a very long comment about the river.').join(' ') }, { t: 'note', color: '#1F6FB2', ax: 200, ay: 300, text: 'A short second comment.' }];
});
const PAGE = 620;   // wider than this is a page with its comment margin
// every comment once, on the paper's margin or on the page after it; the margin's lines apart and big enough to read
function whole(l, why) {
  const margin = l.filter(x => x.w > PAGE && x.x > PAGE), first = margin.filter(x => /^Comment \d+:/.test(x.s)), more = l.filter(x => x.w <= PAGE && x.x >= 40 && /^More comments on page/.test(x.s)).map(x => x.c), rest = l.filter(x => more.includes(x.c) && /^Comment \d+:/.test(x.s));
  const nums = [...first, ...rest].map(x => +/\d+/.exec(x.s)[0]).sort((a, b) => a - b);
  assert.deepEqual(nums, Array.from({ length: 26 }, (_, i) => i + 1), why + ': all 26, once each'); assert.ok(first.length > 10 && rest.length > 0, why);
  const lines = margin.filter(x => x.c === first[0].c && x.size > 7 && !/^\d+$/.test(x.s)).sort((a, b) => a.y - b.y);
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i].y - lines[i - 1].y >= lines[i].size * 1.1, why + ': "' + lines[i].s + '" is clear of "' + lines[i - 1].s + '"');
  for (const x of first) assert.ok(x.size >= 8, why + ': ' + x.size + ' point');
  assert.ok(margin.some(x => x.s === 'More comments on the next page.'), why);
  for (let i = 1; i <= 26; i++) assert.ok(l.some(x => x.s === String(i) && x.w > PAGE && x.x < PAGE), why + ': number ' + i + ' at its place on the page');
}
test('more comments than a page has room for: each is numbered, none is under another, and the rest are on a page of their own', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a;
  await crowd(p); await row0(a, 'Zoe Zephyr'); await save(p); await inked(p);
  // on the screen no box is under another: the first line of each comment is there, apart from the next
  await row0(a, 'Aria Testwell'); await p.waitForFunction(() => window.__ink.some(x => /^Comment 26:/.test(x.s)));
  const seen = [...new Map((await ink(p)).filter(x => /^Comment \d+:/.test(x.s)).map(x => [x.s.split(':')[0], x])).values()].sort((m, n) => m.y - n.y);
  assert.equal(seen.length, 26); for (let i = 1; i < 26; i++) assert.ok(seen[i].y - seen[i - 1].y >= seen[i].size, seen[i].s + ' at ' + seen[i].y + ' after ' + seen[i - 1].y);
  await ret(a); await ink(p);
  const z = await zipped(a), l = await ink(p), aria = l.filter(x => !/Sentence|river|short second/.test(x.s));
  whole(aria, 'the marked paper');
  const pages = await drawn(p, z['Aria Testwell/Aria Testwell - Book review - Graded.pdf']), n = pages.findIndex(x => x.w > PAGE) + 1;
  assert.ok(aria.some(x => x.s === 'More comments on page ' + n), 'the paper is page ' + n + ' of the file');
  // the feedback page counts the added pages too: the comment on page two is where it says
  const two = pages.map((x, i) => x.w > PAGE ? i + 1 : 0).filter(Boolean)[1], fb = aria.find(x => x.s === 'A word on page two.' && x.w <= PAGE);
  assert.ok(aria.some(x => x.c === fb.c && x.y === fb.y && x.s === 'p. ' + two), 'p. ' + two);
  // a comment longer than a page goes on to the next, on the feedback page and on its own page; the short one keeps its place in the margin
  const zoe = l.filter(x => /Sentence\d|river|short second/.test(x.s));
  for (const k of [1, 45, 90]) assert.equal(zoe.filter(x => new RegExp('Sentence' + k + '\\b').test(x.s) && x.w <= PAGE).length, 2, 'sentence ' + k);
  for (const x of zoe) assert.ok(x.y < 792 - 36, x.s + ' is on the page'); assert.ok(zoe.some(x => x.w > PAGE && /short second/.test(x.s)));
  // the same with no names, and in the covered anchor paper
  await opt(p, 'No names', true); await ink(p); await zipped(a); const nn = (await ink(p)).filter(x => !/Sentence|river|short second/.test(x.s));
  whole(nn, 'No names'); assert.ok(!nn.some(x => /^Comment.*Aria/.test(x.s)));
  await ways(p); await ink(p); await a.dl.next(() => p.click('[data-anchout]')); whole(await ink(p), 'the anchor paper');
  assert.deepEqual(a.errors, []); await a.close();
});

test('Arabic starts at the right with its full stop at the left: on the screen, where she types and in the files', { timeout: 120000 }, async () => {
  const a = await start(), { p } = a, AR = /[\u0600-\u06FF]/;
  await p.evaluate(() => {
    const s = window.__mark.state(), st = s.batch.students.find(x => x.key === 'Omar Khalid'); st.grade.rubric = s.setup.criteria.map(() => 3); st.grade.comment = 'أحسنت يا عمر! الفكرة واضحة.';
    st.files[0].marks[0] = [{ t: 'note', color: '#D7263D', ax: 300, ay: 150, text: 'الجملة الأولى طويلة جدًا.' }, { t: 'text', color: '#D7263D', x: 100, y: 400, size: 16, text: 'أحسنت يا عمر!' }, { t: 'note', color: '#1F6FB2', ax: 300, ay: 300, text: 'Say more here.' }];
  });
  await row0(a, 'Zoe Zephyr'); await save(p); assert.equal(await p.$eval('.mk-cmt', e => getComputedStyle(e).direction), 'ltr'); await inked(p);
  await row0(a, 'Omar Khalid'); await p.waitForFunction(() => window.__ink.some(x => /الجملة/.test(x.s)) && window.__ink.some(x => /أحسنت/.test(x.s)));
  assert.equal(await p.$eval('.mk-cmt', e => getComputedStyle(e).direction), 'rtl', 'the comment box');
  const right = (l, why) => { const ar = l.filter(x => AR.test(x.s)), en = l.filter(x => /Say more here/.test(x.s)); assert.ok(ar.length > 1, why); for (const x of ar) { assert.equal(x.dir, 'rtl', why + ': ' + x.s); assert.equal(x.align, 'right', why); } assert.ok(en.length, why); for (const x of en) assert.notEqual(x.dir, 'rtl', why); return ar; };
  right(await ink(p), 'the screen');
  await ret(a); await ink(p); await zipped(a);
  const ar = right(await ink(p), 'the files'), note = ar.filter(x => /الجملة/.test(x.s));
  assert.ok(note.some(x => x.w > PAGE && x.x > x.w - 30), 'in the margin, from the right edge of its box'); assert.ok(note.some(x => x.w <= PAGE), 'and on the feedback page');
  // text on the page keeps the place she put it: its box still starts at 100
  const mark = ar.find(x => x.w > PAGE && /أحسنت/.test(x.s)); assert.ok(Math.abs(mark.x - mark.wide - 100) < 2, mark.x + ' - ' + mark.wide);
  assert.deepEqual(a.errors, []); await a.close();
});
