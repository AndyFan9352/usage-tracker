/* Bước 9: thông báo trong app (chuông 🔔).
 * Không dùng DOM, để Bước 10 dùng lại được trong service worker.
 * Thông báo được TẠO khi mở app (generate), lưu ở bảng notifications, tự xoá sau 30 ngày.
 * Mỗi thông báo có "key" duy nhất nên mở app nhiều lần cũng không bị tạo trùng.
 */
(function (global) {
  'use strict';
  const A = () => global.AppDB;

  const TYPES = [
    { id: 'use', icon: '⏰', label: 'Nhắc sử dụng', hint: 'Gộp 1 thông báo/ngày cho các món tới hạn' },
    { id: 'expiry', icon: '⚠️', label: 'Hạn sử dụng', hint: 'Sắp hết hạn (theo mốc ở trên) và đã hết hạn' },
    { id: 'monthly', icon: '📊', label: 'Tổng kết chi tiêu tháng', hint: 'Ngày 1 hằng tháng, cho tháng trước' },
    { id: 'backup', icon: '💾', label: 'Nhắc sao lưu', hint: 'Khi quá 30 ngày chưa xuất file' },
    { id: 'gmail', icon: '📧', label: 'Nhắc quét Gmail', hint: 'Khi quá 7 ngày chưa quét' },
    { id: 'rate', icon: '⭐', label: 'Nhắc đánh giá món', hint: 'Món ≥ 14 ngày, đã dùng ≥ 3 lần, chưa đánh giá' },
    { id: 'stop', icon: '💡', label: 'Gợi ý ngừng theo dõi', hint: 'Món đã ≥ 60 ngày trong app' },
  ];
  const RULES = Object.freeze({
    KEEP_DAYS: 30, BACKUP_DAYS: 30, GMAIL_DAYS: 7, REPEAT_DAYS: 7, RATE_MIN_AGE: 14, RATE_MIN_USES: 3,
  });

  async function getPrefs() {
    const v = await A().getMeta('notifyPrefs');
    const out = {};
    for (const t of TYPES) out[t.id] = !(v && v[t.id] === false);
    return out;
  }

  async function setPref(type, on) {
    const prefs = await getPrefs();
    prefs[type] = !!on;
    await A().db.meta.put({ key: 'notifyPrefs', value: prefs });
    return prefs;
  }

  function shortMoney(n) {
    if (n >= 1e6) return (Math.round(n / 1e5) / 10).toString().replace('.', ',') + 'tr';
    if (n >= 1000) return Math.round(n / 1000) + 'k';
    return n + 'đ';
  }
  const fmtVND = (n) => Number(n).toLocaleString('vi-VN') + 'đ';

  function namesLine(list) {
    const names = list.slice(0, 3).map((p) => p.name);
    return names.join(', ') + (list.length > 3 ? ' và ' + (list.length - 3) + ' món khác' : '');
  }

  /** Lần gần nhất đã tạo thông báo loại này (YYYY-MM-DD) hoặc null. */
  async function lastOfType(type) {
    const list = await A().db.notifications.where('type').equals(type).toArray();
    return list.reduce((max, n) => (!max || n.date > max ? n.date : max), null);
  }

  /**
   * Tạo các thông báo còn thiếu cho ngày "today". Trả về số thông báo mới.
   * Không tạo lại thông báo đã có: mọi key đã tạo được nhớ ở meta 'notifyDone',
   * nên dù người dùng đã xoá thông báo cũng không bị tạo lại.
   */
  async function generate(today) {
    const AppDB = A();
    const db = AppDB.db;
    const t = today || DateUtil.todayYMD();
    const prefs = await getPrefs();
    const done = (await AppDB.getMeta('notifyDone')) || {};
    const fresh = [];
    // Mọi key đã tạo đều được nhớ trong 'notifyDone': người dùng xoá rồi thì không tạo lại.
    const add = (key, type, title, body, link) => {
      if (done[key]) return;
      fresh.push({ key, type, title, body, link });
    };

    const [rem, stats, products] = await Promise.all([AppDB.getReminders(t), AppDB.getUsageStats(t), db.products.toArray()]);

    if (prefs.use && rem.due.length) {
      add('use:' + t, 'use', rem.due.length + ' món cần dùng hôm nay', namesLine(rem.due.map((r) => r.product)), '#/');
    }
    if (prefs.expiry) {
      for (const r of rem.expiry) {
        const p = r.product;
        if (r.kind === 'expired') {
          add('exp:' + p.id + ':' + p.expiryDate, 'expiry', p.name + ' đã hết hạn',
            'Hết hạn ' + DateUtil.formatVN(p.expiryDate) + '. Chạm để ngừng theo dõi hoặc bỏ qua', '#/p/' + p.id);
        } else {
          add('soon:' + p.id + ':' + p.expiryDate, 'expiry', p.name + ' sắp hết hạn',
            (r.left === 0 ? 'Hết hạn hôm nay' : 'Còn ' + r.left + ' ngày') + ' (' + DateUtil.formatVN(p.expiryDate) + ')', '#/p/' + p.id);
        }
      }
    }
    if (prefs.monthly && products.length) {
      const [y, m] = t.split('-').map(Number);
      const pd = new Date(y, m - 2, 1);
      const prev = pd.getFullYear() + '-' + String(pd.getMonth() + 1).padStart(2, '0');
      const items = products.filter((p) => p.addedAt.slice(0, 7) === prev && typeof p.price === 'number');
      const firstMonth = products.reduce((min, p) => (!min || p.addedAt < min ? p.addedAt : min), null).slice(0, 7);
      if (firstMonth <= prev) {
        const total = items.reduce((s, p) => s + p.price, 0);
        let body = fmtVND(total) + ' · ' + items.length + ' món';
        if (total > 0) {
          const byCat = new Map();
          for (const p of items) byCat.set(p.categoryId, (byCat.get(p.categoryId) || 0) + p.price);
          const [cid, v] = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
          const cat = await db.categories.get(cid);
          body += ' · nhiều nhất: ' + (cat ? cat.name : 'Không rõ') + ' (' + Math.round(v / total * 100) + '%)';
        }
        add('month:' + prev, 'monthly', 'Tổng kết chi tiêu tháng ' + (pd.getMonth() + 1) + '/' + pd.getFullYear(), body, '#/spend');
      }
    }
    if (prefs.backup && products.length) {
      const last = await AppDB.getMeta('lastExportDate');
      const since = last ? DateUtil.daysBetween(last, t) : null;
      const prevN = await lastOfType('backup');
      if ((since === null || since > RULES.BACKUP_DAYS) && (!prevN || DateUtil.daysBetween(prevN, t) >= RULES.REPEAT_DAYS)) {
        add('backup:' + t, 'backup', since === null ? 'Bạn chưa sao lưu lần nào' : 'Đã ' + since + ' ngày chưa sao lưu', 'Chạm để xuất file sao lưu', '#/info');
      }
    }
    if (prefs.gmail && global.Gmail && global.Gmail.getClientId && (await global.Gmail.getClientId())) {
      const last = await AppDB.getMeta('gmailLastScan');
      const since = last ? DateUtil.daysBetween(last, t) : null;
      const prevN = await lastOfType('gmail');
      if ((since === null || since > RULES.GMAIL_DAYS) && (!prevN || DateUtil.daysBetween(prevN, t) >= RULES.REPEAT_DAYS)) {
        add('gmail:' + t, 'gmail', since === null ? 'Bạn chưa quét Gmail lần nào' : since + ' ngày chưa quét Gmail', 'Có thể có đơn Shopee mới', '#/gmail');
      }
    }
    if (prefs.rate) {
      for (const p of products) {
        if (p.status === 'stopped' || p.satisfaction) continue;
        const st = stats.get(p.id);
        if (DateUtil.daysBetween(p.addedAt, t) >= RULES.RATE_MIN_AGE && st && st.total >= RULES.RATE_MIN_USES) {
          add('rate:' + p.id, 'rate', 'Bạn thấy "' + p.name + '" thế nào?', 'Đã dùng ' + st.total + ' lần. Chạm để đánh giá Good / OK / Bad', '#/p/' + p.id);
        }
      }
    }
    if (prefs.stop) {
      for (const r of rem.stopSuggest) {
        add('stop:' + r.product.id, 'stop', 'Gợi ý ngừng theo dõi: ' + r.product.name,
          'Đã ' + r.age + ' ngày trong app, ' + (r.stats.total ? 'dùng ' + r.stats.total + ' lần' : 'chưa dùng lần nào'), '#/suggest');
      }
    }

    // Ghi vào máy, bỏ qua key đã có.
    const keys = fresh.map((n) => n.key);
    const existing = new Set((await db.notifications.where('key').anyOf(keys).toArray()).map((n) => n.key));
    const now = DateUtil.nowISO();
    const rows = fresh.filter((n) => !existing.has(n.key)).map((n) => ({
      id: AppDB.uuid(), key: n.key, type: n.type, title: n.title, body: n.body, link: n.link, date: t, createdAt: now, read: 0,
    }));
    if (rows.length) await db.notifications.bulkAdd(rows);
    let doneChanged = false;
    for (const n of fresh) { done[n.key] = t; doneChanged = true; }
    // Key theo ngày (nhắc dùng, sao lưu, Gmail) quá 60 ngày thì bỏ khỏi bộ nhớ cho gọn.
    const cut = DateUtil.addDaysYMD(t, -60);
    for (const k of Object.keys(done)) {
      if (/^(use|backup|gmail):/.test(k) && done[k] < cut) { delete done[k]; doneChanged = true; }
    }
    if (doneChanged) await db.meta.put({ key: 'notifyDone', value: done });

    // Dọn thông báo cũ hơn 30 ngày.
    await db.notifications.where('date').below(DateUtil.addDaysYMD(t, -RULES.KEEP_DAYS)).delete();
    return rows.length;
  }

  /** Bước 10: thêm 2 thông báo thử vào chuông để thử đọc / xoá. */
  async function createTest() {
    const AppDB = A();
    const t = DateUtil.todayYMD();
    const now = DateUtil.nowISO();
    const stamp = Date.now();
    await AppDB.db.notifications.bulkAdd([
      { id: AppDB.uuid(), key: 'test:' + stamp + ':1', type: 'use', title: 'Thông báo thử 1', body: 'Chạm để mở trang Sản phẩm', link: '#/', date: t, createdAt: now, read: 0 },
      { id: AppDB.uuid(), key: 'test:' + stamp + ':2', type: 'backup', title: 'Thông báo thử 2', body: 'Chạm để mở trang Sao lưu', link: '#/info', date: t, createdAt: now, read: 0 },
    ]);
  }

  /** Nội dung thông báo đẩy hằng ngày: gộp các thông báo chưa đọc (mới nhất trước). */
  async function dailySummary() {
    const items = (await list()).filter((n) => !n.read);
    const icon = Object.fromEntries(TYPES.map((x) => [x.id, x.icon]));
    if (!items.length) return { count: 0, title: 'Hôm nay không có việc gì cần làm ✅', body: 'Chạm để mở app' };
    const lines = items.slice(0, 4).map((n) => (n.key.startsWith('exp:') ? '🚫' : icon[n.type] || '🔔') + ' ' + n.title);
    if (items.length > 4) lines.push('… và ' + (items.length - 4) + ' việc khác');
    return { count: items.length, title: 'Hôm nay có ' + items.length + ' việc', body: lines.join('\n') };
  }

  function unreadCount() { return A().db.notifications.where('read').equals(0).count(); }
  const ORDER = ['use', 'expiry', 'rate', 'stop', 'monthly', 'backup', 'gmail'];
  async function list() {
    const all = await A().db.notifications.toArray();
    return all.sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : ORDER.indexOf(a.type) - ORDER.indexOf(b.type)));
  }
  function markRead(id) { return A().db.notifications.update(id, { read: 1 }); }
  function markAllRead() { return A().db.notifications.where('read').equals(0).modify({ read: 1 }); }
  function remove(id) { return A().db.notifications.delete(id); }
  function removeRead() { return A().db.notifications.where('read').equals(1).delete(); }

  global.Notify = { TYPES, RULES, getPrefs, setPref, generate, createTest, dailySummary, unreadCount, list, markRead, markAllRead, remove, removeRead, shortMoney };
})(typeof window !== 'undefined' ? window : globalThis);
