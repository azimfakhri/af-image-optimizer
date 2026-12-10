import { useCallback, useState } from 'react';
import type { SettingsView } from './lib/simpleView';

const KEY = 'af-image-optimizer:view';

function read(): SettingsView {
  try {
    return localStorage.getItem(KEY) === 'advanced' ? 'advanced' : 'simple';
  } catch {
    return 'simple';
  }
}

/**
 * Which settings view to show. It never changes the settings, so switching doesn't re-encode. The site defaults to
 * Simple and remembers the choice. Embeds default to Advanced, as they always showed it, and don't touch storage,
 * because a web component's `localStorage` is the host page's.
 */
export function useSettingsView(embedded: boolean | undefined, initial: SettingsView | undefined) {
  const [view, setView] = useState<SettingsView>(() => (embedded ? (initial ?? 'advanced') : read()));
  const choose = useCallback(
    (next: SettingsView) => {
      setView(next);
      if (embedded) return;
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* storage unavailable */
      }
    },
    [embedded],
  );
  return [view, choose] as const;
}
