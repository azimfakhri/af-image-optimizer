/** Site only: the npm package and embeds never register a service worker. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as InstallPromptEvent;
    changed();
  });
  addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedNow = true;
    changed();
  });
  navigator.serviceWorker.register('/sw.js').catch(() => {
    /* Private modes and blocked storage: the app works as a normal page. */
  });
  // Installed apps only: Firefox answers persist() with a permission prompt, too much to ask on a first visit to a tab.
  if (isInstalled()) void navigator.serviceWorker.ready.then(() => navigator.storage?.persist?.()).catch(() => {});
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

let deferredPrompt: InstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

export function onInstallChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const canPromptInstall = () => deferredPrompt !== null;

export function isInstalled(): boolean {
  return installedNow || matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** A prompt can only be used once, so it's dropped whatever the user answers. */
export async function promptInstall(): Promise<void> {
  const event = deferredPrompt;
  deferredPrompt = null;
  changed();
  await event?.prompt();
}
