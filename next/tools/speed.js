// npm run next:speed: measures the new Grading Studio (next/, built at site root index.html + dist/)
// across cold/warm open, bundle sizes, route transitions, marking, gradebook (30x40), Planner, Present,
// Find anything, memory stability and 30s idle cost, at both 1x (this machine) and 6x (phone-like CPU throttle).
//
// Flags:
//   --speeds 1x|6x|both     which CPU speeds to run (default: both)
//   --only a,b,c            subset of groups: static,cold,warm,routes,marking,open30,gradebook,planner,find,idle
//   --out <file>            JSON output path (default: out/next-speed.json)
//   --check                 exit non-zero if any ceiling is exceeded
//   --no-wait               skip waiting for other running node test processes
//
// Made-up students and synthetic papers only.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), zlib = require('zlib');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png',
  webmanifest: 'application/manifest+json', svg: 'image/svg+xml',
};

// ---------------- CLI ----------------
function parseArgs(argv) {
  const opts = { speeds: [1, 6], only: null, out: path.join(ROOT, 'out', 'next-speed.json'), check: false, wait: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '--no-wait') opts.wait = false;
    else if (a === '--speeds' && argv[i + 1]) {
      const v = argv[++i];
      opts.speeds = v === '1x' ? [1] : v === '6x' ? [6] : [1, 6];
    } else if (a === '--only' && argv[i + 1]) {
      opts.only = new Set(argv[++i].split(',').map(s => s.trim()).filter(Boolean));
    } else if (a === '--out' && argv[i + 1]) {
      opts.out = path.resolve(argv[++i]);
    }
  }
  return opts;
}

// ---------------- shared-machine guard ----------------
function otherTestsRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const cmd = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ProcessId -ne ${process.pid} -and ($_.CommandLine -match 'test[/\\\\]tools[/\\\\]run\\.js|saved-work\\.js|--test') } | Select-Object -First 1 -ExpandProperty ProcessId`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return Boolean(out);
  } catch { return false; }
}
async function waitForClearMachine() {
  let warned = false;
  while (otherTestsRunning()) {
    if (!warned) { console.log('Another test run is in progress on this machine; waiting before benchmarking...'); warned = true; }
    await new Promise(r => setTimeout(r, 3000));
  }
}

// ---------------- stats ----------------
function stats(values) {
  const s = values.filter(v => Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (!s.length) return { n: 0, median: NaN, p95: NaN, min: NaN, max: NaN, iqr: NaN };
  const q = p => {
    const idx = (s.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
  };
  const r = v => Math.round(v * 100) / 100;
  return { n: s.length, median: r(q(0.5)), p95: r(q(0.95)), min: r(s[0]), max: r(s[s.length - 1]), iqr: r(q(0.75) - q(0.25)) };
}
const fmtStat = (st, unit = 'ms') => {
  if (!st || !st.n) return 'n/a';
  const f = v => (Math.abs(v) < 20 ? v.toFixed(1) : Math.round(v).toString());
  return `${f(st.median)} ${unit} (p95 ${f(st.p95)}, ${f(st.min)}-${f(st.max)})`;
};

// ---------------- static bundle measurements ----------------
function measureStatic() {
  const distDir = path.join(ROOT, 'dist');
  const meta = JSON.parse(fs.readFileSync(path.join(distDir, 'meta.json'), 'utf8'));
  const gzBuf = b => zlib.gzipSync(b, { level: 9 }).length;
  const gzFile = p => gzBuf(fs.readFileSync(p));
  const gzDist = f => gzFile(path.join(distDir, f));
  const rawDist = f => fs.statSync(path.join(distDir, f)).size;

  const outs = Object.entries(meta.outputs).filter(([f]) => f.endsWith('.js')).map(([f, o]) => ({ f: path.basename(f), o }));
  const loads = entry => {
    const s = new Set([entry]);
    const add = o => {
      for (const i of o.imports || []) {
        if (i.kind === 'import-statement') {
          const b = path.basename(i.path);
          if (!s.has(b)) { s.add(b); add(outs.find(x => x.f === b).o); }
        }
      }
    };
    add(outs.find(x => x.f === entry).o);
    return s;
  };
  const first = loads('main.js');
  const firstLoadGz = [...first].reduce((n, f) => n + gzDist(f), 0);
  const firstLoadRaw = [...first].reduce((n, f) => n + rawDist(f), 0);
  const partsGz = [...loads('parts.js')].reduce((n, f) => n + gzDist(f), 0);
  const budgetCssGz = gzDist('tokens.css') + gzDist('parts-css.css');

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const indexHtmlGz = gzBuf(Buffer.from(html, 'utf8'));
  const headCss = [...html.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map(m => m[1]);
  const allHeadCssGz = headCss.reduce((n, rel) => n + gzFile(path.join(ROOT, rel)), 0);

  const heic = outs.find(x => Object.keys(x.o.inputs).some(i => /libheif-js\//.test(i)));
  const CODES = ['zh-Hant', 'zh-Hans', 'es', 'fr', 'de', 'pt-BR', 'ja', 'ko'];
  const codeOf = x => { for (const i of Object.keys(x.o.inputs)) { const m = /next\/lang\/([\w-]+)\/\w+\.json$/.exec(i); if (m) return m[1]; } return null; };
  const langs = outs.filter(codeOf);
  const shared = outs.filter(x => Object.keys(x.o.inputs).some(i => i === 'next/src/app/lang-load.js' || i === 'next/src/i18n/unpack-area.js'));
  const sharedBytes = shared.reduce((n, x) => n + gzDist(x.f), 0);
  const totalAll = outs.reduce((n, x) => n + gzDist(x.f), 0);
  const maxLang = Math.max(...CODES.map(c => langs.filter(x => codeOf(x) === c).reduce((n, x) => n + gzDist(x.f), sharedBytes)));
  const totalGz = totalAll - sharedBytes - langs.reduce((n, x) => n + gzDist(x.f), 0) + maxLang;

  const allFrom = entry => {
    const s = new Set([entry]);
    const add = o => {
      for (const i of o.imports || []) {
        const b = path.basename(i.path);
        if (b.endsWith('.js') && (!heic || b !== heic.f) && !s.has(b) && !first.has(b)) {
          s.add(b); add(outs.find(x => x.f === b).o);
        }
      }
    };
    add(outs.find(x => x.f === entry).o);
    return s;
  };
  const routesGz = {};
  for (const x of outs.filter(x => /next\/src\/app\/screens\//.test(x.o.entryPoint || ''))) {
    const name = path.basename(x.o.entryPoint, path.extname(x.o.entryPoint));
    const files = [...allFrom(x.f)];
    routesGz[name] = { gz: files.reduce((m, f) => m + gzDist(f), 0), chunks: files.length };
  }

  return {
    firstLoadGz, firstLoadRaw, firstLoadChunks: first.size,
    indexHtmlGz, budgetCssGz, allHeadCssGz, headCssCount: headCss.length,
    partsGz, totalGz, routesGz,
  };
}

// ---------------- local HTTP server for the built root app ----------------
function serveRoot() {
  const statsBox = { reqs: 0, bytes: 0, urls: [] };
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/blank') { res.writeHead(200, { 'Content-Type': TYPES.html, 'Cache-Control': 'no-store' }); return res.end('<!doctype html><title>blank</title>'); }
    const rel = p === '/' ? 'index.html' : p.slice(1);
    const ok = /^(index|planner)\.html$|^(sw\.js|version\.json|manifest\.webmanifest)$|^icons\/[\w-]+\.png$|^dist\/[\w.-]+$/.test(rel);
    const f = path.join(ROOT, rel);
    if (!ok || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const buf = fs.readFileSync(f);
    statsBox.reqs++; statsBox.bytes += buf.length; statsBox.urls.push(rel);
    const ext = rel.split('.').pop();
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => {
    srv.unref();
    r({
      url: 'http://localhost:' + srv.address().port + '/',
      reset() { statsBox.reqs = 0; statsBox.bytes = 0; statsBox.urls = []; },
      snapshot() { return { reqs: statsBox.reqs, bytes: statsBox.bytes, urls: statsBox.urls.slice() }; },
      close: () => new Promise(d => { srv.closeAllConnections(); srv.close(d); }),
    });
  }));
}

// ---------------- synthetic made-up seed data ----------------
const FIRSTS = ['Aria', 'Bram', 'Cleo', 'Dov', 'Esme', 'Finn', 'Gus', 'Hana', 'Ivo', 'Juno',
  'Kira', 'Leo', 'Mina', 'Noah', 'Opal', 'Paz', 'Quinn', 'Rory', 'Sora', 'Toby',
  'Uma', 'Vale', 'Wren', 'Xeno', 'Yara', 'Zane', 'Alba', 'Cora', 'Dara', 'Elin'];
const LASTS = ['Testwell', 'Sample', 'Fixture', 'Madeup', 'Placeholder', 'Example', 'Invented', 'Pretend', 'Notreal', 'Standin'];
const NAMES30 = FIRSTS.map((f, i) => f + ' ' + LASTS[i % LASTS.length] + (i >= 10 ? ' ' + (Math.floor(i / 10) + 1) : ''));

function isoOffset(base, days) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, 12, 0, 0);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function buildSeed() {
  const now = new Date();
  const todayIso = isoOffset(now, 0);
  const todayDow = now.getDay();
  const termStart = isoOffset(now, -55);
  const termEnd = isoOffset(now, 55);
  const semStart = isoOffset(now, -55);
  const semEnd = isoOffset(now, 75);

  // Build 40 assignments in Term 1 across 4 units (30 students x 40 assignments gradebook)
  const units = [];
  const types = ['ic', 'sum', 'ic', 'fm', 'ic', 'sum', 'ic', 'ic', 'xc', 'sum'];
  let idx = 1;
  for (let u = 0; u < 4; u++) {
    const items = [];
    for (let k = 0; k < 10; k++) {
      const id = 'i' + idx;
      const type = types[k];
      const due = isoOffset(now, -45 + idx * 2);
      const max = type === 'fm' || type === 'xc' ? null : type === 'sum' ? 20 : 10;
      const s = {};
      for (let si = 0; si < NAMES30.length; si++) {
        const n = NAMES30[si];
        const h = (idx * 31 + si * 17) % 100;
        if (type === 'fm') s[n] = h < 10 ? { v: null, st: 'missing' } : { v: null, fb: true };
        else if (type === 'xc') { if (h < 35) s[n] = { v: 1 + (h % 2) }; }
        else if (h < 5) s[n] = { v: null, st: 'missing' };
        else if (h < 9) s[n] = { v: null, st: 'excused' };
        else {
          const val = Math.round(((0.55 + (h % 45) / 100) * max) * 2) / 2;
          s[n] = h % 13 === 0 ? { v: val, tries: [Math.max(1, val - 2)] } : h % 19 === 0 ? { v: val, st: 'late' } : { v: val };
        }
      }
      items.push({ id, name: `Term task ${idx}`, classId: 'c1', type, due, typed: { max, s } });
      idx++;
    }
    units.push({ id: 'u' + (u + 1), name: `Unit ${u + 1}: Study`, items });
  }
  // Empty assignment slots for bringing in our 5-page ZIP and 30-student ZIP, plus active-teacher kept downloads (finished rubric within 30 days, in-progress set, older set)
  units[0].items.push({ id: 'i_m5', name: 'Multi-page essay', classId: 'c1', type: 'sum', due: isoOffset(now, -2) });
  units[0].items.push({ id: 'i_zip', name: 'Class essay 30', classId: 'c1', type: 'sum', due: todayIso });
  units[0].items.push({ id: 'i_rub1', name: 'Poetry analysis', classId: 'c1', type: 'sum', due: isoOffset(now, -3), batchId: 'gs.b.rub1' });
  units[0].items.push({ id: 'i_prog1', name: 'Argument draft', classId: 'c1', type: 'ic', due: isoOffset(now, -1), batchId: 'gs.b.prog1' });
  units[1].items.push({ id: 'i_old1', name: 'Short story', classId: 'c1', type: 'sum', due: isoOffset(now, -40), batchId: 'gs.b.old1' });

  const lib = {
    classes: [
      { id: 'c1', name: 'Grade 9 English', names: NAMES30, units },
      { id: 'c2', name: 'Grade 10 Literature', names: NAMES30.slice(0, 12), units: [{ id: 'u20', name: 'Unit 1: Novels', items: [
        { id: 'i99', name: 'Reading check', classId: 'c2', type: 'ic', due: todayIso, typed: { max: 10, s: Object.fromEntries(NAMES30.slice(0, 12).map((n, i) => [n, { v: 7 + (i % 4) }])) } },
      ] }] },
    ],
    loose: { id: '', units: [] },
    seed2627: true,
    book: { terms: [{ id: 't1', name: 'Term 1', start: termStart, end: termEnd }] },
    todo: {
      items: [
        { id: 'td1', text: 'Print poetry handout', day: todayIso, cls: 'Grade 9 English', done: false, t: Date.now() },
        { id: 'td2', text: 'Email reading list', day: isoOffset(now, 1), cls: 'Grade 10 Literature', done: false, t: Date.now() },
      ],
      cats: [],
    },
  };

  // Planner schedule: ensure meetings exist on weekdays AND todayDow so Home's NowCard is always rich
  const dowsA = [...new Set([1, 2, 4, todayDow])];
  const dowsB = [...new Set([2, 3, 5, todayDow])];
  const dowsC = [...new Set([1, 3, 4])];
  const planSetup = {
    kind: 'grading-studio-lessons-setup', version: 1, semStart, semEnd,
    classes: [
      { id: 'A1', name: 'Grade 9 English', course: 'Grade 9', color: '#1F6FB2', meets: dowsA.map(dow => ({ dow, start: '09:00', end: '10:30' })) },
      { id: 'B1', name: 'Grade 10 Literature', course: 'Grade 10', color: '#0E7C86', meets: dowsB.map(dow => ({ dow, start: '11:00', end: '12:30' })) },
      { id: 'A2', name: 'Grade 9 English B', course: 'Grade 9', color: '#7048C0', meets: dowsC.map(dow => ({ dow, start: '13:30', end: '15:00' })) },
    ],
    daysOff: [{ date: isoOffset(now, 12), label: 'Staff day' }],
    events: [{ date: isoOffset(now, 2), label: 'Assembly' }],
  };

  const mkSlide = (id, layout, title, body, more = {}) => ({ id, layout, title, body, fmt: 2, size: 28, notes: 'Teacher speaker note for ' + title, ask: '', talk: [], ...more });
  const bigSlides = [
    mkSlide('bs0', 'title', 'Sonnets: the turn and voice', 'Grade 9 English · Unit 2'),
    mkSlide('bs1', 'agenda', 'Today’s Agenda', '1. Warm-up reading\n2. Close analysis\n3. Partner discussion\n4. Independent writing\n5. Exit ticket'),
    mkSlide('bs2', 'objectives', 'Today you will', '• Identify the volta in a sonnet\n• Explain how tone shifts after line 8\n• Draft a four-line response'),
    mkSlide('bs3', 'content', 'Warm-up reading', '• Read the poem silently twice\n• Circle two images that contrast\n• Note where the speaker’s mood changes'),
    mkSlide('bs4', 'discuss', 'Partner discussion', 'Where does the argument turn, and what word signals it?', { foot: 'Think · Pair · Share' }),
    mkSlide('bs5', 'twocol', 'Comparing two readings', '• Literal image of winter\n• Speaker looks backward', { h1: 'First quatrain', h2: 'Final couplet', body2: '• Direct address to listener\n• Tone turns resolute' }),
    mkSlide('bs6', 'steps', 'Independent response', '1. Pick one line after the turn\n2. Quote a key phrase\n3. Explain its effect in three sentences', { foot: '8 minutes, quiet writing' }),
    mkSlide('bs7', 'exit', 'Exit ticket', 'Write one sentence explaining why the turn matters.', { tag: 'Hand in at the door' }),
  ];

  const lessons = [
    { id: 'L_BIG', title: 'Sonnets: the turn and voice', slots: [{ classId: 'A1', date: todayIso }, { classId: 'A2', date: isoOffset(now, 1) }], fmt: 2, created: Date.now() - 864e5, updated: Date.now() - 3600e3, note: '', status: '', claudeNote: '', ready: { at: Date.now() - 3600e3 }, slides: bigSlides },
  ];
  for (let d = -10; d <= 18; d++) {
    const dt = isoOffset(now, d);
    const dow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, 12).getDay();
    if (d !== 0 && dowsA.includes(dow)) {
      lessons.push({ id: 'LA_' + (d + 20), title: `Poetry workshop ${d + 15}`, slots: [{ classId: 'A1', date: dt }], fmt: 2, created: Date.now() - 864e5 * 5, updated: Date.now() - 864e5 * 2, note: '', status: '', claudeNote: '', ready: d <= 2 ? { at: Date.now() - 864e5 } : undefined, slides: bigSlides.slice(0, 5).map((s, j) => ({ ...s, id: 'la' + (d + 20) + '_' + j })) });
    }
    if (dowsB.includes(dow) && d >= -7 && d <= 14) {
      lessons.push({ id: 'LB_' + (d + 20), title: `Unreliable narrators ${d + 10}`, slots: [{ classId: 'B1', date: dt }], fmt: 2, created: Date.now() - 864e5 * 4, updated: Date.now() - 864e5, note: '', status: '', claudeNote: '', ready: { at: Date.now() - 864e5 }, slides: bigSlides.slice(0, 5).map((s, j) => ({ ...s, id: 'lb' + (d + 20) + '_' + j })) });
    }
  }
  const planUnits = [
    { id: 'U1', course: 'Grade 9', title: 'Unit 1: Stories', start: isoOffset(now, -42), atlas: '', color: '', files: [], updated: Date.now() - 864e5 * 10, weeks: Array.from({ length: 6 }, (_, i) => ({ focus: 'Week ' + (i + 1), notes: '', standards: '' })) },
    { id: 'U2', course: 'Grade 9', title: 'Unit 2: Poetry', start: isoOffset(now, -7), atlas: '', color: '', files: [], updated: Date.now() - 864e5, weeks: Array.from({ length: 5 }, (_, i) => ({ focus: ['Sound', 'Images', 'Voice', 'Form', 'Writing'][i], notes: '', standards: '' })) },
    { id: 'U3', course: 'Grade 10', title: 'Unit 1: Narrators', start: isoOffset(now, -14), atlas: '', color: '', files: [], updated: Date.now() - 864e5, weeks: Array.from({ length: 5 }, (_, i) => ({ focus: 'Focus ' + (i + 1), notes: '', standards: '' })) },
  ];

  const tRub = Date.now() - 2 * 864e5, tProg = Date.now() - 864e5, tOld = Date.now() - 38 * 864e5;
  const rubWork = (t, rows) => ({
    t,
    setup: { mode: 'rubric', criteria: ['Ideas', 'Organization', 'Language'], top: 4 },
    s: Object.fromEntries(NAMES30.slice(0, rows.length).map((n, i) => [n, { g: { rubric: rows[i] } }])),
  });
  const keepWork = {
    'gs.b.rub1': rubWork(tRub, [[4, 3, 2], [3, 3, 2], [4, 4, 3], [3, 2, 1], [4, 3, 2], [3, 3, 2], [4, 3, 3], [3, 2, 2], [4, 4, 2], [3, 3, 1], [4, 3, 2], [3, 2, 2]]),
    'gs.b.prog1': rubWork(tProg, [[4, 3, 3], [3, 3, 2], [null, null, null], [null, null, null]]),
    'gs.b.old1': rubWork(tOld, [[4, 4, 3], [3, 3, 3], [4, 3, 3], [3, 3, 2], [4, 4, 3], [3, 2, 3]]),
  };
  const keepMeta = [
    ['gs.b.rub1', { id: 'gs.b.rub1', name: 'Poetry analysis', n: 12, scored: 12, t: tRub, asg: 'i_rub1', papers: 1 }],
    ['gs.b.prog1', { id: 'gs.b.prog1', name: 'Argument draft', n: 4, scored: 2, t: tProg, asg: 'i_prog1', papers: 1 }],
    ['gs.b.old1', { id: 'gs.b.old1', name: 'Short story', n: 6, scored: 6, t: tOld, asg: 'i_old1', papers: 1 }],
  ];
  const ls = { 'gs.lib': JSON.stringify(lib) };
  for (const [k, v] of Object.entries(keepWork)) ls[k] = JSON.stringify(v);

  return { ls, keep: { meta: keepMeta, work: Object.entries(keepWork) }, plan: { setup: planSetup, lessons, units: planUnits } };
}

async function plantSeed(page, seed) {
  await page.evaluate(async (seed) => {
    localStorage.clear();
    sessionStorage.clear();
    for (const [k, v] of Object.entries(seed.ls)) localStorage.setItem(k, v);
    // grading-studio-keep (active teacher kept downloads: finished rubric within 30 days + in-progress + older)
    if (seed.keep) {
      await new Promise((res, rej) => {
        const r = indexedDB.open('grading-studio-keep', 2);
        r.onupgradeneeded = () => {
          const db = r.result;
          for (const st of ['papers', 'work', 'meta', 'edits']) if (!db.objectStoreNames.contains(st)) db.createObjectStore(st);
        };
        r.onsuccess = () => {
          const db = r.result, tx = db.transaction(['meta', 'work'], 'readwrite');
          for (const [k, v] of seed.keep.meta) tx.objectStore('meta').put(v, k);
          for (const [k, v] of seed.keep.work) tx.objectStore('work').put(v, k);
          tx.oncomplete = () => { db.close(); res(); };
          tx.onerror = () => { db.close(); rej(tx.error); };
        };
        r.onerror = () => rej(r.error);
      });
    }
    // gs-lessons
    await new Promise((res, rej) => {
      const r = indexedDB.open('gs-lessons', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('lessons', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
      r.onsuccess = () => {
        const db = r.result, tx = db.transaction(['lessons', 'kv'], 'readwrite');
        for (const l of seed.plan.lessons) tx.objectStore('lessons').put(l);
        tx.objectStore('kv').put(seed.plan.setup, 'setup');
        tx.objectStore('kv').put(seed.plan.units, 'units');
        tx.oncomplete = () => { db.close(); res(); };
        tx.onerror = () => { db.close(); rej(tx.error); };
      };
      r.onerror = () => rej(r.error);
    });
  }, seed);
}

// ---------------- CDP + page helpers ----------------
async function makePage(ctx, throttle) {
  const p = await ctx.newPage();
  const cdp = await p.target().createCDPSession();
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.enable');
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await p.setViewport({ width: 1366, height: 900 });
  // Track longtasks and timer fires non-intrusively
  await p.evaluateOnNewDocument(() => {
    const M = window.__perf = { longTasks: [], timers: 0, intervals: 0, rafs: 0, counting: false };
    try {
      const po = new PerformanceObserver(list => {
        for (const e of list.getEntries()) M.longTasks.push({ start: e.startTime, dur: e.duration });
      });
      po.observe({ type: 'longtask', buffered: true });
    } catch {}
    const st0 = window.setTimeout, si0 = window.setInterval, raf0 = window.requestAnimationFrame;
    window.setTimeout = function (fn, ms, ...a) {
      if (typeof fn !== 'function') return st0.call(this, fn, ms, ...a);
      return st0.call(this, function () { if (M.counting) M.timers++; return fn.apply(this, arguments); }, ms, ...a);
    };
    window.setInterval = function (fn, ms, ...a) {
      if (typeof fn !== 'function') return si0.call(this, fn, ms, ...a);
      return si0.call(this, function () { if (M.counting) M.intervals++; return fn.apply(this, arguments); }, ms, ...a);
    };
    window.requestAnimationFrame = function (fn) {
      return raf0.call(this, function (ts) { if (M.counting) M.rafs++; return fn(ts); });
    };
  });
  return { p, cdp };
}

async function getPerfMetrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const map = {};
  for (const m of metrics) map[m.name] = m.value;
  return map;
}
function diffMetrics(a, b) {
  return {
    taskMs: Math.round(((b.TaskDuration || 0) - (a.TaskDuration || 0)) * 10000) / 10,
    scriptMs: Math.round(((b.ScriptDuration || 0) - (a.ScriptDuration || 0)) * 10000) / 10,
    layouts: Math.round((b.LayoutCount || 0) - (a.LayoutCount || 0)),
    recalcs: Math.round((b.RecalcStyleCount || 0) - (a.RecalcStyleCount || 0)),
    nodes: Math.round(b.Nodes || 0),
    heapMB: Math.round(((b.JSHeapUsedSize || 0) / (1024 * 1024)) * 100) / 100,
  };
}
const nextPaint = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const countLongTasksSince = (p, t0) => p.evaluate(t => (window.__perf ? window.__perf.longTasks.filter(x => x.start >= t).length : 0), t0);
const perfNow = p => p.evaluate(() => performance.now());

async function bringZip(p, srvUrl, assignmentId, zipPath) {
  await p.goto(srvUrl + '#/class/c1/work');
  await p.waitForSelector(`[data-bring-for="${assignmentId}"], [data-again-for="${assignmentId}"]`, { timeout: 60000 });
  const sel = (await p.$(`[data-bring-for="${assignmentId}"]`)) ? `[data-bring-for="${assignmentId}"]` : `[data-again-for="${assignmentId}"]`;
  await p.click(sel);
  await p.waitForSelector('.pop [role="menuitem"]');
  const [chooser] = await Promise.all([p.waitForFileChooser(), p.click('.pop [role="menuitem"]')]);
  const t0 = Date.now();
  await chooser.accept([zipPath]);
  await p.waitForFunction(() => {
    const M = window.__mark, s = M && M.state(), pg = s && s.pages && s.pages[0];
    return Boolean(/^#\/mark\//.test(location.hash) && M && M.ready && pg && pg.bmp && pg.canvas && pg.canvas.isConnected && document.querySelector('.mk-paper canvas'));
  }, { timeout: 120000 });
  await nextPaint(p);
  const dt = Date.now() - t0;
  const id = await p.evaluate(() => window.__mark.state().batch.id);
  // dismiss OpenedBar if present
  await p.evaluate(() => { const b = document.querySelector('[data-repx]'); if (b) b.click(); });
  return { id, ms: dt };
}

// ---------------- benchmark runners per CPU speed ----------------
async function runSpeed(throttle, opts, srv, seed, zip5Path, zip30Path, launch) {
  const want = g => !opts.only || opts.only.has(g);
  const out = {};
  const browser = await launch();
  try {
    // 1. Cold open to Home usable (5 repeats, clean context each time)
    if (want('cold')) {
      const times = [], tasks = [], layouts = [], recalcs = [], lts = [], nodes = [], heaps = [];
      let pageReqs = 0, pageBytes = 0, srvReqs = 0, srvBytes = 0;
      for (let r = 0; r < 5; r++) {
        const ctx = await browser.createBrowserContext();
        const { p, cdp } = await makePage(ctx, throttle);
        await p.goto(srv.url + 'blank');
        await plantSeed(p, seed);
        const pNet = { reqs: 0, bytes: 0 };
        if (r === 0) {
          await cdp.send('Network.enable');
          cdp.on('Network.responseReceived', ev => { if (ev.response.url.startsWith(srv.url)) pNet.reqs++; });
          cdp.on('Network.loadingFinished', ev => { pNet.bytes += ev.encodedDataLength || 0; });
        }
        srv.reset();
        const m0 = await getPerfMetrics(cdp);
        const t0 = Date.now();
        await p.goto(srv.url + '#/home');
        await p.waitForSelector('[data-shell-nav]', { timeout: 60000 });
        await p.waitForSelector('[data-home="say"]', { timeout: 60000 });
        await p.waitForSelector('[data-home="next"] .bars', { timeout: 60000 });
        await p.waitForSelector('.home .ctable', { timeout: 60000 });
        await nextPaint(p);
        times.push(Date.now() - t0);
        const m1 = await getPerfMetrics(cdp);
        const d = diffMetrics(m0, m1);
        tasks.push(d.taskMs); layouts.push(d.layouts); recalcs.push(d.recalcs);
        nodes.push(d.nodes); heaps.push(d.heapMB);
        lts.push(await countLongTasksSince(p, 0));
        if (r === 0) {
          const sn = srv.snapshot();
          pageReqs = pNet.reqs; pageBytes = pNet.bytes;
          srvReqs = sn.reqs; srvBytes = sn.bytes;
        }
        await ctx.close();
      }
      out.coldHome = {
        ms: stats(times), taskMs: stats(tasks), layouts: stats(layouts), recalcs: stats(recalcs),
        longTasks: stats(lts), nodes: stats(nodes), heapMB: stats(heaps),
        pageReqs, pageBytes, srvReqs, srvBytes,
      };
    }

    // Main persistent context for Warm open, Routes, Marking, Gradebook, Planner, Find, Idle
    const warmDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-bench-warm-'));
    const warmBrowser = await launch({ userDataDir: warmDir, keepProfile: true });
    try {
      // Seed profile + let SW install and populate gs-app-2 cache
      {
        const p = await warmBrowser.newPage();
        await p.setViewport({ width: 1366, height: 900 });
        await p.goto(srv.url + 'blank');
        await plantSeed(p, seed);
        await p.goto(srv.url + '#/home');
        await p.waitForSelector('[data-home="say"]', { timeout: 60000 });
        // Wait for service worker to cache the whole app (gs-app-2 has version.json)
        await p.waitForFunction(async () => {
          try {
            if (!navigator.serviceWorker.controller) return false;
            const c = await caches.open('gs-app-2');
            return Boolean(await c.match(location.origin + '/version.json'));
          } catch { return false; }
        }, { timeout: 60000, polling: 200 }).catch(() => {});
        await p.close();
      }

      // 2. Warm open to Home usable (5 repeats, SW + caches in place)
      if (want('warm')) {
        const times = [], tasks = [], layouts = [], recalcs = [], lts = [];
        let netReqs = 0;
        for (let r = 0; r < 5; r++) {
          const { p, cdp } = await makePage(warmBrowser, throttle);
          srv.reset();
          const m0 = await getPerfMetrics(cdp);
          const t0 = Date.now();
          await p.goto(srv.url + '#/home');
          await p.waitForSelector('[data-shell-nav]', { timeout: 60000 });
          await p.waitForSelector('[data-home="say"]', { timeout: 60000 });
          await p.waitForSelector('[data-home="next"] .bars', { timeout: 60000 });
          await p.waitForSelector('.home .ctable', { timeout: 60000 });
          await nextPaint(p);
          times.push(Date.now() - t0);
          const m1 = await getPerfMetrics(cdp);
          const d = diffMetrics(m0, m1);
          tasks.push(d.taskMs); layouts.push(d.layouts); recalcs.push(d.recalcs);
          lts.push(await countLongTasksSince(p, 0));
          if (r === 1) netReqs = srv.snapshot().reqs;
          await p.close();
        }
        out.warmHome = {
          ms: stats(times), taskMs: stats(tasks), layouts: stats(layouts), recalcs: stats(recalcs),
          longTasks: stats(lts), netReqs,
        };
      }

      // Open one working page for the rest of the suite (seeding zip5 & zip30)
      const { p, cdp } = await makePage(warmBrowser, throttle);
      await p.goto(srv.url + '#/home');
      await p.waitForSelector('[data-home="say"]', { timeout: 60000 });

      // Seed the 5-page paper assignment (gs.b.m5)
      let m5Id = null, m30Id = null;
      if (want('routes') || want('marking') || want('idle')) {
        const res5 = await bringZip(p, srv.url, 'i_m5', zip5Path);
        m5Id = res5.id;
        await p.evaluate(() => window.__mark && window.__mark.saved());
      }

      // 3. Open 30-student assignment (bringing in 30-student 2-page PDF ZIP)
      if (want('open30') || want('marking')) {
        const openTimes = [];
        const reps = want('open30') ? (throttle > 1 ? 2 : 3) : 1;
        for (let r = 0; r < reps; r++) {
          const res30 = await bringZip(p, srv.url, 'i_zip', zip30Path);
          m30Id = res30.id;
          openTimes.push(res30.ms);
          await p.evaluate(() => window.__mark && window.__mark.saved());
        }
        if (want('open30')) out.open30 = { ms: stats(openTimes) };
      }

      // Helper for route navigation timing
      async function measureRoute(fromHash, toHash, waitFn, repeats = 5) {
        const all = [], tasks = [], layouts = [], recalcs = [];
        let firstMs = NaN;
        for (let r = 0; r < repeats; r++) {
          if (fromHash) {
            await p.evaluate(h => { location.hash = h; }, fromHash);
            await new Promise(res => setTimeout(res, 120));
          }
          const m0 = await getPerfMetrics(cdp);
          const t0 = await perfNow(p);
          await p.evaluate(h => { location.hash = h; }, toHash);
          await waitFn();
          await nextPaint(p);
          const dt = (await perfNow(p)) - t0;
          const m1 = await getPerfMetrics(cdp);
          const d = diffMetrics(m0, m1);
          if (r === 0) firstMs = Math.round(dt * 100) / 100;
          all.push(dt); tasks.push(d.taskMs); layouts.push(d.layouts); recalcs.push(d.recalcs);
        }
        return { firstMs, ms: stats(all), warmMs: stats(all.slice(1)), taskMs: stats(tasks), layouts: stats(layouts), recalcs: stats(recalcs) };
      }

  const waitMarkReady = (id) => p.waitForFunction(wantId => {
    const M = window.__mark, s = M && M.state();
    const pg = s && s.pages && s.pages[0];
    return Boolean(M && M.ready && s.batch && (!wantId || s.batch.id === wantId) && pg && pg.bmp && pg.canvas && pg.canvas.isConnected && document.querySelector('.mk-paper canvas'));
  }, { timeout: 60000 }, id || null);

      // 4. Route changes
      if (want('routes')) {
        out.routes = {};
        out.routes.homeToClass = await measureRoute('#/home', '#/class/c1', () => p.waitForSelector('main .ustrip, main .cl-main, main .tabs', { timeout: 30000 }));
        out.routes.classToGrades = await measureRoute('#/class/c1/work', '#/class/c1/grades', () => p.waitForFunction(() => document.querySelectorAll('table.book tbody tr').length >= 30, { timeout: 60000 }));
        out.routes.classToMark = await measureRoute('#/class/c1/work', '#/mark/' + encodeURIComponent(m5Id), () => waitMarkReady(m5Id));
        out.routes.markToGradesTab = await measureRoute('#/mark/' + encodeURIComponent(m5Id), '#/mark/' + encodeURIComponent(m5Id) + '/grades', () => p.waitForSelector('.mk-outwrap table, .mk-outwrap .gtable, .mk-outwrap .card', { timeout: 30000 }));
        out.routes.markTabBack = await measureRoute('#/mark/' + encodeURIComponent(m5Id) + '/grades', '#/mark/' + encodeURIComponent(m5Id), () => waitMarkReady(m5Id));
        out.routes.openLesson = await measureRoute('#/calendar/class', '#/lesson/L_BIG', () => p.waitForSelector('.lv .steps .ls-slide', { timeout: 30000 }));
        // Starting Present from Lesson Slides
        const presTimes = [];
        for (let r = 0; r < 5; r++) {
          await p.evaluate(() => { location.hash = '#/lesson/L_BIG/slides'; });
          await p.waitForSelector('.ls-slide', { timeout: 30000 });
          await new Promise(res => setTimeout(res, 120));
          const t0 = await perfNow(p);
          await p.keyboard.press('F5');
          await p.waitForSelector('.present .ls-slide', { timeout: 30000 });
          await nextPaint(p);
          presTimes.push((await perfNow(p)) - t0);
          await p.keyboard.press('Escape');
          await p.waitForFunction(() => !document.querySelector('.present'), { timeout: 10000 });
        }
        out.routes.startPresent = { firstMs: Math.round(presTimes[0] * 100) / 100, ms: stats(presTimes), warmMs: stats(presTimes.slice(1)) };
      }

      // 5. Marking (first page, next student, pen, score tap, scroll/zoom 5-page paper, 30-student memory)
      if (want('marking')) {
        out.marking = {};
        // 5a. First page of newly opened paper (from Home to m5Id, fresh open)
        const firstPg = [];
        for (let r = 0; r < 5; r++) {
          await p.evaluate(() => { location.hash = '#/home'; });
          await p.waitForSelector('[data-home="say"]', { timeout: 30000 });
          const t0 = await perfNow(p);
          await p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, m5Id);
          await waitMarkReady(m5Id);
          await nextPaint(p);
          firstPg.push((await perfNow(p)) - t0);
        }
        out.marking.firstPageMs = stats(firstPg);

        // Ensure on m5Id for pen, score tap, scroll and zoom
        await p.evaluate(() => { const b = document.querySelector('[data-repx]'); if (b) b.click(); });
        await p.waitForSelector('.mk-crit .sticks button:not([disabled])', { timeout: 30000 });

        // 5b. Pen latency (pointer move to red ink on canvas, and app's own work per move)
        await p.keyboard.press('p');
        await p.waitForFunction(() => window.__mark.state().tool === 'pen', { timeout: 10000 });
        await p.evaluate(() => {
          const S = window.__speedPen = { rows: [], on: false };
          let t0 = 0;
          const inked = (x, y) => {
            const pg = window.__mark.state().pages[0];
            if (!pg || !pg.canvas) return false;
            const c = pg.canvas, r = c.getBoundingClientRect(), q = c.width / r.width;
            const px = Math.round((x - r.left) * q), py = Math.round((y - r.top) * q);
            if (px < 4 || py < 4 || px > c.width - 5 || py > c.height - 5) return false;
            const d = c.getContext('2d', { willReadFrequently: true }).getImageData(px - 3, py - 3, 7, 7).data;
            for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 110 && d[i + 2] < 110) return true;
            return false;
          };
          S.cap = e => { if (S.on) t0 = performance.now(); };
          S.bub = e => {
            if (!S.on) return;
            const t1 = performance.now();
            const row = { work: t1 - t0, ink: null, frames: 0 };
            const x = e.clientX, y = e.clientY;
            S.rows.push(row);
            const look = () => {
              if (inked(x, y)) row.ink = performance.now() - t0;
              else if (row.frames < 8) { row.frames++; requestAnimationFrame(look); }
            };
            look();
          };
          window.addEventListener('pointermove', S.cap, true);
          window.addEventListener('pointermove', S.bub, false);
        });
        const from = await p.evaluate(() => {
          const pg = window.__mark.state().pages[0];
          pg.canvas.scrollIntoView({ block: 'center' });
          const r = pg.canvas.getBoundingClientRect();
          return { x: r.left + 120 * pg.s, y: r.top + 360 * pg.s };
        });
        for (let stroke = 0; stroke < 5; stroke++) {
          const y = from.y + stroke * 28;
          await p.mouse.move(from.x, y); await p.mouse.down();
          await p.evaluate(() => { window.__speedPen.on = true; });
          for (let i = 1; i <= 30; i++) await p.mouse.move(from.x + i * 7, y + Math.sin(i / 3) * 8);
          await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => { window.__speedPen.on = false; r(); }))));
          await p.mouse.up();
        }
        const penRows = await p.evaluate(() => {
          const S = window.__speedPen;
          window.removeEventListener('pointermove', S.cap, true);
          window.removeEventListener('pointermove', S.bub, false);
          return S.rows;
        });
        const inkedRows = penRows.filter(r => r.ink != null);
        out.marking.penInkMs = stats(inkedRows.map(r => r.ink));
        out.marking.penWorkMs = stats(penRows.map(r => r.work));
        out.marking.penSameFramePct = inkedRows.length ? Math.round(inkedRows.filter(r => r.frames === 0).length / inkedRows.length * 1000) / 10 : 0;
        out.marking.penChecked = `${inkedRows.length}/${penRows.length}`;
        await p.keyboard.press('v');

        // 5c. Score tap to shown (10 repeats alternating 3 and 4 on row 0)
        const tapTimes = [];
        for (let r = 0; r < 10; r++) {
          const val = r % 2 === 0 ? '3' : '4';
          const dt = await p.evaluate(v => new Promise(res => {
            const btn = document.querySelector(`.mk-crit[data-row="0"] .sticks button[data-v="${v}"]`);
            const totEl = document.querySelector('.mk-side .total b');
            const before = totEl ? totEl.textContent : '';
            const t0 = performance.now();
            btn.click();
            const check = () => {
              const cur = document.querySelector('.mk-side .total b');
              if (cur && cur.textContent !== before) requestAnimationFrame(() => res(performance.now() - t0));
              else requestAnimationFrame(check);
            };
            requestAnimationFrame(check);
          }), val);
          tapTimes.push(dt);
          await new Promise(r2 => setTimeout(r2, 40));
        }
        out.marking.scoreTapMs = stats(tapTimes);

        // 5d. Scrolling on a 5-page paper
        const frameBudget = throttle > 1 ? 33.4 : 16.7;
        const scrollRes = await p.evaluate(budget => new Promise(res => {
          const el = document.querySelector('.mk-paper');
          el.scrollTop = 0;
          const lt0 = window.__perf ? window.__perf.longTasks.length : 0;
          const frames = [];
          let last = performance.now(), step = 0;
          const maxScroll = Math.max(100, el.scrollHeight - el.clientHeight);
          const tick = now => {
            frames.push(now - last); last = now;
            step++;
            if (step <= 45) {
              el.scrollTop = Math.round((step / 45) * maxScroll);
              requestAnimationFrame(tick);
            } else {
              const lt1 = window.__perf ? window.__perf.longTasks.length : 0;
              res({ frames: frames.slice(1), dropped: frames.slice(1).filter(f => f > budget).length, longTasks: lt1 - lt0 });
            }
          };
          requestAnimationFrame(tick);
        }), frameBudget);
        out.marking.paperScroll = { frameMs: stats(scrollRes.frames), dropped: scrollRes.dropped, longTasks: scrollRes.longTasks };

        // 5e. Wheel/pinch zoom on a 5-page paper
        const zoomRes = await p.evaluate(budget => new Promise(res => {
          const el = document.querySelector('.mk-paper');
          el.scrollTop = 0;
          const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const lt0 = window.__perf ? window.__perf.longTasks.length : 0;
          const frames = [];
          let last = performance.now(), step = 0;
          const tick = now => {
            frames.push(now - last); last = now;
            step++;
            if (step <= 24) {
              const dy = step <= 12 ? -60 : 60;
              el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, ctrlKey: true, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
              requestAnimationFrame(tick);
            } else {
              const lt1 = window.__perf ? window.__perf.longTasks.length : 0;
              res({ frames: frames.slice(1), dropped: frames.slice(1).filter(f => f > budget).length, longTasks: lt1 - lt0 });
            }
          };
          requestAnimationFrame(tick);
        }), frameBudget);
        out.marking.paperZoom = { frameMs: stats(zoomRes.frames), dropped: zoomRes.dropped, longTasks: zoomRes.longTasks };
        await p.click('[data-zoom0]').catch(() => {});

        // 5f. Next student to first page drawn + Memory after paging through all 30 twice
        if (m30Id) {
          await p.evaluate(id => { location.hash = '#/mark/' + encodeURIComponent(id); }, m30Id);
          await waitMarkReady(m30Id);
          await p.evaluate(() => { const b = document.querySelector('[data-repx]'); if (b) b.click(); });

          await cdp.send('HeapProfiler.collectGarbage');
          const mem0 = await getPerfMetrics(cdp);
          const nextTimes = [];
          const totalSt = await p.evaluate(() => window.__mark.state().batch.students.length);

          async function pageThroughAll(recordTimes) {
            for (let i = 0; i < totalSt; i++) {
              const t0 = await perfNow(p);
              await p.evaluate(idx => {
                const btn = document.querySelector(`[data-st="${idx}"]`);
                if (btn) btn.click();
              }, i);
              await p.waitForFunction((idx, wantId) => {
                const M = window.__mark, s = M && M.state();
                const pg = s && s.pages && s.pages[0];
                return Boolean(M && M.ready && s.batch && s.batch.id === wantId && s.cur === idx && pg && pg.bmp && pg.canvas && pg.canvas.isConnected);
              }, { timeout: 60000 }, i, m30Id);
              await nextPaint(p);
              if (recordTimes && i > 0) nextTimes.push((await perfNow(p)) - t0);
            }
          }

          await pageThroughAll(true);
          await cdp.send('HeapProfiler.collectGarbage');
          const mem1 = await getPerfMetrics(cdp);

          await pageThroughAll(false);
          await cdp.send('HeapProfiler.collectGarbage');
          const mem2 = await getPerfMetrics(cdp);

          const mb = m => Math.round((m.JSHeapUsedSize || 0) / (1024 * 1024) * 100) / 100;
          out.marking.nextStudentMs = stats(nextTimes);
          out.marking.memory = {
            startMB: mb(mem0), pass1MB: mb(mem1), pass2MB: mb(mem2),
            growthMB: Math.round((mb(mem2) - mb(mem1)) * 100) / 100,
            nodesPass1: Math.round(mem1.Nodes || 0), nodesPass2: Math.round(mem2.Nodes || 0),
          };
        }
      }

      // 6. Gradebook (30 students x 40 assignments)
      if (want('gradebook')) {
        out.gradebook = {};
        const drawTimes = [], layouts = [], nodes = [];
        for (let r = 0; r < 5; r++) {
          await p.evaluate(() => { location.hash = '#/class/c1/work'; });
          await p.waitForSelector('main .tabs', { timeout: 30000 });
          const m0 = await getPerfMetrics(cdp);
          const t0 = await perfNow(p);
          await p.evaluate(() => { location.hash = '#/class/c1/grades'; });
          await p.waitForFunction(() => document.querySelectorAll('table.book tbody tr').length >= 30, { timeout: 60000 });
          await nextPaint(p);
          drawTimes.push((await perfNow(p)) - t0);
          const m1 = await getPerfMetrics(cdp);
          const d = diffMetrics(m0, m1);
          layouts.push(d.layouts); nodes.push(d.nodes);
        }
        out.gradebook.drawMs = stats(drawTimes);
        out.gradebook.layouts = stats(layouts);
        out.gradebook.nodes = stats(nodes);

        // Typed score to shown (10 repeats)
        const typeTimes = [];
        const targetCol = await p.evaluate(() => {
          const td = document.querySelector('table.book tbody tr td[data-bked]');
          return td ? { col: td.dataset.bked, name: td.dataset.bkn } : null;
        });
        if (targetCol) {
          for (let r = 0; r < 10; r++) {
            const score = String(7 + (r % 3));
            await p.evaluate(({ col, name }) => {
              const td = document.querySelector(`td[data-bked="${CSS.escape(col)}"][data-bkn="${CSS.escape(name)}"]`);
              if (td) td.focus();
            }, targetCol);
            const beforeText = await p.evaluate(({ col, name }) => {
              const td = document.querySelector(`td[data-bked="${CSS.escape(col)}"][data-bkn="${CSS.escape(name)}"]`);
              return td ? td.textContent : '';
            }, targetCol);
            await p.keyboard.type(score);
            const t0 = await perfNow(p);
            await p.keyboard.press('Enter');
            await p.waitForFunction(({ col, name, prev }) => {
              const td = document.querySelector(`td[data-bked="${CSS.escape(col)}"][data-bkn="${CSS.escape(name)}"]`);
              return td && !td.querySelector('input') && td.textContent !== prev;
            }, { timeout: 15000 }, { ...targetCol, prev: beforeText });
            await nextPaint(p);
            typeTimes.push((await perfNow(p)) - t0);
          }
        }
        out.gradebook.typeScoreMs = stats(typeTimes);

        // Gradebook scroll frame times (horizontal + vertical)
        const frameBudget = throttle > 1 ? 33.4 : 16.7;
        const gbScroll = await p.evaluate(budget => new Promise(res => {
          const scroller = document.querySelector('.bookscroll, .book-wrap .scroll, .book-wrap') || document.querySelector('main');
          const mainEl = document.querySelector('main');
          const lt0 = window.__perf ? window.__perf.longTasks.length : 0;
          const frames = [];
          let last = performance.now(), step = 0;
          const maxX = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
          const maxY = Math.max(0, mainEl.scrollHeight - mainEl.clientHeight);
          const tick = now => {
            frames.push(now - last); last = now;
            step++;
            if (step <= 40) {
              if (step <= 20) scroller.scrollLeft = Math.round((step / 20) * maxX);
              else mainEl.scrollTop = Math.round(((step - 20) / 20) * maxY);
              requestAnimationFrame(tick);
            } else {
              scroller.scrollLeft = 0; mainEl.scrollTop = 0;
              const lt1 = window.__perf ? window.__perf.longTasks.length : 0;
              res({ frames: frames.slice(1), dropped: frames.slice(1).filter(f => f > budget).length, longTasks: lt1 - lt0 });
            }
          };
          requestAnimationFrame(tick);
        }), frameBudget);
        out.gradebook.scroll = { frameMs: stats(gbScroll.frames), dropped: gbScroll.dropped, longTasks: gbScroll.longTasks };
      }

      // 7. Planner (week draw, month draw, lesson editor open, Present slide-to-slide)
      if (want('planner')) {
        out.planner = {};
        out.planner.weekDraw = await measureRoute('#/home', '#/calendar/class', () => p.waitForSelector('.cal.byclass .lc', { timeout: 30000 }));
        out.planner.monthDraw = await measureRoute('#/calendar/class', '#/calendar/month', () => p.waitForSelector('.cal.month .md', { timeout: 30000 }));
        out.planner.lessonEditor = await measureRoute('#/lesson/L_BIG', '#/lesson/L_BIG/edit', () => p.waitForSelector('.ed-grid .ed-stage .ls-slide', { timeout: 30000 }));

        // Slide to slide in Present (14 transitions across 8 slides)
        await p.evaluate(() => { location.hash = '#/lesson/L_BIG/present/A1'; });
        await p.waitForSelector('.present .ls-slide', { timeout: 30000 });
        await p.waitForFunction(() => document.activeElement && document.activeElement.matches('.present'), { timeout: 10000 }).catch(() => p.focus('.present'));
        const slideTimes = [];
        for (let pass = 0; pass < 2; pass++) {
          for (let s = 1; s < 8; s++) {
            const wantNum = pass === 0 ? s + 1 : 8 - s;
            const key = pass === 0 ? 'ArrowRight' : 'ArrowLeft';
            const t0 = await perfNow(p);
            await p.keyboard.press(key);
            await p.waitForFunction(n => {
              const el = document.querySelector('.prbar .num');
              return el && el.textContent.includes('Slide ' + n + ' ');
            }, { timeout: 10000 }, wantNum);
            await nextPaint(p);
            slideTimes.push((await perfNow(p)) - t0);
          }
        }
        await p.keyboard.press('Escape');
        await p.waitForFunction(() => !document.querySelector('.present'), { timeout: 10000 });
        out.planner.presentSlideMs = stats(slideTimes);
      }

      // 8. Find anything: keystroke to results
      if (want('find')) {
        await p.evaluate(() => { location.hash = '#/home'; });
        await p.waitForSelector('[data-home="say"]', { timeout: 30000 });
        await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control');
        await p.waitForSelector('dialog.cmd[open] input', { timeout: 15000 });
        await new Promise(r => setTimeout(r, 400)); // let async find rows load once
        const keyTimes = [];
        const queries = ['Grade 9', 'Term task', 'Sonnets', 'Settings'];
        for (const q of queries) {
          await p.$eval('dialog.cmd[open] input', e => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
          await nextPaint(p);
          let typed = '';
          for (const ch of q) {
            typed += ch;
            const dt = await p.evaluate(val => new Promise(res => {
              const inp = document.querySelector('dialog.cmd[open] input');
              const t0 = performance.now();
              inp.value = val;
              inp.dispatchEvent(new Event('input', { bubbles: true }));
              requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t0)));
            }), typed);
            keyTimes.push(dt);
          }
        }
        await p.keyboard.press('Escape');
        await p.waitForFunction(() => !document.querySelector('dialog.cmd[open]'), { timeout: 10000 });
        out.findKeystrokeMs = stats(keyTimes);
      }

      // 9. Idle cost: 30 seconds on Home and 30 seconds on Marking
      if (want('idle')) {
        async function measureIdle(hash, waitSel) {
          await p.evaluate(h => { location.hash = h; }, hash);
          await p.waitForSelector(waitSel, { timeout: 60000 });
          await new Promise(r => setTimeout(r, 2000)); // settle initial timers/focus runner
          const m0 = await getPerfMetrics(cdp);
          const t0 = await perfNow(p);
          await p.evaluate(() => { window.__perf.timers = 0; window.__perf.intervals = 0; window.__perf.rafs = 0; window.__perf.counting = true; });
          await new Promise(r => setTimeout(r, 30000));
          const counts = await p.evaluate(() => {
            window.__perf.counting = false;
            return { timers: window.__perf.timers, intervals: window.__perf.intervals, rafs: window.__perf.rafs };
          });
          const m1 = await getPerfMetrics(cdp);
          const d = diffMetrics(m0, m1);
          const lts = await countLongTasksSince(p, t0);
          return { ...d, longTasks: lts, timerFires: counts.timers + counts.intervals, timeoutFires: counts.timers, intervalFires: counts.intervals, rafFires: counts.rafs };
        }
        out.idle = {
          home30s: await measureIdle('#/home', '[data-home="say"]'),
          mark30s: m5Id ? await measureIdle('#/mark/' + encodeURIComponent(m5Id), '.mk-paper canvas') : null,
        };
      }

      await p.close();
    } finally {
      await warmBrowser.close();
      for (let i = 0; i < 5; i++) { try { fs.rmSync(warmDir, { recursive: true, force: true }); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
    }
  } finally {
    await browser.close();
  }
  return out;
}

// ---------------- reporting & ceilings ----------------
// Pass/fail regression ceilings (--check): deterministic size ceilings catch bundle regressions immediately,
// while runtime ceilings allow ~2.5-3x headroom for a slow or shared machine without masking real regressions.
const BUDGETS = require('../budgets.json');
const CEILINGS = {
  'static.firstLoadGz': { label: 'First-load JS (gzip)', unit: 'B', ceiling: BUDGETS.firstLoad },
  'static.allHeadCssGz': { label: 'Head CSS (gzip)', unit: 'B', ceiling: 22000 },
  'static.firstLoadChunks': { label: 'First-load JS chunks', unit: 'chunks', ceiling: 16 },
  '1x.coldHome.ms.median': { label: 'Cold open -> Home (1x)', unit: 'ms', ceiling: 800 },
  '1x.warmHome.ms.median': { label: 'Warm open -> Home (1x)', unit: 'ms', ceiling: 500 },
  '1x.routes.classToGrades.ms.median': { label: 'Route: Class -> Gradebook (1x)', unit: 'ms', ceiling: 180 },
  '1x.routes.classToMark.ms.median': { label: 'Route: Class -> Marking (1x)', unit: 'ms', ceiling: 250 },
  '1x.marking.firstPageMs.median': { label: 'Mark: First page drawn (1x)', unit: 'ms', ceiling: 300 },
  '1x.marking.nextStudentMs.median': { label: 'Mark: Next student (1x)', unit: 'ms', ceiling: 150 },
  '1x.marking.penInkMs.median': { label: 'Mark: Pen to ink (1x)', unit: 'ms', ceiling: 25 },
  '1x.marking.penWorkMs.median': { label: 'Mark: Pen work/move (1x)', unit: 'ms', ceiling: 5 },
  '1x.marking.scoreTapMs.median': { label: 'Mark: Score tap (1x)', unit: 'ms', ceiling: 50 },
  '1x.marking.paperZoom.frameMs.p95': { label: 'Mark: 5-pg zoom p95 frame (1x)', unit: 'ms', ceiling: 33.4 },
  '1x.marking.memory.growthMB': { label: 'Mark: 30-student 2nd-pass heap growth (1x)', unit: 'MB', ceiling: 2 },
  '1x.gradebook.drawMs.median': { label: 'Gradebook 30x40 draw (1x)', unit: 'ms', ceiling: 180 },
  '1x.gradebook.typeScoreMs.median': { label: 'Gradebook 30x40 type score (1x)', unit: 'ms', ceiling: 120 },
  '1x.planner.monthDraw.ms.median': { label: 'Planner: Month draw (1x)', unit: 'ms', ceiling: 80 },
  '1x.findKeystrokeMs.median': { label: 'Find anything: Keystroke (1x)', unit: 'ms', ceiling: 50 },
  '1x.idle.home30s.taskMs': { label: 'Idle 30s Home task time (1x)', unit: 'ms', ceiling: 150 },
  '1x.idle.home30s.longTasks': { label: 'Idle 30s Home long tasks (1x)', unit: 'LT', ceiling: 0 },
};

function getByPath(obj, p) {
  return p.split('.').reduce((a, k) => (a && a[k] !== undefined ? a[k] : undefined), obj);
}

function printReport(data, elapsedSec) {
  const lines = [];
  lines.push(`Grading Studio (next/) Performance Benchmark (${elapsedSec.toFixed(0)} s)`);
  lines.push('');
  if (data.static) {
    const s = data.static;
    lines.push('=== Static Build & Bytes ===');
    lines.push(`  First-load JS (gzip):     ${s.firstLoadGz.toLocaleString()} B (${s.firstLoadRaw.toLocaleString()} B raw, ${s.firstLoadChunks} chunks)`);
    lines.push(`  index.html (gzip):        ${s.indexHtmlGz.toLocaleString()} B`);
    lines.push(`  Head CSS (gzip):          ${s.allHeadCssGz.toLocaleString()} B (${s.headCssCount} files; budget tokens+parts: ${s.budgetCssGz.toLocaleString()} B)`);
    lines.push(`  Parts (gzip):             ${s.partsGz.toLocaleString()} B`);
    lines.push(`  Total app+maxLang (gzip): ${s.totalGz.toLocaleString()} B`);
    lines.push('  Routes (gzip, excl. firstLoad):');
    for (const [name, info] of Object.entries(s.routesGz).sort((a, b) => b[1].gz - a[1].gz)) {
      lines.push(`    ${name.padEnd(20)} ${String(info.gz).padStart(7)} B (${info.chunks} chunks)`);
    }
    lines.push('');
  }

  const row = (label, a, b) => `  ${label.padEnd(36)} | ${(a || '-').padEnd(36)} | ${b || '-'}`;
  const r1 = data['1x'] || {}, r6 = data['6x'] || {};
  lines.push('=== Runtime Metrics (1x vs 6x CPU Throttle) ===');
  lines.push(row('Metric', '1x (unthrottled)', '6x (phone throttle)'));
  lines.push('  ' + '-'.repeat(36) + '-+-' + '-'.repeat(36) + '-+-' + '-'.repeat(36));

  const add = (label, fn) => {
    const a = Object.keys(r1).length ? fn(r1) : '-';
    const b = Object.keys(r6).length ? fn(r6) : '-';
    if (a !== '-' || b !== '-') lines.push(row(label, a, b));
  };

  add('Cold open -> Home', r => r.coldHome ? fmtStat(r.coldHome.ms) : '-');
  add('  Cold page reqs / KB', r => r.coldHome ? `${r.coldHome.pageReqs} reqs, ${(r.coldHome.pageBytes / 1024).toFixed(1)} KB` : '-');
  add('  Cold total srv reqs (incl SW)', r => r.coldHome ? `${r.coldHome.srvReqs} reqs, ${(r.coldHome.srvBytes / 1024).toFixed(1)} KB` : '-');
  add('  Cold task / layouts / recalcs', r => r.coldHome ? `${r.coldHome.taskMs.median}ms / ${r.coldHome.layouts.median}L / ${r.coldHome.recalcs.median}S / ${r.coldHome.longTasks.median}LT` : '-');
  add('  Cold DOM nodes / heap', r => r.coldHome ? `${r.coldHome.nodes.median} nodes, ${r.coldHome.heapMB.median} MB` : '-');
  add('Warm open -> Home', r => r.warmHome ? fmtStat(r.warmHome.ms) : '-');
  add('  Warm task / netReqs / LT', r => r.warmHome ? `${r.warmHome.taskMs.median}ms / ${r.warmHome.netReqs} net / ${r.warmHome.longTasks.median}LT` : '-');

  add('Route: Home -> Class', r => r.routes?.homeToClass ? fmtStat(r.routes.homeToClass.ms) : '-');
  add('Route: Class -> Gradebook', r => r.routes?.classToGrades ? fmtStat(r.routes.classToGrades.ms) : '-');
  add('Route: Class -> Marking', r => r.routes?.classToMark ? fmtStat(r.routes.classToMark.ms) : '-');
  add('Route: Mark -> Grades tab', r => r.routes?.markToGradesTab ? fmtStat(r.routes.markToGradesTab.ms) : '-');
  add('Route: Mark tab -> Back', r => r.routes?.markTabBack ? fmtStat(r.routes.markTabBack.ms) : '-');
  add('Route: Open Lesson', r => r.routes?.openLesson ? fmtStat(r.routes.openLesson.ms) : '-');
  add('Route: Start Present', r => r.routes?.startPresent ? fmtStat(r.routes.startPresent.ms) : '-');

  add('Mark: First page drawn', r => r.marking?.firstPageMs ? fmtStat(r.marking.firstPageMs) : '-');
  add('Mark: Next student', r => r.marking?.nextStudentMs ? fmtStat(r.marking.nextStudentMs) : '-');
  add('Mark: Pen -> ink', r => r.marking?.penInkMs ? `${fmtStat(r.marking.penInkMs)} (${r.marking.penSameFramePct}% 1f)` : '-');
  add('Mark: Pen work/move', r => r.marking?.penWorkMs ? fmtStat(r.marking.penWorkMs) : '-');
  add('Mark: Score tap -> shown', r => r.marking?.scoreTapMs ? fmtStat(r.marking.scoreTapMs) : '-');
  add('Mark: 5-pg scroll (p95/drop/LT)', r => r.marking?.paperScroll ? `med ${r.marking.paperScroll.frameMs.median}ms, p95 ${r.marking.paperScroll.frameMs.p95}ms, ${r.marking.paperScroll.dropped}d, ${r.marking.paperScroll.longTasks}LT` : '-');
  add('Mark: 5-pg zoom (p95/drop/LT)', r => r.marking?.paperZoom ? `med ${r.marking.paperZoom.frameMs.median}ms, p95 ${r.marking.paperZoom.frameMs.p95}ms, ${r.marking.paperZoom.dropped}d, ${r.marking.paperZoom.longTasks}LT` : '-');
  add('Mark: Open 30-student ZIP', r => r.open30 ? fmtStat(r.open30.ms) : '-');
  add('Mark: Mem 30x2 (p1 -> p2)', r => r.marking?.memory ? `${r.marking.memory.pass1MB} -> ${r.marking.memory.pass2MB} MB (${r.marking.memory.growthMB >= 0 ? '+' : ''}${r.marking.memory.growthMB} MB)` : '-');

  add('Gradebook 30x40: Draw', r => r.gradebook?.drawMs ? fmtStat(r.gradebook.drawMs) : '-');
  add('  GB nodes / layouts', r => r.gradebook ? `${r.gradebook.nodes.median} nodes / ${r.gradebook.layouts.median}L` : '-');
  add('Gradebook 30x40: Type score', r => r.gradebook?.typeScoreMs ? fmtStat(r.gradebook.typeScoreMs) : '-');
  add('Gradebook 30x40: Scroll', r => r.gradebook?.scroll ? `med ${r.gradebook.scroll.frameMs.median}ms, p95 ${r.gradebook.scroll.frameMs.p95}ms, ${r.gradebook.scroll.dropped}d, ${r.gradebook.scroll.longTasks}LT` : '-');

  add('Planner: Week calendar draw', r => r.planner?.weekDraw ? fmtStat(r.planner.weekDraw.ms) : '-');
  add('Planner: Month calendar draw', r => r.planner?.monthDraw ? fmtStat(r.planner.monthDraw.ms) : '-');
  add('Planner: Lesson editor open', r => r.planner?.lessonEditor ? fmtStat(r.planner.lessonEditor.ms) : '-');
  add('Planner: Present slide -> slide', r => r.planner?.presentSlideMs ? fmtStat(r.planner.presentSlideMs) : '-');

  add('Find anything: Keystroke', r => r.findKeystrokeMs ? fmtStat(r.findKeystrokeMs) : '-');

  add('Idle 30s Home (task/timers/LT)', r => r.idle?.home30s ? `${r.idle.home30s.taskMs}ms task, ${r.idle.home30s.timerFires} timers, ${r.idle.home30s.longTasks}LT` : '-');
  add('Idle 30s Mark (task/timers/LT)', r => r.idle?.mark30s ? `${r.idle.mark30s.taskMs}ms task, ${r.idle.mark30s.timerFires} timers, ${r.idle.mark30s.longTasks}LT` : '-');

  return lines.join('\n');
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  const t00 = Date.now();
  const data = { at: new Date().toISOString(), static: null };
  const want = g => !opts.only || opts.only.has(g);

  if (want('static')) data.static = measureStatic();

  const needBrowser = !opts.only || [...opts.only].some(g => g !== 'static');
  if (needBrowser) {
    const { launch } = require('../../test/helpers/chrome.js');
    const { makePaper, zipOf } = require('../../test/helpers/fixtures.js');
    if (opts.wait) await waitForClearMachine();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-bench-zips-'));
    const srv = await serveRoot();
    try {
      const seed = buildSeed();
      // Generate synthetic PDFs once
      const f5 = {};
      f5[NAMES30[0] + '/Essay5.pdf'] = await makePaper({ title: NAMES30[0] + ' long essay', pages: 5 });
      for (let i = 1; i < 6; i++) f5[NAMES30[i] + '/Essay.pdf'] = await makePaper({ title: NAMES30[i] + ' essay', pages: 2 });
      const zip5Path = path.join(tmpDir, 'Multi-page essay.zip');
      fs.writeFileSync(zip5Path, zipOf(f5));

      const f30 = {};
      for (let i = 0; i < 30; i++) f30[NAMES30[i] + '/Essay.pdf'] = await makePaper({ title: NAMES30[i] + ' essay', pages: 2 });
      const zip30Path = path.join(tmpDir, 'Class essay 30.zip');
      fs.writeFileSync(zip30Path, zipOf(f30));

      for (const sp of opts.speeds) {
        console.log(`Running benchmark at ${sp}x CPU...`);
        data[sp + 'x'] = await runSpeed(sp, opts, srv, seed, zip5Path, zip30Path, launch);
      }
    } finally {
      await srv.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const report = printReport(data, (Date.now() - t00) / 1000);
  console.log('\n' + report + '\n');
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, JSON.stringify(data, null, 2) + '\n');
  console.log('Saved JSON to ' + opts.out);

  if (opts.check) {
    let failed = false, checked = 0;
    const flat = { static: data.static, firstLoadGz: data.static?.firstLoadGz, '1x': data['1x'], '6x': data['6x'] };
    console.log('\n=== Ceilings (--check) ===');
    for (const [k, c] of Object.entries(CEILINGS)) {
      const v = getByPath(flat, k);
      checked++;
      if (v === undefined || v === null || Number.isNaN(v)) {
        failed = true;
        console.log(`  FAIL ${c.label.padEnd(44)} MISSING <= ${c.ceiling} ${c.unit}`);
        continue;
      }
      const ok = v <= c.ceiling;
      if (!ok) failed = true;
      console.log(`  ${ok ? 'PASS' : 'FAIL'} ${c.label.padEnd(44)} ${v} ${c.unit} <= ${c.ceiling} ${c.unit}`);
    }
    console.log(`\nCeilings checked: ${checked}, status: ${failed ? 'FAIL' : 'PASS'}`);
    if (failed) process.exit(1);
  }
})().catch(e => { console.error(e); process.exit(1); });
