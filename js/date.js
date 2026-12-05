/**
 * Tiện ích ngày theo LỊCH ĐỊA PHƯƠNG (YYYY-MM-DD).
 * Không bao giờ dùng toISOString() để lấy "hôm nay" vì nó trả về ngày UTC
 * (ở Việt Nam, trước 7h sáng sẽ bị lùi 1 ngày).
 */
(function (global) {
  'use strict';

  const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /** Date (giờ máy) -> 'YYYY-MM-DD' theo lịch địa phương. */
  function toLocalYMD(date) {
    const d = date instanceof Date ? date : new Date(date);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /** Hôm nay theo lịch địa phương. */
  function todayYMD() {
    return toLocalYMD(new Date());
  }

  /** Kiểm tra chuỗi có phải ngày hợp lệ dạng YYYY-MM-DD. */
  function isValidYMD(s) {
    const m = YMD_RE.exec(s || '');
    if (!m) return false;
    const y = +m[1], mo = +m[2], d = +m[3];
    const t = new Date(Date.UTC(y, mo - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
  }

  /** 'YYYY-MM-DD' -> số ngày kể từ 1970-01-01 (dùng UTC nội bộ để không dính giờ mùa hè). */
  function ymdToDayNumber(s) {
    if (!isValidYMD(s)) throw new Error('Ngày không hợp lệ: ' + s);
    const [y, m, d] = s.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
  }

  function dayNumberToYMD(n) {
    const t = new Date(n * 86400000);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
  }

  /** Cộng/trừ n ngày lịch. addDaysYMD('2026-12-05', -29) -> '2026-11-06' */
  function addDaysYMD(s, n) {
    return dayNumberToYMD(ymdToDayNumber(s) + n);
  }

  /** Số ngày từ a đến b (b - a). daysBetween('2026-12-01','2026-12-05') -> 4 */
  function daysBetween(a, b) {
    return ymdToDayNumber(b) - ymdToDayNumber(a);
  }

  /** Cửa sổ 30 ngày trượt: [today-29, today]. */
  function rolling30Window(today) {
    const end = today || todayYMD();
    return { from: addDaysYMD(end, -29), to: end };
  }

  /** Thời điểm hiện tại dạng ISO (dùng cho createdAt/updatedAt, không dùng để so ngày). */
  function nowISO() {
    return new Date().toISOString();
  }

  /** Hiển thị ngày kiểu Việt Nam: 05/12/2026 */
  function formatVN(s) {
    if (!isValidYMD(s)) return s || '';
    const [y, m, d] = s.split('-');
    return d + '/' + m + '/' + y;
  }

  global.DateUtil = {
    toLocalYMD, todayYMD, isValidYMD, addDaysYMD, daysBetween,
    rolling30Window, nowISO, formatVN,
  };
})(typeof window !== 'undefined' ? window : globalThis);
