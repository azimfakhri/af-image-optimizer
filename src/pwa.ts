/** Site only: the npm package and embeds never register a service worker. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as InstallPromptEvent;
    // Browsers only offer this when the app isn't installed, so it also covers uninstalling.
    remember(false);
    changed();
  });
  addEventListener('appinstalled', () => {
    deferredPrompt = null;
    remember(true);
    changed();
  });
  navigator.serviceWorker.register('/sw.js').catch(() => {
    /* Private modes and blocked storage: the app works as a normal page. */
  });
  // Installed apps only: Firefox answers persist() with a permission prompt, too much to ask on a first visit to a tab.
  if (isStandalone()) void navigator.serviceWorker.ready.then(() => navigator.storage?.persist?.()).catch(() => {});
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

let deferredPrompt: InstallPromptEvent | null = null;
const INSTALLED_KEY = 'af-image-optimizer:installed';
let installedNow = false;

function remember(installed: boolean): void {
  installedNow = installed;
  try {
    if (installed) localStorage.setItem(INSTALLED_KEY, '1');
    else localStorage.removeItem(INSTALLED_KEY);
  } catch {
    /* storage unavailable */
  }
}

function rememberedInstall(): boolean {
  try {
    return localStorage.getItem(INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

export function onInstallChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const canPromptInstall = () => deferredPrompt !== null;

export function isInstalled(): boolean {
  return installedNow || isStandalone() || rememberedInstall();
}

/** A prompt can only be used once, so it's dropped whatever the user answers. */
export async function promptInstall(): Promise<void> {
  const event = deferredPrompt;
  deferredPrompt = null;
  changed();
  await event?.prompt();
}

/** Everything this app has stored for offline use, across versions: the service worker looks in all of them too. */
export async function cachedUrls(): Promise<string[]> {
  const names = (await caches.keys()).filter((n) => n.startsWith('af-image-optimizer-'));
  const lists = await Promise.all(names.map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)));
  return lists.flat();
}
