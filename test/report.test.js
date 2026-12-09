import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { reportOverview, reportTopic, freeView, TOPICS, PILLAR_TOPICS, turnLine } from '../src/content/report.js';
import { checkPolished, polishTopic, polishInput, polishKey, storyLength, STORY_MIN, STORY_MAX } from '../src/content/report-polish.js';
import { claimIssues } from '../src/assistant/guard.js';

const B = { date: '1990-05-15', time: '10:30', gender: 'male' };
const DAY = '2026-12-09';
const keys = [...TOPICS.map(t => t.key), ...PILLAR_TOPICS];

test('리포트 뼈대: 주제 8개 + 기둥 4개, 같은 입력이면 같은 글', () => {
  const o = reportOverview(B, DAY);
  assert.equal(o.hero.title, '봄비 머금은 흙 위의 단단한 쇠');
  assert.deepEqual(o.topics.map(t => t.key), TOPICS.map(t => t.key));
  assert.deepEqual(o.pillars.map(p => p.hanja), ['庚午', '辛巳', '庚辰', '辛巳']);
  assert.equal(o.now.topic, 'year'); // 2027년에 대운이 바뀜
  for (const k of keys) {
    const t = reportTopic(B, k, DAY);
    assert.ok(t.headline && t.sections.length >= 1 && t.facts.length >= 1, k);
    assert.deepEqual(t, reportTopic(B, k, DAY));
  }
});

test('올해: 대운 전환과 붙은 달 범위, 같은 묶음 전환은 결로 말함', () => {
  const y = reportTopic(B, 'year', DAY);
  assert.equal(y.year, 2027);
  assert.match(y.headline, /10년 흐름도 바뀌어요/);
  assert.equal(y.turn, true);
  assert.match(y.sections.find(s => s.h === '일과 돈').body, /8월 31일에는 10년 흐름도 바뀌어요.*차분히 다지고/);
  assert.match(y.sections.find(s => s.h === '열두 달 지도').body, /2월 4일~6월 6일, 12월 7일~2월 4일/);
  assert.match(turnLine('편재', '정재'), /크게 벌이던 결에서 차분히/);
  assert.match(turnLine('식신', '편재'), /실속 쪽으로/);
});

test('여러 생일로 돌려도 빈칸·금지어 없음, 시각·성별 모름도 됨', () => {
  for (let i = 0; i < 120; i++) {
    const b = { date: `${1950 + (i * 7) % 55}-${String(1 + (i * 5) % 12).padStart(2, '0')}-${String(1 + (i * 11) % 28).padStart(2, '0')}`, ...(i % 4 ? { time: `${String((i * 3) % 24).padStart(2, '0')}:15` } : {}), ...(i % 3 ? { gender: i % 2 ? 'male' : 'female' } : {}) };
    for (const k of keys) {
      const t = reportTopic(b, k, DAY);
      const txt = [t.headline, t.opening, ...t.sections.map(s => `${s.h} ${s.body}`), t.machimi, ...t.actions, t.caution].join('\n');
      assert.doesNotMatch(txt, /undefined|NaN|null|\[object/, `${k} ${JSON.stringify(b)}`);
      assert.deepEqual(claimIssues(txt), [], `${k} ${JSON.stringify(b)}`);
    }
  }
  assert.ok(reportTopic({ date: '1990-05-15' }, 'decade', DAY).needsGender);
  assert.ok(reportTopic({ date: '1990-05-15' }, 'p-hour', DAY).needsTime);
});

test('무료 보기: 잠긴 주제는 첫 문단까지', () => {
  const w = freeView(reportTopic(B, 'work', DAY));
  assert.equal(w.locked, true); assert.equal(w.sections.length, 1); assert.deepEqual(w.actions, []);
  assert.ok(w.hiddenSections.length >= 1);
  assert.equal(freeView(reportTopic(B, 'self', DAY)).locked, false);
});

test('긴 이야기 양식: 여는 장면·이야기 4장·마침이·이럴 땐 이렇게 3·조심할 장면, 뼈대 600자 이상', () => {
  for (const k of keys) {
    const t = reportTopic(B, k, DAY);
    assert.ok(t.opening.length >= 70, k);
    assert.equal(t.sections.length, 4, k);
    assert.ok(t.machimi && t.caution, k);
    assert.equal(t.actions.length, 3, k);
    assert.ok(storyLength(t) >= 600, `${k} ${storyLength(t)}`);
    assert.doesNotMatch([t.opening, ...t.sections.map(s => s.body), t.machimi, ...t.actions, t.caution].join(''), /[一-鿿]/, k);
  }
  const free = freeView(reportTopic(B, 'money', DAY));
  assert.equal(free.machimi, ''); assert.equal(free.caution, '');
});

// AI가 이어 쓴 것처럼 뼈대를 늘린 글(새 사실 없이 장면 문장만 더함)
const pad = (s, n) => { let x = s; while (x.length < n) x += ' 그 장면을 천천히 떠올려 보세요.'; return x; };
const polishOf = t => ({ headline: '단단한 쇠처럼 원칙을 지키는 사람이에요.', opening: pad(t.opening, 200), sections: t.sections.map(s => ({ h: s.h, body: pad(s.body, 300) })), machimi: t.machimi, actions: t.actions.map(a => a), caution: pad(t.caution, 90) });

test('다듬기 검사: 모양·새 사실·금지어', () => {
  const t = reportTopic(B, 'self', DAY);
  const ok = checkPolished(t, polishOf(t));
  assert.ok(ok.ok, ok.issues.join());
  const p = polishOf(t);
  assert.ok(storyLength(p) >= STORY_MIN - 100 && storyLength(p) <= STORY_MAX + 200, String(storyLength(p)));
  assert.ok(checkPolished(t, { ...p, sections: p.sections.map(s => ({ ...s, body: s.body.slice(0, 130) })) }).issues.includes('length:short'));
  assert.ok(checkPolished(t, { ...p, opening: p.opening + ' 3번 만나요.' }).issues.includes('fact:number'));
  assert.ok(checkPolished(t, { ...p, machimi: '대운이 바뀌니 조심해요. 정말로요.' }).issues.includes('term:body'));
  assert.deepEqual(checkPolished(t, { ...p, sections: p.sections.slice(1) }).issues, ['schema:sections']);
  assert.ok(checkPolished(t, { ...p, headline: '1999년에 큰일이 생겨요.' }).issues.includes('fact:year'));
  assert.ok(checkPolished(t, { ...p, headline: '甲木 같은 사람이에요.' }).issues.includes('fact:hanja'));
  assert.ok(checkPolished(t, { ...p, sections: p.sections.map((s, i) => (i ? s : { ...s, body: pad('올해는 무조건 성공해요. 걱정 마세요.', 300) })) }).issues.includes('guarantee'));
  assert.ok(checkPolished(t, { ...p, headline: '편인이 강한 사람이에요.' }).issues.includes('term:headline'));
  assert.ok(polishInput(t).length < 3000); // 짧은 입력
  assert.equal(polishKey(t), polishKey(reportTopic(B, 'self', DAY)));
});

test('다듬기: 한 번 틀리면 다시 묻고, 계속 틀리면 null', async () => {
  const t = reportTopic(B, 'money', DAY);
  let n = 0;
  const flaky = { complete: async () => ({ text: n++ ? JSON.stringify(polishOf(t)) : '{"headline":"x"}' }) };
  assert.ok(await polishTopic(flaky, t));
  assert.equal(n, 2);
  assert.equal(await polishTopic({ complete: async () => ({ text: '모르겠어요' }) }, t), null);
  assert.equal(await polishTopic({ complete: async () => { throw new Error('down'); } }, t), null);
});

test('API: 첫 화면, 미리 만들기, 완성본만 주고 다시 쓰지 않음', async () => {
  let calls = 0; const cfgs = [];
  const providerFactory = cfg => (cfgs.push(cfg), { model: 'fake', complete: async ({ messages }) => { calls++; const t = JSON.parse(messages[0].text); return { text: JSON.stringify({ ...polishOf(t), headline: '원칙을 지키는 단단한 사람이에요.', sections: t.sections.map(s => ({ h: s.h, body: pad(`${s.body} 그래서 오늘도 한 걸음이에요.`, 300) })) }) }; } });
  const app = await createApp({ today: () => DAY, ai: { kind: 'claude', model: 'claude-sonnet-5-5' }, providerFactory });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = async p => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    assert.equal((await get('/api/report')).status, 404);
    await post('/api/profile', { date: B.date, time: B.time, gender: 'male', consent: true });
    const o = await get('/api/report');
    assert.equal(o.status, 200); assert.equal(o.body.prepare, true); assert.equal(o.body.topics.length, 8);
    assert.equal((await get('/api/report/topic?key=nope')).status, 400);
    // 주제를 바로 열면 완성본이 올 때까지 기다렸다가 받아요('다듬는 중' 상태 없음).
    const p1 = await get('/api/report/topic?key=self');
    assert.match(p1.body.sections[0].body, /한 걸음/); assert.equal(p1.body.polished, undefined); assert.equal(p1.body.canPolish, undefined);
    assert.ok(p1.body.opening && p1.body.machimi && p1.body.caution);
    assert.equal(calls, 1);
    assert.deepEqual([cfgs.at(-1).model, cfgs.at(-1).effort], ['claude-haiku-5-5', 'low']); // 이야기는 Haiku만
    // 미리 만들기: 나머지 11개를 만들고, 이미 있는 건 건너뜀
    const pr = await post('/api/report/prepare', {});
    assert.deepEqual(pr.body, { ready: 12, total: 12 }); assert.equal(calls, 12);
    const p2 = await get('/api/report/topic?key=self');
    assert.match(p2.body.sections[0].body, /한 걸음/); assert.equal(calls, 12); // 저장된 글
    await post('/api/report/prepare', {}); assert.equal(calls, 12);
    assert.ok(p2.body.facts.length && p2.body.terms.length);
    // '지금 나는': 목록 밖 값은 버리고 관심사는 3개까지, 고르면 뼈대가 바뀌어 새로 써요.
    const me = await post('/api/me/now', { work: 'office', field: 'sales', interests: ['move-job', 'money', 'health', 'love', 'hack'] });
    assert.deepEqual([me.body.now.work, me.body.now.field, me.body.now.interests], ['office', 'sales', ['move-job', 'money', 'health']]);
    assert.equal((await post('/api/me/now', { work: 'student', field: 'sales' })).body.now.field, null);
    await post('/api/me/now', { work: 'office', field: 'sales', interests: ['move-job'] });
    const o2 = await get('/api/report');
    assert.deepEqual(o2.body.topics.slice(0, 2).map(t => [t.key, t.mine]), [['self', false], ['work', true]]);
    assert.equal(o2.body.me.work, 'office');
    const w = await get('/api/report/topic?key=work');
    assert.ok(w.body.facts.includes('지금 나는: 직장인 · 영업·마케팅 · 관심 이직'));
  } finally { srv.close(); }
});

test('나이 반영: 지금 나이 시기, 10년 흐름 나이·접기, 지난 돈 시기 빼기, 기둥 나이 문장', () => {
  const b = { date: '1986-03-10', time: '10:30', gender: 'male' };
  const d = reportTopic(b, 'decade', '2026-12-09');
  assert.match(d.opening, /만 40세인 나는 중심의 시기/);
  assert.match(d.sections[0].body, /38~47세/);
  assert.equal(d.facts[0], '지금 나이: 만 40세(중심의 시기)');
  assert.deepEqual(d.list.filter(x => x.near).map(x => x.age), [28, 38, 48, 58]);
  const m = reportTopic(b, 'money', '2026-12-09');
  const timing = m.sections[3].body;
  assert.ok(!/(^|\D)(8|18|28)~/.test(timing), timing);
  assert.match(reportTopic(b, 'p-hour', '2026-12-09').sections[0].body, /곧 문이 열리는 이야기/);
  assert.match(reportTopic({ ...b, date: '2001-08-20' }, 'work', '2026-12-09').sections[1].body, /첫 직장/);
  assert.match(reportTopic({ ...b, date: '1962-11-02' }, 'p-hour', '2026-12-09').sections[0].body, /이미 펼쳐지고 있는/);
});

test('지금 나는: 하는 일·분야·관심사 문장이 들어가고, 올해는 관심사별로 힘을 보태는지 말함', () => {
  const b = { date: '1986-03-10', time: '10:30', gender: 'male', now: { work: 'owner', field: 'it', interests: ['startup', 'love'] } };
  const w = reportTopic(b, 'work', DAY);
  assert.match(w.sections[0].body, /개발·IT 일에서는 이 힘이/);
  assert.match(w.sections[1].body, /내 사업에서는/); assert.match(w.sections[1].body, /창업을 꿈꾼다면/);
  assert.match(w.actions[2], /남에게 맡길/);
  assert.match(reportTopic(b, 'money', DAY).sections[0].body, /통장부터 나눠/);
  assert.match(reportTopic(b, 'people', DAY).sections[1].body, /연애에 관심이 있다면/);
  assert.match(reportTopic(b, 'year', DAY).sections[0].body, /창업/);
  const o = reportOverview(b, DAY);
  assert.deepEqual(o.topics.filter(t => t.mine).map(t => t.key), ['work', 'people']);
  for (const k of keys) { const t = reportTopic(b, k, DAY); assert.deepEqual(claimIssues([t.headline, ...t.sections.map(s => s.body), ...t.actions].join('\n')), [], k); }
});
