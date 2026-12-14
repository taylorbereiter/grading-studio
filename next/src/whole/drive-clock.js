// One clock for the version check, a batch of local saves and a retry. An
// input can bring a slow check forward, but a long stroke or a run of saves
// must never keep pushing it out. Nothing here opens Google's sign-in.
export function driveClock({ visible, marking, poll, send, now = () => performance.now() }) {
  let last = now(), first, batch = -Infinity, timer, due = Infinity, check = Infinity, retry = 0, failures = 0;
  const interval = () => marking() && now() - last < 90000 ? 2000 : now() - last < 300000 ? 10000 : 60000;
  function schedule() {
    clearTimeout(timer);
    if (!visible()) return;
    const at = retry || Math.min(check, due);
    if (Number.isFinite(at)) timer = setTimeout(tick, Math.min(2147483647, Math.max(0, at - now())));
  }
  function tick() {
    if (!visible()) return;
    if (retry > now()) return schedule();
    if (retry || due <= now()) return send();
    if (check > now()) return schedule();
    check = Infinity;
    schedule();   // a pending upload needn't wait on a slow metadata request
    poll();
  }
  function watch() { check = now() + interval(); schedule(); }
  function activity() {
    last = now();
    const sooner = last + interval();
    if (sooner < check) { check = sooner; schedule(); }
  }
  function save() {
    activity();
    // An isolated edit can catch the other screen's next check. Keep
    // coalescing a run of strokes, with at most one batch every 2 s.
    const delay = first === undefined && last - batch >= 1500 ? 650 : 900;
    first ??= last;
    due = marking() ? Math.max(batch + 2000, Math.min(first + 3000, last + delay)) : last + 15000;
    schedule();
  }
  function start() {
    clearTimeout(timer);
    retry = 0;
    due = check = Infinity;
    if (first !== undefined) batch = now();
    first = undefined;
  }
  function success() { retry = failures = 0; watch(); }
  function backoff(after = 0) {
    if (typeof after === 'string') after = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    const ms = Math.min(300000, 5000 * 2 ** Math.min(failures++, 6) + Math.random() * 1000);
    retry = now() + Math.max(ms, Number.isFinite(after) ? after : 0);
    schedule();
  }
  function reset() { start(); batch = -Infinity; retry = failures = 0; last = now(); }
  return { activity, save, start, watch, success, backoff, reset, stop: () => clearTimeout(timer),
    pending: () => first !== undefined, waiting: () => retry > now() };
}
