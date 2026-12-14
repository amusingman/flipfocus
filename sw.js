const CACHE = 'flipfocus-mobile-v1';
const root = new URL(self.registration.scope);
const index = new URL('index.html', root).href;
const files = new Set([
  'index.html', 'timer.css', 'mobile.css', 'app.mjs', 'mobile-runtime.mjs', 'history.mjs', 'timer-state.mjs',
  'manifest.webmanifest', '48.png', '180.png', '192.png', '512.png'
].map(file => new URL(file, root).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...files])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('flipfocus-mobile-') && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const resource = event.request.mode === 'navigate' && url.origin === root.origin && url.pathname === root.pathname
    ? index : url.href;
  if (!files.has(resource)) return;
  event.respondWith(caches.open(CACHE).then(async cache => await cache.match(resource) ?? fetch(event.request)));
});
