// Where to click for a score stamp is said the first time only, and remembered: said for every stamp, the messages piled up over the paper.
import { prefs } from '../../students/prefs.js';
import { toast } from '../../ui/index.js';
import { t } from '../../i18n/t.js';
import './lines.js';
export function sayWhere() { if (!prefs.get('gs.stampSeen')) { prefs.set('gs.stampSeen', 1); toast(t('mark.stamp_where')); } }
