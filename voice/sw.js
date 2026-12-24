// 여러 CPU 코어로 빠르게 합성하려면 페이지에 COOP/COEP 헤더가 필요한데, GitHub Pages는 헤더를 못 바꾸므로 여기서 붙입니다.
// 온라인이면 항상 최신 파일, 오프라인이면 저장된 파일을 씁니다. (모델은 worker.js가 따로 보관)
const CACHE = 'voice-app-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const lib = url.hostname === 'cdn.jsdelivr.net'; // 버전이 고정된 라이브러리
  if (e.request.method !== 'GET' || (url.origin !== location.origin && !lib)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (lib) {
      const hit = await cache.match(e.request.url);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok && res.type !== 'opaque') await cache.put(e.request.url, res.clone());
      return res;
    }
    let res;
    try {
      res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok && res.status === 200) await cache.put(e.request, res.clone());
    } catch (err) {
      res = await cache.match(e.request, { ignoreSearch: true });
      if (!res) throw err;
    }
    if (res.redirected || res.type === 'opaqueredirect') return res;
    const headers = new Headers(res.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  })());
});
