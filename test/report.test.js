import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { reportOverview, reportTopic, freeView, TOPICS, PILLAR_TOPICS, turnLine } from '../src/content/report.js';
import { checkPolished, polishTopic, polishInput, polishKey } from '../src/content/report-polish.js';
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
  assert.match(y.sections.find(s => s.h === '10년 흐름이 바뀌어요').body, /8월 31일부터.*차분히 다지고/);
  assert.match(y.sections.find(s => s.h === '달마다').body, /2월 4일~6월 6일, 12월 7일~2월 4일/);
  assert.match(turnLine('편재', '정재'), /크게 벌이던 결에서 차분히/);
  assert.match(turnLine('식신', '편재'), /실속 쪽으로/);
});

test('여러 생일로 돌려도 빈칸·금지어 없음, 시각·성별 모름도 됨', () => {
  for (let i = 0; i < 120; i++) {
    const b = { date: `${1950 + (i * 7) % 55}-${String(1 + (i * 5) % 12).padStart(2, '0')}-${String(1 + (i * 11) % 28).padStart(2, '0')}`, ...(i % 4 ? { time: `${String((i * 3) % 24).padStart(2, '0')}:15` } : {}), ...(i % 3 ? { gender: i % 2 ? 'male' : 'female' } : {}) };
    for (const k of keys) {
      const t = reportTopic(b, k, DAY);
      const txt = [t.headline, ...t.sections.map(s => `${s.h} ${s.body}`), ...t.actions].join('\n');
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

const polishOf = t => ({ headline: '단단한 쇠처럼 원칙을 지키는 사람이에요.', sections: t.sections.map(s => ({ h: s.h, body: `${s.body} 이야기로 이어 볼게요.` })), actions: t.actions.map(a => a) });

test('다듬기 검사: 모양·새 사실·금지어', () => {
  const t = reportTopic(B, 'self', DAY);
  assert.ok(checkPolished(t, polishOf(t)).ok);
  const p = polishOf(t);
  assert.deepEqual(checkPolished(t, { ...p, sections: p.sections.slice(1) }).issues, ['schema:sections']);
  assert.ok(checkPolished(t, { ...p, headline: '1999년에 큰일이 생겨요.' }).issues.includes('fact:year'));
  assert.ok(checkPolished(t, { ...p, headline: '甲木 같은 사람이에요.' }).issues.includes('fact:hanja'));
  assert.ok(checkPolished(t, { ...p, sections: p.sections.map((s, i) => (i ? s : { ...s, body: '올해는 무조건 성공해요. 걱정 마세요.' })) }).issues.includes('guarantee'));
  assert.ok(checkPolished(t, { ...p, headline: '편인이 강한 사람이에요.' }).issues.includes('term:headline'));
  assert.ok(polishInput(t).length < 2000); // 짧은 입력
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

test('API: 첫 화면, 주제, 다듬은 글 저장 뒤 다시 쓰지 않음', async () => {
  let calls = 0; const cfgs = [];
  const providerFactory = cfg => (cfgs.push(cfg), { model: 'fake', complete: async ({ messages }) => { calls++; const t = JSON.parse(messages[0].text); return { text: JSON.stringify({ headline: '원칙을 지키는 단단한 사람이에요.', sections: t.sections.map(s => ({ h: s.h, body: `${s.body} 그래서 오늘도 한 걸음이에요.` })), actions: t.actions }) }; } });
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
    assert.equal(o.status, 200); assert.equal(o.body.polish, true); assert.equal(o.body.topics.length, 8);
    assert.equal((await get('/api/report/topic?key=nope')).status, 400);
    const raw = await get('/api/report/topic?key=self');
    assert.equal(raw.body.polished, false); assert.equal(raw.body.canPolish, true); assert.equal(calls, 0);
    const p1 = await get('/api/report/topic?key=self&polish=1');
    assert.equal(p1.body.polished, true); assert.match(p1.body.sections[0].body, /한 걸음/);
    assert.equal(calls, 1);
    assert.deepEqual([cfgs.at(-1).model, cfgs.at(-1).effort], ['claude-haiku-5-5', 'low']); // 다듬기는 Haiku만
    const p2 = await get('/api/report/topic?key=self');
    assert.equal(p2.body.polished, true); assert.equal(calls, 1); // 저장된 글
    assert.ok(p2.body.facts.length && p2.body.terms.length);
  } finally { srv.close(); }
});
