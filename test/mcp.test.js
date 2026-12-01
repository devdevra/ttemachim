import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../server/app.js';

async function start(opts = {}) {
  const app = await createApp({ today: () => '2026-11-29', ...opts });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { app, base: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise(r => srv.close(r)) };
}
async function connect(base, headers) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), headers ? { requestInit: { headers } } : undefined));
  return client;
}

test('MCP: 실제 클라이언트로 접속, 도구 목록에 승인 도구는 없다', async () => {
  const s = await start();
  const c = await connect(s.base);
  try {
    const names = (await c.listTools()).tools.map(t => t.name).sort();
    assert.deepEqual(names, ['convert_lunar', 'find_times_with', 'get_daily_briefing', 'get_day_pillars', 'get_meeting_advice', 'get_tarot', 'get_yearly_fortune', 'list_events', 'list_pending_proposals', 'list_people', 'propose_cancel_event', 'propose_event', 'propose_move_event', 'today']);
    const t = await c.callTool({ name: 'today', arguments: {} });
    assert.equal(t.structuredContent.day, '정미');
    const p = await c.callTool({ name: 'get_day_pillars', arguments: { date: '2026-12-01' } });
    assert.equal(p.structuredContent.day, '기유');
  } finally { await c.close(); await s.close(); }
});

test('MCP: 제안은 앱의 승인 대기로 들어가고, 승인은 앱에서만', async () => {
  const s = await start();
  const c = await connect(s.base);
  try {
    const r = await c.callTool({ name: 'propose_event', arguments: { title: '김 대표님 미팅', durationMinutes: 50, options: [{ start: '2026-12-01T14:00:00+09:00', reason: '앞뒤 일정 없음' }] } });
    assert.equal(r.isError, undefined);
    assert.equal(r.structuredContent.status, 'pending');
    assert.match(r.structuredContent.note, /승인/);
    const st = await s.app.stateFor('local');
    const pending = st.pending;
    assert.equal(pending.length, 1);
    assert.equal(st.events.length, 0);
    const list = await c.callTool({ name: 'list_pending_proposals', arguments: {} });
    assert.equal(list.structuredContent.pending.length, 1);
    const ctx = await s.app.openUser('local'); // 앱 화면에서 승인했다고 가정
    ctx.schedule.approve(pending[0].id, 0);
    await ctx.persist();
    const ev = await c.callTool({ name: 'list_events', arguments: { from: '2026-12-01T00:00:00+09:00', to: '2026-12-02T00:00:00+09:00' } });
    assert.equal(ev.structuredContent.events.length, 1);
    const bad = await c.callTool({ name: 'get_day_pillars', arguments: { date: '1800-01-01' } });
    assert.equal(bad.isError, true);
  } finally { await c.close(); await s.close(); }
});

test('MCP: 토큰을 설정하면 토큰 없이는 접속할 수 없다', async () => {
  const s = await start({ mcpToken: 'tok-123' });
  try {
    await assert.rejects(connect(s.base));
    const c = await connect(s.base, { authorization: 'Bearer tok-123' });
    assert.ok((await c.listTools()).tools.length);
    await c.close();
  } finally { await s.close(); }
});

test('MCP: 토큰 없이 외부 Host로 오면 거절', async () => {
  const s = await start();
  try {
    const { request } = await import('node:http');
    const code = await new Promise((resolve, reject) => {
      const q = request(`${s.base}/mcp`, { method: 'POST', headers: { host: 'evil.example.com', 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, res => resolve(res.statusCode));
      q.on('error', reject); q.end('{}');
    });
    assert.equal(code, 403);
  } finally { await s.close(); }
});
