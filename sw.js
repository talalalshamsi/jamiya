const CACHE = 'jamiya-v14';
const FILES = ['./', './index.html', './manifest.json', './icon.svg','./fonts/tajawal-ar-400.woff2','./fonts/tajawal-ar-500.woff2','./fonts/tajawal-ar-700.woff2','./fonts/tajawal-ar-800.woff2','./fonts/tajawal-la-400.woff2','./fonts/tajawal-la-500.woff2','./fonts/tajawal-la-700.woff2','./fonts/tajawal-la-800.woff2'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(path => new Request(new URL(path, self.registration.scope), {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => /^jamiya-v\d+$/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.search || !FILES.some(path => new URL(path, self.registration.scope).href === url.href)) return;
  // The complete versioned shell was fetched before activation. Serve it without
  // a network round trip: WebKit can commit a network error document on reload.
  // A new service worker version installs a complete fresh cache before taking over.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(e.request);
    if (cached) return cached;
    const response = await fetch(e.request);
    if (response.ok && response.type !== 'opaque') await cache.put(e.request, response.clone()).catch(()=>{});
    return response;
  })());
});
