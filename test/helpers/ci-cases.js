// Only independent, long test files opt into this. Each process still runs
// the file's real before/after hooks in its own Chrome and throwaway profile.
// With no slice requested, including every ordinary local run, use node:test as is.
const node = require('node:test');
module.exports = { ...node, timed: node.test };
if (process.env.GS_CASE_PART) {
  const { parsePart, casePart } = require('../tools/ci-parts');
  const [part, count] = parsePart(process.env.GS_CASE_PART);
  const separate = process.env.GS_TIMING_GROUP === '1' && count > 1;
  let index = 0, selected = 0;
  const register = timing => (...args) => {
    // Keep declaration order for the ordinary groups. A timed case goes to
    // the final group only when the runner made a place for it.
    const group = casePart(index++, separate ? count - 1 : count);
    if ((separate && timing ? count : group) !== part) return;
    selected++;
    return node.test(...args);
  };
  module.exports.test = register(false);
  module.exports.timed = register(true);
  node.after(() => {
    if (!selected) throw new Error('No test cases in part ' + process.env.GS_CASE_PART);
    console.log('Case part ' + process.env.GS_CASE_PART + ': ' + selected + ' of ' + index);
  });
}
