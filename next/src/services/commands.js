// The command bar's list (Ctrl/Cmd+K). Screens add their own commands and take them away when they close.
// { id, label: a translated line, group: a translated heading, icon, keys: 'mod+…' shown beside it, run, when }
// also: more words it is found by. tags: more again, for many rows at once (every unmarked assignment), so they come after the rest.
// ask: a row only offered once something is typed (every student).
// or { id, query: true, label: q => line, run: q => …, group, icon }: a row made from what is typed.
const all = new Map(), told = new Set();
export function addCommand(c) { all.set(c.id, c); told.forEach(f => f()); return () => { all.delete(c.id); told.forEach(f => f()); }; }
export function onCommandsChange(f) { told.add(f); return () => told.delete(f); }
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
// Nothing fits every word typed ("change grading scale"): how much of it a row does fit, longer words counting for more. A row that
// starts what was typed counts a little less (returned: "Return the papers"), and Chinese, Japanese and Korean go by pairs of
// characters, since a phrase there is typed without spaces.
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const pieces = words => words.flatMap(w => CJK.test(w) && w.length > 2 ? Array.from(w).slice(1).map((c, i) => w[i] + c) : [w]);
const weigh = w => Math.min(w.length, 6);
const fits = (w, hay, starts) => (starts.some(s => s.startsWith(w)) || ((w.length > 3 || CJK.test(w)) && hay.includes(w)) ? 1 : w.length > 4 && starts.some(s => s.length > 3 && w.startsWith(s)) ? 0.8 : 0);
const NEAR = 8;
const split = s => s.split(/[\s/,.-]+/);
// Every word typed must be in the label or its extra words. Labels that start with the first word come first, then rows with the
// words as typed, then rows where each starts a word, then rows with one only inside a word ("sign" in "assignment").
export function findCommands(q) {
  const q0 = q;
  const words = fold(q).split(/\s+/).filter(Boolean), out = [], parts = pieces(words), whole = parts.reduce((n, w) => n + weigh(w), 0);
  const near = []; let hit = false;
  for (const c of all.values()) {
    if (c.when && !c.when()) continue;
    // query: a command made from what is typed (Search inside lessons for "…"), offered once two letters are typed, after the rest
    if (c.query) { const q = String(q0 || '').trim(); if (q.length >= 2) out.push({ ...c, label: c.label(q), run: () => c.run(q), score: 2 }); continue; }
    if (c.ask && !words.length) continue;
    const label = typeof c.label === 'function' ? c.label() : c.label;
    let hay = fold(label + ' ' + (c.also || '')), starts = split(hay), tagged = false;
    const begins = w => starts.some(s => s.startsWith(w)), has = () => words.every(w => begins(w) || hay.includes(w));
    if (!has()) {
      if (c.tags) { hay += ' ' + fold(c.tags); starts = split(hay); tagged = has(); }
      if (!tagged) {
        const n = hit ? 0 : parts.reduce((n, w) => n + weigh(w) * fits(w, hay, starts), 0) / whole;
        if (n >= 0.4) near.push({ ...c, label, near: true, score: 2 - n });
        continue;
      }
    }
    hit = true;
    const score = !words.length ? 1 : fold(label).startsWith(words[0]) ? 0 : tagged ? 1.8 : words.length > 1 && hay.includes(words.join(' ')) ? 1 : words.every(begins) ? 1.2 : 1.5;
    out.push({ ...c, label, score });
  }
  if (!hit && near.length) {
    near.sort((a, b) => a.score - b.score);
    const best = 2 - near[0].score;
    return near.filter(c => 2 - c.score >= best * 0.6).slice(0, NEAR).concat(out);
  }
  return out.sort((a, b) => a.score - b.score || String(a.group).localeCompare(String(b.group)));
}
let opener = null;
export const setCommandOpener = f => { opener = f; };
export const openCommandBar = () => opener && opener();
// Commands too many to load with the page (every Help answer): each loader runs once, the first time the bar opens.
// again: run every time it opens (the assignments, which change as she works).
const loaders = [], every = [];
export const loadWhenOpened = (f, again) => { (again ? every : loaders).push(f); };
export function commandsOpened() { while (loaders.length) { try { loaders.shift()(); } catch (e) { console.error(e); } } every.forEach(f => { try { f(); } catch (e) { console.error(e); } }); }
