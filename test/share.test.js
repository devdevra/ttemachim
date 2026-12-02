// 4단계: 상대 정보(내가 적는 만큼만)와 미팅 안내 링크(생일은 선택, 보낸 사람에게도 보이지 않음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { shareText, sharePage, pillarBox } from '../server/share.js';
import { memoryStore } from '../server/store.js';
import { bizTips, cleanPersonInfo, REL_TIPS, ROLE_TIPS, STYLE_TIPS, dayPillarIndex } from '../src/content/people.js';
import { meetingAdvice } from '../src/content/meeting.js';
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

test('안내 문구: 생일을 물을 때만 암호화·보이지 않음 안내가 들어감', () => {
  const rec = { to: '김 대표님', from: '제이크', start: '2026-12-03T05:00:00Z', title: null, info: null, location: null, askBirthday: false };
  const a = shareText(rec, 'https://x/s/abc');
  assert.match(a, /12월 3일\(목\) 오후 2시/);
  assert.doesNotMatch(a, /생일/);
  const b = shareText({ ...rec, askBirthday: true }, 'https://x/s/abc');
  assert.match(b, /생년월일은 저에게 보이지 않고, 암호화되어/);
  assert.equal(b.trim().split('\n').at(-1), 'https://x/s/abc'); // 링크는 맨 끝 한 줄
  assert.match(a, /^김 대표님, 안녕하세요\. 제이크입니다\./);
  const page = sharePage({ ...rec, from: '제이크', askBirthday: true, expiresAt: '2026-12-16T00:00:00Z', answer: null, birthDone: false, declined: false }, 'a'.repeat(24));
  assert.match(page, /제이크님에게 보이지 않아요/);
  assert.match(page, /name="consent"/);
  assert.match(page, /알려 주지 않을래요/);
  assert.doesNotMatch(page, /<script/);
});

test('일주 상자: 열쇠가 다르면 못 열고, 0~59만 받음', () => {
  const a = pillarBox('k1'), b = pillarBox('k2');
  const box = a.seal(17);
  assert.equal(a.open(box), 17);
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
    assert.match(mk.body.text, /암호화/);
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

    assert.equal((await s.form(path, { do: 'answer', answer: '납기 일정' })).status, 200);
    assert.equal((await s.form(path, { do: 'answer', answer: '또' })).status, 409);
    assert.equal((await s.form(path, { do: 'birth', date: '1985-11-02' })).status, 400); // 동의 없음
    assert.equal((await s.form(path, { do: 'birth', date: '1985-11-02', consent: 'yes' })).status, 200);

    // 저장된 사람: 생년월일도 일주 번호도 그대로 남지 않고 암호 상자만
    const stored = await s.app.users.read('local', 'people');
    const p = stored.find(x => x.id === mk.body.personId);
    assert.equal(p.pillar, undefined);
    assert.ok(p.sealed);
    assert.equal(JSON.stringify(stored).includes('1985'), false);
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
    const adv = await s.get(`/api/events/${eid}/advice`);
    assert.ok(adv.person.line);
    assert.equal(adv.person.fromThem, true);

    const st = await s.get(`/api/events/${eid}/share`);
    assert.equal(st.answer, '납기 일정');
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
    assert.equal((await s.form(pa, { do: 'birth', date: '1985-11-02', consent: 'yes' })).status, 400);
    assert.equal((await s.get(`/api/events/${eid}/share`)).declined, true);
    const b = await s.post(`/api/events/${eid}/share`, { to: '박 팀장님', from: '제이크' });
    assert.equal((await fetch(s.base + pa)).status, 404);
    const pb = new URL(b.body.url).pathname;
    assert.doesNotMatch(await (await fetch(s.base + pb)).text(), /생일 알려 주기/);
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
