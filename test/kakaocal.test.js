import test from 'node:test';
import assert from 'node:assert/strict';
import { createKakaoCal, toKakaoEvent, CAL_NAME } from '../server/kakaocal.js';
import { memoryStore } from '../server/store.js';
import { createUsers } from '../server/users.js';

test('톡캘린더 일정 모양: 5분 단위, 하루 종일 형식, 제목 50자', () => {
  const a = toKakaoEvent({ title: '투자사 미팅', start: '2026-12-02T01:03:20Z', end: '2026-12-02T01:57:00Z' });
  assert.deepEqual(a, { title: '투자사 미팅', time: { start_at: '2026-12-02T01:00:00Z', end_at: '2026-12-02T02:00:00Z', time_zone: 'Asia/Seoul', all_day: false, lunar: false } });
  // 끝이 시작과 같으면 5분짜리로
  assert.equal(toKakaoEvent({ title: 'x', start: '2026-12-02T01:00:00Z', end: '2026-12-02T01:00:00Z' }).time.end_at, '2026-12-02T01:05:00Z');
  // 하루 종일: 한국 날짜 기준, 끝은 다음 날 0시
  const d = toKakaoEvent({ title: '워크숍', allDay: true, start: '2026-12-02T15:00:00Z', end: '2026-12-02T15:00:00Z' });
  assert.deepEqual([d.time.start_at, d.time.end_at, d.time.all_day], ['2026-12-03T00:00:00Z', '2026-12-04T00:00:00Z', true]);
  const long = toKakaoEvent({ title: '가'.repeat(60), start: '2026-12-02T01:00:00Z' }).title;
  assert.equal(Array.from(long).length, 50);
  assert.ok(long.endsWith('…'));
});

/** 카카오 서버 흉내: 토큰, 캘린더, 일정 */
function fakeKakao() {
  const k = { calls: [], events: new Map(), calendars: [], seq: 0, access: 'ACCESS-TOKEN-1', refreshed: 0, expireNext: false };
  k.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {};
    k.calls.push(`${init.method ?? 'GET'} ${u.pathname}`);
    const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    if (u.pathname === '/oauth/token') {
      if (body.grant_type === 'authorization_code') { assert.equal(body.code, 'CODE'); assert.equal(body.client_secret, 'cs'); return json(200, { access_token: k.access, expires_in: 43199, refresh_token: 'REFRESH-TOKEN-1', refresh_token_expires_in: 5184000, scope: 'talk_calendar' }); }
      assert.equal(body.refresh_token, 'REFRESH-TOKEN-1'); k.refreshed++; k.access = `ACCESS-TOKEN-${k.refreshed + 1}`; return json(200, { access_token: k.access, expires_in: 43199 });
    }
    const auth = init.headers?.authorization;
    if (k.expireNext) { k.expireNext = false; return json(401, { code: -401 }); }
    if (auth !== `Bearer ${k.access}`) return json(401, { code: -401 });
    if (u.pathname === '/v2/api/calendar/calendars') return json(200, { calendars: k.calendars });
    if (u.pathname === '/v2/api/calendar/create/calendar') { const id = `user_${++k.seq}`; k.calendars.push({ id, name: body.name }); return json(200, { calendar_id: id }); }
    if (u.pathname === '/v2/api/calendar/delete/calendar') { k.calendars = k.calendars.filter(c => c.id !== u.searchParams.get('calendar_id')); return json(200, { calendar_id: u.searchParams.get('calendar_id') }); }
    if (u.pathname === '/v2/api/calendar/create/event') { const id = `ev${++k.seq}`; k.events.set(id, { cal: body.calendar_id, ...JSON.parse(body.event) }); return json(200, { event_id: id }); }
    if (u.pathname === '/v2/api/calendar/update/event/host') { if (!k.events.has(body.event_id)) return json(400, { code: -2 }); k.events.set(body.event_id, { ...k.events.get(body.event_id), ...JSON.parse(body.event) }); return json(200, { event_id: body.event_id }); }
    if (u.pathname === '/v2/api/calendar/delete/event') { k.events.delete(u.searchParams.get('event_id')); return json(200, { event_id: u.searchParams.get('event_id') }); }
    return json(404, {});
  };
  return k;
}

test('톡캘린더 연결: 동의 → 서브 캘린더 → 앱 일정만 넣기 → 바뀌면 고치고 사라지면 지우기 → 끊기', async () => {
  const store = memoryStore(), users = createUsers(store), k = fakeKakao();
  let t = Date.parse('2026-12-01T00:00:00Z');
  const cal = createKakaoCal({ store, users, secret: 's'.repeat(32), config: { clientId: 'rest', clientSecret: 'cs' }, base: 'https://ttemachim.vercel.app', fetch: k.fetch, now: () => t });
  const uid = 'u_aaaaaaaaaaaa';
  await assert.rejects(cal.start(uid, false), /체크/);
  const { location } = await cal.start(uid, true);
  const au = new URL(location);
  assert.equal(au.origin + au.pathname, 'https://kauth.kakao.com/oauth/authorize');
  assert.equal(au.searchParams.get('scope'), 'talk_calendar');
  assert.equal(au.searchParams.get('redirect_uri'), 'https://ttemachim.vercel.app/auth/kakao/callback');
  const state = au.searchParams.get('state');

  // 다른 사람 세션으로는 끝낼 수 없음, state는 한 번만
  const saved = await cal.claim(state);
  assert.equal(await cal.claim(state), null);
  const back = new URL(`https://ttemachim.vercel.app/auth/kakao/callback?code=CODE&state=${state}`);
  await assert.rejects(cal.finish(saved, 'u_bbbbbbbbbbbb', back, []), /다른 계정/);

  const events = [
    { id: 'ev_1', title: '투자사 미팅', start: '2026-12-02T01:00:00Z', end: '2026-12-02T02:00:00Z' },
    { id: 'ext_1', title: 'A사 미팅', start: '2026-12-02T05:00:00Z', end: '2026-12-02T06:00:00Z', source: { feed: 'cal_1', name: '구글' } },
    { id: 'ev_old', title: '지난 일정', start: '2026-11-20T01:00:00Z', end: '2026-11-20T02:00:00Z' },
    { id: 'ev_far', title: '석 달 뒤', start: '2027-03-01T01:00:00Z', end: '2027-03-01T02:00:00Z' }
  ];
  const r = await cal.finish(saved, uid, back, events);
  assert.deepEqual(r, { done: 1, error: null });
  assert.deepEqual(k.calendars.map(c => c.name), [CAL_NAME]);
  assert.deepEqual([...k.events.values()].map(e => [e.title, e.cal]), [['투자사 미팅', k.calendars[0].id]]);
  // 토큰은 그대로 저장되지 않음
  assert.doesNotMatch(JSON.stringify(await users.read(uid, 'kakaocal')), /ACCESS-TOKEN|REFRESH-TOKEN/);
  let st = await cal.status(uid);
  assert.deepEqual([st.connected, st.count, st.lastError], [true, 1, null]);

  // 같은 내용이면 아무 호출도 하지 않음(저장할 때마다 불림)
  const before = k.calls.length;
  assert.deepEqual(await cal.sync(uid, events), { done: 0, error: null });
  assert.equal(k.calls.length, before);

  // 새 일정은 만들고, 시간이 바뀌면 고치고, 때마침에서 사라지면 지움
  const next = [{ ...events[0], start: '2026-12-02T03:00:00Z', end: '2026-12-02T04:00:00Z' }, { id: 'ev_2', title: '팀 점심', start: '2026-12-03T03:00:00Z', end: '2026-12-03T04:00:00Z' }];
  assert.deepEqual(await cal.sync(uid, next), { done: 2, error: null });
  assert.deepEqual([...k.events.values()].map(e => `${e.title} ${e.time.start_at}`).sort(), ['투자사 미팅 2026-12-02T03:00:00Z', '팀 점심 2026-12-03T03:00:00Z']);
  assert.deepEqual(await cal.sync(uid, [next[1]]), { done: 1, error: null });
  assert.deepEqual([...k.events.values()].map(e => e.title), ['팀 점심']);

  // 카카오에서 사용자가 지운 일정은 다시 만듦
  k.events.clear();
  assert.deepEqual(await cal.sync(uid, [{ ...next[1], title: '팀 점심(장소 변경)' }]), { done: 1, error: null });
  assert.deepEqual([...k.events.values()].map(e => e.title), ['팀 점심(장소 변경)']);

  // 액세스 토큰이 끝나 가면 리프레시, 401이면 한 번 갱신 후 다시
  t += 13 * 3600e3;
  assert.deepEqual(await cal.sync(uid, [{ ...next[1], start: '2026-12-03T05:00:00Z', end: '2026-12-03T06:00:00Z' }]), { done: 1, error: null });
  assert.equal(k.refreshed, 1);
  k.expireNext = true;
  assert.deepEqual(await cal.sync(uid, [{ ...next[1], start: '2026-12-03T07:00:00Z', end: '2026-12-03T08:00:00Z' }]), { done: 1, error: null });
  assert.equal(k.refreshed, 2);

  // 끊기(캘린더째 지우기)
  const off = await cal.disconnect(uid, true);
  assert.equal(off.connected, false);
  assert.equal(k.calendars.length, 0);
  assert.equal(await users.read(uid, 'kakaocal'), null);
  assert.equal(await cal.sync(uid, events), null);
});

test('연결한 적 없으면 아무것도 하지 않고, 키가 없으면 쓸 수 없음', async () => {
  const store = memoryStore(), users = createUsers(store);
  const off = createKakaoCal({ store, users, config: undefined, base: 'https://x' });
  assert.deepEqual(await off.status('u_aaaaaaaaaaaa'), { available: false, connected: false });
  await assert.rejects(off.start('u_aaaaaaaaaaaa', true), /준비/);
  const on = createKakaoCal({ store, users, config: { clientId: 'rest' }, base: 'https://x', fetch: () => { throw new Error('부르면 안 됨'); } });
  assert.equal(await on.sync('u_aaaaaaaaaaaa', [{ id: 'ev_1', title: 'a', start: '2030-01-01T00:00:00Z' }]), null);
});

test('앱 연결: 로그인한 사람만, 카카오 로그인과 같은 돌아올 주소, 연결 후 일정이 들어감', async () => {
  const { createServer } = await import('node:http');
  const { createApp } = await import('../server/app.js');
  const k = fakeKakao();
  const srv = createServer((req, res) => app.handle(req, res));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const app = await createApp({ today: () => '2026-12-01', publicUrl: base, ownerPassword: 'owner-pass-1234', secret: 's'.repeat(32), social: { kakao: { clientId: 'rest', clientSecret: 'cs' } }, fetch: k.fetch });
  try {
    const login = await fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=owner-pass-1234&next=/' });
    const cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith('tm_session='));
    assert.ok(cookie);
    const soon = new Date(Date.now() + 864e5), iso = ms => new Date(ms).toISOString();
    await app.users.write('owner', 'schedule', { events: [{ id: 'ev_1', title: '팀 점심', start: iso(soon), end: iso(+soon + 3600e3) }], proposals: [] });
    const post = (p, body) => fetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) });
    assert.deepEqual(await (await fetch(`${base}/api/kakaocal`, { headers: { cookie } })).json(), { available: true, connected: false });
    assert.equal((await post('/api/kakaocal/connect', {})).status, 400);
    const to = new URL((await (await post('/api/kakaocal/connect', { consent: true })).json()).location);
    const state = to.searchParams.get('state');
    // 로그인하지 않은 브라우저로 돌아오면 연결하지 않음
    const anon = await fetch(`${base}/auth/kakao/callback?code=CODE&state=${state}`, { redirect: 'manual' });
    assert.match(decodeURIComponent(anon.headers.get('location')), /#kakaocal=연결 요청이 만료/);
    const to2 = new URL((await (await post('/api/kakaocal/connect', { consent: true })).json()).location);
    const back = await fetch(`${base}/auth/kakao/callback?code=CODE&state=${to2.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie } });
    assert.equal(back.headers.get('location'), '/#kakaocal=ok');
    assert.deepEqual([...k.events.values()].map(e => e.title), ['팀 점심']);
    const st = await (await fetch(`${base}/api/kakaocal`, { headers: { cookie } })).json();
    assert.deepEqual([st.connected, st.count], [true, 1]);
    // 승인하면 저장 직후 톡캘린더에도 들어감
    const sched = await app.users.read('owner', 'schedule');
    sched.proposals.push({ id: 'prop_1', status: 'pending', title: '투자사 미팅', durationMinutes: 60, counterpart: null, options: [{ start: iso(+soon + 2 * 864e5), end: iso(+soon + 2 * 864e5 + 3600e3), reason: '', conflicts: [] }], createdAt: iso(Date.now()) });
    await app.users.write('owner', 'schedule', sched);
    assert.equal((await post('/api/proposals/prop_1/approve', { option: 0 })).status, 200);
    assert.deepEqual([...k.events.values()].map(e => e.title).sort(), ['투자사 미팅', '팀 점심']);
    assert.equal((await post('/api/kakaocal/disconnect', {})).status, 200);
    assert.equal(k.events.size, 2); // 기본은 남겨 둠
    assert.equal((await (await fetch(`${base}/api/kakaocal`, { headers: { cookie } })).json()).connected, false);
    // 안드로이드 앱: 앱 토큰으로 시작하고, 로그인 없는 시스템 브라우저에서 돌아와도 연결한 뒤 ttemachim://로 앱에 돌려보냄
    const tok = (await (await fetch(`${base}/api/app/password`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify({ password: 'owner-pass-1234' }) })).json()).token;
    const appTo = new URL((await (await fetch(`${base}/api/kakaocal/connect`, { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify({ consent: true, app: true }) })).json()).location);
    const appBack = await fetch(`${base}/auth/kakao/callback?code=CODE&state=${appTo.searchParams.get('state')}`, { redirect: 'manual' });
    assert.equal(appBack.status, 302);
    assert.equal(appBack.headers.get('location'), 'ttemachim://kakaocal?msg=ok');
    assert.equal((await (await fetch(`${base}/api/kakaocal`, { headers: { cookie } })).json()).connected, true);
  } finally { srv.close(); srv.closeAllConnections(); }
});
