// Caches only the static app shell (HTML, JS, CSS, icons) from this origin.
// API traffic goes to the Supabase origin and is never intercepted or cached,
// so personal records are not stored by the service worker.
// __BUILD_ID__ is replaced at build time so every release gets a fresh cache.
const CACHE = 'connect-shell-__BUILD_ID__'
// The app may be served from a sub-path (GitHub Pages), so paths are relative to the worker's scope.
const BASE = new URL(self.registration.scope).pathname
const SHELL = ['', 'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'].map((path) => BASE + path)

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)))
  // No skipWaiting here: an update waits until the user chooses to reload (see UpdateBanner).
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('connect-shell-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    // Network first so deploys are picked up; fall back to the cached shell offline.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            void caches.open(CACHE).then((cache) => cache.put(BASE, copy))
          }
          return response
        })
        .catch(() => caches.match(BASE)),
    )
    return
  }

  if (url.pathname.startsWith(`${BASE}assets/`) || SHELL.includes(url.pathname)) {
    // Build assets are content-hashed, so cache first is safe.
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone()
              void caches.open(CACHE).then((cache) => cache.put(request, copy))
            }
            return response
          }),
      ),
    )
  }
})
