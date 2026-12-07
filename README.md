# Usage Tracker (Shopee Usage & Value Tracker)

PWA chạy trên điện thoại, chi phí 0đ, dữ liệu lưu 100% trên máy (IndexedDB).

## Cấu trúc
```
index.html              Giao diện chính
manifest.webmanifest    Thông tin cài app (tên, icon, màu)
sw.js                   Service Worker (chạy offline). Tăng CACHE_VERSION mỗi lần cập nhật
css/styles.css          Giao diện mobile-first, hỗ trợ dark mode
js/date.js              Tiện ích ngày theo lịch địa phương (YYYY-MM-DD), KHÔNG dùng UTC
js/db.js                Cấu trúc IndexedDB (Dexie) + dữ liệu mặc định
js/app.js               Logic màn hình
js/config.js            Cấu hình (Google Client ID, có thể để trống)
js/shopee.js            Bộ đọc email Shopee + chia voucher
js/gmail.js             Đăng nhập Google (redirect) + gọi Gmail API
js/notify.js            Thông báo trong app (chuông): tạo, lưu, đọc, xoá
js/push.js              Đăng ký thông báo đẩy với Cloudflare Worker
cloudflare/worker.js    Code máy chủ đẩy (dán vào Cloudflare)
HUONG-DAN-CLOUDFLARE.md Hướng dẫn cài Cloudflare từng bước
vendor/dexie.min.js     Thư viện Dexie 4.4.7 (Apache-2.0), lưu sẵn, không cần CDN
icons/                  Icon app
```

Không cần build. Sửa file rồi đưa lên GitHub là xong.

## Chạy thử trên máy tính
```
python3 -m http.server 8000
```
Mở http://localhost:8000

## Tiến độ
- [x] Bước 1: Khung PWA + IndexedDB + dữ liệu mặc định
- [x] Bước 2: Nhập thủ công sản phẩm, thêm danh mục/nguồn, sửa sản phẩm
- [x] Bước 3: Mark down, tần suất 30 ngày, nhắc 14 ngày, ngừng theo dõi, xoá sản phẩm
- [x] Bước 4: Đánh giá tiêu dùng + Export/Import JSON
- [x] Bước 5: Quét Gmail đơn Shopee (cần Google Client ID, xem NHAT-KY.md)
- [x] Bước 6: Hạn sử dụng, nhắc nhở từng món, tab Cài đặt
- [x] Bước 7: Trang Sản phẩm mới (Tổng quan), tab Usage (lịch tháng), khung Thông tin, nút Xoá hạn
- [x] Bước 8: Tab Chi tiêu (lịch, cột 6 tháng, tròn theo danh mục), sửa nút Xoá hạn
- [x] Bước 9: Chuông thông báo trong app (7 loại, bật/tắt trong Cài đặt)
- [x] Bước 10: Thông báo đẩy qua Cloudflare Worker (xem HUONG-DAN-CLOUDFLARE.md), Cài đặt dạng menu
