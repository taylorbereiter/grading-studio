// The assignments for the command bar (src/shell.js findRows "Assignments"): each one in a class's units with a download kept for it,
// with its class and unit, read from the library. Loaded by app/help/find.js through router.js PARTS.asgRows when the bar opens.
// With whether it still has papers to mark, or was handed back, so it is found by that too.
import { library } from './index.js';
import { readKept, readLibrary, canOpen, stateOf, backOf } from './counts.js';

export async function assignmentRows() {
  const kept = await readKept().catch(e => { console.error(e); return new Map(); }), L = readLibrary(), lib = library.json(null) || {}, out = [];
  const say = m => { try { const s = m && stateOf(L, kept, m); return s ? { left: !s.fm && s.left > 0, back: !!backOf(m) } : {}; } catch (e) { console.error(e); return {}; } };
  for (const c of [...(lib.classes || []), lib.loose].filter(Boolean)) for (const u of c.units || []) for (const it of u.items || [])
    if (it.batchId) out.push({ id: String(it.batchId), name: String(it.name || ''), cls: c === lib.loose ? '' : String(c.name || ''), unit: String(u.name || ''), ...say(kept.get(String(it.batchId))) });
  return out;
}
// Every student, by class: n is the student's place on the class list, as the address of the student's page counts it.
export const studentRows = () => readLibrary().classes.flatMap(c => c.names.map((name, i) => ({ cls: String(c.name || ''), clsId: String(c.id), n: i + 1, name: String(name || '').trim() })).filter(r => r.name));
// Downloads kept in this browser that no card holds (src/shell.js findRows, "Kept in this browser"), each one that can still open.
export async function keptRows() {
  const lib = library.json(null) || {}, carded = new Set();
  for (const c of [...(lib.classes || []), lib.loose].filter(Boolean)) for (const u of c.units || []) for (const it of u.items || []) if (it.batchId) carded.add(String(it.batchId));
  const out = [];
  for (const [id, m] of await readKept()) if (m && !carded.has(String(id)) && canOpen(m)) out.push({ id: String(id), name: String(m.name || '') });
  return out;
}
