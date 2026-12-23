// Settings: the frame with its groups (the feature list's "Settings > …" homes). Display (theme, language, the sample) and About
// and updates work now; the others arrive with the screens that use them and say so.
import { h, Fragment } from 'preact';
import { NavItem, ListRow, Icon, ThemePicker, Select, Button, Card, Segmented, Dialog, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { href, PARTS, current as currentRoute } from '../router.js';
import { usePart } from '../parts.js';
import { useMatches } from '../layout.js';
import { currentLook, saveLook, onLook } from '../../services/theme.js';
import { useState, useEffect } from 'preact/hooks';
import { goNew } from '../old-routes.js';
import { LANGUAGES, savedLanguage, saveLanguage, langMissed } from '../language.js';
import { sampleOn, enterSample, leaveSample } from '../sample.js';
import { useUpdate } from '../update.js';
import { TimetableSettings } from './settings-plan.jsx';
import './settings-lines.js';

export const GROUPS = [['classes', 'people', 'settings.classes'], ['timetable', 'cal', 'settings.timetable'], ['grading', 'grades', 'settings.grading'], ['marking', 'pen', 'settings.marking'],
  ['focus', 'timer', 'settings.focus'], ['ai', 'assist', 'settings.ai'], ['saving', 'cloud', 'settings.saving'], ['display', 'sun', 'settings.display'], ['about', 'info', 'settings.about']];

// The grading settings load with their pages, not with Settings (PARTS.setgrade): their part brings the grading engines.
// Focus and goals load with their page too (PARTS.setfocus): the timer's engine comes with them.
// The rest of each page (PARTS.setmore), after what is already there.
function MorePart({ name }) { const P = usePart('setmore'); if (!P) return null; const C = P[name]; return <C />; }
// A page made of more than one part comes in whole, once every part has arrived. Drawn one by one, a part arriving above another
// pushed what she was about to press down from under the pointer (Settings > Classes: the class list came in above Email opens in).
function Parts({ names, draw }) {
  const [P, setP] = useState(null);
  useEffect(() => { Promise.all(names.map(n => PARTS[n]())).then(setP, e => console.error(e)); }, []);
  return P ? draw(...P) : null;
}
function SavePart() { const P = usePart('setsave'); return P ? <P.SavingSettings /> : null; }
function FocusPart() { const P = usePart('setfocus'); return P ? <P.FocusSettings /> : null; }
function Display() {
  const [look, setLook] = useState(currentLook()), [lang, setLang] = useState(savedLanguage());
  useEffect(() => onLook(setLook), []);
  const pick = n => { if (!saveLook(n)) toast(t('look.not_kept')); };
  const pickLang = v => { if (saveLanguage(v)) setLang(v); else toast(t('settings.not_kept')); };
  return <>
    <Card title={t('look.title')}><p class="mute">{t('settings.theme_about')}</p><ThemePicker value={look} onPick={pick} /></Card>
    <Card>
      <Select label={t('settings.language')} options={LANGUAGES.map(([v, label]) => ({ value: v, label }))} value={lang} onChange={pickLang} data-raw />
      {langMissed() && <p class="mute" data-stlangmiss>{t('settings.lang_miss', { name: (LANGUAGES.find(l => l[0] === langMissed()) || [])[1] })}</p>}
    </Card>
    <Card title={t('sample.title')}><p class="mute">{sampleOn() ? t('sample.text') : t('sample.about')}</p>
      {sampleOn() ? <Button onClick={leaveSample}>{t('sample.leave')}</Button> : <Button onClick={() => { if (!enterSample()) toast(t('sample.cant')); }}>{t('sample.open')}</Button>}</Card>
  </>;
}
// Which version this device opens at the main address: the previous one, whole at classic/ beside this one on the same saved work
// (build.js writes it), or this one. gsc.opensIn is the device's alone, never synced or carried; the root page reads it before
// anything loads (next/build.js rootHead). The control shows what is kept, even on a visit opened with ?new.
const OPENS_IN = 'gsc.opensIn';
function classicTarget() {
  const r = currentRoute();
  if (r.chunk === 'calendar' || r.chunk === 'library') return 'classic/planner.html#week';
  if (r.chunk === 'lesson' && r.params.id) return 'classic/planner.html#lesson/' + encodeURIComponent(r.params.id);
  if (r.chunk === 'class' && r.params.id && r.params.id !== 'new' && r.params.id !== '-') return 'classic/#/class/' + encodeURIComponent(r.params.id);
  if (r.chunk === 'mark' && r.params.id) return 'classic/#/a/' + encodeURIComponent(r.params.id.replace(/^gs\.b\./, ''));
  return 'classic/';
}
export function OpensIn({ kind = 'about' } = {}) {
  const [v, setV] = useState(() => { try { return localStorage.getItem(OPENS_IN) === 'classic' ? 'classic' : 'new'; } catch { return 'new'; } });
  const pick = to => {
    try { if (to === 'classic') localStorage.setItem(OPENS_IN, 'classic'); else localStorage.removeItem(OPENS_IN); } catch { toast(t('settings.not_kept')); return; }
    setV(to); if (to === 'classic') location.assign(classicTarget());
  };
  const tag = kind === 'about' ? { 'data-opens-in': '' } : { 'data-switch-in': '' };
  return <div class="field opensin" {...tag}><span class="lbl">{t('update.opens_in')}</span>
    <Segmented label={t('update.opens_in')} value={v} onChange={pick} options={[{ value: 'new', label: t('update.opens_new') }, { value: 'classic', label: t('update.opens_previous') }]} />
    <span class="hint">{t('update.opens_text')}</span></div>;
}
export function VersionDialog({ open, onClose }) {
  const u = useUpdate();
  return <Dialog open={open} title={t('app.name')} onClose={onClose} actions={<Button variant="primary" onClick={onClose}>{t('common.close')}</Button>}>
    <p class="mute">{u.current ? t('update.current', { v: u.current }) : t('update.not_kept')}</p>
    <OpensIn kind="switch" />
  </Dialog>;
}
function About() {
  const u = useUpdate(), standalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
  return <><Card title={t('settings.about')}>
    <p>{u.current ? t('update.current', { v: u.current }) : t('update.not_kept')}</p>
    <p role="status" data-updsays>{u.waiting ? t('update.ready_v', { v: u.waiting }) : u.progress ? (u.progress.of ? t('update.getting_n', { v: u.progress.v, n: u.progress.done, of: u.progress.of }) : t('update.getting', { v: u.progress.v }))
      : u.checking ? t('update.checking') : u.checked === 'ok' ? t('update.newest', { v: u.current }) : u.checked === 'offline' ? t('update.offline') : u.checked === 'site' ? t('update.failed') : ''}</p>
    <div class="row gap">{u.waiting ? <Button variant="primary" onClick={u.apply}>{t('update.now')}</Button> : <Button onClick={u.check} disabled={u.checking} data-updcheck>{t('update.check')}</Button>}</div>
    <Segmented label={t('update.mode')} value={u.mode} onChange={u.setMode} options={[{ value: 'ask', label: t('update.mode_ask') }, { value: 'auto', label: t('update.mode_auto') }]} />
    <OpensIn />
  </Card>
  <Card title={t('settings.install_h')}>
    <p class="mute">{t(standalone || u.installed ? 'settings.install_done' : 'settings.install_about')}</p>
    {u.install && <Button onClick={u.installApp} data-install>{t('settings.install')}</Button>}
  </Card></>;
}
export default function Settings({ route }) {
  // On a phone the groups are a page of their own, one to a row, and each group's page has the way back to them.
  const narrow = useMatches('(max-width:640px)');
  const g = GROUPS.find(x => x[0] === route.params.group) || GROUPS.find(x => x[0] === 'display');
  // a page of the previous version's Settings (#/settings/claude…): the group with those settings now (old-routes.js)
  useEffect(() => { if (route.params.group && g[0] !== route.params.group) goNew(); }, [route.path]);
  if (narrow && !route.params.group) return <div class="page">
    <header class="ph"><h1>{t('nav.settings')}</h1></header>
    <nav aria-label={t('nav.settings')}><ul class="list setlist">{GROUPS.map(([id, icon, line]) => <li><ListRow icon={icon} title={t(line)} href={href('settings', id)} end={<Icon name="chr" />} /></li>)}</ul></nav>
    <p class="mute setsay">{t('settings.about_page')}</p>
  </div>;
  return <div class="page">
    {narrow ? <header class="ph setph"><a class="back" href={href('settings')} data-setback><Icon name="chl" size="sm" />{t('nav.settings')}</a><h1>{t(g[2])}</h1></header>
      : <header class="ph"><h1>{t('nav.settings')}</h1><p>{t('settings.about_page')}</p></header>}
    <div class="setg">
      {!narrow && <nav class="setnav" aria-label={t('nav.settings')}>{GROUPS.map(([id, icon, line]) => <NavItem icon={icon} label={t(line)} href={href('settings', id)} current={id === g[0]} />)}</nav>}
      <section class="setbody" aria-label={t(g[2])}>
        {!narrow && <h2 class="h2">{t(g[2])}</h2>}
        {g[0] === 'display' ? <><Display /><MorePart name="DisplayMore" /></> : g[0] === 'about' ? <About /> : g[0] === 'timetable' ? <TimetableSettings />
          : g[0] === 'grading' ? <Parts key="grading" names={['setgrade', 'setmore']} draw={(G, M) => <><G.GradingSettings /><M.GradingMore /></>} />
          : g[0] === 'marking' ? <Parts key="marking" names={['setgrade', 'setmore']} draw={(G, M) => <><G.MarkingSettings /><M.MarkingMore /></>} />
          : g[0] === 'focus' ? <FocusPart /> : g[0] === 'classes' ? <Parts key="classes" names={['setclasses', 'setgrade', 'setmore']} draw={(C, G, M) => <><C.ClassList /><G.ClassesSettings /><M.ClassesMore /><M.ClassesSetup /></>} /> : g[0] === 'ai' ? <MorePart name="AiSettings" /> : <SavePart />}
      </section>
    </div>
  </div>;
}
