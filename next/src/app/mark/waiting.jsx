// What the marking screen shows while papers are opened or read: what it is doing, and how far it is when that is known.
import { h } from 'preact';
import { Progress } from '../../ui/index.js';

export const Waiting = ({ text, n, of }) => <div class="loading mk-wait" aria-busy={of ? undefined : 'true'} data-mkwait><p class="mute" role="status">{text}</p><Progress value={of ? n : null} max={of || 1} label={text} /></div>;
// The place of the line about papers on no assignment (mark/cardlink.jsx Loose), kept until it has loaded: its tallest button’s height.
export const LooseRoom = () => <div class="mk-loose" aria-hidden="true" data-looseroom><span class="btn icon">&nbsp;</span></div>;
