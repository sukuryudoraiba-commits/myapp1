// オフラインでも開けるように、アプリ本体をキャッシュする
const CACHE = 'card-closet-v15';
const ASSETS = ['./', 'index.html', 'style.css', 'js/db.js', 'js/ocr.js', 'js/similar.js', 'js/cardfit.js', 'js/camera.js', 'js/fit.js','js/goal.js', 'js/nohelp.js','js/easy.js', 'js/history.js', 'js/bulk.js','js/stickers.js', 'js/deco.js', 'js/look.js', 'app.js', 'manifest.webmanifest', 'icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// ネット優先・失敗したらキャッシュ（更新がすぐ反映されるように）
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
