const CACHE_NAME = 'huan-cinema-sync-v2.7.1';
const ASSETS = [
  './',
  './index.html',
  './pip.html',
  './css/styles.css',
  './js/config.js',
  './js/api.js',
  './js/boss-disguise.js',
  './js/player.js',
  './js/app.js',
  './manifest.json',
  './assets/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Network-First strategy so updates on GitHub Pages appear immediately on reload
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('googleusercontent.com') ||
    url.hostname.includes('facebook.com') ||
    url.hostname.includes('fbcdn.net') ||
    url.hostname.includes('cdn.sheetjs.com') ||
    url.hostname.includes('api.qrserver.com')
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
