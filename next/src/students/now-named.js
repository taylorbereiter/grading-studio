// The name on the roster now for one kept with an example or a watch-list picture: itself, or the student who has it as another spelling.
export function nowNamed(c, n) {
  if (!c || !c.names || c.names.includes(n)) return n;
  const h = c.names.filter(m => ((((c.info || {})[m] || {}).other) || []).includes(n)); return h.length === 1 ? h[0] : n;
}
