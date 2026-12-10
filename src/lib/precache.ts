/** Files the service worker keeps for offline use, as `/`-rooted URLs. Takes paths relative to the build output. */
export interface PrecacheList {
  files: string[];
  /** Skipped with Save-Data on, and cached on first use instead. */
  large: string[];
}

const ROOT_FILES = /^(favicon\.png|manifest\.webmanifest|icons\/.+)$/;
// Pages that stay online-only, and the entry chunks only they load.
const ONLINE_ONLY = /^assets\/(examples\/|embed-)/;
const LARGE = /^assets\/(avif_enc-|libheif-bundle-)/;

/** What's still missing offline, from the URLs actually in the cache. The Save-Data setting can change after caching. */
export function missingOffline(cached: string[]): string[] {
  const has = (name: RegExp) => cached.some((url) => name.test(url));
  return [...(has(/\/avif_enc-/) ? [] : ['AVIF']), ...(has(/\/libheif-bundle-/) ? [] : ['HEIC'])];
}

export function precacheList(paths: string[]): PrecacheList {
  const kept = paths.map((p) => p.replaceAll('\\', '/')).filter((p) => (p.startsWith('assets/') && !ONLINE_ONLY.test(p)) || ROOT_FILES.test(p));
  return {
    files: ['/', ...kept.map((p) => `/${p}`).sort()],
    large: kept.filter((p) => LARGE.test(p)).map((p) => `/${p}`).sort(),
  };
}
