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

// 공식 로그인 버튼(2026-12-07 각 사 가이드 기준). 글자는 바꿀 수 있지만 로고 모양·색은 바꾸지 않습니다.
//  Google: developers.google.com/identity/branding-guidelines (흰 바탕, 테두리 #747775, 글자 #1F1F1F, 표준 4색 G)
//  Kakao: developers.kakao.com/docs/latest/ko/kakaologin/design-guide (#FEE500, 검은 말풍선 심볼, 레이블 #000 85%, 모서리 12px)
//  카카오 말풍선 모양은 Simple Icons(CC0) kakaotalk 아이콘의 말풍선 부분입니다.
const LOGO = {
  google: '<svg class="sso-logo" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  kakao: '<svg class="sso-logo" viewBox="2 3 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path fill="#000" d="M12 18.75c-.591 0-1.1697-.0413-1.7317-.1209-.5626.3965-3.813 2.6797-4.1198 2.7225 0 0-.1258.0489-.2328-.0141s-.0876-.2282-.0876-.2282c.0322-.2198.8426-3.0183.992-3.5333-2.7452-1.36-4.5701-3.7686-4.5701-6.5135C2.25 6.8168 6.6152 3.375 12 3.375s9.75 3.4418 9.75 7.6875c0 4.2457-4.3652 7.6875-9.75 7.6875z"/></svg>'
};
export const SSO_LABEL = { google: 'Google로 로그인', kakao: '카카오 로그인' };
/** 로그인 버튼 한 개. href는 이미 안전하게 만든 주소여야 합니다. */
export const ssoButton = (p, href) => LOGO[p] ? `<a class="btn sso sso-${p}" href="${href}">${LOGO[p]}<span>${SSO_LABEL[p]}</span></a>` : '';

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
    tokenInfo: 'https://kapi.kakao.com/v1/user/access_token_info',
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
    /** app: 안드로이드 앱이 보낸 challenge(있으면 끝에 쿠키 대신 앱으로 돌려보냅니다. appauth.js) */
    async start(provider, next, app = null) {
      if (!enabled.includes(provider)) return null;
      const P = PROVIDERS[provider], c = config[provider];
      const state = randomToken(), nonce = randomToken(), verifier = P.pkce ? randomToken(48) : null;
      await store.set(`sso:${state}`, { provider, nonce, verifier, next, ...(app ? { app } : {}) }, TTL);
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
          return { provider, sub: String(cl.sub), name: cl.name ?? cl.given_name ?? null, next: saved.next, app: saved.app ?? null, clear };
        }
        const r = await f(P.me, { headers: { authorization: `Bearer ${tok.access_token}` } });
        const me = await r.json().catch(() => ({}));
        if (!r.ok || me.id == null) return { error: '카카오 로그인 정보를 확인하지 못했어요.', clear };
        return { provider, sub: String(me.id), name: me.kakao_account?.profile?.nickname ?? me.properties?.nickname ?? null, next: saved.next, app: saved.app ?? null, clear };
      } catch (e) {
        console.error(e);
        return { error: '로그인 서버와 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.', clear };
      }
    },
    /** 안드로이드 앱의 카카오톡 간편로그인(네이티브 SDK)을 켤 수 있는지: 앱 ID가 있어야 남의 앱 토큰을 거를 수 있어요. */
    kakaoNative: !!(enabled.includes('kakao') && config.kakao?.appId),
    /**
     * 앱이 카카오 SDK로 받은 액세스 토큰 확인(developers.kakao.com/docs/latest/ko/kakaologin/rest-api 토큰 정보 보기).
     * 1) access_token_info의 app_id가 우리 앱 ID인지(다른 앱에서 받은 토큰으로 남의 계정에 들어오는 것 막기)
     * 2) 같은 토큰으로 사용자 정보를 받아 회원번호가 같은지. 회원번호는 웹(REST 키) 로그인과 같아 기존 계정 그대로입니다.
     * 성공하면 { provider:'kakao', sub, name }, 아니면 { error }
     */
    async verifyKakaoToken(accessToken) {
      if (!this.kakaoNative) return { error: '카카오톡 로그인을 준비하고 있어요.', status: 503 };
      if (typeof accessToken !== 'string' || !/^[A-Za-z0-9_\-.~+/=]{20,400}$/.test(accessToken)) return { error: '카카오 로그인 정보가 올바르지 않아요.', status: 400 };
      const headers = { authorization: `Bearer ${accessToken}` };
      try {
        const ri = await f(PROVIDERS.kakao.tokenInfo, { headers });
        const info = await ri.json().catch(() => ({}));
        if (!ri.ok || info.id == null) return { error: '카카오 로그인이 만료됐어요. 다시 시도해 주세요.', status: 401 };
        if (String(info.app_id) !== String(config.kakao.appId)) return { error: '때마침에서 받은 카카오 로그인이 아니에요.', status: 401 };
        const rm = await f(PROVIDERS.kakao.me, { headers });
        const me = await rm.json().catch(() => ({}));
        if (!rm.ok || me.id == null || String(me.id) !== String(info.id)) return { error: '카카오 로그인 정보를 확인하지 못했어요.', status: 401 };
        return { provider: 'kakao', sub: String(me.id), name: me.kakao_account?.profile?.nickname ?? me.properties?.nickname ?? null };
      } catch (e) {
        console.error('[kakao-native]', e?.message);
        return { error: '로그인 서버와 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.', status: 502 };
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
