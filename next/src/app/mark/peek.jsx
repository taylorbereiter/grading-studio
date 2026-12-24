// Watching a video before it is given to a student: Watch on a row of Bring in files, Match files to students and Partners and videos
// opens it under that row, straight from Drive (whole/stream.js), or in Drive's own player where that can't be done or the browser
// can't show its picture (some iPhone videos). Nothing is downloaded or kept. One at a time: the box holds which row is open.
import { h, Fragment } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { Button } from '../../ui/index.js';
import { saving } from '../../services/saving.js';
import { t } from '../../i18n/t.js';
import './setup-lines.js';
import './video-lines.js';

// d: { id, name } of the video in Drive. on: this row's is open; set(true or false).
export const Watch = ({ d, on, set }) => <Button size="sm" icon={on ? undefined : 'play'} aria-expanded={on ? 'true' : 'false'} aria-label={on ? undefined : t('video.peek_of', { name: d.name })} onClick={() => set(!on)} data-peek={d.id}>{t(on ? 'setup.v_close' : 'video.peek')}</Button>;
export function Peek({ d }) {
  const S = saving(), [way, setWay] = useState(''), at = 'https://drive.google.com/file/d/' + encodeURIComponent(d.id);
  useEffect(() => {
    let live = true; setWay('');
    (S && S.vidReady() ? S.vidStreamOk() : Promise.resolve(false)).then(ok => { if (live) setWay(ok ? 'here' : 'drive'); });
    return () => { live = false; };
  }, [d.id]);
  return <div class="mk-peek" data-peeking={way}>
    {way === 'here' && <video controls autoplay playsInline preload="metadata" src={S.vidUrl(d.id)} aria-label={d.name} onError={() => setWay('drive')} onLoadedMetadata={e => { if (!e.currentTarget.videoWidth) setWay('drive'); }} />}
    {way === 'drive' && <><iframe src={at + '/preview'} title={d.name} allow="autoplay; fullscreen; encrypted-media" allowFullScreen referrerpolicy="strict-origin-when-cross-origin" />
      <a class="link small" href={at + '/view'} target="_blank" rel="noopener noreferrer">{t('setup.v_open')}</a></>}
  </div>;
}
