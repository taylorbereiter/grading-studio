// Loaded only for a signed-in marking screen. A fresh transport per
// session keeps a late handshake from following a user across sign-out.
import { createLiveLink } from './live-link.js';

let current;
export function connect() {
  if (current) return current;
  const link = createLiveLink();
  current = {
    start: link.start, state: link.state, poke: link.poke, send: link.send,
    onState: link.onState, onRecord: link.onMessage,
    stop() { current = null; link.stop(); },
  };
  return current;
}
