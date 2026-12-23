// Each language's lines (made from the current app's src/lang-*.js by next/tools/lang-convert.js), loaded only for a teacher who
// chose that language: one file per area (next/lang/<code>/<area>.json), fetched in a few packs, each with the screens that use it
// (next/tools/lang-areas.js PACKS, next/build.js lines-json). English when one can't be fetched, as the current app does for that visit.
// failed: one of them couldn't be fetched this visit (Settings > Display says so, src/settings.js setLangMiss).
import { PACKS, PACK_OF } from './lang-packs.js';
import { unpackArea } from '../i18n/unpack-area.js';
import { addLines } from '../i18n/t.js';
export let failed = false;
// One area in the language c. en: its English lines, which the screen that asks for it brought.
export const area = (c, a, en) => PACKS[c + '/' + PACK_OF[a]]().then(m => unpackArea(en, m.default[a]), () => { failed = true; return {}; });
// Every area this page has lines of, in one language at once (a quiz printed in another language, app/mark/quizmaker.jsx).
export const lines = async c => (c === 'en' ? {} : Object.assign({}, ...await Promise.all(addLines.each((a, en) => area(c, a, en)))));
