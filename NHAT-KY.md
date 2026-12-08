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

## Bước 4b: chỉnh tab Đánh giá
- Ô tổng hợp có icon 😊 😐 😞 ❔ phía trên số lượng.
- Mỗi nhóm thu gọn mặc định, bấm tiêu đề (mũi tên ▾) mới mở danh sách món. App nhớ nhóm đang mở trong phiên.

## Bước 5: Quét Gmail đơn Shopee

**Đã làm**
- Nút **📧 Quét Gmail đơn Shopee** ở tab Sản phẩm. Lần đầu: dán Google Client ID (lưu trong máy, hoặc điền sẵn ở `js/config.js`).
- Đăng nhập Google bằng **chuyển trang** (OAuth implicit, `response_type=token`), không dùng popup. Chỉ xin quyền `gmail.readonly`. Token giữ trong `localStorage` tối đa 1 giờ, có nút Đăng xuất (thu hồi token).
- Tìm email: `from:info@mail.shopee.vn subject:"giao hàng thành công" after:YYYY/MM/DD`. Mặc định quét từ 60 ngày trước (lần sau: từ 3 ngày trước lần quét cuối).
- Mỗi đơn tách từng món. Màn Review: sửa tên ngắn, chọn danh mục (app đoán sẵn theo từ khoá), sửa giá, bỏ chọn món không muốn theo dõi.
- Món 0đ (quà tặng) mặc định bỏ chọn. Món đã có (trùng `orderId` + tên gốc) bị khoá. Email đã lưu/đã xem được ghi nhớ (`meta.gmailProcessed`) và ẩn ở lần quét sau.
- `addedAt` = ngày "giao thành công" trong email. Nguồn = Shopee. Lưu thêm `orderId` và `rawNameFromEmail`.
- Email không đọc được hiện riêng, có nút **Sao chép** nội dung để gửi Claude sửa bộ đọc.

## Bước 6: Hạn sử dụng, nhắc nhở từng món, tab Cài đặt

**Đã làm**
- Mỗi món có thêm: `expiryDate` (không bắt buộc), `reminderEnabled`, `reminderStartDays` (X), `reminderIntervalDays` (Y). Món cũ chưa có các trường này thì theo mặc định trong Cài đặt (bật, 14/7), nên KHÔNG cần đổi `db.version`.
- Quy tắc nhắc mới: tới hạn = `addedAt + X` nếu chưa dùng lần nào; nếu đã dùng = `lần dùng gần nhất + Y` (không sớm hơn `addedAt + X`). Khung **Cần dùng hôm nay** thay cho "Chưa dùng sau 14 ngày".
  - "Nhắc lại mai": hoãn 1 ngày. "Bỏ qua lần này": hoãn Y ngày (dùng chung trường `reminderSnoozedUntil`). Tắt hẳn: tắt công tắc ở màn Sửa.
- Hạn dùng: "sắp hết hạn" khi còn <= N ngày (Cài đặt, mặc định 7), chỉ hiện để biết. Đã quá hạn: nhãn đỏ + gợi ý Ngừng theo dõi / Bỏ qua (`expirySuggestDismissedAt`).
- Tab **Cài đặt** (lưu trong `meta.settings`): mức nhắc mặc định, mốc sắp hết hạn, tuỳ chọn áp dụng cho tất cả món (chỉ đổi số ngày, món đang tắt nhắc vẫn giữ tắt). Gom Danh mục, Sao lưu, Quét Gmail vào đây. File sao lưu có kèm `settings`.

**Lỗi dễ gặp, nên tránh**
- Tuỳ chọn "áp dụng cho tất cả" lúc đầu bật lại cả món người dùng đã tắt nhắc. Chỉ ghi đè số ngày, không đụng bật/tắt.
- Công tắc bật/tắt làm bằng `<input type="checkbox">` + CSS `appearance: none`, không cần thư viện.
- Nhãn 2 dòng trong lưới 2 cột làm lệch ô nhập: dùng `align-items: end`.

## Bước 7: Trang Sản phẩm mới, tab Usage, khung Thông tin

**Đã làm**
- Trang Sản phẩm: khung **Tổng quan** 3 ô (Đang theo dõi / Cần dùng hôm nay / Hết hạn, sắp hết), chạm ô để cuộn tới phần tương ứng. Nhắc nhở gọn thành từng dòng với nút nhỏ. Gợi ý ngừng theo dõi thu thành 1 dòng mở trang `#/suggest`. Thẻ món bỏ dòng danh mục/giá. Nút Quét Gmail chuyển thành icon 📧 trên header (chỉ hiện ở tab Sản phẩm).
- Tab **Usage** (`#/usage`): lịch tháng, ô có số = số món đã dùng ngày đó; ô đỏ = ngày đã qua không dùng món nào (tính từ ngày món đầu tiên vào app, không tô hôm nay). Chạm ngày để xem danh sách món, chỉ xem, sửa lượt dùng ở màn Chi tiết. Tháng/ngày đang xem lưu trong `sessionStorage`.
- Màn Chi tiết: thay dòng mô tả bằng khung **Thông tin** (danh mục, nguồn, giá, ngày vào app, mã đơn, hạn dùng, nhắc, lần nhắc tới).
- Sửa lỗi: không xoá được hạn sử dụng trên iPhone (nút "Đặt lại" của iOS không chạy) -> thêm nút **Xoá hạn** cạnh ô ngày, bấm Lưu sẽ ghi `expiryDate = null`.

**Lỗi dễ gặp, nên tránh**
- Ô `<input type="date">` trên iOS không có cách xoá đáng tin cậy: luôn kèm nút xoá riêng.
- Lịch Usage đọc `usageLogs` theo index `usedDate` (between đầu/cuối tháng), bỏ qua log của món đã xoá.

## Bước 8: Tab Chi tiêu

**Đã làm**
- Tab **Chi tiêu** (`#/spend`), nằm giữa Usage và Đánh giá. Chỉ tính món trong app có giá. Ngày chi là `addedAt`. Món đã ngừng theo dõi vẫn được tính. Món chưa nhập giá bị bỏ qua và có ghi chú số lượng.
- Phần trên: 3 ô (tổng tháng, số món mua, % so với tháng trước, tăng màu đỏ, giảm màu xanh). Lịch tháng ghi số tiền gọn (350k, 1,2tr), ngày từ 1 triệu được tô đậm hơn. Chạm ngày để xem các món và tổng tiền ngày.
- Biểu đồ cột 6 tháng gần nhất (tính tới tháng hiện tại). Chạm cột để xem tháng đó chia theo danh mục (thanh ngang). Chạm danh mục để xổ ra các món.
- Biểu đồ tròn theo danh mục trong 6 tháng, vẽ bằng CSS `conic-gradient`, không cần thư viện. Nếu có hơn 6 danh mục thì gộp phần nhỏ thành "Các mục còn lại".
- Trạng thái đang xem (tháng, ngày, cột, danh mục) lưu trong `sessionStorage`. Khi chạm, app vẽ lại và giữ nguyên vị trí cuộn.
- Sửa nút Xoá hạn bị lệch: nút đổi thành "✕ Xoá", cao 44px bằng ô ngày, và chỉ hiện khi đang có hạn.

**Lỗi dễ gặp, nên tránh**
- Ô tháng có 0đ vẫn phải có cột rất thấp và nhãn "0", để không ai tưởng là thiếu dữ liệu.
- Lát gộp không đặt tên "Danh mục khác", vì sẽ dễ nhầm với danh mục mặc định "Khác".

## Bước 9: Chuông thông báo trong app

**Đã làm**
- File mới `js/notify.js`, không dùng DOM, để Bước 10 dùng lại trong service worker. `Notify.generate(today)` tạo các thông báo còn thiếu. App gọi hàm này khi mở và khi quay lại từ nền (tối đa 10 phút/lần).
- Bảng mới `notifications` (Dexie `db.version(2)`, các bảng cũ giữ nguyên). Mỗi thông báo có `key` duy nhất. Mọi key đã tạo được nhớ ở meta `notifyDone`, nên người dùng xoá rồi thì không bị tạo lại. Thông báo quá 30 ngày tự xoá.
- Các loại thông báo:
  - Nhắc dùng: gộp 1 thông báo mỗi ngày.
  - Sắp hết hạn / đã hết hạn: 1 lần cho mỗi hạn.
  - Tổng kết tháng trước: tạo ở lần mở app đầu tiên trong tháng.
  - Sao lưu: khi quá 30 ngày chưa sao lưu, nhắc lại mỗi 7 ngày.
  - Quét Gmail: khi quá 7 ngày chưa quét và đã có Client ID, nhắc lại mỗi 7 ngày.
  - Đánh giá món: món từ 14 ngày, đã dùng từ 3 lần, chưa đánh giá; chỉ nhắc 1 lần.
  - Gợi ý ngừng theo dõi: 1 lần.
- Chuông 🔔 ở header trên mọi trang, kèm số chưa đọc. Trang `#/notifs` chia nhóm Hôm nay / Hôm qua / Trước đó, có nút Đọc tất cả, Xoá đã đọc, × từng cái. Chạm thông báo để mở đúng màn hình và đánh dấu đã đọc.
- Cài đặt: công tắc bật/tắt từng loại (meta `notifyPrefs`). Thông báo không nằm trong file sao lưu.

**Lỗi dễ gặp, nên tránh**
- Khi đổi cấu trúc DB thì thêm `db.version(2)`, KHÔNG sửa `version(1)`. Dữ liệu cũ được giữ nguyên.
- Máy đang cài bản cũ sẽ chạy file JS cũ từ cache cho tới khi service worker mới cài xong. Vì vậy phải tăng `CACHE_VERSION` mỗi lần sửa.
- Sau khi đổi trạng thái đọc/xoá phải cập nhật lại số trên chuông.

## Bước 10: Thông báo ra màn hình khoá + Cài đặt dạng menu

**Đã làm**
- Cài đặt thành menu: Thông báo (`#/settings/notify`), Nhắc sử dụng (`#/settings/remind`), Danh mục, Sao lưu, Quét Gmail. Mỗi dòng có tóm tắt cài đặt hiện tại. Có thêm nút "Tạo thông báo thử" để thử chuông.
- `cloudflare/worker.js`: Worker miễn phí. Tự tạo khoá VAPID (lưu trong KV), lưu đăng ký theo sha256(endpoint), cron `0,30 * * * *` gửi `{"type":"daily"}` tới đúng người đúng giờ (theo múi giờ của từng máy), mỗi ngày 1 lần (`lastSent`). Gặp mã 404/410 thì xoá đăng ký. Có `/test` để gửi thử. Dùng chung được cho nhiều app (trường `app`, biến `ALLOWED_ORIGINS`).
- Nội dung đẩy được mã hoá theo RFC 8291 (aes128gcm) bằng WebCrypto, không cần thư viện. Đã kiểm chứng bằng thư viện `http_ece` (giải mã ra đúng nội dung).
- `js/push.js`: xin quyền, `pushManager.subscribe`, gửi đăng ký và giờ nhận lên Worker. Có bật/tắt, đổi giờ, gửi thử, và kiểm tra trạng thái (khi trình duyệt đổi đăng ký thì tự cập nhật).
- `sw.js`: khi nhận push thì chạy `Notify.generate()` và hiện 1 thông báo gộp (`dailySummary`). Ngày không có việc vẫn hiện "không có việc gì". Chạm vào thì mở `#/notifs`. Cập nhật số trên icon app (`setAppBadge`).

**Lỗi dễ gặp, nên tránh**
- `importScripts` trong service worker phải gọi lúc khởi động (đầu file). Gọi trong sự kiện `push` sẽ lỗi.
- iPhone: mỗi lần push PHẢI hiện thông báo. Nếu push mà không hiện, sau khoảng 3 lần iPhone tự huỷ đăng ký. Vì vậy luôn `showNotification`, kể cả khi lỗi.
- iPhone chỉ cho push khi app được mở từ màn hình chính (iOS 16.4+). Xin quyền phải nằm trong sự kiện bấm của người dùng.
- Headless Chrome không có dịch vụ push. Khi kiểm thử: giả lập `pushManager.subscribe` và gửi push vào service worker bằng CDP `ServiceWorker.deliverPushMessage`.

## Đổi giao diện: "Xanh tươi, bo tròn" (v1.1.0)

**Đã làm**
- Andy chọn phương án B trong 3 mẫu. Màu chính `#059669` (nút) và chuyển màu `#10b981 → #059669` (header). Nền xanh bạc hà `#ecfdf5`, bo góc 20px, chữ `ui-rounded` (font bo tròn có sẵn trên iPhone, không cần tải). Chế độ tối có bảng màu xanh riêng.
- Màu nhạt dùng `rgba(var(--brand-rgb), x)`, nên muốn đổi màu chỉ cần sửa vài biến trong `:root`.
- Logo mới là túi mua sắm có dấu tick (`icons/logo.svg`), hiện ở header. Icon PNG (192, 512, maskable, apple-touch) được vẽ từ SVG bằng Chrome headless. Tab dưới có thêm icon.

**Lỗi dễ gặp, nên tránh**
- Header trang Sản phẩm có nhiều nút nên dòng ngày bị xuống hàng: chỉ ghi ngày, kèm `white-space: nowrap`.
- iPhone giữ icon cũ trên màn hình chính. Muốn có icon mới phải xoá app rồi thêm lại. CẨN THẬN: trên iPhone, mỗi app ở màn hình chính có kho dữ liệu riêng, nên xoá app là MẤT dữ liệu. Phải Sao lưu (xuất file) trước, thêm lại app, rồi Nhập file. Sau đó dán lại địa chỉ Worker, bật lại thông báo đẩy và nhập lại Google Client ID (những phần này không nằm trong file sao lưu).

## Cấu trúc Parser Gmail Shopee
- Người gửi `info@mail.shopee.vn`, tiêu đề `Đơn hàng #<mã> đã giao hàng thành công`. Dùng email "đã giao" thay vì "xác nhận đặt hàng" để không lấy đơn bị huỷ.
- Câu mở đầu: `Đơn hàng #X của bạn đã được giao thành công ngày DD/MM/YYYY.` -> ngày giao.
- Khối `THÔNG TIN ĐƠN HÀNG`: `Mã đơn hàng: #X`, `Ngày đặt hàng: DD/MM/YYYY hh:mm:ss`, `Người bán: <shop>`.
- Mỗi món: dòng `N. <tên>` (tên có thể dài nhiều dòng), rồi `Mẫu mã:` (có thể không có), `Số lượng:`, `Giá: ₫201,480`.
- Cuối: `Tổng tiền`, `Voucher từ Shopee`, `Voucher từ Shop`, `Phí vận chuyển`, `Tổng thanh toán`.
- Email HTML dạng bảng: nhãn và giá trị nằm ở 2 ô. Bộ đọc chuyển HTML thành chữ, mỗi ô 1 dòng, và chấp nhận giá trị cùng dòng hoặc dòng kế tiếp.
- **Giá thực trả** = (`Tổng thanh toán` - `Phí vận chuyển`) chia cho các món theo tỷ lệ giá; dồn phần lệch làm tròn vào món đắt nhất. Lưu ý: `Tổng tiền - voucher` có thể KHÁC `Tổng thanh toán` (có giảm giá khác không ghi trong email, ví dụ đơn quạt 799.000đ trả 576.960đ), nên phải dùng `Tổng thanh toán`.
- Email thật (HTML) có số thứ tự `1.` đứng **một dòng riêng**, tên món ở dòng sau; câu "giao thành công ngày ..." bị xuống dòng giữa chừng. Bộ đọc phải chấp nhận cả hai kiểu. Mẫu thật (đã ẩn thông tin cá nhân) ở `tests/email-mau.txt`; chạy `node tests/test-shopee.js` sau mỗi lần sửa bộ đọc.
- Email Shopee có thể viết tiếng Việt dạng **tổ hợp (NFD)**: chữ "ã" = "a" + dấu riêng, nhìn giống hệt nhưng so khớp chuỗi sẽ trượt. Luôn `text.normalize('NFC')` và xoá ký tự vô hình (`\u200b`, `\u2060`, `\ufeff`...) trước khi đọc.
- Repo công khai: không commit email thật còn tên tài khoản/mã đơn của mình.
- Đoán `Giá` là đơn giá hay thành tiền: nếu `Tổng tiền` = Σ(giá × số lượng) thì là đơn giá.

## Thiết lập Google Cloud OAuth
1. https://console.cloud.google.com -> tạo project mới (miễn phí, không cần thẻ).
2. **APIs & Services -> Library**: tìm **Gmail API** -> Enable.
3. **Google Auth Platform** (hoặc OAuth consent screen): User type **External**, điền tên app + email; **Audience** để **Testing**, thêm chính Gmail của mình vào **Test users**.
4. **Data Access / Scopes**: thêm `https://www.googleapis.com/auth/gmail.readonly`.
5. **Clients** (Credentials) -> Create **OAuth client ID** -> loại **Web application**.
   - Authorized JavaScript origins: `https://<username>.github.io`
   - Authorized redirect URIs: `https://<username>.github.io/<repo>/` (có dấu `/` cuối, phải khớp từng ký tự)
6. Copy **Client ID** (dạng `xxx.apps.googleusercontent.com`), dán vào app. Không cần Client secret.
- Chế độ Testing: Google cảnh báo "chưa xác minh" -> bấm Tiếp tục. Chỉ Test users mới đăng nhập được. Không cần xin Google duyệt.
- Lỗi `redirect_uri_mismatch`: kiểm tra lại dấu `/` cuối và chữ thường/hoa của username.
- Lỗi `access_denied` / `403 org_internal`: chưa thêm Gmail vào Test users.

## Mẹo sử dụng thực tế
_(Cập nhật sau khi dùng thật)_
