// Route stylesheets loaded on demand in parallel with the screen/part that needs them (build-derived in next/build.js).
// - Inserted into <head> at their fixed main cascade position so rule resolution never depends on navigation order.
// - Retried once on error and never cached as loaded on failure, so a transient blip cannot leave an unstyled screen.
// - Filenames are content-hashed at build time and listed in version.json, so offline precache and updates stay in lockstep.
const { CSS_ORDER, LAZY_CSS, CSS_FILES, CHUNK_CSS, PART_CSS } = typeof __GS_CSS_MAP_JSON__ === 'string'
  ? JSON.parse(__GS_CSS_MAP_JSON__)
  : { CSS_ORDER: [], LAZY_CSS: [], CSS_FILES: {}, CHUNK_CSS: {}, PART_CSS: {} };

const loaded = new Map();

function existing(name) {
  const file = CSS_FILES[name] || (name + '.css');
  return document.head.querySelector('link[rel="stylesheet"][data-css="' + name + '"],link[rel="stylesheet"][href="dist/' + file + '"]');
}

function insert(link, name) {
  const idx = CSS_ORDER.indexOf(name);
  if (idx >= 0) {
    for (let i = idx + 1; i < CSS_ORDER.length; i++) {
      const after = existing(CSS_ORDER[i]);
      if (after) { document.head.insertBefore(link, after); return; }
    }
  }
  document.head.appendChild(link);
}

function loadOne(name, attempt = 0) {
  return new Promise((res, rej) => {
    const file = CSS_FILES[name] || (name + '.css');
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'dist/' + file;
    l.dataset.css = name;
    l.onload = () => res();
    l.onerror = () => {
      l.remove();
      if (attempt < 1) loadOne(name, attempt + 1).then(res, rej);
      else rej(new Error('Stylesheet failed: ' + name));
    };
    insert(l, name);
  });
}

export function ensureCss(names) {
  if (!names || !names.length || typeof document === 'undefined') return Promise.resolve();
  return Promise.all(names.map(name => {
    if (loaded.has(name)) return loaded.get(name);
    if (existing(name)) { const p = Promise.resolve(); loaded.set(name, p); return p; }
    const p = loadOne(name).catch(err => { loaded.delete(name); throw err; });
    loaded.set(name, p);
    return p;
  }));
}

export function wrapLoaders(PARTS, CHUNKS, ready) {
  for (const [o, map] of [[PARTS, PART_CSS], [CHUNKS, CHUNK_CSS]]) {
    for (const k in o) {
      const f = o[k], mask = map[k] || 0;
      const css = mask ? LAZY_CSS.filter((_, i) => mask & (1 << i)) : null;
      o[k] = css && css.length
        ? () => Promise.all([f(), ensureCss(css)]).then(([m]) => ready().then(() => m))
        : () => f().then(m => ready().then(() => m));
    }
  }
}
