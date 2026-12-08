/**
 * Kết nối Gmail phía trình duyệt (Bước 5). Không có máy chủ, không lưu mật khẩu.
 * Đăng nhập bằng OAuth 2.0 kiểu chuyển trang (redirect), không dùng popup, vì app cài trên
 * màn hình chính iPhone hay chặn popup. Quyền duy nhất: gmail.readonly.
 */
(function (global) {
  'use strict';

  const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  const TOKEN_KEY = 'gmailToken';
  const STATE_KEY = 'gmailOauthState';
  const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
  const QUERY = 'from:info@mail.shopee.vn subject:"giao hàng thành công"';

  async function getClientId() {
    // Ưu tiên Client ID dán trong app; không có thì dùng Client ID ghi sẵn trong js/config.js.
    const saved = await global.AppDB.getMeta('googleClientId');
    if (saved) return saved;
    return (global.APP_CONFIG && global.APP_CONFIG.GOOGLE_CLIENT_ID) || '';
  }

  async function setClientId(id) {
    const v = String(id || '').trim();
    if (v && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) {
      throw new Error('Client ID phải có dạng ...apps.googleusercontent.com');
    }
    if (v) await global.AppDB.db.meta.put({ key: 'googleClientId', value: v });
    else await global.AppDB.db.meta.delete('googleClientId');
  }

  /** Địa chỉ Google sẽ trả về sau khi đăng nhập: đúng trang gốc của app. */
  function redirectUri() {
    return location.origin + location.pathname;
  }

  async function login() {
    const clientId = await getClientId();
    if (!clientId) throw new Error('Chưa có Google Client ID');
    const state = global.AppDB.uuid();
    localStorage.setItem(STATE_KEY, state);
    const p = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri(),
      response_type: 'token',
      scope: SCOPE,
      state,
      include_granted_scopes: 'true',
      prompt: 'select_account',
    });
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
  }

  /**
   * Gọi khi app mở: nếu địa chỉ có #access_token=... (Google vừa trả về) thì lưu lại.
   * Trả về 'ok' | 'error:<lý do>' | null (không phải lần trả về từ Google).
   */
  function handleRedirect() {
    const h = location.hash.replace(/^#/, '');
    if (!/(^|&)(access_token|error)=/.test(h)) return null;
    const p = new URLSearchParams(h);
    const expected = localStorage.getItem(STATE_KEY);
    localStorage.removeItem(STATE_KEY);
    history.replaceState(null, '', location.pathname + '#/gmail');
    if (p.get('error')) return 'error:' + p.get('error');
    if (!expected || p.get('state') !== expected) return 'error:state';
    const expiresIn = Number(p.get('expires_in') || 3600);
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: p.get('access_token'), exp: Date.now() + (expiresIn - 60) * 1000 }));
    return 'ok';
  }

  function getToken() {
    try {
      const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
      if (t && t.token && t.exp > Date.now()) return t.token;
    } catch (e) { /* bỏ qua */ }
    localStorage.removeItem(TOKEN_KEY);
    return null;
  }

  function logout() {
    const t = getToken();
    localStorage.removeItem(TOKEN_KEY);
    if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST' }).catch(() => {});
  }

  async function api(path) {
    const token = getToken();
    if (!token) throw new Error('Cần đăng nhập Google');
    const res = await fetch(API + path, { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 401) { localStorage.removeItem(TOKEN_KEY); throw new Error('Phiên đăng nhập Google đã hết hạn, hãy đăng nhập lại'); }
    if (!res.ok) {
      let msg = 'Gmail báo lỗi ' + res.status;
      try { msg += ': ' + (await res.json()).error.message; } catch (e) { /* bỏ qua */ }
      throw new Error(msg);
    }
    return res.json();
  }

  async function getProfileEmail() {
    return (await api('/profile')).emailAddress;
  }

  /** Danh sách id email Shopee "đã giao hàng thành công" từ ngày afterYMD (tối đa 500). */
  async function listShopeeMessages(afterYMD) {
    const q = QUERY + (afterYMD ? ' after:' + afterYMD.replace(/-/g, '/') : '');
    const ids = [];
    let pageToken = '';
    do {
      const r = await api('/messages?maxResults=100&q=' + encodeURIComponent(q) + (pageToken ? '&pageToken=' + pageToken : ''));
      (r.messages || []).forEach((m) => ids.push(m.id));
      pageToken = r.nextPageToken || '';
    } while (pageToken && ids.length < 500);
    return ids;
  }

  function b64urlToText(data) {
    const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  }

  /** Lấy 1 email: { id, subject, internalDate (YYYY-MM-DD), html, plain } */
  async function getMessage(id) {
    const m = await api('/messages/' + id + '?format=full');
    const headers = (m.payload && m.payload.headers) || [];
    const subject = (headers.find((h) => h.name.toLowerCase() === 'subject') || {}).value || '';
    let html = '';
    let plain = '';
    (function walk(part) {
      if (!part) return;
      if (part.body && part.body.data) {
        if (part.mimeType === 'text/html' && !html) html = b64urlToText(part.body.data);
        else if (part.mimeType === 'text/plain' && !plain) plain = b64urlToText(part.body.data);
      }
      (part.parts || []).forEach(walk);
    })(m.payload);
    return { id, subject, internalDate: DateUtil.toLocalYMD(new Date(Number(m.internalDate))), html, plain };
  }

  /** Đọc email thành đơn hàng (thử bản HTML trước, rồi bản chữ). Trả về { order, text }. */
  function parseMessage(msg) {
    const tries = [];
    if (msg.html) tries.push(Shopee.htmlToText(msg.html));
    if (msg.plain) tries.push(msg.plain);
    for (const t of tries) {
      const order = Shopee.parseText(t);
      if (order) {
        if (!order.deliveredDate) order.deliveredDate = msg.internalDate;
        return { order, text: t };
      }
    }
    return { order: null, text: tries[0] || '' };
  }

  global.Gmail = {
    SCOPE, getClientId, setClientId, redirectUri, login, handleRedirect, getToken, logout,
    getProfileEmail, listShopeeMessages, getMessage, parseMessage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
