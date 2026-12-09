import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'

const dist = new URL('../dist/', import.meta.url)
const assets = await readdir(new URL('assets/', dist))
const files = ['index.html', 'manifest.webmanifest', 'pagefin.svg',
  ...(await readdir(new URL('icons/', dist))).map(name => 'icons/' + name),
  ...assets.filter(name => !name.startsWith('pdf.worker')).map(name => 'assets/' + name)]
const hash = createHash('sha256')
for (const file of files) hash.update(await readFile(new URL(file, dist)))

const worker = `
const prefix = 'pagefin:' + self.registration.scope + ':';
const version = ${JSON.stringify(hash.digest('hex').slice(0, 16))};
const cacheName = prefix + version;
const files = ${JSON.stringify(files)}.map(file => new URL(file, self.registration.scope).href);
const shell = files[0];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(files.map(url => new Request(url, { cache: 'reload' })))
  ));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key))
  )));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization')) return;
  const root = new URL(self.registration.scope);
  const url = new URL(request.url);
  const navigation = request.mode === 'navigate' && url.origin === root.origin &&
    (url.pathname === root.pathname || url.pathname === new URL(shell).pathname);
  if (navigation || files.includes(url.href)) {
    event.respondWith(caches.open(cacheName).then(cache =>
      cache.match(navigation ? shell : url.href).then(response => response || fetch(request))
    ));
  }
});
`
await writeFile(new URL('sw.js', dist), worker)
