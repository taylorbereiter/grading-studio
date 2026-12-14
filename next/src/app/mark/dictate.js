// Dictation for the long boxes the marking screen builds itself (the margin comment, a Word comment): the same mic as every other
// long text box (ui Mic), drawn into the box, and the words go in where the cursor is, as typed words would (an input event follows,
// so the box saves them the way it saves typing).
import { h, render } from 'preact';
import { Mic } from '../../ui/index.js';
import { input } from './focus.js';

// A mic for a textarea that isn't drawn by preact: a span holding it, to put beside the box.
export function micFor(ta) {
  const s = document.createElement('span'); s.className = 'micat';
  render(h(Mic, { target: () => ta, onInsert: put => { put(); if (!input.micTouch) ta.focus(); } }), s);
  s.stop = () => render(null, s);   // the box closing stops listening
  return s;
}
