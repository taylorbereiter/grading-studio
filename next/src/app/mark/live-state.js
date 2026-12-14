// Only what this screen has observed. Nothing is stored, and receipt of
// a Drive change is never taken as evidence of a connected device.
let info = { direct: false, at: 0 };
const listeners = new Set();
function update(direct, at) {
  if (direct === info.direct && at === info.at) return;
  info = { direct, at };
  listeners.forEach(f => f(info));
}
export const connected = direct => update(direct, info.at);
export const received = () => update(info.direct, Date.now());
export const clearStatus = () => update(false, 0);
export const status = () => info;
export function watchStatus(f) { listeners.add(f); f(info); return () => listeners.delete(f); }
