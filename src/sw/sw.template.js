// Haterz service worker (R36). Generated at build time from src/sw/sw.template.js.
// Caches only the versioned app shell and the ambient loop. Never touches localStorage data.
// ignoreVary: the shell is immutable and same-origin; a host's Vary (e.g. Origin on crossorigin
// module requests) must not turn a cached file into an offline miss.
// No skipWaiting() or clients.claim(): a new version activates only after every tab is closed.
const VERSION = __VERSION__;
const SHELL = __SHELL__;

// Install bypasses the HTTP cache (cache: 'reload'): GitHub Pages sends max-age=600, so a deploy soon after the
// last one would otherwise cache the previous index.html, whose assets this version no longer has (blank app).
// If a CDN still serves an older index, its asset links fall outside SHELL: fail the install, and the browser
// retries the update on a later navigation.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then(async (cache) => {
      await cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })));
      const index = await (await cache.match('/')).text();
      const linked = index.match(/\/assets\/[^"'\s)]+/g) || [];
      if (linked.some((url) => !SHELL.includes(url))) {
        await caches.delete(VERSION);
        throw new Error('index.html does not match this version');
      }
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(caches.match('/', { cacheName: VERSION, ignoreVary: true }).then((hit) => hit || fetch(req)));
    return;
  }
  event.respondWith(caches.match(req, { cacheName: VERSION, ignoreVary: true }).then((hit) => hit || fetch(req)));
});
