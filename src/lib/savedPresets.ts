import { PRESETS, type Preset, type Settings } from './presets';
import { parseSettings } from './settingsSchema';

const APP = 'af-image-optimizer';
const VERSION = 1;
export const MAX_SAVED_PRESETS = 50;
export const MAX_NAME_LENGTH = 40;

/** Namespaced, so a saved preset can never take a built-in preset's id. */
const idFor = (name: string) => `saved:${name.toLowerCase()}`;

/** A clean name, or an error for the user. */
export function checkName(raw: string): { name: string } | { error: string } {
  const name = raw.trim();
  if (!name) return { error: 'Give the preset a name.' };
  if (name.length > MAX_NAME_LENGTH) return { error: `Preset names can be up to ${MAX_NAME_LENGTH} characters.` };
  if (PRESETS.some((p) => p.label.toLowerCase() === name.toLowerCase())) return { error: `"${name}" is a built-in preset. Choose another name.` };
  return { name };
}

/** Responsive export isn't part of a preset: it survives preset switches, and is set separately. */
export function makePreset(name: string, settings: Settings): Preset {
  const { srcset: _srcset, srcsetFallback: _fallback, ...kept } = settings;
  const defined = Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined));
  return { id: idFor(name), label: name, hint: '', settings: parseSettings(defined) };
}

/** Adds presets, replacing any with the same name (ignoring case). */
export function mergePresets(list: Preset[], added: Preset[]): { presets: Preset[]; replaced: number } {
  const ids = new Set(added.map((p) => p.id));
  const kept = list.filter((p) => !ids.has(p.id));
  return { presets: [...kept, ...added], replaced: list.length - kept.length };
}

export function serializePresets(presets: Preset[]): string {
  return JSON.stringify({ app: APP, version: VERSION, presets: presets.map((p) => ({ name: p.label, settings: p.settings })) }, null, 2);
}

function entries(text: string): unknown[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new TypeError("This file isn't valid JSON.");
  }
  const file = data as { app?: unknown; version?: unknown; presets?: unknown } | null;
  if (file?.app !== APP || !Array.isArray(file.presets)) throw new TypeError("This isn't an Image Optimizer presets file.");
  if (file.version !== VERSION) throw new TypeError('This presets file is from a different version of Image Optimizer.');
  return file.presets;
}

function parseEntry(entry: unknown): Preset {
  const { name, settings } = (entry ?? {}) as { name?: unknown; settings?: unknown };
  if (typeof name !== 'string') throw new TypeError('A preset has no name.');
  const checked = checkName(name);
  if ('error' in checked) throw new TypeError(checked.error);
  try {
    return { id: idFor(checked.name), label: checked.name, hint: '', settings: parseSettings(settings) };
  } catch (e) {
    throw new TypeError(`"${checked.name}": ${(e as Error).message}`);
  }
}

/** All or nothing: one bad entry rejects the file, so an import never half-applies. */
export function parsePresetFile(text: string): Preset[] {
  const list = entries(text);
  if (list.length > MAX_SAVED_PRESETS) throw new TypeError(`A file can hold up to ${MAX_SAVED_PRESETS} presets.`);
  return mergePresets([], list.map(parseEntry)).presets;
}

/** For what's already stored: keeps the good entries, so one bad entry can't lose the user's other presets. */
export function parseStoredPresets(text: string): Preset[] {
  try {
    const good = entries(text).flatMap((entry) => {
      try {
        return [parseEntry(entry)];
      } catch {
        return [];
      }
    });
    return mergePresets([], good).presets;
  } catch {
    return [];
  }
}
