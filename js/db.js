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
 *               reminderDismissedAt: (cũ, Bước 3, không còn dùng)
 *               --- Bước 6 ---
 *               expiryDate: YYYY-MM-DD | null           // hạn sử dụng (không bắt buộc)
 *               expirySuggestDismissedAt: YYYY-MM-DD | null // đã bỏ qua gợi ý ngừng theo dõi vì hết hạn
 *               reminderEnabled: boolean | undefined     // undefined = theo mặc định (bật)
 *               reminderStartDays / reminderIntervalDays: number | undefined // undefined = theo Cài đặt
 *               reminderSnoozedUntil: dùng chung cho "Nhắc lại mai" (+1 ngày) và "Bỏ qua lần này" (+Y ngày)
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
  // Phiên bản 2 (Bước 9): thêm bảng thông báo trong app. Không đổi các bảng cũ.
  // notifications { id, key (duy nhất, chống tạo trùng), type, title, body, link, date (YYYY-MM-DD), createdAt (ISO), read: 0|1 }
  db.version(2).stores({
    notifications: 'id, &key, type, date, createdAt, read',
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
    const out = { name, price, addedAt, categoryId: input.categoryId, sourceId: input.sourceId, orderId };

    // Bước 6: hạn sử dụng + nhắc nhở (chỉ kiểm tra khi form có gửi lên).
    if ('expiryDate' in input) {
      const e = input.expiryDate || null;
      if (e && !DateUtil.isValidYMD(e)) throw new Error('Hạn sử dụng không hợp lệ');
      out.expiryDate = e;
    }
    if ('reminderEnabled' in input) {
      out.reminderEnabled = !!input.reminderEnabled;
      if (out.reminderEnabled) {
        out.reminderStartDays = checkDays(input.reminderStartDays, 'Số ngày bắt đầu nhắc');
        out.reminderIntervalDays = checkDays(input.reminderIntervalDays, 'Số ngày lặp lại');
      }
    }
    return out;
  }

  function checkDays(v, label) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 365) throw new Error(label + ' phải từ 1 đến 365');
    return n;
  }

  /** Thêm sản phẩm nhập tay. */
  async function addProduct(input) {
    const v = await validateProductInput(input);
    const now = DateUtil.nowISO();
    const product = {
      id: uuid(),
      name: v.name,
      rawNameFromEmail: input.rawNameFromEmail ? String(input.rawNameFromEmail).trim() : null,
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
      reminderDismissedAt: null,
      expiryDate: v.expiryDate || null,
      expirySuggestDismissedAt: null,
      reminderEnabled: v.reminderEnabled,
      reminderStartDays: v.reminderStartDays,
      reminderIntervalDays: v.reminderIntervalDays,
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

  /** Xoá sản phẩm và toàn bộ lượt dùng của nó (một giao dịch, không xoá dở dang). */
  async function deleteProduct(id) {
    await db.transaction('rw', db.products, db.usageLogs, async () => {
      await db.usageLogs.where('productId').equals(id).delete();
      await db.products.delete(id);
    });
  }

  // ---------- Bước 3: lượt dùng, tần suất, nhắc nhở ----------

  /**
   * Đánh dấu đã dùng vào ngày usedDate (mặc định hôm nay). Tối đa 1 lượt/ngày.
   * Trả về { created: true } nếu thêm mới, { created: false } nếu ngày đó đã có.
   */
  async function markUsed(productId, usedDate) {
    const today = DateUtil.todayYMD();
    const d = usedDate || today;
    if (!DateUtil.isValidYMD(d)) throw new Error('Ngày không hợp lệ');
    if (d > today) throw new Error('Không thể đánh dấu cho ngày trong tương lai');
    if (!(await db.products.get(productId))) throw new Error('Không tìm thấy sản phẩm');
    try {
      await db.usageLogs.add({ id: uuid(), productId, usedDate: d, createdAt: DateUtil.nowISO() });
      return { created: true };
    } catch (e) {
      if (e && e.name === 'ConstraintError') return { created: false };
      throw e;
    }
  }

  /** Xoá lượt dùng của sản phẩm vào ngày usedDate. */
  async function removeUsage(productId, usedDate) {
    return db.usageLogs.where('[productId+usedDate]').equals([productId, usedDate]).delete();
  }

  /**
   * Thống kê lượt dùng cho mọi sản phẩm.
   * Trả về Map productId -> { total, count30, lastUsed, usedToday, dates: Set }
   */
  async function getUsageStats(today) {
    const t = today || DateUtil.todayYMD();
    const from = DateUtil.addDaysYMD(t, -(RULES.WINDOW_DAYS - 1));
    const logs = await db.usageLogs.toArray();
    const map = new Map();
    for (const l of logs) {
      let s = map.get(l.productId);
      if (!s) { s = { total: 0, count30: 0, lastUsed: null, usedToday: false, dates: new Set() }; map.set(l.productId, s); }
      s.total++;
      s.dates.add(l.usedDate);
      if (l.usedDate >= from && l.usedDate <= t) s.count30++;
      if (l.usedDate === t) s.usedToday = true;
      if (!s.lastUsed || l.usedDate > s.lastUsed) s.lastUsed = l.usedDate;
    }
    return map;
  }

  const EMPTY_STATS = Object.freeze({ total: 0, count30: 0, lastUsed: null, usedToday: false, dates: new Set() });

  // ---------- Bước 6: cài đặt, quy tắc nhắc mới, hạn sử dụng ----------

  const DEFAULT_SETTINGS = Object.freeze({ reminderStartDays: 14, reminderIntervalDays: 7, expirySoonDays: 7 });

  async function getSettings() {
    const s = (await db.meta.get('settings')) || {};
    return { ...DEFAULT_SETTINGS, ...(s.value || {}) };
  }

  /** Lưu cài đặt. applyToAll = ghi mức nhắc mặc định mới vào tất cả món đang có. */
  async function saveSettings(input, applyToAll) {
    const v = {
      reminderStartDays: checkDays(input.reminderStartDays, 'Số ngày bắt đầu nhắc'),
      reminderIntervalDays: checkDays(input.reminderIntervalDays, 'Số ngày lặp lại'),
      expirySoonDays: checkDays(input.expirySoonDays, 'Số ngày báo sắp hết hạn'),
    };
    await db.meta.put({ key: 'settings', value: v });
    if (applyToAll) {
      // Chỉ đổi số ngày; món nào đang tắt nhắc thì vẫn giữ tắt.
      await db.products.toCollection().modify({
        reminderStartDays: v.reminderStartDays, reminderIntervalDays: v.reminderIntervalDays,
      });
    }
    return v;
  }

  /** Cài nhắc thực tế của 1 món (món cũ chưa có cài riêng thì theo mặc định, bật). */
  function reminderOf(p, settings) {
    return {
      enabled: p.reminderEnabled !== false,
      start: p.reminderStartDays || settings.reminderStartDays,
      interval: p.reminderIntervalDays || settings.reminderIntervalDays,
      custom: p.reminderStartDays !== undefined && p.reminderStartDays !== null,
    };
  }

  /**
   * Ngày tới hạn nhắc (chưa tính hoãn): lần đầu = addedAt + X; sau khi có dùng = lần dùng gần nhất + Y
   * (nhưng không sớm hơn addedAt + X). null nếu tắt nhắc hoặc đã ngừng theo dõi.
   */
  function reminderDueDate(p, lastUsed, settings) {
    const r = reminderOf(p, settings);
    if (!r.enabled || p.status === 'stopped') return null;
    const first = DateUtil.addDaysYMD(p.addedAt, r.start);
    if (!lastUsed) return first;
    const next = DateUtil.addDaysYMD(lastUsed, r.interval);
    return next > first ? next : first;
  }

  /** Ngày sẽ nhắc tiếp theo (đã tính hoãn), để hiển thị. */
  function nextReminderDate(p, lastUsed, settings) {
    const due = reminderDueDate(p, lastUsed, settings);
    if (!due) return null;
    return p.reminderSnoozedUntil && p.reminderSnoozedUntil > due ? p.reminderSnoozedUntil : due;
  }

  /** 'expired' | 'soon' | null, kèm số ngày còn lại (âm = đã quá hạn). */
  function expiryState(p, today, settings) {
    if (!p.expiryDate) return null;
    const left = DateUtil.daysBetween(today, p.expiryDate);
    if (left < 0) return { kind: 'expired', left };
    if (left <= settings.expirySoonDays) return { kind: 'soon', left };
    return null;
  }

  /**
   * Danh sách cần nhắc khi mở app.
   * due: tới hạn nhắc dùng hôm nay (đang theo dõi, bật nhắc, hết hoãn).
   * expiry: đã hết hạn (chưa bỏ qua) hoặc sắp hết hạn.
   * stopSuggest: đang theo dõi, đã >= 60 ngày từ addedAt, chưa Bỏ qua gợi ý.
   */
  async function getReminders(today) {
    const t = today || DateUtil.todayYMD();
    const [products, stats, settings] = await Promise.all([db.products.toArray(), getUsageStats(t), getSettings()]);
    const due = [];
    const expiry = [];
    const stopSuggest = [];
    for (const p of products) {
      if (p.status === 'stopped') continue;
      const age = DateUtil.daysBetween(p.addedAt, t);
      const st = stats.get(p.id) || EMPTY_STATS;
      const next = nextReminderDate(p, st.lastUsed, settings);
      if (next && next <= t && !st.usedToday) {
        due.push({ product: p, age, lastUsed: st.lastUsed, idle: st.lastUsed ? DateUtil.daysBetween(st.lastUsed, t) : age });
      }
      const ex = expiryState(p, t, settings);
      if (ex && !(ex.kind === 'expired' && p.expirySuggestDismissedAt)) expiry.push({ product: p, ...ex });
      if (age >= RULES.STOP_SUGGEST_DAYS && !p.stopSuggestDismissedAt) {
        stopSuggest.push({ product: p, age, stats: st });
      }
    }
    due.sort((a, b) => b.idle - a.idle);
    expiry.sort((a, b) => a.left - b.left);
    stopSuggest.sort((a, b) => b.age - a.age);
    return { due, expiry, stopSuggest, settings };
  }

  function touch(id, changes) {
    return db.products.update(id, { ...changes, updatedAt: DateUtil.nowISO() });
  }

  /** "Nhắc lại mai": hoãn 1 ngày. */
  function snoozeReminder(id) {
    return touch(id, { reminderSnoozedUntil: DateUtil.addDaysYMD(DateUtil.todayYMD(), RULES.SNOOZE_DAYS) });
  }

  /** "Bỏ qua lần này": không nhắc tới chu kỳ sau (+Y ngày). */
  async function skipReminder(id) {
    const [p, settings] = await Promise.all([db.products.get(id), getSettings()]);
    const r = reminderOf(p, settings);
    return touch(id, { reminderSnoozedUntil: DateUtil.addDaysYMD(DateUtil.todayYMD(), r.interval) });
  }

  /** Bỏ qua gợi ý ngừng theo dõi vì hết hạn. */
  function dismissExpirySuggest(id) {
    return touch(id, { expirySuggestDismissedAt: DateUtil.todayYMD() });
  }

  /** Bỏ qua gợi ý ngừng theo dõi. */
  function dismissStopSuggest(id) {
    return touch(id, { stopSuggestDismissedAt: DateUtil.todayYMD() });
  }

  /** Ngừng theo dõi / theo dõi lại (do người dùng chọn). */
  function setTracking(id, active) {
    return touch(id, active
      ? { status: 'active', stoppedAt: null }
      : { status: 'stopped', stoppedAt: DateUtil.todayYMD() });
  }

  // ---------- Bước 4: đánh giá, sao lưu ----------

  const SATISFACTION = ['Bad', 'OK', 'Good'];

  /** Người dùng tự đánh giá. value = 'Bad' | 'OK' | 'Good' | null (bỏ đánh giá). */
  async function setSatisfaction(id, value) {
    if (value !== null && !SATISFACTION.includes(value)) throw new Error('Mức đánh giá không hợp lệ');
    return touch(id, { satisfaction: value });
  }

  const BACKUP_APP = 'usage-tracker';
  const BACKUP_FORMAT = 1;
  const TABLES = ['categories', 'sources', 'products', 'usageLogs'];

  /** Gom toàn bộ dữ liệu thành 1 object để xuất file JSON. */
  async function exportData() {
    const data = {};
    for (const t of TABLES) data[t] = await db[t].toArray();
    return {
      app: BACKUP_APP,
      format: BACKUP_FORMAT,
      exportedAt: DateUtil.nowISO(),
      exportedDate: DateUtil.todayYMD(),
      counts: Object.fromEntries(TABLES.map((t) => [t, data[t].length])),
      settings: await getSettings(),
      data,
    };
  }

  async function markExported() {
    await db.meta.put({ key: 'lastExportDate', value: DateUtil.todayYMD() });
  }

  async function getMeta(key) {
    const r = await db.meta.get(key);
    return r ? r.value : null;
  }

  /**
   * Kiểm tra file sao lưu. Trả về dữ liệu đã làm sạch, hoặc ném lỗi tiếng Việt.
   * Không ghi gì vào máy.
   */
  function validateBackup(obj) {
    if (!obj || typeof obj !== 'object' || obj.app !== BACKUP_APP || !obj.data) {
      throw new Error('File không phải bản sao lưu của Usage Tracker');
    }
    if (obj.format > BACKUP_FORMAT) throw new Error('File được tạo từ phiên bản app mới hơn. Hãy cập nhật app trước.');
    const d = obj.data;
    for (const t of TABLES) if (!Array.isArray(d[t])) throw new Error('File thiếu dữ liệu "' + t + '"');
    const hasId = (x) => x && typeof x.id === 'string' && x.id;
    for (const t of TABLES) if (!d[t].every(hasId)) throw new Error('File có bản ghi "' + t + '" bị thiếu id');
    if (!d.categories.every((c) => typeof c.name === 'string')) throw new Error('Danh mục bị lỗi tên');
    if (!d.sources.every((s) => typeof s.name === 'string')) throw new Error('Nguồn mua bị lỗi tên');
    if (!d.products.every((p) => typeof p.name === 'string' && DateUtil.isValidYMD(p.addedAt))) {
      throw new Error('Có sản phẩm bị lỗi tên hoặc ngày');
    }
    const productIds = new Set(d.products.map((p) => p.id));
    // Bỏ lượt dùng trùng ngày hoặc trỏ tới sản phẩm không tồn tại (không làm hỏng cả lần nhập).
    const seen = new Set();
    const usageLogs = [];
    let skipped = 0;
    for (const l of d.usageLogs) {
      const k = l.productId + '|' + l.usedDate;
      if (!productIds.has(l.productId) || !DateUtil.isValidYMD(l.usedDate) || seen.has(k)) { skipped++; continue; }
      seen.add(k);
      usageLogs.push(l);
    }
    const settings = obj.settings && typeof obj.settings === 'object' ? obj.settings : null;
    return { data: { categories: d.categories, sources: d.sources, products: d.products, usageLogs }, skipped, exportedAt: obj.exportedAt || null, settings };
  }

  /** Thay TOÀN BỘ dữ liệu bằng dữ liệu đã kiểm tra (một giao dịch: lỗi giữa chừng thì không đổi gì). */
  async function replaceAll(data) {
    await db.transaction('rw', db.categories, db.sources, db.products, db.usageLogs, async () => {
      for (const t of TABLES) {
        await db[t].clear();
        await db[t].bulkAdd(data[t]);
      }
    });
  }

  /**
   * Nhập file sao lưu = GHI ĐÈ. Trước khi ghi đè, tự lưu bản sao dữ liệu hiện tại vào máy
   * (meta 'preImportBackup') để có thể khôi phục nếu nhập nhầm file.
   */
  async function importBackup(obj) {
    const v = validateBackup(obj);
    const snapshot = await exportData();
    await db.meta.put({ key: 'preImportBackup', value: snapshot });
    await replaceAll(v.data);
    if (v.settings) await saveSettings({ ...DEFAULT_SETTINGS, ...v.settings }).catch(() => {});
    return { counts: Object.fromEntries(TABLES.map((t) => [t, v.data[t].length])), skipped: v.skipped };
  }

  /** Khôi phục dữ liệu như trước lần nhập gần nhất. */
  async function restorePreImport() {
    const snap = await getMeta('preImportBackup');
    if (!snap) throw new Error('Không có bản sao trước khi nhập');
    const v = validateBackup(snap);
    await replaceAll(v.data);
    if (v.settings) await saveSettings({ ...DEFAULT_SETTINGS, ...v.settings }).catch(() => {});
    await db.meta.delete('preImportBackup');
  }

  global.AppDB = {
    db, uuid, RULES, DEFAULT_CATEGORIES, DEFAULT_SOURCES,
    requestPersistentStorage, getCounts,
    cleanName, addCategory, addSource, addProduct, updateProduct, deleteProduct,
    markUsed, removeUsage, getUsageStats, getReminders, EMPTY_STATS,
    snoozeReminder, skipReminder, dismissExpirySuggest, dismissStopSuggest, setTracking,
    DEFAULT_SETTINGS, getSettings, saveSettings, reminderOf, reminderDueDate, nextReminderDate, expiryState,
    SATISFACTION, setSatisfaction, exportData, markExported, getMeta,
    validateBackup, importBackup, restorePreImport,
  };
})(typeof window !== 'undefined' ? window : globalThis);
