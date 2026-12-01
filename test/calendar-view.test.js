import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createSchedule } from '../src/assistant/proposals.js';
import { createApp } from '../server/app.js';

const mine = { id: 'evt_1', title: '투자사 미팅', start: '2026-12-02T01:00:00.000Z', end: '2026-12-02T02:00:00.000Z' };

test('직접 넣기: 검사하고, 겹치는 일정 제목을 알려 줌', () => {
  const s = createSchedule({ events: [mine] });
  const r = s.create({ title: ' 박 이사 계약 ', start: '2026-12-02T10:30:00+09:00', durationMinutes: 60 });
  assert.deepEqual([r.event.title, r.event.start, r.event.end, r.event.createdBy], ['박 이사 계약', '2026-12-02T01:30:00.000Z', '2026-12-02T02:30:00.000Z', 'user']);
  assert.deepEqual(r.conflicts, ['투자사 미팅']);
  assert.throws(() => s.create({ title: '', start: '2026-12-02T10:30:00+09:00' }), /제목/);
  assert.throws(() => s.create({ title: 'x', start: '언제' }), /시작 시각/);
  assert.throws(() => s.create({ title: 'x', start: '2026-12-02T10:30:00+09:00', durationMinutes: 1 }), /5분/);
});

test('일정 탭 API: 날짜 범위의 일진·표시와 일정, 새 일정 넣기', async () => {
  const app = await createApp({ today: () => '2026-12-01' });
  await app.users.write('local', 'schedule', { events: [mine], proposals: [] });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const get = async p => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
  try {
    const c = await get('/api/calendar?from=2026-11-29&days=7');
    assert.equal(c.status, 200);
    assert.deepEqual(c.body.days.map(d => d.date), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    assert.ok(c.body.days.every(d => typeof d.pillar === 'string' && d.mark === null)); // 생일이 없으면 표시 없음
    assert.deepEqual(c.body.events.map(e => e.id), ['evt_1']);
    assert.equal((await get('/api/calendar?from=nope')).status, 400);
    assert.equal((await get('/api/calendar?from=2026-12-01&days=999')).body.days.length, 62);

    assert.equal((await post('/api/profile', { date: '1988-05-14', time: '09:30', consent: true })).status, 200);
    const m = (await get('/api/calendar?from=2026-12-01&days=42')).body.days;
    assert.ok(m.every(d => [null, 'good', 'caution'].includes(d.mark) && d.theme));
    assert.ok(m.some(d => d.mark === 'good') && m.some(d => d.mark === 'caution')); // 12일 주기라 6주 안에 둘 다 나옴

    const n = await post('/api/events', { title: '박 이사 계약', start: '2026-12-04T14:00:00+09:00', durationMinutes: 60, kind: 'negotiation' });
    assert.equal(n.status, 200);
    assert.deepEqual([n.body.event.start, n.body.event.kind, n.body.conflicts.length], ['2026-12-04T05:00:00.000Z', 'negotiation', 0]);
    assert.equal((await post('/api/events', { title: '', start: '2026-12-04T14:00:00+09:00' })).status, 400);
    assert.equal((await post('/api/events', { title: 'x', start: '2026-12-04T14:00:00+09:00', personId: 'nobody' })).status, 400);
    assert.equal((await get('/api/calendar?from=2026-12-04&days=1')).body.events.length, 1);
  } finally { srv.close(); }
});
