// 안드로이드 앱(Capacitor) 로그인. 앱 화면은 https://localhost 에서 열려 서버 쿠키를 쓸 수 없으므로,
// 앱 전용 로그인 열쇠(Bearer 토큰)를 줍니다. 웹 브라우저 로그인(쿠키)은 그대로입니다.
// 흐름(PKCE와 같은 원리, RFC 7636):
//   1. 앱이 verifier를 만들고 challenge = base64url(sha256(verifier))를 붙여 휴대폰 브라우저로 /auth/<google|kakao>?app=<challenge>를 엽니다.
//      (구글은 앱 속 웹뷰 로그인을 막으므로 꼭 브라우저에서: developers.googleblog.com, 2021-06 공지)
//   2. 로그인이 끝나면 서버는 쿠키 대신 2분짜리 한 번용 코드를 만들어 ttemachim://auth?code=… 로 앱에 돌려보냅니다.
//   3. 앱이 코드와 verifier를 POST /api/app/session 으로 보내면 열쇠를 줍니다. 코드를 가로챈 다른 앱은 verifier가 없어 못 씁니다.
// 서버에는 열쇠의 해시만 둡니다. 열쇠는 90일, 쓸 때마다(하루 한 번) 다시 90일로 늘어납니다.
import { createHash, timingSafeEqual } from 'node:crypto';
import { randomToken } from './auth.js';

export const APP_SCHEME = 'ttemachim';
/** 앱 화면이 보내는 Origin. Capacitor 안드로이드 기본은 https://localhost */
export const APP_ORIGINS = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost']);
const CODE_TTL = 120;
const TOKEN_TTL = 90 * 86400;
const hash = s => createHash('sha256').update(String(s)).digest('hex');
const b64sha = s => createHash('sha256').update(String(s)).digest('base64url');
export const isChallenge = c => typeof c === 'string' && /^[A-Za-z0-9_-]{43}$/.test(c);

export function createAppAuth({ store, now = () => Date.now() }) {
  const listKey = uid => `appsess:user:${uid}`;
  return {
    /** 브라우저 로그인 끝: 앱으로 돌려보낼 주소 */
    async issueCode(uid, challenge) {
      const code = randomToken(24);
      await store.set(`appcode:${hash(code)}`, { uid, challenge }, CODE_TTL);
      return `${APP_SCHEME}://auth?code=${encodeURIComponent(code)}`;
    },
    /** 앱이 받은 코드 + verifier → 열쇠. 틀리면 null(코드는 한 번 쓰면 사라짐) */
    async exchange(code, verifier) {
      if (typeof code !== 'string' || typeof verifier !== 'string' || verifier.length < 43 || verifier.length > 128) return null;
      const saved = await store.take(`appcode:${hash(code)}`);
      if (!saved) return null;
      const a = Buffer.from(b64sha(verifier)), b = Buffer.from(saved.challenge);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
      return this.issueToken(saved.uid);
    },
    /** 운영자 비밀번호 로그인처럼 이미 확인된 사람에게 바로 열쇠 */
    async issueToken(uid) {
      const token = `tma_${randomToken(32)}`;
      await store.set(`appsess:${hash(token)}`, { uid, at: now() }, TOKEN_TTL);
      const list = ((await store.get(listKey(uid))) ?? []).slice(-19);
      await store.set(listKey(uid), [...list, hash(token)], TOKEN_TTL);
      return token;
    },
    /** 요청의 Authorization: Bearer tma_… → 사용자. 없으면 null */
    async userFromRequest(req) {
      const m = /^Bearer (tma_[A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization ?? '');
      if (!m) return null;
      const key = `appsess:${hash(m[1])}`;
      const rec = await store.get(key);
      if (!rec?.uid) return null;
      if (now() - rec.at > 86400e3) await store.set(key, { ...rec, at: now() }, TOKEN_TTL);
      return rec.uid;
    },
    async revoke(req) {
      const m = /^Bearer (tma_[A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization ?? '');
      if (m) await store.del(`appsess:${hash(m[1])}`);
    },
    /** 탈퇴: 그 사람의 앱 열쇠를 모두 지웁니다. */
    async revokeAll(uid) {
      for (const h of (await store.get(listKey(uid))) ?? []) await store.del(`appsess:${h}`);
      await store.del(listKey(uid));
    }
  };
}

/** 브라우저에서 앱으로 돌아가는 화면. 자동으로 넘어가고(meta refresh, 스크립트 없음), 안 되면 버튼을 누릅니다. */
export function backToApp(location, escapeHtml, title = '로그인했어요') {
  const u = escapeHtml(location);
  return {
    head: `<meta http-equiv="refresh" content="0;url=${u}">`,
    inner: `<h1>${escapeHtml(title)}</h1><p class="muted">때마침 앱으로 돌아가요. 자동으로 넘어가지 않으면 아래 버튼을 눌러 주세요.</p><a class="btn primary" href="${u}">앱으로 돌아가기</a>`
  };
}
