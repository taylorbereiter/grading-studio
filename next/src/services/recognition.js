// Check only. Never request an installation or retry a local failure on a network service.
async function preferLocal(C, r) {
  let timer;
  try {
    const options = { langs: [r.lang], processLocally: true };
    if ('quality' in r) options.quality = 'dictation';
    const status = await Promise.race([C.available(options), new Promise(resolve => { timer = setTimeout(resolve, 350); })]);
    if (status === 'available') {
      if (options.quality) r.quality = options.quality;
      r.processLocally = true;
      if ('unspokenPunctuation' in r) r.unspokenPunctuation = true;
    }
  } catch { /* older recogniser or policy restriction: keep the browser defaults */ }
  finally { clearTimeout(timer); }
}

export function run(C, r, { onText, onEnd, onPause }) {
  let ended = false, stopping = false, started = false, finals = 0, watchdog, pause, soundEnded = false;
  const finish = (err = null, abort = false) => {
    if (ended) return;
    ended = true;
    clearTimeout(watchdog); clearTimeout(pause);
    if (abort) { try { r.abort(); } catch {} }
    onEnd?.(err);
  };
  const timeout = ms => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => finish(stopping ? null : 'no-speech', true), ms);
  };
  // An audio indicator alone does not mean WebKit is delivering results.
  r.onaudiostart = () => { if (!ended && !stopping && !finals) timeout(15000); };
  r.onspeechstart = () => { soundEnded = false; clearTimeout(pause); };
  const waitForPause = () => {
    clearTimeout(pause);
    if (soundEnded && !stopping) pause = setTimeout(() => onPause?.(), 1800);
  };
  r.onspeechend = () => { if (!ended) { soundEnded = true; waitForPause(); } };
  r.onresult = e => {
    if (ended) return;
    if (!stopping) clearTimeout(watchdog);
    // Results are cumulative. resultIndex can be inside the interim suffix, which can also shrink.
    let fin = '', mid = '';
    for (let i = finals; i < e.results.length; i++) {
      const x = e.results[i];
      if (x.isFinal) { fin += x[0].transcript; finals = i + 1; }
      else mid += x[0].transcript;
    }
    if (mid) clearTimeout(pause); else waitForPause();
    onText?.(fin, mid);
  };
  r.onerror = e => finish(stopping ? null : e.error || 'error', true);
  r.onend = () => finish(stopping || finals ? null : 'no-speech');
  const start = () => {
    if (ended) return;
    started = true;
    timeout(8000);
    try { r.start(); } catch { finish('error'); }
  };
  if ('processLocally' in r && typeof C.available === 'function') preferLocal(C, r).then(start);
  else start();
  return {
    stop() {
      if (ended || stopping) return;
      stopping = true;
      if (!started) return finish();
      // stop() can deliver a last result asynchronously. Do not drop it or reopen the microphone automatically.
      timeout(2200);
      try { r.stop(); } catch { finish(null, true); }
    },
    cancel() { finish(null, started); }
  };
}
