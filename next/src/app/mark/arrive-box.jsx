// What could not be settled by name when papers came in (mark/arrive.js plan, mark/open.js sortOut): which of the folder's assignments
// this is, and who the few unsure papers are from. Everyone matched is one line, there to open and change; nothing is kept until
// Bring in. Loaded with the opening step only (router.js PARTS.arrive).
import { h, Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { Button, Dialog, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { libs } from './paper.js';
import './arrive-lines.js';

// ask: { plan, cls, title, pick, to, cards, card, done }. cards: the assignments they could be for, when nobody has said (Home).
// done({ to, only, card }) or done(null).
export function ArriveBox({ ask }) {
  const { plan: p, cls, title, done, cards, other } = ask, names = cls.names, [card, setCard] = useState(ask.card || '');
  const [to, setTo] = useState(ask.to), [set, setSet] = useState(p.sets.length ? (ask.pick < 0 ? 0 : ask.pick) : -1);
  const only = set >= 0 && set < p.sets.length ? new Set(p.sets[set].files) : null;
  const inSet = g => g.files.filter(k => !only || only.has(k)).length;
  const rows = p.groups.map((g, k) => ({ g, k, n: inSet(g) })).filter(r => r.n || !r.g.sure);
  const ask1 = rows.filter(r => !r.g.sure && (r.n || !only)), sure = rows.filter(r => r.g.sure);
  const files = rows.reduce((n, r) => n + (to[r.k] ? r.n : 0), 0), got = new Set(rows.filter(r => r.n && to[r.k]).map(r => to[r.k])), none = names.filter(n => !got.has(n));
  const why = g => (g.i >= 0 ? t('arrive.likely') : g.who.length > 1 ? t('arrive.two', { names: g.who.slice(0, 3).map(i => names[i]).join(', ') }) : t('arrive.not_on'));
  const row = ({ g, k, n }) => <tr data-arrow={k}>
    <td class="bf-path"><span data-raw>{g.label}</span>{n > 1 && <span class="mute"> · {t('arrive.files', { n })}</span>}</td>
    <td><span class="selwrap"><select class="input" aria-label={t('arrive.to_for', { name: g.label })} value={to[k] == null ? '' : to[k]} onChange={e => { const v = e.currentTarget.value; setTo(l => l.map((x, j) => (j === k ? v || null : x))); }} data-arto={k}>
      {!names.includes(g.label) && <option value={g.label}>{t('arrive.new', { name: g.label })}</option>}
      {names.map(x => <option value={x}>{x}</option>)}
      <option value="">{t('arrive.leave')}</option></select></span></td>
    <td>{!g.sure && <span class="bf-tag warn">{why(g)}</span>}</td></tr>;
  const table = l => <table class="bf-t"><thead><tr><th>{t('arrive.from')}</th><th>{t('arrive.to')}</th><th /></tr></thead><tbody>{l.map(row)}</tbody></table>;
  return <Dialog open title={t(cards.length || p.sets.length ? 'arrive.t_set' : 'arrive.t_check')} onClose={() => done(null)}
    actions={<><Button onClick={() => done(null)} data-arcancel>{t('common.cancel')}</Button><Button variant="primary" disabled={!files} onClick={() => done({ to, only, card })} data-argo>{t('arrive.go', { n: files })}</Button></>}>
    <div class="mk-bf" data-arrive>
      {other && <p class="ar-warn" role="note" data-arother>{t('arrive.other_cls', { other, cls: cls.name })}</p>}
      {sure.length > 0 && <p data-armatched>{t('arrive.matched', { n: sure.length, cls: cls.name })}</p>}
      {cards.length > 0 && <label class="ar-set"><span>{t('arrive.card')}</span>
        <span class="selwrap"><select class="input" value={card} onChange={e => setCard(e.currentTarget.value)} data-arcard>
          <option value="">{t('arrive.card_none')}</option>{cards.map(x => <option value={x.id}>{x.name}</option>)}</select></span></label>}
      {p.sets.length > 0 && <label class="ar-set"><span data-raw>{title ? t('arrive.sets_for', { name: title }) : t('arrive.sets')}</span>
        <span class="selwrap"><select class="input" value={String(set)} onChange={e => setSet(+e.currentTarget.value)} data-arset>
          {p.sets.map((s, k) => <option value={String(k)}>{t('arrive.set_opt', { name: s.name, n: s.n })}</option>)}
          <option value={String(p.sets.length)}>{t('arrive.set_all')}</option></select></span></label>}
      {ask1.length > 0 && <><p><b>{t('arrive.ask', { n: ask1.length })}</b></p>{table(ask1)}</>}
      {none.length > 0 && none.length < names.length && <p class="mute" data-raw data-arnone>{t('arrive.none_from', { names: none.join(', ') })}</p>}
      {sure.length > 0 && <details data-arall><summary>{t('arrive.see_all', { n: sure.length })}</summary>{table(sure)}</details>}
    </div>
  </Dialog>;
}
// The assignment has papers already, and these leave most of its students out (mark/open.js lateFor): added to them, or instead of them.
// ask: { name, n, have, missing, done }. done('add' | 'over' | null).
export function MoreBox({ ask }) {
  const { name, n, have, done } = ask;
  return <Dialog open title={t('arrive.t_more', { name })} onClose={() => done(null)}
    actions={<><Button onClick={() => done(null)}>{t('common.cancel')}</Button><Button onClick={() => done('over')} data-arover>{t('arrive.more_over')}</Button><Button variant="primary" onClick={() => done('add')} data-aradd>{t('arrive.more_add')}</Button></>}>
    <div data-armore><p data-raw>{t('arrive.more_n', { n, name, have: t('arrive.more_have', { n: have }) })}</p>
      <p>{t('arrive.more_what')}</p><p class="mute">{t('arrive.more_else')}</p></div>
  </Dialog>;
}
// How many pages a PDF has; none for one that won't open, which comes in as it always has and says so itself.
export async function pagesIn(data) {
  try { const doc = await (await libs()).getDocument({ data: data.slice(), isEvalSupported: false }).promise, n = doc.numPages; doc.destroy(); return n; } catch { return 0; }
}
// One PDF of several pages, named after nobody on a roster (mark/open.js wholeClass): one student's, or a scan of everyone's to split?
// ask: { name, n, done }. done('split' | 'one' | null).
export function ScanBox({ ask }) {
  const { name, n, done } = ask;
  return <Dialog open title={t('arrive.sc_t')} onClose={() => done(null)}
    actions={<><Button onClick={() => done('one')} data-scone>{t('arrive.sc_one')}</Button><Button variant="primary" onClick={() => done('split')} data-scsplit>{t('arrive.sc_split')}</Button></>}>
    <p data-raw data-scask>{t('arrive.sc_say', { name, n })}</p>
  </Dialog>;
}
// What to say once they are in, or why nothing came.
export function said(r) {
  if (r.bad) zipSaid('bad');
  if (r.lost) return toast(t('arrive.lost', { n: r.lost }), { ms: 12000 });
  if (r.sorted && !r.bad) toast(t('arrive.done', { n: r.sorted.students }), { ms: 6000 });
}
export const zipSaid = kind => toast(t(kind === 'bad' ? 'arrive.zip_bad' : 'arrive.zip_packed'), { ms: 12000 });
