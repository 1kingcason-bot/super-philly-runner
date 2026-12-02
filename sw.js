/* Super Philly Runner — offline cache */
const CACHE = 'philly-runner-v9';
const SHELL = './super-philly.html';
const ASSETS = [
  './',
  './super-philly.html',
  './super-philly.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './philly-song.mp3'
];

self.addEventListener('install', (e) => {
  // no-cache: revalidate every asset so a fresh-but-stale browser HTTP cache
  // can't poison the offline cache right after a deploy
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'no-cache' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// release-changing files (js/html/manifest): answer from cache — instant and
// works offline — but revalidate in the background, so a stale copy captured
// during a deploy's CDN-lag window heals itself on the first online load
// instead of sticking until the next release. Images and audio never change:
// pure cache-first, no wasted requests.
const CHANGES = /\.(js|html|webmanifest)$/;

function fetchAndCache(request) {
  // fetch by URL (never a navigate-mode Request + init, which throws)
  return fetch(request.url, { cache: 'no-cache' }).then((res) => {
    if (res && res.ok && !res.redirected && new URL(request.url).origin === location.origin) {
      const copy = res.clone();
      return caches.open(CACHE)
        .then((c) => c.put(request, copy))
        .then(() => res);
    }
    return res;
  }).catch(() => null);
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const code = CHANGES.test(url.pathname) || url.pathname.endsWith('/');

  const matchPromise = caches.match(e.request).catch(() => null);
  // waitUntil must run synchronously during dispatch; it settles only after
  // any background revalidation has finished writing to the cache
  e.waitUntil(
    matchPromise.then((hit) => (hit && code ? fetchAndCache(e.request) : null))
  );
  e.respondWith(
    matchPromise.then((hit) => {
      if (hit) return hit;
      return fetchAndCache(e.request).then((res) => res || caches.match(SHELL));
    })
  );
});
