const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let dictate;
before(async () => { ({ dictate } = await import('../src/services/dictation-text.js')); });
const say = (words, left, right, lang) => dictate([{ words, end: true }], left, right, lang);
test('English commands, spacing, capitals, literal names and existing punctuation', () => {
  for (const [raw, clean] of [
    ['nice  start comma i like it full stop try again', 'Nice start, I like it. Try again.'],
    ['why question mark try it exclamation mark', 'Why? Try it!'],
    ['check this colon one semicolon two', 'Check this: one; two.'],
    ['use these words open quote good work close quote period', 'Use these words “good work”.'],
    ['this works open bracket mostly close bracket full stop', 'This works (mostly).'],
    ['good work new line next step new paragraph i agree', 'Good work\nNext step.\n\nI agree.'],
    ['i agree .  why ?  i agree !', 'I agree. Why? I agree!'],
    ['nice,work.why?', 'Nice, work. Why?'],
    ['the period after the war', 'The period after the war.'],
    ['a comma splice needs a full stop', 'A comma splice needs a full stop.'],
    ['the time period we studied', 'The time period we studied.'],
    ['use open quote evidence close quote here', 'Use “evidence” here.'],
    ['see e.g. the example', 'See e.g. the example.'],
    ['iPhone is a brand', 'iPhone is a brand.'],
    ['read example.com', 'Read example.com.'],
    ['add a new paragraph', 'Add a new paragraph.'],
    ['write literal comma twice', 'Write comma twice.'],
    ['check literal period and literal question mark', 'Check period and question mark.'],
    ['a result of 3.14 and 1,234', 'A result of 3.14 and 1,234.'],
    ['NASA and iOS are examples.', 'NASA and iOS are examples.'],
    ['Good work, I like it. Why?', 'Good work, I like it. Why?'],
    ['The period after the war ended.', 'The period after the war ended.'],
    ['read this because', 'Read this because'],
    ['try this comma', 'Try this,'],
    ['  ', '']
  ]) assert.equal(say(raw), clean, raw);
});
test('joins both sides of a selection and treats recognition splits and pauses differently', () => {
  assert.equal(say('nice work', 'First.'), ' Nice work.');
  assert.equal(say('nice work', 'First! '), 'Nice work.');
  assert.equal(say('i think', 'So '), 'I think.');
  assert.equal(say('next', 'First\n\n'), 'Next.');
  assert.equal(say('strong', 'A', 'argument.'), ' strong ');
  assert.equal(say('strong', 'A ', ' argument.'), 'strong');
  assert.equal(say('strong', 'A ', '.'), 'strong');
  assert.equal(say('strong.', 'A ', '.'), 'strong');
  assert.equal(say('full stop', 'Good.'), '');
  assert.equal(say('well done', 'You did ', ', really.'), 'well done');
  assert.equal(dictate([{ words: 'i think' }, { words: ' this works', end: true }]), 'I think this works.');
  assert.equal(dictate([{ words: 'good work', end: true }, { words: 'read on', end: true }]), 'Good work. Read on.');
  assert.equal(dictate([{ words: 'Good work.' }, { words: ' i agree', end: true }]), 'Good work. I agree.');
});
test('automatic stops and inferred questions only apply to English', async () => {
  const { closingMark, pauseMark } = await import('../src/services/dictation-text.js');
  for (const lang of ['zh-Hant', 'zh-Hans', 'de', 'fr', 'es', 'pt-BR', 'ko', 'ja', 'it']) {
    assert.equal(closingMark('Can you add units', '', lang), '');
    assert.equal(pauseMark('This is clear', '', 'now check the scale', lang), '');
  }
  assert.equal(pauseMark('This is clear', ' already', 'now check the scale', 'en-US'), '');
  assert.equal(closingMark('Can you add units', ' to this', 'en'), '');
});
test('locale rules are conservative', () => {
  for (const [lang, words, left, expected] of [
    ['zh-Hans', '好问题', '你好。', '好问题'], ['zh-Hant', '好問題', '你好', '好問題'],
    ['ja', 'そのまま', '続き', 'そのまま'], ['ko', '좋아요', '', '좋아요'],
    ['de', 'das Haus ist groß', '', 'Das Haus ist groß'], ['de', 'Buch', 'ein', ' Buch'],
    ['fr-FR', 'bravo! pourquoi? note: oui; non', '', 'Bravo\u00a0! Pourquoi\u00a0? Note\u00a0: oui\u00a0; non'],
    ['fr', 'à 10:30', '', 'À 10:30'], ['es', 'Qué tal?', '', '¿Qué tal?'],
    ['es', 'qué bien! dónde?', '', '¡Qué bien! ¿Dónde?'], ['es', '¿Qué tal?', '', '¿Qué tal?'],
    ['pt-BR', 'muito bem. ótimo', '', 'Muito bem. Ótimo'], ['it', 'come va', '', 'come va']
  ]) assert.equal(say(words, left, '', lang), expected, lang);
});
