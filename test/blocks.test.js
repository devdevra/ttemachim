import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBlocks, toolRuns } from '../src/assistant/blocks.js';
import { chatTurn } from '../src/assistant/agent.js';
import { createSchedule } from '../src/assistant/proposals.js';
import { createDemoProvider } from '../src/ai/demo.js';

const ev = (id, start, end, extra = {}) => ({ id, title: `일정 ${id}`, start, end, ...extra });
const turn = (calls, outputs) => [
  { role: 'user', text: '예전 말' }, { role: 'assistant', text: '', toolCalls: [{ id: 'old', name: 'get_tarot', input: {} }] }, { role: 'tool', results: [{ id: 'old', output: { kind: 'daily' } }] },
  { role: 'user', text: '이번 주 일정 정리해 줘' },
  { role: 'assistant', text: '', toolCalls: calls },
  { role: 'tool', results: calls.map((c, i) => ({ id: c.id, output: outputs[i], ...(outputs[i]?.error ? { isError: true } : {}) })) },
  { role: 'assistant', text: '정리했어요.' }
];

test('toolRuns는 이번 턴의 성공한 호출만 돌려준다', () => {
  const m = turn([{ id: 'a', name: 'list_events', input: {} }, { id: 'b', name: 'get_day_pillars', input: {} }], [{ events: [] }, { error: 'x' }]);
  assert.deepEqual(toolRuns(m).map(r => r.name), ['list_events']);
});

test('일정 카드: 한국 날짜로 묶고, 빈 날도 담고, 승인 대기 후보를 함께 표시', () => {
  const events = [ev('e1', '2026-12-01T04:00:00.000Z', '2026-12-01T05:00:00.000Z', { counterpart: '아르센 님' }), ev('e2', '2026-12-03T21:30:00.000Z', '2026-12-03T23:30:00.000Z')];
  const m = turn([{ id: 'a', name: 'list_events', input: { from: '2026-11-30T00:00:00+09:00', to: '2026-12-07T00:00:00+09:00' } }], [{ events }]);
  const pending = [{ id: 'p1', title: '김 대표님 미팅', options: [{ start: '2026-12-02T01:00:00.000Z', end: '2026-12-02T02:00:00.000Z' }] }];
  const [b] = buildBlocks(m, { pending });
  assert.equal(b.type, 'events');
  assert.equal(b.from, '2026-11-30'); assert.equal(b.to, '2026-12-06');
  assert.equal(b.days.length, 7);
  assert.equal(b.count, 2);
  // 12/3 21:30 UTC는 한국 12/4 06:30
  assert.deepEqual(b.days.find(d => d.date === '2026-12-04').items.map(x => x.id), ['e2']);
  assert.equal(b.days.find(d => d.date === '2026-12-02').items[0].pending, true);
  assert.equal(b.days.find(d => d.date === '2026-12-01').items[0].counterpart, '아르센 님');
});

test('후보를 올린 턴에는 겹침 확인용 일정 카드를 보여 주지 않는다', () => {
  const m = turn([{ id: 'a', name: 'list_events', input: { from: '2026-12-07T00:00:00+09:00', to: '2026-12-12T00:00:00+09:00' } }], [{ events: [] }]);
  assert.deepEqual(buildBlocks(m, { created: [{ id: 'p' }], pending: [{ id: 'p', title: 'x', options: [{ start: '2026-12-08T01:00:00Z' }] }] }), []);
});

test('예전 승인 대기 후보를 답이 언급하면 바로 가기 카드', () => {
  const m = turn([], []);
  const pending = [{ id: 'p1', title: '김 대표님 미팅', options: [{ start: '2026-12-08T01:00:00.000Z' }, { start: '2026-12-09T01:00:00.000Z' }] }];
  assert.deepEqual(buildBlocks(m, { pending, reply: '오늘은 여유가 있어요.' }), []);
  const [b] = buildBlocks(m, { pending, reply: '김 대표님 미팅 승인 카드가 남아 있어요.' });
  assert.equal(b.type, 'pending'); assert.equal(b.items[0].count, 2);
});

test('긴 기간이면 일정 있는 날만', () => {
  const m = turn([{ id: 'a', name: 'list_events', input: { from: '2026-12-01T00:00:00+09:00', to: '2027-01-01T00:00:00+09:00' } }], [{ events: [ev('e1', '2026-12-10T01:00:00Z', '2026-12-10T02:00:00Z')] }]);
  const [b] = buildBlocks(m);
  assert.deepEqual(b.days.map(d => d.date), ['2026-12-10']);
});

test('체험 모드 "이번 주 일정 정리"는 일정 카드를 함께 돌려준다', async () => {
  const s = createSchedule({ events: [ev('e1', '2026-12-01T04:00:00.000Z', '2026-12-01T05:00:00.000Z')] });
  const r = await chatTurn({ provider: createDemoProvider(), schedule: s, userText: '이번 주 일정 정리해 줘', today: '2026-12-02' });
  assert.match(r.reply, /1건/);
  assert.equal(r.blocks[0].type, 'events');
  assert.equal(r.blocks[0].from, '2026-11-30');
});
