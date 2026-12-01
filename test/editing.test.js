import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createSchedule } from '../src/assistant/proposals.js';
import { runTool } from '../src/assistant/agent.js';
import { createApp } from '../server/app.js';

const mine = { id: 'evt_1', title: '투자사 미팅', start: '2026-12-02T01:00:00.000Z', end: '2026-12-02T02:00:00.000Z' };
const other = { id: 'evt_2', title: '팀 점심', start: '2026-12-03T03:00:00.000Z', end: '2026-12-03T04:00:00.000Z' };
const imported = { id: 'ext_1', title: 'A사 미팅', start: '2026-12-02T05:00:00.000Z', end: '2026-12-02T06:00:00.000Z', source: { feed: 'cal_1', name: '구글 캘린더' } };

test('모델은 옮기기·취소를 제안만, 사용자가 승인하면 바뀜(길이 유지)', () => {
  const s = createSchedule({ events: [mine, other, imported] });
  const r = runTool(s, { name: 'propose_move_event', input: { eventId: 'evt_1', options: [{ start: '2026-12-03T12:30:00+09:00', reason: '오후가 비어요' }] } });
  assert.equal(s.get('evt_1').start, mine.start); // 아직 그대로
  assert.deepEqual(r.options[0].conflicts, ['팀 점심']);
  const moved = s.approve(r.proposalId, 0);
  assert.deepEqual([moved.id, moved.start, moved.end], ['evt_1', '2026-12-03T03:30:00.000Z', '2026-12-03T04:30:00.000Z']);
  const c = runTool(s, { name: 'propose_cancel_event', input: { eventId: 'evt_2', reason: '상대가 일정 변경' } });
  assert.ok(s.get('evt_2'));
  assert.equal(s.approve(c.proposalId, 0).cancelled, true);
  assert.equal(s.get('evt_2'), null);
  // 가져온 일정은 제안할 수 없음
  assert.throws(() => runTool(s, { name: 'propose_cancel_event', input: { eventId: 'ext_1' } }), /구글 캘린더에서 가져온/);
  assert.throws(() => s.update('ext_1', { title: 'x' }), /그 캘린더에서/);
});

test('직접 고치기·지우기: 검사, 지우면 걸린 제안 닫힘, 되살리기', () => {
  const s = createSchedule({ events: [mine] });
  const e = s.update('evt_1', { title: ' 투자사 2차 미팅 ', start: '2026-12-02T15:00:00+09:00', durationMinutes: 90 });
  assert.deepEqual([e.title, e.start, e.end], ['투자사 2차 미팅', '2026-12-02T06:00:00.000Z', '2026-12-02T07:30:00.000Z']);
  assert.throws(() => s.update('evt_1', { durationMinutes: 2 }), /5분/);
  assert.throws(() => s.update('evt_1', { title: '' }), /제목/);
  const p = s.proposeChange({ eventId: 'evt_1', action: 'move', options: [{ start: '2026-12-04T10:00:00+09:00' }] });
  const gone = s.remove('evt_1');
  assert.equal(s.get('evt_1'), null);
  assert.equal(s.pending().length, 0);
  assert.throws(() => s.approve(p.id, 0), /이미 처리된/);
  s.restore(gone);
  assert.equal(s.get('evt_1').title, '투자사 2차 미팅');
});

test('일정 API: 고치기·지우기·되돌리기, 가져온 일정은 409', async () => {
  const app = await createApp({ today: () => '2026-12-01' });
  await app.users.write('local', 'schedule', { events: [mine, imported], proposals: [] });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const events = async () => (await app.users.read('local', 'schedule')).events.map(e => e.id).sort();
  try {
    const u = await post('/api/events/evt_1/update', { title: '투자사 미팅(장소 변경)', start: '2026-12-02T11:00:00+09:00', durationMinutes: 60 });
    assert.equal(u.status, 200);
    assert.equal(u.body.event.start, '2026-12-02T02:00:00.000Z');
    assert.equal((await post('/api/events/ext_1/update', { title: 'x' })).status, 409);
    assert.equal((await post('/api/events/ext_1/delete', {})).status, 409);
    assert.equal((await post('/api/events/evt_1/delete', {})).body.undo, true);
    assert.deepEqual(await events(), ['ext_1']);
    assert.equal((await post('/api/events/restore', { id: 'evt_1' })).status, 200);
    assert.deepEqual(await events(), ['evt_1', 'ext_1']);
    assert.equal((await post('/api/events/restore', { id: 'evt_1' })).status, 404); // 한 번만
    // 헤더 없는 요청은 막힘
    assert.equal((await fetch(base + '/api/events/evt_1/delete', { method: 'POST' })).status, 403);
  } finally { srv.close(); }
});
