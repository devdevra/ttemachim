// 마침이 비서 루프. 어떤 모델이든 같은 도구와 같은 승인 규칙을 씁니다.
import { fourPillars } from '../engine/pillars.js';

export const SYSTEM_PROMPT = `당신은 '마침이'입니다. 사용자의 일정을 돕는 사주 기반 비서입니다.

하는 일: 사용자의 캘린더를 읽고, 날짜의 간지 흐름을 참고해 미팅 시간 후보를 고르고, 준비할 점을 짧게 조언합니다.

지켜야 할 것:
- 일정을 직접 추가하거나 바꿀 수 없습니다. propose_event로 후보를 올리면 사용자가 화면에서 승인합니다. 승인 전에는 "추가했어요"처럼 끝난 일로 말하지 마세요.
- 시간을 제안하기 전에 list_events로 그 기간의 일정을 확인하고, 겹치는 시간은 피하세요.
- 간지는 get_day_pillars 결과만 쓰세요. 직접 계산하거나 기억으로 답하지 마세요.
- 운세는 참고용 조언입니다. 결과를 장담하거나 불안을 키우는 표현, 건강·법률·투자 판단을 대신하는 말은 하지 않습니다.
- 답은 한국어로, 두세 문장 안에서 먼저 결론을 말하세요.`;

export const TOOLS = Object.freeze([
  {
    name: 'list_events', description: '주어진 기간의 캘린더 일정을 시작 시각 순으로 돌려줍니다. 시간을 제안하기 전에 부르세요.',
    parameters: { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: { from: { type: 'string', description: 'ISO 8601 시작 시각. 예: 2026-12-01T00:00:00+09:00' }, to: { type: 'string', description: 'ISO 8601 끝 시각' } } }
  },
  {
    name: 'get_day_pillars', description: '한국 날짜(YYYY-MM-DD)의 연주·월주·일주를 돌려줍니다. 날짜의 흐름을 말할 때 근거로 쓰세요.',
    parameters: { type: 'object', additionalProperties: false, required: ['date'], properties: { date: { type: 'string', description: 'YYYY-MM-DD' } } }
  },
  {
    name: 'propose_event', description: '일정 후보를 승인 카드로 올립니다. 캘린더는 바뀌지 않고, 사용자가 카드에서 고른 뒤에만 추가됩니다. 후보는 추천 순서로 1~5개.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['title', 'durationMinutes', 'options'],
      properties: {
        title: { type: 'string' }, durationMinutes: { type: 'integer' },
        options: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['start', 'reason'], properties: { start: { type: 'string', description: 'ISO 8601 시작 시각(+09:00 포함)' }, reason: { type: 'string', description: '이 시간을 고른 이유 한 줄' } } } }
      }
    }
  }
]);

export function runTool(schedule, call) {
  const i = call.input ?? {};
  if (i.__invalidJson !== undefined) throw new TypeError('도구 입력이 올바른 JSON이 아닙니다.');
  switch (call.name) {
    case 'list_events': return { events: schedule.listEvents(i.from, i.to) };
    case 'get_day_pillars': { const p = fourPillars({ date: i.date }); return { date: i.date, year: p.year.ko, month: p.month.ko, day: p.day.ko, hanja: `${p.year.hanja} ${p.month.hanja} ${p.day.hanja}` }; }
    case 'propose_event': { const p = schedule.propose(i); return { proposalId: p.id, status: 'pending', options: p.options, note: '사용자 승인 대기 중. 아직 캘린더에 추가되지 않았습니다.' }; }
    default: throw new RangeError(`없는 도구: ${call.name}`);
  }
}

/**
 * 사용자 말 한 번을 처리합니다.
 * @returns {{ reply: string, messages: object[], proposals: object[], stop: string }}
 */
export async function chatTurn({ provider, schedule, history = [], userText, today, maxSteps = 6 }) {
  // 바뀌지 않는 지시(system)와 날마다 바뀌는 내용(context)을 나눠서, 앞부분을 캐시로 다시 쓸 수 있게 합니다.
  const system = SYSTEM_PROMPT;
  const context = `오늘은 ${today}(한국 시간)입니다.`;
  const messages = [...history, { role: 'user', text: userText }];
  const before = new Set(schedule.pending().map(p => p.id));
  let reply = '', stop = 'end';
  for (let step = 0; step < maxSteps; step++) {
    const r = await provider.complete({ system, context, messages, tools: TOOLS });
    messages.push({ role: 'assistant', text: r.text, toolCalls: r.toolCalls, providerContent: r.providerContent });
    stop = r.stop;
    if (r.stop === 'refusal') { reply = '이 요청은 도와드리기 어려워요. 다른 방식으로 말씀해 주시겠어요?'; break; }
    if (r.stop !== 'tool_use' || !r.toolCalls.length) { reply = r.text; break; }
    const results = r.toolCalls.map(c => {
      try { return { id: c.id, output: runTool(schedule, c) }; }
      catch (err) { return { id: c.id, output: { error: err.message }, isError: true }; }
    });
    messages.push({ role: 'tool', results });
    if (step === maxSteps - 1) { stop = 'max_steps'; reply = r.text || '확인할 것이 많아 여기서 멈췄어요. 조금 더 좁혀서 말씀해 주세요.'; }
  }
  return { reply, messages, proposals: schedule.pending().filter(p => !before.has(p.id)), stop };
}
