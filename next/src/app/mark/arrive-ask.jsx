// The question papers can ask as they come in (mark/arrive-box.jsx), for each place that brings them in: an assignment's card and
// Home. Light: the box and its lines load only when there is something to ask or say (router.js PARTS.arrive).
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { PARTS } from '../router.js';

// [sort, the box while it is open]: sort goes to mark/open.js bringIn.
export function useArrive() {
  const [a, setA] = useState(null);
  const sort = q => PARTS.arrive().then(B => new Promise(done => setA({ B, ask: { ...q, done: v => { setA(null); done(v); } } })));
  return [sort, a && <a.B.ArriveBox ask={a.ask} />];
}
const box = fn => PARTS.arrive().then(fn).catch(e => console.error(e));
// Once they are in: how many students got their papers, or what a ZIP could not give up.
export const arrived = r => { if (r && (r.sorted || r.lost)) box(B => B.said(r)); };
// A ZIP that would not open, said in words that help. True when that was the trouble.
export const zipTrouble = e => { if (e && e.zip) { box(B => B.zipSaid(e.zip)); return true; } return false; };
