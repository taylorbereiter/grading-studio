// next/build.js packs each language area as one text, a line to a line, in sorted English key order: an empty line is not translated,
// a count's two forms are split by ¦ (one alone when they are the same), ¶ is a line's own new line, and what follows the last line is
// the language's locale (core only). Keep missing entries absent so the caller can fall back to English, including when it is
// preparing a quiz in a different language.
export function unpackArea(english, text) {
  const translated = {}, values = text.split('\n'), keys = Object.keys(english).sort();
  keys.forEach((key, i) => {
    if (!values[i]) return;
    const [one, other = one] = values[i].replace(/¶/g, '\n').split('¦');
    translated[key] = typeof english[key] === 'object' ? { one, other } : one;
  });
  if (values[keys.length]) translated['@locale'] = values[keys.length];
  return translated;
}
