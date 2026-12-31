// 네트워크 우선: 온라인이면 항상 최신 파일, 오프라인일 때만 저장된 파일을 사용합니다.
const VERSION = 'todo-stack-v60';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'dates.js', 'parse.js', 'book.js', 'edit.js', 'trash.js', 'colors.js', 'fonts.js', 'fonts.png', 'month.woff2', 'store.js', 'sync.js', 'sync-core.js', 'firebase-config.js', 'widget.html', 'widget.css', 'widget.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // 같은 주소를 쓰는 다른 도구의 캐시는 건드리지 않음
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('todo-stack-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
const FONT_CACHE = 'todo-fonts';                  // 고른 글꼴. 주소에 버전이 있어 내용이 바뀌지 않으므로 저장된 것을 먼저 사용
self.addEventListener('fetch', (e) => {
  if (e.request.destination === 'font' && e.request.url.startsWith('https://cdn.jsdelivr.net/')) {
    e.respondWith(caches.open(FONT_CACHE).then(async (c) => {
      const url = e.request.url.split('?')[0];
      const hit = await c.match(url);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(c.put(url, res.clone()));
      return res;
    }));
    return;
  }
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(VERSION).then((c) => c.put(e.request, copy))); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || Response.error())),
  );
});
