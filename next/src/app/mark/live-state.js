// Only what this screen has observed. Nothing is stored, and receipt of
// a Drive change is never taken as evidence of a connected device.
let info = { direct: false, at: 0, close: false };
const listeners = new Set();
function update(direct, at, close = info.close) {
  if (direct === info.direct && at === info.at && close === info.close) return;
  info = { direct, at, close };
  listeners.forEach(f => f(info));
}
export const connected = direct => update(direct, info.at);
export const received = () => update(info.direct, Date.now());
export const needsClose = close => update(info.direct, info.at, close);
export const clearStatus = () => update(false, 0, false);
export const status = () => info;
export function watchStatus(f) { listeners.add(f); f(info); return () => listeners.delete(f); }
