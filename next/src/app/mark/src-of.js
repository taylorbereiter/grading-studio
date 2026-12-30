// The address a student's own recording plays from, while its player is on screen. '' until it is read, and for a file that isn't one.
import { useState, useEffect } from 'preact/hooks';
import { MIME, extOf } from '../../engines/gmedia.js';
import { blobOf } from './far.js';

export function useSrc(f, onErr) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!f) return;
    let live = true, url = '';
    blobOf(f, MIME[extOf(f.name)] || '').then(b => { if (live) setSrc(url = URL.createObjectURL(b)); }).catch(e => { console.error(e); if (live && onErr) onErr(e); });
    return () => { live = false; setSrc(''); if (url) URL.revokeObjectURL(url); };
  }, [f]);
  return src;
}
