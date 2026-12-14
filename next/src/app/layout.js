import { useEffect, useState } from 'preact/hooks';

// Display choices only. A change of window size must not change how the teacher's work syncs.
export const phoneView = '(max-width:640px), (max-width:1023px) and (pointer:coarse)';
export function useMatches(query) {
  const [matches, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query), update = () => set(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}
