/* Bước 10: thông báo đẩy ra màn hình khoá (Web Push qua Cloudflare Worker của bạn).
 * Luồng: app xin quyền -> pushManager.subscribe (khoá công khai VAPID lấy từ Worker)
 *        -> gửi đăng ký + giờ nhận lên Worker. Mỗi ngày đúng giờ, Worker gửi tín hiệu
 *        "daily", service worker tự tính nội dung từ dữ liệu trên máy rồi hiện thông báo.
 * Trạng thái lưu ở meta 'pushState' = { enabled, time, endpoint, workerUrl }.
 */
(function (global) {
  'use strict';
  const APP_ID = 'usage-tracker';
  const TIMES = ['19:00', '19:30', '20:00', '20:30', '21:00'];
  const DEFAULT_TIME = '20:00';
  const A = () => global.AppDB;

  function b64uToBytes(str) {
    const s = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const bin = atob(s);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }

  function isSupported() {
    return 'serviceWorker' in navigator && 'PushManager' in global && 'Notification' in global;
  }

  async function getState() {
    const s = (await A().getMeta('pushState')) || {};
    const cfg = (global.APP_CONFIG && global.APP_CONFIG.PUSH_WORKER_URL) || '';
    return { enabled: !!s.enabled, time: TIMES.includes(s.time) ? s.time : DEFAULT_TIME, endpoint: s.endpoint || null, workerUrl: s.workerUrl || cfg };
  }
  async function saveState(patch) {
    const s = { ...(await getState()), ...patch };
    await A().db.meta.put({ key: 'pushState', value: s });
    return s;
  }

  function cleanUrl(u) {
    u = String(u || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(u)) throw new Error('Địa chỉ Worker phải bắt đầu bằng https://');
    return u;
  }

  async function api(workerUrl, path, body) {
    let res;
    try {
      res = await fetch(workerUrl + path, body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {});
    } catch (e) {
      throw new Error('Không kết nối được Worker. Kiểm tra địa chỉ và mạng.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('Worker trả lỗi ' + res.status));
    return data;
  }

  /** Kiểm tra Worker chạy được (dùng khi lưu địa chỉ). */
  async function checkWorker(url) {
    const u = cleanUrl(url);
    const d = await api(u, '/vapid');
    if (!d.publicKey) throw new Error('Worker chưa đúng (không có khoá VAPID)');
    return u;
  }

  async function currentSubscription() {
    if (!isSupported()) return null;
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  }

  /** Bật thông báo đẩy. PHẢI gọi trong sự kiện bấm của người dùng (iPhone yêu cầu). */
  async function enable(time) {
    if (!isSupported()) throw new Error('Máy này chưa hỗ trợ. iPhone cần iOS 16.4+ và mở app từ màn hình chính.');
    const st = await getState();
    if (!st.workerUrl) throw new Error('Chưa nhập địa chỉ Worker (cuối trang)');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Bạn chưa cho phép thông báo. Vào Cài đặt iPhone › Thông báo › Usage để bật.');
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await api(st.workerUrl, '/vapid');
    let sub = await reg.pushManager.getSubscription();
    // Đăng ký cũ dùng khoá khác (vd đổi Worker) thì huỷ để đăng ký lại.
    if (sub && sub.options && sub.options.applicationServerKey) {
      const oldKey = new Uint8Array(sub.options.applicationServerKey);
      const newKey = b64uToBytes(publicKey);
      if (oldKey.length !== newKey.length || oldKey.some((b, i) => b !== newKey[i])) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
    const t = TIMES.includes(time) ? time : st.time;
    await api(st.workerUrl, '/subscribe', { app: APP_ID, subscription: sub.toJSON(), time: t, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Ho_Chi_Minh' });
    return saveState({ enabled: true, time: t, endpoint: sub.endpoint });
  }

  async function setTime(time) {
    const st = await getState();
    if (!TIMES.includes(time)) throw new Error('Giờ không hợp lệ');
    if (!st.enabled) return saveState({ time });
    return enable(time);
  }

  async function disable() {
    const st = await getState();
    const sub = await currentSubscription().catch(() => null);
    const endpoint = (sub && sub.endpoint) || st.endpoint;
    if (st.workerUrl && endpoint) await api(st.workerUrl, '/unsubscribe', { endpoint }).catch(() => {});
    if (sub) await sub.unsubscribe().catch(() => {});
    return saveState({ enabled: false, endpoint: null });
  }

  async function sendTest() {
    const st = await getState();
    const sub = await currentSubscription();
    if (!st.enabled || !sub) throw new Error('Hãy bật thông báo đẩy trước');
    const r = await api(st.workerUrl, '/test', { endpoint: sub.endpoint });
    if (!r.ok) throw new Error('Dịch vụ đẩy trả mã ' + r.status + '. Thử tắt rồi bật lại.');
    return r;
  }

  /** 'off' | 'active' | 'blocked' | 'lost' (đã bật nhưng iPhone mất đăng ký) | 'unsupported' */
  async function status() {
    const st = await getState();
    if (!isSupported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';
    if (!st.enabled) return 'off';
    const sub = await currentSubscription().catch(() => null);
    if (!sub || Notification.permission !== 'granted') return 'lost';
    if (st.endpoint !== sub.endpoint) {
      // Trình duyệt đổi đăng ký: cập nhật lên Worker (không cần hỏi quyền lại).
      try { await enable(st.time); } catch (e) { return 'lost'; }
    }
    return 'active';
  }

  global.Push = { APP_ID, TIMES, DEFAULT_TIME, isSupported, getState, saveState, checkWorker, enable, disable, setTime, sendTest, status };
})(typeof window !== 'undefined' ? window : globalThis);
