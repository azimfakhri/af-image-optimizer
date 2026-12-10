import { useEffect, useState } from 'react';

/** Shown once the service worker has finished caching, which is when working offline becomes true. */
export function OfflineStatus() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let live = true;
    void navigator.serviceWorker.ready.then(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!ready) return null;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
  return (
    <span role="status" className="text-sm text-muted">
      {saveData ? 'Works offline, except AVIF and HEIC until first used' : 'Works offline'}
    </span>
  );
}
