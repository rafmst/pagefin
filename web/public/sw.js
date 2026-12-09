const CACHE = 'pagefin-offline-v5';
const OFFLINE = '/offline.html';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([OFFLINE, '/pagefin.svg'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('pagefin-offline-') && key !== CACHE).map(key => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
  } else if (url.pathname === '/pagefin.svg') {
    event.respondWith(fetch(request).catch(async () => (await caches.match('/pagefin.svg')) ?? Response.error()));
  }
});
