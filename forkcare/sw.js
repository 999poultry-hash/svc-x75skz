/* 리프트체크 PWA (/svc-x75skz/forkcare/) — 독립 스코프 오프라인 우선 서비스워커
 * - 이 워커는 /svc-x75skz/forkcare/ 아래에서만 동작한다. (루트 서비스코드 SW와 완전히 별개)
 * - 앱 셸(Leaflet 포함)을 liftcheck-pwa-v11로 캐시해 오프라인에서도 지도 UI·마커가 그대로 뜬다.
 * - OpenStreetMap 타일은 같은 출처가 아니므로 워커가 가로채지 않는다(불투명 응답은 저장 용량이 크게 잡혀
 *   기기 저장 공간을 압박하므로 캐시하지 않는다). 오프라인일 때는 앱이 타일을 요구하지 않고 기본 배경색만 그린다.
 * - 저장 데이터(localStorage·IndexedDB)는 서비스워커가 건드리지 않는다.
 */
const BASE = new URL('./', self.location.href).pathname; // /svc-x75skz/forkcare/ · APK(https://localhost/)에서도 동작
const CACHE = 'liftcheck-pwa-v11';
const PRECACHE = [
  BASE,
  BASE + 'index.html',
  BASE + 'app.css',
  BASE + 'app.js',
  BASE + 'vendor/leaflet.js',
  BASE + 'vendor/leaflet.css',
  BASE + 'vendor/qrcode.min.js',
  BASE + 'vendor/tile-fallback.png',
  BASE + 'vendor/images/layers.png',
  BASE + 'vendor/images/layers-2x.png',
  BASE + 'vendor/images/marker-icon.png',
  BASE + 'vendor/images/marker-icon-2x.png',
  BASE + 'vendor/images/marker-shadow.png',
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
    await Promise.all(keys.filter((k) => k !== CACHE && (k.indexOf('forkcare') === 0 || k.indexOf('liftcheck') === 0)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 이 워커의 스코프(/svc-x75skz/forkcare/) 밖 요청(지도 타일 포함)은 절대 가로채지 않는다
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
