// next/build.js packs each language area as one text, a line to a line, in sorted English key order: an empty line is not translated,
// a count's two forms are split by ¦ (one alone when they are the same), and ¶ is a line's own new line. Keep missing entries absent so the caller can fall
// back to English, including when it is preparing a quiz in a different language.
export function unpackArea(english, text, locale) {
  const translated = {}, values = text.split('\n');
  Object.keys(english).sort().forEach((key, i) => {
    if (!values[i]) return;
    const [one, other = one] = values[i].replace(/¶/g, '\n').split('¦');
    translated[key] = typeof english[key] === 'object' ? { one, other } : one;
  });
  if (locale) translated['@locale'] = locale;
  return translated;
}
