// What opened (src/intake.js openingReport and openRep): after papers open, a line says what opened, what didn't, who has nothing
// and anything odd, once for each new thing (what she has seen is kept as hashes under gs.openSeen, so no file names stay behind);
// See the list opens the whole report, each name a way to that student. The facts and their words are the current app's
// (engines/greport.js); loaded as a part of its own (router.js PARTS.report), with the engine, so it isn't part of the marking screen's own load.
import { h, Fragment } from 'preact';
import { useState, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Button, IconButton, Dialog } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { state } from '../../engines/gcore.js';
import * as R from '../../engines/greport.js';
import { prefs } from '../../students/prefs.js';
import { libs } from './paper.js';
import { blobOf } from './far.js';
import { updateReport } from './touch.js';
import { whoIs, person } from './arrive.js';
import { batchClass, rosterMatch } from '../../engines/gdraw.js';
import './lines.js';
import './setup-lines.js';
import './inout-lines.js';
import './arrive-lines.js';
import { shownName, unnamed } from './who.js';

// null when the papers have changed meanwhile (another download brought in)
async function facts() {
  const b = state().batch; if (!b) return null;
  await libs();
  for (const st of b.students) for (const f of [...st.files]) {
    if (state().batch !== b) return null;
    const raw = f.data, prevN = f.numPages;
    // a recording is tried one at a time, and let go of before the next: a class of videos doesn't fit in memory
    if (f.kind === 'media' && !f.checked) { try { f.url = URL.createObjectURL(await blobOf(f)); } catch (e) { console.error(e); continue; } }
    await R.checkFile(f);
    if (f.url) { URL.revokeObjectURL(f.url); delete f.url; }
    if (f.data !== raw) f.numPages = prevN;
  }
  return state().batch === b ? names(inZip(R.openingFacts())) : null;
}
// Each student by the name the list has for them, and the papers that match nobody on the roster on their own (x.who), not among what
// looks odd: they need a name, which can be given from here.
function names(x) {
  const b = state().batch, c = batchClass(), need = unnamed();
  for (const o of [...x.cant, ...x.nothing, ...x.odd]) o.name = shownName(b.students[o.i], o.i);
  x.who = need.map(i => ({ i, name: shownName(b.students[i], i) }));
  // the engine says it first of all it has to say about a student
  for (const i of need) { const at = x.odd.findIndex(o => o.i === i); if (at >= 0) x.odd.splice(at, 1); }
  x.on = need.length && c ? { cls: c.name, n: x.nStu - need.length } : null;
  return x;
}
// With papers to name, the line says who is matched, how many need a name and who has nothing; else what opened, as before.
const head = x => (!x.on ? R.repHead(x) : [x.on.n > 0 && t('arrive.matched', x.on), t('setup.op_need', { n: x.who.length }),
  x.nothing.length > 0 && (x.nothing.length <= 3 ? t('arrive.none_from', { names: x.nothing.map(o => o.name).join(', ') }) : t('setup.op_nothing', { n: x.nothing.length })) + '.',
  x.cant.length + (x.zip ? x.zip.n : 0) > 0 && t('setup.op_cant', { n: x.cant.length + (x.zip ? x.zip.n : 0) }) + '.', x.odd.length > 0 && t('setup.op_odd', { n: x.odd.length }) + '.'].filter(Boolean).join(' '));
// A student whose paper is in a ZIP this browser couldn't open has turned something in, so they are listed with the ZIP (x.maybe) and
// not under Nothing turned in. The ZIP's name or its list of files says who; when neither does, it could be any of them.
function inZip(x) {
  const b = state().batch; if (!x.zip || !x.nothing.length) return x;
  const c = batchClass(), names = c ? c.names : [], people = names.map(n => person(n, c.info && c.info[n])), on = names.length ? rosterMatch(names) : new Map(), whose = new Set();
  for (const p of x.zip.in || []) for (const s of p.split('/')) { const m = whoIs(s, people); if (m.sure) whose.add(on.get(names[m.i])); }
  x.maybe = x.nothing.filter(o => !whose.size || whose.has(b.students[o.i]));
  x.nothing = x.nothing.filter(o => !x.maybe.includes(o));
  const not = new Set(x.maybe.map(o => 'none|' + b.students[o.i].key)); x.keys = x.keys.filter(k => !not.has(k));
  return x;
}
const keysOf = x => x.keys.concat(x.zip ? ['zip'] : []).map(R.hash);
function sawAll(id, keys) { const all = prefs.get('gs.openSeen', {}) || {}; all[id] = [...new Set((all[id] || []).concat(keys))]; prefs.set('gs.openSeen', all); }

// The line under the top bar after papers open; nothing when there's nothing new.
// With every file opened it goes by itself after a few seconds; a file that didn't open keeps it there until she closes it, and so does a paper that needs a name.
const STAYS = 8000;
// onName(i): who the first of them is from, then the next (mark/stranger.jsx nameThem).
export function OpenedBar({ onList, onName, folded }) {
  const [x, setX] = useState(null), [slot, setSlot] = useState(null), bar = useRef(null);
  useEffect(() => { const b = state().batch; let live = true;
    facts().then(f => {
      if (!f || !live || state().batch !== b) return;
      const seen = (prefs.get('gs.openSeen', {}) || {})[b.id] || [];
      if (keysOf(f).some(k => !seen.includes(k))) updateReport(() => {
        if (live && state().batch === b) setX(f);
      });
    }, e => console.error(e));
    return () => { live = false; }; }, []);
  // When a separate row leaves too little paper or scoring room, put the same
  // report below the student's name so More stays put. A folded panel must never hide it.
  useLayoutEffect(() => {
    if (!x || folded) { setSlot(null); return; }
    const el = bar.current, screen = el.closest('.markscreen');
    const paper = screen.querySelector('.mk-paper'), score = screen.querySelector('.mk-sbody');
    if (!paper || !score) return;
    const width = paper.clientWidth, height = paper.clientHeight, scoring = score.clientHeight;
    const fit = () => {
      if (slot) {
        // Measure again in the normal position after a fold. The same words can
        // take several more lines inside a narrow panel than across the window.
        if (paper.clientWidth !== width || paper.clientHeight !== height || score.clientHeight !== scoring) setSlot(null);
      } else if (getComputedStyle(el).position === 'static' && (paper.clientHeight < 215 || score.clientHeight < 165)) {
        setSlot(score.querySelector('.mk-report-slot'));
      }
    };
    if (!window.ResizeObserver) {
      addEventListener('resize', fit);
      fit();
      return () => removeEventListener('resize', fit);
    }
    const observer = new ResizeObserver(fit);
    observer.observe(paper); observer.observe(score); observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, [x, folded, slot]);
  useEffect(() => {
    if (!x || x.cant.length || x.zip || x.on) return;
    const wait = setInterval(() => { if (!document.hidden && !bar.current?.matches(':hover,:focus-within')) saw(false); }, STAYS);
    return () => clearInterval(wait);
  }, [x]);
  if (!x) return null;
  function saw(list) { updateReport(() => {
    if (!bar.current) return;
    sawAll(state().batch.id, keysOf(x)); setX(null);
    if (list) list();
  }); }
  const report = <div ref={bar} class="mk-opened" role="status"><span class="grow">{head(x)}</span>
    {x.on && <Button size="sm" variant="primary" onClick={() => saw(() => onName(unnamed()[0]))} data-repname>{t('setup.op_name')}</Button>}
    <Button size="sm" onClick={() => saw(onList)} data-rep>{t('setup.op_list')}</Button>
    <IconButton icon="x" label={t('setup.op_close')} onClick={() => saw()} data-repx /></div>;
  return slot && !folded ? createPortal(report, slot) : report;
}

// The whole report.
export function OpenedList({ onClose, onGo, onName }) {
  const [x, setX] = useState(null);
  useEffect(() => { let live = true; facts().then(f => { if (live && f) { setX(f); sawAll(state().batch.id, keysOf(f)); } }, e => console.error(e)); return () => { live = false; }; }, []);
  const go = o => <button type="button" class="link" data-repgo={o.i} onClick={() => { onClose(); onGo(o.i); }} data-raw>{o.name}</button>;
  const good = x && !x.cant.length && !x.zip && !x.nothing.length && !x.odd.length && !x.on;
  const whys = x ? [...new Set(x.cant.map(o => o.why))] : [];
  return <Dialog open title={t('mark.op_title')} onClose={onClose} actions={<Button variant="primary" onClick={onClose}>{t('setup.ok')}</Button>}>
    {!x ? <p class="mute" aria-busy="true">{t('setup.op_checking')}</p> : <div class="mk-oplist" id="openRepBox">
      <p class={'xchk' + (good ? ' ok' : '')}>{good ? (x.total ? t('setup.op_all', { files: t('setup.op_files', { n: x.total }), students: t('setup.op_students', { n: x.nStu }) }) : t('setup.op_none')) : head(x) + ' ' + t('setup.op_click')}</p>
      {x.on && <details open data-group="who"><summary>{t('mark.nd_h', { n: x.who.length })}</summary><ul>{x.who.map(o => <li>{go(o)}</li>)}</ul>
        <Button size="sm" onClick={() => { onClose(); onName(unnamed()[0]); }} data-repname>{t('setup.op_name')}</Button></details>}
      {(x.cant.length > 0 || x.zip) && <details open data-group="cant"><summary>{t('setup.op_cant', { n: x.cant.length + (x.zip ? x.zip.n : 0) })}</summary>
        {x.zip && <p>{R.zipSay(x.zip)}</p>}
        {x.maybe && x.maybe.length > 0 && <div data-repmaybe><p>{t('setup.op_zip_who')}</p><ul>{x.maybe.map(o => <li>{go(o)}</li>)}</ul></div>}
        {whys.map(w => { const of = x.cant.filter(o => o.why === w); return <><p>{w} {of[0].next}</p><ul>{of.map(o => <li>{go(o)} {o.shown && <span class="mute" data-raw>{o.shown}</span>}</li>)}</ul></>; })}</details>}
      {x.nothing.length > 0 && <details open data-group="nothing"><summary>{t('setup.op_nothing', { n: x.nothing.length })}</summary><ul>{x.nothing.map(o => <li>{go(o)}</li>)}</ul><p class="mute" data-oplater>{t('inout.op_later', { bring: t('mark.bf_menu').replace(/…$/, ''), setup: t('mark.setup'), add: '+ ' + t('setup.f_add_menu') })}</p></details>}
      {x.odd.length > 0 && <details open data-group="odd"><summary>{t('setup.op_odd', { n: x.odd.length })}</summary><ul>{x.odd.map(o => <li>{go(o)} {o.note}</li>)}</ul></details>}
    </div>}
  </Dialog>;
}
