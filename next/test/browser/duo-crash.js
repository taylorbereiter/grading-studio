// Local diagnostic only. Run the backgrounding test with GS_CRASH_RENDERER=1
// in its throwaway profile. Some Linux builds never signal the crash and the
// next navigation can stall before the new page receives its document.
module.exports = async function crash(page, cdp, t) {
  const stopped = new Promise(resolve => {
    page.once('error', () => resolve('renderer error'));
    cdp.once('Inspector.targetCrashed', () => resolve('renderer crash'));
    page.once('close', () => resolve('target closed'));
  });
  cdp.send('Page.crash').catch(() => {});
  const signal = await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, 2000))]);
  t.diagnostic(signal || 'No crash signal before closing the target');
};
