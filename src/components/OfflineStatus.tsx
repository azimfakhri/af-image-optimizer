import { useEffect, useState } from 'react';
import { missingOffline } from '../lib/precache';
import { cachedUrls } from '../pwa';

/** Shown once the service worker has finished caching, and says what the cache really holds. */
export function OfflineStatus() {
  const [missing, setMissing] = useState<string[] | null>(null);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let live = true;
    void navigator.serviceWorker.ready
      .then(cachedUrls)
      .then((urls) => {
        if (live) setMissing(missingOffline(urls));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!missing) return null;
  return (
    <span role="status" className="text-sm text-muted">
      {missing.length ? `Works offline, except ${missing.join(' and ')} until first used` : 'Works offline'}
    </span>
  );
}
