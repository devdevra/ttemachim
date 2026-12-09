// 미팅 카드와 아침 브리핑, 관련 API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { ATTITUDE, PREP, GROUPS, KINDS, inferMeta, meetingAdvice, dailyBriefing, kstParts } from '../src/content/meeting.js';
import { natalChart } from '../src/engine/chart.js';
import { createApp } from '../server/app.js';

const { Solar } = createRequire(import.meta.url)('lunar-javascript');
const FORBIDDEN = /망한|절대|반드시|최악|큰일|불행|죽|성사돼|보장/;
const me = { date: '1990-05-15', time: '10:30', gender: 'male' }; // 일간 庚, 일지 辰
const at = (date, hm) => new Date(Date.parse(`${date}T${hm}:00+09:00`)).toISOString();

test('문장 틀: 십신 5묶음 x 자리 5개 모두 문장 2개, 준비 문장 5개, 금지어 없음', () => {
  assert.deepEqual(Object.keys(ATTITUDE), GROUPS);
  for (const g of GROUPS) {
    assert.deepEqual(Object.keys(ATTITUDE[g]).sort(), [...KINDS].sort(), g);
    for (const k of KINDS) {
      assert.equal(ATTITUDE[g][k].length, 2, `${g}/${k}`);
      for (const l of ATTITUDE[g][k]) assert.doesNotMatch(l, FORBIDDEN, l);
    }
  }
  assert.deepEqual(Object.keys(PREP).sort(), [...KINDS].sort());
  for (const l of Object.values(PREP)) assert.doesNotMatch(l, FORBIDDEN);
});

test('자리 성격·격식 추정: 제목 낱말, 사용자가 고른 값 우선', () => {
  assert.deepEqual(inferMeta({ title: '개발자 면접' }), { kind: 'presentation', dress: 'formal', kindInferred: true, dressInferred: true });
  assert.equal(inferMeta({ title: 'A사 투자 미팅' }).dress, 'formal');
  assert.equal(inferMeta({ title: '단가 협상' }).kind, 'negotiation');
  assert.equal(inferMeta({ title: '팀 주간 회의' }).kind, 'internal');
  assert.equal(inferMeta({ title: '점심' }).dress, 'casual');
  assert.equal(inferMeta({ title: '김 대표', counterpart: '김' }).kind, 'first');
  assert.deepEqual(inferMeta({ title: '점심', kind: 'negotiation', dress: 'formal' }), { kind: 'negotiation', dress: 'formal', kindInferred: false, dressInferred: false });
});

test('미팅 시각의 시지: 벽시계 기준 경계와 lunar-javascript가 같다', () => {
  const branchAt = hm => meetingAdvice(me, { title: '회의', start: at('2026-12-02', hm) }).why.hourBranch;
  assert.equal(branchAt('22:59'), '亥');
  assert.equal(branchAt('23:00'), '子');
  assert.equal(branchAt('00:59'), '子');
  assert.equal(branchAt('01:00'), '丑');
  for (let m = 0; m < 24 * 60; m += 37) {
    const hm = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const theirs = Solar.fromYmdHms(2026, 12, 2, Math.floor(m / 60), m % 60, 0).getLunar().getEightChar().getTimeZhi();
    assert.equal(branchAt(hm), theirs, hm);
  }
});

test('미팅 카드: 관성 날은 인성 색, 다른 날은 오늘의 색, 충 시간에는 여유 문장', () => {
  // 庚 일간에게 丙丁(화)은 관성. 한 달을 돌며 관성 날과 아닌 날, 일지 辰과 충인 戌시(19~21시)를 봅니다.
  const chart = natalChart(me);
  let seenGwan = false, seenOther = false, seenChung = false;
  for (let i = 0; i < 30; i++) {
    const date = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
    for (const hm of ['09:00', '15:00', '19:30']) {
      const c = meetingAdvice(me, { title: '단가 협상', start: at(date, hm) });
      assert.equal(c.kind, 'negotiation');
      assert.ok(ATTITUDE[c.why.group].negotiation.includes(c.attitude));
      if (c.why.group === '관성') { assert.equal(c.outfit.accent.element, 'earth'); assert.equal(c.mood, 'caution'); seenGwan = true; }
      else { assert.equal(c.outfit.accent.element, 'water'); seenOther = true; } // 금이 강한 사주(받침 많음): 흘려보낼 식상·재성·관성 중 가장 얇은 수
      if (c.why.relation?.includes('충')) { assert.match(c.timing, /15분/); assert.equal(c.mood, 'caution'); seenChung = true; }
    }
  }
  assert.ok(seenGwan && seenOther && seenChung);
  assert.equal(chart.dayMaster.hanja, '庚');
});

test('프로필이 없으면 격식과 준비만 준다', () => {
  const c = meetingAdvice(null, { title: '개발자 면접', start: at('2026-12-02', '10:00') });
  assert.equal(c.needsProfile, true);
  assert.equal(c.attitude, null);
  assert.equal(c.outfit.accent, null);
  assert.match(c.outfit.line, /정장/);
  assert.ok(c.prep);
});

test('아침 브리핑: 가장 격식 높은 자리 기준 옷, 빠듯한 이동과 겹침, 빈 시간', () => {
  const d = '2026-12-02';
  const events = [
    { id: 'c', title: 'B사 점심', start: at(d, '12:00'), end: at(d, '13:00') },
    { id: 'a', title: '팀 주간 회의', start: at(d, '09:30'), end: at(d, '10:00') },
    { id: 'b', title: 'A사 투자 미팅', start: at(d, '10:10'), end: at(d, '11:00') },
    { id: 'd', title: '1:1', start: at(d, '12:30'), end: at(d, '13:00') },
    { id: 'x', title: '다른 날', start: at('2026-12-03', '10:00'), end: at('2026-12-03', '11:00') }
  ];
  const b = dailyBriefing(me, events, d);
  assert.deepEqual(b.cards.map(c => c.eventId), ['a', 'b', 'c', 'd']);
  assert.equal(b.outfit.basedOn.eventId, 'b');
  assert.equal(b.outfit.dress, 'formal');
  assert.ok(b.alerts.some(a => a.type === 'tight' && /10분/.test(a.text)));
  assert.ok(b.alerts.some(a => a.type === 'overlap'));
  assert.deepEqual(b.free, [{ from: '11:00', to: '12:00' }, { from: '13:00', to: '18:00' }]);
  const empty = dailyBriefing(me, [], d);
  assert.equal(empty.empty, true);
  assert.ok(empty.personal.headline);
  assert.equal(kstParts(at(d, '23:30')).date, d);
});

test('브리핑·미팅 API: 자기 일정만, 정해진 값만 저장', async () => {
  const app = await createApp({ today: () => '2026-12-02' });
  const ctx = await app.openUser('local');
  ctx.schedule.approve(ctx.schedule.propose({ title: '단가 협상', durationMinutes: 60, options: [{ start: '2026-12-02T14:00:00+09:00', reason: 't' }] }).id, 0);
  await ctx.persist();
  const id = ctx.schedule.snapshot().events.at(-1).id;
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    const br = await (await fetch(`${base}/api/briefing`)).json();
    assert.equal(br.cards.length, 1);
    assert.equal(br.cards[0].needsProfile, true);
    assert.equal((await fetch(`${base}/api/briefing?date=12-02`)).status, 400);
    assert.equal((await fetch(`${base}/api/events/nope/advice`)).status, 404);
    await post('/api/profile', { ...me, consent: true });
    const adv = await (await fetch(`${base}/api/events/${id}/advice`)).json();
    assert.equal(adv.kind, 'negotiation');
    assert.ok(adv.attitude);
    assert.equal((await post(`/api/events/${id}/meta`, { kind: 'party' })).status, 400);
    const set = await post(`/api/events/${id}/meta`, { kind: 'meal', dress: 'formal' });
    assert.equal(set.status, 200);
    assert.equal(set.body.kind, 'meal');
    assert.equal(set.body.kindInferred, false);
    assert.equal((await app.openUser('local')).schedule.get(id).dress, 'formal');
    const back = await post(`/api/events/${id}/meta`, { kind: null });
    assert.equal(back.body.kind, 'negotiation');
  } finally { await new Promise(r => srv.close(r)); }
});
