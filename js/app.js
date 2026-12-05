/* Giao diện app. Điều hướng bằng #hash:
 *   #/            Danh sách sản phẩm
 *   #/new         Thêm sản phẩm
 *   #/p/<id>      Chi tiết sản phẩm, lịch dùng 30 ngày
 *   #/edit/<id>   Sửa / xoá sản phẩm
 *   #/manage      Danh mục & Nguồn
 *   #/info        Thông tin, trạng thái lưu trữ
 */
(function () {
  'use strict';

  const APP_VERSION = '0.3.0 (Bước 3)';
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
    $('#hdr-add').hidden = title !== 'Sản phẩm';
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
  function usageLine(st) {
    const parts = [st.count30 + ' lần / 30 ngày'];
    if (st.lastUsed) parts.push('lần cuối ' + DateUtil.formatVN(st.lastUsed));
    else parts.push('chưa dùng');
    return parts.join(' · ');
  }

  function remindersHtml(rem) {
    let html = '';
    if (rem.unused.length) {
      html += '<section class="card banner warn-banner"><h2>Chưa dùng sau ' + window.AppDB.RULES.UNUSED_REMINDER_DAYS + ' ngày</h2><ul class="rem-list">' +
        rem.unused.map((r) =>
          '<li data-id="' + esc(r.product.id) + '"><a href="#/p/' + esc(r.product.id) + '"><strong>' + esc(r.product.name) + '</strong><span class="muted small"> · ' + r.age + ' ngày</span></a>' +
          '<div class="rem-actions"><button class="btn small" data-act="use">Đã dùng hôm nay</button>' +
          '<button class="btn small" data-act="snooze">Nhắc lại sau</button>' +
          '<button class="btn small ghost" data-act="dismiss">Bỏ qua</button></div></li>').join('') +
        '</ul></section>';
    }
    if (rem.stopSuggest.length) {
      html += '<section class="card banner"><h2>Gợi ý ngừng theo dõi</h2><p class="small muted">Các món đã vào app hơn ' + window.AppDB.RULES.STOP_SUGGEST_DAYS + ' ngày. Bạn tự quyết định có ngừng theo dõi hay không.</p><ul class="rem-list">' +
        rem.stopSuggest.map((r) =>
          '<li data-id="' + esc(r.product.id) + '"><a href="#/p/' + esc(r.product.id) + '"><strong>' + esc(r.product.name) + '</strong><span class="muted small"> · ' + r.age + ' ngày · ' + usageLine(r.stats) + '</span></a>' +
          '<div class="rem-actions"><button class="btn small" data-act="stop">Ngừng theo dõi</button>' +
          '<button class="btn small ghost" data-act="keep">Bỏ qua</button></div></li>').join('') +
        '</ul></section>';
    }
    return html;
  }

  async function renderList() {
    setTab('products', 'Sản phẩm');
    const A = window.AppDB;
    const today = DateUtil.todayYMD();
    const { cats, catMap, srcMap } = await loadLookups();
    const [all, stats, rem] = await Promise.all([
      A.db.products.orderBy('addedAt').reverse().toArray(), A.getUsageStats(today), A.getReminders(today),
    ]);

    const showStopped = sessionStorage.getItem('showStopped') === '1';
    const stoppedCount = all.filter((p) => p.status === 'stopped').length;
    const products = all.filter((p) => (p.status === 'stopped') === showStopped);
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
      const st = stats.get(p.id) || A.EMPTY_STATS;
      const canUse = p.status !== 'stopped';
      return '<li class="product" data-id="' + esc(p.id) + '"><a class="p-link" href="#/p/' + esc(p.id) + '">' +
        '<span class="p-name">' + esc(p.name) + '</span>' +
        '<span class="p-meta">' + esc(cat ? cat.name : '?') + ' · ' + esc(src ? src.name : '?') +
          (p.price !== null && p.price !== undefined ? ' · ' + formatPrice(p.price) : '') + '</span>' +
        '<span class="p-usage' + (st.count30 ? '' : ' none') + '">' + usageLine(st) + '</span></a>' +
        (canUse ? '<button class="use-btn' + (st.usedToday ? ' done' : '') + '" data-act="use" aria-label="' + (st.usedToday ? 'Đã dùng hôm nay' : 'Đánh dấu dùng hôm nay') + '">' +
          (st.usedToday ? '✓' : '') + '<span>' + (st.usedToday ? 'Hôm nay' : 'Dùng') + '</span></button>' : '') +
        '</li>';
    }).join('');

    const emptyMsg = showStopped
      ? '<div class="card empty"><p>Không có món nào đã ngừng theo dõi.</p></div>'
      : '<div class="card empty"><p>Chưa có sản phẩm nào.</p><p>Bấm <strong>+ Thêm</strong> ở góc trên để thêm món đầu tiên.</p></div>';

    view().innerHTML =
      (!isStandalone() && isIOS() ? installHint() : '') +
      (showStopped ? '' : remindersHtml(rem)) +
      '<div class="seg"><button data-stopped="0" class="' + (showStopped ? '' : 'on') + '">Đang theo dõi</button>' +
        '<button data-stopped="1" class="' + (showStopped ? 'on' : '') + '">Ngừng theo dõi (' + stoppedCount + ')</button></div>' +
      (products.length ? '<div class="chips scroll">' + chips + '</div>' : '') +
      (shown.length ? '<ul class="product-list">' + items + '</ul>' : emptyMsg) +
      '';

    view().querySelectorAll('.filter').forEach((b) => b.addEventListener('click', () => {
      sessionStorage.setItem('filterCat', b.dataset.cat);
      renderList();
    }));
    view().querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
      sessionStorage.setItem('showStopped', b.dataset.stopped);
      sessionStorage.setItem('filterCat', '');
      renderList();
    }));

    // Nút "Dùng" trên từng món và các nút trong banner nhắc nhở.
    view().querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault();
      const id = b.closest('[data-id]').dataset.id;
      const act = b.dataset.act;
      try {
        if (act === 'use') {
          const st = stats.get(id);
          if (st && st.usedToday) {
            if (!confirm('Bỏ đánh dấu "đã dùng hôm nay" cho món này?')) return;
            await A.removeUsage(id, today);
            toast('Đã bỏ lượt dùng hôm nay');
          } else {
            await A.markUsed(id, today);
            toast('Đã ghi 1 lượt dùng hôm nay');
          }
        } else if (act === 'snooze') {
          await A.snoozeReminder(id);
          toast('Sẽ nhắc lại vào ngày mai');
        } else if (act === 'dismiss') {
          await A.dismissReminder(id);
          toast('Sẽ không nhắc món này nữa');
        } else if (act === 'stop') {
          await A.setTracking(id, false);
          toast('Đã chuyển sang Ngừng theo dõi');
        } else if (act === 'keep') {
          await A.dismissStopSuggest(id);
          toast('Đã bỏ qua gợi ý');
        }
      } catch (err) {
        toast(err.message);
      }
      renderList();
    }));
  }

  // ---------------- Chi tiết sản phẩm + lịch dùng ----------------
  async function renderDetail(id) {
    const A = window.AppDB;
    const p = await A.db.products.get(id);
    if (!p) { toast('Không tìm thấy sản phẩm'); location.hash = '#/'; return; }
    setTab('products', 'Chi tiết');
    const today = DateUtil.todayYMD();
    const { catMap, srcMap } = await loadLookups();
    const st = (await A.getUsageStats(today)).get(id) || A.EMPTY_STATS;
    const logs = (await A.db.usageLogs.where('productId').equals(id).toArray())
      .sort((a, b) => (a.usedDate < b.usedDate ? 1 : -1));
    const stopped = p.status === 'stopped';
    const cat = catMap.get(p.categoryId);
    const src = srcMap.get(p.sourceId);

    // Lịch 30 ngày trượt, xếp theo tuần (T2 -> CN).
    const from = DateUtil.addDaysYMD(today, -(A.RULES.WINDOW_DAYS - 1));
    const [fy, fm, fd] = from.split('-').map(Number);
    const lead = (new Date(fy, fm - 1, fd).getDay() + 6) % 7; // số ô trống đầu tuần
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="cal-cell blank"></span>';
    for (let i = 0; i < A.RULES.WINDOW_DAYS; i++) {
      const d = DateUtil.addDaysYMD(from, i);
      const used = st.dates.has(d);
      const day = Number(d.slice(8));
      cells += '<button class="cal-cell' + (used ? ' used' : '') + (d === today ? ' today' : '') + (d < p.addedAt ? ' before' : '') +
        '" data-date="' + d + '"' + (stopped ? ' disabled' : '') + ' aria-label="' + DateUtil.formatVN(d) + (used ? ' đã dùng' : '') + '">' +
        (day === 1 || i === 0 ? day + '/' + Number(d.slice(5, 7)) : day) + '</button>';
    }

    const history = logs.length
      ? '<ul class="simple-list history">' + logs.map((l) =>
          '<li><span>' + DateUtil.formatVN(l.usedDate) + (l.usedDate === today ? ' <span class="tag">hôm nay</span>' : '') + '</span>' +
          '<button class="link-danger" data-del="' + l.usedDate + '">Xoá</button></li>').join('') + '</ul>'
      : '<p class="muted small">Chưa có lượt dùng nào.</p>';

    view().innerHTML =
      '<section class="card">' +
        '<h2 class="detail-name">' + esc(p.name) + (stopped ? ' <span class="tag">ngừng theo dõi</span>' : '') + '</h2>' +
        '<p class="muted small">' + esc(cat ? cat.name : '?') + ' · ' + esc(src ? src.name : '?') +
          (p.price !== null && p.price !== undefined ? ' · ' + formatPrice(p.price) : '') +
          ' · vào app ' + DateUtil.formatVN(p.addedAt) + '</p>' +
        '<div class="stats three">' +
          '<div><span class="num">' + st.count30 + '</span><span class="lbl">30 ngày qua</span></div>' +
          '<div><span class="num">' + st.total + '</span><span class="lbl">Tổng lượt</span></div>' +
          '<div><span class="num small-num">' + (st.lastUsed ? DateUtil.formatVN(st.lastUsed).slice(0, 5) : '–') + '</span><span class="lbl">Lần cuối</span></div>' +
        '</div>' +
        (stopped ? '' : '<button id="use-today" class="btn ' + (st.usedToday ? '' : 'primary') + ' block">' + (st.usedToday ? '✓ Đã dùng hôm nay' : 'Dùng hôm nay') + '</button>') +
      '</section>' +
      '<section class="card"><h2>30 ngày gần nhất</h2>' +
        (stopped ? '' : '<p class="muted small">Bấm vào một ngày để thêm hoặc bỏ lượt dùng.</p>') +
        '<div class="cal-head"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>' +
        '<div class="cal">' + cells + '</div>' +
        (stopped ? '' : '<form id="backdate" class="inline-new"><input type="date" max="' + today + '" value="' + DateUtil.addDaysYMD(today, -1) + '" aria-label="Chọn ngày đã dùng"><button class="btn small">Thêm ngày</button></form>') +
      '</section>' +
      '<section class="card"><h2>Lịch sử dùng (' + logs.length + ')</h2>' + history + '</section>' +
      '<div class="actions spread">' +
        '<button id="toggle-track" class="btn ghost">' + (stopped ? 'Theo dõi lại' : 'Ngừng theo dõi') + '</button>' +
        '<a class="btn" href="#/edit/' + esc(p.id) + '">Sửa thông tin</a>' +
      '</div>';

    const refresh = () => renderDetail(id);

    async function addDay(d) {
      try {
        const { created } = await A.markUsed(id, d);
        toast(created ? 'Đã ghi lượt dùng ngày ' + DateUtil.formatVN(d) : 'Ngày ' + DateUtil.formatVN(d) + ' đã có lượt dùng');
      } catch (err) { toast(err.message); }
      refresh();
    }
    async function delDay(d) {
      if (!confirm('Xoá lượt dùng ngày ' + DateUtil.formatVN(d) + '?')) return;
      await A.removeUsage(id, d);
      toast('Đã xoá lượt dùng');
      refresh();
    }

    const useBtn = $('#use-today');
    if (useBtn) useBtn.addEventListener('click', () => (st.usedToday ? delDay(today) : addDay(today)));
    view().querySelectorAll('.cal-cell[data-date]').forEach((c) => c.addEventListener('click', () => {
      const d = c.dataset.date;
      if (st.dates.has(d)) delDay(d); else addDay(d);
    }));
    view().querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => delDay(b.dataset.del)));
    const bd = $('#backdate');
    if (bd) bd.addEventListener('submit', (e) => { e.preventDefault(); addDay($('input', bd).value); });
    $('#toggle-track').addEventListener('click', async () => {
      if (!stopped && !confirm('Ngừng theo dõi "' + p.name + '"? Món này sẽ không còn nhắc nhở và chuyển sang mục Ngừng theo dõi. Lịch sử vẫn được giữ.')) return;
      await A.setTracking(id, stopped);
      toast(stopped ? 'Đã theo dõi lại' : 'Đã ngừng theo dõi');
      refresh();
    });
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
        '<div class="actions"><a class="btn ghost" href="' + (editing ? '#/p/' + esc(editing.id) : '#/') + '">Huỷ</a><button type="submit" class="btn primary">' + (editing ? 'Lưu thay đổi' : 'Thêm sản phẩm') + '</button></div>' +
      '</form>' +
      (editing ? '<div class="danger-zone"><button id="delete-product" class="btn danger block">Xoá sản phẩm</button>' +
        '<p class="small muted">Xoá vĩnh viễn món này và toàn bộ lịch sử dùng của nó. Không hoàn tác được.</p></div>' : '');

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
          location.hash = '#/p/' + editing.id;
          return;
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

    const delBtn = $('#delete-product');
    if (delBtn) delBtn.addEventListener('click', async () => {
      const n = await window.AppDB.db.usageLogs.where('productId').equals(editing.id).count();
      const msg = 'Xoá "' + editing.name + '"' + (n ? ' và ' + n + ' lượt dùng của nó' : '') + '?\n\nKhông thể hoàn tác.';
      if (!confirm(msg)) return;
      await window.AppDB.deleteProduct(editing.id);
      toast('Đã xoá sản phẩm');
      location.hash = '#/';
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
      if (h.startsWith('#/p/')) return await renderDetail(decodeURIComponent(h.slice(4)));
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
