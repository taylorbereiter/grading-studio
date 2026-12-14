// Pure formatting. Only the recognition results are edited. Keep each already formatted result intact.
const marks = {
  comma: ',', 'full stop': '.', period: '.', 'question mark': '?', 'exclamation mark': '!', 'exclamation point': '!',
  colon: ':', semicolon: ';', 'new line': '\n', 'new paragraph': '\n\n',
  'open quote': '“', 'close quote': '”', 'open bracket': '(', 'close bracket': ')'
};
const command = new RegExp('\\b(literal )?(' + Object.keys(marks).join('|') + ')\\b', 'gi');
const ends = /[.!?。！？…][”’"')\]]*\s*$/u;
const begins = s => !s.trim() || ends.test(s) || /\n[ \t]*$/.test(s);
const noGap = lang => /^(zh|ja)$/.test(lang);
const gap = (a, b, lang) => {
  if (!a || !b || noGap(lang) || /\s$|[(\[“‘¿¡]$/u.test(a) || /^[\s.,)\]”’…。！？、，]/u.test(b)) return '';
  if (/^[!?:;]/.test(b)) return lang === 'fr' ? '\u00a0' : '';
  return ' ';
};

function punctuation(s, before) {
  return s.replace(command, (all, literal, word, i) => {
    const key = word.toLowerCase();
    if (literal) return word;
    if (marks[key] === '.' && !i && before.trimEnd().endsWith('.')) return '';
    const left = (before + ' ' + s.slice(0, i)).trimEnd(), right = s.slice(i + all.length).trimStart();
    if (key.startsWith('close ') && left.toLowerCase().includes(key.replace('close ', 'open '))) return marks[key];
    if (key.startsWith('open ') && right.toLowerCase().includes(key.replace('open ', 'close ')) &&
      !/\b(the|a|an|word|say)$/i.test(left)) return marks[key];
    if (key === 'period' && /\b(time|class|historical|trial|short|long|whole|entire|school|early|late|third|fourth|fifth|sixth)$/i.test(left)) return word;
    // Language lessons often talk about the punctuation itself. Leave ambiguous instructions alone.
    if (/\b(a|an|the|each|every|your|my|its|their|which|second|first|final|last|missing|use|add|needs?|insert|write|after|before|about|say|word|called|is|of|for|in|with|without|another|next|put|at|by|to|during|remove|delete|include|and|or)$/i.test(left)
      || /^(splice|splices|usage|after|before|between|instead|means|is|goes|belongs|should|marks?|rules?|here|of|in history|at the end)\b/i.test(right)
      || (!left && right && !/^(open |new )/.test(key) && !/^(close )/.test(key))
      || /[,:;.!?]$/.test(left) && !/^(open |close |new )/.test(key)) return word;
    return marks[key];
  });
}

function format(raw, before, lang) {
  const s = raw.trim();
  if (!s || !/^(en|es|de|fr|pt|zh|ja|ko)$/.test(lang)) return s;
  if (noGap(lang)) return s;
  if (lang !== 'fr' && lang !== 'es' && /^[“"‘'(\[¿¡]*\p{Lu}/u.test(s) && ends.test(s) && !/[ \t]{2}| [,.]/.test(s)) return s;
  let v = s.replace(/[ \t]+/g, ' ');
  if (lang === 'en') {
    v = punctuation(v, before).replace(/\bi\b(?!\.e\.)/g, 'I');
    // A spoken paragraph break is a stronger signal than a line break (often part of a list).
    v = v.replace(/\n\n/g, (breaks, i) => closingMark((i ? v.slice(0, i) : before).trimEnd(), '', lang) + breaks);
  }
  v = v.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+([,.!?;:)\]”])/gu, '$1')
    .replace(/([(\[“])[ \t]+/gu, '$1').replace(/([,;:!?])(?=\p{L})/gu, '$1 ')
    .replace(/(\p{Ll}{2,}\.)(?=\p{Ll})/gu, (dot, _, at, text) => {
      const next = text.slice(at + dot.length);
      return /^(?:com|org|net|edu|gov|io|co|uk|tw|pdf|docx?|html|js|txt)\b/i.test(next) || dot === 'www.' ? dot : dot + ' ';
    });
  if (lang === 'fr') v = v.replace(/([^\s])[ \t\u00a0]*([?!:;])/g, (_, c, m, i) =>
    /[?!]/.test(c) || (m === ':' && /[\d/]/.test(v[i + _.length])) ? _ : c + '\u00a0' + m);
  if (lang !== 'ko') {
    const capital = (all, p, c, at) => {
      if (/\p{Lu}/u.test(v[at + all.length] || '') || /^(?:e\.g|i\.e|mr|dr|mrs|ms|prof)$/i.test(v.slice(0, at).split(/\s/).pop())) return all;
      return p + c.toLocaleUpperCase(lang);
    };
    if (begins(before)) v = v.replace(/^([\s“"‘'(\[¿¡]*)(\p{Ll})/u, capital);
    v = v.replace(/((?:[.!?][”"’)']* +|\n+)[“"‘'(\[¿¡]*)(\p{Ll})/gu, capital);
    if (lang === 'es') v = v.replace(/([^.!?¿¡\n]+)([?!])/g, (m, clause, mark, at) => {
      if (!begins(before + v.slice(0, at))) return m;
      return clause.replace(/^(\s*)/, '$1' + (mark === '?' ? '¿' : '¡')) + mark;
    });
  }
  return v;
}

// A final is a recognition boundary, not a sentence boundary. Only a real pause or Stop can supply a missing period.
const unfinished = /\b(a|an|the|and|or|but|if|because|for|from|on|at|with|without|of|in|into|to|that|which|where|when|while|although|so|your|their|my|our|this is|can|could|would|should|will|might|must|than|is|are|was|were|i)\s*$/i;
// Use a question mark only for a direct question, never for "explain why..." or "what a...".
const asks = /^(?:(?:how|why|where|when|what|which|who)\s+(?:can|could|will|would|should|does|do|did|is|are|was|were|has|have)\s+(?:you|we|this|that|these|those|it|they|the|your|our)|(?:can|could|will|would|should|does|do|did|is|are|was|were|has|have)\s+(?:you|we|this|that|these|those|it|they))\s+\S/i;
export function closingMark(before, after, lang) {
  if (!/^en(-|$)/i.test(lang) || after.trim() || !/[\p{L}\d][”’"')\]]*$/u.test(before)) return '';
  if (unfinished.test(before) && !/\b(read|carry|go|keep|move) on$/i.test(before)) return '';
  const sentence = before.split(/[.!?][”’"')\]]*\s+|\n+/u).at(-1).trimStart();
  return asks.test(sentence) ? '?' : '.';
}
// Wait for the next final. Silence alone is not enough to split a list or an unfinished thought.
const nextInstruction = /^(?:now|next|finally|please)\s+(?:add|check|compare|consider|try|read|look|explain|show|give|remember|make|use|take|write|revise|include|tell|review|label|describe|identify|think|expand|connect|justify|support|put|keep|discuss)\b/i;
export function pauseMark(before, after, words, lang) {
  if (!nextInstruction.test(words.trimStart()) ||
      /\b(?:have|has|had|do|does|did|be|being|been|really|very|about|under|over|between|his|her|its|their|our|can|cannot|may|not|just|also|then|still|only|please|now|next)\s*$|['’]s$/i.test(before)) return '';
  return closingMark(before, after, lang);
}
export function dictate(phrases, before = '', after = '', locale = 'en') {
  const lang = locale.toLowerCase().split('-')[0];
  let out = '';
  for (const { words, end } of phrases) {
    let v = format(words, before + out, lang);
    if (!v) continue;
    if (v[0] === '.' && (before + out).trimEnd().endsWith('.')) v = v.slice(1).trimStart();
    out += gap(before + out, v, lang) + v;
    if (end) out += closingMark(before + out, after, lang);
  }
  if (out.endsWith('.') && after.startsWith('.') && !out.endsWith('..')) out = out.slice(0, -1);
  return out + gap(out, after, lang);
}
