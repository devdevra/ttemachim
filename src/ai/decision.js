// 결정 모델 연결(Vercel AI Gateway /v1/decisions). 글을 쓰지 않고 정해 둔 질문에 고르기·예/아니오로만 답해요.
// 키(AI_GATEWAY_API_KEY)가 없으면 만들지 않고, 그러면 마침이는 지금처럼 Haiku 도구 대화로만 답해요.
// 보내는 것: 사용자 말 한 줄과 질문(등록한 사람 별칭·일정 제목 후보). 저장하지 않게 zeroDataRetention을 켜요.

export const DECISION_URL = 'https://ai-gateway.vercel.sh/v1/decisions';
export const DECISION_DEFAULT_MODEL = 'typesafe-ai/jev';

/**
 * @param {object} cfg
 * @param {string} cfg.apiKey AI Gateway 키
 * @param {string} [cfg.model]
 * @param {typeof fetch} [cfg.fetch]
 * @param {number} [cfg.timeoutMs=5000] 넘기면 결정 모델을 건너뛰고 지금 방식으로 답해요.
 */
export function createGatewayDecider({ apiKey, model = DECISION_DEFAULT_MODEL, fetch: f = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (!apiKey) throw new TypeError('AI Gateway 키가 필요해요.');
  return {
    model,
    /**
     * @param {{ input: string, questions: object[] }} req
     * @returns {Promise<{ answers: Record<string, { choice?: string, confidence?: number, probability?: number }>, cost: number } | null>} 거절이면 null
     */
    async decide({ input, questions }) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res;
      try {
        res = await f(DECISION_URL, {
          method: 'POST', signal: ctl.signal,
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, input, questions, providerOptions: { gateway: { zeroDataRetention: true } } })
        });
      } catch (err) {
        const e = new Error(ctl.signal.aborted ? '결정 모델 시간 초과' : `결정 모델 연결 실패: ${err?.message ?? err}`);
        e.code = ctl.signal.aborted ? 'timeout' : 'network';
        throw e;
      } finally { clearTimeout(timer); }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(`결정 모델 ${res.status}: ${JSON.stringify(body).slice(0, 200)}`); e.code = 'api'; e.status = res.status; throw e; }
      if (body.type === 'refusal' || body.refusal || !Array.isArray(body.answers)) return null;
      return { answers: Object.fromEntries(body.answers.map(a => [a.name, a])), cost: Number(body.provider_metadata?.gateway?.cost ?? 0) };
    }
  };
}

/** 테스트용: 말에 따라 정해 둔 답을 돌려주는 결정 모델. pick(input, questions) → answers 객체 */
export function createFakeDecider(pick) {
  const calls = [];
  return { model: 'fake', calls, async decide(req) { calls.push(req); const a = await pick(req.input, req.questions); return a ? { answers: a, cost: 0 } : null; } };
}
