// Finds the Chrome already installed on this computer (Windows, Mac or Linux) and starts it with a throwaway
// profile, so a test can never touch real saved work. Nothing is downloaded. CHROME_PATH overrides the search.
const fs = require('fs'), os = require('os'), path = require('path');
const puppeteer = require('puppeteer-core');

function chromeCandidates(platform = process.platform, env = process.env) {
  const out = env.CHROME_PATH ? [env.CHROME_PATH] : [];
  if (platform === 'win32') {
    for (const root of [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA, 'C:\\Program Files', 'C:\\Program Files (x86)'])
      if (root) out.push(path.win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else if (platform === 'darwin') {
    const app = 'Google Chrome.app/Contents/MacOS/Google Chrome';
    out.push(path.posix.join('/Applications', app));
    if (env.HOME) out.push(path.posix.join(env.HOME, 'Applications', app));
  } else out.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  return out;
}
function findChrome() {
  const list = chromeCandidates(), hit = list.find(p => fs.existsSync(p));
  if (!hit) throw new Error('Could not find Chrome. Looked in:\n  ' + list.join('\n  ') + '\nSet CHROME_PATH to where Chrome is installed.');
  return hit;
}
// userDataDir with keepProfile: closes and reopens the same throwaway profile, for a real browser restart.
// args: more Chrome switches for one caller (the screens tool asks for steady drawing).
async function launch({ userDataDir, keepProfile, args = [] } = {}) {
  const dir = userDataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'gs-test-profile-'));
  if (!path.resolve(dir).startsWith(path.resolve(os.tmpdir()))) throw new Error('Test profiles must live in the temp folder: ' + dir);
  // Hosted Linux has no physical GPU. Bound raster workers when several
  // copies of Chrome share a runner. The speed benchmark stays on defaults.
  const parallel = process.env.GS_PARALLEL_CHROME === '1';
  const drawing = parallel ? ['--disable-gpu', '--num-raster-threads=1'] : [];
  const browser = await puppeteer.launch({
    executablePath: findChrome(), headless: process.env.GS_HEADLESS_SHELL === '1' ? 'shell' : true,
    pipe: parallel, userDataDir: dir, defaultViewport: { width: 1500, height: 950 },
    // Everything but this computer is unreachable: a test can't reach the live site or send anything anywhere.
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', '--no-first-run', '--no-default-browser-check', ...drawing, ...args],
  });
  const close = browser.close.bind(browser);
  browser.close = async () => {
    await close();
    if (!keepProfile) for (let i = 0; i < 5; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
  };
  browser.profileDir = dir;
  await waitForBack(browser);
  return browser;
}
// A box that is open holds a step in the browser's history, and the step is taken out a moment after the box closes (next/src/ui/back.js).
// A person never leaves the page inside that moment, but a test can, and the late step then sends it back to the page it left. So going
// anywhere waits until the step is out: a second at most, for a box that is still open.
async function waitForBack(browser) {
  const P = (await browser.pages())[0]?.constructor.prototype; if (!P || P.gsWaits) return;
  P.gsWaits = true;
  for (const k of ['goto', 'reload']) {
    const go = P[k];
    P[k] = async function (...a) {
      const out = this.evaluate(() => new Promise(done => { let n = 0; (function look() { if (!(history.state && history.state.gsBack) || ++n > 50) done(); else setTimeout(look, 20); })(); })).catch(() => {});
      let late; await Promise.race([out, new Promise(r => { late = setTimeout(r, 2000); })]); clearTimeout(late);
      return go.apply(this, a);
    };
  }
}
module.exports = { chromeCandidates, findChrome, launch };
