import { applyPreset, getPreset, type Preset, type Settings } from './presets';

export type SettingsView = 'simple' | 'advanced';

/** The built-in presets offered in Simple view, in plain words. */
export const SIMPLE_PRESETS: Preset[] = [
  { id: 'content', label: 'Website', hint: 'Photos for a website or blog' },
  { id: 'og', label: 'WhatsApp / Facebook', hint: 'Link previews when you share a page' },
  { id: 'instagram', label: 'Instagram', hint: 'A portrait Instagram post' },
  { id: 'email', label: 'Email', hint: 'Photos in an email or newsletter' },
  { id: 'form', label: 'Form upload', hint: 'Under 100 KB, for forms with a size limit' },
].map((p) => ({ ...p, settings: getPreset(p.id).settings }));

/** Plain words for the smart quality target. */
export const SIMPLE_QUALITY = [
  { ssimTarget: 0.97, label: 'Smaller file' },
  { ssimTarget: 0.98, label: 'Balanced' },
  { ssimTarget: 0.99, label: 'Best quality' },
];

const KEYS = (a: Settings, b: Settings) => [...new Set([...Object.keys(a), ...Object.keys(b)])] as (keyof Settings)[];

/**
 * Whether the settings are more than Simple view can show, so it should say so instead of hiding them. Quality isn't
 * counted, because Simple view has its own control for it. Saved presets count as understood while still selected.
 */
export function hasCustomSettings(settings: Settings, presetId: string, pinned: Partial<Settings> = {}): boolean {
  if (settings.srcset && !pinned.srcset) return true;
  if (presetId.startsWith('saved:')) return false;
  if (!SIMPLE_PRESETS.some((p) => p.id === presetId)) return true;
  const expected = applyPreset(getPreset(presetId).settings, settings, pinned);
  return KEYS(settings, expected).some((k) => k !== 'ssimTarget' && JSON.stringify(settings[k]) !== JSON.stringify(expected[k]));
}
