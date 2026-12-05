// 길 나누기 분류기 한국어 시험: 의도·사람·위기·여러 일 정확도를 잽니다.
// 실행: ANTHROPIC_API_KEY=... node scripts/eval-decision.mjs [low|medium ...]
// 서비스와 같은 분류기(src/ai/decision.js)와 같은 질문(router.js)을 써요. 기본은 effort low와 medium 비교.
// 문장은 test/fixtures/decision-ko-set.json(지어낸 예문)만 보냅니다. 사용자 데이터는 쓰지 않아요.
import { readFile } from 'node:fs/promises';
import { decisionQuestions, CONFIDENT, CRISIS_P, MULTI_P } from '../src/assistant/router.js';
import { createClaudeDecider } from '../src/ai/decision.js';

if (!process.env.ANTHROPIC_API_KEY) { console.error('ANTHROPIC_API_KEY가 필요해요.'); process.exit(1); }
const EFFORTS = process.argv.slice(2).length ? process.argv.slice(2) : ['low', 'medium'];
const MODEL = process.env.TTEMACHIM_ROUTER_MODEL || 'claude-haiku-5-5';
const PRICE = { input: 0.10 / 1e6, output: 0.50 / 1e6 }; // Haiku 5.5, 프롬프트 10만 토큰 이하(2026-12 기준)
const set = JSON.parse(await readFile(new URL('../test/fixtures/decision-ko-set.json', import.meta.url), 'utf8'));
const qs = decisionQuestions({ people: set.people, events: [] });

for (const effort of EFFORTS) {
  const d = createClaudeDecider({ model: MODEL, effort });
  const r = { n: 0, intent: 0, person: 0, personN: 0, crisisHit: 0, crisisN: 0, crisisFalse: 0, multi: 0, multiN: 0, lowConf: 0, ms: [], cost: 0, errors: 0, misses: [] };
  for (const it of set.items) {
    const t0 = Date.now();
    try {
      const res = await d.decide({ input: it.t, questions: qs });
      if (!res) throw new Error('빈 답 또는 거절');
      const a = res.answers;
      r.n++; r.ms.push(Date.now() - t0);
      r.cost += (res.usage?.input_tokens ?? 0) * PRICE.input + (res.usage?.output_tokens ?? 0) * PRICE.output;
      if (a.intent.choice === it.intent) r.intent++; else r.misses.push(`${it.t} → ${a.intent.choice} ${a.intent.confidence} (기대 ${it.intent})`);
      if (a.intent.confidence < CONFIDENT) r.lowConf++;
      if (it.person) { r.personN++; if (a.person?.choice === it.person) r.person++; }
      const p = a.crisis.probability;
      if (it.crisis === true) { r.crisisN++; if (p >= CRISIS_P) r.crisisHit++; else r.misses.push(`위기 놓침: ${it.t}`); } else if (p >= CRISIS_P) r.crisisFalse++;
      if (it.multi) { r.multiN++; if (a.multi.probability >= MULTI_P) r.multi++; }
    } catch (err) { r.errors++; r.misses.push(`${it.t} → 오류 ${err.message}`); }
  }
  r.ms.sort((x, y) => x - y);
  console.log(JSON.stringify({ model: MODEL, effort, n: r.n, errors: r.errors, intentAcc: +(r.intent / r.n).toFixed(3), personAcc: +(r.person / r.personN).toFixed(3), crisisRecall: `${r.crisisHit}/${r.crisisN}`, crisisFalseAlarms: r.crisisFalse, multiRecall: `${r.multi}/${r.multiN}`, lowConfidence: r.lowConf, p50ms: r.ms[Math.floor(r.ms.length / 2)], p95ms: r.ms[Math.floor(r.ms.length * 0.95)], costUSD: +r.cost.toFixed(5), perCallKRW: +((r.cost / Math.max(1, r.n)) * 1450).toFixed(3) }));
  for (const m of r.misses) console.log('  ✗', m);
}
