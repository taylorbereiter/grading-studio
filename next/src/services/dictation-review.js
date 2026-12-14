// Only check the dictated span. No installation, prompting, remote fallback, or general rewrite API.
const pairs = ['am is are', 'was were', 'has have', 'do does', 'its it’s', 'there their they’re', 'your you’re', 'to too two', 'then than'];
const words = s => s.toLowerCase().replace(/'/g, '’').match(/[\p{L}’]+|[^\s]/gu) || [];
// Show one small, explainable change at a time. Reject paraphrases, changes to numbers, and tone edits.
export function mechanical(from, to) {
  const a = words(from), b = words(to);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = a.length, k = b.length;
  while (j > i && k > i && a[j - 1] === b[k - 1]) { j--; k--; }
  if (j === i + 1 && k === i) return i > 0 && a[i] === a[i - 1] && /^\p{L}/u.test(a[i]);
  if (j === i && k === i + 1) return /^(a|an|the|to|of|is|are|was|were|has|have)$/.test(b[i]);
  if (j !== i + 1 || k !== i + 1) return false;
  const x = a[i], y = b[i];
  return pairs.some(group => group.split(' ').includes(x) && group.split(' ').includes(y))
    || (/^[a-z]{3,}$/.test(x) && (x + 's' === y || y + 's' === x));
}

export async function suggestion(api, text, lang) {
  if (!/^en(-|$)/i.test(lang) || !api?.availability || !api.create || !text.trim()) return;
  const options = { expectedInputLanguages: ['en'] };
  let session;
  try {
    if (await api.availability(options) !== 'available') return;
    session = await api.create(options);
    const { correctedInput } = await session.proofread(text);
    if (typeof correctedInput === 'string' && mechanical(text, correctedInput)) return correctedInput.trim();
  } catch { /* optional, even on browsers exposing the experimental API */ }
  finally { session?.destroy?.(); }
}
