/* 리프트체크 (LiftCheck) 사무실 PC (/forkcare/office/) 전용 서비스워커
 *  · 상위 스코프(/forkcare/)의 현장 앱 SW 는 캐시 우선(cache-first)이라
 *    같은 스코프 아래 office 파일이 한 번 캐시되면 업데이트가 안 보일 수 있다.
 *  · office 스코프(더 구체적인 스코프)만 이 워커가 맡아서 캐시 없이 네트워크로만 통과시킨다.
 *  · 사무실 화면은 실서버 연동이 전제이므로 오프라인 캐시를 두지 않는다.
 */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  e.respondWith(fetch(req, { cache: 'no-store' }).catch(function () {
    return new Response('실서버 연결이 필요합니다. 네트워크를 확인한 뒤 새로고침해 주세요.', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }));
});
