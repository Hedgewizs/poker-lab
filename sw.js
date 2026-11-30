const SCOPE = self.registration.scope;
const PREFIX = `poker-lab:${SCOPE}:`;
const VERSION = `${PREFIX}v1`;
const CORE = [
  './', 'index.html', 'tw/', 'tw/index.html', 'privacy.html', 'tw/privacy.html',
  'manifest.json', 'assets/styles.css', 'assets/app.mjs', 'assets/model.mjs',
  'assets/pwa.js', 'assets/logo.webp', 'assets/icon-192.png',
  'assets/icon-512.png', 'assets/icon-maskable.png',
].map(path => new URL(path, SCOPE).href);
const routes = new Set(CORE);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(name => name.startsWith(PREFIX) && name !== VERSION).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return;
  const url = new URL(request.url);
  url.search = '';
  // Only known, precached resources may fall back to offline content.
  if (!routes.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const fallback = () => cache.match(url.href);
    // Do not mix deployed files into the offline snapshot; a new worker replaces it atomically.
    try {
      const response = await fetch(request);
      if (response.status < 500) return response;
    } catch {
      // Try the exact localized route after network loss.
    }
    return (await fallback()) || Response.error();
  })());
});
