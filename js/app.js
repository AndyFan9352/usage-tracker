/* Màn hình khởi động của Bước 1: kiểm tra DB, dữ liệu mặc định, trạng thái lưu trữ. */
(function () {
  'use strict';

  const APP_VERSION = '0.1.0 (Bước 1)';
  const $ = (sel) => document.querySelector(sel);

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function isStandalone() {
    return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  }

  function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  async function render() {
    const { db, getCounts, requestPersistentStorage } = window.AppDB;

    $('#today').textContent = DateUtil.formatVN(DateUtil.todayYMD());
    $('#version').textContent = APP_VERSION;

    if (!isStandalone() && isIOS()) {
      $('#install-hint').hidden = false;
    }

    try {
      await db.open();
      const counts = await getCounts();
      $('#count-categories').textContent = counts.categories;
      $('#count-sources').textContent = counts.sources;
      $('#count-products').textContent = counts.products;
      $('#count-usage').textContent = counts.usageLogs;

      const cats = (await db.categories.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      $('#category-list').innerHTML = cats.map((c) => '<li class="chip">' + esc(c.name) + '</li>').join('');

      const srcs = await db.sources.toArray();
      $('#source-list').innerHTML = srcs.map((s) => '<li class="chip">' + esc(s.name) + '</li>').join('');

      $('#db-status').textContent = 'Hoạt động';
      $('#db-status').className = 'badge ok';
    } catch (err) {
      console.error(err);
      $('#db-status').textContent = 'Lỗi: ' + err.message;
      $('#db-status').className = 'badge err';
    }

    const persisted = await requestPersistentStorage();
    const el = $('#persist-status');
    if (persisted === true) {
      el.textContent = 'Đã bật';
      el.className = 'badge ok';
    } else if (persisted === false) {
      el.textContent = isStandalone() ? 'Chưa được cấp' : 'Hãy cài ra màn hình chính';
      el.className = 'badge warn';
    } else {
      el.textContent = 'Không hỗ trợ';
      el.className = 'badge warn';
    }
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW lỗi', e));
    });
  }

  document.addEventListener('DOMContentLoaded', render);
})();
