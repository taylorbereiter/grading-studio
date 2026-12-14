import { h } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { t, date } from '../../i18n/t.js';
import { Icon } from '../../ui/index.js';
import { watchStatus, status } from './live-state.js';
import '../saving/lines.js';

// Use the space already left in the toolbar. A receipt doesn't move the
// controls, steal focus or announce every pen stroke to a screen reader.
export function LiveStatus() {
  const [{ direct, at, close }, set] = useState(status);
  useEffect(() => watchStatus(set), []);
  if (!direct && !at && !close) return <span class="grow" />;
  const time = at && date(new Date(at), { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const short = at && date(new Date(at), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const link = direct && t('saving.live_connected');
  const last = close ? t('saving.live_close') : at && t('saving.live_received', { time });
  const label = [link, last].filter(Boolean).join(' · ');
  return <span class="mk-live mute" data-live={close ? 'pending' : direct ? 'direct' : 'received'} role="img" aria-label={label} title={label}>
    <Icon name={direct ? 'link' : 'cloud'} />
    <span>{link && <span>{link}</span>}{!!last && <span>{last}</span>}</span>
    {!close && !!short && <time>{short}</time>}
  </span>;
}
