// The short window is for actual edits or opening a paper. Scrolling or
// moving a pointer while reading must not keep a phone polling rapidly.
export function driveClock({ visible, marking, direct = () => false, poll, send, now = () => performance.now() }) {
  let last = now(), first, batch = -Infinity, timer, due = Infinity, check = Infinity, retry = 0, told = false, failures = 0;
  function interval() {
    const quiet = now() - last;
    if (quiet >= 300000) return 60000;
    if (!marking()) return 15000;
    if (direct()) return 20000;
    return quiet < 20000 ? 2000 : 15000;
  }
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
    told = !!after;
    if (typeof after === 'string') after = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    const ms = Math.min(300000, 5000 * 2 ** Math.min(failures++, 6) + Math.random() * 1000);
    retry = now() + Math.max(ms, Number.isFinite(after) ? after : 0);
    schedule();
  }
  // Back in the app, or a press: no more waiting after a failure of our own. A pause Google itself asked for is kept.
  function hurry() { if (retry && !told) { retry = 0; schedule(); } }
  function reset() { start(); batch = -Infinity; retry = failures = 0; last = now(); }
  return { activity, save, start, watch, success, backoff, hurry, reset, stop: () => clearTimeout(timer),
    polling: () => ({ interval: interval(), next: check }),
    pending: () => first !== undefined, waiting: () => retry > now() };
}
