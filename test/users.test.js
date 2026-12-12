// 여러 사용자: 소셜 로그인, 사람별 저장 공간 격리, MCP 토큰 주인, 탈퇴, 하루 AI 한도, 예전 데이터 옮기기.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../server/app.js';
import { memoryStore } from '../server/store.js';

const SECRET = 'y'.repeat(40);
const GOOGLE = { clientId: 'g-client.apps.googleusercontent.com', clientSecret: 'g-secret' };
const KAKAO = { clientId: 'kakao-rest-key', clientSecret: 'k-secret', adminKey: 'k-admin' };
const jwt = claims => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

/** 구글·카카오 서버 흉내. 다음 로그인에 돌려줄 사람을 who로 정합니다. */
function fakeIdp() {
  const f = {
    who: { google: 'g-1', kakao: 1001 }, nonce: null, calls: [], tamper: null, native: {},
    fetch: async (url, init = {}) => {
      const u = String(url); f.calls.push({ url: u, init });
      const body = init.body ? new URLSearchParams(init.body) : null;
      if (u === 'https://oauth2.googleapis.com/token') {
        assert.equal(body.get('client_secret'), GOOGLE.clientSecret);
        assert.ok(body.get('code_verifier'), 'PKCE verifier를 보내야 함');
        const claims = { iss: 'https://accounts.google.com', aud: GOOGLE.clientId, sub: f.who.google, name: '구글 사용자', exp: Math.floor(Date.now() / 1000) + 600, nonce: f.nonce, ...f.tamper };
        return Response.json({ access_token: 'g-at', id_token: jwt(claims) });
      }
      if (u === 'https://kauth.kakao.com/oauth/token') {
        assert.equal(body.get('client_secret'), KAKAO.clientSecret);
        return Response.json({ access_token: 'k-at' });
      }
      // 앱(카카오 SDK)이 받은 토큰: native[토큰] = { id, app_id }
      const nat = f.native[String(init.headers?.authorization ?? '').replace(/^Bearer /, '')];
      if (u === 'https://kapi.kakao.com/v1/user/access_token_info') return nat ? Response.json({ id: nat.id, expires_in: 3600, app_id: nat.app_id }) : Response.json({ code: -401 }, { status: 401 });
      if (u === 'https://kapi.kakao.com/v2/user/me' && nat) return Response.json({ id: nat.meId ?? nat.id, kakao_account: { profile: { nickname: '카톡 사용자' } } });
      if (u === 'https://kapi.kakao.com/v2/user/me') {
        assert.equal(init.headers.authorization, 'Bearer k-at');
        return Response.json({ id: f.who.kakao, kakao_account: { profile: { nickname: '카카오 사용자' } } });
      }
      if (u === 'https://kapi.kakao.com/v1/user/unlink') return Response.json({ id: Number(body.get('target_id')) });
      throw new Error(`예상 못 한 호출 ${u}`);
    }
  };
  return f;
}

async function start(opts = {}) {
  let app;
  const srv = createServer((q, r) => app.handle(q, r));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const idp = fakeIdp();
  app = await createApp({ today: () => '2026-11-29', publicUrl: base, secret: SECRET, social: { google: GOOGLE, kakao: KAKAO }, fetch: idp.fetch, ...opts });
  return { app, base, idp, close: () => new Promise(r => { srv.close(r); srv.closeAllConnections(); }) };
}
const cookieOf = (res, name) => res.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith(`${name}=`));

/** 브라우저가 소셜 로그인을 끝까지 하는 흐름. 세션 쿠키를 돌려줍니다. */
async function socialLogin(s, provider, next = '/') {
  const go = await fetch(`${s.base}/auth/${provider}?next=${encodeURIComponent(next)}`, { redirect: 'manual' });
  assert.equal(go.status, 302);
  const to = new URL(go.headers.get('location'));
  const sso = cookieOf(go, 'tm_sso');
  s.idp.nonce = to.searchParams.get('nonce');
  const back = await fetch(`${s.base}/auth/${provider}/callback?code=abc&state=${to.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: sso } });
  return { res: back, to, cookie: cookieOf(back, 'tm_session') };
}
const api = (s, cookie) => ({
  get: async p => { const r = await fetch(s.base + p, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; },
  post: async (p, body) => { const r = await fetch(s.base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), res: r }; }
});

test('소셜 로그인: 구글은 공식 주소·PKCE·nonce, 카카오는 사용자 정보 id로 들어온다', async () => {
  const s = await start();
  try {
    const page = await (await fetch(`${s.base}/login`)).text();
    assert.match(page, /Google로 로그인/);
    assert.match(page, /카카오 로그인/);
    assert.match(page, /class="sso-logo"/); // 공식 로고가 들어간 버튼
    assert.doesNotMatch(page, /비밀번호/); // 운영자 비밀번호가 없으면 비밀번호 칸도 없다

    const g = await socialLogin(s, 'google', '/#today');
    assert.equal(g.to.origin + g.to.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(g.to.searchParams.get('scope'), 'openid profile');
    assert.equal(g.to.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(g.to.searchParams.get('redirect_uri'), `${s.base}/auth/google/callback`);
    assert.equal(g.res.status, 302);
    assert.equal(g.res.headers.get('location'), '/#today');
    assert.ok(g.cookie);
    const st = await api(s, g.cookie).get('/api/state');
    assert.equal(st.status, 200);
    assert.deepEqual(st.body.account, { name: '구글 사용자', provider: 'google', canDelete: true });

    const k = await socialLogin(s, 'kakao');
    assert.equal(k.to.origin + k.to.pathname, 'https://kauth.kakao.com/oauth/authorize');
    assert.equal(k.to.searchParams.get('client_id'), KAKAO.clientId);
    assert.equal((await api(s, k.cookie).get('/api/state')).body.account.name, '카카오 사용자');

    // 같은 구글 계정으로 다시 들어오면 같은 사람
    const g2 = await socialLogin(s, 'google');
    assert.equal(g2.cookie.split('.')[0], g.cookie.split('.')[0]);
    // 이메일이나 원래 고유 번호(구글)는 저장하지 않는다
    const uid = g.cookie.slice('tm_session='.length).split('.')[0];
    const rec = await s.app.users.get(uid);
    assert.equal(rec.sub, undefined);
    assert.equal(JSON.stringify(rec).includes('g-1'), false);
  } finally { await s.close(); }
});

test('소셜 로그인 방어: 쿠키 없는 콜백, state 재사용, nonce·aud 위조는 거절', async () => {
  const s = await start();
  try {
    const go = await fetch(`${s.base}/auth/google`, { redirect: 'manual' });
    const to = new URL(go.headers.get('location'));
    const state = to.searchParams.get('state');
    s.idp.nonce = to.searchParams.get('nonce');
    // 다른 브라우저(쿠키 없음)에서 콜백 = 로그인 위조 시도
    const noCookie = await fetch(`${s.base}/auth/google/callback?code=abc&state=${state}`, { redirect: 'manual' });
    assert.equal(noCookie.status, 400);
    // 위에서 state를 한 번 꺼냈으므로 쿠키가 있어도 재사용 불가
    const reuse = await fetch(`${s.base}/auth/google/callback?code=abc&state=${state}`, { redirect: 'manual', headers: { cookie: cookieOf(go, 'tm_sso') } });
    assert.equal(reuse.status, 400);
    assert.equal(cookieOf(reuse, 'tm_session'), undefined);

    s.idp.tamper = { nonce: 'other' };
    assert.equal((await socialLogin(s, 'google')).res.status, 400);
    s.idp.tamper = { aud: 'someone-else' };
    assert.equal((await socialLogin(s, 'google')).res.status, 400);
    s.idp.tamper = { exp: 1 };
    assert.equal((await socialLogin(s, 'google')).res.status, 400);
    // 바깥 주소로 돌려보내기(next) 시도는 첫 화면으로
    s.idp.tamper = null;
    assert.equal((await socialLogin(s, 'google', '//evil.example')).res.headers.get('location'), '/');
  } finally { await s.close(); }
});

test('격리: 두 사람의 일정·확인 카드는 서로 보이지도 바뀌지도 않는다', async () => {
  const s = await start();
  try {
    const a = api(s, (await socialLogin(s, 'google')).cookie);
    const b = api(s, (await socialLogin(s, 'kakao')).cookie);
    const chat = await a.post('/api/chat', { text: '2027년 1월 5일 오후 3시 김대표 미팅 추가' });
    assert.equal(chat.status, 200);
    assert.equal(chat.body.mode, 'basic');
    const card = chat.body.blocks.find(x => x.type === 'confirm');
    assert.equal(card.items[0].title, '김대표 미팅');
    // B가 A의 카드 아이디로 눌러도 B에게는 없는 카드
    assert.equal((await b.post('/api/chat/confirm', { id: card.id })).status, 410);
    assert.equal((await a.post('/api/chat/confirm', { id: card.id })).status, 200);
    const found = who => who.get(`/api/events/search?q=${encodeURIComponent('김대표')}`).then(r => r.body.events.length);
    assert.equal(await found(a), 1);
    assert.equal(await found(b), 0);
    // 같은 카드는 두 번 실행되지 않는다
    assert.equal((await a.post('/api/chat/confirm', { id: card.id })).status, 410);
    assert.equal(await found(a), 1);
  } finally { await s.close(); }
});

test('MCP: 토큰은 허락한 사람의 일정만 연다', async () => {
  const s = await start({ billing: { fake: true } });
  try {
    const aCookie = (await socialLogin(s, 'google')).cookie;
    const b = api(s, (await socialLogin(s, 'kakao')).cookie);
    // A가 로그인한 채로 MCP 앱 연결을 허락
    const reg = await (await fetch(`${s.base}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: '테스트 앱', redirect_uris: ['http://localhost:9/cb'], token_endpoint_auth_method: 'none' }) })).json();
    const verifier = 'v'.repeat(50);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authUrl = `${s.base}/oauth/authorize?response_type=code&client_id=${reg.client_id}&redirect_uri=${encodeURIComponent('http://localhost:9/cb')}&code_challenge=${challenge}&code_challenge_method=S256&state=st`;
    // 로그인 안 한 브라우저에는 소셜 로그인 버튼이 보이고, 로그인 후 이 화면으로 돌아오게 되어 있다
    const anon = await (await fetch(authUrl)).text();
    assert.match(anon, /Google로 로그인/);
    assert.match(anon, /next=%2Foauth%2Fauthorize%3F/);
    const html = await (await fetch(authUrl, { headers: { cookie: aCookie } })).text();
    assert.doesNotMatch(html, /name="password"/);
    const sealed = /name="req" value="([^"]*)"/.exec(html)[1].replace(/&amp;/g, '&');
    const allow = await fetch(`${s.base}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { cookie: aCookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ req: sealed, decision: 'allow' }).toString() });
    const code = new URL(allow.headers.get('location')).searchParams.get('code');
    const tok = await (await fetch(`${s.base}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: 'http://localhost:9/cb' }).toString() })).json();
    assert.ok(tok.access_token);

    const c = new Client({ name: 't', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${s.base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${tok.access_token}` } } }));
    // 무료 계정: 연결과 도구 목록은 되지만 도구를 부르면 유료 안내
    assert.ok((await c.listTools()).tools.length > 0);
    const blocked = await c.callTool({ name: 'propose_event', arguments: { title: 'A의 미팅', durationMinutes: 30, options: [{ start: '2026-12-01T14:00:00+09:00', reason: '빈 시간' }] } });
    assert.equal(blocked.isError, true);
    assert.match(blocked.content[0].text, /유료 플랜/);
    assert.equal((await api(s, aCookie).get('/api/state')).body.pending.length, 0);
    // 가짜 결제로 구독하면 바로 열린다
    const sub = await api(s, aCookie).post('/api/billing/fake-buy', { period: 'month' });
    assert.equal(sub.status, 200);
    assert.equal(sub.body.status, 'active');
    await c.callTool({ name: 'propose_event', arguments: { title: 'A의 미팅', durationMinutes: 30, options: [{ start: '2026-12-01T14:00:00+09:00', reason: '빈 시간' }] } });
    await c.close();
    assert.equal((await api(s, aCookie).get('/api/state')).body.pending[0].title, 'A의 미팅');
    assert.equal((await b.get('/api/state')).body.pending.length, 0);

    // A가 탈퇴하면 그 토큰도 더는 통하지 않는다
    assert.equal((await api(s, aCookie).post('/api/account/delete', { confirm: true })).status, 200);
    const after = await fetch(`${s.base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    assert.equal(after.status, 401);
  } finally { await s.close(); }
});

test('탈퇴: 확인을 받고, 모든 데이터와 로그인 연결을 지우고, 카카오 연결도 끊는다', async () => {
  const s = await start();
  try {
    const k = await socialLogin(s, 'kakao');
    const a = api(s, k.cookie);
    await a.post('/api/chat', { text: '다음 주에 김 대표님이랑 미팅 잡아 줘' });
    assert.equal((await a.post('/api/account/delete', {})).status, 400); // 확인 없이 안 됨
    const del = await a.post('/api/account/delete', { confirm: true });
    assert.equal(del.status, 200);
    assert.match(del.res.headers.get('set-cookie'), /tm_session=;.*Max-Age=0/);
    const unlink = s.idp.calls.find(c => c.url === 'https://kapi.kakao.com/v1/user/unlink');
    assert.equal(unlink.init.headers.authorization, `KakaoAK ${KAKAO.adminKey}`);
    assert.equal(new URLSearchParams(unlink.init.body).get('target_id'), '1001');
    // 남은 세션은 401, 다시 로그인하면 새 사람(빈 일정)
    assert.equal((await a.get('/api/state')).status, 401);
    const again = api(s, (await socialLogin(s, 'kakao')).cookie);
    assert.equal((await again.get('/api/state')).body.pending.length, 0);
  } finally { await s.close(); }
});

test('무료는 기본 마침이(모델 0번), 유료는 똑똑한 마침이, 한도를 넘으면 기본 마침이로 이어서', async () => {
  let calls = 0;
  const fake = cfg => ({ id: cfg.kind, model: 'm', complete: async () => { calls += 1; return { text: '네', toolCalls: [], stop: 'end' }; } });
  const s = await start({ ai: { kind: 'claude' }, providerFactory: fake, aiLimits: { free: 10, paid: 2 }, billing: { fake: true }, cronSecret: 'cron-1' });
  try {
    const a = api(s, (await socialLogin(s, 'google')).cookie);
    const b = api(s, (await socialLogin(s, 'kakao')).cookie);
    assert.equal((await a.get('/api/billing')).body.mode, 'fake');
    for (const text of ['오늘 일정', '다음 주에 김 대표님이랑 미팅 잡아 줘', '안녕', '사주 봐줘']) {
      const r = await a.post('/api/chat', { text });
      assert.equal(r.status, 200);
      assert.equal(r.body.mode, 'basic');
    }
    assert.equal(calls, 0, '무료는 모델을 부르지 않는다');
    assert.equal((await a.post('/api/billing/play/verify', { purchaseToken: '', productId: 'ttemachim_month' })).status, 400);
    assert.equal((await a.post('/api/billing/fake-buy', { period: 'month' })).body.paid, true);
    assert.equal((await a.post('/api/chat', { text: '1' })).body.mode, 'smart');
    assert.equal((await a.post('/api/chat', { text: '2' })).body.mode, 'smart');
    const over = await a.post('/api/chat', { text: '오늘 일정' });
    assert.equal(over.status, 200);
    assert.equal(over.body.mode, 'basic');
    assert.match(over.body.reply, /똑똑한 마침이와 2번/);
    assert.equal(calls, 2);
    // 다른 사람(무료)은 따로
    assert.equal((await b.post('/api/chat', { text: '1' })).body.mode, 'basic');
    // 토스 시절 주소는 없다
    assert.equal((await a.post('/api/billing/start', { period: 'month' })).status, 404);
    assert.equal((await fetch(`${s.base}/api/cron/billing`)).status, 401);
    const cron = await fetch(`${s.base}/api/cron/billing`, { headers: { authorization: 'Bearer cron-1' } });
    assert.deepEqual(await cron.json(), { checked: 0, ended: 0, failed: 0, referrals: { checked: 0, granted: 0 } });
    // 플레이 알림은 비밀값이 없으면 받지 않는다
    assert.equal((await fetch(`${s.base}/api/billing/play/rtdn`, { method: 'POST', body: '{}' })).status, 401);
  } finally { await s.close(); }
});

test('개인 MCP 주소: 유료만 만들고, 주소만으로 연결, 다시 만들면 예전 주소 막힘, 무료가 되면 403, 끄면 404', async () => {
  const store = memoryStore();
  const planKeys = new Set();
  const set0 = store.set;
  store.set = async (k, v, ttl) => { if (/:plan$/.test(k)) planKeys.add(k); return set0(k, v, ttl); };
  const s = await start({ billing: { fake: true }, store });
  try {
    const aCookie = (await socialLogin(s, 'google')).cookie;
    const a = api(s, aCookie);
    const b = api(s, (await socialLogin(s, 'kakao')).cookie);
    assert.equal((await a.get('/api/mcp-key')).body.url, null);
    assert.equal((await a.post('/api/mcp-key', { consent: true })).status, 403); // 무료는 못 만듦
    await a.post('/api/billing/fake-buy', { period: 'month' });
    assert.equal((await a.post('/api/mcp-key', {})).status, 400); // 동의 없이는 안 됨
    const made = (await a.post('/api/mcp-key', { consent: true })).body;
    assert.match(made.url, /\/mcp\/k\/[A-Za-z0-9_-]{43}$/);
    assert.equal((await a.get('/api/mcp-key')).body.url, made.url); // 다시 열어도 같은 주소

    // 로그인·OAuth 없이 주소만으로 연결해 A의 일정에 후보를 올린다
    const c = new Client({ name: 't', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(made.url)));
    assert.ok((await c.listTools()).tools.some(t => t.name === 'list_events'));
    const r = await c.callTool({ name: 'propose_event', arguments: { title: '주소로 올린 미팅', durationMinutes: 30, options: [{ start: '2026-12-01T14:00:00+09:00', reason: '빈 시간' }] } });
    assert.notEqual(r.isError, true);
    await c.close();
    assert.equal((await a.get('/api/state')).body.pending[0].title, '주소로 올린 미팅');
    assert.equal((await b.get('/api/state')).body.pending.length, 0);
    assert.ok((await a.get('/api/mcp-key')).body.lastUsedAt);

    // 헤더 방식(Bearer tmk_)도 같은 열쇠
    const token = made.url.split('/').pop();
    const rpc = (url, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    assert.equal((await rpc(`${s.base}/mcp`, { authorization: `Bearer tmk_${token}` })).status, 200);
    assert.equal((await rpc(`${s.base}/mcp`, { authorization: 'Bearer tmk_wrong' })).status, 401);
    assert.equal((await rpc(`${s.base}/mcp/k/${'x'.repeat(43)}`)).status, 404);

    // 다시 만들면 예전 주소는 바로 막힌다
    const again = (await a.post('/api/mcp-key/reset', {})).body;
    assert.notEqual(again.url, made.url);
    assert.equal((await rpc(made.url)).status, 404);
    assert.equal((await rpc(again.url)).status, 200);

    // 유료가 끝나면 연결 자체를 막고(403), 열쇠는 남는다
    for (const k of planKeys) await store.set(k, { status: 'free' });
    const blocked = await rpc(again.url);
    assert.equal(blocked.status, 403);
    assert.match((await blocked.json()).error.message, /유료 플랜이 끝나/);
    assert.equal((await a.get('/api/mcp-key')).body.url, again.url);

    // 끄면 404
    await a.post('/api/mcp-key/delete', {});
    assert.equal((await rpc(again.url)).status, 404);
    assert.equal((await a.get('/api/mcp-key')).body.url, null);
  } finally { await s.close(); }
});

test('예전 배포 데이터(state 문서)는 운영자 계정으로 복사되고 원본은 남는다(되돌리기 대비)', async () => {
  const store = memoryStore();
  store.persistent = true;
  await store.set('state', { schedule: { events: [{ id: 'e1', title: '예전 일정', start: '2026-12-01T05:00:00.000Z', end: '2026-12-01T06:00:00.000Z' }], proposals: [] }, history: [] });
  const s = await start({ store, ownerPassword: 'owner-pass-1234' });
  try {
    assert.ok(await store.get('state'));
    const ctx = await s.app.openUser('owner');
    assert.equal(ctx.schedule.snapshot().events[0].title, '예전 일정');
    // 소셜 로그인이 켜져 있으면 로그인 화면에 운영자 로그인이 보이지 않고, /login?owner=1 에서만 열린다
    const plain = await (await fetch(`${s.base}/login`)).text();
    assert.doesNotMatch(plain, /운영자/);
    assert.match(await (await fetch(`${s.base}/login?owner=1`)).text(), /운영자 비밀번호/);
    // 운영자가 탈퇴한 뒤 서버가 다시 떠도 예전 데이터를 또 복사하지 않는다
    await s.app.users.remove('owner');
    const again = await start({ store, ownerPassword: 'owner-pass-1234' });
    try { assert.equal(await again.app.users.get('owner'), null); } finally { await again.close(); }
  } finally { await s.close(); }
});

// 안드로이드 앱(Capacitor): 브라우저에서 로그인 → 한 번용 코드로 앱 복귀 → verifier로 열쇠 교환 → Bearer로 API
test('앱 로그인: 브라우저 로그인 끝에 쿠키 대신 앱 주소, 코드+verifier로 열쇠, 교차 출처는 앱 주소만', async () => {
  const s = await start({ ownerPassword: 'owner-pass-1234' });
  try {
    const verifier = 'v'.repeat(50);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    // 잘못된 challenge는 거절
    assert.equal((await fetch(`${s.base}/auth/kakao?app=short`, { redirect: 'manual' })).status, 400);
    const go = await fetch(`${s.base}/auth/kakao?app=${challenge}`, { redirect: 'manual' });
    const to = new URL(go.headers.get('location'));
    const back = await fetch(`${s.base}/auth/kakao/callback?code=abc&state=${to.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: cookieOf(go, 'tm_sso') } });
    assert.equal(back.status, 302);
    assert.equal(cookieOf(back, 'tm_session'), undefined, '앱 로그인은 브라우저에 세션 쿠키를 남기지 않음');
    const appUrl = back.headers.get('location');
    assert.match(appUrl, /^ttemachim:\/\/auth\?code=/, '앱으로 돌아가는 주소');
    assert.match(await back.text(), /앱으로 돌아가기/);
    const code = new URL(appUrl).searchParams.get('code');
    const post = (p, b, h = {}) => fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1', origin: 'https://localhost', ...h }, body: JSON.stringify(b) });
    // verifier가 틀리면 실패하고 코드도 사라짐
    assert.equal((await post('/api/app/session', { code, verifier: 'x'.repeat(50) })).status, 400);
    assert.equal((await post('/api/app/session', { code, verifier })).status, 400);
    // 다시 한 번(새 코드)
    const go2 = await fetch(`${s.base}/auth/kakao?app=${challenge}`, { redirect: 'manual' });
    const to2 = new URL(go2.headers.get('location'));
    const back2 = await fetch(`${s.base}/auth/kakao/callback?code=abc&state=${to2.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: cookieOf(go2, 'tm_sso') } });
    const code2 = new URL(back2.headers.get('location')).searchParams.get('code');
    const ok = await post('/api/app/session', { code: code2, verifier });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://localhost');
    const { token } = await ok.json();
    assert.match(token, /^tma_/);
    assert.equal((await post('/api/app/session', { code: code2, verifier })).status, 400, '코드는 한 번만');
    // Bearer로 API
    const auth = { authorization: `Bearer ${token}`, origin: 'https://localhost' };
    const st = await fetch(`${s.base}/api/billing`, { headers: auth });
    assert.equal(st.status, 200);
    assert.equal(st.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.equal((await fetch(`${s.base}/api/billing`, { headers: { authorization: 'Bearer tma_' + 'z'.repeat(40) } })).status, 401);
    // 미리 확인 요청(OPTIONS): 앱 주소만 허용
    const pre = await fetch(`${s.base}/api/state`, { method: 'OPTIONS', headers: { origin: 'https://localhost', 'access-control-request-method': 'POST' } });
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
    const evil = await fetch(`${s.base}/api/billing`, { headers: { ...auth, origin: 'https://evil.example' } });
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
    // 로그인 방식 안내, 운영자 비밀번호로 열쇠
    assert.deepEqual((await (await fetch(`${s.base}/api/app/login-options`)).json()).providers, ['google', 'kakao']);
    assert.equal((await post('/api/app/password', { password: 'nope' })).status, 401);
    const own = await post('/api/app/password', { password: 'owner-pass-1234' });
    assert.match((await own.json()).token, /^tma_/);
    // 로그아웃하면 그 열쇠만 끝
    assert.equal((await post('/api/app/logout', {}, { authorization: `Bearer ${token}` })).status, 200);
    assert.equal((await fetch(`${s.base}/api/billing`, { headers: auth })).status, 401);
  } finally { await s.close(); }
});

test('앱 로그인: 탈퇴하면 그 사람의 앱 열쇠가 모두 끝난다', async () => {
  const s = await start();
  try {
    const verifier = 'w'.repeat(60);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const appLogin = async () => {
      const go = await fetch(`${s.base}/auth/google?app=${challenge}`, { redirect: 'manual' });
      const to = new URL(go.headers.get('location'));
      s.idp.nonce = to.searchParams.get('nonce');
      const html = await (await fetch(`${s.base}/auth/google/callback?code=abc&state=${to.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: cookieOf(go, 'tm_sso') } })).text();
      const code = new URL(/url=(ttemachim:\/\/auth\?code=[^"]+)"/.exec(html)[1]).searchParams.get('code');
      const r = await fetch(`${s.base}/api/app/session`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify({ code, verifier }) });
      return (await r.json()).token;
    };
    const [a, b] = [await appLogin(), await appLogin()]; // 같은 사람, 기기 두 대
    const h = t => ({ authorization: `Bearer ${t}`, 'content-type': 'application/json', 'x-ttemachim': '1' });
    assert.equal((await fetch(`${s.base}/api/billing`, { headers: h(b) })).status, 200);
    assert.equal((await fetch(`${s.base}/api/account/delete`, { method: 'POST', headers: h(a), body: JSON.stringify({ confirm: true }) })).status, 200);
    assert.equal((await fetch(`${s.base}/api/billing`, { headers: h(a) })).status, 401);
    assert.equal((await fetch(`${s.base}/api/billing`, { headers: h(b) })).status, 401);
  } finally { await s.close(); }
});

test('공개 페이지: 개인정보처리방침과 소개는 로그인 없이, 로그인 화면에서 링크', async () => {
  let app;
  const srv = createServer((req, res) => app.handle(req, res));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  app = await createApp({ today: () => '2026-12-07', publicUrl: base, ownerPassword: 'owner-pass-1234', secret: 'p'.repeat(32) });
  try {
    const pp = await fetch(`${base}/privacy`, { redirect: 'manual' });
    assert.equal(pp.status, 200);
    assert.match(await pp.text(), /개인정보처리방침[\s\S]*개인정보 보호책임자[\s\S]*국외 이전/);
    const ab = await fetch(`${base}/about`, { redirect: 'manual' });
    assert.equal(ab.status, 200);
    assert.match(await ab.text(), /href="\/privacy"/);
    assert.match(await (await fetch(`${base}/login`)).text(), /href="\/privacy"/);
  } finally { srv.close(); }
});

test('무료 한도: 사람 3명, 내 쪽 궁합 잠김(상대 계산값은 그대로), 시간 찾기 주 1번, 캘린더 1개 → 유료면 풀림', async () => {
  const { readFileSync } = await import('node:fs');
  const ics = readFileSync(new URL('./fixtures/no-vtimezone.ics', import.meta.url), 'utf8');
  const s = await start({ billing: { fake: true } });
  try {
    const a = api(s, (await socialLogin(s, 'google')).cookie);
    await a.post('/api/profile', { date: '1988-05-14', time: '09:30', consent: true });
    const st = (await a.get('/api/state')).body;
    assert.deepEqual(st.limits, { paid: false, people: 3, feeds: 1, timesLeft: 1 });
    let first;
    for (let i = 0; i < 3; i++) { const r = await a.post('/api/people', { name: `사람${i}`, date: '1985-11-02', consent: true }); assert.equal(r.status, 200); first ??= r.body; }
    assert.equal(first.compat, null);
    assert.equal(first.compatLocked, true);
    assert.equal(first.person.summary, null);
    const fourth = await a.post('/api/people', { name: '넷째', consent: true });
    assert.equal(fourth.status, 403);
    assert.match(fourth.body.error, /무료 플랜은 만나는 사람을 3명까지/);
    const id = first.person.id;
    const p = (await a.get(`/api/people/${id}`)).body;
    assert.equal(p.compat, null); assert.equal(p.compatLocked, true); assert.equal(p.timesLeft, 1);

    // 시간 찾기: 주 1번
    const t = await a.post(`/api/people/${id}/times`, { kind: 'first', propose: true });
    assert.equal(t.status, 200); assert.ok(t.body.proposal);
    const t2 = await a.post(`/api/people/${id}/times`, { kind: 'first' });
    assert.equal(t2.status, 403); assert.equal(t2.body.upsell, true);
    assert.equal((await a.get('/api/state')).body.limits.timesLeft, 0);

    // 미팅 카드: 궁합 줄 잠김
    const ev = (await a.post(`/api/proposals/${t.body.proposal.id}/approve`, { option: 0 })).body.event;
    const adv = (await a.get(`/api/events/${ev.id}/advice`)).body;
    assert.equal(adv.person.line, null); assert.equal(adv.person.locked, true);

    // 캘린더: 무료 1개
    assert.equal((await a.post('/api/calendars/file', { text: ics, name: '하나.ics', consent: true })).status, 200);
    const cal2 = await a.post('/api/calendars/file', { text: ics, name: '둘.ics', consent: true });
    assert.equal(cal2.status, 403); assert.match(cal2.body.error, /무료 플랜은 캘린더를 1개까지/);

    // 유료가 되면 바로 풀림
    await a.post('/api/billing/fake-buy', { period: 'month' });
    const pp = (await a.get(`/api/people/${id}`)).body;
    assert.ok(pp.compat); assert.equal(pp.compatLocked, false); assert.ok(pp.summary);
    assert.ok((await a.get(`/api/events/${ev.id}/advice`)).body.person.line);
    assert.equal((await a.post(`/api/people/${id}/times`, { kind: 'first' })).status, 200);
    assert.equal((await a.post('/api/people', { name: '넷째', consent: true })).status, 200);
    assert.equal((await a.post('/api/calendars/file', { text: ics, name: '둘.ics', consent: true })).status, 200);
    assert.equal((await a.get('/api/state')).body.limits.feeds, null);
  } finally { await s.close(); }
});

test('추천인·1달 무료이용권: 코드·추천 링크·선물 링크로 추천인, 유료 친구 2명이면 달마다 1장, 쓰기(이용권 유료·결제일 미루기)·선물', async () => {
  let t = Date.now();
  const s = await start({ billing: { fake: true }, cronSecret: 'cron-secret', clock: () => t });
  const login = async (provider, extra = '') => {
    const go = await fetch(`${s.base}/auth/${provider}?next=/`, { redirect: 'manual' });
    const to = new URL(go.headers.get('location'));
    s.idp.nonce = to.searchParams.get('nonce');
    const back = await fetch(`${s.base}/auth/${provider}/callback?code=abc&state=${to.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: [cookieOf(go, 'tm_sso'), extra].filter(Boolean).join('; ') } });
    return cookieOf(back, 'tm_session');
  };
  const cron = () => fetch(`${s.base}/api/cron/billing`, { headers: { authorization: 'Bearer cron-secret' } }).then(r => r.json());
  try {
    const a = api(s, await login('google'));
    const me = (await a.get('/api/referral')).body;
    assert.match(me.code, /^[2-9A-HJ-NP-Z]{6}$/);
    assert.equal(me.link, `${s.base}/r/${me.code}`);
    assert.equal((await a.post('/api/referral/set', { code: me.code })).status, 400); // 내 코드

    // B: 코드를 직접 넣음(한 번만)
    const b = api(s, await login('kakao'));
    assert.equal((await b.post('/api/referral/set', { code: 'ZZZZZZ' })).status, 404);
    assert.equal((await b.post('/api/referral/set', { code: me.code.toLowerCase() })).status, 200);
    assert.equal((await b.post('/api/referral/set', { code: me.code })).status, 409);
    assert.equal((await a.post('/api/referral/set', { code: (await b.get('/api/referral')).body.code })).status, 400); // 서로 추천 안 됨

    // C: 추천 링크로 들어와 가입하면 자동
    const r = await fetch(`${s.base}/r/${me.code}`, { redirect: 'manual' });
    assert.equal(r.headers.get('location'), '/login');
    s.idp.who.google = 'g-2';
    const c = api(s, await login('google', cookieOf(r, 'tm_ref')));
    assert.equal((await c.get('/api/referral')).body.by.via, 'link');
    let view = (await a.get('/api/referral')).body;
    assert.equal(view.friends.length, 2); assert.equal(view.paidFriends, 0);

    // 유료 친구 2명 → 이번 달 1장(두 번 돌려도 1장)
    await b.post('/api/billing/fake-buy', { period: 'month' });
    assert.equal((await cron()).referrals.granted, 0);
    await c.post('/api/billing/fake-buy', { period: 'month' });
    assert.equal((await cron()).referrals.granted, 1);
    assert.equal((await cron()).referrals.granted, 0);
    view = (await a.get('/api/referral')).body;
    assert.equal(view.paidFriends, 2); assert.equal(view.vouchers.length, 1); assert.equal(view.thisMonth, true);

    // 무료인 A가 쓰면 오늘부터 한 달 유료(자동 결제 없음)
    assert.equal((await a.get('/api/state')).body.chatMode, 'basic');
    const used = (await a.post('/api/vouchers/use', { id: view.vouchers[0].id })).body;
    assert.equal(used.how, 'pass');
    assert.equal((await a.get('/api/state')).body.chatMode, 'smart');
    assert.equal((await a.get('/api/billing')).body.status, 'voucher');
    assert.equal((await a.post('/api/vouchers/use', { id: view.vouchers[0].id })).status, 404);

    // 다음 달 → 한 장 더 받아 선물. 취소하면 예전 링크는 못 씀
    t += 32 * 864e5;
    assert.equal((await cron()).referrals.granted, 1);
    const v2 = (await a.get('/api/referral')).body.vouchers[0];
    const g1 = (await a.post('/api/vouchers/gift', { id: v2.id })).body.url;
    assert.equal((await a.post('/api/vouchers/cancel-gift', { id: v2.id })).status, 200);
    assert.equal((await fetch(g1)).status, 404);
    const g2 = (await a.post('/api/vouchers/gift', { id: v2.id })).body.url;
    assert.equal((await a.post('/api/vouchers/use', { id: v2.id })).status, 409); // 선물 중

    // D: 선물 링크 → 로그인 → 받기. 보낸 사람이 추천인, 받은 건 다시 선물 못 함
    const page = await fetch(g2);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /로그인하고 받기/);
    s.idp.who.google = 'g-3';
    const dCookie = await login('google', cookieOf(page, 'tm_ref'));
    const claim = await fetch(g2, { method: 'POST', headers: { cookie: dCookie }, redirect: 'manual' });
    assert.equal(claim.status, 200);
    const d = api(s, dCookie);
    const dv = (await d.get('/api/referral')).body;
    assert.equal(dv.by.via, 'gift');
    assert.equal(dv.vouchers.length, 1); assert.equal(dv.vouchers[0].giftable, false);
    assert.equal((await d.post('/api/vouchers/gift', { id: dv.vouchers[0].id })).status, 400);
    assert.equal((await fetch(g2, { method: 'POST', headers: { cookie: dCookie } })).status, 404); // 한 번만
    assert.equal((await a.get('/api/referral')).body.friends.length, 3);

    // D가 플레이 구독 중이면 결제일 미루기로 다음 결제가 한 달 뒤
    await d.post('/api/billing/fake-buy', { period: 'month' });
    const before = (await d.get('/api/billing')).body.periodEnd;
    const deferred = (await d.post('/api/vouchers/use', { id: dv.vouchers[0].id })).body;
    assert.equal(deferred.how, 'defer');
    assert.ok(Date.parse(deferred.until) - Date.parse(before) >= 28 * 864e5);
    assert.equal((await d.get('/api/billing')).body.status, 'active');

    // 가입 14일이 지나면 추천인을 정할 수 없음
    s.idp.who.google = 'g-4';
    const e = api(s, await login('google'));
    t += 15 * 864e5;
    assert.equal((await e.post('/api/referral/set', { code: me.code })).status, 403);

    // 탈퇴하면 친구 목록에서 빠짐
    await b.post('/api/account/delete', { confirm: true });
    assert.equal((await a.get('/api/referral')).body.friends.length, 2);
  } finally { await s.close(); }
});

test('7일 무료 체험: 처음인 사람만 안내, 체험 중은 유료·체험 표시, 추천 보상의 유료 친구로는 아직 안 셈, 한 번만', async () => {
  const s = await start({ billing: { fake: true } });
  try {
    const a = api(s, (await socialLogin(s, 'google')).cookie);
    let v = (await a.get('/api/billing')).body;
    assert.equal(v.trialEligible, true); assert.equal(v.trialDays, 7); assert.equal(v.trialOffer, 'free-trial-7d');
    await a.post('/api/billing/fake-buy', { period: 'month', trial: true });
    v = (await a.get('/api/billing')).body;
    assert.equal(v.paid, true); assert.equal(v.trial, true); assert.equal(v.trialEligible, false);
    const days = (Date.parse(v.periodEnd) - Date.now()) / 864e5;
    assert.ok(days > 6.9 && days < 7.1);
    assert.equal((await a.get('/api/state')).body.chatMode, 'smart');
    // 추천: 체험 중인 친구는 결제 전이라 세지 않음
    const code = (await a.get('/api/referral')).body.code;
    const b = api(s, (await socialLogin(s, 'kakao')).cookie);
    await b.post('/api/referral/set', { code });
    await b.post('/api/billing/fake-buy', { period: 'month', trial: true });
    assert.equal((await a.get('/api/referral')).body.paidFriends, 0);
    // 이미 구독한 적 있으면 다시 체험 없음(연 구독도 체험 없음)
    s.idp.who.google = 'g-9';
    const c = api(s, (await socialLogin(s, 'google')).cookie);
    await c.post('/api/billing/fake-buy', { period: 'year', trial: true });
    const cv = (await c.get('/api/billing')).body;
    assert.equal(cv.trial, false); assert.equal(cv.trialEligible, false);
  } finally { await s.close(); }
});

test('심사용 비밀번호: 앱에서 review 계정으로 들어가고 유료가 켜지며 운영자와 섞이지 않는다', async () => {
  const s = await start({ ownerPassword: 'owner-pass-1234', reviewPassword: 'review-pass-5678' });
  try {
    const post = (path, body, headers = {}) => fetch(`${s.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1', ...headers }, body: JSON.stringify(body) });
    const r = await post('/api/app/password', { password: 'review-pass-5678' });
    assert.equal(r.status, 200);
    const auth = { authorization: `Bearer ${(await r.json()).token}` };
    const bill = await (await fetch(`${s.base}/api/billing`, { headers: auth })).json();
    assert.equal(bill.paid ?? bill.plan?.paid, true);
    const st = await (await fetch(`${s.base}/api/state`, { headers: auth })).json();
    assert.equal(st.account.name, '심사용 계정');
    // 운영 화면(사용 숫자)은 안 열림
    assert.notEqual((await fetch(`${s.base}/admin/metrics`, { headers: auth })).status, 200);
    // 웹 로그인도 같은 비밀번호로 review 세션
    const web = await fetch(`${s.base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: s.base }, body: 'password=review-pass-5678&next=/' });
    assert.equal(web.status, 302);
    assert.match(cookieOf(web, 'tm_session'), /^tm_session=review\./);
  } finally { await s.close(); }
});

test('심사용 비밀번호만 있어도 비밀번호 칸이 보이고, 운영자 비밀번호는 그대로 owner', async () => {
  const s = await start({ ownerPassword: 'owner-pass-1234', reviewPassword: 'review-pass-5678' });
  try {
    const opts = await (await fetch(`${s.base}/api/app/login-options`)).json();
    assert.equal(opts.password, true);
    assert.equal(opts.review, true);
    const r = await fetch(`${s.base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: s.base }, body: 'password=owner-pass-1234&next=/' });
    assert.match(cookieOf(r, 'tm_session'), /^tm_session=owner\./);
  } finally { await s.close(); }
});

test('앱 카카오톡 간편로그인: SDK 토큰을 카카오에 확인(앱 ID·회원번호)하고, 웹 카카오 로그인과 같은 계정으로 열쇠를 준다', async () => {
  const s = await start({ social: { google: GOOGLE, kakao: { ...KAKAO, appId: '123456' } } });
  try {
    const post = b => fetch(`${s.base}/api/app/kakao`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1', origin: 'https://localhost' }, body: JSON.stringify(b) });
    assert.equal((await (await fetch(`${s.base}/api/app/login-options`)).json()).kakaoNative, true);
    // 웹에서 카카오로 먼저 가입한 사람(회원번호 1001)
    const web = api(s, (await socialLogin(s, 'kakao')).cookie);
    assert.equal((await web.post('/api/prefs', { sajuVoice: 'work' })).status, 200);
    s.idp.native = {
      ['a'.repeat(30)]: { id: 1001, app_id: 123456 },
      ['b'.repeat(30)]: { id: 1001, app_id: 999 },            // 다른 앱에서 받은 토큰
      ['c'.repeat(30)]: { id: 1001, app_id: 123456, meId: 2002 } // 정보가 맞지 않음
    };
    assert.equal((await post({ accessToken: 'b'.repeat(30) })).status, 401, '다른 앱 토큰은 거절');
    assert.equal((await post({ accessToken: 'c'.repeat(30) })).status, 401, '회원번호가 다르면 거절');
    assert.equal((await post({ accessToken: 'z'.repeat(30) })).status, 401, '카카오가 모르는 토큰은 거절');
    assert.equal((await post({ accessToken: 'x' })).status, 400);
    assert.equal((await fetch(`${s.base}/api/app/kakao`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accessToken: 'a'.repeat(30) }) })).status, 403, '앱 머리글 없으면 거절');
    const ok = await post({ accessToken: 'a'.repeat(30) });
    assert.equal(ok.status, 200);
    const { token } = await ok.json();
    assert.match(token, /^tma_/);
    const prefs = await (await fetch(`${s.base}/api/prefs`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(prefs.sajuVoice, 'work', '웹 카카오 로그인과 같은 계정(웹에서 바꾼 설정이 보임)');
  } finally { await s.close(); }
});

test('앱 카카오톡 간편로그인: 앱 ID가 없으면 꺼져 있고(브라우저 로그인으로), 토큰을 카카오에 묻지도 않는다', async () => {
  const s = await start();
  try {
    assert.equal((await (await fetch(`${s.base}/api/app/login-options`)).json()).kakaoNative, false);
    const r = await fetch(`${s.base}/api/app/kakao`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify({ accessToken: 'a'.repeat(30) }) });
    assert.equal(r.status, 503);
    assert.equal(s.idp.calls.length, 0);
  } finally { await s.close(); }
});
