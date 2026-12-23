// The question papers can ask as they come in (mark/arrive-box.jsx), for each place that brings them in: an assignment's card and
// Home. Light: the box and its lines load only when there is something to ask or say (router.js PARTS.arrive).
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { PARTS } from '../router.js';

// [{ sort, more, scan }, the box while it is open]: the questions go to mark/open.js bringIn. scan is asked only of a PDF of three pages
// or more: fewer is one paper.
export function useArrive() {
  const [a, setA] = useState(null);
  const box = w => q => PARTS.arrive().then(B => new Promise(done => setA({ Box: B[w], ask: { ...q, done: v => { setA(null); done(v); } } })));
  const scan = async q => { const n = await (await PARTS.arrive()).pagesIn(q.data); return n < 3 ? 'one' : box('ScanBox')({ ...q, n }); };
  return [{ sort: box('ArriveBox'), more: box('MoreBox'), scan }, a && <a.Box ask={a.ask} />];
}
// Papers to add to an assignment's own (bringIn's { add, list }): they wait for its marking screen, which opens Bring in files on them.
export const addAfter = r => PARTS.bringin().then(B => { B.addAfter(r.add, r.list); arrived(r); return r.add; });
const box = fn => PARTS.arrive().then(fn).catch(e => console.error(e));
// Once they are in: how many students got their papers, or what a ZIP could not give up.
export const arrived = r => { if (r && (r.sorted || r.lost || r.bad)) box(B => B.said(r)); };
// A ZIP that would not open, said in words that help. True when that was the trouble.
export const zipTrouble = e => { if (e && e.zip) { box(B => B.zipSaid(e.zip)); return true; } return false; };
