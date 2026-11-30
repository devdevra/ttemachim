import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { createApp } from '../server/app.js';
import { memoryStore, redisStore } from '../server/store.js';

const PW = 'machimi-pass-1234';
const SECRET = 'x'.repeat(40);

/** 주소를 먼저 정해야 issuer를 알 수 있어서, 서버를 먼저 띄우고 앱을 붙입니다. */
async function start(opts = {}) {
  let app;
  const srv = createServer((q, r) => app.handle(q, r));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  app = await createApp({ today: () => '2026-11-29', publicUrl: base, ownerPassword: PW, secret: SECRET, ...opts });
  return { app, base, close: () => new Promise(r => { srv.close(r); srv.closeAllConnections(); }) };
}
const form = obj => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(obj).toString() });
const hidden = (html, name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(html)?.[1]?.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
const b64url = b => b.toString('base64url');

/** MCP 클라이언트 쪽 OAuth 저장소(공식 SDK 인터페이스). 브라우저 단계는 테스트가 대신합니다. */
function makeProvider(redirectUrl = 'http://localhost:3118/callback') {
  const p = {
    authUrl: null, info: undefined, saved: undefined, verifier: undefined,
    get redirectUrl() { return redirectUrl; },
    get clientMetadata() { return { client_name: '테스트 클라이언트', redirect_uris: [redirectUrl], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }; },
    clientInformation: () => p.info,
    saveClientInformation: i => { p.info = i; },
    tokens: () => p.saved,
    saveTokens: t => { p.saved = t; },
    redirectToAuthorization: u => { p.authUrl = u; },
    saveCodeVerifier: v => { p.verifier = v; },
    codeVerifier: () => p.verifier
  };
  return p;
}

/** 사용자가 동의 화면에서 비밀번호를 넣고 허용을 누르는 단계. */
async function approveInBrowser(authUrl, password = PW) {
  const page = await fetch(authUrl);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /테스트 클라이언트에 때마침을 연결할까요/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  const r = await fetch(new URL('/oauth/authorize', authUrl), form({ req: hidden(html, 'req'), password, decision: 'allow' }));
  return r;
}

test('OAuth: 공식 MCP 클라이언트로 401, 발견, 등록, 동의, 토큰, 도구 호출, 교체까지', async () => {
  const s = await start();
  try {
    // 1) 토큰 없이 부르면 401과 보호 리소스 메타데이터 주소
    const raw = await fetch(`${s.base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
    assert.equal(raw.status, 401);
    assert.equal(raw.headers.get('www-authenticate'), `Bearer resource_metadata="${s.base}/.well-known/oauth-protected-resource/mcp", scope="schedule"`);
    const prm = await (await fetch(`${s.base}/.well-known/oauth-protected-resource/mcp`)).json();
    assert.equal(prm.resource, `${s.base}/mcp`);
    assert.deepEqual(prm.authorization_servers, [s.base]);
    const meta = await (await fetch(`${s.base}/.well-known/oauth-authorization-server`)).json();
    assert.equal(meta.issuer, s.base);
    assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
    assert.equal(meta.client_id_metadata_document_supported, undefined); // CIMD는 광고하지 않음

    // 2) 공식 SDK가 알아서 발견·등록하고 동의 화면 주소를 넘겨준다
    const provider = makeProvider();
    const t1 = new StreamableHTTPClientTransport(new URL(`${s.base}/mcp`), { authProvider: provider });
    await assert.rejects(new Client({ name: 't', version: '1' }).connect(t1), UnauthorizedError);
    assert.ok(provider.info?.client_id, 'DCR로 client_id를 받았다');
    const authUrl = new URL(provider.authUrl);
    assert.equal(authUrl.origin + authUrl.pathname, `${s.base}/oauth/authorize`);
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authUrl.searchParams.get('resource'), `${s.base}/mcp`);

    // 3) 동의 -> 루프백 주소로 code, state, iss
    const r = await approveInBrowser(authUrl);
    assert.equal(r.status, 302);
    const cb = new URL(r.headers.get('location'));
    assert.equal(cb.origin + cb.pathname, 'http://localhost:3118/callback');
    assert.equal(cb.searchParams.get('iss'), s.base);
    assert.equal(cb.searchParams.get('state'), authUrl.searchParams.get('state'));
    await t1.finishAuth(cb.searchParams.get('code'));
    assert.ok(provider.saved?.access_token && provider.saved?.refresh_token);

    // 4) 토큰으로 도구 호출. 제안은 승인 대기로만 간다
    const c = new Client({ name: 't', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${s.base}/mcp`), { authProvider: provider }));
    assert.equal((await c.callTool({ name: 'today', arguments: {} })).structuredContent.day, '정미');
    const pr = await c.callTool({ name: 'propose_event', arguments: { title: '미팅', durationMinutes: 30, options: [{ start: '2026-12-01T14:00:00+09:00', reason: '빈 시간' }] } });
    assert.equal(pr.structuredContent.status, 'pending');
    // 비밀번호로 허락했으므로 운영자 계정의 승인 대기에 들어간다
    const owner = await s.app.stateFor('owner');
    assert.equal(owner.events.length, 0);
    assert.equal(owner.pending.length, 1);
    await c.close();

    // 5) 같은 코드 재사용은 거절
    const tokenUrl = `${s.base}/oauth/token`;
    const reuse = await fetch(tokenUrl, form({ grant_type: 'authorization_code', code: cb.searchParams.get('code'), code_verifier: provider.verifier, client_id: provider.info.client_id, redirect_uri: 'http://localhost:3118/callback' }));
    assert.equal(reuse.status, 400);
    assert.equal((await reuse.json()).error, 'invalid_grant');

    // 6) 리프레시 토큰은 쓰면 바뀌고, 옛것은 invalid_grant
    const old = provider.saved.refresh_token;
    const ref = await (await fetch(tokenUrl, form({ grant_type: 'refresh_token', refresh_token: old, client_id: provider.info.client_id }))).json();
    assert.ok(ref.access_token && ref.refresh_token && ref.refresh_token !== old);
    const again = await fetch(tokenUrl, form({ grant_type: 'refresh_token', refresh_token: old, client_id: provider.info.client_id }));
    assert.equal((await again.json()).error, 'invalid_grant');

    // 7) 틀린 토큰은 invalid_token이 붙은 401
    const bad = await fetch(`${s.base}/mcp`, { method: 'POST', headers: { authorization: 'Bearer not-a-real-token-123456', 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
    assert.equal(bad.status, 401);
    assert.match(bad.headers.get('www-authenticate'), /error="invalid_token"/);

    // 8) 폐기하면 그 토큰으로 못 들어온다
    await fetch(`${s.base}/oauth/revoke`, form({ token: ref.access_token, client_id: provider.info.client_id }));
    const revoked = await fetch(`${s.base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${ref.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
    assert.equal(revoked.status, 401);
  } finally { await s.close(); }
});

test('OAuth: 동의 화면 방어 (틀린 비밀번호, 등록 안 된 주소, PKCE 누락, 거절)', async () => {
  const s = await start();
  try {
    const reg = await (await fetch(`${s.base}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: '<script>x</script>', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }) })).json();
    assert.ok(reg.client_id);
    assert.equal(reg.token_endpoint_auth_method, 'none');
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const q = p => `${s.base}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'st1', ...p })}`;

    // 등록 안 된 redirect_uri로는 보내지 않고 오류 화면
    const evil = await fetch(q({ redirect_uri: 'https://evil.example/cb' }), { redirect: 'manual' });
    assert.equal(evil.status, 400);
    // PKCE 없으면 등록된 주소로 오류를 돌려준다
    const nopkce = await fetch(q({ code_challenge: '' }), { redirect: 'manual' });
    assert.equal(nopkce.status, 302);
    assert.equal(new URL(nopkce.headers.get('location')).searchParams.get('error'), 'invalid_request');
    // 다른 resource는 거절
    const wrongRes = await fetch(q({ resource: 'https://other.example/mcp' }), { redirect: 'manual' });
    assert.equal(new URL(wrongRes.headers.get('location')).searchParams.get('error'), 'invalid_target');

    const page = await (await fetch(q({}))).text();
    assert.ok(!page.includes('<script>x</script>'), '앱 이름은 이스케이프된다');
    const sealed = hidden(page, 'req');
    const wrong = await fetch(`${s.base}/oauth/authorize`, form({ req: sealed, password: 'nope', decision: 'allow' }));
    assert.equal(wrong.status, 401);
    // 숨긴 요청을 바꾸면 거절
    const tampered = await fetch(`${s.base}/oauth/authorize`, form({ req: sealed.replace(/^./, c => (c === 'a' ? 'b' : 'a')), password: PW, decision: 'allow' }));
    assert.equal(tampered.status, 400);
    // 다른 사이트에서 보낸 폼은 거절
    const cross = await fetch(`${s.base}/oauth/authorize`, { ...form({ req: sealed, password: PW, decision: 'allow' }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' } });
    assert.equal(cross.status, 403);
    const deny = await fetch(`${s.base}/oauth/authorize`, form({ req: sealed, decision: 'deny' }));
    assert.equal(new URL(deny.headers.get('location')).searchParams.get('error'), 'access_denied');

    // 정상 허용 후 PKCE가 틀리면 토큰을 주지 않는다
    const ok = await fetch(`${s.base}/oauth/authorize`, form({ req: sealed, password: PW, decision: 'allow' }));
    const code = new URL(ok.headers.get('location')).searchParams.get('code');
    const badPkce = await fetch(`${s.base}/oauth/token`, form({ grant_type: 'authorization_code', code, code_verifier: b64url(randomBytes(32)), client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }));
    assert.equal((await badPkce.json()).error, 'invalid_grant');

    // http 외부 주소는 등록 불가
    const badReg = await fetch(`${s.base}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) });
    assert.equal(badReg.status, 400);
  } finally { await s.close(); }
});

test('OAuth: 비밀값 클라이언트(client_secret_basic)와 루프백 포트 무시', async () => {
  const s = await start();
  try {
    const reg = await (await fetch(`${s.base}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://127.0.0.1/cb'], token_endpoint_auth_method: 'client_secret_basic' }) })).json();
    assert.ok(reg.client_secret);
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const page = await (await fetch(`${s.base}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'http://127.0.0.1:53111/cb', code_challenge: challenge, code_challenge_method: 'S256' })}`)).text();
    const ok = await fetch(`${s.base}/oauth/authorize`, form({ req: hidden(page, 'req'), password: PW, decision: 'allow' }));
    const loc = new URL(ok.headers.get('location'));
    assert.equal(loc.port, '53111');
    const body = { grant_type: 'authorization_code', code: loc.searchParams.get('code'), code_verifier: verifier, redirect_uri: 'http://127.0.0.1:53111/cb' };
    const noSecret = await fetch(`${s.base}/oauth/token`, form({ ...body, client_id: reg.client_id }));
    assert.equal(noSecret.status, 401);
    const basic = Buffer.from(`${reg.client_id}:${reg.client_secret}`).toString('base64');
    const t = await fetch(`${s.base}/oauth/token`, { ...form(body), headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${basic}` } });
    // 위에서 코드를 한 번 꺼냈으므로(클라이언트 확인 전에는 꺼내지 않음) 여기서 성공해야 한다
    assert.equal(t.status, 200);
    assert.equal((await t.json()).token_type, 'Bearer');
  } finally { await s.close(); }
});

test('앱 로그인: API는 401, 비밀번호로 들어가면 세션 쿠키, 시도 제한', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(`${s.base}/api/state`)).status, 401);
    const home = await fetch(`${s.base}/`, { redirect: 'manual' });
    assert.equal(home.headers.get('location'), '/login');
    assert.equal((await fetch(`${s.base}/login`)).status, 200);
    const bad = await fetch(`${s.base}/login`, form({ password: 'x', next: '/' }));
    assert.equal(bad.status, 401);
    const offsite = await fetch(`${s.base}/login`, form({ password: PW, next: '//evil.example' }));
    assert.equal(offsite.headers.get('location'), '/');
    const cookie = offsite.headers.get('set-cookie').split(';')[0];
    assert.match(offsite.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
    const st = await fetch(`${s.base}/api/state`, { headers: { cookie } });
    assert.equal(st.status, 200);
    assert.equal((await st.json()).login, true);
    assert.equal((await fetch(`${s.base}/api/state`, { headers: { cookie: 'tm_session=9999999999999.forged' } })).status, 401);
    // 같은 IP에서 10번 넘게 틀리면 잠금(맞는 비밀번호도 15분 막힘)
    for (let i = 0; i < 9; i++) await fetch(`${s.base}/login`, form({ password: 'x' }));
    const locked = await fetch(`${s.base}/login`, form({ password: PW }));
    assert.equal(locked.status, 429);
  } finally { await s.close(); }
});

test('배포 저장소: Redis 명령 형식, 일정이 요청 사이에 이어진다', async () => {
  // Upstash REST를 흉내 내는 가짜 서버(명령 배열 -> {result})
  const data = new Map(); const seen = [];
  const fake = async (url, init) => {
    assert.equal(init.headers.authorization, 'Bearer rt');
    const [cmd, k, v, ...rest] = JSON.parse(init.body); seen.push(cmd);
    const result = { GET: () => data.get(k) ?? null, SET: () => (data.set(k, v), 'OK'), DEL: () => (data.delete(k), 1), GETDEL: () => { const x = data.get(k) ?? null; data.delete(k); return x; }, INCR: () => { const n = Number(data.get(k) ?? 0) + 1; data.set(k, String(n)); return n; }, EXPIRE: () => 1 }[cmd]();
    return new Response(JSON.stringify({ result }), { status: 200 });
  };
  const store = redisStore({ url: 'https://redis.example', token: 'rt', fetch: fake });
  await assert.rejects(createApp({ store }), /OWNER_PASSWORD/);
  const fakeProvider = cfg => ({ id: cfg.kind, model: cfg.model ?? 'demo', complete: async () => ({ text: '네', toolCalls: [], stop: 'end' }) });
  const s = await start({ store, providerFactory: fakeProvider });
  try {
    const login = await fetch(`${s.base}/login`, form({ password: PW }));
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const call = (path, body) => fetch(`${s.base}${path}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) });
    const chat = await (await call('/api/chat', { text: '안녕' })).json();
    assert.equal(chat.reply, '네');
    // 사람별 열쇠에 나뉘어 저장된다
    assert.ok(data.has('tm:user:owner'));
    assert.deepEqual(JSON.parse(data.get('tm:user:owner:schedule')), { events: [], proposals: [] });
    assert.equal(JSON.parse(data.get('tm:user:owner:history')).length, 2);
    // 다른 인스턴스(새 앱)가 같은 저장소에서 대화 기록을 이어받는다
    const s2 = await start({ store, providerFactory: fakeProvider });
    try {
      const st = await (await fetch(`${s2.base}/api/state`, { headers: { cookie } })).json();
      assert.equal(st.provider.kind, 'demo');
    } finally { await s2.close(); }
    assert.ok(seen.includes('INCR') && seen.includes('SET') && seen.includes('GET'));
  } finally { await s.close(); }
});

test('메모리 저장소: 만료와 한 번 꺼내기', async () => {
  const m = memoryStore();
  await m.set('a', { x: 1 }, 1);
  assert.deepEqual(await m.take('a'), { x: 1 });
  assert.equal(await m.take('a'), null);
  await m.set('b', 1, 0.001);
  await new Promise(r => setTimeout(r, 5));
  assert.equal(await m.get('b'), null);
});
