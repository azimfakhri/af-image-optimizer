/** Files the service worker keeps for offline use, as `/`-rooted URLs. Takes paths relative to the build output. */
export interface PrecacheList {
  files: string[];
  /** Skipped with Save-Data on, and cached on first use instead. */
  large: string[];
}

const ROOT_FILES = /^(favicon\.svg|manifest\.webmanifest|icons\/.+)$/;
// Pages that stay online-only, and the entry chunks only they load.
const ONLINE_ONLY = /^assets\/(examples\/|embed-)/;
const LARGE = /^assets\/(avif_enc-|libheif-bundle-)/;

export function precacheList(paths: string[]): PrecacheList {
  const kept = paths.map((p) => p.replaceAll('\\', '/')).filter((p) => (p.startsWith('assets/') && !ONLINE_ONLY.test(p)) || ROOT_FILES.test(p));
  return {
    files: ['/', ...kept.map((p) => `/${p}`).sort()],
    large: kept.filter((p) => LARGE.test(p)).map((p) => `/${p}`).sort(),
  };
}
