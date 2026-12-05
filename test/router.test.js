// 길 나누기: 결정 모델 답 → 길(A·B·C·D). 결정 모델은 가짜로 바꿔 끼워 시험해요(한국어 정확도 시험은 scripts/eval-decision.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, routeTurn, decisionQuestions, INTENTS } from '../src/assistant/router.js';
import { createSchedule } from '../src/assistant/proposals.js';
import { createFakeDecider, createClaudeDecider, schemaOf } from '../src/ai/decision.js';
import { dayPillarIndex } from '../src/content/people.js';

const TODAY = '2026-12-04';
const NOW = Date.parse('2026-12-04T09:00:00+09:00');
const me = { date: '1990-05-15', time: '10:30', gender: 'male' };
const people = [{ id: 'p1', name: '김민준 대표', pillar: dayPillarIndex('1985-11-02') }, { id: 'p2', name: '이서연 팀장', pillar: null }];
const events = () => [
  { id: 'e1', title: '투자사 미팅', start: '2026-12-04T05:00:00.000Z', end: '2026-12-04T06:00:00.000Z', counterpart: '김민준 대표', personId: 'p1' },
  { id: 'e2', title: '팀 회의', start: '2026-12-03T01:00:00.000Z', end: '2026-12-03T02:00:00.000Z' },
  { id: 'e3', title: '외부 일정', start: '2026-12-08T01:00:00.000Z', end: '2026-12-08T02:00:00.000Z', source: { name: '구글' } }
];
const A = (intent, conf = 0.9, more = {}) => ({ intent: { choice: intent, confidence: conf }, crisis: { probability: 0.01 }, multi: { probability: 0.05 }, followup: { probability: 0.05 }, ...more });
const ctx = (text, extra = {}) => ({ text, today: TODAY, birth: me, people, events: events(), now: NOW, ...extra });

test('질문: 의도 17가지 + 위기·여러 일·이어받기, 사람·일정은 있을 때만', () => {
  const qs = decisionQuestions({ people, events: events() });
  assert.deepEqual(qs.map(q => q.name), ['intent', 'crisis', 'multi', 'followup', 'person', 'event']);
  assert.equal(qs[0].choices.length, INTENTS.length);
  assert.equal(qs[4].choices.at(-1).value, 'none');
  assert.match(qs[5].choices[0].description, /투자사 미팅 \(12월 4일 14:00\)/);
  assert.deepEqual(decisionQuestions().map(q => q.name), ['intent', 'crisis', 'multi', 'followup']);
});

test('길 고르기: 위기·범위 밖은 A, 확신 낮음·여러 일·이어받기·옮기기는 D', () => {
  assert.equal(plan(null, ctx('x')).path, 'D');
  assert.deepEqual(plan(A('view_events', 0.9, { crisis: { probability: 0.4 } }), ctx('x')), { path: 'A', kind: 'crisis' });
  assert.deepEqual(plan(A('out_expert'), ctx('x')), { path: 'A', kind: 'out_expert' });
  assert.equal(plan(A('out_expert', 0.4), ctx('x')).path, 'D');
  assert.equal(plan(A('view_events', 0.55), ctx('x')).kind, 'unsure');
  assert.equal(plan(A('view_events', 0.9, { multi: { probability: 0.7 } }), ctx('x')).kind, 'multi');
  assert.equal(plan(A('view_events', 0.9, { followup: { probability: 0.8 } }), ctx('x')).kind, 'followup');
  assert.equal(plan(A('move_event'), ctx('x')).path, 'D');
});

test('길 고르기: B는 기존 도구 호출로 바뀌어요(날짜는 코드가 읽어요)', () => {
  assert.deepEqual(plan(A('view_events'), ctx('다음 주 화요일 일정')).calls, [{ name: 'list_events', input: { from: '2026-12-08T00:00:00+09:00', to: '2026-12-08T15:00:00.000Z' } }]);
  assert.deepEqual(plan(A('view_events'), ctx('일정 보여줘')).calls[0].input.from, '2026-12-04T00:00:00+09:00');
  // 사람과 시간 찾기: 생일 아는 등록된 사람만 B, 나머지는 D
  assert.deepEqual(plan(A('find_time_with', 0.9, { person: { choice: 'p1', confidence: 0.9 } }), ctx('김 대표님이랑 시간 찾아줘')).calls, [{ name: 'find_times_with', input: { personId: 'p1' } }]);
  assert.equal(plan(A('find_time_with', 0.9, { person: { choice: 'p2', confidence: 0.9 } }), ctx('x')).path, 'D');
  assert.equal(plan(A('find_time_with', 0.9, { person: { choice: 'p1', confidence: 0.4 } }), ctx('x')).path, 'D');
  assert.equal(plan(A('find_time_with', 0.9, { person: { choice: 'p1', confidence: 0.9 } }), ctx('x', { birth: null })).path, 'D');
  // 취소: 일정을 확신할 때만
  assert.deepEqual(plan(A('cancel_event', 0.9, { event: { choice: 'e1', confidence: 0.8 } }), ctx('x')).calls, [{ name: 'propose_cancel_event', input: { eventId: 'e1' } }]);
  assert.equal(plan(A('cancel_event', 0.9, { event: { choice: 'none', confidence: 0.9 } }), ctx('x')).path, 'D');
  // 미팅 준비: 말한 일정, 없으면 다가오는 일정, 그것도 없으면 짧은 글
  assert.equal(plan(A('meeting_prep'), ctx('다음 미팅 뭐 입고 가지?')).calls[0].input.eventId, 'e1');
  assert.equal(plan(A('meeting_prep'), ctx('x', { events: [] })).path, 'C');
  assert.deepEqual(plan(A('today_flow'), ctx('내일 흐름 어때')).calls[0].input, { date: '2026-12-05' });
  assert.deepEqual(plan(A('yearly_fortune'), ctx('내년 운세')).calls[0].input, { year: 2027 });
  assert.equal(plan(A('yearly_fortune'), ctx('신년운세', { birth: null })).kind, 'needs_profile');
  assert.deepEqual(plan(A('lunar'), ctx('음력 8월 2일이 언제야')).calls[0].input, { year: 2026, month: 8, day: 2, leap: false });
  assert.deepEqual(plan(A('app_help'), ctx('알림 어떻게 켜')), { path: 'A', kind: 'app_help' });
  assert.equal(plan(A('app_help'), ctx('위젯 있어?')).path, 'C');
  assert.equal(plan(A('worry'), ctx('요즘 일이 손에 안 잡혀')).path, 'C');
  // 기록: 이미 지난 일정만
  assert.equal(plan(A('record', 0.9, { event: { choice: 'e2', confidence: 0.9 } }), ctx('x')).eventId, 'e2');
  assert.equal(plan(A('record', 0.9, { event: { choice: 'e1', confidence: 0.9 } }), ctx('x')).path, 'D');
});

const noModel = { complete: async () => { throw new Error('모델을 부르면 안 돼요'); } };

test('routeTurn B: 일정 카드와 규칙 문장, 모델 글 없음, 기록에 이어 붙임', async () => {
  const schedule = createSchedule({ events: events() });
  const decider = createFakeDecider(() => A('view_events'));
  const r = await routeTurn({ decider, provider: noModel, schedule, userText: '오늘 일정 보여줘', today: TODAY, birth: me, people, now: NOW });
  assert.equal(r.path, 'B');
  assert.equal(r.blocks[0].type, 'events');
  assert.equal(r.blocks[0].count, 1);
  assert.match(r.reply, /일정 1개/);
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'tool', 'assistant']);
  // 결정 모델에는 말과 질문만 가요(메모·장소 없음)
  assert.equal(decider.calls[0].input, '오늘 일정 보여줘');
  assert.ok(!JSON.stringify(decider.calls[0].questions).includes('memo'));
});

test('routeTurn B: 취소는 승인 카드만 올리고, 가져온 일정이면 D로 넘겨요', async () => {
  const schedule = createSchedule({ events: events() });
  const r = await routeTurn({ decider: createFakeDecider(() => A('cancel_event', 0.9, { event: { choice: 'e1', confidence: 0.9 } })), provider: noModel, schedule, userText: '투자사 미팅 취소해줘', today: TODAY, people, now: NOW });
  assert.equal(r.path, 'B');
  assert.equal(r.proposals[0].action, 'cancel');
  assert.equal(schedule.get('e1').title, '투자사 미팅'); // 아직 안 지워짐
  const r2 = await routeTurn({ decider: createFakeDecider(() => A('cancel_event', 0.9, { event: { choice: 'e3', confidence: 0.9 } })), provider: noModel, schedule, userText: '외부 일정 취소', today: TODAY, people, now: NOW });
  assert.equal(r2.path, 'D');
});

test('routeTurn B: 시간 찾기·음력·기록', async () => {
  const schedule = createSchedule({ events: events() });
  const t = await routeTurn({ decider: createFakeDecider(() => A('find_time_with', 0.9, { person: { choice: 'p1', confidence: 0.9 } })), provider: noModel, schedule, userText: '김 대표님이랑 만날 시간', today: TODAY, birth: me, people, now: NOW });
  assert.equal(t.blocks[0].type, 'times');
  assert.match(t.reply, /김민준 대표님과 만나기 좋은 시간/);
  const l = await routeTurn({ decider: createFakeDecider(() => A('lunar')), provider: noModel, schedule, userText: '음력 1월 1일이 양력으로 언제야', today: TODAY, now: NOW });
  assert.match(l.reply, /^음력 2026년 1월 1일은 양력 2026년 2월 17일이에요\.$/);
  const rec = await routeTurn({ decider: createFakeDecider(() => A('record', 0.9, { event: { choice: 'e2', confidence: 0.9 } })), provider: noModel, schedule, userText: '어제 팀 회의 잘 끝났어. 다음 주에 다시 보기로 함', today: TODAY, now: NOW });
  assert.equal(rec.path, 'B');
  assert.equal(schedule.get('e2').after, '어제 팀 회의 잘 끝났어. 다음 주에 다시 보기로 함');
});

test('routeTurn A·C: 범위 밖은 문구만, 고민은 도구 없는 짧은 글(검사 못 넘으면 정해 둔 문장)', async () => {
  const schedule = createSchedule();
  const out = await routeTurn({ decider: createFakeDecider(() => A('out_numbers')), provider: noModel, schedule, userText: '행운의 숫자 알려줘', today: TODAY, now: NOW });
  assert.equal(out.path, 'A');
  assert.match(out.reply, /행운의 숫자나 점수/);
  assert.equal(out.messages, undefined); // 범위 밖은 기록에 안 남겨요
  const seen = [];
  const provider = { complete: async req => { seen.push(req); return { text: '많이 지치셨겠어요. 오늘 저녁 일정 사이에 30분 쉬는 시간을 비워 보세요.', toolCalls: [], stop: 'end' }; } };
  const c = await routeTurn({ decider: createFakeDecider(() => A('worry')), provider, schedule, userText: '요즘 일이 너무 많아서 지쳐', today: TODAY, now: NOW });
  assert.equal(c.path, 'C');
  assert.deepEqual(seen[0].tools, []);
  assert.equal(seen[0].messages.length, 1);
  assert.match(c.reply, /지치셨겠어요/);
  const bad = { complete: async () => ({ text: '이번 달은 무조건 잘 풀려요.', toolCalls: [], stop: 'end' }) };
  const c2 = await routeTurn({ decider: createFakeDecider(() => A('worry')), provider: bad, schedule, userText: '이직할까 고민돼', today: TODAY, now: NOW });
  assert.equal(c2.check.fallback, true);
  assert.match(c2.reply, /빈 시간/);
});

test('Haiku 분류기: 질문이 스키마로, JSON 답이 길 나누기 답으로, 거절·잘림은 null', async () => {
  const qs = decisionQuestions({ people, events: [] });
  const schema = schemaOf(qs);
  assert.deepEqual(schema.properties.intent.enum, INTENTS.map(([v]) => v));
  assert.equal(schema.properties.crisis.type, 'boolean');
  assert.deepEqual(schema.properties.person.enum, ['p1', 'p2', 'none']);
  assert.equal(schema.additionalProperties, false);
  assert.ok(schema.required.includes('intent_confidence'));
  let sent;
  const reply = (body, stop = 'end_turn') => ({ messages: { create: async (req, opt) => { sent = { req, opt }; return { stop_reason: stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(body) }], usage: { input_tokens: 900, output_tokens: 60 } }; } } });
  const d = createClaudeDecider({ client: reply({ intent: 'tarot', intent_confidence: 1.3, crisis: false, multi: true, followup: false, person: 'none', person_confidence: 0.9 }) });
  const r = await d.decide({ input: '타로 봐줘 그리고 일정도', questions: qs });
  assert.deepEqual(r.answers.intent, { choice: 'tarot', confidence: 1 });
  assert.deepEqual(r.answers.multi, { probability: 1 });
  assert.deepEqual(r.answers.crisis, { probability: 0 });
  assert.equal(sent.req.model, 'claude-haiku-5-5');
  assert.equal(sent.req.output_config.effort, 'low');
  assert.equal(sent.req.output_config.format.type, 'json_schema');
  assert.match(sent.req.messages[0].content, /<말>타로 봐줘 그리고 일정도<\/말>/);
  assert.equal(await createClaudeDecider({ client: reply({}, 'refusal') }).decide({ input: 'x', questions: qs }), null);
  assert.equal(await createClaudeDecider({ client: reply({}, 'max_tokens') }).decide({ input: 'x', questions: qs }), null);
  const broken = { messages: { create: async () => { throw Object.assign(new Error('overloaded'), { status: 529 }); } } };
  await assert.rejects(createClaudeDecider({ client: broken }).decide({ input: 'x', questions: qs }), e => e.code === 'api');
});
