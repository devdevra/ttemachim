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

test('서비스 AI는 운영자 설정 하나만 쓰고, 사용자 AI 연결 설정은 없다', async () => {
  const seen = [];
  const s = await start({ ai: { kind: 'claude', model: 'claude-haiku-5-5', effort: 'medium' }, providerFactory: cfg => { seen.push(cfg); return { id: cfg.kind, model: cfg.model, effort: cfg.effort, complete: async () => ({ text: '네', toolCalls: [], stop: 'end' }) }; } });
  try {
    const st = (await s.call('/api/state')).body;
    assert.deepEqual(st.provider, { kind: 'claude', label: 'Claude', model: 'claude-haiku-5-5', effort: 'medium' });
    assert.equal(st.kinds, undefined);
    assert.equal((await s.call('/api/settings/provider', { kind: 'claude', apiKey: 'sk-ant-x' })).status, 404);
    assert.equal((await fetch(s.base + '/oauth/openrouter/start', { redirect: 'manual' })).status, 404);
    assert.equal((await s.call('/api/chat', { text: '안녕' })).body.reply, '네');
    assert.equal(seen.length, 1);
  } finally { await s.close(); }
});

test('환경 설정: 운영자 키가 있으면 Claude Haiku 5.5(medium), 없으면 체험 모드', async () => {
  const { configFromEnv } = await import('../server/config.js');
  assert.deepEqual(configFromEnv({ ANTHROPIC_API_KEY: 'k' }).ai, { kind: 'claude', model: 'claude-haiku-5-5', effort: 'medium' });
  assert.deepEqual(configFromEnv({}).ai, { kind: 'demo' });
  assert.equal(configFromEnv({ ANTHROPIC_API_KEY: 'k', TTEMACHIM_AI_MODEL: 'claude-sonnet-5-5' }).ai.model, 'claude-sonnet-5-5');
  assert.ok(!JSON.stringify(configFromEnv({ ANTHROPIC_API_KEY: 'sk-secret' }).ai).includes('sk-secret'));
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
    assert.match(r.body.error, /AI 연결에 문제가/);
  } finally { await s.close(); }
});

test('일정과 제안은 파일에 저장되고 키는 저장되지 않는다', async () => {
  const { mkdtemp, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dataFile = `${await mkdtemp(`${tmpdir()}/ttm-`)}/state.json`;
  const s = await start({ dataFile });
  try {
    const chat = await s.call('/api/chat', { text: '다음 주에 미팅 잡아 줘' });
    await s.call(`/api/proposals/${chat.body.proposals[0].id}/approve`, { option: 0 });
  } finally { await s.close(); }
  const saved = JSON.parse(await readFile(dataFile, 'utf8'));
  assert.equal(saved.events.length, 1);
  assert.deepEqual(Object.keys(saved), ['events', 'proposals']);
  const s2 = await start({ dataFile });
  try { assert.equal((await s2.call('/api/state')).body.events.length, 1); } finally { await s2.close(); }
});
