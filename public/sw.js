/* Frotion service worker: static shell cache only.
   API / media / attachments are never cached, so note data is always fresh. */
const CACHE = 'frotion-shell-v7';
const SHELL = ['/', '/app.js', '/style.css', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isStatic(url) {
  return url.pathname === '/' ||
    url.pathname === '/app.js' ||
    url.pathname === '/style.css' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/covers/') ||
    url.pathname.startsWith('/katex/') ||
    url.pathname.startsWith('/mapbox/') ||
    url.pathname.startsWith('/mapbox-api/v4/') ||
    url.pathname.startsWith('/mapbox-api/fonts/') ||
    url.pathname.startsWith('/mapbox-api/styles/');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache data-bearing endpoints.
  if (url.pathname.startsWith('/api') ||
      url.pathname.startsWith('/media/') ||
      url.pathname.startsWith('/attachments')) return;
  if (!isStatic(url)) return;

  const immutable = url.searchParams.has('v') ||
    url.pathname.startsWith('/covers/') ||
    url.pathname.startsWith('/katex/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/mapbox/') ||
    url.pathname.startsWith('/mapbox-api/');

  if (immutable) {
    // Cache-first for versioned/immutable assets (cover thumbs, fonts, icons).
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  // Stale-while-revalidate for the app shell so deploys land on next open.
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || network;
    })
  );
});
