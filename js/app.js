/* Giao diện app. Điều hướng bằng #hash:
 *   #/            Danh sách sản phẩm
 *   #/new         Thêm sản phẩm
 *   #/p/<id>      Chi tiết sản phẩm, lịch dùng 30 ngày
 *   #/edit/<id>   Sửa / xoá sản phẩm
 *   #/manage      Danh mục & Nguồn
 *   #/gmail       Quét Gmail đơn Shopee + màn Review
 *   #/usage       Lịch dùng theo tháng
 *   #/spend       Chi tiêu: lịch tháng, cột 6 tháng, tròn theo danh mục
 *   #/notifs      Thông báo (chuông)
 *   #/settings    Cài đặt (menu) › #/settings/notify, #/settings/remind
 *   #/review      Đánh giá tiêu dùng (người dùng tự đánh giá)
 *   #/info        Sao lưu (Export/Import JSON), trạng thái lưu trữ
 */
(function () {
  'use strict';

  const APP_VERSION = '1.1.2';
  const SAT_LABEL = { Good: '😊 Good', OK: '😐 OK', Bad: '😞 Bad' };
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
    $('#hdr-gmail').hidden = title !== 'Sản phẩm';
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

  function expiryTag(ex) {
    if (!ex) return '';
    return ex.kind === 'expired' ? ' <span class="exp">Đã hết hạn</span>'
      : ' <span class="soon">' + (ex.left === 0 ? 'Hết hạn hôm nay' : 'Còn ' + ex.left + ' ngày') + '</span>';
  }

  function remindersHtml(rem) {
    let html = '';
    if (rem.due.length) {
      html += '<section class="card banner warn-banner" id="sec-due"><h2>Cần dùng hôm nay</h2><ul class="mini">' +
        rem.due.map((r) =>
          '<li data-id="' + esc(r.product.id) + '"><a class="nm" href="#/p/' + esc(r.product.id) + '">' + esc(r.product.name) +
            ' <span class="small muted">· ' + (r.lastUsed ? r.idle + ' ngày chưa dùng' : 'chưa dùng lần nào (' + r.age + ' ngày)') + '</span></a>' +
          '<span class="mini-acts"><button class="chip-btn" data-act="use">Đã dùng hôm nay</button>' +
          '<button class="chip-btn" data-act="snooze">Nhắc lại mai</button>' +
          '<button class="chip-btn ghost" data-act="skip">Bỏ qua lần này</button></span></li>').join('') +
        '</ul></section>';
    }
    if (rem.expiry.length) {
      html += '<section class="card banner exp-banner" id="sec-exp"><h2>Hết hạn / sắp hết hạn</h2><ul class="mini">' +
        rem.expiry.map((r) =>
          '<li data-id="' + esc(r.product.id) + '"><a class="nm" href="#/p/' + esc(r.product.id) + '">' + esc(r.product.name) + expiryTag(r) +
            ' <span class="small muted">· ' + DateUtil.formatVN(r.product.expiryDate).slice(0, 5) + '</span></a>' +
          (r.kind === 'expired' ? '<span class="mini-acts"><button class="chip-btn" data-act="stop">Ngừng theo dõi</button>' +
            '<button class="chip-btn ghost" data-act="expkeep">Bỏ qua</button></span>' : '') + '</li>').join('') +
        '</ul></section>';
    }
    if (rem.stopSuggest.length) {
      html += '<a class="linkrow" href="#/suggest"><span>💡 Gợi ý ngừng theo dõi (' + rem.stopSuggest.length + ')</span><span class="muted">›</span></a>';
    }
    return html;
  }

  function overviewHtml(all, rem) {
    const tracking = all.filter((p) => p.status !== 'stopped').length;
    return '<section class="card"><h2>Tổng quan</h2><div class="ov">' +
      '<button data-jump="" class="ov-tile"><span class="num">' + tracking + '</span><span class="lbl">Đang theo dõi</span></button>' +
      '<button data-jump="sec-due" class="ov-tile warn"><span class="num">' + rem.due.length + '</span><span class="lbl">Cần dùng hôm nay</span></button>' +
      '<button data-jump="sec-exp" class="ov-tile red"><span class="num">' + rem.expiry.length + '</span><span class="lbl">Hết hạn / sắp hết</span></button>' +
      '</div></section>';
  }

  async function renderList() {
    setTab('products', 'Sản phẩm');
    const A = window.AppDB;
    const today = DateUtil.todayYMD();
    const { cats } = await loadLookups();
    const settings = await A.getSettings();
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
      const st = stats.get(p.id) || A.EMPTY_STATS;
      const canUse = p.status !== 'stopped';
      return '<li class="product" data-id="' + esc(p.id) + '"><a class="p-link" href="#/p/' + esc(p.id) + '">' +
        '<span class="p-name">' + esc(p.name) + expiryTag(A.expiryState(p, today, settings)) + (p.satisfaction ? ' <span class="sat-tag sat-' + p.satisfaction + '">' + p.satisfaction + '</span>' : '') + '</span>' +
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
      (showStopped ? '' : overviewHtml(all, rem) + remindersHtml(rem)) +
      '<div class="seg"><button data-stopped="0" class="' + (showStopped ? '' : 'on') + '">Đang theo dõi</button>' +
        '<button data-stopped="1" class="' + (showStopped ? 'on' : '') + '">Ngừng theo dõi (' + stoppedCount + ')</button></div>' +
      (products.length ? '<div class="chips scroll">' + chips + '</div>' : '') +
      (shown.length ? '<ul class="product-list">' + items + '</ul>' : emptyMsg) +
      '';

    view().querySelectorAll('.filter').forEach((b) => b.addEventListener('click', () => {
      sessionStorage.setItem('filterCat', b.dataset.cat);
      renderList();
    }));
    view().querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
      const target = b.dataset.jump ? document.getElementById(b.dataset.jump) : $('.seg');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else toast('Không có món nào');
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
        } else if (act === 'skip') {
          await A.skipReminder(id);
          toast('Đã bỏ qua lần nhắc này');
        } else if (act === 'expkeep') {
          await A.dismissExpirySuggest(id);
          toast('Đã bỏ qua gợi ý');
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

  // ---------------- Gợi ý ngừng theo dõi ----------------
  async function renderSuggest() {
    setTab('products', 'Gợi ý ngừng theo dõi');
    const A = window.AppDB;
    const rem = await A.getReminders(DateUtil.todayYMD());
    view().innerHTML = '<a class="back-link" href="#/">‹ Sản phẩm</a>' +
      (rem.stopSuggest.length
        ? '<section class="card banner"><p class="small muted">Các món đã vào app hơn ' + A.RULES.STOP_SUGGEST_DAYS + ' ngày. Bạn tự quyết định có ngừng theo dõi hay không.</p><ul class="rem-list">' +
          rem.stopSuggest.map((r) =>
            '<li data-id="' + esc(r.product.id) + '"><a href="#/p/' + esc(r.product.id) + '"><strong>' + esc(r.product.name) + '</strong><span class="muted small"> · ' + r.age + ' ngày · ' + usageLine(r.stats) + '</span></a>' +
            '<div class="rem-actions"><button class="btn small" data-act="stop">Ngừng theo dõi</button>' +
            '<button class="btn small ghost" data-act="keep">Bỏ qua</button></div></li>').join('') + '</ul></section>'
        : '<div class="card empty"><p>Không còn gợi ý nào.</p></div>');
    view().querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.closest('[data-id]').dataset.id;
      if (b.dataset.act === 'stop') { await A.setTracking(id, false); toast('Đã chuyển sang Ngừng theo dõi'); }
      else { await A.dismissStopSuggest(id); toast('Đã bỏ qua gợi ý'); }
      renderSuggest();
    }));
  }

  // ---------------- Usage: lịch tháng ----------------
  const MONTH_DAYS = (y, m) => new Date(y, m, 0).getDate();
  const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

  async function renderUsage() {
    setTab('usage', 'Usage');
    const A = window.AppDB;
    const today = DateUtil.todayYMD();
    let month = sessionStorage.getItem('usageMonth') || today.slice(0, 7);
    let selected = sessionStorage.getItem('usageDay') || today;
    const [y, m] = month.split('-').map(Number);
    const first = month + '-01';
    const nDays = MONTH_DAYS(y, m);
    const last = month + '-' + String(nDays).padStart(2, '0');

    const [products, logs] = await Promise.all([
      A.db.products.toArray(),
      A.db.usageLogs.where('usedDate').between(first, last, true, true).toArray(),
    ]);
    const pMap = new Map(products.map((p) => [p.id, p]));
    const firstDay = products.reduce((min, p) => (!min || p.addedAt < min ? p.addedAt : min), null);
    const byDay = new Map();
    for (const l of logs) {
      if (!pMap.has(l.productId)) continue;
      if (!byDay.has(l.usedDate)) byDay.set(l.usedDate, []);
      byDay.get(l.usedDate).push(pMap.get(l.productId));
    }

    const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="uc blank"></span>';
    let usedDays = 0;
    let pastDays = 0;
    for (let d = 1; d <= nDays; d++) {
      const ymd = month + '-' + String(d).padStart(2, '0');
      const n = (byDay.get(ymd) || []).length;
      const future = ymd > today;
      const red = !future && ymd < today && firstDay && ymd >= firstDay && n === 0;
      if (n) usedDays++;
      if (!future && firstDay && ymd >= firstDay) pastDays++;
      cells += '<button class="uc' + (future ? ' fut' : '') + (red ? ' red' : '') + (ymd === today ? ' today' : '') + (ymd === selected ? ' sel' : '') +
        '" data-day="' + ymd + '"' + (future ? ' disabled' : '') + '>' + d + (n ? '<b>' + n + '</b>' : '') + '</button>';
    }

    const dayItems = (byDay.get(selected) || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const [sy, sm, sd] = selected.split('-').map(Number);
    const selInMonth = selected.slice(0, 7) === month;
    const dayCard = selInMonth
      ? '<section class="card"><h2>' + WEEKDAY[new Date(sy, sm - 1, sd).getDay()] + ', ' + DateUtil.formatVN(selected) + ' · ' + dayItems.length + ' món</h2>' +
        (dayItems.length
          ? '<ul class="mini">' + dayItems.map((p) => '<li><a class="nm" href="#/p/' + esc(p.id) + '">' + esc(p.name) + '</a><span class="muted">›</span></li>').join('') + '</ul>' +
            '<p class="small muted kv-note">Chạm tên món để mở Chi tiết (thêm/bớt lượt dùng ở đó).</p>'
          : '<p class="small muted">' + (selected > today ? 'Ngày trong tương lai.' : 'Không dùng món nào.') + '</p>') + '</section>'
      : '';

    view().innerHTML =
      '<section class="card"><div class="mhead"><button id="m-prev" aria-label="Tháng trước">‹</button><strong>Tháng ' + m + '/' + y + '</strong>' +
        '<button id="m-next" aria-label="Tháng sau"' + (month >= today.slice(0, 7) ? ' disabled' : '') + '>›</button></div>' +
        '<div class="cal-head"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>' +
        '<div class="ucal">' + cells + '</div>' +
        '<div class="legend"><span><i class="lg-used"></i>số món đã dùng</span><span><i class="lg-red"></i>không dùng món nào</span><span><i class="lg-today"></i>hôm nay</span></div>' +
        '<p class="small muted kv-note">Tháng này: <strong>' + logs.length + ' lượt</strong> · ' + usedDays + '/' + pastDays + ' ngày có dùng</p>' +
      '</section>' + dayCard;

    const go = (delta) => {
      const d = new Date(y, m - 1 + delta, 1);
      const nm = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      sessionStorage.setItem('usageMonth', nm);
      sessionStorage.setItem('usageDay', nm === today.slice(0, 7) ? today : nm + '-01');
      renderUsage();
    };
    $('#m-prev').addEventListener('click', () => go(-1));
    $('#m-next').addEventListener('click', () => go(1));
    view().querySelectorAll('[data-day]').forEach((c) => c.addEventListener('click', () => {
      sessionStorage.setItem('usageDay', c.dataset.day);
      renderUsage();
    }));
  }

  // ---------------- Chi tiêu ----------------
  // Chỉ tính món trong app có giá; ngày chi = addedAt; gồm cả món đã ngừng theo dõi.
  const PIE_COLORS = ['#10b981', '#2a7de1', '#f2a516', '#e11d48', '#8e5bd6', '#9aa0a6'];

  /** 350000 -> "350k", 1250000 -> "1,3tr" */
  function shortMoney(n) {
    if (n >= 1e6) return (Math.round(n / 1e5) / 10).toString().replace('.', ',') + 'tr';
    if (n >= 1000) return Math.round(n / 1000) + 'k';
    return n + 'đ';
  }
  const monthKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const shiftMonth = (key, delta) => { const [y, m] = key.split('-').map(Number); return monthKey(new Date(y, m - 1 + delta, 1)); };
  const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return 'Tháng ' + m + '/' + y; };

  async function renderSpend() {
    setTab('spend', 'Chi tiêu');
    const A = window.AppDB;
    const today = DateUtil.todayYMD();
    const curMonth = today.slice(0, 7);
    const month = sessionStorage.getItem('spendMonth') || curMonth;
    const selected = sessionStorage.getItem('spendDay') || (month === curMonth ? today : month + '-01');
    const barMonth = sessionStorage.getItem('spendBar') || curMonth;
    const openCat = sessionStorage.getItem('spendCat') || '';
    const { catMap, srcMap } = await loadLookups();
    const all = await A.db.products.toArray();
    const priced = all.filter((p) => typeof p.price === 'number');
    const catName = (id) => (catMap.get(id) || {}).name || 'Không rõ';
    const sum = (arr) => arr.reduce((t, p) => t + p.price, 0);
    const inMonth = (key) => priced.filter((p) => p.addedAt.slice(0, 7) === key);

    // --- Tháng đang xem ---
    const [y, m] = month.split('-').map(Number);
    const monthItems = inMonth(month);
    const total = sum(monthItems);
    const prevTotal = sum(inMonth(shiftMonth(month, -1)));
    const boughtCount = all.filter((p) => p.addedAt.slice(0, 7) === month).length;
    let cmp = '<span class="num muted">–</span>';
    if (prevTotal > 0) {
      const pct = Math.round((total - prevTotal) / prevTotal * 100);
      cmp = pct === 0 ? '<span class="num">0%</span>'
        : '<span class="num ' + (pct > 0 ? 'up' : 'down') + '">' + (pct > 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '%</span>';
    }
    const prevM = Number(shiftMonth(month, -1).slice(5));

    const byDay = new Map();
    for (const p of monthItems) {
      if (!byDay.has(p.addedAt)) byDay.set(p.addedAt, []);
      byDay.get(p.addedAt).push(p);
    }
    const nDays = MONTH_DAYS(y, m);
    const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="sc blank"></span>';
    for (let d = 1; d <= nDays; d++) {
      const ymd = month + '-' + String(d).padStart(2, '0');
      const amt = sum(byDay.get(ymd) || []);
      const future = ymd > today;
      cells += '<button class="sc' + (future ? ' fut' : '') + (amt >= 1e6 ? ' big' : amt > 0 ? ' has' : '') + (ymd === today ? ' today' : '') + (ymd === selected ? ' sel' : '') +
        '" data-day="' + ymd + '"' + (future ? ' disabled' : '') + '>' + d + (amt > 0 ? '<i>' + shortMoney(amt) + '</i>' : '') + '</button>';
    }

    const buyList = (items) => '<ul class="buy">' + items.slice().sort((a, b) => b.price - a.price).map((p) =>
      '<li><a class="nm" href="#/p/' + esc(p.id) + '">' + esc(p.name) + '<small>' + esc(catName(p.categoryId)) + ' · ' + esc((srcMap.get(p.sourceId) || {}).name || '') +
        (p.status === 'stopped' ? ' · đã ngừng' : '') + '</small></a><span class="pr">' + formatPrice(p.price) + '</span></li>').join('') + '</ul>';

    const dayItems = byDay.get(selected) || [];
    const [sy, sm, sd] = selected.split('-').map(Number);
    const dayCard = selected.slice(0, 7) === month
      ? '<section class="card"><h2>' + WEEKDAY[new Date(sy, sm - 1, sd).getDay()] + ', ' + DateUtil.formatVN(selected) + ' · ' + dayItems.length + ' món</h2>' +
        (dayItems.length ? buyList(dayItems) + '<div class="tot"><span>Tổng ngày</span><span>' + formatPrice(sum(dayItems)) + '</span></div>' +
          '<p class="small muted kv-note">Chạm tên món để mở Chi tiết.</p>'
          : '<p class="small muted">Không mua món nào.</p>') + '</section>'
      : '';

    // --- 6 tháng gần nhất ---
    const months = [];
    for (let i = 5; i >= 0; i--) months.push(shiftMonth(curMonth, -i));
    const totals = months.map((k) => sum(inMonth(k)));
    const max = Math.max(...totals, 1);
    const sel6 = months.includes(barMonth) ? barMonth : curMonth;
    const bars = months.map((k, i) =>
      '<button class="bar' + (k === sel6 ? ' on' : '') + '" data-bar="' + k + '"><span>' + (totals[i] ? shortMoney(totals[i]) : '0') + '</span>' +
        '<div style="height:' + Math.max(totals[i] / max * 85, totals[i] ? 2 : 0.5).toFixed(1) + '%"></div></button>').join('');
    const barLbl = months.map((k) => '<span class="' + (k === sel6 ? 'on' : '') + '">T' + Number(k.slice(5)) + '</span>').join('');
    const total6 = totals.reduce((a, b) => a + b, 0);

    const groupByCat = (items) => {
      const g = new Map();
      for (const p of items) {
        if (!g.has(p.categoryId)) g.set(p.categoryId, []);
        g.get(p.categoryId).push(p);
      }
      return [...g.entries()].map(([id, list]) => ({ id, name: catName(id), list, total: sum(list) }))
        .sort((a, b) => b.total - a.total);
    };

    const barItems = inMonth(sel6);
    const barTotal = sum(barItems);
    const groups = groupByCat(barItems);
    const gMax = groups.length ? groups[0].total : 1;
    const breakdown = '<section class="card" id="sec-bar"><h2>' + monthLabel(sel6) + ' · ' + formatPrice(barTotal) + '</h2>' +
      (groups.length
        ? '<ul class="hb">' + groups.map((g, i) =>
          '<li data-cat="' + esc(g.id) + '"><button class="hb-row"><span class="row"><span>' + esc(g.name) + ' <span class="muted small">(' + g.list.length + ')</span></span><strong>' +
            shortMoney(g.total) + ' · ' + Math.round(g.total / barTotal * 100) + '%</strong></span>' +
            '<span class="track"><span class="fill" style="width:' + (g.total / gMax * 100).toFixed(1) + '%;background:' + PIE_COLORS[Math.min(i, PIE_COLORS.length - 1)] + '"></span></span></button>' +
            (openCat === g.id ? buyList(g.list) : '') + '</li>').join('') + '</ul>' +
          '<p class="small muted kv-note">Chạm danh mục để xem các món đã mua.</p>'
        : '<p class="small muted">Tháng này chưa có chi tiêu.</p>') + '</section>';

    // --- Biểu đồ tròn 6 tháng ---
    const items6 = priced.filter((p) => p.addedAt.slice(0, 7) >= months[0] && p.addedAt.slice(0, 7) <= curMonth);
    let slices = groupByCat(items6).map((g) => ({ name: g.name, total: g.total }));
    if (slices.length > 6) {
      const rest = slices.slice(5);
      slices = slices.slice(0, 5).concat([{ name: 'Các mục còn lại', total: rest.reduce((t, s) => t + s.total, 0) }]);
    }
    let acc = 0;
    const stops = slices.map((s, i) => {
      const from = acc; acc += s.total / total6 * 100;
      return PIE_COLORS[i] + ' ' + from.toFixed(2) + '% ' + acc.toFixed(2) + '%';
    });
    const noPrice = all.filter((p) => typeof p.price !== 'number' && p.addedAt.slice(0, 7) >= months[0]).length;
    const pie = '<section class="card"><h2>Theo danh mục (6 tháng)</h2>' +
      (total6
        ? '<div class="pie-wrap"><div class="donut" style="background:conic-gradient(' + stops.join(',') + ')"><b>' + shortMoney(total6) + '<small>6 tháng</small></b></div>' +
          '<ul class="lg">' + slices.map((s, i) => '<li><span><i style="background:' + PIE_COLORS[i] + '"></i>' + esc(s.name) + '</span><strong>' +
            Math.round(s.total / total6 * 100) + '%</strong></li>').join('') + '</ul></div>'
        : '<p class="small muted">Chưa có chi tiêu trong 6 tháng gần nhất.</p>') +
      '<p class="small muted kv-note">Gồm cả món đã ngừng theo dõi.' + (noPrice ? ' ' + noPrice + ' món chưa nhập giá nên không được tính.' : '') + '</p></section>';

    view().innerHTML =
      '<section class="card"><div class="mhead"><button id="m-prev" aria-label="Tháng trước">‹</button><strong>' + monthLabel(month) + '</strong>' +
        '<button id="m-next" aria-label="Tháng sau"' + (month >= curMonth ? ' disabled' : '') + '>›</button></div>' +
        '<div class="sp-tiles"><div><span class="num">' + shortMoney(total) + '</span><span class="lbl">Tổng tháng</span></div>' +
        '<div><span class="num">' + boughtCount + '</span><span class="lbl">Món mua</span></div>' +
        '<div>' + cmp + '<span class="lbl">so tháng ' + prevM + '</span></div></div></section>' +
      '<section class="card"><div class="cal-head"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>' +
        '<div class="scal">' + cells + '</div>' +
        '<div class="legend"><span><i class="lg-has"></i>có chi tiêu</span><span><i class="lg-big"></i>từ 1 triệu</span><span><i class="lg-today"></i>hôm nay</span></div></section>' +
      dayCard +
      '<section class="card"><h2>6 tháng gần nhất</h2><p class="small muted chart-hint">Chạm vào cột để xem chi tiết tháng đó.</p>' +
        '<div class="bars">' + bars + '</div><div class="bar-lbl">' + barLbl + '</div>' +
        '<p class="small muted kv-note">Tổng 6 tháng: <strong>' + shortMoney(total6) + '</strong> · TB <strong>' + shortMoney(Math.round(total6 / 6)) + '/tháng</strong></p></section>' +
      breakdown + pie;

    const keepScroll = (fn) => { const yPos = window.scrollY; fn().then(() => window.scrollTo(0, yPos)); };
    const go = (delta) => {
      const nm = shiftMonth(month, delta);
      sessionStorage.setItem('spendMonth', nm);
      sessionStorage.setItem('spendDay', nm === curMonth ? today : nm + '-01');
      renderSpend();
    };
    $('#m-prev').addEventListener('click', () => go(-1));
    $('#m-next').addEventListener('click', () => go(1));
    view().querySelectorAll('[data-day]').forEach((c) => c.addEventListener('click', () => {
      sessionStorage.setItem('spendDay', c.dataset.day);
      keepScroll(renderSpend);
    }));
    view().querySelectorAll('[data-bar]').forEach((b) => b.addEventListener('click', () => {
      sessionStorage.setItem('spendBar', b.dataset.bar);
      sessionStorage.setItem('spendCat', '');
      keepScroll(renderSpend);
    }));
    view().querySelectorAll('.hb-row').forEach((b) => b.addEventListener('click', () => {
      const id = b.closest('[data-cat]').dataset.cat;
      sessionStorage.setItem('spendCat', openCat === id ? '' : id);
      keepScroll(renderSpend);
    }));
  }


  // ---------------- Thông báo (chuông) ----------------
  async function refreshBell() {
    try {
      const n = await window.Notify.unreadCount();
      const b = $('#bell-count');
      b.hidden = n === 0;
      b.textContent = n > 99 ? '99+' : String(n);
      // Số đỏ trên icon app ở màn hình chính (iOS 16.4+).
      if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
    } catch (e) { /* bỏ qua */ }
  }

  let lastGenerate = '';
  async function generateNotifs(force) {
    const key = DateUtil.todayYMD() + ':' + Math.floor(Date.now() / 600000); // tối đa 10 phút/lần
    if (!force && key === lastGenerate) return;
    lastGenerate = key;
    try { await window.Notify.generate(); } catch (e) { console.warn('Tạo thông báo lỗi', e); }
    await refreshBell();
  }

  function timeLabel(n, today) {
    const d = new Date(n.createdAt);
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return n.date === today ? hm : DateUtil.formatVN(n.date).slice(0, 5) + ' ' + hm;
  }

  async function renderNotifs() {
    setTab('', 'Thông báo');
    const N = window.Notify;
    const today = DateUtil.todayYMD();
    const yesterday = DateUtil.addDaysYMD(today, -1);
    const list = await N.list();
    const icon = Object.fromEntries(N.TYPES.map((t) => [t.id, t.icon]));
    const groups = [['Hôm nay', list.filter((n) => n.date >= today)], ['Hôm qua', list.filter((n) => n.date === yesterday)],
      ['Trước đó', list.filter((n) => n.date < yesterday)]];
    const hasRead = list.some((n) => n.read);
    const hasUnread = list.some((n) => !n.read);
    view().innerHTML = '<a class="back-link" href="#/" id="n-back">‹ Quay lại</a>' +
      (list.length
        ? '<div class="ntop"><button class="btn" id="n-readall"' + (hasUnread ? '' : ' disabled') + '>✓ Đọc tất cả</button>' +
            '<button class="btn" id="n-delread"' + (hasRead ? '' : ' disabled') + '>🗑 Xoá đã đọc</button></div>' +
          groups.filter((g) => g[1].length).map(([label, items]) => '<div class="ngroup">' + label + '</div><ul class="nlist">' +
            items.map((n) => '<li class="' + (n.read ? '' : 'unread') + '" data-id="' + esc(n.id) + '" data-link="' + esc(n.link || '#/') + '">' +
              '<span class="ic">' + (n.key.startsWith('exp:') ? '🚫' : icon[n.type] || '🔔') + '</span><div class="bd2"><div class="t">' + esc(n.title) + '</div>' +
              '<div class="s">' + esc(n.body) + '</div><div class="tm">' + timeLabel(n, today) + '</div></div>' +
              '<button class="x" aria-label="Xoá thông báo">×</button></li>').join('') + '</ul>').join('') +
          '<p class="small muted n-foot">Chạm thông báo để mở đúng màn hình và đánh dấu đã đọc. Bấm × để xoá. Tự xoá sau ' + N.RULES.KEEP_DAYS + ' ngày.</p>'
        : '<div class="card empty"><p>Chưa có thông báo nào.</p><p class="small muted">Bật/tắt từng loại trong Cài đặt › Thông báo.</p></div>');
    refreshBell();

    $('#n-back').addEventListener('click', (e) => {
      if (history.length > 1) { e.preventDefault(); history.back(); }
    });
    if (!list.length) return;
    $('#n-readall').addEventListener('click', async () => { await N.markAllRead(); toast('Đã đánh dấu đọc tất cả'); renderNotifs(); });
    $('#n-delread').addEventListener('click', async () => {
      if (!confirm('Xoá tất cả thông báo đã đọc?')) return;
      await N.removeRead(); toast('Đã xoá thông báo đã đọc'); renderNotifs();
    });
    view().querySelectorAll('.nlist li').forEach((li) => li.addEventListener('click', async (e) => {
      const id = li.dataset.id;
      if (e.target.closest('.x')) {
        await N.remove(id);
        const y = window.scrollY; await renderNotifs(); window.scrollTo(0, y);
        return;
      }
      await N.markRead(id);
      location.hash = li.dataset.link;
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
    const settings = await A.getSettings();
    const ex = A.expiryState(p, today, settings);
    const rcfg = A.reminderOf(p, settings);
    const nextRem = A.nextReminderDate(p, st.lastUsed, settings);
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
        '<h2 class="detail-name">' + esc(p.name) + expiryTag(ex) + (stopped ? ' <span class="tag">ngừng theo dõi</span>' : '') + '</h2>' +

        '<div class="stats three">' +
          '<div><span class="num">' + st.count30 + '</span><span class="lbl">30 ngày qua</span></div>' +
          '<div><span class="num">' + st.total + '</span><span class="lbl">Tổng lượt</span></div>' +
          '<div><span class="num small-num">' + (st.lastUsed ? DateUtil.formatVN(st.lastUsed).slice(0, 5) : '–') + '</span><span class="lbl">Lần cuối</span></div>' +
        '</div>' +
        (stopped ? '' : '<button id="use-today" class="btn ' + (st.usedToday ? '' : 'primary') + ' block">' + (st.usedToday ? '✓ Đã dùng hôm nay' : 'Dùng hôm nay') + '</button>') +
      '</section>' +
      (ex && ex.kind === 'expired' && !stopped && !p.expirySuggestDismissedAt
        ? '<section class="card exp-banner"><h2>Món này đã hết hạn</h2><p class="small">Hạn sử dụng ' + DateUtil.formatVN(p.expiryDate) +
          ' (' + -ex.left + ' ngày trước). Bạn có muốn ngừng theo dõi?</p>' +
          '<div class="rem-actions"><button class="btn small" id="exp-stop">Ngừng theo dõi</button><button class="btn small ghost" id="exp-keep">Bỏ qua</button></div></section>'
        : '') +
      '<section class="card"><h2>Thông tin</h2><dl class="kv">' +
        '<dt>Danh mục</dt><dd>' + esc(cat ? cat.name : '?') + '</dd>' +
        '<dt>Nguồn mua</dt><dd>' + esc(src ? src.name : '?') + '</dd>' +
        '<dt>Giá đã trả</dt><dd>' + (p.price !== null && p.price !== undefined ? formatPrice(p.price) : 'Không có') + '</dd>' +
        '<dt>Ngày vào app</dt><dd>' + DateUtil.formatVN(p.addedAt) + '</dd>' +
        (p.orderId ? '<dt>Mã đơn</dt><dd>' + esc(p.orderId) + '</dd>' : '') +
        '<dt>Hạn sử dụng</dt><dd>' + (p.expiryDate ? DateUtil.formatVN(p.expiryDate) : 'Không có') + '</dd>' +
        '<dt>Nhắc sử dụng</dt><dd>' + (rcfg.enabled ? 'Bật · sau ' + rcfg.start + ', lặp ' + rcfg.interval + ' ngày' : 'Tắt') + '</dd>' +
        (nextRem && !stopped ? '<dt>Lần nhắc tới</dt><dd>' + (nextRem <= today ? 'Hôm nay' : DateUtil.formatVN(nextRem)) + ' (nếu không dùng)</dd>' : '') +
      '</dl><p class="small muted kv-note">Sửa ở nút "Sửa thông tin" cuối trang.</p></section>' +
      '<section class="card"><h2>Bạn thấy món này thế nào?</h2><div class="sat-pick">' +
        A.SATISFACTION.slice().reverse().map((v) => '<button class="sat-btn sat-' + v + (p.satisfaction === v ? ' on' : '') + '" data-sat="' + v + '">' + SAT_LABEL[v] + '</button>').join('') +
      '</div><p class="muted small">' + (p.satisfaction ? 'Bấm lại mức đang chọn để bỏ đánh giá.' : 'Chưa đánh giá. Bạn có thể đổi bất cứ lúc nào.') + '</p></section>' +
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

    view().querySelectorAll('[data-sat]').forEach((b) => b.addEventListener('click', async () => {
      const v = b.dataset.sat === p.satisfaction ? null : b.dataset.sat;
      await A.setSatisfaction(id, v);
      toast(v ? 'Đã đánh giá ' + v : 'Đã bỏ đánh giá');
      refresh();
    }));

    const expStop = $('#exp-stop');
    if (expStop) expStop.addEventListener('click', async () => { await A.setTracking(id, false); toast('Đã ngừng theo dõi'); refresh(); });
    const expKeep = $('#exp-keep');
    if (expKeep) expKeep.addEventListener('click', async () => { await A.dismissExpirySuggest(id); toast('Đã bỏ qua gợi ý'); refresh(); });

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
    const settings = await window.AppDB.getSettings();
    const today = DateUtil.todayYMD();
    const manualSrc = srcs.find((s) => s.isDefault && s.type === 'manual_or_custom');
    const p = editing || {
      name: '', price: null, orderId: null, addedAt: today, expiryDate: null,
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
        '<p class="small muted">Mốc này dùng để tính chi tiêu và ngày bắt đầu nhắc. Món mua từ trước thì chọn ngày nhận hàng.</p>' +
        '<label>Hạn sử dụng (không bắt buộc)<span class="inline-date">' +
          '<input name="expiryDate" type="date" value="' + esc(p.expiryDate || '') + '">' +
          '<button type="button" class="btn clear-btn" id="clear-exp"' + (p.expiryDate ? '' : ' hidden') + '>✕ Xoá</button></span></label>' +
        (function () {
          const r = window.AppDB.reminderOf(p, settings);
          return '<div class="rem-setting">' +
            '<label class="switch-row"><strong>Nhắc sử dụng</strong><input name="reminderEnabled" type="checkbox" class="switch"' + (r.enabled ? ' checked' : '') + '></label>' +
            '<div class="rem-fields"' + (r.enabled ? '' : ' hidden') + '><div class="row2">' +
              '<label>Bắt đầu nhắc sau (ngày)<input name="reminderStartDays" type="number" inputmode="numeric" min="1" max="365" value="' + r.start + '"></label>' +
              '<label>Lặp lại nếu không dùng (ngày)<input name="reminderIntervalDays" type="number" inputmode="numeric" min="1" max="365" value="' + r.interval + '"></label>' +
            '</div><p class="small muted" id="rem-hint"></p></div></div>';
        })() +
        '<label>Mã đơn hàng (không bắt buộc)' +
          '<input name="orderId" type="text" maxlength="40" autocomplete="off" value="' + esc(p.orderId || '') + '"></label>' +
        '<p id="form-error" class="error" hidden></p>' +
        '<div class="actions"><a class="btn ghost" href="' + (editing ? '#/p/' + esc(editing.id) : '#/') + '">Huỷ</a><button type="submit" class="btn primary">' + (editing ? 'Lưu thay đổi' : 'Thêm sản phẩm') + '</button></div>' +
      '</form>' +
      (editing ? '<div class="danger-zone"><button id="delete-product" class="btn danger block">Xoá sản phẩm</button>' +
        '<p class="small muted">Xoá vĩnh viễn món này và toàn bộ lịch sử dùng của nó. Không hoàn tác được.</p></div>' : '');

    const form = $('#product-form');
    const priceInput = form.elements.price;
    // iPhone: nút "Đặt lại" của ô ngày không xoá được giá trị, nên có nút riêng.
    const expInput = form.elements.expiryDate;
    const clearExp = $('#clear-exp');
    const syncClear = () => { clearExp.hidden = !expInput.value; };
    expInput.addEventListener('input', syncClear);
    expInput.addEventListener('change', syncClear);
    clearExp.addEventListener('click', (e) => { e.preventDefault(); expInput.value = ''; syncClear(); toast('Đã xoá hạn sử dụng (nhớ bấm Lưu)'); });

    // Gợi ý ngày nhắc đầu tiên, cập nhật khi đổi số ngày.
    function updateRemHint() {
      const el = $('#rem-hint');
      const on = form.elements.reminderEnabled.checked;
      $('.rem-fields', form).hidden = !on;
      const x = Number(form.elements.reminderStartDays.value);
      const y = Number(form.elements.reminderIntervalDays.value);
      const added = form.elements.addedAt.value;
      if (!el || !on || !(x > 0) || !(y > 0) || !DateUtil.isValidYMD(added)) { if (el) el.textContent = ''; return; }
      el.textContent = 'Nhắc lần đầu vào ' + DateUtil.formatVN(DateUtil.addDaysYMD(added, x)) +
        ' nếu chưa dùng. Sau đó, cứ ' + y + ' ngày không dùng thì nhắc lại.';
    }
    ['reminderEnabled', 'reminderStartDays', 'reminderIntervalDays', 'addedAt'].forEach((n) =>
      form.elements[n].addEventListener('input', updateRemHint));
    form.elements.reminderEnabled.addEventListener('change', updateRemHint);
    updateRemHint();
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
        expiryDate: form.elements.expiryDate.value || null,
        reminderEnabled: form.elements.reminderEnabled.checked,
        reminderStartDays: form.elements.reminderStartDays.value,
        reminderIntervalDays: form.elements.reminderIntervalDays.value,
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
    setTab('settings', 'Danh mục & Nguồn');
    const { db, addCategory, addSource } = window.AppDB;
    const { cats, srcs } = await loadLookups();
    const products = await db.products.toArray();
    const countBy = (key, id) => products.filter((p) => p[key] === id).length;

    const list = (items, key) => items.map((x) =>
      '<li><span>' + esc(x.name) + (x.isDefault ? ' <span class="tag">mặc định</span>' : '') + '</span><span class="muted">' + countBy(key, x.id) + ' món</span></li>').join('');

    view().innerHTML =
      backLink() +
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

  // ---------------- Đánh giá tiêu dùng ----------------
  // Hệ thống KHÔNG tự kết luận món nào đáng/không đáng; chỉ gom theo mức người dùng tự chọn + số liệu sử dụng.
  async function renderReview() {
    setTab('review', 'Đánh giá');
    const A = window.AppDB;
    const today = DateUtil.todayYMD();
    const includeStopped = sessionStorage.getItem('reviewAll') === '1';
    const [all, stats] = await Promise.all([A.db.products.toArray(), A.getUsageStats(today)]);
    const products = all.filter((p) => includeStopped || p.status !== 'stopped');
    const st = (p) => stats.get(p.id) || A.EMPTY_STATS;

    const groups = [
      { key: 'Good', title: SAT_LABEL.Good },
      { key: 'OK', title: SAT_LABEL.OK },
      { key: 'Bad', title: SAT_LABEL.Bad },
      { key: null, title: 'Chưa đánh giá' },
    ].map((g) => {
      const items = products.filter((p) => (p.satisfaction || null) === g.key)
        .sort((a, b) => st(b).count30 - st(a).count30 || st(b).total - st(a).total || a.name.localeCompare(b.name, 'vi'));
      const spent = items.reduce((sum, p) => sum + (p.price || 0), 0);
      return { ...g, items, spent };
    });

    const row = (p, rateInline) => {
      const s = st(p);
      const perUse = p.price && s.total ? Math.round(p.price / s.total) : null;
      return '<li data-id="' + esc(p.id) + '"><a href="#/p/' + esc(p.id) + '" class="rv-link">' +
        '<span class="rv-name">' + esc(p.name) + (p.status === 'stopped' ? ' <span class="tag">ngừng</span>' : '') + '</span>' +
        '<span class="rv-meta">' + s.count30 + ' lần / 30 ngày · tổng ' + s.total + ' lần' +
          (p.price !== null && p.price !== undefined ? ' · ' + formatPrice(p.price) : '') +
          (perUse !== null ? ' · ' + formatPrice(perUse) + '/lượt' : '') + '</span></a>' +
        (rateInline ? '<div class="sat-pick small">' + A.SATISFACTION.slice().reverse().map((v) =>
          '<button class="sat-btn sat-' + v + '" data-sat="' + v + '">' + SAT_LABEL[v] + '</button>').join('') + '</div>' : '') +
        '</li>';
    };

    const ICON = { Good: '😊', OK: '😐', Bad: '😞' };
    const summary = '<div class="stats four">' + groups.map((g) =>
      '<div><span class="sum-icon">' + (ICON[g.key] || '❔') + '</span><span class="num">' + g.items.length + '</span><span class="lbl">' + (g.key || 'Chưa') + '</span></div>').join('') + '</div>';
    // Nhóm nào đang mở (mặc định thu gọn hết).
    const open = new Set(JSON.parse(sessionStorage.getItem('reviewOpen') || '[]'));

    view().innerHTML =
      '<div class="seg"><button data-all="0" class="' + (includeStopped ? '' : 'on') + '">Đang theo dõi</button>' +
        '<button data-all="1" class="' + (includeStopped ? 'on' : '') + '">Gồm cả món đã ngừng</button></div>' +
      '<section class="card">' + summary + '<p class="muted small">Bạn tự đánh giá từng món. Trong mỗi nhóm, món dùng nhiều nhất trong 30 ngày qua đứng đầu.</p></section>' +
      (products.length ? groups.filter((g) => g.items.length).map((g) =>
        '<section class="card rv-group' + (open.has(String(g.key)) ? ' open' : '') + '">' +
          '<button class="rv-head" data-group="' + String(g.key) + '" aria-expanded="' + open.has(String(g.key)) + '">' +
            '<span>' + g.title + ' <span class="muted small">(' + g.items.length + (g.spent ? ' món · ' + formatPrice(g.spent) : ' món') + ')</span></span>' +
            '<span class="chev" aria-hidden="true">▾</span></button>' +
          '<ul class="rv-list">' + g.items.map((p) => row(p, g.key === null)).join('') + '</ul></section>').join('')
        : '<div class="card empty"><p>Chưa có sản phẩm nào.</p></div>');

    view().querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
      sessionStorage.setItem('reviewAll', b.dataset.all);
      renderReview();
    }));
    view().querySelectorAll('.rv-head').forEach((h) => h.addEventListener('click', () => {
      const sec = h.closest('.rv-group');
      const isOpen = sec.classList.toggle('open');
      h.setAttribute('aria-expanded', isOpen);
      if (isOpen) open.add(h.dataset.group); else open.delete(h.dataset.group);
      sessionStorage.setItem('reviewOpen', JSON.stringify([...open]));
    }));
    view().querySelectorAll('[data-sat]').forEach((b) => b.addEventListener('click', async () => {
      await A.setSatisfaction(b.closest('[data-id]').dataset.id, b.dataset.sat);
      toast('Đã đánh giá ' + b.dataset.sat);
      renderReview();
    }));
  }

  // ---------------- Sao lưu + Thông tin ----------------
  function backupFileName() {
    return 'usage-tracker-' + DateUtil.todayYMD() + '.json';
  }

  /** Xuất file: trên iPhone mở bảng Chia sẻ (chọn "Lưu vào Tệp"); nơi khác thì tải file về. */
  async function shareOrDownload(obj, name) {
    const json = JSON.stringify(obj, null, 1);
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') return false; // người dùng bấm huỷ
        // lỗi khác: thử cách tải về bên dưới
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  }

  async function renderInfo() {
    setTab('settings', 'Sao lưu');
    const A = window.AppDB;
    const counts = await A.getCounts();
    const persisted = await A.requestPersistentStorage();
    const lastExport = await A.getMeta('lastExportDate');
    const preImport = await A.getMeta('preImportBackup');
    let persistBadge;
    if (persisted === true) persistBadge = '<span class="badge ok">Đã bật</span>';
    else if (persisted === false) persistBadge = '<span class="badge warn">' + (isStandalone() ? 'Chưa được cấp' : 'Hãy cài ra màn hình chính') + '</span>';
    else persistBadge = '<span class="badge warn">Không hỗ trợ</span>';

    const exportAge = lastExport ? DateUtil.daysBetween(lastExport, DateUtil.todayYMD()) : null;

    view().innerHTML =
      backLink() +
      (!isStandalone() && isIOS() ? installHint() : '') +
      '<section class="card"><h2>Sao lưu dữ liệu</h2>' +
        '<p class="small">Dữ liệu chỉ nằm trên máy này. Hãy xuất file sao lưu định kỳ và trước khi đổi điện thoại.</p>' +
        '<p class="small ' + (exportAge === null || exportAge > 30 ? 'warn-text' : 'muted') + '">Lần sao lưu gần nhất: ' +
          (lastExport ? DateUtil.formatVN(lastExport) + (exportAge ? ' (' + exportAge + ' ngày trước)' : ' (hôm nay)') : 'chưa có') + '</p>' +
        '<button id="btn-export" class="btn primary block">Xuất file sao lưu</button>' +
        '<label class="btn block file-btn">Nhập file sao lưu…<input id="file-import" type="file" hidden></label>' +
        '<p class="small muted">Nhập file sẽ <strong>thay toàn bộ</strong> dữ liệu hiện tại. App tự giữ một bản sao dữ liệu cũ để bạn khôi phục nếu nhập nhầm.</p>' +
        (preImport ? '<button id="btn-restore" class="btn block">Khôi phục dữ liệu trước lần nhập (' + DateUtil.formatVN(preImport.exportedDate) + ')</button>' : '') +
      '</section>' +
      '<section class="card"><h2>Trạng thái</h2><dl class="status">' +
        '<dt>Cơ sở dữ liệu</dt><dd><span class="badge ok">Hoạt động</span></dd>' +
        '<dt>Lưu trữ lâu dài</dt><dd>' + persistBadge + '</dd></dl></section>' +
      '<section class="card"><h2>Dữ liệu trên máy</h2><div class="stats">' +
        '<div><span class="num">' + counts.products + '</span><span class="lbl">Sản phẩm</span></div>' +
        '<div><span class="num">' + counts.usageLogs + '</span><span class="lbl">Lượt dùng</span></div>' +
        '<div><span class="num">' + counts.categories + '</span><span class="lbl">Danh mục</span></div>' +
        '<div><span class="num">' + counts.sources + '</span><span class="lbl">Nguồn mua</span></div></div></section>' +
      '<p class="footnote">Phiên bản ' + APP_VERSION + '. Dữ liệu chỉ lưu trên máy này.</p>';

    $('#btn-export').addEventListener('click', async () => {
      try {
        const obj = await A.exportData();
        if (await shareOrDownload(obj, backupFileName())) {
          await A.markExported();
          toast('Đã xuất file sao lưu');
          renderInfo();
        }
      } catch (err) { toast('Lỗi xuất file: ' + err.message); }
    });

    $('#file-import').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const obj = JSON.parse(await f.text());
        const v = A.validateBackup(obj);
        const msg = 'Thay TOÀN BỘ dữ liệu hiện tại (' + counts.products + ' sản phẩm, ' + counts.usageLogs + ' lượt dùng)\n' +
          'bằng file "' + f.name + '" (' + v.data.products.length + ' sản phẩm, ' + v.data.usageLogs.length + ' lượt dùng' +
          (v.exportedAt ? ', xuất ngày ' + DateUtil.formatVN(DateUtil.toLocalYMD(v.exportedAt)) : '') + ')?\n\n' +
          'App sẽ giữ bản sao dữ liệu hiện tại để khôi phục nếu cần.';
        if (!confirm(msg)) return;
        const r = await A.importBackup(obj);
        toast('Đã nhập ' + r.counts.products + ' sản phẩm, ' + r.counts.usageLogs + ' lượt dùng' + (r.skipped ? ' (bỏ ' + r.skipped + ' lượt lỗi)' : ''));
        renderInfo();
      } catch (err) {
        toast(err instanceof SyntaxError ? 'File không đọc được (không phải JSON)' : err.message);
      }
    });

    const rb = $('#btn-restore');
    if (rb) rb.addEventListener('click', async () => {
      if (!confirm('Khôi phục dữ liệu như trước lần nhập file gần nhất? Dữ liệu hiện tại sẽ bị thay thế.')) return;
      try {
        await A.restorePreImport();
        toast('Đã khôi phục');
        renderInfo();
      } catch (err) { toast(err.message); }
    });
  }

  // ---------------- Quét Gmail Shopee (Bước 5) ----------------
  let scan = null; // kết quả quét gần nhất (giữ trong bộ nhớ khi chuyển tab)

  async function renderGmail() {
    setTab('products', 'Quét Gmail');
    const A = window.AppDB;
    const G = window.Gmail;
    const clientId = await G.getClientId();
    const token = G.getToken();

    if (!clientId) {
      view().innerHTML =
        '<section class="card"><h2>Cài đặt lần đầu</h2>' +
          '<p class="small">Để đọc email Shopee, app cần một <strong>Google Client ID</strong> (miễn phí) do bạn tạo trên Google Cloud. Làm theo hướng dẫn Claude gửi, rồi dán Client ID vào đây.</p>' +
          '<p class="small muted">Địa chỉ cần khai báo ở Google Cloud:<br>Authorized JavaScript origins: <code>' + esc(location.origin) + '</code><br>Authorized redirect URIs: <code>' + esc(G.redirectUri()) + '</code></p>' +
          '<form id="cid-form" class="form"><label>Google Client ID<input name="cid" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="xxxx.apps.googleusercontent.com"></label>' +
          '<div class="actions"><a class="btn ghost" href="#/">Huỷ</a><button class="btn primary">Lưu</button></div></form></section>';
      $('#cid-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await G.setClientId(e.target.elements.cid.value); toast('Đã lưu Client ID'); renderGmail(); }
        catch (err) { toast(err.message); }
      });
      return;
    }

    if (!token) {
      view().innerHTML =
        '<section class="card"><h2>Đăng nhập Google</h2>' +
          '<p class="small">App chỉ xin quyền <strong>đọc</strong> Gmail, chỉ tìm email Shopee "đã giao hàng thành công". Không gửi, không xoá email. Dữ liệu chỉ lưu trên máy này.</p>' +
          '<p class="small muted">Google sẽ báo "Google chưa xác minh ứng dụng này" vì đây là app cá nhân. Bấm <strong>Tiếp tục</strong>, rồi tick ô cho phép đọc email.</p>' +
          '<button id="btn-login" class="btn primary block">Đăng nhập Google</button>' +
        '</section>' +
        '<section class="card"><h2>Client ID đang dùng</h2><p class="small cid-show">' + esc(clientId) + '</p>' +
          '<button class="btn small" id="copy-cid">📋 Chép Client ID</button></section>' +
        '<p class="footnote"><a href="#" id="reset-cid">Đổi Google Client ID</a></p>';
      $('#btn-login').addEventListener('click', () => G.login().catch((err) => toast(err.message)));
      $('#copy-cid').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(clientId); toast('Đã chép Client ID'); }
        catch (err) { toast('Không chép được, hãy giữ ngón tay lên dòng chữ để chép'); }
      });
      $('#reset-cid').addEventListener('click', async (e) => {
        e.preventDefault();
        if (!confirm('Xoá Client ID đang dùng để nhập lại?')) return;
        await G.setClientId('');
        renderGmail();
      });
      return;
    }

    const lastScan = await A.getMeta('gmailLastScan');
    const defaultFrom = lastScan ? DateUtil.addDaysYMD(lastScan, -3) : DateUtil.addDaysYMD(DateUtil.todayYMD(), -60);

    view().innerHTML =
      '<section class="card"><h2>Quét đơn Shopee</h2>' +
        '<p class="small muted" id="g-account">Đã đăng nhập Google.</p>' +
        '<form id="scan-form" class="form">' +
          '<label>Đơn giao từ ngày<input name="from" type="date" max="' + DateUtil.todayYMD() + '" value="' + (scan ? scan.from : defaultFrom) + '"></label>' +
          '<label class="check"><input name="all" type="checkbox"' + (scan && scan.showProcessed ? ' checked' : '') + '> Hiện cả email đã xử lý lần trước</label>' +
          '<button class="btn primary block" id="btn-scan">Quét Gmail</button>' +
        '</form>' +
        '<p class="small muted" id="scan-progress"></p>' +
        '<p class="footnote"><a href="#" id="btn-logout">Đăng xuất Google</a> · phiên bản ' + APP_VERSION + '</p>' +
      '</section>' +
      '<div id="scan-results"></div>';

    G.getProfileEmail().then((em) => { const el = $('#g-account'); if (el) el.textContent = 'Đã đăng nhập: ' + em; })
      .catch((err) => { toast(err.message); if (!G.getToken()) renderGmail(); });

    $('#btn-logout').addEventListener('click', (e) => { e.preventDefault(); G.logout(); scan = null; renderGmail(); });

    $('#scan-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const from = e.target.elements.from.value;
      const showProcessed = e.target.elements.all.checked;
      const btn = $('#btn-scan');
      const prog = $('#scan-progress');
      btn.disabled = true;
      try {
        prog.textContent = 'Đang tìm email…';
        const ids = await G.listShopeeMessages(from);
        const processed = (await A.getMeta('gmailProcessed')) || {};
        const todo = showProcessed ? ids : ids.filter((id) => !processed[id]);
        const msgs = [];
        for (let i = 0; i < todo.length; i += 4) {
          prog.textContent = 'Đang đọc email ' + Math.min(i + 4, todo.length) + '/' + todo.length + '…';
          msgs.push(...(await Promise.all(todo.slice(i, i + 4).map((id) => G.getMessage(id)))));
        }
        scan = await buildScan(msgs, from, showProcessed);
        prog.textContent = 'Tìm thấy ' + ids.length + ' email' + (ids.length - todo.length ? ' (' + (ids.length - todo.length) + ' đã xử lý trước đó, đang ẩn)' : '') + '.';
        await A.db.meta.put({ key: 'gmailLastScan', value: DateUtil.todayYMD() });
        renderScanResults();
      } catch (err) {
        prog.textContent = '';
        toast(err.message);
        if (!G.getToken()) renderGmail();
      } finally {
        btn.disabled = false;
      }
    });

    if (scan) renderScanResults();
  }

  /** Biến email thành danh sách món chờ duyệt, đánh dấu quà 0đ và món đã có trong app. */
  async function buildScan(msgs, from, showProcessed) {
    const A = window.AppDB;
    const { cats, srcs } = await loadLookups();
    const shopee = srcs.find((s) => s.type === 'gmail_shopee') || srcs[0];
    const catByName = new Map(cats.map((c) => [c.name, c.id]));
    const fallbackCat = catByName.get('Khác') || cats[0].id;
    const existing = new Set((await A.db.products.toArray())
      .filter((p) => p.orderId).map((p) => p.orderId + '|' + (p.rawNameFromEmail || p.name)));
    const today = DateUtil.todayYMD();

    const orders = [];
    const unreadable = [];
    for (const msg of msgs) {
      const { order, text } = window.Gmail.parseMessage(msg);
      if (!order) { unreadable.push({ id: msg.id, subject: msg.subject, text }); continue; }
      const items = Shopee.allocate(order).map((it, i) => {
        const exists = existing.has(order.orderId + '|' + it.rawName);
        const gift = !it.price;
        return {
          key: msg.id + ':' + i,
          rawName: it.rawName,
          name: Shopee.shortenName(it.rawName),
          variant: it.variant,
          qty: it.qty,
          listPrice: it.listPrice,
          price: it.finalPrice,
          categoryId: catByName.get(Shopee.guessCategory(it.rawName)) || fallbackCat,
          status: exists ? 'exists' : gift ? 'gift' : 'new',
          checked: !exists && !gift,
        };
      });
      orders.push({ msgId: msg.id, ...order, addedAt: order.deliveredDate > today ? today : order.deliveredDate, items });
    }
    orders.sort((a, b) => (a.addedAt < b.addedAt ? 1 : -1));
    return { from, showProcessed, orders, unreadable, sourceId: shopee.id, msgIds: msgs.map((m) => m.id) };
  }

  async function renderScanResults() {
    const box = $('#scan-results');
    if (!box || !scan) return;
    const { cats } = await loadLookups();
    const catOptions = (sel) => cats.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
    const BADGE = { exists: '<span class="tag">đã có trong app</span>', gift: '<span class="tag">quà tặng 0đ</span>', new: '' };

    const ordersHtml = scan.orders.map((o) =>
      '<section class="card order">' +
        '<h2 class="order-head">Đơn #' + esc(o.orderId) + '</h2>' +
        '<p class="small muted">Giao ' + DateUtil.formatVN(o.addedAt) + (o.seller ? ' · ' + esc(o.seller) : '') +
          (o.total !== null ? ' · thanh toán ' + formatPrice(o.total) : '') + '</p>' +
        o.items.map((it) =>
          '<div class="rev-item' + (it.checked ? '' : ' off') + '" data-key="' + esc(it.key) + '">' +
            '<label class="rev-check"><input type="checkbox" data-f="checked"' + (it.checked ? ' checked' : '') + (it.status === 'exists' ? ' disabled' : '') + '></label>' +
            '<div class="rev-body">' +
              '<input class="rev-name" type="text" maxlength="120" data-f="name" value="' + esc(it.name) + '">' +
              '<p class="small muted raw">' + esc(it.rawName) + (it.variant ? ' · ' + esc(it.variant) : '') + (it.qty > 1 ? ' · SL ' + it.qty : '') + ' ' + BADGE[it.status] + '</p>' +
              '<div class="rev-row">' +
                '<select data-f="categoryId">' + catOptions(it.categoryId) + '</select>' +
                '<input type="text" inputmode="numeric" data-f="price" value="' + Number(it.price).toLocaleString('vi-VN') + '">' +
              '</div>' +
              (it.listPrice !== it.price && it.listPrice ? '<p class="small muted">Giá niêm yết ' + formatPrice(it.listPrice) + ', thực trả sau voucher ' + formatPrice(it.price) + '</p>' : '') +
            '</div>' +
          '</div>').join('') +
      '</section>').join('');

    const unreadableHtml = scan.unreadable.length
      ? '<section class="card warn-banner"><h2>Không đọc được ' + scan.unreadable.length + ' email</h2>' +
        '<p class="small">Mẫu email có thể đã thay đổi. Bấm "Sao chép" rồi dán gửi Claude để cập nhật bộ đọc.</p>' +
        scan.unreadable.map((u, i) => '<div class="unread"><span class="small">' + esc(u.subject) + '</span><button class="btn small" data-copy="' + i + '">Sao chép</button></div>').join('') +
        '</section>'
      : '';

    const empty = !scan.orders.length && !scan.unreadable.length
      ? '<div class="card empty"><p>Không có email mới trong khoảng ngày này.</p></div>' : '';

    box.innerHTML = unreadableHtml + ordersHtml + empty +
      (scan.orders.length ? '<div class="save-bar"><span id="save-count"></span><button id="btn-save-scan" class="btn primary">Lưu vào app</button></div>' : '');

    const findItem = (key) => {
      for (const o of scan.orders) for (const it of o.items) if (it.key === key) return it;
      return null;
    };
    const updateCount = () => {
      const n = scan.orders.reduce((s, o) => s + o.items.filter((it) => it.checked && it.status !== 'exists').length, 0);
      const el = $('#save-count');
      if (el) el.textContent = 'Đã chọn ' + n + ' món';
      const b = $('#btn-save-scan');
      if (b) b.textContent = n ? 'Lưu ' + n + ' món' : 'Đánh dấu đã xem';
    };
    updateCount();

    box.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', () => {
      const row = el.closest('[data-key]');
      const it = findItem(row.dataset.key);
      const f = el.dataset.f;
      if (f === 'checked') { it.checked = el.checked; row.classList.toggle('off', !el.checked); updateCount(); }
      else if (f === 'price') { const v = parsePrice(el.value); it.price = v === '' ? null : v; el.value = v === '' ? '' : v.toLocaleString('vi-VN'); }
      else it[f] = el.value;
    }));

    box.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
      const u = scan.unreadable[Number(b.dataset.copy)];
      try { await navigator.clipboard.writeText('[app ' + APP_VERSION + ']\n' + u.subject + '\n\n' + u.text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')); toast('Đã sao chép'); }
      catch (e) { toast('Không sao chép được'); }
    }));

    const saveBtn = $('#btn-save-scan');
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      const A = window.AppDB;
      const chosen = [];
      scan.orders.forEach((o) => o.items.forEach((it) => { if (it.checked && it.status !== 'exists') chosen.push({ o, it }); }));
      for (const { it } of chosen) {
        if (!A.cleanName(it.name)) { toast('Có món chưa có tên'); return; }
      }
      saveBtn.disabled = true;
      try {
        for (const { o, it } of chosen) {
          await A.addProduct({
            name: it.name, price: it.price, categoryId: it.categoryId, sourceId: scan.sourceId,
            addedAt: o.addedAt, orderId: o.orderId, rawNameFromEmail: it.rawName,
          });
        }
        // Ghi nhớ các email đã xử lý để lần quét sau không hiện lại.
        const processed = (await A.getMeta('gmailProcessed')) || {};
        scan.orders.forEach((o) => { processed[o.msgId] = DateUtil.todayYMD(); });
        await A.db.meta.put({ key: 'gmailProcessed', value: processed });
        toast(chosen.length ? 'Đã lưu ' + chosen.length + ' món' : 'Đã đánh dấu các email là đã xem');
        scan = null;
        location.hash = '#/';
      } catch (err) {
        toast('Lỗi khi lưu: ' + err.message);
        saveBtn.disabled = false;
      }
    });
  }

  // ---------------- Cài đặt (Bước 6) ----------------
  async function renderSettings() {
    setTab('settings', 'Cài đặt');
    const A = window.AppDB;
    const [st, persisted, prefs, push, cats, srcs, lastExport, lastScan] = await Promise.all([
      A.getSettings(), A.requestPersistentStorage(), window.Notify.getPrefs(), window.Push.getState(),
      A.db.categories.count(), A.db.sources.count(), A.getMeta('lastExportDate'), A.getMeta('gmailLastScan'),
    ]);
    const onCount = Object.values(prefs).filter(Boolean).length;
    const row = (href, ic, title, sub) => '<li><a href="' + href + '"><span class="ic">' + ic + '</span><span class="tx"><b>' + title + '</b><small>' + sub + '</small></span><span class="muted">›</span></a></li>';
    view().innerHTML =
      '<section class="card"><ul class="menu2">' +
        row('#/settings/notify', '🔔', 'Thông báo', (push.enabled ? 'Màn hình khoá ' + push.time : 'Chỉ trong app') + ' · ' + onCount + '/' + window.Notify.TYPES.length + ' loại đang bật') +
        row('#/settings/remind', '⏰', 'Nhắc sử dụng', 'Mặc định: sau ' + st.reminderStartDays + ' ngày, lặp ' + st.reminderIntervalDays + ' ngày · báo hết hạn trước ' + st.expirySoonDays + ' ngày') +
      '</ul></section>' +
      '<section class="card"><h2>Quản lý</h2><ul class="menu2">' +
        row('#/manage', '📂', 'Danh mục &amp; Nguồn mua', cats + ' danh mục · ' + srcs + ' nguồn') +
        row('#/info', '💾', 'Sao lưu &amp; khôi phục', lastExport ? 'Lần cuối: ' + DateUtil.formatVN(lastExport) : 'Chưa sao lưu lần nào') +
        row('#/gmail', '📧', 'Quét Gmail', lastScan ? 'Lần quét cuối: ' + DateUtil.formatVN(lastScan) : 'Chưa quét lần nào') +
      '</ul></section>' +
      '<section class="card"><h2>Thông tin</h2><dl class="status">' +
        '<dt>Lưu trữ lâu dài</dt><dd>' + (persisted === true ? '<span class="badge ok">Đã bật</span>' : '<span class="badge warn">' + (isStandalone() ? 'Chưa được cấp' : 'Hãy cài ra màn hình chính') + '</span>') + '</dd>' +
        '<dt>Phiên bản</dt><dd>' + APP_VERSION + '</dd></dl></section>';
  }

  // Cài đặt › Nhắc sử dụng
  async function renderRemindSettings() {
    setTab('settings', 'Nhắc sử dụng');
    const A = window.AppDB;
    const st = await A.getSettings();
    view().innerHTML = backLink() +
      '<form id="settings-form" class="card form"><h2>Nhắc sử dụng mặc định</h2>' +
        '<p class="small muted">Áp dụng cho món mới (nhập tay và quét Gmail) và các món chưa cài riêng.</p>' +
        '<div class="row2"><label>Bắt đầu nhắc sau (ngày)<input name="reminderStartDays" type="number" inputmode="numeric" min="1" max="365" value="' + st.reminderStartDays + '"></label>' +
        '<label>Lặp lại nếu không dùng (ngày)<input name="reminderIntervalDays" type="number" inputmode="numeric" min="1" max="365" value="' + st.reminderIntervalDays + '"></label></div>' +
        '<label>Báo "sắp hết hạn" trước (ngày)<input name="expirySoonDays" type="number" inputmode="numeric" min="1" max="365" value="' + st.expirySoonDays + '"></label>' +
        '<label class="check"><input name="applyAll" type="checkbox"> Áp dụng mặc định mới cho tất cả món đang có</label>' +
        '<div class="actions"><button class="btn primary">Lưu cài đặt</button></div>' +
      '</form>';
    $('#settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      if (f.applyAll.checked && !confirm('Đổi số ngày nhắc của TẤT CẢ món đang có theo mức mặc định mới? (Món đang tắt nhắc vẫn giữ tắt.)')) return;
      try {
        await A.saveSettings({
          reminderStartDays: f.reminderStartDays.value,
          reminderIntervalDays: f.reminderIntervalDays.value,
          expirySoonDays: f.expirySoonDays.value,
        }, f.applyAll.checked);
        toast('Đã lưu cài đặt');
        location.hash = '#/settings';
      } catch (err) { toast(err.message); }
    });
  }

  // Cài đặt › Thông báo (trong app + màn hình khoá)
  const PUSH_STATUS = {
    active: ['ok', 'Đang hoạt động', 'iPhone này đã đăng ký'],
    off: ['', 'Đang tắt', 'Bật công tắc để nhận thông báo hằng ngày'],
    lost: ['warn', 'Cần bật lại', 'iPhone đã huỷ đăng ký. Tắt rồi bật lại công tắc.'],
    blocked: ['err', 'Bị chặn', 'Vào Cài đặt iPhone › Thông báo › Usage để cho phép'],
    unsupported: ['warn', 'Chưa hỗ trợ', 'Cần iOS 16.4+ và mở app từ màn hình chính'],
  };

  async function renderNotifySettings() {
    setTab('settings', 'Thông báo');
    const P = window.Push;
    const [prefs, push, status] = await Promise.all([window.Notify.getPrefs(), P.getState(), P.status()]);
    const [cls, label, hint] = PUSH_STATUS[status];
    view().innerHTML = backLink() +
      '<section class="card form" id="push-card"><h2>📲 Thông báo ra màn hình khoá</h2>' +
        '<label class="tg-row"><span>Bật thông báo đẩy<small>Mỗi ngày 1 thông báo tổng hợp</small></span>' +
          '<input type="checkbox" class="switch" id="push-on"' + (push.enabled ? ' checked' : '') + (status === 'unsupported' ? ' disabled' : '') + '></label>' +
        '<label class="tg-row"><span>Giờ nhận<small>Trong khung 19:00 – 21:00</small></span>' +
          '<select id="push-time" class="time-sel">' + P.TIMES.map((t) => '<option' + (t === push.time ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        '<div class="tg-row"><span>Trạng thái<small>' + hint + '</small></span><span class="badge ' + cls + '">' + label + '</span></div>' +
        '<div class="two-btn"><button class="btn" id="push-test"' + (status === 'active' ? '' : ' disabled') + '>📲 Gửi thử ngay</button>' +
          '<button class="btn" id="notif-test">🔔 Tạo thông báo thử</button></div>' +
        '<p class="small muted kv-note">"Gửi thử" kiểm tra thông báo ra màn hình khoá (khoá máy để xem). "Tạo thử" thêm 2 thông báo vào chuông để bạn thử đọc / xoá.</p>' +
      '</section>' +
      '<section class="card form" id="notif-prefs"><h2>Loại thông báo</h2>' +
        window.Notify.TYPES.map((t) => '<label class="tg-row"><span>' + t.icon + ' ' + esc(t.label) + '<small>' + esc(t.hint) + '</small></span>' +
          '<input type="checkbox" class="switch" data-type="' + t.id + '"' + (prefs[t.id] ? ' checked' : '') + '></label>').join('') +
      '</section>' +
      '<form class="card form" id="worker-form"><h2>Máy chủ đẩy (Cloudflare)</h2>' +
        '<p class="small muted">Chỉ cài 1 lần, theo file HUONG-DAN-CLOUDFLARE.md.</p>' +
        '<label>Địa chỉ Worker<input name="url" type="url" inputmode="url" autocomplete="off" placeholder="https://usage-push.ten-ban.workers.dev" value="' + esc(push.workerUrl) + '"></label>' +
        '<div class="actions"><button class="btn primary">Lưu &amp; kiểm tra</button></div>' +
      '</form>';

    const busy = (el, on) => { el.disabled = on; };
    $('#push-on').addEventListener('change', async (e) => {
      const el = e.target;
      busy(el, true);
      try {
        if (el.checked) { await P.enable($('#push-time').value); toast('Đã bật thông báo lúc ' + $('#push-time').value + ' mỗi ngày'); }
        else { await P.disable(); toast('Đã tắt thông báo đẩy'); }
      } catch (err) { el.checked = !el.checked; toast(err.message); }
      renderNotifySettings();
    });
    $('#push-time').addEventListener('change', async (e) => {
      try { await P.setTime(e.target.value); toast('Giờ nhận: ' + e.target.value); } catch (err) { toast(err.message); }
      renderNotifySettings();
    });
    $('#push-test').addEventListener('click', async (e) => {
      busy(e.target, true);
      try { await P.sendTest(); toast('Đã gửi. Khoá máy để xem thông báo.'); } catch (err) { toast(err.message); }
      busy(e.target, false);
    });
    $('#notif-test').addEventListener('click', async () => {
      await window.Notify.createTest();
      await refreshBell();
      toast('Đã thêm 2 thông báo thử. Bấm 🔔 để xem.');
    });
    view().querySelectorAll('#notif-prefs [data-type]').forEach((c) => c.addEventListener('change', async () => {
      await window.Notify.setPref(c.dataset.type, c.checked);
      toast((c.checked ? 'Đã bật: ' : 'Đã tắt: ') + window.Notify.TYPES.find((t) => t.id === c.dataset.type).label);
    }));
    $('#worker-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button');
      busy(btn, true);
      try {
        const url = await P.checkWorker(e.target.elements.url.value);
        const changed = url !== push.workerUrl;
        await P.saveState({ workerUrl: url });
        if (changed && push.enabled) await P.enable(push.time);
        toast('Worker hoạt động tốt ✓');
        renderNotifySettings();
      } catch (err) { toast(err.message); busy(btn, false); }
    });
  }

  function backLink() {
    return '<a class="back-link" href="#/settings">‹ Cài đặt</a>';
  }

  // ---------------- Router ----------------
  async function route() {
    // Google vừa chuyển về sau khi đăng nhập (#access_token=...).
    const oauth = window.Gmail.handleRedirect();
    if (oauth && oauth !== 'ok') toast(oauth === 'error:access_denied' ? 'Bạn chưa cho phép đọc Gmail' : 'Đăng nhập Google không thành công (' + oauth.slice(6) + ')');
    const h = location.hash || '#/';
    try {
      if (h === '#/new') return await renderForm(null);
      if (h.startsWith('#/p/')) return await renderDetail(decodeURIComponent(h.slice(4)));
      if (h.startsWith('#/edit/')) return await renderForm(decodeURIComponent(h.slice(7)));
      if (h === '#/manage') return await renderManage();
      if (h === '#/info') return await renderInfo();
      if (h === '#/review') return await renderReview();
      if (h === '#/settings') return await renderSettings();
      if (h === '#/settings/notify') return await renderNotifySettings();
      if (h === '#/settings/remind') return await renderRemindSettings();
      if (h === '#/usage') return await renderUsage();
      if (h === '#/spend') return await renderSpend();
      if (h === '#/notifs') return await renderNotifs();
      if (h === '#/suggest') return await renderSuggest();
      if (h === '#/gmail') return await renderGmail();
      return await renderList();
    } catch (err) {
      console.error(err);
      view().innerHTML = '<div class="card"><p class="error">Lỗi: ' + esc(err.message) + '</p></div>';
    } finally {
      refreshBell();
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
    await generateNotifs(true);
    route();
    // Chạm thông báo đẩy khi app đang mở: service worker nhờ chuyển trang.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'open') location.href = e.data.url;
      });
    }
    // Mở lại app (từ nền) thì kiểm tra thông báo mới, rồi vẽ lại trang đang xem nếu có thông báo mới.
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible') return;
      $('#today').textContent = DateUtil.formatVN(DateUtil.todayYMD());
      await generateNotifs(false);
    });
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
