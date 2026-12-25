// Keeps the whole app on the device. __FILES__, __LATER__ and __VERSION__ are filled in by the build.
// Notes are not handled here: they live in the device's database.
const CACHE = 'inkove-__VERSION__', FILES = __FILES__;
// What only some need, such as what draws diagrams: fetched the first time it is used, and kept then.
const LATER = __LATER__, later = new Set(LATER.map(f => new URL(f, self.registration.scope).href));
// These names change whenever the contents do, so a copy from an older version is still right.
const lasting = f => /\/(assets|pdf)\//.test(f);
async function install() {
  const cache = await caches.open(CACHE);
  // Kept from before when it is there, and otherwise not fetched now
  await Promise.all(LATER.map(async f => { const old = await caches.match(f); if (old) await cache.put(f, old); }));
  await Promise.all(FILES.map(async f => {
    const old = lasting(f) && await caches.match(f);
    if (old) return cache.put(f, old);
    // Skip the browser's own cache, so files from two versions can never be mixed.
    const got = await fetch(new Request(f, { cache: 'reload' }));
    if (!got.ok) throw new Error(`${f}: ${got.status}`);
    return cache.put(f, got);
  }));
}
self.addEventListener('install', e => e.waitUntil(install().then(() => self.skipWaiting())));
// The version before this one stays until the next update. A window that still runs it can then load the parts it
// hasn't used yet, such as the code for typed pages: they are not on the server any more.
self.addEventListener('activate', e => e.waitUntil((async () => {
  const older = (await caches.keys()).filter(k => k.startsWith('inkove-') && k !== CACHE);
  await Promise.all(older.slice(0, -1).map(k => caches.delete(k)));   // in the order they were made: the last one is the one before
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Every address in the app opens the app, except its own other pages, such as privacy.html.
  const page = e.request.mode === 'navigate' && new URL(e.request.url).pathname.match(/[^/]+\.html$/)?.[0];
  const key = e.request.mode !== 'navigate' ? e.request : page && page !== 'index.html' ? `./${page}` : './';
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), hit = await cache.match(key, { ignoreSearch: true }) ?? (e.request.mode !== 'navigate' && await caches.match(key, { ignoreSearch: true }));
    if (hit) return hit;
    const got = await fetch(e.request);
    if (got.ok && (/\/pdf\//.test(e.request.url) || later.has(e.request.url.split('?')[0]))) e.waitUntil(cache.put(e.request, got.clone()));   // fetched once, then kept
    return got;
  })());
});
