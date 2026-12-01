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

test('반복 일정: 회차마다 일정을 만들고, 없는 날짜의 달은 건너뛰며, 이후 모두 고치기·지우기·되살리기가 된다', async () => {
  const { createSchedule, occurrences } = await import('../src/assistant/proposals.js');
  const kst = s => Date.parse(`${s}+09:00`);
  // 매월 31일: 2월·4월·6월은 건너뜀(RFC 5545 3.3.10)
  const m = occurrences(kst('2027-01-31T10:00:00'), { freq: 'monthly', until: '2027-07-31' }).map(t => new Date(t + 9 * 3600e3).toISOString().slice(0, 10));
  assert.deepEqual(m, ['2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31']);
  assert.equal(occurrences(kst('2027-01-04T09:00:00'), { freq: 'biweekly', until: '2027-02-01' }).length, 3);
  assert.throws(() => occurrences(kst('2027-01-04T09:00:00'), { freq: 'daily', until: '2027-12-31' }), /120개/);
  assert.throws(() => occurrences(kst('2027-01-04T09:00:00'), { freq: 'weekly', until: '2028-02-01' }), /1년/);
  assert.throws(() => occurrences(kst('2027-01-04T09:00:00'), { freq: 'weekly' }), /끝나는 날/);

  const s = createSchedule();
  s.create({ title: '다른 일정', start: '2027-01-11T09:30:00+09:00' });
  const r = s.create({ title: '주간 회의', start: '2027-01-04T09:00:00+09:00', durationMinutes: 60, location: '3층 회의실', memo: '자료 챙기기', repeat: { freq: 'weekly', until: '2027-01-25' } });
  assert.equal(r.count, 4); assert.equal(r.conflictCount, 1);
  const all = () => s.snapshot().events.filter(e => e.seriesId === r.event.seriesId).sort((a, b) => a.start.localeCompare(b.start));
  assert.equal(all().length, 4);
  assert.ok(all().every(e => e.location === '3층 회의실' && e.repeat.freq === 'weekly'));
  // 이 일정만 고치기
  s.update(all()[0].id, { title: '첫 회의' });
  assert.deepEqual(all().map(e => e.title), ['첫 회의', '주간 회의', '주간 회의', '주간 회의']);
  // 이후 모두: 시각·장소가 뒤 회차에 퍼지고 날짜는 그대로
  s.update(all()[1].id, { start: '2027-01-11T14:30:00+09:00', durationMinutes: 30, location: '5층', memo: '이 회차만', scope: 'following' });
  const a = all();
  assert.equal(a[0].start, new Date(kst('2027-01-04T09:00:00')).toISOString());
  assert.deepEqual(a.slice(1).map(e => e.start), ['2027-01-11', '2027-01-18', '2027-01-25'].map(d => new Date(kst(`${d}T14:30:00`)).toISOString()));
  assert.ok(a.slice(1).every(e => e.location === '5층' && Date.parse(e.end) - Date.parse(e.start) === 30 * 60000));
  assert.equal(a[1].memo, '이 회차만'); assert.equal(a[2].memo, '자료 챙기기');
  // 이후 모두 지우고 되살리기
  const gone = s.remove(a[2].id, 'following');
  assert.equal(gone.removed.length, 2); assert.equal(all().length, 2);
  for (const x of gone.removed) s.restore(x);
  assert.equal(all().length, 4);
  // 찾기: 제목·장소는 찾고 메모는 찾지 않음
  assert.equal(s.search('5층', { at: '2027-01-01T00:00:00.000Z' }).length, 3);
  assert.equal(s.search('이 회차만').length, 0);
  // 가져온 일정에도 메모는 남길 수 있음
  s.replaceImported('f1', '구글', [{ extId: 'x', title: '외부', start: '2027-02-01T01:00:00.000Z', end: '2027-02-01T02:00:00.000Z', location: '강남' }]);
  const ext = s.snapshot().events.find(e => e.extId === 'x');
  assert.equal(ext.location, '강남');
  assert.equal(s.setMemo(ext.id, '명함').memo, '명함');
  assert.throws(() => s.update(ext.id, { title: 'x' }), /가져온 일정/);
});
