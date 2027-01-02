// オフラインでも開けるように、アプリ本体をキャッシュする
const CACHE = 'card-closet-v26';
const ASSETS = ['./', 'index.html', 'style.css', 'js/db.js', 'js/ocr.js', 'js/similar.js', 'js/cardfit.js', 'js/camera.js', 'js/fit.js','js/goal.js', 'js/nohelp.js','js/easy.js', 'js/history.js', 'js/bulk.js','js/stickers.js', 'js/deco.js', 'js/look.js', 'js/crop.js', 'js/request.js', 'app.js', 'manifest.webmanifest', 'icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// ネット優先・失敗したらキャッシュ（更新がすぐ反映されるように）
// no-cache：端末に残った古いファイル（公開先は10分間残す指定）をそのまま使わず、変わっていないかを毎回サーバーに確かめる
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
