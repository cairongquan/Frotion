/* Frotion service worker: cache only immutable binary-ish assets.
   NEVER intercept '/', '/app.js' or '/style.css': the browser HTTP cache
   already handles the content-hashed immutable URLs, and caching a
   gzip-encoded response in Cache Storage poisons later hits (the stored
   body is decoded but keeps Content-Encoding: gzip, so the browser fails
   to decode it and the page renders unstyled). */
const CACHE = 'frotion-assets-v8';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isCacheable(url) {
  return url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/covers/') ||
    url.pathname.startsWith('/katex/fonts/') ||
    url.pathname.startsWith('/mapbox-api/v4/') ||
    url.pathname.startsWith('/mapbox-api/fonts/');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!isCacheable(url)) return; // everything else: straight to network/HTTP cache

  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then(async (res) => {
      if (res.ok) {
        // Store a header-cleaned copy: drop content-encoding/length so a
        // cached hit can never be double-decoded by the browser.
        const headers = new Headers(res.headers);
        headers.delete('content-encoding');
        headers.delete('content-length');
        const body = await res.clone().arrayBuffer();
        const copy = new Response(body, { status: res.status, headers });
        caches.open(CACHE).then((cache) => cache.put(req, copy));
      }
      return res;
    }))
  );
});
