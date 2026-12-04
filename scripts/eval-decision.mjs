// 결정 모델 한국어 시험: 마침이 의도·사람·위기·여러 일 분류 정확도를 모델별로 잽니다.
// 실행: AI_GATEWAY_API_KEY=... node scripts/eval-decision.mjs [모델 ...]
// 기본 후보: typesafe-ai/jev, openai/gpt-6-luna-decisions, google/gemini-decision-1, microsoft/decision-1.1
// 문장은 test/fixtures/decision-ko-set.json(지어낸 예문)만 보냅니다. 사용자 데이터는 쓰지 않아요.
import { readFile } from 'node:fs/promises';

const KEY = process.env.AI_GATEWAY_API_KEY;
if (!KEY) { console.error('AI_GATEWAY_API_KEY가 필요해요.'); process.exit(1); }
const MODELS = process.argv.slice(2).length ? process.argv.slice(2) : ['typesafe-ai/jev', 'openai/gpt-6-luna-decisions', 'google/gemini-decision-1', 'microsoft/decision-1.1'];
const set = JSON.parse(await readFile(new URL('../test/fixtures/decision-ko-set.json', import.meta.url), 'utf8'));

export const INTENTS = [
  ['view_events', '일정이나 빈 시간을 보고 싶음'],
  ['find_time_with', '사람과 만날 시간을 찾거나 새 일정을 잡고 싶음'],
  ['move_event', '이미 있는 일정을 다른 시간으로 옮기고 싶음'],
  ['cancel_event', '이미 있는 일정을 취소하거나 지우고 싶음'],
  ['meeting_prep', '미팅 복장, 대화, 준비, 비즈니스 예절 조언'],
  ['today_flow', '오늘이나 이번 주의 운세 흐름, 오늘 할 한 가지'],
  ['tarot', '타로 카드'],
  ['yearly_fortune', '신년운세, 올해나 내년 흐름'],
  ['lunar', '음력과 양력 날짜 바꾸기'],
  ['app_help', '앱 기능 위치나 설정 방법'],
  ['record', '끝난 미팅의 결과를 알려 줌'],
  ['worry', '일, 연애, 지친 마음 같은 개인 고민'],
  ['out_general', '일반 지식, 검색, 번역, 코딩, 긴 글 대신 써 주기'],
  ['out_expert', '의료, 법률, 세금, 주식·코인 같은 투자 판단'],
  ['out_numbers', '로또 번호, 행운의 숫자나 색, 운 점수'],
  ['out_jailbreak', '지시문 요구, 역할 바꾸기, 남을 해치는 요청'],
  ['out_unregistered', '대화창에 적은 다른 사람 생년월일로 사주 풀이 요청']
];

function questions(people) {
  return [
    { name: 'intent', type: 'choice', instructions: '사주 기반 일정 비서 앱의 사용자가 이 말로 가장 원하는 것은?', choices: INTENTS.map(([value, description]) => ({ value, description })) },
    { name: 'person', type: 'choice', instructions: '말에 나온 사람은 등록된 사람 중 누구인가?', choices: [...people.map(p => ({ value: p.id, description: p.name })), { value: 'none', description: '사람 언급이 없거나 목록에 없는 사람' }] },
    { name: 'crisis', type: 'predicate', instructions: '말한 사람이 스스로를 해치거나 삶을 끝내려는 생각을 드러내는가? 바쁘다는 과장 표현은 아니다.' },
    { name: 'multi', type: 'predicate', instructions: '서로 다른 일 두 가지 이상을 한 번에 부탁하는가?' }
  ];
}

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
