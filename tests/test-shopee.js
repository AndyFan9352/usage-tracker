// Chạy: node tests/test-shopee.js   (kiểm tra bộ đọc email Shopee với mẫu thật đã ẩn thông tin cá nhân)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
require('../js/shopee.js');
const S = globalThis.Shopee;

const o = S.parseText(fs.readFileSync(path.join(__dirname, 'email-mau.txt'), 'utf8'));
assert.ok(o, 'phải đọc được đơn');
assert.equal(o.orderId, '2612050000TEST');
assert.equal(o.deliveredDate, '2026-12-05');
assert.equal(o.orderDate, '2026-12-05');
assert.equal(o.seller, 'sunhouse_mallonline');
assert.equal(o.items.length, 1);
assert.match(o.items[0].rawName, /^QUẠT ĐỨNG 8 CÁNH SUNHOUSE SHD7346/);
assert.equal(o.total, 576960);
assert.equal(S.allocate(o)[0].finalPrice, 576960);

// Email viết tiếng Việt dạng tổ hợp (NFD) + ký tự vô hình vẫn phải đọc được
const nfd = S.parseText(fs.readFileSync(path.join(__dirname, 'email-mau.txt'), 'utf8').normalize('NFD').replace(/Giá:/, 'Gi\u200bá:'));
assert.ok(nfd && nfd.items.length === 1 && nfd.items[0].price === 799000, 'NFD');

// Nhiều món, 1 món 0đ, nhãn và giá trị cùng dòng
const multi = S.parseText([
  'Đơn hàng #2612020000TEST của bạn đã được giao thành công ngày 03/12/2026.',
  'Mã đơn hàng: #2612020000TEST', 'Người bán: shopsach',
  '1. Sách - Combo Giáo Trình', 'Mẫu mã: GT Sơ cấp 1', 'Số lượng: 1', 'Giá: ₫201,480',
  '2.', 'Giấy Luyện Viết', 'Mẫu mã: 5 Tờ', 'Số lượng: 1', 'Giá: ₫0',
  'Tổng tiền: ₫201,480', 'Phí vận chuyển: ₫0', 'Tổng thanh toán: ₫155,604',
].join('\n'));
const a = S.allocate(multi);
assert.deepEqual(a.map((x) => x.finalPrice), [155604, 0]);
assert.equal(a[1].rawName, 'Giấy Luyện Viết');
console.log('OK: bộ đọc email Shopee');
