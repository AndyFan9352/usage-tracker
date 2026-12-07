/* Service Worker: lưu khung app để mở được khi không có mạng.
 * MỖI LẦN cập nhật code, tăng CACHE_VERSION để iPhone tải bản mới. */
const CACHE_VERSION = 'v11';
const CACHE_NAME = 'usage-tracker-' + CACHE_VERSION;
const APP_SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/date.js',
  './js/db.js',
  './js/config.js',
  './js/shopee.js',
  './js/gmail.js',
  './js/notify.js',
  './js/app.js',
  './vendor/dexie.min.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('usage-tracker-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Chỉ xử lý file cùng domain. Yêu cầu tới Google (Bước 5) đi thẳng ra mạng.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  // Trang HTML: ưu tiên mạng để nhận bản mới, mất mạng thì dùng bản đã lưu.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // File tĩnh: ưu tiên bản đã lưu.
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
