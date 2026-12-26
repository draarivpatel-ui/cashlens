/**
 * CashLens Service Worker
 * Enables full offline functionality by caching all app assets.
 * Zero external URLs cached. Everything is same-origin.
 */

const CACHE_NAME = 'cashlens-v6';

const ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './js/takeaway.js',
  './js/engine/csv-parser.js',
  './js/engine/presets.js',
  './js/engine/recurring-detector.js',
  './js/engine/forecaster.js',
  './js/engine/compound-simulator.js',
  './js/engine/export.js',
  './js/charts/cashflow-chart.js',
  './js/charts/category-chart.js',
  './js/charts/compound-chart.js'
];

// Install: cache all assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    })
  );
  self.skipWaiting();
});

// Activate: clean up old cashlens-* caches only (never touch other apps' caches)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name.startsWith('cashlens-') && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// Fetch: serve from cache, fall back to network
self.addEventListener('fetch', (event) => {
  // Navigation requests: serve the app shell from cache so offline
  // navigations (including query-string URLs) always load the app.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME)
        .then((cache) => cache.match('./index.html', { ignoreSearch: true }))
        .then((cached) => cached || fetch(event.request))
    );
    return;
  }

  // Build the full response promise synchronously during dispatch so that
  // event.waitUntil() is registered at dispatch time (never inside a
  // .then()). All cache reads are scoped to this worker's own cache, and
  // ignoreSearch lets query-string URLs match their cached asset.
  const responsePromise = caches.open(CACHE_NAME)
    .then((cache) => cache.match(event.request, { ignoreSearch: true }))
    .then((cached) => {
      if (cached) return { response: cached, cacheWrite: null };
      return fetch(event.request).then((response) => {
        let cacheWrite = null;
        // Cache successful same-origin GET responses only
        if (response && response.ok && event.request.method === 'GET' && new URL(event.request.url).origin === self.location.origin) {
          const clone = response.clone();
          cacheWrite = caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return { response, cacheWrite };
      });
    })
    .catch(() => ({ response: Response.error(), cacheWrite: null }));

  // Registered synchronously during fetch dispatch: keeps the worker alive
  // until any runtime cache write settles (resolves immediately when the
  // response came from cache or nothing was written).
  event.waitUntil(responsePromise.then((result) => result.cacheWrite));

  event.respondWith(responsePromise.then((result) => result.response));
});
