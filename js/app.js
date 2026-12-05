/* Giao diện app. Điều hướng bằng #hash:
 *   #/            Danh sách sản phẩm
 *   #/new         Thêm sản phẩm
 *   #/edit/<id>   Sửa sản phẩm
 *   #/manage      Danh mục & Nguồn
 *   #/info        Thông tin, trạng thái lưu trữ
 */
(function () {
  'use strict';

  const APP_VERSION = '0.2.0 (Bước 2)';
  const NEW_OPTION = '__new__';
  const $ = (sel, root) => (root || document).querySelector(sel);
  const view = () => $('#view');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function formatPrice(n) {
    if (n === null || n === undefined) return '';
    return Number(n).toLocaleString('vi-VN') + 'đ';
  }

  /** "1.250.000" hoặc "1250000đ" -> 1250000; rỗng -> '' */
  function parsePrice(s) {
    const digits = String(s || '').replace(/[^\d]/g, '');
    return digits === '' ? '' : Number(digits);
  }

  function isStandalone() {
    return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  }

  function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  function setTab(tab, title) {
    document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    $('#page-title').textContent = title;
    window.scrollTo(0, 0);
  }

  const byNameVi = (a, b) => a.name.localeCompare(b.name, 'vi');

  async function loadLookups() {
    const { db } = window.AppDB;
    const [cats, srcs] = await Promise.all([db.categories.toArray(), db.sources.toArray()]);
    cats.sort(byNameVi);
    srcs.sort((a, b) => (b.isDefault - a.isDefault) || byNameVi(a, b));
    return { cats, srcs, catMap: new Map(cats.map((c) => [c.id, c])), srcMap: new Map(srcs.map((s) => [s.id, s])) };
  }

  // ---------------- Danh sách sản phẩm ----------------
  async function renderList() {
    setTab('products', 'Sản phẩm');
    const { db } = window.AppDB;
    const { cats, catMap, srcMap } = await loadLookups();
    const products = await db.products.orderBy('addedAt').reverse().toArray();

    const filter = sessionStorage.getItem('filterCat') || '';
    const shown = filter ? products.filter((p) => p.categoryId === filter) : products;

    const chips = ['<button class="chip filter' + (filter ? '' : ' on') + '" data-cat="">Tất cả (' + products.length + ')</button>']
      .concat(cats.map((c) => {
        const n = products.filter((p) => p.categoryId === c.id).length;
        return n ? '<button class="chip filter' + (filter === c.id ? ' on' : '') + '" data-cat="' + esc(c.id) + '">' + esc(c.name) + ' (' + n + ')</button>' : '';
      })).join('');

    const items = shown.map((p) => {
      const cat = catMap.get(p.categoryId);
      const src = srcMap.get(p.sourceId);
      return '<li><a class="product" href="#/edit/' + esc(p.id) + '">' +
        '<span class="p-name">' + esc(p.name) + '</span>' +
        '<span class="p-meta">' + esc(cat ? cat.name : '?') + ' · ' + esc(src ? src.name : '?') + ' · ' + DateUtil.formatVN(p.addedAt) + '</span>' +
        (p.price !== null && p.price !== undefined ? '<span class="p-price">' + formatPrice(p.price) + '</span>' : '') +
        '</a></li>';
    }).join('');

    view().innerHTML =
      (!isStandalone() && isIOS() ? installHint() : '') +
      (products.length ? '<div class="chips scroll">' + chips + '</div>' : '') +
      (shown.length
        ? '<ul class="product-list">' + items + '</ul>'
        : '<div class="card empty"><p>Chưa có sản phẩm nào.</p><p>Bấm nút <strong>+</strong> để thêm món đầu tiên.</p></div>') +
      '<a class="fab" href="#/new" aria-label="Thêm sản phẩm">+</a>';

    view().querySelectorAll('.filter').forEach((b) => b.addEventListener('click', () => {
      sessionStorage.setItem('filterCat', b.dataset.cat);
      renderList();
    }));
  }

  function installHint() {
    return '<section class="card hint"><h2>Cài app lên iPhone</h2><p>Bấm <strong>Chia sẻ</strong> ở thanh dưới Safari, chọn <strong>Thêm vào MH chính</strong>, rồi mở app từ icon mới.</p></section>';
  }

  // ---------------- Form thêm / sửa ----------------
  function optionList(items, selectedId, newLabel) {
    return items.map((x) => '<option value="' + esc(x.id) + '"' + (x.id === selectedId ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') +
      '<option value="' + NEW_OPTION + '">' + newLabel + '</option>';
  }

  async function renderForm(id) {
    const { db, addProduct, updateProduct, addCategory, addSource } = window.AppDB;
    const editing = id ? await db.products.get(id) : null;
    if (id && !editing) { toast('Không tìm thấy sản phẩm'); location.hash = '#/'; return; }
    setTab('products', editing ? 'Sửa sản phẩm' : 'Thêm sản phẩm');

    const { cats, srcs } = await loadLookups();
    const today = DateUtil.todayYMD();
    const manualSrc = srcs.find((s) => s.isDefault && s.type === 'manual_or_custom');
    const p = editing || {
      name: '', price: null, orderId: null, addedAt: today,
      categoryId: sessionStorage.getItem('lastCat') || '',
      sourceId: sessionStorage.getItem('lastSrc') || (manualSrc ? manualSrc.id : ''),
    };

    view().innerHTML =
      '<form id="product-form" class="card form" novalidate>' +
        '<label>Tên sản phẩm <span class="req">*</span>' +
          '<input name="name" type="text" maxlength="120" autocomplete="off" placeholder="VD: Giày chạy bộ Nike" value="' + esc(p.name) + '" required></label>' +
        (editing && editing.rawNameFromEmail ? '<p class="small muted">Tên gốc trong email: ' + esc(editing.rawNameFromEmail) + '</p>' : '') +
        '<label>Giá đã trả (sau voucher)' +
          '<input name="price" type="text" inputmode="numeric" placeholder="VD: 250.000" value="' + esc(p.price !== null && p.price !== undefined ? Number(p.price).toLocaleString('vi-VN') : '') + '"></label>' +
        '<label>Danh mục <span class="req">*</span>' +
          '<select name="categoryId"><option value="" disabled' + (p.categoryId ? '' : ' selected') + '>Chọn danh mục</option>' + optionList(cats, p.categoryId, '+ Thêm danh mục mới…') + '</select></label>' +
        '<div class="inline-new" id="new-cat" hidden><input type="text" maxlength="40" placeholder="Tên danh mục mới"><button type="button" class="btn small">Lưu</button></div>' +
        '<label>Nguồn mua <span class="req">*</span>' +
          '<select name="sourceId"><option value="" disabled' + (p.sourceId ? '' : ' selected') + '>Chọn nguồn</option>' + optionList(srcs, p.sourceId, '+ Thêm nguồn mới…') + '</select></label>' +
        '<div class="inline-new" id="new-src" hidden><input type="text" maxlength="40" placeholder="VD: Lazada, Siêu thị"><button type="button" class="btn small">Lưu</button></div>' +
        '<label>Ngày đưa vào app <span class="req">*</span>' +
          '<input name="addedAt" type="date" max="' + today + '" value="' + esc(p.addedAt) + '" required></label>' +
        '<p class="small muted">Mốc này dùng để tính nhắc nhở 14 ngày. Món mua từ trước thì chọn ngày nhận hàng.</p>' +
        '<label>Mã đơn hàng (không bắt buộc)' +
          '<input name="orderId" type="text" maxlength="40" autocomplete="off" value="' + esc(p.orderId || '') + '"></label>' +
        '<p id="form-error" class="error" hidden></p>' +
        '<div class="actions"><a class="btn ghost" href="#/">Huỷ</a><button type="submit" class="btn primary">' + (editing ? 'Lưu thay đổi' : 'Thêm sản phẩm') + '</button></div>' +
      '</form>';

    const form = $('#product-form');
    const priceInput = form.elements.price;
    priceInput.addEventListener('blur', () => {
      const v = parsePrice(priceInput.value);
      priceInput.value = v === '' ? '' : v.toLocaleString('vi-VN');
    });

    // Chọn "+ Thêm mới…" trong ô chọn -> hiện ô nhập ngay bên dưới.
    function wireNew(select, boxId, addFn, kind) {
      const box = $('#' + boxId);
      const input = $('input', box);
      let prev = select.value;
      select.addEventListener('change', () => {
        if (select.value === NEW_OPTION) {
          box.hidden = false;
          input.focus();
        } else {
          prev = select.value;
          box.hidden = true;
        }
      });
      async function save() {
        try {
          const { item, created } = await addFn(input.value);
          const opt = Array.from(select.options).find((o) => o.value === item.id);
          if (!opt) select.add(new Option(item.name, item.id), select.options[select.options.length - 1]);
          select.value = item.id;
          prev = item.id;
          input.value = '';
          box.hidden = true;
          toast(created ? 'Đã thêm ' + kind + ' "' + item.name + '"' : kind[0].toUpperCase() + kind.slice(1) + ' "' + item.name + '" đã có sẵn');
        } catch (e) {
          toast(e.message);
        }
      }
      $('button', box).addEventListener('click', save);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      // Bỏ dở: trả ô chọn về giá trị cũ khi submit.
      return () => { if (select.value === NEW_OPTION) select.value = prev; };
    }
    const resetCat = wireNew(form.elements.categoryId, 'new-cat', addCategory, 'danh mục');
    const resetSrc = wireNew(form.elements.sourceId, 'new-src', addSource, 'nguồn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      resetCat(); resetSrc();
      const errEl = $('#form-error');
      const input = {
        name: form.elements.name.value,
        price: parsePrice(priceInput.value),
        categoryId: form.elements.categoryId.value,
        sourceId: form.elements.sourceId.value,
        addedAt: form.elements.addedAt.value,
        orderId: form.elements.orderId.value,
      };
      try {
        if (editing) {
          await updateProduct(editing.id, input);
          toast('Đã lưu thay đổi');
        } else {
          await addProduct(input);
          sessionStorage.setItem('lastCat', input.categoryId);
          sessionStorage.setItem('lastSrc', input.sourceId);
          toast('Đã thêm sản phẩm');
        }
        location.hash = '#/';
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      }
    });

    if (!editing) form.elements.name.focus();
  }

  // ---------------- Danh mục & Nguồn ----------------
  async function renderManage() {
    setTab('manage', 'Danh mục & Nguồn');
    const { db, addCategory, addSource } = window.AppDB;
    const { cats, srcs } = await loadLookups();
    const products = await db.products.toArray();
    const countBy = (key, id) => products.filter((p) => p[key] === id).length;

    const list = (items, key) => items.map((x) =>
      '<li><span>' + esc(x.name) + (x.isDefault ? ' <span class="tag">mặc định</span>' : '') + '</span><span class="muted">' + countBy(key, x.id) + ' món</span></li>').join('');

    view().innerHTML =
      '<section class="card"><h2>Danh mục</h2><ul class="simple-list">' + list(cats, 'categoryId') + '</ul>' +
        '<form class="inline-new" id="add-cat"><input type="text" maxlength="40" placeholder="Thêm danh mục mới"><button class="btn small">Thêm</button></form></section>' +
      '<section class="card"><h2>Nguồn mua</h2><ul class="simple-list">' + list(srcs, 'sourceId') + '</ul>' +
        '<form class="inline-new" id="add-src"><input type="text" maxlength="40" placeholder="VD: Lazada, TikTok Shop"><button class="btn small">Thêm</button></form></section>';

    function wire(formId, fn, kind) {
      $('#' + formId).addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = $('input', e.target);
        try {
          const { item, created } = await fn(input.value);
          toast(created ? 'Đã thêm ' + kind + ' "' + item.name + '"' : '"' + item.name + '" đã có sẵn');
          renderManage();
        } catch (err) {
          toast(err.message);
        }
      });
    }
    wire('add-cat', addCategory, 'danh mục');
    wire('add-src', addSource, 'nguồn');
  }

  // ---------------- Thông tin ----------------
  async function renderInfo() {
    setTab('info', 'Thông tin');
    const { getCounts, requestPersistentStorage } = window.AppDB;
    const counts = await getCounts();
    const persisted = await requestPersistentStorage();
    let persistBadge;
    if (persisted === true) persistBadge = '<span class="badge ok">Đã bật</span>';
    else if (persisted === false) persistBadge = '<span class="badge warn">' + (isStandalone() ? 'Chưa được cấp' : 'Hãy cài ra màn hình chính') + '</span>';
    else persistBadge = '<span class="badge warn">Không hỗ trợ</span>';

    view().innerHTML =
      (!isStandalone() && isIOS() ? installHint() : '') +
      '<section class="card"><h2>Trạng thái</h2><dl class="status">' +
        '<dt>Cơ sở dữ liệu</dt><dd><span class="badge ok">Hoạt động</span></dd>' +
        '<dt>Lưu trữ lâu dài</dt><dd>' + persistBadge + '</dd></dl></section>' +
      '<section class="card"><h2>Dữ liệu trên máy</h2><div class="stats">' +
        '<div><span class="num">' + counts.products + '</span><span class="lbl">Sản phẩm</span></div>' +
        '<div><span class="num">' + counts.usageLogs + '</span><span class="lbl">Lượt dùng</span></div>' +
        '<div><span class="num">' + counts.categories + '</span><span class="lbl">Danh mục</span></div>' +
        '<div><span class="num">' + counts.sources + '</span><span class="lbl">Nguồn mua</span></div></div></section>' +
      '<p class="footnote">Phiên bản ' + APP_VERSION + '. Dữ liệu chỉ lưu trên máy này.</p>';
  }

  // ---------------- Router ----------------
  async function route() {
    const h = location.hash || '#/';
    try {
      if (h === '#/new') return await renderForm(null);
      if (h.startsWith('#/edit/')) return await renderForm(decodeURIComponent(h.slice(7)));
      if (h === '#/manage') return await renderManage();
      if (h === '#/info') return await renderInfo();
      return await renderList();
    } catch (err) {
      console.error(err);
      view().innerHTML = '<div class="card"><p class="error">Lỗi: ' + esc(err.message) + '</p></div>';
    }
  }

  async function start() {
    $('#today').textContent = DateUtil.formatVN(DateUtil.todayYMD());
    try {
      await window.AppDB.db.open();
    } catch (err) {
      view().innerHTML = '<div class="card"><p class="error">Không mở được cơ sở dữ liệu: ' + esc(err.message) + '</p></div>';
      return;
    }
    window.AppDB.requestPersistentStorage();
    window.addEventListener('hashchange', route);
    route();
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW lỗi', e));
    });
    // Có bản mới: tự tải lại một lần để dùng code mới (chỉ khi trước đó đã có bản cũ).
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
  }

  document.addEventListener('DOMContentLoaded', start);
})();
