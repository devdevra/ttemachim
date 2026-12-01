// 4단계: 타로 덱과 결정적 뽑기, 신년운세, API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { DECK, draw, dailyTarot, meetingTarot, REVERSED_RATE } from '../src/content/tarot.js';
import { yearlyFortune, solarMonths, fortuneYearFor, AREA_LINES, YEAR_THEME } from '../src/content/fortune.js';
import { createApp } from '../server/app.js';

const FORBIDDEN = /망한|절대|반드시|최악|큰일|불행|죽는|죽을/;
const me = { date: '1990-05-15', time: '10:30', gender: 'male' }; // 庚辰일, 庚午년

test('덱: 78장, id가 겹치지 않고, 모든 문장에 금지어가 없다', () => {
  assert.equal(DECK.length, 78);
  assert.equal(new Set(DECK.map(c => c.id)).size, 78);
  assert.equal(DECK.filter(c => c.arcana === 'major').length, 22);
  for (const c of DECK) for (const side of ['upright', 'reversed']) {
    assert.ok(c[side].keyword && c[side].line.endsWith('요.'), `${c.id} ${side}`);
    assert.doesNotMatch(c[side].line, FORBIDDEN);
  }
  const lines = DECK.flatMap(c => [c.upright.line, c.reversed.line]);
  assert.equal(new Set(lines).size, lines.length, '같은 문장이 두 번 쓰이지 않는다');
});

test('뽑기: 같은 시드는 같은 카드, 세 장은 서로 다름, 역방향 비율은 30% 근처', () => {
  assert.deepEqual(dailyTarot('u1', '2026-12-01'), dailyTarot('u1', '2026-12-01'));
  assert.notDeepEqual(dailyTarot('u1', '2026-12-01').card.id + dailyTarot('u1', '2026-12-02').card.id + dailyTarot('u1', '2026-12-03').card.id, dailyTarot('u2', '2026-12-01').card.id.repeat(3));
  const m = meetingTarot('u1', { id: 'e1', title: '단가 협상' });
  assert.deepEqual(m.cards.map(c => c.position), ['상황', '조언', '주의']);
  assert.equal(new Set(m.cards.map(c => c.id)).size, 3);
  let rev = 0; const n = 4000;
  for (let i = 0; i < n; i++) rev += draw(`s${i}`)[0].reversed;
  assert.ok(Math.abs(rev / n - REVERSED_RATE) < 0.03, String(rev / n));
});

test('절기 달: 2027 입춘은 2월 4일 10:46(KST), 12달이 끊김 없이 이어진다', () => {
  const ms = solarMonths(2027);
  assert.equal(ms.length, 12);
  assert.equal(ms[0].startAt.slice(0, 16), '2027-02-04T01:46'); // UTC = KST 10:46
  assert.deepEqual(ms.map(m => m.pillar.hanja), ['壬寅', '癸卯', '甲辰', '乙巳', '丙午', '丁未', '戊申', '己酉', '庚戌', '辛亥', '壬子', '癸丑']);
  for (let i = 1; i < 12; i++) assert.equal(ms[i].start, ms[i - 1].end);
});

test('신년운세: 丁은 庚 일간에 정관, 未는 연지 午와 합, 戌월은 일지 辰과 충', () => {
  const f = yearlyFortune(me, 2027);
  assert.equal(f.hanja, '丁未');
  assert.equal(f.god, '정관');
  assert.equal(f.relation, 'hap');
  assert.equal(f.areas.length, 4);
  assert.ok(f.months.find(m => m.hanja === '庚戌').caution);
  assert.ok(f.goodMonths.length <= 3 && f.goodMonths.every(g => f.months.find(m => m.name === g.name).meetingFit));
  for (const g of Object.keys(YEAR_THEME)) for (const l of [YEAR_THEME[g], ...Object.values(AREA_LINES[g])]) assert.doesNotMatch(l, FORBIDDEN);
  assert.equal(f.score, undefined);
  assert.equal(fortuneYearFor('2026-11-30'), 2026);
  assert.equal(fortuneYearFor('2026-12-01'), 2027);
});

test('API: 오늘의 타로는 프로필 없이도, 신년운세는 프로필이 있어야, 일정 타로 세 장', async () => {
  const app = await createApp({ today: () => '2026-12-01' });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = async p => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
  try {
    const t = await get('/api/tarot/today');
    assert.equal(t.status, 200);
    assert.deepEqual((await get('/api/tarot/today')).body, t.body);
    assert.equal((await get('/api/fortune')).status, 400);
    await app.users.write('local', 'profile', { ...me, dayRollover: 'midnight' });
    const f = await get('/api/fortune');
    assert.equal(f.body.year, 2027);
    assert.equal((await get('/api/fortune?year=2030')).status, 400);
    const ctx = await app.openUser('local');
    const e = ctx.schedule.approve(ctx.schedule.propose({ title: '협상', durationMinutes: 60, options: [{ start: '2026-12-03T14:00:00+09:00', reason: 't' }] }).id, 0);
    await ctx.persist();
    assert.equal((await get(`/api/events/${e.id}/tarot`)).body.cards.length, 3);
    assert.equal((await get('/api/events/nope/tarot')).status, 404);
  } finally { await new Promise(r => srv.close(r)); }
});
