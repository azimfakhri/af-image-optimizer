import { useCallback, useEffect, useState } from 'react';
import { MAX_SAVED_PRESETS, makePreset, mergePresets, parsePresetFile, parseStoredPresets, serializePresets } from './lib/savedPresets';
import type { Preset, Settings } from './lib/presets';

const KEY = 'af-image-optimizer:presets';

function read(): Preset[] {
  try {
    return parseStoredPresets(localStorage.getItem(KEY) ?? '');
  } catch {
    return [];
  }
}

function write(presets: Preset[]): void {
  try {
    if (presets.length) localStorage.setItem(KEY, serializePresets(presets));
    else localStorage.removeItem(KEY);
  } catch {
    throw new Error("Couldn't save: this browser is blocking or out of site storage.");
  }
}

/**
 * Presets saved in this browser. Site only: pass `enabled = false` in embeds, where `localStorage` belongs to the host
 * page (web component) or may be partitioned (iframe), and nothing is read or written.
 */
export function useSavedPresets(enabled: boolean) {
  const [presets, setPresets] = useState<Preset[]>(() => (enabled ? read() : []));

  useEffect(() => {
    if (!enabled) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY || e.key === null) setPresets(read());
    };
    addEventListener('storage', onStorage);
    return () => removeEventListener('storage', onStorage);
  }, [enabled]);

  // Each change starts from storage, so it can't undo a change made in another tab.
  const add = useCallback((added: Preset[]) => {
    const merged = mergePresets(read(), added);
    if (merged.presets.length > MAX_SAVED_PRESETS) throw new Error(`You can keep up to ${MAX_SAVED_PRESETS} presets. Delete some first.`);
    write(merged.presets);
    setPresets(merged.presets);
    return merged.replaced;
  }, []);

  const save = useCallback(
    (name: string, settings: Settings) => {
      const preset = makePreset(name, settings);
      add([preset]);
      return preset;
    },
    [add],
  );

  const importText = useCallback(
    (text: string) => {
      const added = parsePresetFile(text);
      return { added: added.length, replaced: add(added) };
    },
    [add],
  );

  const remove = useCallback((id: string) => {
    const left = read().filter((p) => p.id !== id);
    write(left);
    setPresets(left);
  }, []);

  return { presets, save, importText, remove };
}

export type SavedPresets = ReturnType<typeof useSavedPresets>;
