// Keeps the whole app on the device. __FILES__ and __VERSION__ are filled in by the build.
// Notes are not handled here: they live in the device's database.
const CACHE = 'inkove-__VERSION__', FILES = __FILES__;
self.addEventListener('install', e => e.waitUntil(
  // Skip the browser's own cache, so files from two versions can never be mixed.
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('inkove-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then(c => c.match(key, { ignoreSearch: true })).then(hit => hit ?? fetch(e.request)));
});
