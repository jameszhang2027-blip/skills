/* TabDub local-model Service Worker
 * Serves user-imported model files at /local-models/<path> from Cache Storage
 * ('tabdub-local-models'), so transformers.js/kokoro-js can fetch an imported
 * disk folder as a same-origin model source — zero hosting required.
 *
 * The SW is ONLY registered when the user imports a model folder (lazy), so
 * the default local/remote flows never involve a service worker.
 */
const CACHE = 'tabdub-local-models'
const PREFIX = '/local-models/'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(PREFIX)) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(url.pathname, { ignoreSearch: true })
      if (hit) return hit
      return new Response(`[tabdub] not in imported models: ${url.pathname}`, { status: 404 })
    })(),
  )
})
