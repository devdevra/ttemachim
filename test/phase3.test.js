import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { personalToday } from '../src/content/today.js';
import { meetingAdvice } from '../src/content/meeting.js';
import { GROUP_PLAIN, dayReason, relationReason } from '../src/content/reason.js';
import { monthFlow } from '../src/content/month.js';
import { toGrid, regionGrid, validGrid, baseTimeFor, parseItems, dayWeather, atWeather, clothesTip, REGIONS } from '../src/content/weather.js';
import { morningMessage } from '../server/push.js';

const birth = { date: '1988-05-14', time: '09:30' };
const days = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10));

test('조언 근거 한 줄: 다섯 묶음과 합·충마다 쉬운 말 문장이 나옴', () => {
  const seen = new Set();
  for (const d of days('2026-12-01', 30)) {
    const me = personalToday(birth, d);
    const m = me.reasons.headline.match(/\(([^)]+)\)/);
    assert.ok(m && GROUP_PLAIN[m[1]] && me.reasons.headline.includes(GROUP_PLAIN[m[1]]), me.reasons.headline);
    seen.add(m[1]);
    assert.equal(me.reasons.sub, relationReason(me.relation, '오늘과'));
    if (me.relation) assert.match(me.reasons.sub, me.relation === 'hap' ? /맞아서\(합\)/ : /부딪혀서\(충\)/);
    assert.match(me.reasons.color, /(가장 적어서 채우는|힘을 보태는|흘려보낼|온기를 더하는|열을 식히는) .+ 색이에요\.$/);
  }
  assert.equal(seen.size, 5); // 열흘이면 십신이 한 바퀴
  assert.equal(dayReason('재성'), "오늘은 나에게 '돈과 성과를 다루는 날(재성)'이라 그래요.");
  assert.equal(relationReason(null), null);
});

test('미팅 카드 근거: 대화·옷·시간, 생일이 없으면 근거 없음', () => {
  const ev = { id: 'e1', title: '계약 협상', start: '2026-12-09T05:00:00.000Z', end: '2026-12-09T06:00:00.000Z' };
  assert.equal(meetingAdvice(null, ev).reasons, null);
  let timing = 0, pressured = 0;
  for (const d of days('2026-12-01', 20)) for (const h of ['01', '03', '05', '07', '09', '11']) {
    const c = meetingAdvice(birth, { ...ev, start: `${d}T${h}:00:00.000Z` });
    assert.match(c.reasons.attitude, new RegExp(`\\(${c.why.group}\\)`));
    assert.equal(!!c.reasons.timing, !!c.why.relation);
    if (c.reasons.timing) timing++;
    if (c.why.group === '관성') { pressured++; assert.match(c.reasons.outfit, /받쳐 주는/); } else assert.match(c.reasons.outfit, /(가장 적어서 채우는|힘을 보태는|흘려보낼|온기를 더하는|열을 식히는) .+ 색이에요\.$/);
  }
  assert.ok(timing > 0 && pressured > 0);
});

test('이번 달 흐름: 날 표시는 일정 탭과 같고, 절기 달이 바뀌는 날짜와 챙길 일정·빈 좋은 날', () => {
  const events = [
    { id: 'a', title: '주의 날 미팅', start: '2026-12-15T05:00:00.000Z', end: '2026-12-15T06:00:00.000Z' },
    { id: 'b', title: '지난 주의 날', start: '2026-12-03T05:00:00.000Z', end: '2026-12-03T06:00:00.000Z' },
    { id: 'c', title: '하루 종일', start: '2026-12-27T00:00:00.000Z', end: '2026-12-27T01:00:00.000Z', allDay: true, busy: false }
  ];
  const f = monthFlow(birth, '2026-12', events, '2026-12-10');
  const all = days('2026-12-01', 31);
  assert.deepEqual(f.good, all.filter(d => personalToday(birth, d).relation === 'hap'));
  assert.deepEqual(f.caution, all.filter(d => personalToday(birth, d).relation === 'chung'));
  assert.equal(f.terms.length, 2);
  assert.deepEqual([f.terms[0].from, f.terms[0].changes, f.terms[1].from, f.terms[1].changes], ['2026-12-01', false, '2026-12-07', true]); // 2026년 대설 12월 7일
  assert.ok(f.terms.every(t => t.line.includes(`(${t.group})`) && t.word));
  assert.deepEqual(f.watch.map(e => e.id), ['a']); // 지난 날과 하루 종일은 빠짐
  assert.ok(f.open.every(d => d >= '2026-12-10' && f.good.includes(d) && ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())));
  const hol = monthFlow(birth, '2026-12', [], '2026-12-01', d => (f.good.includes(d) ? '쉬는 날' : null));
  assert.deepEqual(hol.open, []);
  assert.throws(() => monthFlow(birth, '2026-13', [], '2026-12-01'), RangeError);
});

test('날씨: 격자 변환, 발표 시각, 문장 기준', () => {
  assert.deepEqual(toGrid(37.5665, 126.978), { nx: 60, ny: 127 }); // 서울
  assert.deepEqual(toGrid(35.1796, 129.0756), { nx: 98, ny: 76 }); // 부산
  assert.ok(REGIONS.length === 17 && REGIONS.every(r => { const g = regionGrid(r.id); return validGrid(g.nx, g.ny); }));
  assert.equal(regionGrid('nowhere'), null);
  assert.equal(validGrid(0, 10), false);
  assert.deepEqual(baseTimeFor(Date.parse('2026-12-01T00:10:00+09:00')), { baseDate: '20261130', baseTime: '2300' });
  assert.deepEqual(baseTimeFor(Date.parse('2026-12-01T05:10:00+09:00')), { baseDate: '20261201', baseTime: '0200' }); // 발표 뒤 15분 전에는 앞의 것
  assert.deepEqual(baseTimeFor(Date.parse('2026-12-01T05:20:00+09:00')), { baseDate: '20261201', baseTime: '0500' });

  const item = (t, category, fcstValue, d = '20261201') => ({ fcstDate: d, fcstTime: t, category, fcstValue: String(fcstValue) });
  const hours = parseItems([item('0900', 'TMP', 1), item('0900', 'POP', 20), item('1500', 'TMP', 3), item('1500', 'POP', 60), item('1500', 'PTY', 1), item('1800', 'TMP', -2), item('1800', 'POP', 70), item('1800', 'PTY', 3), item('1500', 'WSD', 2), { fcstDate: 'x' },
    item('1200', 'TMP', 10, '20261202'), item('1200', 'POP', 40, '20261202'), item('1200', 'PTY', 1, '20261202'), item('1200', 'TMP', 12, '20261203'), item('1200', 'POP', 0, '20261203')]);
  const d1 = dayWeather(hours, '2026-12-01', '서울');
  assert.equal(d1.line, '서울 낮 최고 3도, 오후 3시부터 눈 올 확률 70%예요. 우산을 챙기세요.');
  assert.deepEqual([d1.umbrella, d1.hi, d1.lo, d1.source], [true, 3, -2, '기상청']);
  assert.match(d1.clothes, /영하권/);
  assert.equal(dayWeather(hours, '2026-12-02', '서울').line, '서울 낮 최고 10도, 낮 12시쯤 비 올 수 있어요(40%).');
  assert.equal(dayWeather(hours, '2026-12-03', '서울').line, '서울 낮 최고 12도, 비 소식은 없어요.');
  assert.equal(dayWeather(hours, '2026-12-09', '서울'), null); // 예보 범위 밖
  const at = atWeather(hours, '2026-12-01T09:10:00.000Z', '서울'); // 한국 시각 18시
  assert.equal(at.line, '미팅 시각 무렵 서울 영하 2도, 눈 올 확률 70%예요. 우산을 챙기고 이동 시간을 넉넉히 잡으세요.');
  assert.equal(atWeather(hours, '2026-12-20T09:00:00.000Z', '서울'), null);
  assert.deepEqual([clothesTip(10), clothesTip(null)], [null, null]);
  assert.match(clothesTip(30), /더워요/);
  assert.match(morningMessage({ empty: true, date: '2026-12-01', personal: null, weather: d1 }).body, /우산을 챙기세요/);
});

async function serve(opts) {
  const app = await createApp({ today: () => '2026-12-01', ...opts });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const get = async p => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
  return { app, srv, post, get };
}

test('이번 달 API와 날씨 API: 키가 없으면 꺼짐, 있으면 지역을 정하고 브리핑·미팅 카드에 붙음, 실패해도 나머지는 나옴', async () => {
  const off = await serve({});
  try {
    assert.equal((await off.get('/api/month')).status, 400); // 생일 없음
    await off.post('/api/profile', { date: '1988-05-14', time: '09:30', consent: true });
    const m = await off.get('/api/month?ym=2026-12');
    assert.equal(m.status, 200); assert.equal(m.body.terms.length, 2);
    assert.equal((await off.get('/api/month?ym=2030-01')).status, 400);
    assert.deepEqual((await off.get('/api/weather')).body, { enabled: false });
    assert.equal((await off.post('/api/weather', { region: 'seoul' })).status, 404);
    const b = (await off.get('/api/briefing')).body;
    assert.deepEqual([b.weather, b.weatherSetup], [null, false]);
    const cal = (await off.get('/api/calendar?from=2026-12-01&days=31')).body.days;
    assert.ok(cal.every(d => typeof d.reason === 'string'));
  } finally { off.srv.close(); }

  let calls = 0, fail = false, lastUrl = '';
  const items = [];
  for (const h of ['09', '14', '15']) items.push({ fcstDate: '20261201', fcstTime: `${h}00`, category: 'TMP', fcstValue: '4' }, { fcstDate: '20261201', fcstTime: `${h}00`, category: 'POP', fcstValue: h === '09' ? '10' : '80' }, { fcstDate: '20261201', fcstTime: `${h}00`, category: 'PTY', fcstValue: h === '09' ? '0' : '1' });
  const fake = async url => { calls++; lastUrl = String(url); if (fail) throw new Error('down'); return new Response(JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: { item: items } } } }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const on = await serve({ kmaKey: 'abc+/=', fetch: fake });
  try {
    const st = (await on.get('/api/weather')).body;
    assert.deepEqual([st.enabled, st.region, st.regions.length], [true, null, 17]);
    assert.equal((await on.get('/api/briefing')).body.weatherSetup, true);
    assert.equal((await on.post('/api/weather', { region: 'mars' })).status, 400);
    assert.equal((await on.post('/api/weather', { nx: 999, ny: 1 })).status, 400);
    assert.equal((await on.post('/api/weather', { region: 'seoul' })).body.region.label, '서울');
    assert.deepEqual(await on.app.users.read('local', 'weather'), { nx: 60, ny: 127, label: '서울', id: 'seoul' });

    const b = (await on.get('/api/briefing')).body;
    assert.equal(b.weather.line, '서울 낮 최고 4도, 오후 2시부터 비 올 확률 80%예요. 우산을 챙기세요.');
    assert.equal(b.weatherSetup, false);
    assert.match(lastUrl, /serviceKey=abc%2B%2F%3D&/); assert.match(lastUrl, /nx=60&ny=127/);
    const ev = (await on.post('/api/events', { title: '김 대표 미팅', start: '2026-12-01T15:00:00+09:00', durationMinutes: 60 })).body.event;
    const adv = (await on.get(`/api/events/${ev.id}/advice`)).body;
    assert.equal(adv.weather.umbrella, true); assert.match(adv.weather.line, /비 올 확률 80%/);
    assert.equal(calls, 1); // 같은 격자·발표 시각은 한 번만 받음

    // 날씨는 AI 도구 결과와 내보내기에 들어가지 않음
    const state = (await on.get('/api/state')).body;
    assert.ok(!JSON.stringify(state.events).includes('weather'));

    // 기기에서 바꾼 격자: 격자 번호만 저장. 기상청이 죽어도 브리핑은 나옴
    assert.equal((await on.post('/api/weather', { nx: 98, ny: 76 })).body.region.label, '내 위치');
    assert.deepEqual(await on.app.users.read('local', 'weather'), { nx: 98, ny: 76, label: '내 위치' });
    fail = true;
    const down = await on.get('/api/briefing');
    assert.equal(down.status, 200); assert.equal(down.body.weather, null); assert.equal(down.body.empty, false);
    assert.equal((await on.post('/api/weather/clear', {})).body.region, null);
    assert.equal((await on.get('/api/briefing')).body.weatherSetup, true);
  } finally { on.srv.close(); }
});
