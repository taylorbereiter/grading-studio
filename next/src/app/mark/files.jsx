// The files on a paper that aren't pages or Word (src/app/bringin.js textCard and otherCard): a text file shown as its words, and any
// other file with the current app's plain words for why it can't be shown here (engines/greport.js troubleOf), with Download.
// Loaded as a part of its own (router.js PARTS.files) the first time such a file opens.
import { h, Fragment } from 'preact';
import { Button, Icon, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import * as R from '../../engines/greport.js';
import { PARTS } from '../router.js';
import { fileLabel, fileTag } from './anonfile.js';
import { blobOf } from './far.js';
import { anonOn, anonRx, scrub } from '../../engines/gdraw.js';
import './setup-lines.js';
import './video-lines.js';
import './inout-lines.js';

const download = f => Promise.all([PARTS.outEngine(), blobOf(f)]).then(([E, b]) => E.saveFile(f.name, b)).catch(e => { if (e && e.why === 'off') toast(t('video.off'), { ms: 8000 }); else console.error(e); });
// While names are hidden a text file's words show with the student's names covered, as an assistant's copy covers them (it is only
// shown here, never written back).
export function FileCard({ st, f }) {
  const name = fileLabel(st, f.name), tag = fileTag(st, f.path);
  if (f.kind === 'text' && f.data) return <div class="docx" data-file={tag}>
    <div class="fhead"><span class="nm" data-raw>{name}</span><span class="mute">{t('setup.f_text')}</span><span class="grow" /><Button size="sm" variant="quiet" onClick={() => download(f)}>{t('setup.wd_download')}</Button></div>
    <div class="dpage ftext" data-raw>{st && anonOn() ? scrub(R.textOf(f), anonRx(st)) : R.textOf(f)}</div></div>;
  const why = R.troubleText(R.troubleOf(f)) || t('setup.f_cant');
  return <div class="fcard other" data-file={tag}><Icon name="file" />
    <div class="grow"><b data-raw>{name}</b><p>{why}{f.hurt && (Object.values(f.marks || {}).some(a => a.length) || !!f.hand) && ' ' + t('inout.f_marks_kept')} {t('setup.f_score')}{f.added && ' ' + t('inout.f_goes_back')}</p></div>
    {f.data && <Button size="sm" onClick={() => download(f)}>{t('setup.wd_download')}</Button>}</div>;
}
