/* Service Worker: lưu khung app để mở được khi không có mạng.
 * MỖI LẦN cập nhật code, tăng CACHE_VERSION để iPhone tải bản mới. */
const CACHE_VERSION = 'v15';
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
  './js/push.js',
  './js/app.js',
  './vendor/dexie.min.js',
  './manifest.webmanifest',
  './icons/logo.svg',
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

// ---------- Bước 10: thông báo đẩy ----------
// Worker gửi {"type":"daily"} đúng giờ bạn chọn, hoặc {"type":"test"} khi bấm "Gửi thử".
// iPhone bắt buộc MỖI lần đẩy phải hiện 1 thông báo, nên luôn showNotification (kể cả khi lỗi).
// importScripts chỉ được gọi lúc service worker khởi động (không gọi trong sự kiện push được).
let dataLoaded = false;
try {
  importScripts('./vendor/dexie.min.js', './js/date.js', './js/db.js', './js/notify.js');
  dataLoaded = true;
} catch (e) {
  console.warn('SW: không nạp được dữ liệu', e);
}
const loadData = () => dataLoaded;

async function buildPush(kind) {
  let title = 'Usage';
  let body = 'Chạm để mở app';
  let count = 0;
  if (loadData()) {
    try {
      await self.Notify.generate();
      const sum = await self.Notify.dailySummary();
      title = sum.title; body = sum.body; count = sum.count;
    } catch (e) {
      console.warn('SW: lỗi tính thông báo', e);
      body = 'Mở app để xem việc hôm nay';
    }
  }
  if (kind === 'test') title = '🔔 Thử: ' + title;
  if (self.navigator && 'setAppBadge' in self.navigator) {
    try { count ? await self.navigator.setAppBadge(count) : await self.navigator.clearAppBadge(); } catch (e) { /* bỏ qua */ }
  }
  return self.registration.showNotification(title, {
    body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'daily', renotify: true,
    data: { url: './#/notifs' },
  });
}

self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { msg = {}; }
  event.waitUntil(buildPush(msg.type).catch(() => self.registration.showNotification('Usage', { body: 'Mở app để xem việc hôm nay', data: { url: './#/notifs' } })));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope)) {
        await w.focus();
        if ('navigate' in w) return w.navigate(url).catch(() => w.postMessage({ type: 'open', url }));
        return w.postMessage({ type: 'open', url });
      }
    }
    return self.clients.openWindow(url);
  })());
});
