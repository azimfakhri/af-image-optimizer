/* Template: vite.pwa.ts fills in the three values below and writes the result to /sw.js. */
const VERSION = __VERSION__;
const FILES = __FILES__;
const LARGE = __LARGE__;

const PREFIX = 'af-image-optimizer-';
const CACHE = PREFIX + VERSION;
const SHELL = '/';
const SHELL_TIMEOUT_MS = 3000;
// Response headers can differ between requests for the same immutable file; never let that cause a miss.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => event.waitUntil(precache()));

// A new version waits for every tab on the old one to close: those pages may still need their old files.
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      // The first visit's page was loaded without a service worker. Take it over so it works if the connection drops.
      await self.clients.claim();
    })(),
  ),
);

async function precache() {
  const saveData = self.navigator.connection?.saveData === true;
  const cache = await caches.open(CACHE);
  // One failed file fails the install, so a partial download never replaces a working version.
  await Promise.all(
    FILES.map(async (path) => {
      if (await cache.match(path, MATCH)) return;
      const hashed = path.startsWith('/assets/');
      // Hashed files never change, so an update only downloads what's new.
      const previous = hashed ? await caches.match(path, MATCH) : undefined;
      // Save-Data: don't download these, but keep a copy already stored, or activating would delete the only one.
      if (!previous && saveData && LARGE.includes(path)) return;
      const response = previous ?? (await fetch(path, { cache: hashed ? 'default' : 'no-cache' }));
      if (!response.ok) throw new Error(`Couldn't cache ${path}: ${response.status}`);
      await cache.put(path, response);
    }),
  );
}

/** Network first, so online users get new releases; falls back to the copy that matches this version's cached files. */
async function shell(request) {
  const cached = await (await caches.open(CACHE)).match(SHELL, MATCH);
  if (!cached) return fetch(request);
  const network = fetch(request).then(
    (response) => (response.ok ? response : cached),
    () => cached,
  );
  const timeout = new Promise((done) => setTimeout(() => done(cached), SHELL_TIMEOUT_MS));
  return Promise.race([network, timeout]);
}

/** Cache first. Reaches here on a miss only for files skipped at install (Save-Data), or a newer page's files. */
async function file(event, path) {
  const hit = await caches.match(path, MATCH);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok && FILES.includes(path)) {
    const copy = response.clone();
    event.waitUntil(caches.open(CACHE).then((cache) => cache.put(path, copy)));
  }
  return response;
}

// Only same-origin GETs of the app's own files. Everything else, including /embed and /examples, goes to the network untouched.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (url.pathname === SHELL) event.respondWith(shell(request));
    return;
  }
  if (url.pathname !== SHELL && (url.pathname.startsWith('/assets/') || FILES.includes(url.pathname))) event.respondWith(file(event, url.pathname));
});
