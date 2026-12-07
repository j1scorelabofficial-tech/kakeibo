// オフラインでも開けるように、アプリ本体(同じサイトのファイル)だけをキャッシュする
const CACHE = 'kakeibo-v33';
const FILES = ['./', 'index.html', 'config.js', 'firebase.js', 'manifest.json', 'icon.svg', 'icon-180.png', 'icon-512.png', 'bee.png', 'footer.webp'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// ネット優先、つながらなければキャッシュ。Firebaseなど他サイトへの通信には触れない
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
