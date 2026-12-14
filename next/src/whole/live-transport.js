// Loaded only for a signed-in marking screen. A fresh transport per
// session keeps a late handshake from following a user across sign-out.
import { createLiveLink } from './live-link.js';
import { gsync as driveRequest } from './drive-quota.js';

let current;
export function connect() {
  if (current) return current;
  // A final presence update can land just as discovery goes idle.
  // Waking on our *own* update would restart discovery every 22 seconds.
  // Only the write reply names this tab's revision. A later list may
  // already include a phone that arrived in the meantime.
  let own;
  const link = createLiveLink({
    externalWatch: true,  // the app already checks the signal file's version
    async gsync(url, options, interactive) {
      const response = await driveRequest(url, options, interactive);
      if (options.method === 'POST' || options.method === 'PATCH') {
        try {
          const { id, version } = await response.clone().json();
          if (id && version) own = id + ':' + version;
        } catch {}  // the transport handles an unreadable reply
      }
      return response;
    },
  });
  current = {
    start: link.start, state: link.state, send: link.send,
    poke: signal => (!signal || signal !== own) && link.poke(),
    onState: link.onState, onRecord: link.onMessage,
    stop() { current = null; link.stop(); },
  };
  return current;
}
