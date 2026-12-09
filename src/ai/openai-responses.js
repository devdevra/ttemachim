// OpenAI 어댑터(Responses API). GPT-6 계열은 도구 호출에 Responses API가 필요합니다.
// 근거: developers.openai.com/api/docs/guides/latest-model ("tool calling requires Responses"),
//       developers.openai.com/api/docs/models (gpt-6.1-terra, reasoning: none/low/medium/high/xhigh/max)
export const OPENAI_DEFAULT_MODEL = 'gpt-6.1-terra';

/**
 * @param {object} cfg
 * @param {string} cfg.apiKey
 * @param {string} [cfg.model]
 * @param {'none'|'low'|'medium'|'high'|'xhigh'|'max'} [cfg.effort='medium']
 * @param {string} [cfg.baseUrl='https://api.openai.com/v1']
 * @param {typeof fetch} [cfg.fetch]
 */
export function createOpenAIResponsesProvider({ apiKey, model = OPENAI_DEFAULT_MODEL, effort = 'medium', baseUrl = 'https://api.openai.com/v1', fetch: f = globalThis.fetch } = {}) {
  const base = baseUrl.replace(/\/+$/, '');
  return {
    id: 'openai',
    model,
    effort,
    async complete({ system: fixed, context, messages, tools = [] }) {
      const system = [fixed, context].filter(Boolean).join('\n\n');
      const body = {
        model,
        ...(system ? { instructions: system } : {}),
        input: toResponsesInput(messages),
        reasoning: { effort },
        // 대화 내용을 OpenAI에 저장하지 않고, 추론 내용은 암호화된 채로 받아 다음 요청에 돌려줍니다.
        store: false,
        include: ['reasoning.encrypted_content'],
        ...(tools.length ? { tools: tools.map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: true })) } : {})
      };
      let res;
      try {
        res = await f(`${base}/responses`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` }, body: JSON.stringify(body) });
      } catch (err) {
        throw Object.assign(new Error('OpenAI 서버에 연결하지 못했습니다.'), { code: 'network', cause: err });
      }
      if (!res.ok) {
        const code = res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'rate_limit' : res.status >= 500 ? 'server' : 'bad_request';
        throw Object.assign(new Error(`OpenAI 오류 ${res.status}`), { code, status: res.status });
      }
      const data = await res.json();
      const output = Array.isArray(data.output) ? data.output : [];
      let text = '', refused = false;
      const toolCalls = [];
      for (const item of output) {
        if (item.type === 'message') {
          for (const c of item.content ?? []) {
            if (c.type === 'output_text') text += c.text;
            else if (c.type === 'refusal') refused = true;
          }
        } else if (item.type === 'function_call') {
          let input;
          try { input = JSON.parse(item.arguments || '{}'); } catch { input = { __invalidJson: item.arguments ?? '' }; }
          toolCalls.push({ id: item.call_id, name: item.name, input });
        }
      }
      const reason = data.incomplete_details?.reason;
      const stop = refused || reason === 'content_filter' ? 'refusal' : toolCalls.length ? 'tool_use' : reason === 'max_output_tokens' ? 'max_tokens' : 'end';
      return { text, toolCalls, stop, providerContent: { provider: 'openai', output }, usage: data.usage ?? null };
    }
  };
}

export function toResponsesInput(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.text });
    else if (m.role === 'assistant') {
      // 같은 제공자의 응답이면 추론 항목까지 원본 그대로 돌려줍니다.
      if (m.providerContent?.provider === 'openai') { out.push(...m.providerContent.output); continue; }
      if (m.text) out.push({ role: 'assistant', content: m.text });
      for (const c of m.toolCalls ?? []) out.push({ type: 'function_call', call_id: c.id, name: c.name, arguments: JSON.stringify(c.input) });
    } else if (m.role === 'tool') {
      for (const r of m.results) out.push({ type: 'function_call_output', call_id: r.id, output: JSON.stringify(r.output) });
    }
  }
  return out;
}
