// A Home tab cannot see the stroke or half-second debounce in another
// window. Hold a shared lock from before the read through the final save.
// Only a remote deletion needs it exclusively. Normal saves never do.
export const viewLock = id => 'gs-view-' + id;
export function protectWork(id) {
  if (!navigator.locks?.request) return Promise.resolve(() => {});
  return new Promise((resolve, reject) => {
    navigator.locks.request(viewLock(id), { mode: 'shared' }, () => new Promise(done => resolve(done))).catch(reject);
  });
}
