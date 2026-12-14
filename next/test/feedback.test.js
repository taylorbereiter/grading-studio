// Invented dictation, not recordings. A | is a final result boundary. A / is a reported pause.
// Compare with the text the teacher sees, including the period supplied on Stop.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const feedback = [
  ['i can follow your argument', 'I can follow your argument.'],
  ["i'm glad you've given both views", "I'm glad you've given both views."],
  ['i thought the last paragraph was clear full stop i agree with your conclusion', 'I thought the last paragraph was clear. I agree with your conclusion.'],
  ['nice  work comma   i see the link now', 'Nice work, I see the link now.'],
  ['well done exclamation mark keep going', 'Well done! Keep going.'],
  ['good start comma i like the opening full stop what changed question mark', 'Good start, I like the opening. What changed?'],
  ['your claim is clear / now add some evidence', 'Your claim is clear. Now add some evidence.'],
  ['keep the opening | but shorten the second sentence', 'Keep the opening but shorten the second sentence.'],
  ['check your answer because / the graph starts at 10', 'Check your answer because the graph starts at 10.'],
  ['give an example of / how the narrator changes', 'Give an example of how the narrator changes.'],
  ['we can / see the difference in the last row', 'We can see the difference in the last row.'],
  ['i like the / way you use colour', 'I like the way you use colour.'],
  ['compare these two sources and / say which is stronger', 'Compare these two sources and say which is stronger.'],
  ['what made you choose this quote question mark i would like to know', 'What made you choose this quote? I would like to know.'],
  ['how does this support your claim', 'How does this support your claim?'],
  ['can you give an example', 'Can you give an example?'],
  ['tell me how this supports your claim', 'Tell me how this supports your claim.'],
  ['what a powerful image exclamation mark', 'What a powerful image!'],
  ['does this | match the title', 'Does this match the title?'],
  ['you used 3 examples out of 5', 'You used 3 examples out of 5.'],
  ['show how you got 3.14 in line 2', 'Show how you got 3.14 in line 2.'],
  ['the total is 1,250 comma not 1,205', 'The total is 1,250, not 1,205.'],
  ['check the scale at 0.25 and 0.75', 'Check the scale at 0.25 and 0.75.'],
  ['use 2 or 3 examples comma not 20', 'Use 2 or 3 examples, not 20.'],
  ['see pages 12 to 14 full stop check the units', 'See pages 12 to 14. Check the units.'],
  ['bring these colon a ruler comma a pencil and a calculator', 'Bring these: a ruler, a pencil and a calculator.'],
  ['check these colon new line 1 spelling new line 2 grammar new line 3 sources', 'Check these:\n1 spelling\n2 grammar\n3 sources.'],
  ['the first idea works semicolon the second needs evidence', 'The first idea works; the second needs evidence.'],
  ['add a caption new paragraph explain why the graph matters', 'Add a caption.\n\nExplain why the graph matters.'],
  ['good start | new paragraph | give a reason', 'Good start.\n\nGive a reason.'],
  ['read this aloud period new line does it make sense question mark', 'Read this aloud.\nDoes it make sense?'],
  ['read open quote The Silent Hill close quote again', 'Read “The Silent Hill” again.'],
  ['compare open quote The River close quote with open quote The Lake close quote full stop', 'Compare “The River” with “The Lake”.'],
  ['the phrase open quote never again close quote is effective', 'The phrase “never again” is effective.'],
  ['try a shorter title open bracket three words close bracket full stop', 'Try a shorter title (three words).'],
  ['see my note open bracket page 4 close bracket', 'See my note (page 4).'],
  ['use a comma after the opening phrase', 'Use a comma after the opening phrase.'],
  ['this is a comma splice', 'This is a comma splice.'],
  ['compare the period after the war with the years before it', 'Compare the period after the war with the years before it.'],
  ['add a question mark at the end', 'Add a question mark at the end.'],
  ['start a new paragraph here', 'Start a new paragraph here.'],
  ['try saying literal comma out loud', 'Try saying comma out loud.'],
  ['check line 3 comma sorry comma line 4', 'Check line 3, sorry, line 4.'],
  ['that is the the word i mean', 'That is the the word I mean.'],
  ['you need two no three sources', 'You need two no three sources.'],
  ['i agree . i like your example !  why ?', 'I agree. I like your example! Why?'],
  ['The 3.5 cm line is clear. What does it represent?', 'The 3.5 cm line is clear. What does it represent?'],
  ['use e.g. to introduce an example', 'Use e.g. to introduce an example.'],
  ['please explain i.e. in your own words', 'Please explain i.e. in your own words.'],
  ['check example.org for the original', 'Check example.org for the original.'],
  ['well done. | i agree. | why question mark', 'Well done. I agree. Why?'],
  ['good work | comma | i like the first idea | full stop | try another', 'Good work, I like the first idea. Try another.'],
  // No audible boundary or command. Preserve ambiguity instead of guessing where a new sentence or title begins.
  ['your opening is clear explain the last idea', 'Your opening is clear explain the last idea.'],
  ['the diagram works i can see the pattern now', 'The diagram works I can see the pattern now.'],
  ['read open quote the blue tree close quote again', 'Read “the blue tree” again.']
];

test('teacher feedback enters phrase by phrase, keeping the words and respecting reported pauses', async () => {
  const { dictate, closingMark } = await import('../src/services/dictation-text.js');
  const misses = [];
  for (const [raw, expected] of feedback) {
    let actual = '';
    for (const thought of raw.split(' / ')) {
      for (const words of thought.split(' | ')) actual += dictate([{ words }], actual);
      actual += closingMark(actual, '', 'en');
    }
    if (actual !== expected) misses.push({ raw, actual, expected });
  }
  assert.deepEqual(misses, []);
});
