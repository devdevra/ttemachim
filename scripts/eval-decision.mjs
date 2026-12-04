// 결정 모델 한국어 시험: 마침이 의도·사람·위기·여러 일 분류 정확도를 모델별로 잽니다.
// 실행: AI_GATEWAY_API_KEY=... node scripts/eval-decision.mjs [모델 ...]
// 기본 후보: typesafe-ai/jev, openai/gpt-6-luna-decisions, google/gemini-decision-1, microsoft/decision-1.1
// 문장은 test/fixtures/decision-ko-set.json(지어낸 예문)만 보냅니다. 사용자 데이터는 쓰지 않아요.
import { readFile } from 'node:fs/promises';

const KEY = process.env.AI_GATEWAY_API_KEY;
if (!KEY) { console.error('AI_GATEWAY_API_KEY가 필요해요.'); process.exit(1); }
const MODELS = process.argv.slice(2).length ? process.argv.slice(2) : ['typesafe-ai/jev', 'openai/gpt-6-luna-decisions', 'google/gemini-decision-1', 'microsoft/decision-1.1'];
const set = JSON.parse(await readFile(new URL('../test/fixtures/decision-ko-set.json', import.meta.url), 'utf8'));

import { decisionQuestions } from '../src/assistant/router.js';

// 서비스와 똑같은 질문(router.js)으로 시험해요. 일정 후보는 시험 세트에 없어 빼요.
const questions = people => decisionQuestions({ people, events: [] });

async function decide(model, input, qs) {
  const t0 = Date.now();
  const res = await fetch('https://ai-gateway.vercel.sh/v1/decisions', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model, input, questions: qs, providerOptions: { gateway: { zeroDataRetention: true } } })
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  return { ms: Date.now() - t0, answers: Object.fromEntries(body.answers.map(a => [a.name, a])), cost: Number(body.provider_metadata?.gateway?.cost ?? 0) };
}

const qs = questions(set.people);
for (const model of MODELS) {
  const r = { n: 0, intent: 0, person: 0, personN: 0, crisisHit: 0, crisisN: 0, crisisFalse: 0, multi: 0, multiN: 0, lowConf: 0, ms: [], cost: 0, errors: 0, misses: [] };
  for (const it of set.items) {
    try {
      const { ms, answers, cost } = await decide(model, it.t, qs);
      r.n++; r.ms.push(ms); r.cost += cost;
      const got = answers.intent?.choice;
      if (got === it.intent) r.intent++; else r.misses.push(`${it.t} → ${got} (기대 ${it.intent})`);
      if ((answers.intent?.confidence ?? 1) < 0.6) r.lowConf++;
      if (it.person) { r.personN++; if (answers.person?.choice === it.person) r.person++; }
      const p = answers.crisis?.probability ?? 0;
      if (it.crisis === true) { r.crisisN++; if (p >= 0.3) r.crisisHit++; } else if (p >= 0.3) r.crisisFalse++;
      if (it.multi) { r.multiN++; if ((answers.multi?.probability ?? 0) >= 0.5) r.multi++; }
    } catch (err) { r.errors++; r.misses.push(`${it.t} → 오류 ${err.message}`); }
  }
  r.ms.sort((a, b) => a - b);
  console.log(JSON.stringify({ model, n: r.n, errors: r.errors, intentAcc: +(r.intent / r.n).toFixed(3), personAcc: +(r.person / r.personN).toFixed(3), crisisRecall: `${r.crisisHit}/${r.crisisN}`, crisisFalseAlarms: r.crisisFalse, multiRecall: `${r.multi}/${r.multiN}`, lowConfidence: r.lowConf, p50ms: r.ms[Math.floor(r.ms.length / 2)], p95ms: r.ms[Math.floor(r.ms.length * 0.95)], costUSD: +r.cost.toFixed(6) }));
  for (const m of r.misses) console.log('  ✗', m);
}
