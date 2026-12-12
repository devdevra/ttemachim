// 로그인 세션(사용자별)과 공용 보안 도우미.
// 일반 사용자는 Google·카카오로 로그인하고(social.js), 운영자는 비밀번호로도 들어올 수 있습니다(사용자 아이디 'owner').
import { createHmac, createHash, timingSafeEqual, randomBytes } from 'node:crypto';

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
 * 로그인 세션. 쿠키에 사용자 아이디와 만료를 담고 서명합니다. 서버 쪽 확인(탈퇴한 사용자인지)은 app.js가 저장소로 합니다.
 * @param {object} o
 * @param {string} o.secret 서명 비밀값(32자 이상)
 * @param {boolean} o.secure 쿠키에 Secure를 붙일지(https 배포)
 * @param {string} [o.password] 운영자 비밀번호. 있으면 비밀번호 로그인(사용자 아이디 'owner')이 켜집니다.
 * @param {string} [o.reviewPassword] 구글 플레이 심사 전용 비밀번호(사용자 아이디 'review', 유료 기능 켜짐, 운영 화면 없음).
 */
export function createAuth({ secret, secure, password, reviewPassword }) {
  if (!secret || secret.length < 32) throw new Error('TTEMACHIM_SECRET은 32자 이상이어야 합니다.');
  // 운영자 비밀번호를 바꾸면 운영자 세션이 모두 끊기도록 운영자 서명에만 비밀번호 지문을 섞습니다.
  const pwTag = password ? sha256hex(`pw|${password}`).slice(0, 16) : '';
  const sign = msg => b64url(createHmac('sha256', secret).update(msg).digest());
  const tagFor = uid => (uid === 'owner' ? pwTag : '');

  const makeSession = uid => {
    const exp = Date.now() + SESSION_DAYS * 864e5;
    return `${uid}.${exp}.${sign(`session|${uid}|${exp}|${tagFor(uid)}`)}`;
  };
  const sessionUser = v => {
    const m = /^([\w-]{1,40})\.(\d+)\.([\w-]+)$/.exec(v ?? '');
    if (!m || Number(m[2]) <= Date.now()) return null;
    if (m[1] === 'owner' && !password) return null;
    return safeEqual(m[3], sign(`session|${m[1]}|${m[2]}|${tagFor(m[1])}`)) ? m[1] : null;
  };
  return {
    secret,
    sign,
    passwordLogin: !!password || !!reviewPassword,
    checkPassword: input => !!password && typeof input === 'string' && safeEqual(input, password),
    /** 비밀번호로 들어올 사용자: 운영자 'owner', 심사용 'review', 틀리면 null */
    passwordUser: input => {
      if (typeof input !== 'string' || !input) return null;
      if (password && safeEqual(input, password)) return 'owner';
      if (reviewPassword && safeEqual(input, reviewPassword)) return 'review';
      return null;
    },
    /** 쿠키의 사용자 아이디. 없거나 위조면 null */
    userFromRequest: req => sessionUser(parseCookies(req.headers.cookie)[SESSION_COOKIE]),
    sessionCookie: uid => `${SESSION_COOKIE}=${makeSession(uid)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`,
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

/** 같은 IP의 시도 횟수 제한. 넘으면 false. */
export async function allowAttempt(store, ip, bucket, limit, windowSec) {
  const n = await store.incr(`rl:${bucket}:${sha256hex(ip).slice(0, 24)}`, windowSec);
  return n <= limit;
}

/** 로그인·동의 화면 공통 틀. 스크립트 없이 폼만 씁니다. */
export function page(title, inner, head = '') {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} · 때마침</title>${head}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jua&family=Noto+Sans+KR:wght@400;500;700&display=swap"><link rel="stylesheet" href="/pretendard.css"><link rel="stylesheet" href="/wanted-sans.css"><link rel="stylesheet" href="/style.css"></head><body class="auth-body"><main class="auth-card"><img src="/assets/machimi.webp" alt="" width="96" height="96" class="auth-face">${inner}</main></body></html>`;
}

export const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'"
};
