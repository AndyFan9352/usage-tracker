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

## Bước 2: Nhập thủ công, danh mục, nguồn

**Đã làm**
- 3 tab dưới cùng: Sản phẩm, Danh mục, Thông tin. Điều hướng bằng `#/`, `#/new`, `#/edit/<id>`, `#/manage`, `#/info` (không cần thư viện router).
- Form thêm/sửa: tên (bắt buộc), giá đã trả sau voucher (tự thêm dấu chấm ngăn cách), danh mục, nguồn, ngày đưa vào app (mặc định hôm nay, không cho chọn ngày tương lai), mã đơn (không bắt buộc).
- Thêm danh mục/nguồn mới ngay trong form (chọn "+ Thêm … mới") hoặc ở tab Danh mục. Trùng tên không phân biệt hoa thường thì dùng lại cái có sẵn, không tạo bản trùng.
- Form nhớ danh mục và nguồn vừa chọn để nhập nhiều món liên tiếp nhanh hơn.
- Danh sách lọc theo danh mục, mới nhất lên đầu. Bấm vào một món để sửa.
- Sửa sản phẩm chỉ đổi các trường trong form, không đụng tới trạng thái, đánh giá hay lượt dùng.

**Lỗi dễ gặp, nên tránh**
- iPhone tự phóng to khi bấm vào ô nhập có chữ nhỏ hơn 16px. Giữ `font-size: 16px` cho input/select.
- CSS `display: flex` đè thuộc tính `hidden` của HTML. Thêm `[hidden] { display: none !important; }`.
- Thông báo (toast) đặt ở đáy dễ che nút Lưu. Đặt ở trên, dưới thanh tiêu đề.
- Kiểm tra dữ liệu (tên trống, giá âm, ngày tương lai, danh mục không tồn tại) làm trong `db.js`, không chỉ ở giao diện, để Bước 5 (nhập từ Gmail) dùng lại được.
- Sau khi cập nhật code, app tự tải lại một lần khi bản mới đã sẵn sàng (sự kiện `controllerchange`), không cần xoá app.

## Bước 3: Mark down, tần suất, nhắc nhở (+ xoá sản phẩm)

**Đã làm**
- Nút **Dùng** trên từng món ở danh sách: 1 chạm ghi lượt dùng hôm nay. Bấm lại thì hỏi xác nhận để bỏ.
- Màn **Chi tiết** (bấm vào tên món): số lượt 30 ngày qua, tổng lượt, lần cuối; lịch 30 ngày (bấm ô để thêm/bỏ); ô chọn ngày cho ngày cũ hơn; lịch sử dùng có nút Xoá (hỏi xác nhận).
- 1 lượt/ngày được chặn bởi chỉ mục duy nhất `[productId+usedDate]`; bắt lỗi `ConstraintError` để báo "ngày này đã có" thay vì báo lỗi.
- Tần suất = số lượt trong cửa sổ trượt `[hôm nay - 29, hôm nay]`.
- Banner **Chưa dùng sau 14 ngày** (chỉ món đang theo dõi, chưa có lượt dùng nào): Đã dùng hôm nay / Nhắc lại sau (hoãn 1 ngày) / Bỏ qua (không nhắc món đó nữa, lưu `reminderDismissedAt`).
- **Ngừng theo dõi** do người dùng chọn (ở màn Chi tiết hoặc từ banner gợi ý). Banner **Gợi ý ngừng theo dõi** hiện với món đã vào app >= 60 ngày; có nút Bỏ qua. Danh sách tách 2 tab Đang theo dõi / Ngừng theo dõi. Theo dõi lại được.
- **Xoá sản phẩm** ở cuối màn Sửa, hỏi xác nhận, xoá luôn lượt dùng trong cùng một giao dịch.
- Nút **+ Thêm** chuyển lên thanh tiêu đề vì nút tròn nổi che mất nút Dùng.

**Lỗi dễ gặp, nên tránh**
- Không lồng `<button>` trong `<a>`: Safari xử lý bấm không ổn định. Thẻ sản phẩm là `<li>` chứa link và nút riêng.
- Lịch 30 ngày: tính thứ trong tuần bằng `new Date(y, m-1, d)` (giờ địa phương), xếp T2 đầu tuần: `(getDay() + 6) % 7`.
- Hộp thoại `confirm()` chạy tốt trong app cài trên iPhone, đủ dùng cho xác nhận xoá, không cần tự làm popup.
- Thêm trường mới không cần chỉ mục (như `reminderDismissedAt`) thì KHÔNG cần tăng `db.version`; món cũ chưa có trường đó coi như `undefined` = chưa bỏ qua.

## Bước 4: Đánh giá tiêu dùng + sao lưu JSON

**Đã làm**
- Người dùng tự chọn 😊 Good / 😐 OK / 😞 Bad ở màn Chi tiết (bấm lại để bỏ). Hệ thống KHÔNG tự kết luận món nào đáng hay lãng phí.
- Tab **Đánh giá**: gom món theo mức đã chọn + nhóm "Chưa đánh giá" (đánh giá nhanh ngay tại chỗ). Mỗi món hiện số lượt 30 ngày, tổng lượt, giá, giá mỗi lượt (giá ÷ tổng lượt). Trong nhóm, món dùng nhiều nhất 30 ngày qua đứng đầu. Có tuỳ chọn gồm cả món đã ngừng theo dõi.
- Tab **Sao lưu**: Xuất file `usage-tracker-YYYY-MM-DD.json` chứa 4 bảng (`app`, `format: 1`, `exportedAt`, `counts`, `data`). Ghi nhớ ngày sao lưu gần nhất, chữ chuyển màu cam nếu quá 30 ngày.
- Nhập file = **ghi đè toàn bộ**, có hỏi xác nhận kèm số liệu hai bên. Trước khi ghi đè, app tự lưu bản sao dữ liệu cũ trong máy (bảng `meta`, khoá `preImportBackup`) và hiện nút **Khôi phục dữ liệu trước lần nhập**.
- File được kiểm tra trước khi ghi: đúng app, đủ 4 bảng, có id, sản phẩm có tên + ngày hợp lệ. Lượt dùng trùng ngày hoặc trỏ tới món không tồn tại thì bỏ qua, không làm hỏng cả lần nhập. Xoá và ghi lại trong 1 giao dịch: lỗi giữa chừng thì dữ liệu cũ còn nguyên.

**Lỗi dễ gặp, nên tránh**
- iPhone: tải file bằng `<a download>` trong app cài màn hình chính hoạt động không ổn định. Dùng `navigator.share({ files })` để mở bảng Chia sẻ, chọn **Lưu vào Tệp**; chỉ dùng `<a download>` khi máy không hỗ trợ chia sẻ file.
- Bấm Huỷ trong bảng Chia sẻ trả về lỗi `AbortError`: coi như người dùng huỷ, không báo lỗi, không ghi nhận đã sao lưu.
- Ô chọn file: KHÔNG đặt `accept="application/json"` vì một số bản iOS làm mờ file .json trong app Tệp. Để trống và tự kiểm tra nội dung.
- Bản sao tự động trước khi nhập lưu ngay trong IndexedDB, không bắt người dùng tải file, vì bảng Chia sẻ cần một lần bấm của người dùng và không mở được ngay sau khi chọn file.
- Bản sao tự động nằm cùng máy: nếu xoá app thì mất cả nó. File xuất ra Tệp/iCloud mới là bản sao lưu thật.

## Cấu trúc Parser Gmail Shopee
_(Cập nhật ở Bước 5)_

## Thiết lập Google Cloud OAuth
_(Cập nhật ở Bước 5)_

## Mẹo sử dụng thực tế
_(Cập nhật sau khi dùng thật)_
