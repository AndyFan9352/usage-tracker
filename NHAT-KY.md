# Nhật ký kinh nghiệm & Tinh chỉnh

## Bước 1: Khung PWA + IndexedDB

**Đã làm**
- HTML/CSS/JS thuần, không build. Thư viện duy nhất là Dexie (lưu sẵn trong `vendor/`, không gọi CDN để app chạy offline).
- 5 bảng: `categories`, `sources`, `products`, `usageLogs`, `meta`. Chỉ mục duy nhất `&[productId+usedDate]` trên `usageLogs` để chặn 2 lượt dùng cùng ngày ngay ở tầng cơ sở dữ liệu.
- Dữ liệu mặc định được tạo trong `db.on('populate')`, chỉ chạy một lần khi DB mới tạo, nên mở lại app không bị nhân đôi.
- Đã thêm sẵn vào Product các trường đã chốt: `status` (`active`/`stopped` = Ngừng theo dõi), `stoppedAt`, `reminderSnoozedUntil` (Nhắc lại sau 1 ngày), `stopSuggestDismissedAt`. `price` = giá cuối cùng sau voucher. Số lượng > 1 vẫn là 1 sản phẩm.
- Hằng số nghiệp vụ gom một chỗ trong `AppDB.RULES`: 14 ngày nhắc, hoãn 1 ngày, 60 ngày gợi ý ngừng theo dõi, cửa sổ 30 ngày.

**Lỗi dễ gặp, nên tránh**
- Ngày: KHÔNG dùng `new Date().toISOString().slice(0,10)` để lấy hôm nay. Ở Việt Nam (UTC+7) trước 7h sáng sẽ ra ngày hôm qua. Dùng `DateUtil.todayYMD()`. Cộng trừ ngày qua `Date.UTC` trên chuỗi `YYYY-MM-DD` để không lệch.
- iPhone/Safari có thể xoá dữ liệu web sau 7 ngày không mở nếu chỉ dùng trong Safari. Phải **Thêm vào MH chính** và mở từ icon; app gọi `navigator.storage.persist()`. Vẫn nên Export JSON định kỳ (Bước 4).
- Dữ liệu ở app trên màn hình chính và dữ liệu khi mở bằng Safari là **hai kho riêng** trên iPhone. Luôn dùng một cách mở.
- Muốn đổi cấu trúc DB: thêm `db.version(2)`, không sửa `version(1)`.
- Mỗi lần cập nhật code: tăng `CACHE_VERSION` trong `sw.js`, nếu không iPhone vẫn chạy bản cũ. Đóng hẳn app rồi mở lại để nhận bản mới.
- GitHub Pages: thêm file `.nojekyll`; dùng đường dẫn tương đối (`./`) vì app nằm ở `https://<tên>.github.io/<repo>/`.
- Repo phải để **Public** thì GitHub Pages mới miễn phí. Chỉ có code công khai, dữ liệu cá nhân vẫn nằm trên điện thoại.

## Cấu trúc Parser Gmail Shopee
_(Cập nhật ở Bước 5)_

## Thiết lập Google Cloud OAuth
_(Cập nhật ở Bước 5)_

## Mẹo sử dụng thực tế
_(Cập nhật sau khi dùng thật)_
