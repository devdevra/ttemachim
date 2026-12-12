import test from 'node:test';
import assert from 'node:assert/strict';
import { createSchedule } from '../src/assistant/proposals.js';
import { chatTurn, TOOLS, runTool } from '../src/assistant/agent.js';
import { createProvider, maskKey } from '../src/ai/index.js';
import { toClaudeMessages, SERVICE_MODEL } from '../src/ai/claude.js';

const busy = { id: 'e1', title: '내부 회의', start: '2026-12-03T05:00:00.000Z', end: '2026-12-03T06:00:00.000Z' };

test('제안만으로는 캘린더가 바뀌지 않고, 승인해야 추가된다', () => {
  const s = createSchedule({ events: [busy] });
  const p = s.propose({ title: '김 대표님 미팅', durationMinutes: 50, options: [{ start: '2026-12-01T14:00:00+09:00', reason: '앞뒤 일정 없음' }, { start: '2026-12-03T14:30:00+09:00', reason: '겹침' }] });
  assert.equal(s.snapshot().events.length, 1);
  assert.deepEqual(p.options[1].conflicts, ['내부 회의']);
  const ev = s.approve(p.id, 0);
  assert.equal(ev.start, '2026-12-01T05:00:00.000Z');
  assert.equal(s.snapshot().events.length, 2);
  assert.throws(() => s.approve(p.id, 0), /이미 처리/);
});

test('모델 도구에는 승인·삭제가 없다', () => {
  assert.deepEqual(TOOLS.map(t => t.name), ['list_events', 'get_day_pillars', 'get_meeting_advice', 'get_daily_briefing', 'list_people', 'find_times_with', 'get_tarot', 'get_yearly_fortune', 'convert_lunar', 'get_my_saju', 'say_out_of_scope', 'propose_event', 'propose_move_event', 'propose_cancel_event']);
  for (const name of ['approve', 'update_event', 'delete_event', 'remove']) assert.throws(() => runTool(createSchedule(), { name, input: {} }), RangeError);
});

test('비서 루프: 도구 호출 -> 결과 전달 -> 최종 답, 제안은 승인 대기', async () => {
  const s = createSchedule({ events: [busy] });
  const seen = [];
  const script = [
    { text: '', stop: 'tool_use', toolCalls: [{ id: 't1', name: 'list_events', input: { from: '2026-11-30T00:00:00+09:00', to: '2026-12-05T00:00:00+09:00' } }, { id: 't2', name: 'get_day_pillars', input: { date: '2026-12-01' } }] },
    { text: '', stop: 'tool_use', toolCalls: [{ id: 't3', name: 'propose_event', input: { title: '김 대표님 미팅', durationMinutes: 50, options: [{ start: '2026-12-01T14:00:00+09:00', reason: '앞뒤 일정 없음' }] } }] },
    { text: '후보를 올렸어요. 카드에서 골라 주세요.', stop: 'end', toolCalls: [] }
  ];
  const provider = { id: 'fake', complete: async req => { seen.push(structuredClone(req.messages)); return { providerContent: null, usage: null, ...script.shift() }; } };
  const r = await chatTurn({ provider, schedule: s, userText: '다음 주에 김 대표님이랑 미팅 잡아 줘', today: '2026-11-29' });
  assert.equal(r.reply, '후보를 올렸어요. 카드에서 골라 주세요.');
  assert.equal(r.proposals.length, 1);
  assert.equal(s.snapshot().events.length, 1); // 아직 추가 안 됨
  const toolMsg = seen[1].at(-1);
  assert.equal(toolMsg.role, 'tool');
  assert.equal(toolMsg.results.length, 2); // 한 턴의 결과는 한 메시지에
  assert.equal(toolMsg.results[1].output.day, '기유');
});

test('도구 오류는 모델에게 오류 결과로 돌려준다', async () => {
  const script = [
    { text: '', stop: 'tool_use', toolCalls: [{ id: 'a', name: 'get_day_pillars', input: { date: '1800-01-01' } }] },
    { text: '그 날짜는 계산 범위 밖이에요.', stop: 'end', toolCalls: [] }
  ];
  let second;
  const provider = { complete: async req => { second = structuredClone(req.messages); return { providerContent: null, ...script.shift() }; } };
  const r = await chatTurn({ provider, schedule: createSchedule(), userText: 'x', today: '2026-11-29' });
  assert.equal(second.at(-1).results[0].isError, true);
  assert.equal(r.stop, 'end');
});

test('OpenAI 호환 어댑터: 요청 형식과 도구 호출 해석', async () => {
  let sent;
  const fetch = async (url, init) => { sent = { url, init, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_events', arguments: '{"from":"a","to":"b"}' } }] } }] }) }; };
  const p = createProvider({ kind: 'openrouter', apiKey: 'sk-test-1234', model: 'some/model', fetch });
  const r = await p.complete({ system: 's', messages: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: '', toolCalls: [{ id: 'c0', name: 'list_events', input: {} }] }, { role: 'tool', results: [{ id: 'c0', output: { events: [] } }] }], tools: TOOLS });
  assert.equal(sent.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(sent.init.headers.authorization, 'Bearer sk-test-1234');
  assert.deepEqual(sent.body.messages.map(m => m.role), ['system', 'user', 'assistant', 'tool']);
  assert.equal(sent.body.tools.length, 14);
  assert.deepEqual(r.toolCalls, [{ id: 'c1', name: 'list_events', input: { from: 'a', to: 'b' } }]);
  assert.equal(r.stop, 'tool_use');
});

test('OpenAI 호환 어댑터: 오류 분류와 주소 검증', async () => {
  const p = createProvider({ kind: 'custom', baseUrl: 'https://llm.example.com/v1/', apiKey: 'k', model: 'm', fetch: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(p.complete({ messages: [] }), e => e.code === 'auth');
  assert.throws(() => createProvider({ kind: 'custom', baseUrl: 'http://evil.example.com', apiKey: 'k', model: 'm' }), TypeError);
  assert.throws(() => createProvider({ kind: 'custom', baseUrl: 'https://x.example.com/v1', apiKey: 'k' }), /모델 이름/);
  assert.throws(() => createProvider({ kind: 'nope' }), TypeError);
});

test('Claude 어댑터: 요청 형식, 원본 content 보존, 거절 처리', async () => {
  let sent;
  const content = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: '확인할게요.' }, { type: 'tool_use', id: 'tu1', name: 'get_day_pillars', input: { date: '2026-12-01' } }];
  const client = { beta: { messages: { create: async req => { sent = req; return { stop_reason: 'tool_use', content, usage: {} }; } } } };
  const p = createProvider({ kind: 'claude', client });
  const r = await p.complete({ system: 's', messages: [{ role: 'user', text: 'hi' }], tools: TOOLS });
  assert.equal(sent.model, 'claude-sonnet-5-5');
  assert.deepEqual(sent.output_config, { effort: 'medium' });
  assert.deepEqual(sent.thinking, { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
  assert.deepEqual(sent.betas, ['thinking-binding-controls-2026-08-01', 'server-side-fallback-2026-07-01']);
  assert.equal(sent.fallbacks, 'default');
  assert.equal(sent.tool_choice, undefined);
  assert.ok(sent.tools.every(t => t.strict === true && t.input_schema.additionalProperties === false));
  assert.deepEqual(r.toolCalls, [{ id: 'tu1', name: 'get_day_pillars', input: { date: '2026-12-01' } }]);
  // 다음 요청에는 생각 블록을 포함한 원본이 그대로 들어간다
  const next = toClaudeMessages([{ role: 'user', text: 'hi' }, { role: 'assistant', text: r.text, toolCalls: r.toolCalls, providerContent: r.providerContent }, { role: 'tool', results: [{ id: 'tu1', output: { day: '기유' } }] }]);
  assert.equal(next[1].content, content);
  assert.deepEqual(next[2].content[0], { type: 'tool_result', tool_use_id: 'tu1', content: '{"day":"기유"}' });
  const refuse = createProvider({ kind: 'claude', client: { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [], usage: {} }) } } } });
  assert.equal((await refuse.complete({ system: 's', messages: [{ role: 'user', text: 'x' }] })).stop, 'refusal');
});

test('Claude 어댑터: Haiku 5.5는 대체 모델 없이 보내고, 고정 지시문만 캐시한다', async () => {
  let sent;
  const client = { beta: { messages: { create: async req => { sent = req; return { stop_reason: 'end_turn', content: [{ type: 'text', text: '네' }], usage: {} }; } } } };
  const p = createProvider({ kind: 'claude', model: SERVICE_MODEL, client });
  await p.complete({ system: '고정 지시', context: '오늘은 2026-12-01', messages: [{ role: 'user', text: 'hi' }], tools: TOOLS });
  assert.equal(sent.model, 'claude-haiku-5-5');
  assert.equal(sent.fallbacks, undefined);
  assert.deepEqual(sent.betas, ['thinking-binding-controls-2026-08-01']);
  assert.deepEqual(sent.thinking, { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
  assert.deepEqual(sent.output_config, { effort: 'medium' });
  assert.deepEqual(sent.system, [{ type: 'text', text: '고정 지시', cache_control: { type: 'ephemeral' } }, { type: 'text', text: '오늘은 2026-12-01' }]);
});

test('키는 끝 4자리만 보인다', () => { assert.equal(maskKey('sk-ant-abcdef4f2a'), '····4f2a'); assert.equal(maskKey(''), '····'); });

test('OpenRouter: 기본 모델과 통합 reasoning 파라미터', async () => {
  let body;
  const fetch = async (_u, init) => { body = JSON.parse(init.body); return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '네' } }] }) }; };
  const p = createProvider({ kind: 'openrouter', apiKey: 'k', fetch });
  assert.equal(p.model, 'openai/gpt-6.1-terra');
  await p.complete({ messages: [{ role: 'user', text: 'hi' }] });
  assert.deepEqual(body.reasoning, { effort: 'medium' });
  const g = createProvider({ kind: 'gemini', apiKey: 'k', model: 'm', fetch });
  await g.complete({ messages: [{ role: 'user', text: 'hi' }] });
  assert.equal(body.reasoning, undefined);
});

test('OpenAI(Responses API): 기본값, 도구 호출, 추론 항목 되돌려주기, 거절', async () => {
  const sent = [];
  const output = [
    { type: 'reasoning', id: 'rs_1', encrypted_content: 'enc', summary: [] },
    { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'get_day_pillars', arguments: '{"date":"2026-12-01"}' }
  ];
  const replies = [{ status: 'completed', output }, { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '12월 1일은 기유일이에요.' }] }] }];
  const fetch = async (url, init) => { sent.push({ url, init, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => replies.shift() }; };
  const p = createProvider({ kind: 'openai', apiKey: 'sk-1', fetch });
  assert.equal(p.model, 'gpt-6.1-terra');
  const r1 = await p.complete({ system: 'sys', messages: [{ role: 'user', text: 'hi' }], tools: TOOLS });
  const b = sent[0].body;
  assert.equal(sent[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(sent[0].init.headers.authorization, 'Bearer sk-1');
  assert.deepEqual(b.reasoning, { effort: 'medium' });
  assert.equal(b.store, false);
  assert.equal(b.instructions, 'sys');
  assert.ok(b.tools.every(t => t.type === 'function' && t.strict === true && t.parameters.additionalProperties === false));
  assert.deepEqual(r1.toolCalls, [{ id: 'call_1', name: 'get_day_pillars', input: { date: '2026-12-01' } }]);
  assert.equal(r1.stop, 'tool_use');
  const r2 = await p.complete({ system: 'sys', tools: TOOLS, messages: [
    { role: 'user', text: 'hi' },
    { role: 'assistant', text: r1.text, toolCalls: r1.toolCalls, providerContent: r1.providerContent },
    { role: 'tool', results: [{ id: 'call_1', output: { day: '기유' } }] }
  ] });
  const input = sent[1].body.input;
  assert.equal(input[1].type, 'reasoning'); // 추론 항목을 그대로 돌려준다
  assert.deepEqual(input[3], { type: 'function_call_output', call_id: 'call_1', output: '{"day":"기유"}' });
  assert.equal(r2.text, '12월 1일은 기유일이에요.');
  assert.equal(r2.stop, 'end');
  const refuse = createProvider({ kind: 'openai', apiKey: 'k', fetch: async () => ({ ok: true, json: async () => ({ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }) }) });
  assert.equal((await refuse.complete({ messages: [{ role: 'user', text: 'x' }] })).stop, 'refusal');
  const bad = createProvider({ kind: 'openai', apiKey: 'k', fetch: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(bad.complete({ messages: [] }), e => e.code === 'auth');
});

test('convert_lunar 도구: 양력↔음력', () => {
  const sch = createSchedule();
  assert.deepEqual(runTool(sch, { name: 'convert_lunar', input: { date: '1990-05-15' } }).lunar, { year: 1990, month: 4, day: 21, leap: false });
  assert.equal(runTool(sch, { name: 'convert_lunar', input: { year: 2023, month: 2, day: 1, leap: true } }).solar, '2023-03-22');
  assert.throws(() => runTool(sch, { name: 'convert_lunar', input: { year: 2026, month: 3, day: 1, leap: true } }), /윤3월이 없어요/);
});
