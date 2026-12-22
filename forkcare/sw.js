/* 포크케어 PWA (/svc-x75skz/forkcare/) — 독립 스코프 오프라인 우선 서비스워커
 * - 이 워커는 /svc-x75skz/forkcare/ 아래에서만 동작한다. (루트 서비스코드 SW와 완전히 별개)
 * - 첫 설치 때 앱 셸 전체를 캐시(forkcare-pwa-v1)하고, 이후에는 캐시 우선으로 즉시 응답한다.
 * - 저장 데이터(localStorage·IndexedDB)는 서비스워커가 건드리지 않는다.
 */
const BASE = '/svc-x75skz/forkcare/';
const CACHE = 'forkcare-pwa-v1';
const PRECACHE = [
  BASE,
  BASE + 'index.html',
  BASE + 'app.css',
  BASE + 'app.js',
  BASE + 'vendor/qrcode.min.js',
  BASE + 'manifest.webmanifest',
  BASE + 'apple-touch-icon.png',
  BASE + 'icon-192.png',
  BASE + 'icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(PRECACHE.map(async (url) => {
      try { await cache.add(new Request(url, { cache: 'reload' })); } catch (e) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE && k.indexOf('forkcare') === 0).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 이 워커의 스코프(/svc-x75skz/forkcare/) 밖 요청은 절대 가로채지 않는다
  if (url.origin !== self.location.origin || url.pathname.indexOf(BASE) !== 0) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const shell = await cache.match(BASE + 'index.html', { ignoreSearch: true });
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) return fresh;
      } catch (e) {}
      return shell || Response.error();
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok && fresh.type === 'basic') {
        cache.put(req, fresh.clone()).catch(() => {});
      }
      return fresh;
    } catch (e) {
      return cached || Response.error();
    }
  })());
});
