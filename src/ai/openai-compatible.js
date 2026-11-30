// OpenAI 호환(chat/completions) 어댑터. OpenAI, OpenRouter, Gemini 호환 주소, 사용자가 직접 넣은 주소에 씁니다.
// Claude는 이 파일이 아니라 claude.js(공식 SDK)를 씁니다.
export const PRESETS = Object.freeze({
  gemini: { label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  // OpenRouter는 통합 reasoning 파라미터를 받습니다(openrouter.ai/docs/guides/best-practices/reasoning-tokens).
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-6.1-terra', reasoning: true },
  custom: { label: '직접 추가', baseUrl: null }
});

/**
 * @param {object} cfg
 * @param {keyof typeof PRESETS} [cfg.preset='custom']
 * @param {string} [cfg.baseUrl] custom일 때 필수. https 주소만 허용합니다.
 * @param {string} cfg.apiKey
 * @param {string} cfg.model 사용자가 고른 모델 이름. 기본값을 추측하지 않습니다.
 * @param {typeof fetch} [cfg.fetch]
 */
export function createOpenAICompatibleProvider({ preset = 'custom', baseUrl, apiKey, model = PRESETS[preset]?.defaultModel, effort = 'medium', fetch: f = globalThis.fetch }) {
  const base = (baseUrl ?? PRESETS[preset]?.baseUrl ?? '').replace(/\/+$/, '');
  if (!/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(base)) throw new TypeError('모델 주소는 https여야 합니다(내 컴퓨터 주소만 http 허용).');
  if (!model) throw new TypeError('모델 이름이 필요합니다.');
  return {
    id: preset,
    model,
    effort: PRESETS[preset]?.reasoning ? effort : null,
    async complete({ system: fixed, context, messages, tools = [] }) {
      const system = [fixed, context].filter(Boolean).join('\n\n');
      const body = {
        model,
        messages: toOpenAIMessages(system, messages),
        ...(PRESETS[preset]?.reasoning && effort ? { reasoning: { effort } } : {}),
        ...(tools.length ? { tools: tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {})
      };
      let res;
      try {
        res = await f(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
          body: JSON.stringify(body)
        });
      } catch (err) {
        throw Object.assign(new Error('모델 서버에 연결하지 못했습니다.'), { code: 'network', cause: err });
      }
      if (!res.ok) {
        const code = res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'rate_limit' : res.status >= 500 ? 'server' : 'bad_request';
        throw Object.assign(new Error(`모델 서버 오류 ${res.status}`), { code, status: res.status });
      }
      const data = await res.json();
      const choice = data.choices?.[0];
      if (!choice) throw Object.assign(new Error('모델 응답이 비어 있습니다.'), { code: 'server' });
      const msg = choice.message ?? {};
      const toolCalls = [];
      for (const c of msg.tool_calls ?? []) {
        let input;
        try { input = JSON.parse(c.function?.arguments || '{}'); }
        catch { input = { __invalidJson: c.function?.arguments ?? '' }; }
        toolCalls.push({ id: c.id, name: c.function?.name, input });
      }
      const stop = toolCalls.length ? 'tool_use' : choice.finish_reason === 'length' ? 'max_tokens' : choice.finish_reason === 'content_filter' ? 'refusal' : 'end';
      return { text: typeof msg.content === 'string' ? msg.content : '', toolCalls, stop, providerContent: null, usage: data.usage ?? null };
    }
  };
}

export function toOpenAIMessages(system, messages) {
  const out = system ? [{ role: 'system', content: system }] : [];
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.text });
    else if (m.role === 'assistant') {
      out.push({
        role: 'assistant', content: m.text || null,
        ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) } : {})
      });
    } else if (m.role === 'tool') {
      for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.id, content: JSON.stringify(r.output) });
    }
  }
  return out;
}
