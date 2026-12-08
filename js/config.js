/* Cấu hình. GOOGLE_CLIENT_ID có thể để trống: app sẽ cho dán Client ID trong màn Quét Gmail.
 * Client ID KHÔNG phải mật khẩu, để công khai được. */
window.APP_CONFIG = {
  GOOGLE_CLIENT_ID: '696883501684-71ori5jm1rjjs507034nf9jf6sf76did.apps.googleusercontent.com',
  // Bước 10: địa chỉ Cloudflare Worker gửi thông báo đẩy (có thể để trống và dán trong Cài đặt › Thông báo).
  PUSH_WORKER_URL: 'https://usage-push.andyfan-9352.workers.dev',
};
