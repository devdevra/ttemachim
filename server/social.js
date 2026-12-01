// 구글·카카오 로그인(OAuth 2.0 인가 코드 방식). 2026-11-30 공식 문서 기준:
//  Google: developers.google.com/identity/openid-connect/openid-connect
//    - 인가 https://accounts.google.com/o/oauth2/v2/auth (scope는 openid로 시작), 토큰 https://oauth2.googleapis.com/token
//    - 토큰 엔드포인트에서 HTTPS로 직접 받은 ID 토큰은 Google이 보낸 것이 확실하므로 서명 검증을 생략할 수 있다고 안내합니다.
//      그래도 iss·aud·exp·nonce는 확인합니다. 사용자 고유 키는 sub(이메일을 키로 쓰지 말 것).
//    - 탐색 문서가 PKCE S256을 광고하므로 code_challenge도 보냅니다.
//  Kakao: developers.kakao.com/docs/latest/ko/kakaologin/rest-api
//    - 인가 https://kauth.kakao.com/oauth/authorize (client_id = REST API 키), 토큰 https://kauth.kakao.com/oauth/token
//    - REST API 키는 클라이언트 시크릿이 기본으로 켜져 있어 client_secret을 함께 보냅니다.
//    - 사용자 정보 https://kapi.kakao.com/v2/user/me 의 id가 서비스 사용자 고유 번호입니다.
//    - 연결 끊기 https://kapi.kakao.com/v1/user/unlink (어드민 키 + target_id). 탈퇴할 때 씁니다.
// 로그인 위조(CSRF) 방지: state는 저장소에 10분 두고 한 번만 꺼내며, 같은 값을 브라우저 쿠키에도 심어 둘이 맞아야 받습니다.
import { b64url, sha256, randomToken, safeEqual, parseCookies } from './auth.js';

const TTL = 600;
const COOKIE = 'tm_sso';

export const PROVIDERS = {
  google: {
    label: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid profile',
    pkce: true
  },
  kakao: {
    label: '카카오',
    authorize: 'https://kauth.kakao.com/oauth/authorize',
    token: 'https://kauth.kakao.com/oauth/token',
    me: 'https://kapi.kakao.com/v2/user/me',
    unlink: 'https://kapi.kakao.com/v1/user/unlink',
    pkce: false
  }
};

/** JWT 가운데 부분(클레임)만 읽습니다. 서명은 확인하지 않으므로 토큰 엔드포인트에서 직접 받은 것에만 씁니다. */
const jwtClaims = t => { try { return JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString('utf8')); } catch { return null; } };

/**
 * @param {object} o
 * @param {string} o.base 공개 주소. 돌아올 주소는 <base>/auth/<provider>/callback
 * @param {object} o.store
 * @param {{google?:{clientId,clientSecret}, kakao?:{clientId,clientSecret,adminKey}}} o.config
 * @param {boolean} o.secure
 * @param {typeof fetch} [o.fetch]
 */
export function createSocialLogin({ base, store, config = {}, secure, fetch: f = globalThis.fetch }) {
  const enabled = Object.keys(PROVIDERS).filter(p => config[p]?.clientId);
  const callback = p => `${base}/auth/${p}/callback`;
  const cookie = (v, age) => `${COOKIE}=${v}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;

  async function form(url, params) {
    const r = await f(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: new URLSearchParams(params).toString() });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`토큰 교환 실패(${r.status}) ${data.error ?? ''}`), { code: 'token' });
    return data;
  }

  return {
    enabled,
    label: p => PROVIDERS[p]?.label,
    /** 로그인 시작: 이동할 주소와 심을 쿠키 */
    async start(provider, next) {
      if (!enabled.includes(provider)) return null;
      const P = PROVIDERS[provider], c = config[provider];
      const state = randomToken(), nonce = randomToken(), verifier = P.pkce ? randomToken(48) : null;
      await store.set(`sso:${state}`, { provider, nonce, verifier, next }, TTL);
      const u = new URL(P.authorize);
      const q = { client_id: c.clientId, redirect_uri: callback(provider), response_type: 'code', state, nonce, ...(P.scope ? { scope: P.scope } : {}), ...(verifier ? { code_challenge: b64url(sha256(verifier)), code_challenge_method: 'S256' } : {}) };
      for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
      return { location: u.toString(), cookie: cookie(state, TTL) };
    },
    /** 돌아온 요청 처리. 성공하면 { provider, sub, name, next } */
    async finish(provider, req, url) {
      const clear = cookie('', 0);
      if (!enabled.includes(provider)) return { error: '쓸 수 없는 로그인 방식이에요.', clear };
      const state = url.searchParams.get('state') ?? '';
      const browserState = parseCookies(req.headers.cookie)[COOKIE] ?? '';
      const saved = state ? await store.take(`sso:${state}`) : null;
      if (!saved || saved.provider !== provider || !browserState || !safeEqual(browserState, state)) return { error: '로그인 요청이 만료됐거나 다른 창에서 시작됐어요. 다시 시도해 주세요.', clear };
      if (url.searchParams.get('error')) return { error: '로그인을 취소했어요.', clear, next: saved.next };
      const code = url.searchParams.get('code');
      if (!code) return { error: '로그인 코드가 없어요. 다시 시도해 주세요.', clear };
      const P = PROVIDERS[provider], c = config[provider];
      try {
        const tok = await form(P.token, { grant_type: 'authorization_code', code, client_id: c.clientId, redirect_uri: callback(provider), ...(c.clientSecret ? { client_secret: c.clientSecret } : {}), ...(saved.verifier ? { code_verifier: saved.verifier } : {}) });
        if (provider === 'google') {
          const cl = jwtClaims(tok.id_token);
          const ok = cl && ['https://accounts.google.com', 'accounts.google.com'].includes(cl.iss) && (cl.aud === c.clientId || (Array.isArray(cl.aud) && cl.aud.includes(c.clientId))) && cl.exp * 1000 > Date.now() && cl.nonce === saved.nonce && cl.sub;
          if (!ok) return { error: 'Google 로그인 정보를 확인하지 못했어요.', clear };
          return { provider, sub: String(cl.sub), name: cl.name ?? cl.given_name ?? null, next: saved.next, clear };
        }
        const r = await f(P.me, { headers: { authorization: `Bearer ${tok.access_token}` } });
        const me = await r.json().catch(() => ({}));
        if (!r.ok || me.id == null) return { error: '카카오 로그인 정보를 확인하지 못했어요.', clear };
        return { provider, sub: String(me.id), name: me.kakao_account?.profile?.nickname ?? me.properties?.nickname ?? null, next: saved.next, clear };
      } catch (e) {
        console.error(e);
        return { error: '로그인 서버와 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.', clear };
      }
    },
    /** 탈퇴할 때 카카오 연결 끊기(어드민 키가 있을 때만). 실패해도 탈퇴는 진행합니다. */
    async unlink(provider, sub) {
      const c = config[provider];
      if (provider !== 'kakao' || !c?.adminKey || !sub) return false;
      try {
        const r = await f(PROVIDERS.kakao.unlink, { method: 'POST', headers: { authorization: `KakaoAK ${c.adminKey}`, 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: new URLSearchParams({ target_id_type: 'user_id', target_id: sub }).toString() });
        return r.ok;
      } catch { return false; }
    }
  };
}
