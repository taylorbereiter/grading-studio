// The new Grading Studio. The theme is already on (next/index.html sets it before anything is drawn); this asks for the writing
// lock, draws the shell, and looks for updates. While the sample is open but not made yet, it makes it first (whole/sample-build.js).
import { Component, h, render } from 'preact';
import './shared/phone.js';
import { start } from './shared/lock.js';
import { applyLook, savedLook } from './services/theme.js';
import { applySize } from './services/size.js';
import { Shell } from './app/shell.jsx';
import { PARTS } from './app/router.js';
import { sampleReady, buildSample, restartApp, leaveSample } from './app/sample.js';
import { startUpdates } from './app/update.js';
import { startWhole } from './whole/index.js';
import { t, setMode } from './i18n/t.js';
import { loadLanguage } from './app/language.js';
import { entriesOf } from './app/dropped.js';

// Only a broken component tree needs a replacement. Errors in events or
// asynchronous work must leave the teacher's screen and drafts alone.
class App extends Component {
  componentDidCatch(error) { this.setState({ failed: true }); recover(); reportError(error); }
  render() { return !this.state.failed && h(Shell); }
}

// Independent of the failed tree. Keep the browser's error reporting and
// never reload on our own.
let failed = false;
function recover() {
  if (failed) return;
  failed = true;
  const main = document.createElement('main'), button = document.createElement('button');
  main.setAttribute('role', 'alert');
  button.className = 'btn pri';
  button.textContent = t('update.reload');
  button.onclick = () => location.reload();
  main.append(t('app.stopped'), ' ', button);
  document.body.replaceChildren(main);
  button.focus();
}

// ?keys=1 shows every line as its key, so a check can find words that did not come through t() (next/test/browser/shell.test.js).
if (/[?&]keys=1(&|$)/.test(location.search)) setMode('keys');
applyLook(savedLook()); applySize();
if (window.visualViewport && matchMedia('(pointer:coarse)').matches) import('./app/viewport.js');
// A browser nobody has used yet (no library at all, as the current app's src/app/library.js fresh) is asked three questions (app/screens/welcome.jsx).
const fresh = (() => { try { return localStorage.getItem('gs.lib') == null && !localStorage.getItem('gs.gEmail'); } catch { return false; } })();
loadLanguage().then(() => {
  const root = document.getElementById('app');
  if (fresh && sampleReady() && !(window.__gsSample && window.__gsSample.on) && /^#?\/?(home)?$/.test(location.hash)) PARTS.welcome().then(m => m.welcome(), e => console.error(e));
  // A linked Planner folder is read when the app opens and whenever she comes back to the window (app/plan/pfolder.jsx).
  if (sampleReady()) { startWhole(); render(h(App), root); const on = start(); on.then(() => import('./app/plan/pfolder.jsx')).then(m => m.watchPlannerFolder(), e => console.error(e));
    on.then(() => import('./planning/taught-fold.js')).then(m => m.watchTaught(), e => console.error(e)); startUpdates();
    // A class timer still running from Present (here or in the current Planner) comes back in the corner after a refresh.
    try { if (localStorage.getItem('gsp.presentTimer')) PARTS.ptimer().then(m => m.showFloat(), e => console.error(e)); } catch {}
    // A lesson file, a .lesson.json or a lesson pack dropped where no box took it (src/planner/lessons.js): it opens or comes in.
    const lf = e => [...((e.dataTransfer && e.dataTransfer.files) || [])].filter(f => /\.(zip|gslesson|json)$/i.test(f.name));
    window.addEventListener('dragover', e => { if (!e.defaultPrevented && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    window.addEventListener('drop', e => { const fs = lf(e); if (e.defaultPrevented || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return; e.preventDefault();
      // student work, on a class page or To do (home/page-drop.jsx tells the two kinds of ZIP apart)
      const at = /^#\/(class|todo)\b(?:\/([^/?]+))?/.exec(location.hash);
      if (at && !document.querySelector('dialog[open]')) { const en = entriesOf(e.dataTransfer), l = [...e.dataTransfer.files], id = at[1] === 'class' && at[2] !== '-' ? decodeURIComponent(at[2] || '') : ''; return void PARTS.pagedrop().then(m => m.dropped(en, l, id), err => console.error(err)); }
      if (fs.length) PARTS.packs().then(m => m.dropped(fs), err => console.error(err)); });
  }
  else {
    render(h('main', { class: 'wrap', role: 'status' }, h('h1', null, t('sample.making')), h('p', null, t('sample.making_text'))), root);
    buildSample(() => import('./whole/sample-build.js')).then(restartApp, () => render(h('main', { class: 'wrap', role: 'alert' }, h('h1', null, t('sample.failed')), h('p', null, t('sample.failed_text')),
      h('button', { class: 'btn pri', type: 'button', onClick: leaveSample }, t('sample.leave'))), root));
  }
});
