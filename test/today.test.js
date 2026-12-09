// 나만의 오늘의 결, 궁합 맛보기, 프로필 API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { THEMES, personalToday, compatTaste, branchRelation, supportElement } from '../src/content/today.js';
import { natalChart, TEN_GODS } from '../src/engine/chart.js';
import { createApp } from '../server/app.js';

const FORBIDDEN = /망한|절대|반드시|최악|큰일|불행|죽/;

test('문장 틀: 십신 10개 모두 문장 3개, 단정·불안 표현 없음', () => {
  assert.deepEqual(Object.keys(THEMES).sort(), [...TEN_GODS].sort());
  for (const [god, t] of Object.entries(THEMES)) {
    assert.equal(t.lines.length, 3, god);
    for (const l of t.lines) assert.doesNotMatch(l, FORBIDDEN, `${god}: ${l}`);
    assert.ok(['calm', 'happy', 'caution', 'thinking'].includes(t.mood));
  }
});

test('합·충: 육충 6쌍, 육합 6쌍, 순서 무관', () => {
  assert.equal(branchRelation(0, 6), 'chung'); // 子午
  assert.equal(branchRelation(6, 0), 'chung');
  assert.equal(branchRelation(5, 11), 'chung'); // 巳亥
  assert.equal(branchRelation(0, 1), 'hap'); // 子丑
  assert.equal(branchRelation(11, 2), 'hap'); // 亥寅
  assert.equal(branchRelation(0, 4), null);
  let chung = 0, hap = 0;
  for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) { const r = branchRelation(a, b); if (r === 'chung') chung++; if (r === 'hap') hap++; }
  assert.deepEqual([chung, hap], [6, 6]);
});

test('오늘의 결: 사람마다 다르고, 날마다 문장이 돌고, 근거가 붙는다', () => {
  const a = { date: '1990-05-15', time: '10:30', gender: 'male' };
  const b = { date: '1985-11-02', time: '22:10', gender: 'female' };
  const ta = personalToday(a, '2026-11-30'), tb = personalToday(b, '2026-11-30');
  assert.equal(ta.why.dayPillar, tb.why.dayPillar); // 같은 날 일진
  assert.notEqual(`${ta.why.tenGod}${ta.color.element}`, `${tb.why.tenGod}${tb.color.element}`); // 해석은 사람마다
  assert.ok(THEMES[ta.why.tenGod].lines.includes(ta.headline));
  assert.match(ta.why.colorReason, /색이에요\.$/);
  // 60일 동안 같은 십신이 다시 나오면 문장이 바뀌는 날이 있다
  const lines = new Set();
  for (let i = 0; i < 60; i++) lines.add(personalToday(a, new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10)).headline);
  assert.ok(lines.size >= 15, `${lines.size}`);
});

test('오늘의 색: 가장 적은 오행, 동률이면 인성 먼저', () => {
  const c = natalChart({ date: '1990-05-15', time: '10:30' }); // 庚午 辛巳 庚辰 辛巳: 금4 화3 토1, 목·수 0
  assert.deepEqual(c.elements, { wood: 0, fire: 3, earth: 1, metal: 4, water: 0 });
  // 일간 庚(금)의 인성은 토인데 토는 1이라 동률(0)이 아님 -> 목·수 중 순서상 목
  assert.equal(supportElement(c), 'wood');
});

test('궁합 맛보기: 일간 관계와 천간합, 상대 정보는 받기만 한다', () => {
  const me = { date: '1990-05-15', time: '10:30' }; // 일간 庚
  const r = compatTaste(me, '1990-05-16'); // 辛
  assert.equal(r.me.element, 'metal');
  assert.match(r.line, /비슷한 결/);
  assert.match(r.note, /과학적 근거/);
  // 乙庚 합: 庚 일간 + 乙 일간인 날
  let found = false;
  for (let i = 0; i < 10 && !found; i++) {
    const d = new Date(Date.UTC(1990, 4, 15 + i)).toISOString().slice(0, 10);
    const x = compatTaste(me, d);
    if (x.other.stem === 1) { assert.match(x.line, /^서로 끌리는 조합/); found = true; }
  }
  assert.ok(found);
});

test('프로필 API: 입력 확인, 동의 필수, 저장 후 오늘의 결과 명식', async () => {
  const app = await createApp({ today: () => '2026-11-30' });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    assert.equal((await (await fetch(`${base}/api/state`)).json()).personal, null);
    assert.equal((await fetch(`${base}/api/chart`)).status, 404);
    assert.equal((await post('/api/profile', { date: '1990-05-15' })).status, 400); // 동의 없음
    assert.match((await post('/api/profile', { date: '1899-01-01', consent: true })).body.error, /1900년/);
    assert.equal((await post('/api/profile', { date: '1990-02-30', consent: true })).status, 400);
    assert.equal((await post('/api/profile', { date: '2030-01-01', consent: true })).status, 400);
    const ok = await post('/api/profile', { date: '1990-05-15', time: '10:30', gender: 'male', consent: true, extra: 'x' });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.profile, { date: '1990-05-15', time: '10:30', gender: 'male', dayRollover: 'midnight', calendar: 'solar', lunar: null });
    // 음력으로 넣으면 서버가 양력으로 바꿔 계산하고, 넣은 음력도 남긴다
    const lunar = await post('/api/profile', { calendar: 'lunar', lunar: { year: 1990, month: 4, day: 21 }, time: '10:30', gender: 'male', consent: true });
    assert.equal(lunar.status, 200);
    assert.deepEqual(lunar.body.profile, { date: '1990-05-15', time: '10:30', gender: 'male', dayRollover: 'midnight', calendar: 'lunar', lunar: { year: 1990, month: 4, day: 21, leap: false } });
    assert.match((await post('/api/profile', { calendar: 'lunar', lunar: { year: 1990, month: 4, day: 21, leap: true }, consent: true })).body.error, /윤4월이 없어요/);
    assert.match((await post('/api/compat', { calendar: 'lunar', lunar: { year: 1990, month: 5, day: 31 } })).body.error, /일까지 있어요/);
    assert.ok(ok.body.personal.headline);
    const chart = await (await fetch(`${base}/api/chart`)).json();
    assert.equal(chart.pillars.length, 4);
    assert.equal(chart.daeun.list.length, 10);
    const stored = await app.users.read('local', 'profile');
    assert.equal(stored.extra, undefined);
    assert.ok(stored.consentAt);
    const c = await post('/api/compat', { date: '1988-03-03' });
    assert.equal(c.status, 200);
    assert.ok(c.body.line);
  } finally { await new Promise(r => srv.close(r)); }
});
