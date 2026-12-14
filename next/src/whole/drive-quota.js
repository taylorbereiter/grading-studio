// Grading, papers and the optional handshake consume the same Drive
// quota. One rejection pauses all three, including already queued work.
import { gsync as request } from './google-request.js';

let until = 0, streak = 0, session = 0;
export function resetQuota() { ++session; until = streak = 0; }
export async function gsync(...args) {
  const started = session, remaining = until - Date.now();
  if (remaining > 0) throw Object.assign(new Error('Drive retry queued'), { status: 429, retryAfter: String(Math.ceil(remaining / 1000)) });
  try {
    const response = await request(...args);
    if (started === session && Date.now() >= until) streak = 0;
    return response;
  } catch (e) {
    if (started === session && (e.status === 403 || e.status === 429)) {
      const now = Date.now(), after = e.retryAfter;
      const delay = /^\d+$/.test(after) ? +after * 1000 : Date.parse(after) - now;
      const fallback = Math.min(300000, 5000 * 2 ** Math.min(streak++, 6));
      until = Math.max(until, now + Math.max(delay || 0, fallback) + Math.random() * 800);
      e.retryAfter = String(Math.ceil((until - now) / 1000));
    }
    throw e;
  }
}
