# Hướng dẫn cài máy chủ thông báo đẩy (Cloudflare, miễn phí)

Mục đích: mỗi ngày đúng giờ bạn chọn (19:00–21:00), Cloudflare gửi 1 tín hiệu "đánh thức" tới iPhone.
App tự tính nội dung từ dữ liệu trên máy rồi hiện thông báo. Cloudflare **không** đọc được dữ liệu của bạn.

- Chi phí: 0đ (gói Free: 100.000 lượt/ngày, 100 Worker, 5 lịch chạy cho cả tài khoản; app này dùng 1 lịch).
- Thời gian: khoảng 15 phút. Làm trên máy tính dễ hơn, iPhone cũng làm được.
- Tên nút trên Cloudflare có thể khác chút ít theo thời gian; ý nghĩa vẫn như dưới đây.

## Bước 1. Tạo tài khoản
1. Mở https://dash.cloudflare.com/sign-up, đăng ký bằng email + mật khẩu, xác nhận email.
2. Không cần thêm tên miền, không cần thẻ thanh toán. Nếu được hỏi chọn gói, chọn **Free**.

## Bước 2. Tạo Worker
1. Menu bên trái: **Compute (Workers)** › **Workers & Pages** (hoặc gõ "Workers" vào ô tìm kiếm).
2. Bấm **Create application** › **Start with Hello World!** › **Get started**.
3. Đặt tên: `usage-push` › bấm **Deploy**.
4. Lần đầu Cloudflare có thể hỏi đặt tên miền phụ `*.workers.dev` (vd `andyfan`). Đặt tên gì cũng được.
5. Sau khi deploy, bạn thấy địa chỉ dạng `https://usage-push.<tên-của-bạn>.workers.dev`. **Ghi lại địa chỉ này.**

## Bước 3. Dán code
1. Mở file code: https://github.com/AndyFan9352/usage-tracker/blob/main/cloudflare/worker.js
   bấm nút **Copy raw file** (biểu tượng 2 ô vuông ở góc phải trên khung code).
2. Quay lại Worker `usage-push` › bấm **Edit code**.
3. Xoá hết nội dung file `worker.js` bên trái, dán code vừa chép.
4. Bấm **Deploy** (góc phải trên). Quay lại trang Worker.

## Bước 4. Tạo kho lưu trữ KV
1. Menu bên trái: **Storage & Databases** › **Workers KV** (hoặc tìm "KV").
2. Bấm **Create instance** (hoặc **Create namespace**), tên: `usage-push-kv` › **Create**.

## Bước 5. Gắn KV vào Worker
1. Vào **Workers & Pages** › chọn `usage-push` › tab **Settings** › mục **Bindings** › **Add**.
2. Chọn **KV Namespace**.
3. **Variable name**: gõ đúng `PUSH_KV` (chữ hoa). **KV namespace**: chọn `usage-push-kv`.
4. Bấm **Deploy** / **Save**.

## Bước 6. Đặt lịch chạy mỗi 30 phút
1. Vẫn trong `usage-push` › **Settings** › mục **Trigger Events** (hoặc **Triggers**) › **Add** › **Cron Triggers**.
2. Chọn kiểu nhập biểu thức (Cron expression) và gõ: `0,30 * * * *`
3. Bấm **Add** / **Deploy**.

(Worker chạy mỗi 30 phút, nhưng chỉ gửi cho iPhone nào đến đúng giờ đã chọn, mỗi ngày 1 lần.)

## Bước 7 (nên làm). Chỉ cho app của bạn đăng ký
1. `usage-push` › **Settings** › **Variables and Secrets** › **Add**.
2. Type: **Text**, Variable name: `ALLOWED_ORIGINS`, Value: `https://andyfan9352.github.io`
3. Bấm **Deploy**.

## Bước 8. Kiểm tra Worker
Mở địa chỉ Worker trên trình duyệt (`https://usage-push.<tên>.workers.dev`). Thấy dòng
`{"ok":true,"service":"push-worker","subscriptions":0}` là đúng.
Nếu thấy `Chưa gắn KV namespace tên PUSH_KV` thì làm lại Bước 5.

## Bước 9. Bật trên iPhone
1. Mở app **từ màn hình chính** (không mở trong Safari). iPhone cần iOS 16.4 trở lên.
2. **Cài đặt › Thông báo** › kéo xuống cuối, dán địa chỉ Worker › **Lưu & kiểm tra** → thấy "Worker hoạt động tốt ✓".
3. Chọn **Giờ nhận** › bật công tắc **Bật thông báo đẩy** › iPhone hỏi quyền → **Cho phép**.
4. Trạng thái hiện **Đang hoạt động**. Bấm **Gửi thử ngay** rồi khoá máy: vài giây sau có thông báo "🔔 Thử: …".

## Gặp lỗi?
- Không thấy hỏi quyền / báo "Chưa hỗ trợ": mở app từ icon ở màn hình chính, kiểm tra iOS ≥ 16.4.
- "Bị chặn": Cài đặt iPhone › Thông báo › Usage › bật **Cho phép thông báo**.
- Trạng thái "Cần bật lại": tắt rồi bật lại công tắc.
- Dùng cho app khác: dùng chung Worker này. App khác gửi `app` khác khi đăng ký; thêm domain của app đó vào `ALLOWED_ORIGINS` (cách nhau dấu phẩy).
