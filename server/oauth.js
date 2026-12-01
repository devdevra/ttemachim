// OAuth 2.1 권한 서버 + MCP 보호 리소스 메타데이터.
// claude.ai 커스텀 커넥터, ChatGPT 개발자 모드, Claude Code 같은 MCP 클라이언트가 "때마침으로 로그인"해서 /mcp를 쓰게 합니다.
// 근거: MCP 인증 규격(modelcontextprotocol.io/specification/latest/basic/authorization),
//       RFC 9728(보호 리소스 메타데이터), RFC 8414(권한 서버 메타데이터), RFC 7591(동적 클라이언트 등록),
//       RFC 7636(PKCE), RFC 8707(resource 지시자), RFC 8252 7.3(루프백 리디렉션은 포트 무시), RFC 9207(iss 응답 파라미터).
// 설계:
//  - 클라이언트 등록은 DCR만 엽니다. CIMD(클라이언트가 준 URL을 서버가 가져가는 방식)는 SSRF 위험이 있어 광고하지 않습니다.
//    claude.ai는 CIMD를 광고하지 않으면 DCR로 넘어갑니다.
//  - 토큰은 무작위 문자열이고, 저장소에는 SHA-256 해시만 둡니다. 액세스 1시간, 리프레시 30일, 리프레시는 쓸 때마다 교체합니다.
//  - 토큰은 이 서버의 /mcp에만 쓸 수 있습니다(audience 고정).
import { b64url, sha256, sha256hex, randomToken, safeEqual, escapeHtml, page, PAGE_HEADERS, allowAttempt } from './auth.js';

export const SCOPE = 'schedule';
const ACCESS_TTL = 3600;
const REFRESH_TTL = 30 * 86400;
const CODE_TTL = 600;
const CLIENT_TTL = 365 * 86400;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
  'access-control-max-age': '86400'
};

function validRedirect(u) {
  let url;
  try { url = new URL(u); } catch { return false; }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK.has(url.hostname);
}

/** 등록된 주소와 같은지. 루프백 주소는 포트만 달라도 같다고 봅니다(RFC 8252 7.3). */
function redirectMatches(registered, given) {
  if (registered === given) return true;
  try {
    const a = new URL(registered), b = new URL(given);
    return a.protocol === 'http:' && LOOPBACK.has(a.hostname) && a.hostname === b.hostname && a.protocol === b.protocol && a.pathname === b.pathname && a.search === b.search;
  } catch { return false; }
}

async function readBody(req, limit = 16384) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > limit) throw Object.assign(new Error('too large'), { status: 413 }); }
  const type = req.headers['content-type'] ?? '';
  if (/^application\/json/.test(type)) { try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('bad json'), { status: 400 }); } }
  return Object.fromEntries(new URLSearchParams(raw));
}

/**
 * @param {object} o
 * @param {string} o.base 공개 주소(https://…). issuer이자 리소스 주소의 기준입니다.
 * @param {ReturnType<import('./auth.js').createAuth>} o.auth
 * @param {ReturnType<import('./users.js').createUsers>} [o.users]
 * @param {ReturnType<import('./social.js').createSocialLogin>} [o.social]
 * @param {object} o.store
 * @param {(req:any)=>string} o.clientIp
 */
export function createOAuthServer({ base, auth, store, clientIp, users, social }) {
  /** 로그인한 사용자 아이디(탈퇴한 계정은 null) */
  const loggedUser = async req => { const uid = auth.userFromRequest(req); return uid && (!users || await users.get(uid)) ? uid : null; };
  const resource = `${base}/mcp`;
  const prmUrl = `${base}/.well-known/oauth-protected-resource/mcp`;
  const prm = { resource, authorization_servers: [base], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: '때마침' };
  const asMeta = {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    revocation_endpoint: `${base}/oauth/revoke`,
    scopes_supported: [SCOPE],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${base}/`
  };

  const json = (res, code, obj, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', pragma: 'no-cache', ...CORS, ...extra }); res.end(JSON.stringify(obj)); };
  const oauthError = (res, code, error, description, extra) => json(res, code, { error, error_description: description }, extra);
  const html = (res, code, title, inner) => { res.writeHead(code, PAGE_HEADERS); res.end(page(title, inner)); };
  const redirect = (res, to) => { res.writeHead(302, { location: to, 'cache-control': 'no-store' }); res.end(); };
  const withParams = (uri, params) => { const u = new URL(uri); for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v); return u.toString(); };

  const getClient = id => (typeof id === 'string' && /^[\w-]{10,64}$/.test(id) ? store.get(`client:${id}`) : null);

  /** 토큰 엔드포인트의 클라이언트 확인. 공개 클라이언트(none)는 client_id만, 비밀값을 받은 클라이언트는 비밀값까지. */
  async function authenticateClient(req, body) {
    let id = body.client_id, secret = body.client_secret;
    const basic = /^Basic\s+(.+)$/i.exec(req.headers.authorization ?? '');
    if (basic) {
      const [u, p] = Buffer.from(basic[1], 'base64').toString('utf8').split(':');
      id = decodeURIComponent(u ?? ''); secret = decodeURIComponent(p ?? '');
    }
    const client = await getClient(id);
    if (!client) return null;
    if (client.token_endpoint_auth_method !== 'none' && !(secret && safeEqual(sha256hex(secret), client.secretHash))) return null;
    return client;
  }

  async function issueTokens(grant) {
    const access = randomToken(), refresh = randomToken();
    const rec = { client_id: grant.client_id, scope: grant.scope, resource, uid: grant.uid };
    await store.set(`at:${sha256hex(access)}`, { ...rec, exp: Date.now() + ACCESS_TTL * 1000 }, ACCESS_TTL);
    await store.set(`rt:${sha256hex(refresh)}`, rec, REFRESH_TTL);
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope: grant.scope };
  }

  function authorizePage(res, { sealed, client, redirectUri, loggedIn, error, back }) {
    const host = new URL(redirectUri).host;
    const name = client.client_name ? escapeHtml(client.client_name) : '이름 없는 앱';
    html(res, error ? 401 : 200, '연결 허용', `
      <h1>${name}에 때마침을 연결할까요?</h1>
      <p class="muted">허용하면 이 앱이 내 때마침 일정을 보고, 일정 후보를 승인 카드로 올릴 수 있어요. 캘린더에 실제로 넣는 건 때마침 앱에서 내가 승인할 때만 일어나요.</p>
      <p class="small muted">돌아갈 주소: <strong>${escapeHtml(host)}</strong></p>
      ${error ? `<p class="auth-error" role="alert">${escapeHtml(error)}</p>` : ''}
      <form method="post" action="/oauth/authorize" class="auth-form">
        <input type="hidden" name="req" value="${escapeHtml(sealed)}">
        ${loggedIn || !auth.passwordLogin ? '' : '<label for="pw">운영자 비밀번호</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>'}
        ${loggedIn || auth.passwordLogin ? '<button type="submit" name="decision" value="allow" class="btn primary">허용</button>' : ''}
        <button type="submit" name="decision" value="deny" class="btn ghost" formnovalidate>거절</button>
      </form>
      ${!loggedIn && social?.enabled.length ? `<p class="muted">먼저 때마침에 로그인해 주세요. 로그인하면 이 화면으로 돌아와요.</p><div class="sso-list">${social.enabled.map(p => `<a class="btn sso sso-${p}" href="/auth/${p}?next=${encodeURIComponent(back ?? '/')}">${p === 'kakao' ? '카카오로 로그인' : 'Google로 로그인'}</a>`).join('')}</div>` : ''}`);
  }

  async function authorizeGet(req, res, url) {
    const q = Object.fromEntries(url.searchParams);
    const client = await getClient(q.client_id);
    // client_id나 redirect_uri가 틀리면 그 주소로 보내지 않고 여기서 멈춥니다(공개 리디렉터 방지).
    if (!client) return html(res, 400, '연결 오류', '<h1>등록되지 않은 앱이에요</h1><p class="muted">앱에서 연결을 처음부터 다시 시작해 주세요.</p>');
    const redirectUri = q.redirect_uri ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0] : null);
    if (!redirectUri || !client.redirect_uris.some(r => redirectMatches(r, redirectUri))) return html(res, 400, '연결 오류', '<h1>돌아갈 주소가 등록된 것과 달라요</h1><p class="muted">앱에서 연결을 처음부터 다시 시작해 주세요.</p>');
    const fail = (error, description) => redirect(res, withParams(redirectUri, { error, error_description: description, state: q.state, iss: base }));
    if (q.response_type !== 'code') return fail('unsupported_response_type', 'response_type=code만 지원합니다.');
    if (!q.code_challenge || q.code_challenge_method !== 'S256' || !/^[\w-]{43,128}$/.test(q.code_challenge)) return fail('invalid_request', 'PKCE(S256)가 필요합니다.');
    if (q.resource && q.resource !== resource) return fail('invalid_target', `이 서버의 리소스는 ${resource} 하나입니다.`);
    const asked = (q.scope ?? SCOPE).split(/\s+/).filter(Boolean);
    if (asked.some(s => s !== SCOPE)) return fail('invalid_scope', `지원하는 scope는 ${SCOPE} 하나입니다.`);
    const sealed = auth.seal({ client_id: client.client_id, redirect_uri: redirectUri, redirect_given: !!q.redirect_uri, state: q.state ?? null, code_challenge: q.code_challenge, scope: SCOPE }, CODE_TTL);
    authorizePage(res, { sealed, client, redirectUri, loggedIn: !!(await loggedUser(req)), back: url.pathname + url.search });
  }

  async function authorizePost(req, res) {
    const origin = req.headers.origin;
    if (origin && origin !== new URL(base).origin && origin !== 'null') return html(res, 403, '연결 오류', '<h1>허용되지 않은 요청이에요</h1>');
    const body = await readBody(req);
    const r = auth.unseal(body.req);
    if (!r) return html(res, 400, '연결 오류', '<h1>연결 요청이 만료됐어요</h1><p class="muted">앱에서 연결을 다시 시작해 주세요.</p>');
    const client = await getClient(r.client_id);
    if (!client) return html(res, 400, '연결 오류', '<h1>등록되지 않은 앱이에요</h1>');
    const back = params => redirect(res, withParams(r.redirect_uri, { ...params, state: r.state, iss: base }));
    if (body.decision !== 'allow') return back({ error: 'access_denied', error_description: '사용자가 거절했습니다.' });
    let cookie;
    let uid = await loggedUser(req);
    if (!uid) {
      if (!auth.passwordLogin) return authorizePage(res, { sealed: body.req, client, redirectUri: r.redirect_uri, loggedIn: false, error: '먼저 로그인해 주세요.' });
      if (!(await allowAttempt(store, clientIp(req), 'login', 10, 900))) return authorizePage(res, { sealed: body.req, client, redirectUri: r.redirect_uri, loggedIn: false, error: '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.' });
      if (!auth.checkPassword(body.password)) return authorizePage(res, { sealed: body.req, client, redirectUri: r.redirect_uri, loggedIn: false, error: '비밀번호가 맞지 않아요.' });
      uid = 'owner';
      if (users) await users.ensure('owner', 'password');
      cookie = auth.sessionCookie('owner');
    }
    const code = randomToken();
    await store.set(`code:${sha256hex(code)}`, { client_id: r.client_id, redirect_uri: r.redirect_uri, redirect_given: r.redirect_given, code_challenge: r.code_challenge, scope: r.scope, uid }, CODE_TTL);
    if (cookie) res.setHeader('set-cookie', cookie);
    back({ code });
  }

  async function token(req, res) {
    let body;
    try { body = await readBody(req); } catch (e) { return oauthError(res, e.status ?? 400, 'invalid_request', '요청 본문을 읽지 못했습니다.'); }
    const client = await authenticateClient(req, body);
    if (!client) return oauthError(res, 401, 'invalid_client', '클라이언트를 확인할 수 없습니다.', { 'www-authenticate': 'Basic realm="ttemachim"' });
    if (body.resource && body.resource !== resource) return oauthError(res, 400, 'invalid_target', `이 서버의 리소스는 ${resource} 하나입니다.`);

    if (body.grant_type === 'authorization_code') {
      if (typeof body.code !== 'string' || typeof body.code_verifier !== 'string') return oauthError(res, 400, 'invalid_request', 'code와 code_verifier가 필요합니다.');
      const grant = await store.take(`code:${sha256hex(body.code)}`);
      if (!grant || grant.client_id !== client.client_id) return oauthError(res, 400, 'invalid_grant', '코드가 없거나 만료됐습니다.');
      if (grant.redirect_given && !(typeof body.redirect_uri === 'string' && redirectMatches(grant.redirect_uri, body.redirect_uri))) return oauthError(res, 400, 'invalid_grant', 'redirect_uri가 다릅니다.');
      if (!/^[\w.~-]{43,128}$/.test(body.code_verifier) || !safeEqual(b64url(sha256(body.code_verifier)), grant.code_challenge)) return oauthError(res, 400, 'invalid_grant', 'PKCE 확인에 실패했습니다.');
      return json(res, 200, await issueTokens(grant));
    }
    if (body.grant_type === 'refresh_token') {
      if (typeof body.refresh_token !== 'string') return oauthError(res, 400, 'invalid_request', 'refresh_token이 필요합니다.');
      const rec = await store.take(`rt:${sha256hex(body.refresh_token)}`); // 꺼내면서 지움 = 교체
      if (!rec || rec.client_id !== client.client_id) return oauthError(res, 400, 'invalid_grant', '리프레시 토큰이 없거나 만료됐습니다.');
      return json(res, 200, await issueTokens(rec));
    }
    return oauthError(res, 400, 'unsupported_grant_type', 'authorization_code와 refresh_token만 지원합니다.');
  }

  async function register(req, res) {
    if (!(await allowAttempt(store, clientIp(req), 'register', 30, 3600))) return oauthError(res, 429, 'invalid_client_metadata', '등록 요청이 너무 많습니다.');
    let body;
    try { body = await readBody(req); } catch (e) { return oauthError(res, e.status ?? 400, 'invalid_client_metadata', 'JSON 본문이 필요합니다.'); }
    const uris = body.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(u => typeof u === 'string' && u.length <= 2000 && validRedirect(u))) return oauthError(res, 400, 'invalid_redirect_uri', 'redirect_uris는 https 주소나 내 컴퓨터(localhost) 주소여야 합니다.');
    const method = body.token_endpoint_auth_method ?? 'none';
    if (!asMeta.token_endpoint_auth_methods_supported.includes(method)) return oauthError(res, 400, 'invalid_client_metadata', '지원하지 않는 token_endpoint_auth_method입니다.');
    const grants = body.grant_types ?? ['authorization_code', 'refresh_token'];
    if (!Array.isArray(grants) || grants.some(g => !asMeta.grant_types_supported.includes(g))) return oauthError(res, 400, 'invalid_client_metadata', '지원하지 않는 grant_types입니다.');
    const client = {
      client_id: randomToken(18),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: typeof body.client_name === 'string' ? body.client_name.slice(0, 80) : undefined,
      redirect_uris: uris,
      grant_types: grants,
      response_types: ['code'],
      token_endpoint_auth_method: method,
      scope: SCOPE
    };
    let secret;
    if (method !== 'none') { secret = randomToken(); client.secretHash = sha256hex(secret); }
    await store.set(`client:${client.client_id}`, client, CLIENT_TTL);
    const { secretHash, ...pub } = client;
    json(res, 201, { ...pub, ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}) });
  }

  async function revoke(req, res) {
    let body;
    try { body = await readBody(req); } catch { return oauthError(res, 400, 'invalid_request', '본문을 읽지 못했습니다.'); }
    const client = await authenticateClient(req, body);
    if (!client) return oauthError(res, 401, 'invalid_client', '클라이언트를 확인할 수 없습니다.');
    if (typeof body.token === 'string') {
      const h = sha256hex(body.token);
      for (const k of [`at:${h}`, `rt:${h}`]) { const rec = await store.get(k); if (rec?.client_id === client.client_id) await store.del(k); }
    }
    json(res, 200, {});
  }

  return {
    resource,
    prmUrl,
    /** 이 모듈이 맡는 주소면 처리하고 true */
    async handle(req, res, url) {
      const p = url.pathname;
      const isOauth = p.startsWith('/.well-known/oauth-') || p.startsWith('/oauth/');
      if (!isOauth) return false;
      if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return true; }
      if (req.method === 'GET' && (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp')) { json(res, 200, prm, { 'cache-control': 'public, max-age=300' }); return true; }
      if (req.method === 'GET' && p === '/.well-known/oauth-authorization-server') { json(res, 200, asMeta, { 'cache-control': 'public, max-age=300' }); return true; }
      if (p === '/oauth/authorize' && req.method === 'GET') { await authorizeGet(req, res, url); return true; }
      if (p === '/oauth/authorize' && req.method === 'POST') { await authorizePost(req, res); return true; }
      if (p === '/oauth/token' && req.method === 'POST') { await token(req, res); return true; }
      if (p === '/oauth/register' && req.method === 'POST') { await register(req, res); return true; }
      if (p === '/oauth/revoke' && req.method === 'POST') { await revoke(req, res); return true; }
      json(res, 404, { error: 'not_found' });
      return true;
    },
    /** /mcp의 Bearer 토큰 확인. 맞으면 토큰 정보, 아니면 null. */
    async verifyAccessToken(tok) {
      if (typeof tok !== 'string' || tok.length < 20) return null;
      const rec = await store.get(`at:${sha256hex(tok)}`);
      if (!rec || rec.exp <= Date.now() || rec.resource !== resource || !rec.uid) return null;
      return rec;
    }
  };
}
