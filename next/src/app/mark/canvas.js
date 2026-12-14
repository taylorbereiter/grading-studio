// CSS layout stays at the chosen zoom. Cap the display resolution, including
// both edges rounded up to whole pixels. Never use this for exported work.
export function displayScale(width, height, scale, pixels) {
  if (![width, height, scale, pixels].every(v => Number.isFinite(v) && v > 0)) return 0;
  const k = Math.min(scale, 4096 / Math.max(width, height));
  if (Math.ceil(width * k) * Math.ceil(height * k) <= pixels) return k;
  const fit = Math.sqrt(pixels / (width * height));
  // With a fractional page size, multiplying a rounded quotient back can
  // land just above the integer and add a whole row or column on ceil.
  return Math.min(Math.floor(width * fit) / width, Math.floor(height * fit) / height) * (1 - Number.EPSILON);
}

export function releaseCanvas(c) { if (c && (c.width || c.height)) c.width = c.height = 0; }

// A fold can briefly hide or collapse the element under a pointer. Never
// turn missing bounds into coordinates in a teacher's saved work.
export function pagePoint(c, e) {
  if (!c.isConnected || !c.width || !c.height) return null;
  const r = c.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return null;
  const pt = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  return pt.every(Number.isFinite) ? pt.map(x => Math.max(0, Math.min(1, x))) : null;
}

export const validBox = ([x, y, w, h]) => [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0;
