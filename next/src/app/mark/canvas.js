// CSS layout stays at the chosen zoom. Cap the display resolution, including
// both edges rounded up to whole pixels. Never use this for exported work.
export function displayScale(width, height, scale, pixels) {
  const k = Math.min(scale, 4096 / Math.max(width, height));
  if (Math.ceil(width * k) * Math.ceil(height * k) <= pixels) return k;
  const fit = Math.sqrt(pixels / (width * height));
  // With a fractional page size, multiplying a rounded quotient back can
  // land just above the integer and add a whole row or column on ceil.
  return Math.min(Math.floor(width * fit) / width, Math.floor(height * fit) / height) * (1 - Number.EPSILON);
}

export function releaseCanvas(c) { if (c && (c.width || c.height)) c.width = c.height = 0; }
