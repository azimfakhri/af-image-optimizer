import { PRESETS, type Preset, type Settings } from './presets';
import { parseSettings } from './settingsSchema';
import { SIMPLE_PRESETS } from './simpleView';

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

/**
 * `checkName` for a name the user is typing: also refuses Simple view's labels. Stored and imported presets may already
 * use those, so reading them mustn't fail; Simple view labels them as saved instead.
 */
export function checkNewName(raw: string): { name: string } | { error: string } {
  const checked = checkName(raw);
  if ('name' in checked && SIMPLE_PRESETS.some((p) => p.label.toLowerCase() === checked.name.toLowerCase())) {
    return { error: `"${checked.name}" is a built-in choice in Simple. Choose another name.` };
  }
  return checked;
}

/**
 * Responsive export isn't part of a preset: it survives preset switches, and is set separately. `cover` with a size
 * cleared saves as `inside`, which is how the encoder treats it, because the panel allows that state.
 */
export function makePreset(name: string, settings: Settings): Preset {
  const { srcset: _srcset, srcsetFallback: _fallback, ...kept } = settings;
  const defined = Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined));
  if (kept.fit === 'cover' && !(kept.maxWidth && kept.maxHeight)) defined.fit = 'inside';
  return { id: idFor(name), label: name, hint: '', settings: parseSettings(defined) };
}

/** Adds presets, replacing any with the same name (ignoring case). Within `added`, the last of a name wins. */
export function mergePresets(list: Preset[], added: Preset[]): { presets: Preset[]; replaced: number } {
  const unique = [...new Map(added.map((p) => [p.id, p])).values()];
  const ids = new Set(unique.map((p) => p.id));
  const kept = list.filter((p) => !ids.has(p.id));
  return { presets: [...kept, ...unique], replaced: list.length - kept.length };
}

/** `unreadable`: stored entries this version can't read. They're written back untouched, never dropped. */
export function serializePresets(presets: Preset[], unreadable: unknown[] = []): string {
  return JSON.stringify({ app: APP, version: VERSION, presets: [...presets.map((p) => ({ name: p.label, settings: p.settings })), ...unreadable] }, null, 2);
}

/** Stored entries with the same name are the user's to replace, even if this version can't read them. */
export function withoutNames(unreadable: unknown[], names: Preset[]): unknown[] {
  const taken = new Set(names.map((p) => p.label.toLowerCase()));
  return unreadable.filter((entry) => {
    const name = (entry as { name?: unknown } | null)?.name;
    return !(typeof name === 'string' && taken.has(name.trim().toLowerCase()));
  });
}

function entries(text: string): unknown[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new TypeError("This file isn't valid JSON.");
  }
  const file = data as { app?: unknown; version?: unknown; presets?: unknown } | null;
  if (file?.app !== APP || !Array.isArray(file.presets)) throw new TypeError("This isn't an AF Image Optimizer presets file.");
  if (file.version !== VERSION) throw new TypeError('This presets file is from a different version of AF Image Optimizer.');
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

export interface StoredPresets {
  presets: Preset[];
  /** Entries this version can't read, such as ones saved by a newer version. Kept when writing. */
  unreadable: unknown[];
  /** Saved by a newer file format: nothing here can be read, so writing would lose it. */
  newer: boolean;
}

/**
 * For what's already stored. Nothing the user saved may be lost here: this can run in an old tab after a deploy, and
 * whatever comes back is written over the original on the next change. Only data that was never readable is dropped.
 */
export function parseStoredPresets(text: string): StoredPresets {
  let file: { app?: unknown; version?: unknown; presets?: unknown } | null = null;
  try {
    file = JSON.parse(text);
  } catch {
    /* Corrupt, or nothing stored yet. */
  }
  if (file?.app !== APP || !Array.isArray(file.presets)) return { presets: [], unreadable: [], newer: false };
  if (typeof file.version === 'number' && file.version > VERSION) return { presets: [], unreadable: [], newer: true };
  const presets: Preset[] = [];
  const unreadable: unknown[] = [];
  for (const entry of file.presets) {
    try {
      presets.push(parseEntry(entry));
    } catch {
      unreadable.push(entry);
    }
  }
  return { presets: mergePresets([], presets).presets, unreadable, newer: false };
}
