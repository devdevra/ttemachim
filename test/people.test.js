// 자주 만나는 사람: 최소 저장, 궁합 카드, 함께 만날 시간 찾기, API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fourPillars } from '../src/engine/pillars.js';
import { dayPillarIndex, pillarOf, compatCard, findTimes, FIT, PREP_MIN } from '../src/content/people.js';
import { branchRelation } from '../src/content/today.js';
import { KINDS, meetingAdvice } from '../src/content/meeting.js';
import { createApp } from '../server/app.js';

const FORBIDDEN = /망한|절대|반드시|최악|큰일|불행|죽|만나지 마/;
const me = { date: '1990-05-15', time: '10:30', gender: 'male' }; // 庚辰 일주
const park = { id: 'p1', name: '박 대표', pillar: dayPillarIndex('1985-11-02') };

test('일주 번호: 1단계 엔진 일주와 같고, 번호로 되돌리면 같은 기둥', () => {
  for (const d of ['1900-02-05', '1985-11-02', '1990-05-15', '2000-01-01', '2026-11-30']) {
    const p = fourPillars({ date: d }).day, idx = dayPillarIndex(d);
    assert.ok(idx >= 0 && idx < 60);
    assert.deepEqual([pillarOf(idx).stem, pillarOf(idx).branch, pillarOf(idx).hanja], [p.stem, p.branch, p.hanja]);
  }
});

test('궁합 카드: 천간합·일지·부족한 기운, 점수 없음, 금지어 없음', () => {
  const c = compatCard(me, park); // 乙巳: 乙庚 합, 목은 내게 0개
  assert.match(c.lines[0], /^서로 끌리는 조합/);
  assert.ok(c.lines.some(l => /목 기운/.test(l)));
  assert.equal(c.score, undefined);
  for (const l of c.lines) assert.doesNotMatch(l, FORBIDDEN);
  assert.match(c.note, /과학적 근거/);
  // 일지 충: 내 일지 辰과 충인 戌 일지(甲戌 = 10)
  const chung = compatCard(me, { id: 'x', name: 'x', pillar: 10 });
  assert.ok(chung.lines.some(l => /글로 정리/.test(l)));
});

test('시간 찾기: 평일·업무 시간·빈 시간만, 서로 다른 날, 같은 조건이면 충 없는 시간 우선, 같은 입력은 같은 답', () => {
  const busy = [{ start: '2026-12-01T00:00:00Z', end: '2026-12-01T09:00:00Z' }]; // 12/1 9~18시 전부 막음
  const o = findTimes(me, park, { kind: 'negotiation', durationMinutes: 60, from: '2026-11-30', events: busy });
  assert.equal(o.length, 3);
  assert.equal(new Set(o.map(x => x.date)).size, 3);
  for (const x of o) {
    const kst = new Date(Date.parse(x.start) + 9 * 3600e3);
    assert.ok(kst.getUTCHours() >= 9 && kst.getUTCHours() <= 17);
    assert.ok(![0, 6].includes(kst.getUTCDay()));
    assert.notEqual(x.date, '2026-12-01');
    // 빈 날이라 앞뒤 여유·점심 피하기가 모두 되는 시간이 있고, 그중에서 충 없는 날이 골라져요.
    assert.equal(x.real, 5);
    assert.ok(x.noChung, x.saju);
    const day = fourPillars({ date: x.date }).day.branch;
    assert.notEqual(branchRelation(day, pillarOf(park.pillar).branch), 'chung');
    assert.match(x.reason, /앞뒤 15분 여유/);
  }
  assert.deepEqual(findTimes(me, park, { kind: 'negotiation', durationMinutes: 60, from: '2026-11-30', events: busy }), o);
  assert.deepEqual(Object.keys(FIT).sort(), [...KINDS].sort());
});

test('시간 찾기: 현실 조건이 사주보다 먼저(여유 없는 시간은 사주가 좋아도 뒤로)', () => {
  // 10일 동안 매일 10~11시, 14~15시에 일정. 그러면 9시(뒤 여유 없음), 11시(앞 여유 없음), 13시(뒤 여유 없음), 15시(앞 여유 없음)는 밀리고
  // 16시처럼 앞뒤가 빈 시간이 먼저 와야 해요.
  const busy = [];
  for (let d = 1; d <= 20; d++) {
    const date = new Date(Date.UTC(2026, 11, d)).toISOString().slice(0, 10);
    busy.push({ start: `${date}T01:00:00Z`, end: `${date}T02:00:00Z` }, { start: `${date}T05:00:00Z`, end: `${date}T06:00:00Z` });
  }
  const o = findTimes(me, park, { kind: 'negotiation', durationMinutes: 60, from: '2026-11-30', events: busy });
  assert.equal(o.length, 3);
  for (const x of o) {
    const s = Date.parse(x.start), e = s + 3600e3, pad = PREP_MIN * 60e3;
    assert.ok(!busy.some(b => s - pad < Date.parse(b.end) && Date.parse(b.start) < e + pad), `${x.start} 앞뒤 여유`);
    assert.notEqual(x.hour, 12);
  }
  // 어떤 날이든 사주 점수를 0으로 바꿔도(=사주 없이) 현실 점수 순서는 같아요: 고른 시간의 현실 점수가 남은 어떤 시간보다 낮지 않음.
  assert.ok(o.every(x => x.real === 5));
});

test('시간 찾기: 식사 자리는 12시를 먼저, 사주로 갈랐으면 이유에 밝힘', () => {
  const o = findTimes(me, park, { kind: 'meal', durationMinutes: 60, from: '2026-11-30' });
  assert.ok(o.every(x => x.hour === 12), o.map(x => x.hour).join());
  assert.ok(o.every(x => /점심 자리/.test(x.reason)));
  for (const x of o) {
    if (x.sajuDecided) assert.match(x.reason, /같은 조건 중 사주로 고름/);
    else assert.doesNotMatch(x.reason, /사주/);
  }
  // 60분이 넘는 식사도 12시 시작이 먼저예요(앞당긴 시작이 점심 자리로 잡히지 않음).
  for (const d of [90, 240]) {
    const m = findTimes(me, park, { kind: 'meal', durationMinutes: d, from: '2026-11-30' });
    assert.ok(m.length && m.every(x => x.hour === 12), `${d}분: ${m.map(x => x.hour).join()}`);
  }
  // 일반 자리는 점심시간을 피해요.
  const n = findTimes(me, park, { kind: 'first', durationMinutes: 60, from: '2026-11-30' });
  assert.ok(n.every(x => x.hour !== 12 && !(x.hour < 13 && x.hour + 1 > 12)));
});

test('미팅 카드: 상대가 연결되면 상대 한 줄', () => {
  const c = meetingAdvice(me, { title: '단가 협상', start: '2026-12-03T05:00:00Z' }, park);
  assert.equal(c.person.name, '박 대표');
  assert.match(c.person.line, /서로 끌리는/);
});

test('사람 API: 생년월일은 저장하지 않음, 50명 제한, 지우면 일정 연결 해제, 시간 찾기로 승인 카드', async () => {
  const app = await createApp({ today: () => '2026-11-30' });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    assert.equal((await post('/api/people', { name: '박 대표', date: '1985-11-02' })).status, 400); // 확인 체크 없음
    assert.equal((await post('/api/people', { name: '', date: '1985-11-02', consent: true })).status, 400);
    const add = await post('/api/people', { name: '박 대표', date: '1985-11-02', consent: true });
    assert.equal(add.status, 200);
    assert.equal(add.body.compat, null); // 내 프로필 없음
    const id = add.body.person.id;
    const stored = await app.users.read('local', 'people');
    assert.equal(JSON.stringify(stored).includes('1985'), false);
    assert.deepEqual(Object.keys(stored[0]).sort(), ['createdAt', 'id', 'name', 'pillar']);
    assert.equal((await post(`/api/people/${id}/times`, { kind: 'negotiation' })).status, 400); // 내 프로필 먼저
    await post('/api/profile', { ...me, consent: true });
    assert.match((await (await fetch(`${base}/api/people/${id}`)).json()).summary, /서로 끌리는/);
    assert.equal((await fetch(`${base}/api/people/nope`)).status, 404);
    const t = await post(`/api/people/${id}/times`, { kind: 'negotiation', durationMinutes: 60, propose: true });
    assert.equal(t.status, 200);
    assert.equal(t.body.proposal.options.length, 3);
    assert.equal(t.body.proposal.personId, id);
    const ev = await post(`/api/proposals/${t.body.proposal.id}/approve`, { option: 0 });
    assert.equal(ev.body.event.personId, id);
    const adv = await (await fetch(`${base}/api/events/${ev.body.event.id}/advice`)).json();
    assert.equal(adv.person.name, '박 대표');
    assert.equal((await post(`/api/events/${ev.body.event.id}/meta`, { personId: 'p_other' })).status, 400);
    assert.equal((await post(`/api/people/${id}/delete`, {})).status, 200);
    assert.equal((await app.openUser('local')).schedule.get(ev.body.event.id).personId, undefined);
    for (let i = 0; i < 50; i++) await post('/api/people', { name: `사람${i}`, date: '1990-01-01', consent: true });
    assert.match((await post('/api/people', { name: '51번째', date: '1990-01-01', consent: true })).body.error, /50명/);
  } finally { await new Promise(r => srv.close(r)); }
});
