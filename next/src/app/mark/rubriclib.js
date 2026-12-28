// The rubric's copies are put on the papers by the engine (gopen.js applyRubricPage), which counts the pages of a PDF rubric with
// pdf-lib. It is loaded first here: without it a PDF rubric that is in this browser reads as one that isn't.
import { use, state } from '../../engines/gcore.js';
import { PARTS } from '../router.js';
import * as E from '../../engines/gopen.js';

export async function putRubricOn(only) {
  const rp = state().setup.rubricPage;
  if (rp && !state().PDFLib && !/\.(docx|docm|dotx|dotm)$/i.test(rp.name || '')) use({ PDFLib: await PARTS.pdflib() });
  return E.applyRubricPage(only);
}
