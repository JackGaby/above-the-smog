const V = 'shell-7', FILES = ['./', 'style.css', 'app.js', 'i18n.js', 'icons.js', 'geo.js', 'elevation.bin', 'elevation.json', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return; // data is never served from here
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
