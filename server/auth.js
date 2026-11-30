// 앱 주인 로그인(비밀번호)과 공용 보안 도우미.
// 배포판은 지금 제이크 한 사람이 쓰는 구성이라 비밀번호 하나로 로그인합니다. 나중에 Google·카카오 로그인으로 바꿀 수 있게
// 'ownerFromRequest'와 'checkPassword' 두 곳만 바꾸면 되도록 나눠 두었습니다.
import { createHmac, createHash, timingSafeEqual, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

export const b64url = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const sha256 = s => createHash('sha256').update(s).digest();
export const sha256hex = s => createHash('sha256').update(s).digest('hex');
export const randomToken = (n = 32) => b64url(randomBytes(n));
export const safeEqual = (a, b) => timingSafeEqual(sha256(String(a)), sha256(String(b)));
export const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SESSION_COOKIE = 'tm_session';
const SESSION_DAYS = 30;

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}

/**
 * @param {object} o
 * @param {string} o.password 주인 비밀번호
 * @param {string} o.secret 서명·암호화 비밀값(32자 이상)
 * @param {boolean} o.secure 쿠키에 Secure를 붙일지(https 배포)
 */
export function createOwnerAuth({ password, secret, secure }) {
  if (!password) throw new Error('주인 비밀번호가 필요합니다.');
  if (!secret || secret.length < 32) throw new Error('TTEMACHIM_SECRET은 32자 이상이어야 합니다.');
  // 비밀번호를 바꾸면 이전 세션이 모두 끊기도록 서명에 비밀번호 지문을 섞습니다.
  const pwTag = sha256hex(`pw|${password}`).slice(0, 16);
  const sign = msg => b64url(createHmac('sha256', secret).update(msg).digest());

  const makeSession = () => {
    const exp = Date.now() + SESSION_DAYS * 864e5;
    return `${exp}.${sign(`session|${exp}|${pwTag}`)}`;
  };
  const validSession = v => {
    const m = /^(\d+)\.([\w-]+)$/.exec(v ?? '');
    return !!m && Number(m[1]) > Date.now() && safeEqual(m[2], sign(`session|${m[1]}|${pwTag}`));
  };
  return {
    secret,
    sign,
    checkPassword: input => typeof input === 'string' && safeEqual(input, password),
    /** 로그인한 주인이면 'owner', 아니면 null */
    ownerFromRequest: req => (validSession(parseCookies(req.headers.cookie)[SESSION_COOKIE]) ? 'owner' : null),
    sessionCookie: () => `${SESSION_COOKIE}=${makeSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`,
    clearCookie: () => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
    /** 서명된 꾸러미. 로그인 화면에 숨겨 둔 요청 내용이 바뀌지 않았는지 확인합니다. */
    seal: (obj, ttlSec) => { const body = b64url(JSON.stringify({ ...obj, exp: Date.now() + ttlSec * 1000 })); return `${body}.${sign(`seal|${body}`)}`; },
    unseal: v => {
      const [body, mac] = String(v ?? '').split('.');
      if (!body || !mac || !safeEqual(mac, sign(`seal|${body}`))) return null;
      try { const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return o.exp > Date.now() ? o : null; } catch { return null; }
    }
  };
}

/** AES-256-GCM. 배포 저장소에 AI 키를 둘 때 씁니다. */
export function createCipher(secret) {
  const key = sha256(`provider-key|${secret}`);
  return {
    encrypt(obj) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
      return `v1.${b64url(iv)}.${b64url(c.getAuthTag())}.${b64url(data)}`;
    },
    decrypt(s) {
      const [v, iv, tag, data] = String(s).split('.');
      if (v !== 'v1') throw new Error('알 수 없는 암호문');
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      d.setAuthTag(Buffer.from(tag, 'base64url'));
      return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8'));
    }
  };
}

/** 같은 IP의 시도 횟수 제한. 넘으면 false. */
export async function allowAttempt(store, ip, bucket, limit, windowSec) {
  const n = await store.incr(`rl:${bucket}:${sha256hex(ip).slice(0, 24)}`, windowSec);
  return n <= limit;
}

/** 로그인·동의 화면 공통 틀. 스크립트 없이 폼만 씁니다. */
export function page(title, inner) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} · 때마침</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jua&family=Noto+Sans+KR:wght@400;500;700&display=swap"><link rel="stylesheet" href="/style.css"></head><body class="auth-body"><main class="auth-card"><img src="/assets/machimi.webp" alt="" width="96" height="96" class="auth-face">${inner}</main></body></html>`;
}

export const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'"
};
