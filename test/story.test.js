// 스토리 스냅샷: 오늘의 자리(primary)와 장면(scene) 골든 테스트.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { pickPrimary, sceneOf, buildStorySnapshot, leadOf } from '../src/content/story.js';
import { morningMessage, meetingMessage } from '../server/push.js';
import { dailyBriefing, meetingAdvice } from '../src/content/meeting.js';
import { createApp } from '../server/app.js';

const D = '2026-12-02';
const at = (hm, date = D) => Date.parse(`${date}T${hm}:00+09:00`);
const iso = (hm, date = D) => new Date(at(hm, date)).toISOString();
const ev = (id, title, s, e, extra = {}) => ({ id, title, start: iso(s, extra.date), end: iso(e, extra.endDate ?? extra.date), ...extra });
const scene = (events, hm) => { const now = at(hm); return sceneOf(events, pickPrimary(events, now), now); };
const me = { date: '1990-05-15', time: '10:30', gender: 'male' };

// ── 장면 ──
test('장면 1: 일정 없는 날은 empty_day', () => {
  assert.equal(scene([], '09:00').scene, 'empty_day');
});

test('장면 2: 아침, 첫 일정까지 여유 있으면 morning', () => {
  assert.deepEqual(scene([ev('a', '단가 협상', '10:00', '11:00')], '08:00'), { scene: 'morning', reason: 'default', eventId: null });
});

test('장면 3: 13:40, 14:00 미팅 → 임박한 미팅 전', () => {
  assert.deepEqual(scene([ev('a', '단가 협상', '14:00', '15:00')], '13:40'), { scene: 'pre_meeting', reason: 'imminent', eventId: 'a' });
});

test('장면 4: 정확히 30분 전도 임박', () => {
  assert.equal(scene([ev('a', '팀 회의', '14:00', '15:00')], '13:30').reason, 'imminent');
});

test('장면 5: 핵심 자리가 60분 안이면 미팅 전(primary_soon)', () => {
  assert.deepEqual(scene([ev('a', 'A사 투자 미팅', '14:00', '15:00')], '13:15'), { scene: 'pre_meeting', reason: 'primary_soon', eventId: 'a' });
});

test('장면 6: 60분 안 일정이 핵심 자리가 아니면 morning', () => {
  const list = [ev('a', '주간 회의', '10:00', '10:30'), ev('b', 'A사 투자 미팅', '16:00', '17:00')];
  assert.equal(scene(list, '09:15').scene, 'morning');
});

test('장면 7: 미팅 중이면 in_meeting', () => {
  assert.deepEqual(scene([ev('a', '단가 협상', '14:00', '15:00')], '14:20'), { scene: 'in_meeting', reason: 'during', eventId: 'a' });
});

test('장면 8: 15:30, 마지막 미팅 뒤 메모 없음 → post_meeting', () => {
  assert.deepEqual(scene([ev('a', '단가 협상', '14:00', '15:00')], '15:30'), { scene: 'post_meeting', reason: 'no_memo', eventId: 'a' });
});

test('장면 9: 메모를 남겼거나 건너뛰었으면 미팅 후가 아님', () => {
  assert.equal(scene([ev('a', '단가 협상', '14:00', '15:00', { after: '좋았음' })], '15:30').scene, 'morning');
  assert.equal(scene([ev('a', '단가 협상', '14:00', '15:00', { afterSkip: true })], '15:30').scene, 'morning');
});

test('장면 10: 끝난 지 2시간이 지나면 미팅 후가 아님(2시간 정각은 포함)', () => {
  const list = [ev('a', '단가 협상', '11:00', '12:00')];
  assert.equal(scene(list, '14:00').scene, 'post_meeting');
  assert.equal(scene(list, '14:01').scene, 'morning');
});

test('장면 11: 메모 없는 미팅이 둘이면 가장 최근 것', () => {
  const list = [ev('a', '팀 회의', '13:00', '13:30'), ev('b', '단가 협상', '14:00', '15:00')];
  assert.equal(scene(list, '15:10').eventId, 'b');
});

test('장면 12: 임박한 미팅이 미팅 후보다 먼저', () => {
  const list = [ev('a', '팀 회의', '13:00', '14:00'), ev('b', '단가 협상', '14:20', '15:00')];
  assert.deepEqual(scene(list, '14:05'), { scene: 'pre_meeting', reason: 'imminent', eventId: 'b' });
});

test('장면 13: 미팅 중이 미팅 후보다 먼저', () => {
  const list = [ev('a', '팀 회의', '13:00', '14:00'), ev('b', '단가 협상', '14:00', '16:00')];
  assert.equal(scene(list, '14:40').scene, 'in_meeting');
});

test('장면 14: 17:30, 일정 다 끝나고 메모 정리됨 → evening', () => {
  const list = [ev('a', '단가 협상', '14:00', '15:00', { after: '정리' })];
  assert.deepEqual(scene(list, '17:30'), { scene: 'evening', reason: 'day_done', eventId: null });
});

test('장면 15: 17시 이후라도 메모 없는 방금 미팅이 있으면 미팅 후가 먼저', () => {
  assert.equal(scene([ev('a', '단가 협상', '16:00', '17:00')], '17:30').scene, 'post_meeting');
});

test('장면 16: 16:59는 아직 저녁이 아님, 남은 일정이 있으면 저녁이 아님', () => {
  const done = [ev('a', '단가 협상', '10:00', '11:00', { after: 'x' })];
  assert.equal(scene(done, '16:59').scene, 'morning');
  assert.equal(scene([...done, ev('b', '저녁 식사', '19:00', '21:00')], '17:30').scene, 'morning');
});

test('장면 17: 하루 종일·한가함 일정만 있으면 empty_day', () => {
  const list = [
    { id: 'x', title: '휴가', start: iso('00:00'), end: iso('00:00', '2026-12-03'), allDay: true },
    ev('y', '헬스', '12:00', '13:00', { busy: false })
  ];
  assert.equal(scene(list, '12:10').scene, 'empty_day');
});

test('장면 18: 자정을 넘는 일정은 시작한 날의 것', () => {
  const late = ev('n', '야간 회식', '23:30', '00:30', { date: '2026-12-01', endDate: D });
  assert.equal(scene([late], '00:10').scene, 'empty_day');
  assert.equal(sceneOf([late], null, at('23:40', '2026-12-01')).scene, 'in_meeting');
});

// ── 오늘의 자리 ──
test('자리 1: 고정한 일정이 격식보다 먼저', () => {
  const p = pickPrimary([ev('a', 'A사 투자 미팅', '10:00', '11:00'), ev('b', '팀 회의', '15:00', '16:00', { pinned: true })], at('08:00'));
  assert.equal(p.event.id, 'b'); assert.equal(p.pickedBy, 'pinned');
});

test('자리 2: 격식이 높은 자리', () => {
  const p = pickPrimary([ev('a', '팀 회의', '10:00', '11:00'), ev('b', 'A사 투자 미팅', '15:00', '16:00')], at('08:00'));
  assert.equal(p.event.id, 'b'); assert.equal(p.pickedBy, 'dress');
});

test('자리 3: 같은 캐주얼이면 상대 있는 자리(팀 회의 vs 김 대표 점심)', () => {
  const p = pickPrimary([ev('a', '팀 회의', '10:00', '11:00'), ev('b', '김 대표와 점심', '12:00', '13:00', { counterpart: '김 대표' })], at('08:00'));
  assert.equal(p.event.id, 'b'); assert.equal(p.pickedBy, 'person');
});

test('자리 4: 상대도 같으면 내부 회의가 아닌 자리', () => {
  const p = pickPrimary([ev('a', '주간 회의', '10:00', '11:00'), ev('b', '커피', '15:00', '15:30')], at('08:00'));
  assert.equal(p.event.id, 'b'); assert.equal(p.pickedBy, 'kind');
});

test('자리 5: 모두 같으면 이른 자리, 하나뿐이어도 time', () => {
  const p = pickPrimary([ev('b', '주간 회의', '15:00', '16:00'), ev('a', '팀 회의', '10:00', '11:00')], at('08:00'));
  assert.equal(p.event.id, 'a'); assert.equal(p.pickedBy, 'time');
  assert.equal(pickPrimary([ev('a', '팀 회의', '10:00', '11:00')], at('08:00')).pickedBy, 'time');
});

test('자리 6: 끝난 일정은 빼고 고름, 남은 게 없으면 null', () => {
  const list = [ev('a', 'A사 투자 미팅', '09:00', '10:00'), ev('b', '팀 회의', '15:00', '16:00')];
  assert.equal(pickPrimary(list, at('11:00')).event.id, 'b');
  assert.equal(pickPrimary(list, at('16:30')), null);
});

// ── 스냅샷 ──
test('스냅샷: 메모·체크리스트 내용은 담지 않고 상태만, 알림·빈 정보·내일 첫 일정', () => {
  const a = ev('a', '단가 협상', '14:00', '15:00', { memo: '비밀 메모', todos: [{ id: 't1', text: '견적서 출력', done: true }, { id: 't2', text: '명함' }], counterpart: '박 이사' });
  const b = ev('b', '팀 회의', '10:00', '11:00', { after: '회의 정리 내용' });
  const c = ev('c', '조찬', '08:00', '09:00', { date: '2026-12-03' });
  const snap = buildStorySnapshot({ birth: me, events: [a, b, c], pushSent: { morning: true, ev: { [`a|${a.start}`]: 1 } }, now: at('13:40'), setup: { calendar: false } });
  const text = JSON.stringify(snap);
  for (const secret of ['비밀 메모', '견적서 출력', '명함', '회의 정리 내용']) assert.ok(!text.includes(secret), secret);
  assert.equal(snap.meta.scene, 'pre_meeting');
  assert.equal(snap.meta.date, D);
  assert.equal(snap.primary.eventId, 'a');
  assert.deepEqual(snap.primary.todos, { total: 2, done: 1 });
  assert.ok(snap.primary.advice.attitude);
  const [db, da] = snap.day.events;
  assert.equal(db.status, 'ended'); assert.equal(db.memo, 'saved'); assert.equal(db.preSent, false);
  assert.equal(da.status, 'upcoming'); assert.equal(da.preSent, true);
  assert.equal(snap.day.morningSent, true);
  assert.equal(snap.day.tomorrowFirst.eventId, 'c');
  assert.deepEqual(snap.missing, ['personBirth', 'calendar']);
  assert.equal(snap.prefs.sajuVoice, 'some');
  assert.ok(snap.today.headline);
});

test('스냅샷: 사주 없으면 today는 null, missing에 birth', () => {
  const snap = buildStorySnapshot({ events: [], now: at('09:00'), setup: { calendar: true }, weatherEnabled: true });
  assert.equal(snap.today, null);
  assert.equal(snap.primary, null);
  assert.deepEqual(snap.missing, ['birth', 'weather']);
  assert.equal(snap.meta.scene, 'empty_day');
});

// ── 저장과 API ──
test('고정은 하루에 하나: 같은 날 다른 일정을 고정하면 앞의 고정이 풀림, 다른 날은 그대로', async () => {
  const now = at('08:00');
  const app = await createApp({ today: () => D, clock: () => now });
  const ctx = await app.openUser('local');
  const add = (title, start) => { ctx.schedule.approve(ctx.schedule.propose({ title, durationMinutes: 60, options: [{ start, reason: 't' }] }).id, 0); return ctx.schedule.snapshot().events.at(-1).id; };
  const a = add('팀 회의', `${D}T10:00:00+09:00`);
  const b = add('A사 투자 미팅', `${D}T15:00:00+09:00`);
  const c = add('조찬', '2026-12-03T08:00:00+09:00');
  await ctx.persist();
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    let story = await (await fetch(`${base}/api/story`)).json();
    assert.equal(story.primary.eventId, b);
    assert.equal(story.primary.pickedBy, 'dress');
    assert.equal(story.meta.scene, 'morning');
    assert.equal((await post(`/api/events/${a}/meta`, { pinned: 'yes' })).status, 400);
    assert.equal((await post(`/api/events/${c}/meta`, { pinned: true })).status, 200);
    assert.equal((await post(`/api/events/${a}/meta`, { pinned: true })).status, 200);
    story = await (await fetch(`${base}/api/story`)).json();
    assert.equal(story.primary.eventId, a);
    assert.equal(story.primary.pickedBy, 'pinned');
    await post(`/api/events/${b}/meta`, { pinned: true });
    const s = (await app.openUser('local')).schedule;
    assert.equal(s.get(a).pinned, undefined);
    assert.equal(s.get(b).pinned, true);
    assert.equal(s.get(c).pinned, true);
    await post(`/api/events/${b}/meta`, { pinned: false });
    assert.equal((await app.openUser('local')).schedule.get(b).pinned, undefined);
    // 시각은 바깥에서 넣을 수 없음
    const q = await (await fetch(`${base}/api/story?now=2026-12-02T14:50:00%2B09:00`)).json();
    assert.equal(q.meta.now, new Date(now).toISOString());
  } finally { await new Promise(r => srv.close(r)); }
});

// ── 한 문장 ──
const FORBIDDEN = /망한|절대|반드시|최악|큰일|불행|죽|성사돼|보장/;
const lineAt = (events, hm, birth = me) => buildStorySnapshot({ birth, events, now: at(hm), setup: { calendar: true } }).line;
test('한 문장: 장면마다 틀을 따르고 금지어가 없음', () => {
  const a = ev('a', '단가 협상', '14:00', '15:00', { counterpart: '박 이사', todos: [{ id: 't', text: 'x' }] });
  const b = ev('b', '팀 회의', '10:00', '11:00');
  const c = ev('c', '조찬', '08:00', '09:00', { date: '2026-12-03' });
  const morning = lineAt([a, b, c], '08:00');
  assert.equal(morning.eventId, 'a');
  assert.match(morning.text, /^.+의 날이라, 14:00 단가 협상에서는 .+ 준비할 것이 1개 남았어요\.$/);
  assert.equal(morning.action.kind, 'open');
  assert.equal(lineAt([a, b], '13:40').eyebrow, '곧 시작해요');
  assert.match(lineAt([a, b], '14:20').text, /^단가 협상 중이에요/);
  const post = lineAt([a, b], '15:30');
  assert.equal(post.action.kind, 'after');
  assert.match(post.text, /박 이사 님/);
  const eve = lineAt([a, b, c], '18:00');
  assert.equal(eve.eventId, 'c');
  assert.match(eve.text, /오늘 자리 2개(를 마쳤어요|가 끝났어요|를 잘 지나왔어요)\. 기록이 없는 자리가 2개 있어요\. 내일은 08:00 조찬부터예요\./);
  assert.match(lineAt([], '09:00').text, /의 날이라, 일정 없는 오늘은 /);
  assert.equal(lineAt([], '09:00', null).action.kind, 'add'); // 첫 실행: 미팅 하나 먼저
  assert.equal(lineAt([ev('a', '단가 협상', '08:00', '08:30', { after: 'x' })], '09:00', null).action.kind, 'birth');
  assert.match(lineAt([a], '08:00', null).text, /^14:00 단가 협상 전에 /);
  // 한 달치 날짜 x 장면에서 금지어 없음
  for (let d = 1; d <= 31; d++) {
    const date = `2026-12-${String(d).padStart(2, '0')}`;
    const list = [ev('a', '단가 협상', '14:00', '15:00', { date }), ev('b', '김 대표와 점심', '12:00', '13:00', { date, counterpart: '김 대표' })];
    for (const hm of ['08:00', '11:45', '12:30', '13:40', '15:30', '18:00']) {
      const l = buildStorySnapshot({ birth: me, events: list, now: at(hm, date) }).line;
      assert.doesNotMatch(l.text, FORBIDDEN, l.text);
    }
    assert.doesNotMatch(buildStorySnapshot({ birth: me, events: [], now: at('09:00', date) }).line.text, FORBIDDEN);
  }
});

// ── 3단계: 사주 말투, 알림 문구, 합친 브리핑 ──
test('사주 말투: 많이는 십신까지, 조금은 주제만, 실무만은 앞머리 없음', () => {
  assert.equal(leadOf('비견', 'more'), '협력의 날(비견)이라, ');
  assert.equal(leadOf('비견', 'some'), '협력의 날이라, ');
  assert.equal(leadOf('비견', 'work'), '');
  assert.equal(leadOf(undefined, 'some'), '');
  const a = ev('a', '단가 협상', '14:00', '15:00');
  const work = buildStorySnapshot({ birth: me, events: [a], now: at('08:00'), prefs: { sajuVoice: 'work' } }).line;
  assert.match(work.text, /^14:00 단가 협상에서는 /);
  assert.equal(buildStorySnapshot({ birth: me, events: [a], now: at('08:00'), prefs: { sajuVoice: 'loud' } }).prefs.sajuVoice, 'some');
});

test('알림 문구도 같은 틀: 아침은 오늘의 자리, 미팅 전은 결 + 대화 한 줄, 제목 숨기기 지킴', () => {
  const a = ev('a', 'A사 투자 미팅', '15:00', '16:00'), b = ev('b', '팀 회의', '10:00', '11:00');
  const brief = dailyBriefing(me, [a, b], D);
  const m = morningMessage(brief, {}, { primaryId: 'a', sajuVoice: 'some' });
  assert.match(m.body, /^.+의 날이라, 15:00 A사 투자 미팅에서는 /);
  const hidden = morningMessage(brief, { hideTitles: true }, { primaryId: 'a' });
  assert.ok(!hidden.body.includes('A사') && !hidden.title.includes('A사'), hidden.body);
  assert.match(hidden.body, /15:00 자리에서는 /);
  assert.doesNotMatch(morningMessage(brief, {}, { primaryId: 'a', sajuVoice: 'work' }).body, /의 날/);
  const mm = meetingMessage(meetingAdvice(me, a), 30, {}, { sajuVoice: 'more' });
  assert.match(mm.body, /^첫 만남 자리 · 정장\. .+의 날\(.+\)이라, /);
  assert.equal(meetingMessage(meetingAdvice(null, a), 30).body, `첫 만남 자리 · 정장. ${meetingAdvice(null, a).prep}`);
});

test('합친 브리핑: 스냅샷에 옷 한 벌(자리 기준 짧은 문장)과 주의할 시간', () => {
  const a = ev('a', 'A사 투자 미팅', '15:00', '16:00'), b = ev('b', '팀 회의', '15:30', '16:30');
  const snap = buildStorySnapshot({ birth: me, events: [a, b], now: at('08:00') });
  assert.equal(snap.day.outfit.eventId, 'a');
  assert.match(snap.day.outfit.short, /^정장 자리예요/);
  assert.match(snap.day.outfit.line, /^15:00 A사 투자 미팅 기준으로/);
  assert.equal(snap.day.alerts[0].type, 'overlap');
  assert.match(snap.day.alerts[0].text, /A사 투자 미팅과 15:30 팀 회의/);
});

test('사주 말투 저장 API: 정해진 값만, 탈퇴하면 지움', async () => {
  const app = await createApp({ today: () => D, clock: () => at('08:00') });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    assert.equal((await (await fetch(`${base}/api/prefs`)).json()).sajuVoice, 'some');
    assert.equal((await post('/api/prefs', { sajuVoice: 'loud' })).status, 400);
    assert.equal((await post('/api/prefs', { sajuVoice: 'work' })).body.sajuVoice, 'work');
    assert.equal((await (await fetch(`${base}/api/story`)).json()).prefs.sajuVoice, 'work');
    const { USER_KINDS } = await import('../server/users.js');
    assert.ok(USER_KINDS.includes('prefs'));
  } finally { await new Promise(r => srv.close(r)); }
});

// ── 7단계: 재방문 장치 ──
test('문구 변주: 같은 장면이 이틀 내리 같은 틀로 나오지 않음', async () => {
  const { variant } = await import('../src/content/story.js');
  const list = ['a', 'b', 'c'];
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map(d => variant(list, d));
  for (let i = 1; i < days.length; i++) assert.notEqual(days[i], days[i - 1]);
  const a = ev('a', '단가 협상', '14:00', '15:00', { counterpart: '박 이사' });
  const t1 = buildStorySnapshot({ birth: me, events: [a], now: at('15:30') }).line.text;
  const t2 = buildStorySnapshot({ birth: me, events: [{ ...a, start: iso('14:00', '2026-12-03'), end: iso('15:00', '2026-12-03') }], now: at('15:30', '2026-12-03') }).line.text;
  assert.notEqual(t1, t2);
  for (const t of [t1, t2]) assert.match(t, /박 이사 님을 만날 때 꺼내 드려요\./);
});

test('오늘 한 가지: 행동을 권하는 장면에만 act가 있고, 저녁엔 오늘 것을, 다음 날엔 어제 것을 물음', () => {
  const a = ev('a', '단가 협상', '14:00', '15:00', { counterpart: '박 이사' });
  const morning = buildStorySnapshot({ birth: me, events: [a], now: at('08:00') });
  assert.ok(morning.line.act && morning.line.act.length > 4);
  assert.equal(buildStorySnapshot({ birth: me, events: [a], now: at('15:30') }).line.act, undefined);
  const acts = { [D]: { text: morning.line.act, eventId: 'a', answer: null } };
  const eve = buildStorySnapshot({ birth: me, events: [{ ...a, after: '좋았음' }], now: at('20:00'), acts });
  assert.deepEqual(eve.ask, { date: D, when: 'today', text: morning.line.act });
  const next = buildStorySnapshot({ birth: me, events: [], now: at('08:00', '2026-12-03'), acts });
  assert.equal(next.ask.when, 'yesterday'); assert.equal(next.recall, null);
  const answered = buildStorySnapshot({ birth: me, events: [], now: at('08:00', '2026-12-03'), acts: { [D]: { ...acts[D], answer: 'skip' } } });
  assert.equal(answered.ask, null);
  assert.match(answered.recall, /괜찮아요|바빴나 봐요|그냥 두고/);
  assert.doesNotMatch(answered.recall, FORBIDDEN);
});

test('이번 주 이야기: 일요일에만, 개수만 세고 점수·연속 기록은 없음', async () => {
  const { weekStory } = await import('../src/content/story.js');
  const sun = '2026-12-06';
  const evs = [
    ev('a', '단가 협상', '14:00', '15:00', { personId: 'p1', after: '메모' }),
    ev('b', '팀 회의', '10:00', '11:00', { date: '2026-12-04' }),
    ev('c', '조찬', '08:00', '09:00', { date: '2026-12-05', personId: 'p1' }),
    ev('d', '지난주', '08:00', '09:00', { date: '2026-11-29' })
  ];
  const acts = { [D]: { text: 'x', answer: 'done' }, '2026-12-04': { text: 'y', answer: 'skip' }, '2026-12-03': { text: 'z', answer: null } };
  const w = weekStory(evs, acts, at('19:00', sun));
  assert.deepEqual({ ...w, line: undefined }, { from: '2026-11-30', to: sun, meetings: 3, memos: 1, people: 1, acts: 3, actsDone: 1, line: undefined });
  assert.ok(!/점|연속|일째/.test(w.line));
  assert.equal(weekStory(evs, acts, at('19:00', '2026-12-05')), null);
});

test('API: 오늘 한 가지를 한 번만 남기고, 했어요/못 했어요는 오늘·어제만', async () => {
  let now = at('08:00');
  const app = await createApp({ today: () => D, clock: () => now });
  const ctx = await app.openUser('local');
  ctx.schedule.approve(ctx.schedule.propose({ title: '단가 협상', durationMinutes: 60, options: [{ start: `${D}T14:00:00+09:00`, reason: 't' }] }).id, 0);
  await ctx.persist();
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    assert.equal((await post('/api/profile', { date: '1990-05-15', time: '10:30', gender: 'male', consent: true })).status, 200);
    const s1 = await (await fetch(`${base}/api/story`)).json();
    assert.ok(s1.acts.today?.text);
    now = at('15:30');
    const s2 = await (await fetch(`${base}/api/story`)).json();
    assert.equal(s2.acts.today.text, s1.acts.today.text);
    assert.equal((await post('/api/acts', { date: '2026-11-20', answer: 'done' })).status, 400);
    assert.equal((await post('/api/acts', { date: D, answer: 'maybe' })).status, 400);
    assert.equal((await post('/api/acts', { date: D, answer: 'done' })).status, 200);
    now = at('20:00');
    const s3 = await (await fetch(`${base}/api/story`)).json();
    assert.equal(s3.acts.today.answer, 'done'); assert.equal(s3.ask, null);
  } finally { await new Promise(r => srv.close(r)); }
});
