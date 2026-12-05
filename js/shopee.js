/**
 * Bộ đọc email Shopee "Đơn hàng #X đã giao hàng thành công" (Bước 5).
 * Hàm thuần (không gọi mạng, không đụng DB) để dễ kiểm thử.
 *
 * Cấu trúc email đã kiểm chứng (12/2026), mỗi nhãn có thể cùng dòng hoặc dòng kế tiếp với giá trị:
 *   Đơn hàng #261202SDRMTUHN của bạn đã được giao thành công ngày 03/12/2026.
 *   Mã đơn hàng: #261202SDRMTUHN | Ngày đặt hàng: 02/12/2026 08:22:59 | Người bán: mcbookssaigon
 *   1. <tên món, có thể nhiều dòng>
 *   Mẫu mã: GT Sơ cấp 1        (có thể không có)
 *   Số lượng: 1
 *   Giá: ₫201,480
 *   ...
 *   Tổng tiền: ₫201,480 | Voucher từ Shopee: ₫35,876 | Voucher từ Shop: ₫10,000
 *   Phí vận chuyển: ₫0 | Tổng thanh toán: ₫155,604
 */
(function (global) {
  'use strict';

  const LABELS = {
    'mã đơn hàng': 'orderId',
    'ngày đặt hàng': 'orderDate',
    'người bán': 'seller',
    'mẫu mã': 'variant',
    'phân loại hàng': 'variant',
    'số lượng': 'qty',
    'giá': 'price',
    'tổng tiền': 'subtotal',
    'tổng tiền hàng': 'subtotal',
    'voucher từ shopee': 'voucherShopee',
    'voucher từ shop': 'voucherShop',
    'phí vận chuyển': 'shipping',
    'tổng thanh toán': 'total',
  };
  const LABEL_RE = new RegExp('^(' + Object.keys(LABELS).sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/ /g, '\\s+')).join('|') + ')\\s*:\\s*(.*)$', 'i');

  /** "₫201,480" / "201.480đ" -> 201480 ; không có số -> null */
  function money(s) {
    const d = String(s || '').replace(/[^\d]/g, '');
    return d ? Number(d) : null;
  }

  /** "03/12/2026" -> "2026-12-03" */
  function vnDateToYMD(s) {
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s || '');
    if (!m) return null;
    return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  }

  /** HTML email -> văn bản, mỗi khối/ô bảng một dòng. Chỉ chạy trong trình duyệt. */
  function htmlToText(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,head').forEach((n) => n.remove());
    const BLOCK = /^(P|DIV|BR|TR|TD|TH|LI|H[1-6]|TABLE|TBODY|SECTION|CENTER)$/;
    let out = '';
    (function walk(n) {
      if (n.nodeType === 3) { out += n.nodeValue; return; }
      if (n.nodeType !== 1) return;
      const block = BLOCK.test(n.tagName);
      if (block) out += '\n';
      for (const c of n.childNodes) walk(c);
      if (block) out += '\n';
    })(doc.body || doc.documentElement);
    return out;
  }

  /**
   * Đọc nội dung chữ của email. Trả về đơn hàng hoặc null nếu không nhận ra.
   * { orderId, orderDate, deliveredDate, seller, items: [{ rawName, variant, qty, price }],
   *   subtotal, voucherShopee, voucherShop, shipping, total }
   */
  function parseText(text) {
    const lines = String(text || '')
      // Email có thể viết tiếng Việt dạng tổ hợp (NFD: "a" + dấu riêng). Chuẩn hoá về NFC để so khớp nhãn.
      .normalize('NFC')
      .replace(/&#34;|&quot;/g, '"')
      .replace(/[\u00a0\u2000-\u200a\u202f\u3000]/g, ' ')   // các loại khoảng trắng đặc biệt
      .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')    // ký tự vô hình
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const order = { orderId: null, orderDate: null, deliveredDate: null, seller: null, items: [],
      subtotal: null, voucherShopee: null, voucherShop: null, shipping: null, total: null };

    const deliveredRe = /giao th[aà]nh c[oô]ng ng[aà]y (\d{1,2}\/\d{1,2}\/\d{4})/i;
    let cur = null;          // món đang đọc
    let readingName = false; // đang gom tên món nhiều dòng
    let pastTotals = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Số thứ tự "1." có thể cùng dòng với tên món hoặc đứng một mình (tên ở dòng sau).
      const itemStart = /^(\d{1,2})\.(?:\s+(.*))?$/.exec(line);
      if (itemStart && order.orderId && !pastTotals) {
        cur = { rawName: itemStart[2] || '', variant: null, qty: 1, price: null };
        order.items.push(cur);
        readingName = true;
        continue;
      }

      const lm = LABEL_RE.exec(line);
      if (lm) {
        readingName = false;
        const key = LABELS[lm[1].toLowerCase().replace(/\s+/g, ' ')];
        let val = lm[2];
        if (!val && i + 1 < lines.length && !LABEL_RE.test(lines[i + 1])) { val = lines[i + 1]; i++; }
        switch (key) {
          case 'orderId': order.orderId = (val.match(/[A-Z0-9]{8,}/i) || [val.replace(/^#/, '')])[0]; break;
          case 'orderDate': order.orderDate = vnDateToYMD(val); break;
          case 'seller': order.seller = val; break;
          case 'variant': if (cur) cur.variant = val; break;
          case 'qty': if (cur) cur.qty = money(val) || 1; break;
          case 'price': if (cur) cur.price = money(val); break;
          default:
            order[key] = money(val);
            if (key === 'subtotal' || key === 'total') { pastTotals = true; cur = null; }
        }
        continue;
      }

      if (readingName && cur && !pastTotals) {
        cur.rawName += ' ' + line;
      }
    }

    // Câu "giao thành công ngày ..." có thể bị xuống dòng giữa chừng: tìm trên toàn văn bản.
    const d = deliveredRe.exec(lines.join(' '));
    if (d) order.deliveredDate = vnDateToYMD(d[1]);

    order.items.forEach((it) => { it.rawName = it.rawName.replace(/\s+/g, ' ').replace(/[\s,;-]+$/, '').trim(); });
    order.items = order.items.filter((it) => it.rawName);
    if (!order.orderId || !order.items.length) return null;
    return order;
  }

  /**
   * Chia số tiền thực trả (Tổng thanh toán - Phí vận chuyển) cho từng món theo tỷ lệ giá.
   * Món 0đ (quà tặng) giữ 0đ. Tổng các món luôn bằng đúng số tiền thực trả.
   */
  function allocate(order) {
    const items = order.items;
    const sumLine = items.reduce((s, it) => s + (it.price || 0), 0);
    const sumUnit = items.reduce((s, it) => s + (it.price || 0) * (it.qty || 1), 0);
    // "Giá" là đơn giá nếu Tổng tiền khớp với Σ(giá × số lượng), ngược lại coi là thành tiền.
    const unitMode = order.subtotal !== null && sumUnit === order.subtotal && sumLine !== order.subtotal;
    const weights = items.map((it) => (it.price || 0) * (unitMode ? (it.qty || 1) : 1));
    const sumW = weights.reduce((a, b) => a + b, 0);
    let paid = order.total !== null ? order.total - (order.shipping || 0) : sumW;
    if (paid < 0) paid = 0;
    const out = weights.map((w) => (sumW ? Math.round((paid * w) / sumW) : 0));
    // Dồn phần lệch do làm tròn vào món có giá lớn nhất.
    const diff = paid - out.reduce((a, b) => a + b, 0);
    if (diff && sumW) out[weights.indexOf(Math.max(...weights))] += diff;
    return items.map((it, i) => ({ ...it, listPrice: weights[i], finalPrice: out[i] }));
  }

  /** Rút gọn tên dài kiểu Shopee để làm gợi ý (người dùng sửa lại ở màn Review). */
  function shortenName(raw) {
    let s = String(raw || '')
      .replace(/^(\s*[\[【(][^\]】)]{0,40}[\]】)]\s*)+/, '') // bỏ [MUA 2 GIẢM 40%] ở đầu
      .replace(/\s+/g, ' ').trim();
    const cut = s.search(/\s[-–|]\s|,|\s\(/);
    if (cut >= 12) s = s.slice(0, cut);
    if (s.length > 60) s = s.slice(0, 60).replace(/\s+\S*$/, '');
    return s.trim() || String(raw || '').slice(0, 60);
  }

  const CATEGORY_HINTS = [
    ['Sách', /\b(sách|giáo trình|truyện|tiểu thuyết|vở|giấy luyện)/i],
    ['Mỹ phẩm', /(kem|serum|son |sữa rửa|tẩy (da|tế bào)|dầu gội|toner|mặt nạ|nước hoa|cocoon|sunscreen)/i],
    ['Điện tử', /(tai nghe|sạc|cáp|điện thoại|bluetooth|loa|chuột|bàn phím|ssd|usb|camera|đồng hồ thông minh)/i],
    ['Gia dụng', /(quạt|nồi|chảo|máy (xay|lọc|hút)|đèn|chăn|gối|đệm|kệ|hộp đựng|bình|ly|cốc|sunhouse)/i],
    ['Thời trang', /(áo|quần|váy|giày|dép|túi|mũ|nón|thắt lưng|tất|vớ)/i],
    ['Thể thao', /(yoga|tạ|gym|bóng|vợt|xe đạp|chạy bộ|thể thao)/i],
  ];

  /** Đoán tên danh mục mặc định từ tên món (chỉ là gợi ý). */
  function guessCategory(name) {
    for (const [cat, re] of CATEGORY_HINTS) if (re.test(name)) return cat;
    return 'Khác';
  }

  global.Shopee = { parseText, htmlToText, allocate, shortenName, guessCategory, money, vnDateToYMD };
})(typeof window !== 'undefined' ? window : globalThis);
