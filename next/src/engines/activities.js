// MADE BY next/build.js FROM src/planner/activities.js (next/tools/lift.js). Do not edit: change the source and build again.
/* eslint-disable */
import { normSlide, lid } from './planbase.js';

// src/planner/activities.js
const PARTS = { warmup: 'Warm-up', activity: 'Activity', review: 'Review' };
// src/planner/activities.js
const KINDS = { talk: 'Discussion', read: 'Reading', write: 'Writing', words: 'Vocabulary', move: 'Movement and games', check: 'Checking understanding' };
// src/planner/activities.js
const BOOK = '50 Instructional Routines (Fisher, Brozo, Frey & Ivey, 2015)';
// src/planner/activities.js
const A = (id, name, kind, parts, group, what, how, slide, book, tip) => ({ id, name, kind, parts, group, what, how, slide, book: book || 0, tip: tip || '' });
// src/planner/activities.js
const ACTIVITIES = [
  A('journal', 'Journal entry', 'write', ['warmup'], 'On their own', 'A short written response to one open question, in a notebook students keep all term.',
    ['Put one open question on the board that links to today’s text or idea.', 'Students write without stopping until you call time. Spelling doesn’t count here.', 'Ask two or three students to read a line aloud, or have partners swap and read.', 'Come back to the question at the end of class so the entry feeds the lesson.'],
    ['Open your journal to a new page', 'Write today’s date and the question', 'Write the whole time, without stopping', 'Be ready to share one line'], 31, 'Response Writing is routine 31.'),
  A('quickwrite-pair', 'Read, write, pair, share', 'write', ['warmup', 'activity'], 'Pairs', 'Students read a short piece, write about it on their own, then compare with a partner before the class talks.',
    ['Give a short passage and one question about it.', 'Students read and write an answer on their own first.', 'Partners read each other’s answer and agree or push back.', 'Call on pairs to share what changed when they talked.'],
    ['Read the passage', 'Write your answer on your own', 'Swap with your partner and compare', 'Get ready to share what you agreed on'], 28),
  A('think-pair-share', 'Think, pair, share', 'talk', ['warmup', 'activity', 'review'], 'Pairs', 'Quiet thinking, then a partner talk, then a few pairs share. A low-stakes way to get everyone talking.',
    ['Ask one question with more than one good answer.', 'Give quiet thinking time first.', 'Partners take turns: one talks, one listens, then switch.', 'Call on a few pairs. Ask what their partner said.'],
    ['Think on your own first', 'Talk with your partner: take turns', 'Be ready to share your partner’s idea'], 0),
  A('roundtable', 'Conversation roundtable', 'talk', ['activity'], 'Groups of 4', 'Each student folds a paper into four boxes: their own notes, then one box for each groupmate’s ideas as they speak.',
    ['Students fold a sheet into four boxes and write their name in one.', 'Everyone reads or thinks about the same question and writes their own notes in their box.', 'Each person shares in turn. The others write that person’s main idea in a box with their name on it.', 'Each student writes a short summary that pulls the four ideas together.'],
    ['Fold your paper into four boxes', 'Write your own ideas in your box', 'As each person shares, note their idea in a box', 'Write a summary that uses all four ideas'], 6),
  A('fishbowl', 'Fishbowl discussion', 'talk', ['activity'], 'Whole class', 'A small inner circle talks about a question while the outer circle listens and takes notes, then the circles switch or the outside joins in.',
    ['Pick a question people can disagree about.', 'Partners talk first so everyone has something to say.', 'Five or six students sit in the middle and talk; everyone else sits around them and tracks ideas or evidence.', 'Switch circles, or leave one empty chair for someone from outside to step in.', 'End by asking the outer circle what they noticed.'],
    ['Inner circle: talk about the question, using the text', 'Outer circle: note the best point and one question', 'Want to join? Take the empty chair'], 10),
  A('socratic', 'Socratic seminar', 'talk', ['activity'], 'Whole class', 'A student-led discussion of a text, with open questions and evidence. The teacher mostly listens.',
    ['Students read and annotate the text ahead of time and write two open questions.', 'Seat everyone in a circle. Share a few norms, like building on what the last person said.', 'Open with one question, then step back. Students call on each other.', 'Close with each student naming one idea that changed their thinking.'],
    ['Bring your marked-up text and two questions', 'Point to the text when you make a claim', 'Build on what the last person said', 'Invite someone who hasn’t spoken yet'], 34),
  A('debate', 'Four-corners debate', 'move', ['warmup', 'activity'], 'Whole class', 'Students move to a corner (strongly agree to strongly disagree) and defend their spot. People can change corners when they hear a good point.',
    ['Post four signs: strongly agree, agree, disagree, strongly disagree.', 'Read one statement. Students move to a corner.', 'Each corner talks briefly, then sends one speaker.', 'Let anyone move when an argument convinces them, and ask what changed their mind.'],
    ['Listen to the statement', 'Walk to the corner that fits what you think', 'Talk with your corner: why are you here?', 'Changed your mind? Move, and tell us why'], 7, 'Debate is routine 7; the corners make it quick to run.'),
  A('opinionnaire', 'Opinionnaire', 'talk', ['warmup'], 'On their own, then pairs', 'Students mark agree or disagree on a few bold statements before reading, then come back to them after.',
    ['Write four or five strong statements tied to the text’s big ideas.', 'Students mark agree or disagree and add a reason.', 'Partners compare. Take a quick poll on the most split statement.', 'After reading, students look again: would they change any answers?'],
    ['Agree or disagree with each statement', 'Write one reason for each', 'Compare with a partner', 'We’ll come back to these after reading'], 21),
  A('anticipation', 'Anticipation guide', 'read', ['warmup'], 'On their own', 'True or false guesses about what a text will say, checked against the text afterward.',
    ['Write several statements about the text, some true, some not.', 'Students guess true or false before reading.', 'As they read, they look for the line that settles each one.', 'They correct their guesses and quote the line that proves it.'],
    ['Guess: true or false?', 'Read and look for the answers', 'Fix your guesses and quote the line'], 3),
  A('close-read', 'Close reading', 'read', ['activity'], 'On their own, then whole class', 'A short, rich passage read more than once, with a different question each time.',
    ['Choose a short passage worth slowing down for.', 'First read: what is it saying? Students annotate.', 'Second read: how is it written? Word choice, structure, tone.', 'Third read: what does it mean, and why does it matter? Discuss using the text.'],
    ['Read once: what is it saying?', 'Read again: mark words and choices that stand out', 'Read a third time: what does it mean?', 'Use the text when you share'], 4),
  A('annotation', 'Annotation with a code', 'read', ['activity'], 'On their own', 'Students mark the text with a small set of symbols as they read, so their thinking is on the page.',
    ['Give three or four symbols, like ! for a surprise, ? for a question, * for something important.', 'Model one paragraph out loud.', 'Students annotate the rest on their own.', 'Partners compare one mark each and explain it.'],
    ['! something that surprised you', '? something you’d ask the author', '* something important', 'Explain one mark to your partner'], 2),
  A('jigsaw', 'Jigsaw', 'read', ['activity'], 'Groups', 'Each member of a home group becomes the expert on one part, meets other experts on it, then teaches it back home.',
    ['Split the material into parts, one per group member.', 'Expert groups meet: same part, read it and agree on what matters.', 'Students return home and teach their part in turn.', 'Finish with a task that needs every part.'],
    ['Read your part with your expert group', 'Agree on the three most important points', 'Go home and teach your part', 'Answer the group question together'], 16),
  A('reciprocal', 'Reciprocal teaching', 'read', ['activity'], 'Groups of 4', 'Small groups read together, with four jobs: predict, question, clear up, summarize.',
    ['Hand out four role cards: predictor, questioner, clarifier, summarizer.', 'Groups read a chunk, then each role does its job.', 'Rotate roles every chunk.', 'Check in with each group and listen to one role.'],
    ['Predictor: what will happen next?', 'Questioner: ask the group a question', 'Clarifier: clear up a confusing part', 'Summarizer: sum it up in a sentence'], 29),
  A('qar', 'Question-answer types', 'read', ['activity'], 'Pairs', 'Students sort questions by where the answer comes from: right there, think and search, the author and me, on my own.',
    ['Teach the four types with one easy example each.', 'Give a set of questions on the text.', 'Pairs label each question’s type, then answer it.', 'Talk about which types were hardest and why.'],
    ['Right there: in one place', 'Think and search: put parts together', 'Author and me: the text plus what you know', 'On my own: from your own life'], 23),
  A('qta', 'Questioning the author', 'read', ['activity'], 'Whole class', 'Stop during a read to ask what the author is trying to say and why they said it that way.',
    ['Pick stopping points ahead of time.', 'At each stop ask: What is the author trying to tell us? Why put it this way?', 'Push for evidence: Where does it say that?', 'Connect stops: How does this fit with what the author said before?'],
    ['What is the author trying to say?', 'Why did they say it this way?', 'Does it make sense with what came before?'], 24),
  A('dr-ta', 'Predict, read, check', 'read', ['activity'], 'Whole class', 'Students predict, read to a stopping point, check their prediction against the text, then predict again.',
    ['Start from the title, a picture or the first lines and ask for predictions.', 'Read to the first stop.', 'Ask: Were you right? What in the text tells you?', 'Repeat at each stop, then talk about how the predictions changed.'],
    ['Predict what happens', 'Read to the stop', 'Check: right or not? Show the line', 'Predict again'], 8),
  A('text-impressions', 'Text impressions', 'write', ['warmup'], 'Pairs', 'From a short list of key words in order, students write their own short version of the text before reading it.',
    ['Pull eight to twelve key words from the text, in order.', 'Pairs write a short paragraph using the words in that order.', 'Read the real text.', 'Compare: what did you guess well, and what surprised you?'],
    ['Use these words, in order', 'Write what you think the text is about', 'Read it, then compare'], 40),
  A('found-poem', 'Found poem', 'write', ['activity', 'review'], 'On their own or pairs', 'Students build a poem only from words and lines they find in a text.',
    ['Students skim the text and copy lines and phrases that stand out.', 'They arrange the pieces into a short poem, adding nothing new.', 'Share a few aloud.', 'Ask what the poem shows about the text’s big idea.'],
    ['Copy words and lines that stand out', 'Arrange them into a poem', 'Only words from the text', 'Give it a title'], 11),
  A('raft', 'RAFT writing', 'write', ['activity'], 'On their own', 'Students write as a Role, to an Audience, in a Format, about a Topic, which makes them think about voice and purpose.',
    ['Give a RAFT, like a character writing a letter to another character about a choice.', 'Brainstorm what that role would know and care about.', 'Students write.', 'Share a few and ask how the role changed the writing.'],
    ['Role: who you are', 'Audience: who you’re writing to', 'Format: what kind of writing', 'Topic: what it’s about'], 25),
  A('split-notes', 'Two-column notes', 'write', ['activity'], 'On their own', 'Main ideas on the left, details and examples on the right, so notes can be used to study later.',
    ['Students draw a line down the page, about a third from the left.', 'Big ideas or questions go on the left, details on the right.', 'Afterward, they cover the right side and quiz themselves from the left.'],
    ['Big ideas on the left', 'Details and examples on the right', 'Cover the right side and quiz yourself'], 35),
  A('writing-frame', 'Sentence frames', 'write', ['activity'], 'On their own', 'Starter sentences that show the shape of a good answer, used as a scaffold and then dropped.',
    ['Give two or three frames, like “At first ___, but ___ because ___.”', 'Model one with a sample answer.', 'Students write using the frames.', 'Next time, give fewer frames.'],
    ['Use the frames to start your sentences', 'Fill in your own ideas and evidence'], 50),
  A('exit-slip', 'Exit ticket', 'check', ['review'], 'On their own', 'One or two quick questions at the end of class to see what stuck.',
    ['Ask one question that shows whether today’s goal was met.', 'Students answer on a slip or a sticky note.', 'Sort the slips into got it, almost, not yet, and start tomorrow from there.'],
    ['Answer the question on your sticky note', 'Put your name on it', 'Hand it in on your way out'], 9),
  A('popcorn', 'Popcorn review', 'check', ['review'], 'Whole class', 'Students stand and share one thing they learned; each person adds something new until everyone has spoken.',
    ['Everyone stands.', 'One student shares a fact or idea from the lesson and sits.', 'The next person adds something that hasn’t been said yet.', 'Keep going until everyone has shared.'],
    ['Stand up', 'Share one thing you learned, then sit', 'No repeats: add something new'], 22),
  A('take6', 'Take 6', 'check', ['review'], 'Pairs', 'Six quick prompts that pull a lesson together: two to recall, two to connect, two to use.',
    ['Write six short prompts about the lesson.', 'Partners take turns answering them.', 'Go over the two hardest as a class.'],
    ['Answer the six questions with your partner', 'Take turns: one answers, one checks'], 38),
  A('trashketball', 'Trashketball', 'move', ['review'], 'Teams', 'Teams answer review questions; a right answer earns a shot at a trash can for bonus points.',
    ['Make teams and a set of review questions.', 'Ask a question. Every team writes an answer.', 'Teams that got it right earn a shot from a line (closer line, fewer points).', 'Keep score on the board and go over any question most teams missed.'],
    ['Answer with your team', 'Right answer: one shot at the basket', 'Close line 1 point, far line 2 points'], 0, 'A classroom favorite; not in the book.'),
  A('gallery-walk', 'Gallery walk', 'move', ['activity', 'review'], 'Groups', 'Work or prompts are posted around the room; groups rotate and leave notes on each.',
    ['Post work, quotes or questions around the room.', 'Groups visit each station and leave a sticky note.', 'Rotate on a signal.', 'Back at their seats, groups talk about what they saw most.'],
    ['Visit each poster with your group', 'Leave one sticky note at each', 'Move on when you hear the signal', 'Back at your seat: what stood out?'], 0),
  A('stations', 'Stations', 'move', ['activity'], 'Groups', 'Different short tasks at different tables; groups rotate through them.',
    ['Set up three to five stations, each with clear written steps.', 'Groups start at different stations.', 'Rotate on a signal.', 'End with one question that pulls the stations together.'],
    ['Read the steps at your station', 'Do the task with your group', 'Move when you hear the signal'], 0),
  A('readers-theatre', 'Readers’ theatre', 'read', ['activity'], 'Groups', 'Students turn a scene or passage into a short script and read it aloud with expression, no props needed.',
    ['Choose a scene with several voices.', 'Groups split the lines and mark how to say them.', 'Practice once, then perform.', 'Ask what the performance showed about the characters.'],
    ['Split the lines in your group', 'Mark how each line should sound', 'Practice once, then perform'], 27),
  A('charades', 'Charades', 'move', ['warmup', 'review'], 'Teams', 'A student acts out a word, idea or moment from the text; their team guesses.',
    ['Write words or moments on cards.', 'One student acts it out without talking.', 'Their team guesses.', 'Ask what in the acting gave it away.'],
    ['Act it out: no words', 'Your team guesses', 'Then: what gave it away?'], 0),
  A('see-think-wonder', 'See, think, wonder', 'talk', ['warmup', 'activity'], 'Pairs', 'Students look closely at an image, then say what they see, what they think about it and what they wonder.',
    ['Show one rich image.', 'Students list what they see, only what is visible.', 'Then what they think is going on, with reasons from the image.', 'Then what they wonder. Keep the questions for later.'],
    ['What do you see?', 'What do you think is going on?', 'What do you wonder?'], 0, 'A thinking routine from Project Zero at the Harvard Graduate School of Education.'),
  A('kwl', 'Know, want to know, learned', 'check', ['warmup', 'review'], 'Whole class', 'A three-column chart: what we already know, what we want to find out, and what we learned.',
    ['Students list what they already know about the topic.', 'Then what they want to know.', 'At the end of the lesson or unit, fill in what they learned.', 'Check the middle column: what’s still open?'],
    ['Know: what do you already know?', 'Want: what do you want to find out?', 'Learned: fill this in at the end'], 17),
  A('word-sort', 'Word sort', 'words', ['warmup', 'activity'], 'Pairs', 'Students sort word cards into groups, either into given categories or groups they invent and name.',
    ['Make a set of word cards from the text or unit.', 'Pairs sort them into groups.', 'Each pair explains one group.', 'Talk about words that could go in more than one group.'],
    ['Sort the words into groups', 'Name each group', 'Explain one group to the class'], 48),
  A('shades', 'Shades of meaning', 'words', ['warmup', 'activity'], 'Pairs', 'Students line up related words from mild to strong, like annoyed, angry, furious.',
    ['Give a set of related words.', 'Pairs put them in order from weakest to strongest.', 'Compare orders across pairs and argue the close calls.', 'Use one word in a sentence that shows its strength.'],
    ['Put the words in order, weakest to strongest', 'Compare with another pair', 'Write a sentence with one word'], 32),
  A('vocab-cards', 'Vocabulary cards', 'words', ['activity'], 'On their own', 'Each card has a word, its meaning in the student’s own words, an example, and a picture or a non-example.',
    ['Give the words for the unit.', 'Students make a card for each: word, own meaning, example, picture.', 'Partners quiz each other with the cards.'],
    ['Word on the front', 'Your own meaning and an example on the back', 'Add a picture', 'Quiz a partner'], 44),
  A('tossed-terms', 'Tossed terms', 'words', ['warmup'], 'Groups', 'Groups get a handful of key terms from a text and predict how they connect before reading.',
    ['Give each group eight to ten terms.', 'Groups sort them and predict how they relate.', 'Read the text and check the predictions.'],
    ['Sort the terms with your group', 'Predict how they connect', 'Read and check'], 43),
  A('word-scavenger', 'Word scavenger hunt', 'words', ['activity'], 'Pairs', 'Students hunt through a text for words that fit a category, like strong verbs or words that show mood.',
    ['Name the categories to hunt for.', 'Pairs search the text and list what they find with page numbers.', 'Share the best find in each category.'],
    ['Hunt for words that fit each category', 'Write the page number for each', 'Share your best find'], 47),
  A('think-aloud', 'Think aloud', 'read', ['activity'], 'Whole class', 'The teacher or a student reads and says their thinking out loud, so the class hears how a reader works through a hard part.',
    ['Pick a short, tricky passage.', 'Read and say your thinking: questions, guesses, fix-ups.', 'Ask students what they heard you do.', 'Students try it with a partner on the next paragraph.'],
    ['Listen to how a reader thinks', 'Name one thing the reader did', 'Try it on the next part with your partner'], 42),
  A('student-questions', 'Student questions', 'talk', ['warmup', 'activity'], 'Groups', 'Students write their own questions about a topic and use them to drive the reading or discussion.',
    ['Show a prompt: an image, a quote, a short clip.', 'Groups write as many questions as they can without answering them.', 'They pick their three best and say why.', 'Use those questions for the reading or discussion.'],
    ['Write as many questions as you can', 'Don’t answer them yet', 'Pick your three best'], 37),
  A('booktalk', 'Student booktalks', 'talk', ['activity'], 'On their own', 'A short talk where a student sells a book they read to the class.',
    ['Show a sample booktalk: hook, a little plot, no ending, why read it.', 'Students plan a short talk.', 'Run a few each day.'],
    ['Hook us in', 'Tell a little, not the ending', 'Say who would like it'], 36)
];
// src/planner/activities.js
const VIDEOS = {
  'journal': ['ZeaO-0_Kc3g', 'Edutopia', '1 min'], 'quickwrite-pair': ['H5BWms1KAKk', 'Edutopia', '3 min'],
  'think-pair-share': ['P4xUbicJTA4', 'EL Education', '3 min'], 'fishbowl': ['JVCFGLVZA3w', 'Edutopia', '1 min'],
  'socratic': ['e3IBLKYaK1E', 'Edutopia', '4 min'], 'debate': ['M2XmJQ9FL5A', 'ESC Region 13', '2 min'],
  'anticipation': ['jQCKXQUquTc', 'Reading Rockets', '8 min'], 'close-read': ['84VyogMSuv0', 'EL Education', '8 min'],
  'jigsaw': ['VsI9EpSSavo', 'Edutopia', '3 min'], 'reciprocal': ['My68SDGeTHI', 'Reading Rockets', '2 min'],
  'qta': ['tAIj2MqEz9s', 'Literacy How', '3 min'], 'dr-ta': ['ya6c1Im3-NU', 'Willans Hill', '3 min'],
  'split-notes': ['nX-xshA_0m8', 'Cornell Learning Strategies Center', '4 min'], 'writing-frame': ['f3rXwstobh8', 'Colorín Colorado', '1 min'],
  'exit-slip': ['PWUxFSXEsC8', 'Edutopia', '5 min'], 'trashketball': ['rOZlSwLUQGw', 'Ole Miss News', '3 min'],
  'gallery-walk': ['ElVO7RWAxa4', 'ESC Region 13', '2 min'], 'stations': ['Kg38A1ggYiE', 'Edutopia', '5 min'],
  'readers-theatre': ['4L5q0Y8hukU', 'Chase Young', '6 min'], 'see-think-wonder': ['oKV_S5NpDdc', 'Project Zero', '5 min'],
  'kwl': ['5JYkfJnqAbk', 'Educational Partners International', '4 min'], 'word-sort': ['d_R5wfmWIlQ', 'Reading Rockets', '6 min'],
  'vocab-cards': ['x83RVBIAnYQ', 'ESC Region 13', '2 min'], 'think-aloud': ['UmhLgsBD1-I', 'Smekens Education', '2 min'],
  'student-questions': ['JJJ6V4p1nfs', 'Right Question Institute', '1 min'], 'booktalk': ['lH5LghhwQDQ', 'We Are Teachers', '2 min']
};
// src/planner/activities.js
const vidOk = u => /^https?:\/\/\S+$/i.test(String(u || '').trim());
// src/planner/activities.js
function actVideo(a) {
  if (a.mine && vidOk(a.video)) return { url: a.video.trim(), note: 'Your video link', found: true };
  const v = !a.mine && VIDEOS[a.id];
  if (v) return { url: 'https://www.youtube.com/watch?v=' + v[0], note: v[1] + ', ' + v[2], found: true };
  return { url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(a.name + ' classroom strategy'), note: 'Search YouTube for classroom videos', found: false };
}
// src/planner/activities.js
const actSlide = a => normSlide({ layout: 'steps', title: a.name, body: a.slide.map((x, i) => (i + 1) + '. ' + x).join('\n'), size: 32, fmt: 2, notes: 'How to run it:\n' + a.how.map((x, i) => (i + 1) + '. ' + x).join('\n') + (a.book ? '\n(' + BOOK + ', routine ' + a.book + ')' : '') + (actVideo(a).found ? '\nSee it in action: ' + actVideo(a).url : '') });
// src/planner/activities.js
function normActivity(x) {
  if (!x || typeof x.name !== 'string' || !x.name.trim()) return null;
  const arr = v => (Array.isArray(v) ? v : []).map(String).filter(Boolean);
  return { id: typeof x.id === 'string' && x.id ? x.id : 'my-' + lid(), name: x.name.trim(), what: String(x.what || ''), kind: KINDS[x.kind] ? x.kind : 'talk', parts: arr(x.parts).filter(p => PARTS[p]).length ? arr(x.parts).filter(p => PARTS[p]) : ['activity'], group: String(x.group || ''), how: arr(x.how), slide: arr(x.slide), book: 0, tip: String(x.tip || ''), ...(vidOk(x.video) ? { video: String(x.video).trim() } : {}) };
}
export { ACTIVITIES, PARTS, KINDS, BOOK, actVideo, actSlide, normActivity };
