import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp, kstToday } from '../server/app.js';
import { nextWeekDays, parseMeetingRequest } from '../src/ai/demo.js';

async function start(opts = {}) {
  const app = await createApp({ today: () => '2026-11-29', ...opts });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (path, body, headers = {}) => {
    const res = await fetch(base + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };
  return { app, srv, base, call, close: () => new Promise(r => srv.close(r)) };
}

test('체험 모드 도우미: 다음 주 평일과 요청 해석', () => {
  assert.deepEqual(nextWeekDays('2026-11-29'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(nextWeekDays('2026-11-30'), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
  assert.deepEqual(parseMeetingRequest('다음 주에 김 대표님이랑 30분 미팅 잡아 줘'), { durationMinutes: 30, counterpart: '김 대표님', title: '김 대표님 미팅' });
  assert.equal(parseMeetingRequest('안녕'), null);
  assert.equal(kstToday(new Date('2026-11-29T15:30:00Z')), '2026-11-30');
});

test('체험 모드 흐름: 대화 -> 승인 카드 -> 승인 전에는 일정 없음 -> 승인 후 추가', async () => {
  const s = await start();
  try {
    const st = await s.call('/api/state');
    assert.equal(st.body.today.day, '정미');
    assert.equal(st.body.provider.kind, 'demo');
    const chat = await s.call('/api/chat', { text: '다음 주에 김 대표님이랑 미팅 잡아 줘' });
    assert.equal(chat.status, 200);
    assert.match(chat.body.reply, /3개를 골랐어요/);
    const [p] = chat.body.proposals;
    assert.equal(p.title, '김 대표님 미팅');
    assert.equal(p.options.length, 3);
    assert.equal(p.options[0].start, '2026-11-30T01:00:00.000Z'); // 11/30 월 10:00 KST
    assert.match(p.options[0].reason, /일진/);
    assert.equal((await s.call('/api/state')).body.events.length, 0);
    const ok = await s.call(`/api/proposals/${p.id}/approve`, { option: 1 });
    assert.equal(ok.status, 200);
    const after = (await s.call('/api/state')).body;
    assert.equal(after.events.length, 1);
    assert.equal(after.pending.length, 0);
    assert.equal((await s.call(`/api/proposals/${p.id}/approve`, { option: 0 })).status, 409);
    // 두 번째 요청은 잡힌 시간을 피한다
    const again = await s.call('/api/chat', { text: '다음 주에 이 팀장님이랑 회의 잡아 줘' });
    assert.ok(again.body.proposals[0].options.every(o => o.conflicts.length === 0));
    assert.ok(again.body.proposals[0].options.every(o => o.start !== after.events[0].start));
  } finally { await s.close(); }
});

test('키는 응답에 실리지 않고 끝 4자리만 보인다', async () => {
  const seen = [];
  const s = await start({ providerFactory: cfg => { seen.push(cfg); return { id: cfg.kind, model: cfg.model ?? 'demo', complete: async () => ({ text: '네', toolCalls: [], stop: 'end' }) }; } });
  try {
    assert.equal((await s.call('/api/settings/provider', { kind: 'claude' })).status, 400);
    const r = await s.call('/api/settings/provider', { kind: 'claude', apiKey: 'sk-ant-secret-9x7q' });
    assert.equal(r.status, 200);
    assert.equal(r.body.provider.key, '····9x7q');
    assert.equal(r.body.provider.model, 'claude-sonnet-5-5');
    assert.equal(seen.at(-1).effort, 'medium');
    const st = await s.call('/api/state');
    assert.ok(!JSON.stringify(st.body).includes('secret'));
    // 같은 종류로 키 없이 다시 저장하면 기존 키를 유지
    await s.call('/api/settings/provider', { kind: 'claude', model: 'claude-sonnet-5-5' });
    assert.equal(seen.at(-1).apiKey, 'sk-ant-secret-9x7q');
    assert.equal((await s.call('/api/settings/provider', { kind: 'nope' })).status, 400);
  } finally { await s.close(); }
});

test('요청 방어: 전용 헤더 없는 POST, 큰 본문, 경로 탈출', async () => {
  const s = await start();
  try {
    assert.equal((await s.call('/api/chat', { text: 'hi' }, { 'x-ttemachim': '' })).status, 403);
    const big = await fetch(s.base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify({ text: 'a'.repeat(20000) }) });
    assert.equal(big.status, 413);
    assert.equal((await s.call('/api/chat', { text: '' })).status, 400);
    const esc = await fetch(s.base + '/..%2Fpackage.json');
    assert.equal(esc.status, 404);
    const page = await fetch(s.base + '/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  } finally { await s.close(); }
});

test('AI 오류는 사용자 말로 바꿔 돌려준다', async () => {
  const s = await start({ providerFactory: () => ({ id: 'x', complete: async () => { throw Object.assign(new Error('401'), { code: 'auth' }); } }) });
  try {
    const r = await s.call('/api/chat', { text: '안녕' });
    assert.equal(r.status, 502);
    assert.match(r.body.error, /키가 맞지 않아요/);
  } finally { await s.close(); }
});

test('일정과 제안은 파일에 저장되고 키는 저장되지 않는다', async () => {
  const { mkdtemp, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dataFile = `${await mkdtemp(`${tmpdir()}/ttm-`)}/state.json`;
  const s = await start({ dataFile });
  try {
    await s.call('/api/settings/provider', { kind: 'demo' });
    const chat = await s.call('/api/chat', { text: '다음 주에 미팅 잡아 줘' });
    await s.call(`/api/proposals/${chat.body.proposals[0].id}/approve`, { option: 0 });
  } finally { await s.close(); }
  const saved = JSON.parse(await readFile(dataFile, 'utf8'));
  assert.equal(saved.events.length, 1);
  assert.deepEqual(Object.keys(saved), ['events', 'proposals']);
  const s2 = await start({ dataFile });
  try { assert.equal((await s2.call('/api/state')).body.events.length, 1); } finally { await s2.close(); }
});

test('기본값: Claude Sonnet 5.5, GPT Terra, 둘 다 medium', async () => {
  const s = await start();
  try {
    const kinds = Object.fromEntries((await s.call('/api/state')).body.kinds.map(k => [k.kind, k]));
    assert.equal(kinds.claude.defaultModel, 'claude-sonnet-5-5');
    assert.equal(kinds.openai.defaultModel, 'gpt-6.1-terra');
    assert.equal(kinds.claude.defaultEffort, 'medium');
    assert.equal(kinds.openai.defaultEffort, 'medium');
    assert.deepEqual(kinds.claude.auth, ['oauth', 'key']); // 계정 로그인은 OpenRouter 경유
    assert.deepEqual(kinds.openrouter.auth, ['oauth', 'key']);
    const r = await s.call('/api/settings/provider', { kind: 'openai', apiKey: 'sk-test-abcd' });
    assert.equal(r.body.provider.model, 'gpt-6.1-terra');
    assert.equal(r.body.provider.effort, 'medium');
    const h = await s.call('/api/settings/provider', { kind: 'openai', effort: 'high' });
    assert.equal(h.body.provider.effort, 'high');
    const junk = await s.call('/api/settings/provider', { kind: 'openai', effort: 'ultra' });
    assert.equal(junk.body.provider.effort, 'medium');
  } finally { await s.close(); }
});

test('OpenRouter OAuth PKCE: 시작 -> 콜백 -> 키 교환 -> 연결, 키는 응답에 없음', async () => {
  const { createHash } = await import('node:crypto');
  let exchanged;
  const fetchMock = async (url, init) => { exchanged = { url, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({ key: 'sk-or-v1-secretkey7777' }) }; };
  const s = await start({ fetch: fetchMock });
  try {
    const st = await fetch(s.base + '/oauth/openrouter/start', { redirect: 'manual' });
    assert.equal(st.status, 302);
    const to = new URL(st.headers.get('location'));
    assert.equal(to.origin + to.pathname, 'https://openrouter.ai/auth');
    assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
    const cb = new URL(to.searchParams.get('callback_url'));
    assert.equal(cb.origin, s.base);
    const state = cb.searchParams.get('state');
    // 상태값이 틀리면 거절
    const wrong = await fetch(`${s.base}/oauth/openrouter/callback?state=nope&code=abc`, { redirect: 'manual' });
    assert.equal(wrong.status, 302);
    assert.equal(exchanged, undefined);
    assert.equal((await s.call('/api/state')).body.oauth.ok, false);
    const ok = await fetch(`${s.base}/oauth/openrouter/callback?state=${state}&code=abc`, { redirect: 'manual' });
    assert.equal(ok.headers.get('location'), '/#settings');
    assert.equal(exchanged.url, 'https://openrouter.ai/api/v1/auth/keys');
    assert.equal(exchanged.body.code, 'abc');
    const challenge = createHash('sha256').update(exchanged.body.code_verifier).digest('base64url');
    assert.equal(challenge, to.searchParams.get('code_challenge'));
    const after = (await s.call('/api/state')).body;
    assert.equal(after.provider.kind, 'openrouter');
    assert.equal(after.provider.auth, 'oauth');
    assert.equal(after.provider.model, 'openai/gpt-6.1-terra');
    assert.equal(after.provider.effort, 'medium');
    assert.ok(!JSON.stringify(after).includes('secretkey'));
    // 같은 state는 한 번만
    exchanged = undefined;
    await fetch(`${s.base}/oauth/openrouter/callback?state=${state}&code=abc`, { redirect: 'manual' });
    assert.equal(exchanged, undefined);
  } finally { await s.close(); }
});

test('Claude 계정 로그인 대신 OpenRouter 로그인으로 Claude Sonnet 5.5 연결', async () => {
  const fetchMock = async () => ({ ok: true, status: 200, json: async () => ({ key: 'sk-or-v1-secretkey8888' }) });
  const s = await start({ fetch: fetchMock });
  try {
    const kinds = (await s.call('/api/state')).body.kinds;
    assert.ok(kinds.find(k => k.kind === 'claude').auth.includes('oauth'));
    const st = await fetch(s.base + '/oauth/openrouter/start?via=claude', { redirect: 'manual' });
    const state = new URL(new URL(st.headers.get('location')).searchParams.get('callback_url')).searchParams.get('state');
    await fetch(`${s.base}/oauth/openrouter/callback?state=${state}&code=abc`, { redirect: 'manual' });
    const p = (await s.call('/api/state')).body.provider;
    assert.equal(p.kind, 'openrouter');
    assert.equal(p.via, 'claude');
    assert.equal(p.model, 'anthropic/claude-sonnet-5.5');
    assert.equal(p.effort, 'medium');
    // 알 수 없는 via는 무시하고 일반 OpenRouter 로그인
    const st2 = await fetch(s.base + '/oauth/openrouter/start?via=evil', { redirect: 'manual' });
    const state2 = new URL(new URL(st2.headers.get('location')).searchParams.get('callback_url')).searchParams.get('state');
    await fetch(`${s.base}/oauth/openrouter/callback?state=${state2}&code=abc`, { redirect: 'manual' });
    const p2 = (await s.call('/api/state')).body.provider;
    assert.equal(p2.via, null);
    assert.equal(p2.model, 'openai/gpt-6.1-terra');
  } finally { await s.close(); }
});

test('OAuth 시작은 내 컴퓨터 주소가 아니면 공개 주소 설정이 필요하다', async () => {
  const s = await start();
  try {
    const r = await new Promise((resolve, reject) => {
      import('node:http').then(({ request }) => {
        const q = request(s.base + '/oauth/openrouter/start', { headers: { host: 'evil.example.com' } }, res => resolve(res.statusCode));
        q.on('error', reject); q.end();
      });
    });
    assert.equal(r, 400);
  } finally { await s.close(); }
});
