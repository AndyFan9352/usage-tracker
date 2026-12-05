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

  // ---------- Bước 2: thêm/sửa dữ liệu ----------

  /** Chuẩn hoá tên: bỏ khoảng trắng thừa. */
  function cleanName(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  /** Khoá so sánh trùng tên: không phân biệt hoa/thường. */
  function nameKey(s) {
    return cleanName(s).toLocaleLowerCase('vi');
  }

  async function findByName(table, name) {
    const key = nameKey(name);
    const all = await db[table].toArray();
    return all.find((x) => nameKey(x.name) === key) || null;
  }

  /** Thêm danh mục mới. Nếu tên đã có (không phân biệt hoa thường) thì trả về cái cũ. */
  async function addCategory(name) {
    const n = cleanName(name);
    if (!n) throw new Error('Tên danh mục không được để trống');
    const existing = await findByName('categories', n);
    if (existing) return { item: existing, created: false };
    const item = { id: uuid(), name: n, isDefault: false, createdAt: DateUtil.nowISO() };
    await db.categories.add(item);
    return { item, created: true };
  }

  /** Thêm nguồn mua mới (luôn là 'manual_or_custom'). */
  async function addSource(name) {
    const n = cleanName(name);
    if (!n) throw new Error('Tên nguồn không được để trống');
    const existing = await findByName('sources', n);
    if (existing) return { item: existing, created: false };
    const item = { id: uuid(), name: n, type: 'manual_or_custom', isDefault: false, createdAt: DateUtil.nowISO() };
    await db.sources.add(item);
    return { item, created: true };
  }

  /** Kiểm tra dữ liệu form sản phẩm. Trả về object đã làm sạch hoặc ném lỗi tiếng Việt. */
  async function validateProductInput(input) {
    const name = cleanName(input.name);
    if (!name) throw new Error('Vui lòng nhập tên sản phẩm');
    if (name.length > 120) throw new Error('Tên sản phẩm tối đa 120 ký tự');

    let price = input.price;
    if (price === '' || price === undefined || price === null) price = null;
    else {
      price = Number(price);
      if (!Number.isFinite(price) || price < 0) throw new Error('Giá không hợp lệ');
      price = Math.round(price);
    }

    const addedAt = input.addedAt;
    if (!DateUtil.isValidYMD(addedAt)) throw new Error('Ngày đưa vào app không hợp lệ');
    if (addedAt > DateUtil.todayYMD()) throw new Error('Ngày đưa vào app không được ở tương lai');

    if (!(await db.categories.get(input.categoryId))) throw new Error('Vui lòng chọn danh mục');
    if (!(await db.sources.get(input.sourceId))) throw new Error('Vui lòng chọn nguồn mua');

    const orderId = cleanName(input.orderId) || null;
    return { name, price, addedAt, categoryId: input.categoryId, sourceId: input.sourceId, orderId };
  }

  /** Thêm sản phẩm nhập tay. */
  async function addProduct(input) {
    const v = await validateProductInput(input);
    const now = DateUtil.nowISO();
    const product = {
      id: uuid(),
      name: v.name,
      rawNameFromEmail: null,
      orderId: v.orderId,
      price: v.price,
      categoryId: v.categoryId,
      sourceId: v.sourceId,
      addedAt: v.addedAt,
      satisfaction: null,
      status: 'active',
      stoppedAt: null,
      reminderSnoozedUntil: null,
      stopSuggestDismissedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await db.products.add(product);
    return product;
  }

  /** Sửa thông tin sản phẩm (chỉ các trường của form; không đụng trạng thái/đánh giá/lượt dùng). */
  async function updateProduct(id, input) {
    const existing = await db.products.get(id);
    if (!existing) throw new Error('Không tìm thấy sản phẩm');
    const v = await validateProductInput(input);
    await db.products.update(id, { ...v, updatedAt: DateUtil.nowISO() });
    return db.products.get(id);
  }

  global.AppDB = {
    db, uuid, RULES, DEFAULT_CATEGORIES, DEFAULT_SOURCES,
    requestPersistentStorage, getCounts,
    cleanName, addCategory, addSource, addProduct, updateProduct,
  };
})(typeof window !== 'undefined' ? window : globalThis);
