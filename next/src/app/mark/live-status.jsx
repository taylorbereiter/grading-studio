import { h } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { t, date } from '../../i18n/t.js';
import { Icon } from '../../ui/index.js';
import { PARTS } from '../router.js';
import { useSaving } from '../../services/saving.js';
import { watchStatus, status } from './live-state.js';
import './lines.js';

// Use the space already left in the toolbar. A receipt doesn't move the
// controls, steal focus or announce every pen stroke to a screen reader.
// Trouble takes its place: a receipt would look like good news then. That
// part comes with the paper, so it is here when the network goes.
export function LiveStatus({ onClose, anon }) {
  const [{ direct, at, close }, set] = useState(status), S = useSaving(), email = !!S && S.google().email, [Chip, setChip] = useState(null);
  useEffect(() => watchStatus(set), []);
  useEffect(() => { if (email) PARTS.syncchip().then(m => setChip(() => m.SyncChip), e => console.error(e)); }, [email]);
  const usual = <Received direct={direct} at={at} />;
  return Chip ? <Chip close={close && t('mark.live_close')} onClose={onClose} anon={anon}>{usual}</Chip> : usual;
}
function Received({ direct, at }) {
  if (!direct && !at) return <span class="grow" />;
  const time = at && date(new Date(at), { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const short = at && date(new Date(at), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const link = direct && t('mark.live_connected');
  const last = at && t('mark.live_received', { time });
  const label = [link, last].filter(Boolean).join(' · ');
  return <span class="mk-live mute" data-live={direct ? 'direct' : 'received'} role="img" aria-label={label} title={label}>
    <Icon name={direct ? 'link' : 'cloud'} />
    <span>{link && <span>{link}</span>}{!!last && <span>{last}</span>}</span>
    {!!short && <time>{short}</time>}
  </span>;
}
