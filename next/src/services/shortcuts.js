// Every keyboard shortcut in one list. A screen registers its own; the shortcut list in Help is made from the same list, so it
// can never fall behind. keys: 'mod+k' (Ctrl, or Cmd on a Mac), 'shift+?', 'j', 'arrowright'… label: the key of a line in en.json.
// group: the key of the heading it is listed under. A shortcut is not run while typing in a box unless inInputs is set, nor while
// a dialog is open unless inDialogs is set.
const all = new Map(), told = new Set();
export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
export function register(s) {
  if (!s.id || !s.keys || !s.label || !s.run) throw new Error('A shortcut needs id, keys, label and run');
  all.set(s.id, { group: 'keys.group_general', ...s, keys: [].concat(s.keys).map(norm) });
  told.forEach(f => f()); return () => { all.delete(s.id); told.forEach(f => f()); };
}
// Every shortcut as registered, for the command bar (app/help/find.js lists the ones that can run now).
export const shortcuts = () => [...all.values()];
export function onShortcutsChange(f) { told.add(f); return () => told.delete(f); }
// a combo is split at each +, so the + key itself ('mod++') is the last piece left empty
const split = k => { const p = String(k).toLowerCase().split('+'); if (p.length > 1 && p[p.length - 1] === '') { p.splice(-2, 2, '+'); } return p; };
function norm(k) { const p = split(k), key = p.pop(); return [...['mod', 'ctrl', 'alt', 'shift'].filter(m => p.includes(m)), key].join('+'); }
// Shift is in the key itself for a plain character ('?' is Shift and /), so it is left out there; with Ctrl or Cmd held it is kept
// for a letter or a digit ('mod+shift+z', 'mod+shift+7', read off the key's place since Shift 7 types '&').
export function comboOf(e) {
  let k = e.key.toLowerCase();
  const mods = []; if (e.metaKey || (e.ctrlKey && !isMac())) mods.push('mod'); else if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  const dg = /^Digit(\d)$/.exec(e.code), held = mods[0] && k.length < 2 && (dg || /[a-z]/.test(k));
  if (e.shiftKey && (held || k.length > 1)) { if (held && dg) k = dg[1]; mods.push('shift'); }
  return [...mods, k].join('+');
}
// A box she types in keeps its keys; a slider, tick box, radio or button has no typing of its own, so shortcuts work there.
const typing = el => el && (el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(range|checkbox|radio|button|submit|reset|color|file|image)$/i.test(el.type || '')));
// A dialog, a sheet or the welcome is open: the page behind is out of reach, so are its shortcuts. Only those marked inDialogs
// still work: the command bar, and Undo and Redo (a sheet she works in, such as Report comments, has its own steps). Escape is the
// dialog's own.
// Google's chooser is up (whole/pick.js, whose own open dialog this is): none of them, since what they open would wait behind it.
const choosing = () => { try { return !!document.querySelector('dialog[data-choosing]'); } catch { return false; } };
const modal = () => { try { return !!document.querySelector('dialog[open], [data-welcome]'); } catch { return false; } };
export function handle(e) {
  if (e.defaultPrevented || e.isComposing || choosing()) return false;
  const c = comboOf(e);
  for (const s of all.values()) {
    if (!s.keys.includes(c)) continue;
    if (typing(e.target) && !s.inInputs) continue;
    if (!s.inDialogs && modal()) continue;
    if (s.when && !s.when()) continue;
    e.preventDefault(); s.run(e); return true;
  }
  return false;
}
let on = false;
export function start() { if (!on) { on = true; window.addEventListener('keydown', handle); } }
// The list for Help: [{ group, items: [{ id, label, keys: [['Ctrl','K']] }] }], keys as the pieces to draw, already for this computer.
const NAMES = { mod: () => (isMac() ? '⌘' : 'Ctrl'), ctrl: () => 'Ctrl', alt: () => (isMac() ? '⌥' : 'Alt'), shift: () => '⇧', arrowright: () => '→', arrowleft: () => '←', arrowup: () => '↑', arrowdown: () => '↓', escape: () => 'Esc', enter: () => '↵', ' ': () => '␣' };   // not-words
export const pieces = combo => split(combo).map(p => (NAMES[p] ? NAMES[p]() : p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)));
export function list() {
  const g = new Map();
  for (const s of all.values()) { if (s.hidden) continue; if (!g.has(s.group)) g.set(s.group, []); g.get(s.group).push({ id: s.id, label: s.label, keys: s.keys.map(pieces) }); }
  return [...g].map(([group, items]) => ({ group, items }));
}
