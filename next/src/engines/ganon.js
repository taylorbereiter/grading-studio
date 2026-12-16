// MADE BY next/build.js FROM the grading page's source (next/tools/lift.js). Do not edit: change the source and build again.
/* eslint-disable */
import { batch, lib, tr } from './gcore.js';

// src/app/claude.js
const rxEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// src/app/claude.js
const scrub = (text, rx) => rx ? String(text || '').replace(rx, '[name]') : String(text || '');
// src/app/claude.js
const scrubMarks = (marks, rx) => marks.map(m => m.text != null ? { ...m, text: scrub(m.text, rx) } : m);
// src/app/library.js
const classById = id => lib.classes.find(c => c.id === id);
// src/app/screens.js
const LETTER_PLAIN = { ø: 'o', đ: 'd', ð: 'd', ł: 'l', ħ: 'h', ı: 'i', ŧ: 't', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th' };
// src/app/screens.js
const nameFold = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[øđðłħıŧæœßþ]/g, c => LETTER_PLAIN[c]);
// src/app/screens.js
const nameWords = s => (nameFold(s).match(/[a-z0-9]+|[^\x00-\x7f\s,.()_-]+/g) || []);
// src/app/screens.js
function rosterMatch(names) {
  const used = new Set(), map = new Map(), left = () => [...new Set(names)].filter(n => !map.has(n));
  const studs = batch.students.map(st => ({ st, w: new Set(nameWords(st.key)) }));
  const give = (n, x) => { used.add(x.st); map.set(n, x.st); };
  // a spelling she linked, or the student's ID in the folder name, is a sure match, even over an empty roster spot of the same name
  const c = classOfNames(names);
  if (c && c.info) for (const x of studs) { if (used.has(x.st) || (x.st.gap && !x.st.files.length)) continue; const h = infoHits(c, x.st.key).filter(n => !map.has(n)); if (h.length === 1) give(h[0], x); }
  for (const n of left()) { const x = studs.find(x => !used.has(x.st) && x.st.key === n); if (x) give(n, x); }
  for (const n of left()) {
    const w = new Set(nameWords(n)), hits = studs.filter(x => !used.has(x.st) && x.w.size === w.size && [...w].every(t => x.w.has(t)));
    if (w.size && hits.length === 1) give(n, hits[0]);
  }
  // Canvas names a student's files by their name with the words run together, family name first ("doejane"): one word that is the roster name's words joined.
  for (const n of left()) {
    const w = nameWords(n); if (w.length < 2 || w.length > 5) continue;
    const forms = new Set([w.join(''), w.slice(1).concat(w[0]).join(''), [w[w.length - 1]].concat(w.slice(0, -1)).join('')]);
    const hits = studs.filter(x => !used.has(x.st) && x.w.size === 1 && forms.has([...x.w][0]));
    if (hits.length === 1) give(n, hits[0]);
  }
  const fits = (w, x) => w.every(t => x.w.has(t)) || (x.w.size >= 2 && [...x.w].every(t => w.includes(t)));
  const rest = left().map(n => ({ n, w: nameWords(n) })).filter(r => r.w.length);
  for (const { n, w } of rest) {
    const hits = studs.filter(x => !used.has(x.st) && fits(w, x));
    if (hits.length === 1 && rest.filter(r => fits(r.w, hits[0])).length === 1) give(n, hits[0]);
  }
  return map;
}
// src/app/screens.js
function batchClass() { const id = batch && (batch.classId != null ? batch.classId : batch.assignment && batch.assignment.classId); return id ? classById(id) : null; }
// src/app/anon.js
const anonOn = () => !!(batch && batch.anon && batch.anon.on);
// src/app/anon.js
function anonOrder() {
  const A = batch.anon || (batch.anon = { on: false, order: [] }), keys = batch.students.map(st => st.key), have = new Set(keys);
  A.order = A.order.filter(k => have.has(k));
  for (const k of keys) if (!A.order.includes(k)) A.order.splice(Math.floor(Math.random() * (A.order.length + 1)), 0, k);
  const at = new Map(keys.map((k, i) => [k, i]));
  return A.order.map(k => at.get(k));
}
// src/app/anon.js
const anonPos = i => anonOrder().indexOf(i);
// src/app/anon.js
const shownName = (st, i) => anonOn() ? tr('Paper ' + (anonPos(i) + 1)) : st.key;
// src/app/anon.js
const anonRx = st => coverRx(st);
// src/app/word.js
const WORD_RX = /\.(docx|docm|dotx|dotm)$/i;
// src/app/bringin.js
const SORT_STOP = new Set(['pdf', 'docx', 'docm', 'doc', 'rubric', 'final', 'draft', 'copy', 'marked', 'graded', 'feedback', 'interview', 'summative', 'formative', 'assignment', 'the', 'and', 'of', 'for', 'version', 'v', 'el', 'grade', 'resume', 'cover', 'letter', 'essay', 'paragraph', 'analysis', 'notes', 'comments', 'scan', 'img', 'image', 'page']);
// src/names.js
const NAME_PLAIN = new Set(('al am an art as at august autumn ban bay be best bill bin black brown by can case chase chin dawn day de dean do don dung da ed faith far frank gay go grace gray green grey ha hang he hope ho hung if in is it ivy jade joy june king la lane le little long love major man mark may me min my new no nice on or page pan park pat pearl pen penny price rich rose ruby sandy sang short sing small so son song star stone su sue summer sun sung tan tang ten tin to tu up us van violet von we white will win wing won wood wu ye young april').split(' '));
// src/names.js
const NAME_MOSTLY = new Set('al april august autumn chin dawn dean don dung ed faith frank grace hung ivy jade joy june min pat pearl penny rose ruby sandy sang sue summer sung tang violet wu'.split(' '));
// src/names.js
const isPlainWord = w => NAME_PLAIN.has(w) || SORT_STOP.has(w);   // and words a file's name brings along, when a loose file is taken for a student
// src/names.js
const PLAIN_OTHER = ('على عليه عليها عليهم عليك عليكم علينا عليكما إلى الى إليه اليه إليها اليها إليهم اليهم أن ان إن أنا انا أنت انت أنه انه إنه أنها انها إنها أو او هو هي هم هذا هذه ذلك تلك لي له لها لك لنا لهم بي به بها في فى فيه فيها من مني منه منها منك ما لا لم لن قد كل مع عن عنه عند ثم هل كان كانت أية اية ' +
  'این را از با در که تو ' +   // Persian
  'של על אל את לא גם כל עם מי זה זו הוא היא אני עלי אלי הם ' +   // Hebrew
  'вера надежда любовь роза слава мир лев он она они мы вы ты да нет на по за из от до но не ни то так как это ли ' +   // Cyrillic
  'και το τα να θα με σε δε για από νίκη ελπίδα ειρήνη ' +   // Greek
  '美丽 快乐 幸福 学习 老师 学生 朋友 明天 今天 昨天 世界 中国 文化 大家 大海 海洋 天气 春天 夏天 秋天 冬天 平安 希望 未来 太阳 阳光 月亮 大地 太陽 学校 先生 友達 今日 明日 ' +   // Chinese and Japanese
  '하나 나라 사랑 우리 하늘 바다 구름 가을 여름 겨울 마음 나무 노래 사람 오늘 내일 학교 친구 수정 이름 선생 ' +   // Korean
  'ใหม่ น้ำ ฟ้า นก ดี ใจ').normalize('NFKC').split(' ');   // Thai
// src/names.js
const CJK_NAME = /[\p{Script=Han}\p{Script=Hangul}]/u, NO_SPACES = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
// src/names.js
const AT_START = '(?<![\\p{L}\\p{M}\\p{N}])', AT_END = '(?![\\p{L}\\p{N}])', NOT_PART = "(?!['’](?:t|re|ve|ll|d|m)(?!\\p{L})|-\\p{L})", MID_SENTENCE = '(?<=[\\p{L}\\p{N},;:)"”\'’\\]-][ \\t]+)', ALONE = ['(?<=(?:^|[\\r\\n])[ \\t]*)', '(?=[ \\t]*(?:$|[\\r\\n]))'], LABEL = '(?<=(?:[Nn][Aa][Mm][Ee]|[Ss][Tt][Uu][Dd][Ee][Nn][Tt]|[Aa][Uu][Tt][Hh][Oo][Rr]|[Bb][Yy]|[Ff][Rr][Oo][Mm])[ \\t]*:[ \\t]*)', NAME_SEP = "[\\s,.'’_-]*", FILE_SEP = '[._-]?';
// src/names.js
const ID_RX = '[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)+|' + AT_START + '(?:[Ss]tudent\\s+(?:[Ii][Dd]|[Nn]o\\.?|[Nn]umber|#)|ID)[\\s:#.]*\\d{3,}|(?<![\\p{L}\\p{N}.,])\\p{L}{0,2}\\d{6,}(?![\\p{L}\\p{N}]|[.,]\\d)';
// src/names.js
let nameLetters = null;
// src/names.js
function letterTable() {
  if (nameLetters) return nameLetters;
  const T = nameLetters = {}, add = (k, c) => { (T[k] ||= { lo: '', up: '' })[c === c.toLowerCase() ? 'lo' : 'up'] += c; };
  for (const [a, b] of [[0x41, 0x5a], [0x61, 0x7a], [0xc0, 0x24f], [0x1e00, 0x1eff]]) for (let i = a; i <= b; i++) { const c = String.fromCodePoint(i), k = nameFold(c); if (/^[a-z]{1,2}$/.test(k)) add(k, c); }
  for (const [k, cs] of [['ae', 'äÄ'], ['oe', 'öÖøØ'], ['ue', 'üÜ'], ['aa', 'åÅ']]) for (const c of cs) add(k, c);
  return T;
}
// src/names.js
function latinRx(word, title) {
  const T = letterTable(), set = (e, first) => '[' + (title ? (first || title === 'caps' ? e.up : e.lo) : e.lo + e.up) + ']\\p{M}*';
  let out = '';
  for (let i = 0; i < word.length;) {
    const c = word[i], one = T[c] ? set(T[c], i === 0) : c, pair = T[word.slice(i, i + 2)];
    if (pair && word.length > i + 1 && T[word[i + 1]]) { out += '(?:' + one + set(T[word[i + 1]], false) + '|' + set(pair, i === 0) + ')'; i += 2; }
    else { out += one; i++; }
  }
  return out;
}
// src/names.js
const SAME_LETTERS = new Map('اأإآ يیى هھہة كک 厂⺁ 乙⺄ 刀⺈ 卜⺊ 小⺌⺍ 兀⺎ 尢⺐ 巳⺒ 幺⺓ 心⺗ 旡⺛ 日⺜ 月⺝ 母⺟ 民⺠ 牛⺧ 王⺩ 疋⺪ 目⺫ 示⺬ 竹⺮ 网⺳⺴ 羊⺶ 聿⺻ 肉⺼ 臼⺽ 虎⻁ 西⻄ 见⻅ 角⻆ 贝⻉ 车⻋ 長⻑ 镸⻒ 长⻓ 门⻔ 雨⻗ 青⻘ 韦⻙ 页⻚ 风⻛ 飞⻜ 食⻝ 飠⻟ 马⻢ 骨⻣ 鬼⻤ 鱼⻥ 鸟⻦ 卤⻧ 麦⻨ 黄⻩ 黾⻪ 斉⻫ 齐⻬ 歯⻭ 齿⻮ 竜⻯ 龙⻰ 龜⻱ 亀⻲ 龟⻳ 戶户戸 黑黒'.split(' ').flatMap(g => [...g].map(c => [c, g])));
// src/names.js
const ONE_LETTER = new Map('ำ ຳ ໜ ໝ և'.split(' ').map(c => [c.normalize('NFKC'), c]));
// src/names.js
const ONE_LETTER_RX = new RegExp([...ONE_LETTER.keys(), '.'].join('|'), 'gsu');
// src/names.js
const eitherWay = (s, each) => (s.match(ONE_LETTER_RX) || []).map(p => ONE_LETTER.has(p) ? '(?:' + each(p) + '|' + ONE_LETTER.get(p) + ')' : each(p)).join('');
// src/names.js
function spelledRx(raw, marked) {
  const lit = s => eitherWay(s, p => [...p].map(c => { const v = new Set([c, c.toLowerCase(), c.toUpperCase(), ...(SAME_LETTERS.get(c) || '')].filter(x => [...x].length === 1)); return v.size > 1 ? '[' + [...v].join('') + ']' : rxEsc(c); }).join(''));
  const nfd = raw.normalize('NFD');
  return '(?:' + [...new Set([raw.normalize('NFC'), nfd, marked ? nfd : nfd.replace(/[̀-ͯ]/g, '')])].map(lit).concat(THAI.test(raw) ? thaiRx(raw) : []).join('|') + ')';
}
// src/names.js
const THAI = /\p{Script=Thai}/u;
// src/names.js
const thaiRx = raw => (raw.normalize('NFC').match(/\P{M}\p{M}*/gu) || []).map(c => { const n = [...c].length; return n > 2 ? rxEsc([...c][0]) + '\\p{M}+[\\s\\x00]?' : n === 2 ? rxEsc(c) + '[\\s\\x00]?' : rxEsc(c); }).join('');
// src/names.js
const isLatin = raw => /^[a-z0-9]+$/.test(nameFold(raw));
// src/names.js
const shortBare = raw => { const w = nameFold(raw); return isLatin(raw) && w.length <= 3 && w !== raw.toLowerCase(); };
// src/names.js
const plainForms = raw => { const rx = new RegExp('^' + spelledRx(raw), 'u'); return PLAIN_OTHER.filter(w => rx.test(w)); };
// src/names.js
const notPlain = raw => { const f = plainForms(raw); return f.length ? '(?!(?:' + f.map(w => eitherWay(w, rxEsc)).join('|') + ')' + (NO_SPACES.test(raw) ? '' : AT_END) + ')' : ''; };
// src/names.js
const isEveryday = raw => isLatin(raw) ? isPlainWord(nameFold(raw)) || shortBare(raw) : plainForms(raw).length > 0;
// src/names.js
const anyRx = raw => isLatin(raw) ? latinRx(nameFold(raw)) : spelledRx(raw);
// src/names.js
const rawWords = name => String(name).normalize('NFKC').match(/[\p{L}\p{M}\p{N}]+/gu) || [];
// src/names.js
const wordOk = raw => { const w = nameFold(raw); return /^\d+$/.test(w) ? w.length >= 4 : [...raw].length >= 2 && !/^(the|and|of)$/.test(w); };
// src/names.js
function spellings(raw) {
  const c = [...raw.normalize('NFC')], out = [raw];
  if (c.every(x => CJK_NAME.test(x))) { if (c.length === 3 || c.length === 4) out.push(c.slice(-2).join('')); if (c.length === 4) out.push(c.slice(0, 2).join('')); }
  return out;
}
// src/names.js
const respelled = raw => /[äöüøåÄÖÜØÅ]/.test(raw) ? raw.replace(/[äÄ]/g, 'ae').replace(/[öÖøØ]/g, 'oe').replace(/[üÜ]/g, 'ue').replace(/[åÅ]/g, 'aa') : null;
// src/names.js
const bounded = (raw, src) => (NO_SPACES.test(raw) ? src : AT_START + src + (isLatin(raw) ? AT_END : ''));
// src/names.js
const alt = (len, src) => ({ len, src });
// src/names.js
function wordAlts(raw, whose) {
  const out = [], own = whose === 'own';
  for (const r of [raw, respelled(raw)].filter(Boolean)) for (const s of spellings(r)) {
    if (!wordOk(s)) continue;
    const w = nameFold(s);
    if (!isLatin(s)) {
      // Not on the student's own paper, it can't be an everyday word, and two letters have to be a word of their own: ли and литература stay for a classmate named Ли.
      const no = own ? '' : notPlain(s), end = !own && [...s].length <= 2 && !NO_SPACES.test(s) ? AT_END : '';
      out.push(alt(w.length, bounded(s, no + anyRx(s)) + end));
      if (no) out.push(alt(w.length, LABEL + AT_START + anyRx(s)));
      continue;
    }
    const plain = isPlainWord(w), bare = !own && shortBare(s);
    if (!plain && !bare) out.push(alt(w.length, bounded(s, anyRx(s))));
    else {
      const mostly = NAME_MOSTLY.has(w) || !plain, caps = AT_START + latinRx(w, 'caps') + AT_END, label = alt(w.length, LABEL + AT_START + latinRx(w) + AT_END);
      const marked = w !== s.toLowerCase() ? [alt(w.length, AT_START + spelledRx(s, true) + AT_END)] : [];   // Mỹ can't be anything but the name, but my can
      if (whose === 'sure' && !mostly) { out.push(label, ...marked); continue; }
      out.push(alt(w.length, (own || mostly ? '' : MID_SENTENCE) + AT_START + latinRx(w, true) + AT_END + NOT_PART));
      // In capitals, RUBY is the name anywhere, and WILL only on a line of its own, since a heading can say IN MY VIEW. After Name: it's the name however it's written.
      out.push(alt(w.length, mostly ? caps : ALONE[0] + caps + ALONE[1]), label, ...marked);
    }
  }
  return out;
}
// src/names.js
function runAlts(parts) {
  const out = [], use = p => wordOk(p) && !isEveryday(p);
  if (parts.length < 2) return out;
  const sep = parts.every(use) ? '' : NAME_SEP, orders = [parts, [...parts].reverse()];
  // Everyday words or single letters, all of them (Tô Mỹ, or the Tô and Mỹ of Tô Thị Mỹ): only written like a name, or "to my" would be one.
  const everyday = p => isLatin(p) ? nameFold(p).length < 2 || isPlainWord(nameFold(p)) : isEveryday(p), named = p => isLatin(p) ? '(?:' + latinRx(nameFold(p), true) + '|' + latinRx(nameFold(p), 'caps') + ')' : notPlain(p) + anyRx(p);
  if (parts.length > 2) orders.push([parts[0], parts[parts.length - 1]], [parts[parts.length - 1], parts[0]]);
  for (const o of orders) out.push(alt(o.join('').length + 1, bounded(o[0] + o[o.length - 1], o.map(o.every(everyday) ? named : anyRx).join(sep))));
  return out;
}
// src/names.js
const latinParts = parts => parts.filter(p => isLatin(p) && !/^\d+$/.test(nameFold(p)));
// src/names.js
function initialAlts(parts) {
  const out = [], L = latinParts(parts);
  for (const a of L) for (const b of L) { const fb = nameFold(b); if (a !== b && fb.length >= 3 && !NAME_PLAIN.has(nameFold(a)[0] + fb)) out.push(alt(fb.length + 1, AT_START + latinRx(nameFold(a)[0]) + FILE_SEP + latinRx(fb) + AT_END)); }
  return out;
}
// src/names.js
const altsRx = (lists, more) => {
  const src = lists.flat().sort((a, b) => b.len - a.len).map(a => a.src).filter((s, i, all) => all.indexOf(s) === i).concat(more || []);
  return src.length ? src.join('|') : '';
};
// src/names.js
let nameMemo = { sig: null };
// src/names.js
function namesNow() {
  const c = batchClass(), sig = batch.students.map(s => s.key).join('\n') + '\n\n' + (c ? c.names.join('\n') + '\n\n' + infoSig(c) : '');
  if (nameMemo.sig === sig) return nameMemo;
  const roster = new Map();
  if (c) for (const [n, s] of rosterMatch(c.names)) roster.set(s.key, [...(roster.get(s.key) || []), n]);
  const all = [...new Set(batch.students.map(s => s.key).concat(c ? c.names : []))];
  const classAlts = all.map(n => { const parts = rawWords(n); return [...parts.flatMap(p => wordAlts(p, 'class')), ...runAlts(parts)]; });
  return nameMemo = { sig, roster, all, classSrc: altsRx(classAlts), own: new Map(), file: new Map(), cls: null, sure: new Map(), found: new Map() };
}
// src/names.js
const ownNames = st => [st.key, ...(namesNow().roster.get(st.key) || [])].map(rawWords);
// src/names.js
function coverRx(st) {
  const N = namesNow(); let rx = N.own.get(st.key);
  if (!rx) N.own.set(st.key, rx = new RegExp([ID_RX, altsRx(ownNames(st).map(p => [...p.flatMap(w => wordAlts(w, 'own')), ...runAlts(p), ...initialAlts(p)])), N.classSrc].filter(Boolean).join('|'), 'gu'));
  return rx;
}
// src/people.js
const classOfNames = names => (names && lib.classes.find(k => k.names === names)) || null;   // rosterMatch and rosterPairs are handed c.names itself
// src/people.js
const infoSig = c => c && c.info ? JSON.stringify(c.info) : '';
// src/people.js
const idDigits = v => String(v || '').replace(/\D/g, '');
// src/people.js
const wordKey = s => nameWords(s).sort().join(' ');
// src/people.js
function infoHits(c, key) {
  if (!c || !c.info || !key) return [];
  const kw = wordKey(key), nums = String(key).match(/\d{4,}/g) || [];
  return c.names.filter(n => {
    const i = c.info[n]; if (!i) return false;
    if ((i.other || []).some(o => o === key || (kw && wordKey(o) === kw))) return true;
    const d = idDigits(i.id); return d.length >= 4 && nums.includes(d);
  });
}
// src/marksout.js
const one = t => String(t || '').replace(/\s*\n\s*/g, ' ').trim();
export { anonOn, anonOrder, shownName, anonRx, coverRx, namesNow, scrub, scrubMarks, batchClass, rosterMatch, WORD_RX };
export { one, AT_END, nameFold, isLatin, rawWords, ownNames, nameWords, SORT_STOP, AT_START, ID_RX, latinRx, anyRx, wordOk, bounded, alt, runAlts, latinParts, initialAlts, altsRx, FILE_SEP, classById, classOfNames, infoHits, wordAlts };
