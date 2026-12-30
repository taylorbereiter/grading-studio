// Stored videos (Settings > Saving and sync): how much of this browser's room Grading Studio uses, the videos of each download kept
// here, and taking the chosen ones out. Marks, scores, comments and transcripts are other records and stay (students/write.js
// dropVideos). Nothing is looked up until she asks, and nothing goes without a second yes, since it can't be undone here.
import { h, Fragment } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { Card, Button, Checkbox, Dialog, toast } from '../../ui/index.js';
import { t, num } from '../../i18n/t.js';
import { sampleOn } from '../sample.js';
import { papers, meta, videos, library } from '../../students/index.js';
import { isFar, sizeOf } from '../../students/videobits.js';
import './lines.js';
import '../mark/video-lines.js';

const DRIVE = 'drive';
const size = b => (b >= 1e9 ? t('video.vr_gb', { n: num(b / 1e9, { maximumFractionDigits: 1 }) }) : t('file.mb', { n: num(Math.max(1, Math.round(b / 1e6))) }));
// One download's record at a time: together they can be more than the computer's memory.
async function look() {
  const rows = [], cls = new Map();
  for (const c of (library.json(null) || {}).classes || []) for (const u of c.units || []) for (const it of u.items || []) if (it.batchId) cls.set(it.batchId, c.name);
  for (const k of await papers.keys()) {
    if (String(k).includes('|')) continue;
    const rec = await papers.get(k), vids = ((rec && rec.entries) || []).filter(e => e && !e.off && isFar(e.path, sizeOf(e)));
    if (vids.length) { const m = (await meta.get(k)) || {}; rows.push({ id: k, name: m.name || rec.label || '', cls: cls.get(k) || '', n: vids.length, bytes: vids.reduce((a, e) => a + sizeOf(e), 0), scored: m.scored || 0, of: m.n || 0 }); }
  }
  rows.sort((a, b) => b.bytes - a.bytes);
  // a Drive video downloaded to play without internet ("d-" and its Drive id): it still plays from Drive
  const ids = (await videos.keys()).filter(k => /^d-/.test(k)); let bytes = 0;
  for (const k of ids) bytes += ((await videos.get(k)) || {}).size || 0;
  if (ids.length) rows.push({ id: DRIVE, ids, n: ids.length, bytes });
  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate().catch(() => null) : null;
  return { rows, used: est && est.usage };
}
function Room({ onClose }) {
  const [got, setGot] = useState(null), [on, setOn] = useState({}), [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { look().then(setGot, e => { console.error(e); toast(t('video.vr_cant')); onClose(); }); }, []);
  const rows = got ? got.rows : [], pick = rows.filter(r => on[r.id]), total = pick.reduce((a, r) => a + r.bytes, 0);
  const go = async () => {
    setBusy(true); let went = 0, bad = false;
    const W = await import('../../students/write.js');
    for (const r of pick) {
      try { if (r.id === DRIVE) { for (const k of r.ids) await W.dropVideo(k); went += r.bytes; } else went += await W.dropVideos(r.id); }
      catch (e) { console.error(e); bad = true; }
    }
    toast(bad ? t('video.vr_fail') : t('video.vr_done', { size: size(went) }), { ms: 8000 }); onClose();
  };
  if (sure) return <Dialog open title={t('video.vr_q', { size: size(total) })} onClose={busy ? () => {} : () => setSure(false)}
    actions={<><Button disabled={busy} onClick={() => setSure(false)}>{t('common.cancel')}</Button><Button variant="primary" disabled={busy} onClick={go} data-vrsure>{t(busy ? 'video.vr_busy' : 'video.vr_ok')}</Button></>}>
    <p class="sv-warn"><b>{t('video.vr_first')}</b></p><p>{t('video.vr_text')}</p></Dialog>;
  return <Dialog open title={t('video.vr_h')} onClose={onClose}
    actions={<><Button onClick={onClose}>{t('common.close')}</Button>{rows.length > 0 && <Button variant="primary" disabled={!pick.length} onClick={() => setSure(true)} data-vrgo>{pick.length ? t('video.vr_go', { size: size(total) }) : t('video.vr_ok')}</Button>}</>}>
    <div data-vrlist>
      {!got ? <p class="hint">{t('video.vr_reading')}</p> : <>
        {got.used > 0 && <p data-vrused>{t('video.vr_using', { size: size(got.used) })}</p>}
        {!rows.length ? <p class="hint" data-vrnone>{t('video.vr_none')}</p> : <ul class="sv-list">{rows.map(r => <li data-vrrow={r.id}>
          <Checkbox label={<span>{r.id === DRIVE ? t('video.vr_drive') : <span data-raw>{r.name || t('saving.gb_asg')}{r.cls && ' · ' + r.cls}</span>}</span>} checked={!!on[r.id]} onChange={v => setOn(o => ({ ...o, [r.id]: v }))} />
          <span class="mute">{t('video.vr_n', { n: r.n, size: size(r.bytes) })}{r.of > 0 && ' · ' + t('video.vr_scored', { n: r.scored, of: r.of })}</span></li>)}</ul>}</>}
    </div></Dialog>;
}
export function RoomCard() {
  const [open, setOpen] = useState(false);
  if (sampleOn()) return null;
  return <Card title={t('video.vr_h')} data-svroom>
    <p class="mute">{t('video.vr_about')}</p>
    <p><Button onClick={() => setOpen(true)} data-vropen>{t('video.vr_find')}</Button></p>
    {open && <Room onClose={() => setOpen(false)} />}
  </Card>;
}
