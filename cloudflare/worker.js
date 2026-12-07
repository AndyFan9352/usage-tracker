/**
 * Máy chủ đẩy thông báo (Cloudflare Worker, gói miễn phí) cho Usage Tracker (và các app khác của bạn).
 *
 * Việc của Worker: lưu đăng ký nhận thông báo của từng iPhone, và đúng giờ mỗi người chọn thì gửi
 * 1 tín hiệu "đánh thức" ({"type":"daily"}). Nội dung thông báo do app tự tính trên iPhone,
 * Worker KHÔNG biết dữ liệu của bạn.
 *
 * Cần cài trên Cloudflare (xem HUONG-DAN-CLOUDFLARE.md):
 *   - KV namespace gắn vào Worker với tên biến:  PUSH_KV
 *   - Cron Trigger:  0,30 * * * *   (mỗi 30 phút; chỉ tốn 1 trong 5 lịch miễn phí)
 *   - (Không bắt buộc) biến ALLOWED_ORIGINS = "https://andyfan9352.github.io" để chỉ cho app của bạn đăng ký.
 * Khoá VAPID được Worker tự tạo ở lần chạy đầu và lưu trong KV, bạn không cần tự tạo.
 *
 * API (JSON):
 *   GET  /vapid                         -> { publicKey }
 *   POST /subscribe   { app, subscription, time: "20:00", tz: "Asia/Ho_Chi_Minh" }
 *   POST /unsubscribe { endpoint }
 *   POST /test        { endpoint }      -> gửi ngay 1 thông báo thử
 *   GET  /            -> trạng thái (số đăng ký)
 */

const VAPID_SUBJECT = 'https://andyfan9352.github.io/usage-tracker/';
const SLOT_MINUTES = 30;
const enc = new TextEncoder();

// ---------- base64url ----------
function b64u(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function concat(...arrs) {
  const len = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}
async function sha256Hex(text) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- Khoá VAPID (tự tạo, lưu trong KV) ----------
async function getVapid(env) {
  const saved = await env.PUSH_KV.get('vapid', 'json');
  if (saved) {
    const privateKey = await crypto.subtle.importKey('jwk', saved.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    return { privateKey, publicKey: saved.publicKey };
  }
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const privateJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const publicKey = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
  await env.PUSH_KV.put('vapid', JSON.stringify({ privateJwk, publicKey }));
  return { privateKey: kp.privateKey, publicKey };
}

async function vapidAuth(endpoint, vapid) {
  const aud = new URL(endpoint).origin;
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_SUBJECT })));
  const unsigned = header + '.' + claims;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapid.privateKey, enc.encode(unsigned));
  return 'vapid t=' + unsigned + '.' + b64u(sig) + ', k=' + vapid.publicKey;
}

// ---------- Mã hoá nội dung (RFC 8291, aes128gcm) ----------
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

async function encryptPayload(subscription, text) {
  const uaPublic = unb64u(subscription.keys.p256dh);
  const authSecret = unb64u(subscription.keys.auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdhSecret, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const plain = concat(enc.encode(text), new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plain));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

/** Gửi 1 thông báo. Trả về mã HTTP của dịch vụ đẩy (Apple/Google/Mozilla). */
async function sendPush(env, subscription, message) {
  const vapid = await getVapid(env);
  const body = await encryptPayload(subscription, JSON.stringify(message));
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuth(subscription.endpoint, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '21600', // 6 tiếng: iPhone tắt máy lúc 20h thì bật lên trước 2h sáng vẫn nhận
      Urgency: 'normal',
    },
    body,
  });
  return res.status;
}

// ---------- Giờ địa phương ----------
function localSlot(tz, date) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).reduce((o, p) => (o[p.type] = p.value, o), {});
  const min = Math.floor(Number(parts.minute) / SLOT_MINUTES) * SLOT_MINUTES;
  return { day: parts.year + '-' + parts.month + '-' + parts.day, time: parts.hour + ':' + String(min).padStart(2, '0') };
}

// ---------- HTTP ----------
function cors(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    'Access-Control-Allow-Origin': allowed.length ? (allowed.includes(origin) ? origin : allowed[0]) : '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { 'Content-Type': 'application/json', ...headers } });
}

async function handleFetch(req, env) {
  const h = cors(env, req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (!env.PUSH_KV) return json({ error: 'Chưa gắn KV namespace tên PUSH_KV vào Worker' }, 500, h);
  const url = new URL(req.url);
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (req.method === 'POST' && allowed.length && !allowed.includes(req.headers.get('Origin') || '')) {
    return json({ error: 'Origin không được phép' }, 403, h);
  }
  try {
    if (req.method === 'GET' && url.pathname === '/vapid') {
      return json({ publicKey: (await getVapid(env)).publicKey }, 200, h);
    }
    if (req.method === 'GET' && url.pathname === '/') {
      const list = await env.PUSH_KV.list({ prefix: 'sub:' });
      return json({ ok: true, service: 'push-worker', subscriptions: list.keys.length }, 200, h);
    }
    if (req.method !== 'POST') return json({ error: 'Không tìm thấy' }, 404, h);
    const body = await req.json();

    if (url.pathname === '/subscribe') {
      const sub = body.subscription;
      if (!sub || !sub.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
        return json({ error: 'Đăng ký không hợp lệ' }, 400, h);
      }
      if (!/^\d{2}:(00|30)$/.test(body.time || '')) return json({ error: 'Giờ không hợp lệ (HH:00 hoặc HH:30)' }, 400, h);
      try { new Intl.DateTimeFormat('en', { timeZone: body.tz }); } catch (e) { return json({ error: 'Múi giờ không hợp lệ' }, 400, h); }
      const id = 'sub:' + (await sha256Hex(sub.endpoint));
      const old = await env.PUSH_KV.get(id, 'json');
      await env.PUSH_KV.put(id, JSON.stringify({
        app: String(body.app || 'app').slice(0, 40),
        subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
        time: body.time, tz: body.tz, createdAt: (old && old.createdAt) || new Date().toISOString(), lastSent: old ? old.lastSent : null,
      }));
      return json({ ok: true }, 200, h);
    }
    if (url.pathname === '/unsubscribe') {
      await env.PUSH_KV.delete('sub:' + (await sha256Hex(String(body.endpoint || ''))));
      return json({ ok: true }, 200, h);
    }
    if (url.pathname === '/test') {
      const rec = await env.PUSH_KV.get('sub:' + (await sha256Hex(String(body.endpoint || ''))), 'json');
      if (!rec) return json({ error: 'iPhone này chưa đăng ký. Hãy tắt rồi bật lại thông báo đẩy.' }, 404, h);
      const status = await sendPush(env, rec.subscription, { type: 'test' });
      return json({ ok: status >= 200 && status < 300, status }, 200, h);
    }
    return json({ error: 'Không tìm thấy' }, 404, h);
  } catch (err) {
    return json({ error: String(err && err.message || err) }, 500, h);
  }
}

// ---------- Lịch chạy mỗi 30 phút ----------
async function runSchedule(env, now) {
  let cursor;
  const result = { sent: 0, removed: 0, failed: 0 };
  do {
    const page = await env.PUSH_KV.list({ prefix: 'sub:', cursor });
    cursor = page.list_complete ? null : page.cursor;
    for (const k of page.keys) {
      const rec = await env.PUSH_KV.get(k.name, 'json');
      if (!rec) continue;
      const slot = localSlot(rec.tz, now);
      if (slot.time !== rec.time || rec.lastSent === slot.day) continue;
      const status = await sendPush(env, rec.subscription, { type: 'daily' });
      if (status === 404 || status === 410) { await env.PUSH_KV.delete(k.name); result.removed++; continue; }
      if (status >= 200 && status < 300) {
        rec.lastSent = slot.day;
        await env.PUSH_KV.put(k.name, JSON.stringify(rec));
        result.sent++;
      } else result.failed++;
    }
  } while (cursor);
  return result;
}

export default {
  fetch: handleFetch,
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runSchedule(env, new Date(event.scheduledTime)));
  },
};

// Dùng cho kiểm thử trên máy (Node), Cloudflare không dùng.
export { encryptPayload, vapidAuth, getVapid, localSlot, runSchedule, handleFetch, b64u, unb64u };
