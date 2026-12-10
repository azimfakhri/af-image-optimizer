import type { Settings } from './presets';

/** Default responsive widths (px). */
export const SRCSET_WIDTHS = [600, 1200, 1800, 2400];

/**
 * Widths to export for an image whose full-size output is `full` px wide: every width clearly below it
 * (under 90 %, so 1600 and 1650 don't both appear), then `full` itself. Never upscales.
 */
export function variantWidths(full: number, widths: readonly number[] = SRCSET_WIDTHS): number[] {
  const below = [...new Set(widths)].filter((w) => Number.isInteger(w) && w > 0 && w < full * 0.9).sort((a, b) => a - b);
  return [...below, full];
}

/** Smallest width accepted in a srcset list. */
export const MIN_SRCSET_WIDTH = 16;

/** "600, 1200 1800" → [600, 1200, 1800]. Null if empty or any entry isn't a whole number 16–20000. */
export function parseWidths(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return null;
  const nums = parts.map((p) => Number(p.replace(/w$/i, '')));
  if (nums.some((n) => !Number.isInteger(n) || n < MIN_SRCSET_WIDTH || n > 20000)) return null;
  return [...new Set(nums)].sort((a, b) => a - b);
}

/**
 * Settings for the `width`-px variant of an image whose full output is `full`. The crop stays the same:
 * aspect limits are ratios, and for `cover` the height is scaled with the width.
 */
export function variantSettings(s: Settings, full: { width: number; height: number }, width: number): Settings {
  return {
    ...s,
    maxWidth: width,
    maxHeight: s.fit === 'cover' ? Math.max(1, Math.round((width * full.height) / full.width)) : undefined,
  };
}

export interface SrcsetCandidate {
  name: string;
  width: number;
  height: number;
}

export interface SrcsetSource {
  mime: string;
  /** Ascending by width. */
  candidates: SrcsetCandidate[];
}

export interface SnippetOptions {
  /** `sizes` attribute. Default `100vw`. */
  sizes?: string;
  alt?: string;
  /** Prefix for file names, e.g. `/images/`. */
  base?: string;
}

const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const url = (c: SrcsetCandidate, base: string) => attr(base + encodeURIComponent(c.name));
const srcsetAttr = (cs: SrcsetCandidate[], base: string) => cs.map((c) => `${url(c, base)} ${c.width}w`).join(', ');

/**
 * HTML for responsive images. One source → `<img srcset>`. Several → `<picture>`: every source but the last
 * becomes a `<source type>`, the last (the most compatible format) is the `<img>`.
 */
export function srcsetHtml(sources: SrcsetSource[], { sizes = '100vw', alt = '', base = '' }: SnippetOptions = {}): string {
  const fallback = sources[sources.length - 1];
  const largest = fallback.candidates[fallback.candidates.length - 1];
  const multi = (cs: SrcsetCandidate[]) => cs.length > 1;
  const img =
    `<img src="${url(largest, base)}"` +
    (multi(fallback.candidates) ? ` srcset="${srcsetAttr(fallback.candidates, base)}" sizes="${attr(sizes)}"` : '') +
    ` width="${largest.width}" height="${largest.height}" alt="${attr(alt)}" loading="lazy" decoding="async">`;
  if (sources.length === 1) return img;
  const extra = sources
    .slice(0, -1)
    .map((s) => `  <source type="${s.mime}" srcset="${srcsetAttr(s.candidates, base)}"${multi(s.candidates) ? ` sizes="${attr(sizes)}"` : ''}>`);
  return ['<picture>', ...extra, `  ${img}`, '</picture>'].join('\n');
}
