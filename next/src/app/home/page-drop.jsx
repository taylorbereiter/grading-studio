// Student work dropped on a class page or To do, beside a card rather than on one (main.js, router.js PARTS.pagedrop): brought in as
// Home brings it in (home/bring.jsx), for the class whose page it is. A lesson pack or a lesson file still goes to the Planner.
// Loaded with the first such drop, so those pages carry nothing for it.
import { h, Fragment, render } from 'preact';
import { Icon, toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import { PARTS } from '../router.js';
import { fromDrop } from '../dropped.js';
import { lessonDrop } from './drop.jsx';
import '../mark/lines.js';
import '../mark/setup-lines.js';

const PAPER = /\.(zip|pdf|docx?|docm|png|jpe?g|heic|heif|gif|webp|mp4|mov|m4v|webm|mp3|m4a|wav|txt|md)$/i;
let busy = false;
// entries, list: what was dropped, read while the drop lasted. classId: the class page it was dropped on.
export async function dropped(entries, list, classId) {
  if (busy) return;
  try {
    if (await lessonDrop(entries, list)) return (await PARTS.packs()).dropped(list);
    const got = await fromDrop(entries, list);
    if (!got.list.some(x => PAPER.test(x.path))) return;
    const [B, lib] = await Promise.all([PARTS.homebring(), import('../../students/counts.js').then(m => m.readLibrary())]);
    const cls = classId ? (lib.classes || []).find(c => String(c.id) === String(classId)) : undefined;
    busy = true;
    const host = document.body.appendChild(document.createElement('div')), end = () => { busy = false; render(null, host); host.remove(); };
    render(<><div class="hdrop" role="status" data-hdrop="busy"><Icon name="download" /><h2>{t('mark.opening')}</h2></div><B.Bring job={{ got, cls }} onEnd={end} /></>, host);
  } catch (e) { busy = false; console.error(e); toast(t('setup.w_failed')); }
}
