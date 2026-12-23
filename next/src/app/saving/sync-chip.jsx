// What keeps the marks from Google Drive, in one small line: in the marking screen's top bar, and at the top of Home on a phone. It
// comes only when the trouble has lasted a few seconds, goes as soon as a sync is done, and is a button when there is something to
// press: sign in again, choose between two versions, close the paper. Loaded on its own (router.js PARTS.syncchip).
import { h, Fragment } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { t } from '../../i18n/t.js';
import { Icon } from '../../ui/index.js';
import { PARTS } from '../router.js';
import { useSaving } from '../../services/saving.js';
import './lines.js';

const WAIT = 3000;
const SAY = { offline: 'saving.s_offline', signin: 'saving.s_signin', choose: 'saving.cf_title', not: 'saving.s_not' };
// close: the words for an open paper that must be closed to take what changed, or nothing. A press that is needed goes before a plain word about the network.
function trouble(g, close) {
  if (!g.can || !g.email) return null;
  if (g.stop === 'offline' || g.stop === 'signin') return g.stop;
  return g.asks ? 'choose' : close ? 'close' : g.stop === 'not' ? 'not' : null;
}
// Whose two versions: named when there is one student, and names aren't hidden here or on that work.
const whose = (asks, anon) => (asks.length === 1 && !asks[0].part && !asks[0].anon && !anon && (asks[0].student || asks[0].key)) || '';
export function SyncChip({ close, onClose, anon, children = null }) {
  const S = useSaving(), g = S ? S.google() : {}, now = trouble(g, close);
  const [late, setLate] = useState(false), [busy, setBusy] = useState(false), [choice, setChoice] = useState(null);
  useEffect(() => { if (!now) return void setLate(false); const id = setTimeout(() => setLate(true), WAIT); return () => clearTimeout(id); }, [!now]);
  const dialog = choice && <choice.Dialog ask={choice.ask} close={() => setChoice(null)} />;
  if (!now || !(late || now === 'close')) return <>{children}{dialog}</>;
  const name = now === 'choose' && whose(g.asks, anon);
  const text = now === 'close' ? close : name ? t('saving.s_choose', { name }) : t(SAY[now]);
  const press = { choose: async () => { const ask = { asks: g.asks, email: g.email }; setChoice({ Dialog: (await PARTS.setsave()).DriveChoice, ask }); }, close: onClose,
    signin: () => S.signIn().catch(async e => { console.error(e); (await PARTS.setsave()).sayFailed(e); }) }[now];
  const go = async () => { setBusy(true); try { await press(); } catch (e) { console.error(e); } finally { setBusy(false); } };
  const line = <><Icon name="cloud" /><span>{text}</span></>;
  return <><span class="sync-chip" role="status" data-synct={now} data-live={close ? 'pending' : undefined} title={text}>{press ? <button type="button" disabled={busy} onClick={go}>{line}</button> : line}</span>{dialog}</>;
}
