// Claude 어댑터. 공식 SDK(@anthropic-ai/sdk)를 씁니다. 키는 서버에서만 다루고 브라우저로 내려보내지 않습니다.
import Anthropic from '@anthropic-ai/sdk';

export const CLAUDE_DEFAULT_MODEL = 'claude-sonnet-5-5';
/** 서비스 기본 모델. 비용 계산(2026-11-30) 뒤 제이크가 정했습니다. */
export const SERVICE_MODEL = 'claude-haiku-5-5';
// 서버 쪽 대체 모델(fallbacks)은 Haiku 5.5에서 지원하지 않아 그 외 모델에만 보냅니다.
const supportsFallback = model => !/^claude-haiku/.test(model);
export const DEFAULT_EFFORT = 'medium';
// 생각 블록은 그것을 만든 대화 앞부분(system, tools, 이전 메시지)에 묶입니다. 날짜 문맥이 바뀌거나, 배포로 도구가 늘거나,
// 오래된 기록을 잘라 내면 앞부분이 달라져 2026-08-31 이후 계정에서는 400이 납니다. drop_block이면 맞지 않는 생각 블록만 버리고 이어 갑니다.
export const THINKING_BINDING_BETA = 'thinking-binding-controls-2026-08-01';

/**
 * @param {object} cfg
 * @param {string} [cfg.apiKey] 사용자가 넣은 키. 없으면 SDK가 환경 변수에서 찾습니다.
 * @param {string} [cfg.model]
 * @param {'low'|'medium'|'high'|'xhigh'|'max'} [cfg.effort='medium'] 추론 강도. Sonnet 5.5의 API 기본값은 high라서 명시적으로 보냅니다.
 * @param {object} [cfg.client] 테스트용 주입 클라이언트
 */
export function createClaudeProvider({ apiKey, model = CLAUDE_DEFAULT_MODEL, effort = DEFAULT_EFFORT, client } = {}) {
  const sdk = client ?? new Anthropic(apiKey ? { apiKey } : {});
  return {
    id: 'claude',
    model,
    effort,
    /** 한 번의 모델 호출. messages는 때마침 공통 형식(src/ai/messages.js)입니다. */
    async complete({ system, context, messages, tools = [] }) {
      // 도구 목록과 고정 지시문까지 캐시합니다(cache_control). 날짜처럼 바뀌는 내용은 그 뒤에 둡니다.
      const sys = [];
      if (system) sys.push({ type: 'text', text: system, cache_control: { type: 'ephemeral' } });
      if (context) sys.push({ type: 'text', text: context });
      let res;
      try {
        res = await sdk.beta.messages.create({
          model,
          max_tokens: 4000, // 마침이 답은 두세 문장 + 도구 호출이라 생각 포함해도 넉넉해요(2026-12-04 비용 기획).
          betas: [THINKING_BINDING_BETA, ...(supportsFallback(model) ? ['server-side-fallback-2026-07-01'] : [])],
          ...(supportsFallback(model) ? { fallbacks: 'default' } : {}), // 안전 분류기가 거절하면 서버가 대체 모델로 다시 실행합니다.
          thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
          output_config: { effort },
          system: sys,
          tools: tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters, strict: true })),
          messages: toClaudeMessages(messages)
        });
      } catch (err) {
        throw mapClaudeError(err);
      }
      if (res.stop_reason === 'refusal') {
        return { text: '', toolCalls: [], stop: 'refusal', providerContent: null, usage: res.usage };
      }
      const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
      const toolCalls = res.content.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, input: b.input }));
      const stop = res.stop_reason === 'tool_use' ? 'tool_use' : res.stop_reason === 'max_tokens' ? 'max_tokens' : 'end';
      // 생각 블록을 포함한 원본 content를 그대로 보관했다가 다음 요청에 되돌려 줍니다.
      return { text, toolCalls, stop, providerContent: { provider: 'claude', content: res.content }, usage: res.usage };
    }
  };
}

export function toClaudeMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.text });
    else if (m.role === 'assistant') {
      if (m.providerContent?.provider === 'claude') out.push({ role: 'assistant', content: m.providerContent.content });
      else {
        const content = [];
        if (m.text) content.push({ type: 'text', text: m.text });
        for (const c of m.toolCalls ?? []) content.push({ type: 'tool_use', id: c.id, name: c.name, input: c.input });
        out.push({ role: 'assistant', content });
      }
    } else if (m.role === 'tool') {
      // 한 턴의 도구 결과는 모두 하나의 user 메시지에 담습니다.
      out.push({ role: 'user', content: m.results.map(r => ({ type: 'tool_result', tool_use_id: r.id, content: JSON.stringify(r.output), ...(r.isError ? { is_error: true } : {}) })) });
    }
  }
  return out;
}

function mapClaudeError(err) {
  const e = new Error(err?.message ?? 'Claude 호출 실패');
  e.cause = err;
  e.status = err?.status;
  e.requestId = err?.requestID ?? err?.request_id;
  if (err instanceof Anthropic.AuthenticationError) e.code = 'auth';
  else if (err instanceof Anthropic.RateLimitError) e.code = 'rate_limit';
  else if (err instanceof Anthropic.BadRequestError) e.code = 'bad_request';
  else if (err instanceof Anthropic.APIConnectionError) e.code = 'network';
  else if (err instanceof Anthropic.APIError) e.code = err.status >= 500 ? 'server' : 'api';
  else e.code = 'unknown';
  return e;
}
