// 4단계: 상대 정보(내가 적는 만큼만)와 미팅 안내 링크(생일은 선택, 보낸 사람에게도 보이지 않음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { shareText, sharePage, pillarBox } from '../server/share.js';
import { memoryStore } from '../server/store.js';
import { bizTips, cleanPersonInfo, REL_TIPS, ROLE_TIPS, STYLE_TIPS, dayPillarIndex, natalPillars, compatCard } from '../src/content/people.js';
import { meetingAdvice } from '../src/content/meeting.js';
import { meetingTaste } from '../src/content/guest.js';
import { runTool } from '../src/assistant/agent.js';

const D = '2026-12-02';
const at = (hm, date = D) => Date.parse(`${date}T${hm}:00+09:00`);
const me = { date: '1990-05-15', time: '10:30', gender: 'male' };
const FORBIDDEN = /망한|절대|반드시|최악|큰일|불행|죽|성사돼|보장/;

async function serve(opts = {}) {
  const store = opts.store ?? memoryStore();
  const app = await createApp({ today: () => D, clock: () => at('08:00'), store, ...opts });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const get = async p => (await fetch(base + p)).json();
  const form = async (p, fields) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() }); return { status: r.status, text: await r.text() }; };
  const close = () => new Promise(r => srv.close(r));
  return { app, store, base, post, get, form, close };
}
const addEvent = async (app, title, start, extra = {}) => {
  const ctx = await app.openUser('local');
  ctx.schedule.approve(ctx.schedule.propose({ title, durationMinutes: 60, options: [{ start, reason: 't' }], ...extra }).id, 0);
  await ctx.persist();
  return ctx.schedule.snapshot().events.at(-1).id;
};

test('상대 정보로 고른 팁: 모든 문장이 금지어 없이 짧고, 관계 x 자리 조합이 다 있음', () => {
  const all = [...Object.values(REL_TIPS).flatMap(Object.values), ...Object.values(ROLE_TIPS), ...Object.values(STYLE_TIPS)];
  assert.ok(all.length >= 37);
  for (const s of all) { assert.doesNotMatch(s, FORBIDDEN, s); assert.ok(s.length <= 60, s); }
  for (const rel of Object.keys(REL_TIPS)) for (const k of ['first', 'negotiation', 'presentation', 'internal', 'meal']) assert.ok(REL_TIPS[rel][k], `${rel}.${k}`);
  assert.deepEqual(bizTips({ name: 'x' }, 'first'), []);
  const t = bizTips({ name: 'x', rel: 'investor', role: 'exec', style: 'numbers' }, 'presentation');
  assert.ok(t.length >= 2 && t.length <= 3);
});

test('상대 정보 정리: 정해진 값만, 빈 값은 지움, 길이 제한', () => {
  assert.throws(() => cleanPersonInfo({ rel: 'enemy' }), TypeError);
  assert.deepEqual(cleanPersonInfo({ rel: '', job: '  ', memo: 'a'.repeat(300) }), { rel: null, job: null, memo: 'a'.repeat(200) });
  assert.deepEqual(cleanPersonInfo({}), {});
});

test('생일 모르는 상대도 미팅 카드에 팁이 나오고, 궁합 줄은 비어 있음', () => {
  const p = { id: 'p1', name: '김 대표', rel: 'client', style: 'conclusion' };
  const c = meetingAdvice(me, { title: '단가 협상', start: '2026-12-03T05:00:00Z' }, p);
  assert.equal(c.person.line, null);
  assert.equal(c.person.hasBirth, false);
  assert.ok(c.person.biz.length >= 1);
  const noMe = meetingAdvice(null, { title: '단가 협상', start: '2026-12-03T05:00:00Z' }, p);
  assert.ok(noMe.person.biz.length >= 1); // 내 생일이 없어도 상대 팁은 나와요
});

test('사람 API: 생일 없이 추가, 정보 고치기, 메모는 AI 도구에 안 보냄', async () => {
  const s = await serve();
  try {
    const add = await s.post('/api/people', { name: '김 대표', rel: 'client', role: 'exec', style: 'numbers', job: '유통', memo: '골프 좋아함' });
    assert.equal(add.status, 200);
    assert.equal(add.body.person.hasBirth, false);
    assert.deepEqual(add.body.person.tags.length > 0, true);
    const id = add.body.person.id;
    assert.equal((await s.post('/api/people', { name: '이상한', rel: 'enemy' })).status, 400);
    const list = await s.get('/api/people');
    assert.deepEqual(Object.keys(list.options).sort(), ['rel', 'role', 'style']);
    const one = await s.get(`/api/people/${id}`);
    assert.equal(one.compat, null);
    assert.ok(one.tips.negotiation.length >= 1);
    assert.equal((await s.post(`/api/people/${id}/times`, { kind: 'first' })).status, 400); // 생일 없으면 시간 찾기 불가
    const up = await s.post(`/api/people/${id}/info`, { name: '김 상무', rel: '', memo: '' });
    assert.equal(up.body.name, '김 상무');
    assert.equal(up.body.info.rel, null);
    assert.equal(up.body.info.memo, null);
    // AI 도구: 메모와 일주는 보내지 않음
    await s.post(`/api/people/${id}/info`, { memo: '비밀 메모' });
    const ctx = await s.app.openUser('local');
    const out = JSON.stringify(runTool(ctx.schedule, { name: 'list_people', input: {} }, { people: ctx.people }));
    assert.doesNotMatch(out, /비밀 메모/);
    assert.doesNotMatch(out, /pillar/);
  } finally { await s.close(); }
});

test('안내 문구: 생일 이야기는 넣지 않고, 링크는 맨 끝. 받는 페이지는 명함 + 사주로 미팅 조언 듣기', () => {
  const rec = { to: '김 대표님', from: '제이크', start: '2026-12-03T05:00:00Z', end: '2026-12-03T06:00:00Z', title: null, info: null, location: null, askBirthday: true, question: '꼭 다룰 주제가 있을까요?' };
  const a = shareText(rec, 'https://x/s/abc');
  assert.match(a, /12월 3일\(목\) 오후 2시/);
  assert.doesNotMatch(a, /생일|생년월일|암호/);
  assert.equal(a.trim().split('\n').at(-1), 'https://x/s/abc'); // 링크는 맨 끝 한 줄
  assert.match(a, /^김 대표님, 안녕하세요\. 제이크입니다\./);
  const page = sharePage({ ...rec, eventId: 'e1', expiresAt: '2026-12-16T00:00:00Z', answer: null, birthDone: false, declined: false }, 'a'.repeat(24), { base: 'https://x' });
  assert.match(page, /12월 3일 목요일/);
  assert.match(page, /오후 2:00 – 오후 3:00/);
  assert.match(page, /사주로 미팅 조언 듣기/);
  assert.match(page, /name="time" type="time"/); // 태어난 시각(선택)
  assert.doesNotMatch(page, /name="time"[^>]*required/);
  assert.match(page, /암호화되어 저장되고 제이크님에게 제공되지 않아요/);
  assert.match(page, /제이크님이 유료 플랜을 쓰면 두 분의 사업 궁합 결과는 볼 수 있어요/);
  assert.match(page, /name="consent"/);
  assert.match(page, /답변 보내고 캘린더에 저장/);
  assert.match(page, /\/s\/a{24}\/ics/);
  assert.doesNotMatch(page, /<script/);
  const plain = sharePage({ ...rec, question: null, askBirthday: false, eventId: 'e1', expiresAt: '2026-12-16T00:00:00Z' }, 'a'.repeat(24), { base: 'https://x' });
  assert.doesNotMatch(plain, /미팅 조언|textarea/);
  assert.match(plain, /href="\/s\/a{24}\/gcal"/);
});

test('사주 미팅 조언: 받은 사람 쪽 문장, 간지·오행 이름 없음, 금지어 없음', () => {
  for (let g = 0; g < 60; g += 7) {
    const t = meetingTaste(g, me, '2026-12-03', '제이크');
    assert.ok(t.day && t.pair.length >= 1);
    assert.equal(t.self, null); // 예전 기록(일주만)은 강점 줄 없음
    for (const l of [t.day, ...t.pair]) { assert.doesNotMatch(l, FORBIDDEN); assert.doesNotMatch(l, /[甲-龥]|일간|일지|갑|을목|병화/); }
  }
  for (const [d, tm] of [['1985-11-02', '07:30'], ['1992-03-14', null], ['1970-08-30', '23:10'], ['2001-01-20', '12:00']]) {
    const n = natalPillars(d, tm);
    assert.equal(n.day, dayPillarIndex(d));
    assert.equal(n.hour == null, tm == null);
    const t = meetingTaste(n, me, '2026-12-03', '제이크');
    assert.ok(t.self, '사주 전체가 있으면 나의 미팅 강점 한 줄');
    assert.equal(t.hourKnown, tm != null);
    for (const l of [t.day, t.self, ...t.pair]) { assert.doesNotMatch(l, FORBIDDEN); assert.doesNotMatch(l, /[甲-龥]|일간|일지|목 기운|화 기운|토 기운|금 기운|수 기운/); }
  }
  const solo = meetingTaste(3, null, '2026-12-03', '제이크');
  assert.equal(solo.pair.length, 0);
  assert.equal(solo.withOwner, false);
});

test('일주 상자: 열쇠가 다르면 못 열고, 0~59만 받음', () => {
  const a = pillarBox('k1'), b = pillarBox('k2');
  const box = a.seal(17);
  assert.equal(a.open(box), 17);
  assert.equal(a.natal(box), null); // 예전 상자는 일주만
  const nb = a.seal({ year: 1, month: 2, day: 33, hour: null });
  assert.equal(a.open(nb), 33);
  assert.deepEqual(a.natal(nb), { year: 1, month: 2, day: 33, hour: null });
  assert.equal(b.natal(nb), null);
  assert.equal(a.open(a.seal({ year: 1, month: 2, day: 61, hour: 3 })), null);
  assert.equal(b.open(box), null);
  assert.equal(a.open(a.seal(99)), null);
  assert.equal(a.open('garbage'), null);
});

test('미팅 안내 링크: 만들기, 답 한 번, 생일은 일주만 암호화해 붙고 나에게 안 보임, 닫으면 못 엶', async () => {
  const s = await serve({ secret: 'test-secret' });
  try {
    const eid = await addEvent(s.app, '단가 협상', `${D}T14:00:00+09:00`, { counterpart: '김 대표' });
    assert.equal((await s.post(`/api/events/${eid}/share`, { to: '', from: '제이크' })).status, 400);
    const mk = await s.post(`/api/events/${eid}/share`, { to: '김 대표님', from: '제이크', info: '1층 로비', question: '꼭 다룰 주제가 있을까요?', askBirthday: true });
    assert.equal(mk.status, 200);
    assert.doesNotMatch(mk.body.text, /생일/);
    assert.ok(mk.body.personId, '만나는 사람이 없으면 받는 분 이름으로 하나 만들어 이어요');
    const path = new URL(mk.body.url).pathname;
    assert.match(path, /^\/s\/[A-Za-z0-9_-]{24}$/);
    // 저장소에는 토큰 원문이 없어요(해시만)
    const token = path.slice(3);
    assert.equal(await s.store.get(`share:${token}`), null);

    const page = await (await fetch(s.base + path)).text();
    assert.match(page, /12월 2일\(수\) 오후 2시/);
    assert.match(page, /property="og:title" content="김 대표님, 미팅 안내예요"/);
    assert.doesNotMatch(page.slice(0, page.indexOf('</head>')), /생일/);
    assert.match(page, /1층 로비/);
    assert.doesNotMatch(page, /단가 협상/); // 제목은 보여 주기로 한 때만

    const ans = await s.form(path, { do: 'answer', answer: '납기 일정' });
    assert.equal(ans.status, 200);
    assert.match(ans.text, /http-equiv="refresh" content="1;url=\/s\/[A-Za-z0-9_-]{24}\/ics"/); // 답변 직후 캘린더 파일
    const ics = await fetch(s.base + path + '/ics');
    const g = (await s.app.openUser('local')).schedule.get(eid).guest;
    assert.equal(g.answer, '납기 일정');
    assert.ok(g.savedAt, '받은 사람이 저장하면 내 일정에도 남아요');
    assert.equal(g.savedVia, 'ics');
    const gc = await fetch(s.base + path + '/gcal', { redirect: 'manual' });
    assert.equal(gc.status, 302);
    assert.match(gc.headers.get('location'), /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
    assert.equal((await s.app.openUser('local')).schedule.get(eid).guest.savedVia, 'ics'); // 처음 저장만 기록
    const feed = (await import('../server/export.js')).buildFeed({ events: (await s.app.openUser('local')).schedule.snapshot().events, today: D, now: at('08:00') });
    assert.match(feed.replace(/\r\n /g, ''), /DESCRIPTION:김 대표님이 자기 캘린더에 저장했어요\.\\n답변: 납기 일정/);
    assert.equal(ics.status, 200);
    assert.match(ics.headers.get('content-type'), /text\/calendar/);
    const icsBody = await ics.text();
    assert.match(icsBody, /BEGIN:VEVENT/);
    assert.match(icsBody, /SUMMARY:제이크님과 미팅/);
    assert.match(icsBody, /DTSTART:20261202T050000Z/);
    assert.equal((await s.form(path, { do: 'answer', answer: '또' })).status, 409);
    assert.equal((await s.form(path, { do: 'birth', date: '1985-11-02' })).status, 400); // 동의 없음
    assert.equal((await s.form(path, { do: 'birth', date: '1985-11-02', time: '25:00', consent: 'yes' })).status, 400); // 시각 형식
    const bt = await s.form(path, { do: 'birth', date: '1985-11-02', time: '07:30', consent: 'yes' });
    assert.equal(bt.status, 200);
    assert.match(bt.text, /이날의 결/);
    assert.match(bt.text, /나의 미팅 강점/);
    assert.match(bt.text, /태어난 시각까지 넣어/);
    assert.doesNotMatch(bt.text, /1985|07:30/);
    assert.match(await (await fetch(s.base + path)).text(), /이날의 결/); // 다시 열어도 결과

    // 저장된 사람: 생년월일도 일주 번호도 그대로 남지 않고 암호 상자만
    const stored = await s.app.users.read('local', 'people');
    const p = stored.find(x => x.id === mk.body.personId);
    assert.equal(p.pillar, undefined);
    assert.ok(p.sealed);
    assert.equal(JSON.stringify(stored).includes('1985'), false);
    assert.equal(p.natal, undefined); // 네 기둥 번호도 상자 안에만
    // 보낸 사람 화면: 일주·근거는 숨기고 궁합 결과만
    await s.post('/api/profile', { ...me, consent: true });
    const view = await s.get(`/api/people/${p.id}`);
    assert.equal(view.pillar, null);
    assert.equal(view.fromThem, true);
    assert.equal(view.hasBirth, true);
    assert.equal(view.compat.why, null);
    assert.ok(view.compat.lines.length > 0);
    // 계산에는 쓰여요
    const ctx = await s.app.openUser('local');
    assert.equal(ctx.people.find(x => x.id === p.id).pillar, dayPillarIndex('1985-11-02'));
    assert.deepEqual(ctx.people.find(x => x.id === p.id).natal, natalPillars('1985-11-02', '07:30'));
    assert.match(view.compat.note, /태어난 시각 포함/);
    const adv = await s.get(`/api/events/${eid}/advice`);
    assert.ok(adv.person.line);
    assert.equal(adv.person.fromThem, true);

    const st = await s.get(`/api/events/${eid}/share`);
    assert.equal(st.answer, '납기 일정');
    assert.ok(st.savedAt);
    assert.ok((await s.app.openUser('local')).schedule.get(eid).guest.tasteAt);
    assert.equal(st.birthDone, true);
    assert.equal(JSON.stringify(st).includes('1985'), false);
    assert.match(st.text, /김 대표님/);

    // 내가 직접 생일을 넣으면 상대가 준 값보다 앞서고 상자는 지워요
    await s.post(`/api/people/${p.id}/info`, { date: '1985-11-03', consent: true });
    assert.equal((await s.app.users.read('local', 'people')).find(x => x.id === p.id).sealed, undefined);

    assert.equal((await s.post(`/api/events/${eid}/share`, { close: true })).status, 200);
    assert.equal((await fetch(s.base + path)).status, 404);
  } finally { await s.close(); }
});

test('미팅 안내 링크: 생일 거절, 새로 만들면 앞 링크는 닫힘, 지운 일정은 410', async () => {
  const s = await serve();
  try {
    const eid = await addEvent(s.app, '첫 미팅', `${D}T16:00:00+09:00`);
    const a = await s.post(`/api/events/${eid}/share`, { to: '박 팀장님', from: '제이크', askBirthday: true });
    const pa = new URL(a.body.url).pathname;
    assert.equal((await s.form(pa, { do: 'decline' })).status, 200);
    assert.equal((await s.form(pa, { do: 'birth', date: '1985-11-02', consent: 'yes' })).status, 200); // 거절한 뒤에도 마음이 바뀌면 넣을 수 있어요
    assert.equal((await s.get(`/api/events/${eid}/share`)).birthDone, true);
    const b = await s.post(`/api/events/${eid}/share`, { to: '박 팀장님', from: '제이크' });
    assert.equal((await fetch(s.base + pa)).status, 404);
    const pb = new URL(b.body.url).pathname;
    assert.doesNotMatch(await (await fetch(s.base + pb)).text(), /미팅 조언/);
    await s.post(`/api/events/${eid}/delete`, {});
    assert.equal((await fetch(s.base + pb)).status, 410);
    assert.equal((await fetch(s.base + '/s/short')).status, 404);
  } finally { await s.close(); }
});

test('미팅 안내 링크: 14일 뒤에는 열리지 않음', async () => {
  let now = at('08:00');
  const s = await serve({ clock: () => now });
  try {
    const eid = await addEvent(s.app, '협상', '2026-12-20T10:00:00+09:00');
    const r = await s.post(`/api/events/${eid}/share`, { to: '최 대표님', from: '제이크' });
    const path = new URL(r.body.url).pathname;
    assert.equal((await fetch(s.base + path)).status, 200);
    now += 15 * 864e5;
    assert.equal((await fetch(s.base + path)).status, 404);
  } finally { await s.close(); }
});

test('사업 궁합: 상대가 알려 준 사주 전체로 서로 채워 주는 기운을 봐요', () => {
  let fills = 0;
  for (const [d, tm] of [['1985-11-02', '07:30'], ['1992-03-14', null], ['1970-08-30', '23:10'], ['2001-01-20', '12:00'], ['1966-06-06', '15:00'], ['1999-12-31', '04:00']]) {
    const natal = natalPillars(d, tm);
    const c = compatCard(me, { id: 'x', name: '박', pillar: natal.day, natal });
    assert.ok(c.lines.length >= 1);
    fills += c.lines.filter(l => /채워 줄 수|의견을 구해/.test(l)).length;
  }
  assert.ok(fills > 0, '채워 주는 기운 줄이 적어도 한 번은 나와요');
});

test('지난 만남 기록: 같은 사람과의 다음 미팅 카드에 직전 한 줄을 꺼내요', async () => {
  const s = await serve();
  try {
    const pr = await s.post('/api/people', { name: '박 대표' });
    const pid = pr.body.person?.id ?? pr.body.id;
    assert.ok(pid);
    const old1 = await addEvent(s.app, '첫 만남', '2026-11-20T14:00:00+09:00', { personId: pid, counterpart: '박 대표' });
    const old2 = await addEvent(s.app, '두 번째', '2026-11-27T14:00:00+09:00', { personId: pid, counterpart: '박 대표' });
    const next = await addEvent(s.app, '계약 미팅', `${D}T15:00:00+09:00`, { personId: pid, counterpart: '박 대표' });
    const other = await addEvent(s.app, '다른 사람', `${D}T17:00:00+09:00`);
    assert.equal((await s.get(`/api/events/${next}/advice`)).lastMeet, null); // 아직 기록 없음
    await s.post(`/api/events/${old1}/notes`, { after: '납기 걱정이 큼' });
    await s.post(`/api/events/${old2}/notes`, { after: '단가 10% 조정 원함\n다음엔 견적서' });
    const lm = (await s.get(`/api/events/${next}/advice`)).lastMeet;
    assert.equal(lm.after, '단가 10% 조정 원함\n다음엔 견적서'); // 가장 최근 기록
    assert.equal(lm.title, '두 번째');
    assert.equal((await s.get(`/api/events/${other}/advice`)).lastMeet, null); // 다른 사람 일정엔 없음
    assert.equal((await s.get(`/api/events/${old1}/advice`)).lastMeet, null); // 자기보다 앞선 기록만
    const st = await s.get('/api/state');
    assert.deepEqual(st.people.find(p => p.id === pid), { id: pid, name: '박 대표', hasBirth: false });
  } finally { await s.close(); }
});
