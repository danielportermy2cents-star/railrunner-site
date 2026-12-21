// RailRunner platform service worker — makes /platform/ installable and
// app-like: full-screen launch, fast shell, works through brief signal
// drops. Live data is NEVER cached: anything from Supabase (loads,
// locations, messages, pay) and map lookups always hit the network.
// The homepage push worker at /sw.js is separate and untouched — push
// subscriptions made on the homepage stay with that worker.
const CACHE = 'rr-platform-v1';
const SHELL = [
  '/platform/',
  '/platform/index.html',
  '/platform/config.js',
  '/platform/app.js',
  '/platform/manifest.webmanifest',
  '/platform/icons/icon.svg',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.allSettled(SHELL.map(u => c.add(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Live data: network only, never intercepted.
  if (url.hostname.endsWith('supabase.co') || url.hostname.includes('nominatim')) return;
  // Page loads: freshest shell from the network, cache as offline fallback.
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await fetch(e.request);
        const c = await caches.open(CACHE);
        c.put('/platform/index.html', r.clone());
        return r;
      } catch (_) {
        return (await caches.match('/platform/index.html')) || Response.error();
      }
    })());
    return;
  }
  // App code: network-first so deploys land immediately; cache fallback.
  if (url.pathname.endsWith('/app.js') || url.pathname.endsWith('/config.js')) {
    e.respondWith((async () => {
      try {
        const r = await fetch(e.request);
        const c = await caches.open(CACHE);
        c.put(e.request, r.clone());
        return r;
      } catch (_) {
        return (await caches.match(e.request)) || Response.error();
      }
    })());
    return;
  }
  // Everything else (libraries, icons, map tiles): cache-first.
  e.respondWith((async () => {
    const hit = await caches.match(e.request);
    if (hit) return hit;
    const r = await fetch(e.request);
    const c = await caches.open(CACHE);
    c.put(e.request, r.clone());
    return r;
  })());
});
