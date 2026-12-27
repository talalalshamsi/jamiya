const CACHE = 'jamiya-v10';
const FILES = ['./', './index.html', './manifest.json', './icon.svg','./fonts/tajawal-ar-400.woff2','./fonts/tajawal-ar-500.woff2','./fonts/tajawal-ar-700.woff2','./fonts/tajawal-ar-800.woff2','./fonts/tajawal-la-400.woff2','./fonts/tajawal-la-500.woff2','./fonts/tajawal-la-700.woff2','./fonts/tajawal-la-800.woff2'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => /^jamiya-v\d+$/.test(k) && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.open(CACHE).then(c => c.match(e.request)))
  );
});
