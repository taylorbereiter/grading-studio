// The Return tab's second-level pieces (stage 8, slice D), loaded as a part of their own (router.js PARTS.retcards) so the Return
// screen's own chunk stays small: the check before returning (src/grades.js exportCheckHtml, D-030, D-031), who got theirs early
// (src/app/export.js earlyBox, D-029), what the options have on (optsSay, D-032), the mark key's hint and its link (D-033, D-034),
// the files that weren't in an export, kept until closed (src/exportreport.js exportReport, D-035), pages to rescan (A-023), and what is
// closed under the steps: Ask your assistant (src/tabs.js returnSideHtml, A-020 to A-022).
import { h, Fragment } from 'preact';
import { Button, Card, Icon, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { anonOn } from '../../engines/gdraw.js';
import { shownName } from './who.js';
import { state } from '../../engines/gcore.js';
import './inout-lines.js';
import './setup-lines.js';
import './paper-lines.js';

// The engines' own notes (src/grades.js partNote, disagreeNote) are English; each shape is one line here.
const NOTES = [[/^(\d+) of (\d+) rows scored$/, m => t('inout.rows_scored', { n: m[1], of: m[2] })], [/^(\d+) of (\d+) questions marked in Quick mark$/, m => t('inout.qs_marked', { n: m[1], of: m[2] })],
  [/^Your score is (.+), the Word rubric says (.+)$/, m => t('inout.score_vs_word', { a: m[1], b: m[2] })], [/^Your score is (.+), the paper says (.+)$/, m => t('inout.score_vs_paper', { a: m[1], b: m[2] })]];
const said = s => { for (const [rx, f] of NOTES) { const m = rx.exec(s); if (m) return f(m); } return s; };
// What to look at before returning, one row a student with every reason on it (a student counts once): no paper, not scored, a score that
// disagrees with the paper, a grade read off it to confirm, a file that couldn't be opened. left: files with no marks that aren't going back.
export function needs(E) {
  const c = E.check(), rows = new Map(), add = (o, text, sheet) => { if (!rows.has(o.i)) rows.set(o.i, { i: o.i, name: o.name, why: [] }); rows.get(o.i).why.push({ text, sheet }); };
  const other = new Set([...c.noPaper, ...c.doubts].map(o => o.i));   // those reasons say why there's no score
  for (const o of c.noPaper) add(o, t('inout.r_ck_nopaper'));
  for (const o of c.unfinished) if (o.part || !other.has(o.i)) add(o, o.part ? t('inout.r_ck_partial', { what: said(o.part) }) : t('setup.i_not_scored'));
  for (const o of c.disagree) add(o, said(o.note));
  for (const o of c.doubts) add(o, o.many ? t('inout.r_ck_many', { n: o.many }) : t('inout.r_ck_is', { v: o.said }), true);
  for (const o of c.unmarked) if (o.bad) add(o, (o.fname ? o.fname + ': ' : '') + t('inout.r_ck_bad'));
  const left = E.staying(c.unmarked.filter(o => !o.bad));
  return { rows: [...rows.values()].sort((a, b) => a.i - b.i), left, n: new Set([...rows.keys(), ...left.map(o => o.i)]).size };
}
// Open the first time, and closed for as long as she leaves it closed. A name opens that student; a grade to confirm opens the grade
// sheet, where it is confirmed (with names hidden it opens the student instead, as the current app does).
const shut = new Set();
export function Check({ need, id, onOpen, onSheet, onSend }) {
  const { rows, left, n } = need;
  if (!n) return <p class="xchk ok" id="xCheck" data-xcheck="ok">✓ {t('inout.r_ck_ok')}</p>;
  const who = o => <button type="button" class="link" data-raw data-chk={o.i} onClick={() => onOpen(o.i)}>{o.name}</button>;
  return <details class="xchk" id="xCheck" data-xcheck={n} open={!shut.has(id)} onToggle={e => { shut[e.currentTarget.open ? 'delete' : 'add'](id); }}><summary><Icon name="chr" /><b>{t('inout.r_ck_h', { n })}</b></summary>
    {rows.length > 0 && <ul class="ckrows">{rows.map(o => <li data-ckrow={o.i}>{who(o)} <span>{o.why.map((w, k) => <>{k > 0 && ' · '}{w.sheet && !anonOn() ? <button type="button" class="link" onClick={onSheet} data-chksheet>{w.text}</button> : w.text}</>)}</span></li>)}</ul>}
    {left.length > 0 && <div class="ckleft" data-group="unmarked"><p><b>{t('inout.r_ck_unmarked', { n: left.length })}</b> <Button size="sm" onClick={onSend} data-cksend>{t('inout.r_ck_send')}</Button></p>
      <ul>{left.map(o => <li>{who(o)}{o.fname && <span data-raw> {o.fname}</span>}</li>)}</ul></div>}
  </details>;
}
export const Step = ({ n, title, children }) => <section class="rtstep" data-rtstep={n}><h3><span class="rtn">{n}</span>{title}</h3><div class="rtbody">{children}</div></section>;
// What is used now and then, closed until she wants it; the line says what is in it. Open stays open while she goes between tabs.
let waysOpen = false;
export function Ways({ titles, children }) {
  return <details class="rtways" open={waysOpen} onToggle={e => { waysOpen = e.currentTarget.open; }} data-rtways><summary><Icon name="chr" /><b>{t('inout.r_other')}</b><span class="mute">{titles.filter(Boolean).join(' · ')}</span></summary><div class="rtside">{children}</div></details>;
}

// The names of who got theirs early (first four), and what the box does for them.
export function Early({ early, on }) {
  const b = state().batch, names = early.slice(0, 4).map(st => shownName(st, b.students.indexOf(st))).join(', ');
  return <p class="hint mute" data-xearly>{early.length > 4 ? t('inout.r_early_more', { names, n: early.length - 4 }) : t('inout.r_early_who', { names })} {t(on ? 'inout.r_early_untick' : 'inout.r_early_again')}</p>;
}

// What a student is handed, in a sentence, and the rest of what the options have on, so she needn't open them to know.
export function getsSay(o, p) {
  return t(o.one ? 'inout.r_gets_one' : 'inout.r_gets_each', { list: [o.fb && 'inout.r_on_fb', 'inout.r_on_paper', o.key && p.nKey > 0 && 'inout.r_on_key'].filter(Boolean).map(k => t(k)).join(', ') });
}
export function optsSay(o, p) {
  const { keep, sheet, dpi } = o, nn = !!o.nonames, on = [[keep && !nn, 'inout.r_on_folders'], [nn, 'inout.r_on_nonames'], [o.names && !nn, 'inout.r_on_names'], [sheet && !nn, 'inout.r_on_sheet'], [o.edit && !nn, 'inout.r_on_edit'], [o.key && !p.nKey, 'inout.r_on_key'], [o.all, 'inout.r_on_all'], [dpi > 150, 'inout.r_on_sharp']].filter(x => x[0]).map(x => t(x[1]));
  return t('inout.r_opts_say', { list: on.length ? on.join(', ') : t('inout.r_on_none') });
}

// How many files get a mark key, and the way to change what each mark means (Settings, Marking).
export function KeyHint({ p, onChange }) {
  const k = p.nKey, say = !k ? t('inout.r_key_none') : k === p.files ? (k === 1 ? t('inout.r_key_one') : t('inout.r_key_all', { n: k })) : t('inout.r_key_some', { n: k, of: p.files });
  return <p class="hint mute" data-xkeysay>{say} <button type="button" class="link" onClick={onChange} data-mkey>{t('inout.r_key_change')}</button></p>;
}

// One student's files made and saved (the Return tab's card, and ⋯ under the score), with what was saved, and any file that couldn't be
// made (onFails lists them; without it a message does). With names hidden the message says the paper's number: the file is named for
// the student.
export async function saveOne(E, st, name, onFails) {
  if (E.exporting()) return toast(t('setup.r_busy'));
  try {
    const x = await E.exportOne(st);
    if (x.none) return toast(t('setup.r_one_nothing', { name }));
    if (x.n) { E.saveFile(x.name, x.blob); toast(x.n > 1 ? t('setup.r_one_zip', { n: x.n }) : anonOn() ? t('setup.r_one_anon', { name }) : t('setup.r_one_saved', { name: x.name })); }
    if (x.failed.length) (onFails || failSay)(x.failed);
  } catch (er) { console.error(er); toast(t('setup.r_wrong', { why: er.message || String(er) })); }
}

// The files an export left out and why. Stays until she closes it; with names hidden, the paper's number and not the file's name.
const failWho = x => anonOn() && x.st ? shownName(x.st, state().batch.students.indexOf(x.st)) : x.path, failWhy = x => anonOn() ? x.why.replace(/ \(.*$/s, '') : x.why;
export const failSay = failed => toast(t('setup.r_failed', { n: failed.length, list: failed.map(x => failWho(x).split('/').pop() + ' (' + failWhy(x) + ')').join(', ') }), { ms: 8000 });
export function Fails({ failed, onClose, id = 'xFails' }) {
  return <div class="xfails" id={id} role="alert"><b>{t('inout.r_fails', { n: failed.length })}</b>
    <ul>{failed.map(x => <li data-raw>{t('inout.r_fail_row', { who: failWho(x), why: failWhy(x) })}</li>)}</ul>
    <Button size="sm" variant="quiet" onClick={onClose} data-xfailsclose>{t('common.close')}</Button></div>;
}

// Ask your assistant (optional): papers with names covered, marks only, and bringing its feedback back. Each opens Share at that step.
export const askTitle = ai => t('inout.r_ai_h', { ai: ai || t('assistant.generic') });   // ai: the assistant's name, from mark.jsx (services/assistant.js)
export function AskCard({ onShare, ai }) {
  ai = ai || t('assistant.generic');
  const row = (title, sub, k, label) => <div class="rtrow"><span><b>{title}</b><small class="mute">{sub}</small></span><Button size="sm" onClick={() => onShare(k)} data-rtask={k}>{label}</Button></div>;
  return <Card title={<>{askTitle(ai)} <span class="mute">{t('inout.r_ai_opt')}</span></>} id="rtClaude">
    {row(t('inout.r_ai_papers'), t('inout.r_ai_papers_s'), 'papers', t('paper.cc_title'))}
    {row(t('paper.sh_marks'), t('inout.r_ai_marks_s'), 'marks', t('inout.r_ai_marks_b'))}
    {row(t('inout.r_ai_back', { ai }), t('inout.r_ai_back_s'), 'back', t('inout.r_ai_back_b'))}
  </Card>;
}

// Pages flagged for a rescan, and Show, which lists them (the marking screen's Rescans list).
export function RescanCard({ list, onShow }) {
  if (!list.length) return null;
  const from = new Set(list.map(x => x.i)).size;
  return <div class="rtrow" id="rtRescan"><span><b>{t('inout.r_rs_n', { n: list.length })}</b><small class="mute">{t('inout.r_rs_from', { n: from })}</small></span>
    <Button size="sm" onClick={onShow} data-rtask="rescan">{t('inout.r_ck_show')}</Button></div>;
}
