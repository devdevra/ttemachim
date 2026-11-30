// 자주 만나는 사람: 최소 저장, 궁합 카드, 함께 만날 시간 찾기, API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fourPillars } from '../src/engine/pillars.js';
import { dayPillarIndex, pillarOf, compatCard, findTimes, FIT } from '../src/content/people.js';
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

test('시간 찾기: 평일·업무 시간·빈 시간만, 서로 다른 날, 충 없는 시간 우선, 같은 입력은 같은 답', () => {
  const busy = [{ start: '2026-12-01T00:00:00Z', end: '2026-12-01T09:00:00Z' }]; // 12/1 9~18시 전부 막음
  const o = findTimes(me, park, { kind: 'negotiation', durationMinutes: 60, from: '2026-11-30', events: busy });
  assert.equal(o.length, 3);
  assert.equal(new Set(o.map(x => x.date)).size, 3);
  for (const x of o) {
    const kst = new Date(Date.parse(x.start) + 9 * 3600e3);
    assert.ok(kst.getUTCHours() >= 9 && kst.getUTCHours() <= 17);
    assert.ok(![0, 6].includes(kst.getUTCDay()));
    assert.notEqual(x.date, '2026-12-01');
    assert.ok(x.noChung, x.reason);
    const day = fourPillars({ date: x.date }).day.branch;
    assert.notEqual(branchRelation(day, pillarOf(park.pillar).branch), 'chung');
  }
  assert.deepEqual(findTimes(me, park, { kind: 'negotiation', durationMinutes: 60, from: '2026-11-30', events: busy }), o);
  assert.deepEqual(Object.keys(FIT).sort(), [...KINDS].sort());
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
