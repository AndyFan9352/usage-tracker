/**
 * Cơ sở dữ liệu IndexedDB (qua thư viện Dexie).
 *
 * Bảng (store) và các trường:
 *
 * categories  { id, name, isDefault, createdAt }
 * sources     { id, name, type: 'gmail_shopee' | 'manual_or_custom', isDefault, createdAt }
 * products    { id, name, rawNameFromEmail, orderId, price, categoryId, sourceId,
 *               addedAt (YYYY-MM-DD), satisfaction: 'Bad'|'OK'|'Good'|null,
 *               status: 'active' | 'stopped'      // 'stopped' = Ngừng theo dõi (người dùng chọn)
 *               stoppedAt: YYYY-MM-DD | null,
 *               reminderSnoozedUntil: YYYY-MM-DD | null  // "Nhắc lại sau" (hoãn 1 ngày)
 *               stopSuggestDismissedAt: YYYY-MM-DD | null // đã bấm bỏ qua gợi ý ngừng theo dõi
 *               createdAt, updatedAt }
 *               - price = giá thực trả CUỐI CÙNG (sau khi chia voucher). Số lượng > 1 vẫn là 1 sản phẩm.
 * usageLogs   { id, productId, usedDate (YYYY-MM-DD), createdAt }
 *               - Chỉ mục DUY NHẤT [productId+usedDate]: tối đa 1 lượt dùng/ngày/sản phẩm.
 * meta        { key, value }   // cấu hình nội bộ (phiên bản dữ liệu mẫu, v.v.)
 */
(function (global) {
  'use strict';

  const DB_NAME = 'usage-tracker';

  const DEFAULT_CATEGORIES = ['Thời trang', 'Mỹ phẩm', 'Gia dụng', 'Điện tử', 'Sách', 'Thể thao', 'Khác'];
  const DEFAULT_SOURCES = [
    { name: 'Shopee', type: 'gmail_shopee' },
    { name: 'Nhập tay', type: 'manual_or_custom' },
  ];

  // Hằng số nghiệp vụ dùng ở các bước sau (khai báo một chỗ để dễ chỉnh).
  const RULES = {
    UNUSED_REMINDER_DAYS: 14,  // banner nhắc nếu chưa dùng lần nào sau 14 ngày
    SNOOZE_DAYS: 1,            // "Nhắc lại sau" hoãn 1 ngày
    STOP_SUGGEST_DAYS: 60,     // gợi ý "Ngừng theo dõi" sau 60 ngày từ addedAt
    WINDOW_DAYS: 30,           // tần suất tính theo cửa sổ 30 ngày trượt
  };

  function uuid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    // Dự phòng cho trình duyệt cũ (UUID v4).
    const b = new Uint8Array(16);
    global.crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  const db = new Dexie(DB_NAME);

  // Phiên bản 1 của cấu trúc. Khi cần đổi cấu trúc ở bước sau: thêm db.version(2)... KHÔNG sửa version(1).
  // Chỉ liệt kê các trường cần tìm kiếm/lọc; các trường khác vẫn được lưu bình thường.
  db.version(1).stores({
    categories: 'id, name, isDefault',
    sources: 'id, name, type, isDefault',
    products: 'id, categoryId, sourceId, orderId, addedAt, status, satisfaction',
    usageLogs: 'id, productId, usedDate, &[productId+usedDate]',
    meta: 'key',
  });

  function buildDefaultCategories() {
    const now = DateUtil.nowISO();
    return DEFAULT_CATEGORIES.map((name) => ({ id: uuid(), name, isDefault: true, createdAt: now }));
  }

  function buildDefaultSources() {
    const now = DateUtil.nowISO();
    return DEFAULT_SOURCES.map((s) => ({ id: uuid(), name: s.name, type: s.type, isDefault: true, createdAt: now }));
  }

  // Chạy MỘT LẦN DUY NHẤT khi cơ sở dữ liệu được tạo lần đầu trên máy.
  db.on('populate', function (tx) {
    tx.table('categories').bulkAdd(buildDefaultCategories());
    tx.table('sources').bulkAdd(buildDefaultSources());
    tx.table('meta').put({ key: 'seedVersion', value: 1 });
  });

  /**
   * Xin trình duyệt giữ dữ liệu lâu dài (Safari có thể xoá dữ liệu web không dùng sau 7 ngày
   * nếu KHÔNG cài app ra màn hình chính). Trả về true/false/null (không hỗ trợ).
   */
  async function requestPersistentStorage() {
    if (!navigator.storage || !navigator.storage.persist) return null;
    try {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch (e) {
      return null;
    }
  }

  async function getCounts() {
    const [categories, sources, products, usageLogs] = await Promise.all([
      db.categories.count(), db.sources.count(), db.products.count(), db.usageLogs.count(),
    ]);
    return { categories, sources, products, usageLogs };
  }

  global.AppDB = {
    db, uuid, RULES, DEFAULT_CATEGORIES, DEFAULT_SOURCES,
    requestPersistentStorage, getCounts,
  };
})(typeof window !== 'undefined' ? window : globalThis);
