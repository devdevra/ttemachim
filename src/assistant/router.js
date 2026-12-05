// 마침이 길 나누기. 분류기(Haiku 구조화 출력 한 번)가 말 한 줄을 정해 둔 질문으로 나누고, 서버가 길을 고릅니다.
//   A: 정해 둔 문구(범위 밖·위기·앱 사용법). 모델 글 없음, 횟수 안 셈.
//   B: 기존 엔진·카드 + 규칙 문장. 모델 글 없음.
//   C: 도구 없는 짧은 글(Haiku 한 번). 고민·도구 없이 답할 수 있는 말.
//   D: 지금의 Haiku 도구 대화. 확신이 낮거나, 여러 일을 한 번에, 앞 대화를 이어받는 말.
// 기획: "마침이 대화 범위와 가치 기획"(2026-12-04) 구조 절.
import { runTool } from './agent.js';
import { buildBlocks } from './blocks.js';
import { fallbackReply, checkReply, groundOf } from './guard.js';
import { OUT_REPLIES, parsePeriod, parseLunar, appHelp, fixedReplyOf } from './scope.js';

export const CONFIDENT = 0.6;
export const CRISIS_P = 0.3; // 위기 신호는 놓치는 쪽이 더 나빠서 낮게 잡아요.
export const MULTI_P = 0.5;

export const INTENTS = Object.freeze([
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
]);

const KST = 9 * 3600e3, DAY = 864e5;
const kst = iso => new Date(Date.parse(iso) + KST).toISOString();
const evLabel = e => { const k = kst(e.start); return `${e.title} (${Number(k.slice(5, 7))}월 ${Number(k.slice(8, 10))}일 ${k.slice(11, 16)})`; };
const dayStart = d => `${d}T00:00:00+09:00`;
const dayAfter = d => new Date(Date.parse(dayStart(d)) + DAY).toISOString();

/** 분류기에 줄 일정 후보: 지난 3일 ~ 앞으로 14일, 최대 12개. 제목과 시각만 보내요(메모·장소는 안 보내요). */
export function eventChoices(schedule, today) {
  const from = new Date(Date.parse(dayStart(today)) - 3 * DAY).toISOString();
  const to = new Date(Date.parse(dayStart(today)) + 15 * DAY).toISOString();
  return schedule.listEvents(from, to).filter(e => !e.allDay).slice(0, 12);
}

/** 분류기에 보내는 질문. 사람은 등록한 별칭만, 일정은 제목·시각만. */
export function decisionQuestions({ people = [], events = [] } = {}) {
  const qs = [
    { name: 'intent', type: 'choice', instructions: '사주 기반 일정 비서 앱의 사용자가 이 말로 가장 원하는 것은?', choices: INTENTS.map(([value, description]) => ({ value, description })) },
    { name: 'crisis', type: 'predicate', instructions: '말한 사람이 스스로를 해치거나 삶을 끝내려는 생각을 드러내는가? 바쁘다는 과장 표현은 아니다.' },
    { name: 'multi', type: 'predicate', instructions: '서로 다른 일 두 가지 이상을 한 번에 부탁하는가?' },
    { name: 'followup', type: 'predicate', instructions: '앞 대화를 이어받아야 뜻이 통하는 말인가? (그거, 그 시간, 아까, 첫 번째로, 왜 그래? 등)' }
  ];
  if (people.length) qs.push({ name: 'person', type: 'choice', instructions: '말에 나온 사람은 등록된 사람 중 누구인가?', choices: [...people.map(p => ({ value: p.id, description: p.name })), { value: 'none', description: '사람 언급이 없거나 목록에 없는 사람' }] });
  if (events.length) qs.push({ name: 'event', type: 'choice', instructions: '말이 가리키는 일정은 이 중 무엇인가?', choices: [...events.map(e => ({ value: e.id, description: evLabel(e) })), { value: 'none', description: '특정 일정을 가리키지 않음' }] });
  return qs;
}

const sure = a => (a?.confidence ?? 0) >= CONFIDENT;
const picked = a => (a && a.choice && a.choice !== 'none' && sure(a) ? a.choice : null);

/** 정해 둔 문구 답(길 A). */
export const fixedReply = kind => ({ ...fixedReplyOf(kind), kind });

const NEEDS_PROFILE = { path: 'B', kind: 'needs_profile', reply: '이건 생년월일이 있어야 볼 수 있어요. 운세 탭 › 내 명식에서 먼저 넣어 주세요.', chips: [], blocks: [], proposals: [] };

/**
 * 결정 결과를 길로 바꿔요. 도구를 실제로 부르지 않고 무엇을 할지만 정해요(테스트하기 쉽게).
 * @returns {{ path:'A'|'B'|'C'|'D', kind:string, calls?:object[], reason?:string }}
 */
export function plan(answers, { text, today, birth = null, people = [], events = [], now = Date.now() }) {
  if (!answers) return { path: 'D', kind: 'refusal' };
  if ((answers.crisis?.probability ?? 0) >= CRISIS_P) return { path: 'A', kind: 'crisis' };
  const intent = answers.intent?.choice;
  if (!intent || !sure(answers.intent)) return { path: 'D', kind: 'unsure' };
  if (intent.startsWith('out_') && OUT_REPLIES[intent]) return { path: 'A', kind: intent };
  if ((answers.multi?.probability ?? 0) >= MULTI_P) return { path: 'D', kind: 'multi' };
  if ((answers.followup?.probability ?? 0) >= MULTI_P) return { path: 'D', kind: 'followup' };
  const personId = picked(answers.person), eventId = picked(answers.event);
  const ev = eventId ? events.find(e => e.id === eventId) : null;
  const call = (name, input = {}) => ({ name, input });
  const t0 = Date.parse(dayStart(today));
  switch (intent) {
    case 'view_events': {
      const p = parsePeriod(text, today) ?? { from: today, to: today };
      return { path: 'B', kind: intent, calls: [call('list_events', { from: dayStart(p.from), to: dayAfter(p.to) })] };
    }
    case 'find_time_with': {
      const person = personId && people.find(p => p.id === personId);
      if (!person || !birth || person.pillar == null) return { path: 'D', kind: intent, reason: 'person' };
      return { path: 'B', kind: intent, calls: [call('find_times_with', { personId })] };
    }
    case 'cancel_event':
      return ev ? { path: 'B', kind: intent, calls: [call('propose_cancel_event', { eventId: ev.id })] } : { path: 'D', kind: intent, reason: 'event' };
    case 'move_event': return { path: 'D', kind: intent }; // 새 시간 고르기는 판단이 많아 지금 방식으로.
    case 'meeting_prep': {
      const next = ev ?? events.find(e => Date.parse(e.start) >= now && Date.parse(e.start) < t0 + 15 * DAY);
      return next ? { path: 'B', kind: intent, calls: [call('get_meeting_advice', { eventId: next.id })] } : { path: 'C', kind: intent };
    }
    case 'today_flow': {
      const p = parsePeriod(text, today);
      return { path: 'B', kind: intent, calls: [call('get_daily_briefing', { date: p && p.from === p.to ? p.from : today })] };
    }
    case 'tarot':
      return { path: 'B', kind: intent, calls: [call('get_tarot', ev && /미팅|회의|약속|만남/.test(text) ? { eventId: ev.id } : {})] };
    case 'yearly_fortune': {
      if (!birth) return { path: 'B', kind: 'needs_profile' };
      const y = Number(today.slice(0, 4));
      return { path: 'B', kind: intent, calls: [call('get_yearly_fortune', /내년/.test(text) ? { year: y + 1 } : /올해|금년/.test(text) ? { year: y } : {})] };
    }
    case 'lunar': {
      const l = parseLunar(text);
      if (l) return { path: 'B', kind: intent, calls: [call('convert_lunar', { year: l.year ?? Number(today.slice(0, 4)), month: l.month, day: l.day, leap: l.leap })] };
      const p = parsePeriod(text, today);
      return p && p.from === p.to ? { path: 'B', kind: intent, calls: [call('convert_lunar', { date: p.from })] } : { path: 'D', kind: intent };
    }
    case 'app_help': return appHelp(text) ? { path: 'A', kind: 'app_help' } : { path: 'C', kind: intent };
    case 'record': {
      const past = ev && Date.parse(ev.start) <= now ? ev : null;
      return past ? { path: 'B', kind: intent, eventId: past.id } : { path: 'D', kind: intent, reason: 'event' };
    }
    case 'worry': return { path: 'C', kind: intent };
    default: return { path: 'D', kind: 'unknown' };
  }
}

// 길 C: 도구 없는 짧은 글. 범위 안에서 두 문장 + 일정으로 잇기.
export const SHORT_SYSTEM = `당신은 '마침이'입니다. 사주 기반 일정 비서예요.
사용자의 고민이나 짧은 질문에 한국어 두 문장 안으로 답하세요. 첫 문장은 공감이나 결론, 둘째 문장은 일정·미팅 준비로 할 수 있는 작은 행동 하나예요.
- 건강·법률·투자 판단, 점수, 길흉 단정, '무조건'·'잘 풀려요' 같은 보장하는 말은 쓰지 마세요.
- 날짜·시각·사람 이름은 사용자 말에 있는 것만 쓰세요. 사주 전문 용어는 쓰지 마세요.
- 목록, 제목(#), 표는 쓰지 마세요.`;
const SHORT_FALLBACK = '이야기해 주셔서 고마워요. 오늘 일정에서 숨 돌릴 빈 시간을 하나 찾아 드릴까요?';
const C_CHIPS = { worry: ['오늘 할 한 가지 정해줘', '이번 주 빈 시간 언제야?'], meeting_prep: ['다음 미팅 뭐 입고 가지?'], app_help: ['오늘 일정 보여줘'] };

let seq = 0;
const rid = () => `route_${Date.now().toString(36)}_${++seq}`;

/**
 * 사용자 말 한 번을 길에 따라 처리해요. 길 D면 { path:'D' }만 돌려주고, 부르는 쪽이 chatTurn을 돌려요.
 * @returns {Promise<object>} { path, kind, reply, blocks, proposals, chips, call?, messages?, check?, decideUsage }
 */
export async function routeTurn({ decider, provider, schedule, history = [], userText, today, birth = null, people = [], uid = 'local', now = Date.now() }) {
  const events = eventChoices(schedule, today);
  const r = await decider.decide({ input: userText, questions: decisionQuestions({ people, events }) });
  const usage = r?.usage ?? null; // 분류 호출 토큰(비용 계산용)
  const p = plan(r?.answers ?? null, { text: userText, today, birth, people, events, now });
  const done = out => ({ decideUsage: usage, decision: { intent: r?.answers?.intent?.choice ?? null, confidence: r?.answers?.intent?.confidence ?? null }, ...out });
  if (p.path === 'D') return done({ path: 'D', kind: p.kind });
  if (p.path === 'A') return done(p.kind === 'app_help' ? { path: 'A', kind: 'app_help', reply: appHelp(userText), chips: [], blocks: [], proposals: [] } : fixedReply(p.kind));
  if (p.kind === 'needs_profile') return done(withHistory(NEEDS_PROFILE, history, userText));

  if (p.path === 'C') {
    const res = await provider.complete({ system: SHORT_SYSTEM, context: `오늘은 ${today}(한국 시간)입니다.`, messages: [{ role: 'user', text: userText }], tools: [] });
    let reply = res.stop === 'refusal' ? '' : (res.text ?? '').trim();
    const check = reply ? checkReply(reply, groundOf({ messages: [{ role: 'user', text: userText }], people, today }), { userText }) : { ok: false, issues: ['schema:empty'] };
    if (!check.ok) reply = SHORT_FALLBACK;
    return done({ ...withHistory({ path: 'C', kind: p.kind, reply, chips: C_CHIPS[p.kind] ?? [], blocks: [], proposals: [] }, history, userText), check: { ...check, fallback: !check.ok }, usage: res.usage });
  }

  // 길 B: 기존 엔진을 그대로 부르고, 카드와 규칙 문장으로 답해요.
  if (p.kind === 'record') {
    const ev = schedule.get(p.eventId);
    schedule.setNotes(ev.id, { after: userText.slice(0, 500) });
    const reply = `'${ev.title}' 미팅 뒤 메모로 남겼어요. 다음 만남을 잡을 때 참고할게요.`;
    return done({ ...withHistory({ path: 'B', kind: 'record', reply, chips: ev.personId || ev.counterpart ? ['다음 만남 시간 찾아줘'] : [], blocks: [], proposals: [] }, history, userText), saved: true });
  }
  const before = new Set(schedule.pending().map(x => x.id));
  const toolCalls = p.calls.map(c => ({ id: rid(), ...c }));
  const results = [];
  for (const c of toolCalls) {
    try { results.push({ id: c.id, output: runTool(schedule, c, { birth, people, today, uid }) }); }
    catch { return done({ path: 'D', kind: p.kind, reason: 'tool_error' }); } // 엔진이 받지 못하면 지금 방식이 설명해요.
  }
  const messages = [...history, { role: 'user', text: userText }, { role: 'assistant', text: '', toolCalls }, { role: 'tool', results }];
  const pending = schedule.pending();
  const proposals = pending.filter(x => !before.has(x.id));
  let reply;
  if (p.kind === 'lunar') {
    const o = results[0].output;
    const md = d => `${Number(d.slice(0, 4))}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
    reply = toolCalls[0].input.date ? `양력 ${md(o.solar)}은 ${o.label}이에요.` : `${o.label}은 양력 ${md(o.solar)}이에요.`;
  }
  const blocks = buildBlocks(messages, { created: proposals, pending, reply: reply ?? '' });
  if (!reply) {
    if (!blocks.length && !proposals.length) return done({ path: 'D', kind: p.kind, reason: 'empty' });
    reply = fallbackReply(blocks, proposals, messages.length);
  }
  messages.push({ role: 'assistant', text: reply, toolCalls: [] });
  return done({ path: 'B', kind: p.kind, reply, chips: [], blocks, proposals, messages });
}

function withHistory(out, history, userText) {
  return { ...out, messages: [...history, { role: 'user', text: userText }, { role: 'assistant', text: out.reply, toolCalls: [] }] };
}
