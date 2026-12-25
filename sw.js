const CACHE_VERSION = 'netlab-pro-pwa-v1.0.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './pwa-responsive.css',
  './pwa-app.js',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-32.png',
  './icons/icon-72.png',
  './icons/icon-96.png',
  './icons/icon-120.png',
  './icons/icon-128.png',
  './icons/icon-144.png',
  './icons/icon-152.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-384.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_VERSION).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then(cachedHtml => {
        const networkFetch = fetch(event.request)
          .then(resp => {
            if (resp && resp.status === 200) {
              const copy = resp.clone();
              caches.open(CACHE_VERSION).then(cache => cache.put('./index.html', copy));
            }
            return resp;
          })
          .catch(() => cachedHtml || caches.match('./'));

        return cachedHtml || networkFetch;
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => {
      const fetchAndCache = fetch(event.request)
        .then(resp => {
          if (resp && resp.status === 200 && resp.type === 'basic') {
            const copy = resp.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => cached);

      return cached || fetchAndCache;
    })
  );
});
