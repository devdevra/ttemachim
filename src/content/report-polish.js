// 사주 리포트 다듬기: 알고리즘이 만든 뼈대(report.js)를 AI가 이야기로 다듬습니다.
// 원칙
//  - AI에는 뼈대 문장과 근거 목록만 보냅니다. 생년월일·이름·일정은 보내지 않아요.
//  - 새로 계산하거나 새 사실을 더하지 못하게 하고, 결과를 검사해서 하나라도 걸리면 뼈대 문장을 그대로 씁니다.
//  - 지시문은 고정이라 캐시되고, 입력은 짧은 JSON 한 덩어리, 출력도 같은 모양 JSON이라 토큰이 적게 듭니다.
import { createHash } from 'node:crypto';
import { claimIssues, termLeak } from '../assistant/guard.js';

export const POLISH_VERSION = 2;
/** 다듬은 글 본문(여는 장면~조심할 장면) 길이 목표. 기획: 주제마다 1,300~1,900자. */
export const STORY_MIN = 1300, STORY_MAX = 1900;
export const POLISH_SYSTEM = `당신은 사주 앱 '때마침'의 이야기 작가입니다. 알고리즘이 만든 사주 풀이 뼈대를 받아, 한 사람에게 들려주는 재미있는 이야기로 이어 씁니다.

글의 틀(뼈대와 같은 칸, 같은 순서)
- headline: 한 줄 결론. 45자 안, 사주 용어 없이.
- opening: 여는 장면. 읽는 사람이 겪어 봤을 법한 일상 장면 하나로 시작해 공감을 얻어요. 150~260자.
- sections: 이야기 장. 뼈대와 같은 수, 같은 순서. 장마다 250~380자. 장 제목(h)은 질문이나 장면처럼 바꿔도 되지만 뜻은 지키고 20자 안.
- machimi: 앱 캐릭터 '마침이'가 친구처럼 건네는 한마디. 40~90자.
- actions: '이럴 땐 이렇게'. 뼈대와 같은 수, 같은 뜻. 줄마다 "상황이면, 행동하세요" 꼴로 70자 안.
- caution: 조심할 장면 하나와 대처. 80~160자.
- 여는 장면부터 조심할 장면까지 합쳐 ${STORY_MIN}~${STORY_MAX}자.

지켜야 할 것
- 뼈대와 근거(facts)에 있는 사실만 씁니다. 새로 계산하거나 뼈대에 없는 글자·연도·날짜·숫자·기운·성향을 더하지 마세요. 길이는 장면 묘사, 예시 상황, 문장 연결로 채웁니다.
- 근거의 '지금 나이'에 맞춰 예시 장면을 고릅니다(10대는 학교·친구, 20대는 첫 직장·독립, 30대는 커리어·집, 40대는 팀·가족, 50대는 마무리·다음 역할, 60대 이후는 건강·관계·배움). 먼 미래보다 지금과 다음 10년을 중심으로 말해요.
- 근거에 '지금 나는'(하는 일·분야·관심사)이 있으면 예시 장면을 그 생활에 맞춥니다(직장인은 회의·평가, 사업은 매출·거래처, 학생은 수업·과제 등). 관심사는 뼈대에 있는 문장 범위 안에서만 말하고 결과를 장담하지 않아요.
- 뼈대의 비유(예: 단단한 쇠, 큰 강)를 이야기 전체의 실처럼 이어 주세요. 장과 장이 자연스럽게 이어지게.
- 해요체, 문장은 짧게(한 문장 60자 안). 마주 앉아 말하듯 2인칭으로 쓰되 '당신'은 한 장에 한 번 정도만.
- 본문에는 한자와 사주 용어(일간·십신·대운 같은 말)를 쓰지 않아요.
- 강점과 조심할 점을 둘 다 남기고, 조심할 점에는 대처를 붙입니다.
- 금지: 점수, 길흉 단정(대길·흉일 등), 결과 장담(무조건·반드시·100%·잘 풀려요), 건강 진단·병명, 투자·주식·코인 권유, 죽음·이혼·사고 예언.

출력: 아래 모양의 JSON 하나만. 설명이나 코드 블록 없이.
{"headline":"...","opening":"...","sections":[{"h":"...","body":"..."}],"machimi":"...","actions":["..."],"caution":"..."}`;

const STORY_KEYS = ['headline', 'opening', 'sections', 'machimi', 'actions', 'caution'];
/** AI에 보낼 입력(뼈대 칸과 근거만) */
export function polishInput(topic) {
  return JSON.stringify({ title: topic.title, ...Object.fromEntries(STORY_KEYS.map(k => [k, topic[k]])), facts: topic.facts });
}
/** 화면에 보이는 본문 길이(여는 장면~조심할 장면) */
export const storyLength = t => [t.opening, ...(t.sections ?? []).map(s => s.h + s.body), t.machimi, ...(t.actions ?? []), t.caution].filter(Boolean).join('').length;

/** 같은 뼈대면 같은 열쇠: 뼈대 문장이나 지시문 판이 바뀌면 다시 써요. */
export const polishKey = topic => createHash('sha256').update(`${POLISH_VERSION}|${polishInput(topic)}`).digest('base64url').slice(0, 22);

const HANJA = /[一-鿿]/g;
const YEARS = /(19|20)\d{2}/g;
const TERM_BODY = /(일간|일주(?!일)|월주|연주|시주|십신|비겁|식상|재성|관성|인성|대운|세운|월운|지장간|용신|12운성)/;
const BANNED = /(사망|죽음|죽는|이혼|사고가|암에|질병|병에|수술|주식|코인|투자하세요|대박|반드시)/;

function parseJson(text) {
  const t = String(text ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

/**
 * 다듬은 글 검사. 뼈대와 모양이 같고, 새 사실(한자·연도)이 없고, 금지어가 없어야 해요.
 * @returns {{ ok:boolean, issues:string[], value?:object }}
 */
export function checkPolished(topic, out) {
  const issues = [];
  if (!out || typeof out !== 'object') return { ok: false, issues: ['schema:json'] };
  const { headline, opening, sections, machimi, actions, caution } = out;
  const str = (v, lo, hi) => typeof v === 'string' && v.trim().length >= lo && v.length <= hi;
  if (!str(headline, 5, 70)) issues.push('schema:headline');
  if (!str(opening, 60, 400)) issues.push('schema:opening');
  if (!Array.isArray(sections) || sections.length !== topic.sections.length) issues.push('schema:sections');
  else if (sections.some(s => !str(s?.h, 2, 30) || !str(s?.body, 120, 520))) issues.push('schema:section');
  if (!str(machimi, 10, 140)) issues.push('schema:machimi');
  if (!Array.isArray(actions) || actions.length !== topic.actions.length || actions.some(a => !str(a, 5, 100))) issues.push('schema:actions');
  if (!str(caution, 30, 240)) issues.push('schema:caution');
  if (issues.length) return { ok: false, issues };
  const len = storyLength(out);
  if (len < STORY_MIN - 100) issues.push('length:short');
  if (len > STORY_MAX + 200) issues.push('length:long');
  const src = polishInput(topic);
  const body = [opening, ...sections.map(s => s.body), machimi, ...actions, caution].join('\n');
  const all = [headline, ...sections.map(s => s.h), body].join('\n');
  const hanjaOk = new Set(src.match(HANJA) ?? []);
  if ((all.match(HANJA) ?? []).some(h => !hanjaOk.has(h))) issues.push('fact:hanja');
  if (/[一-鿿]/.test(body)) issues.push('term:hanja-body');
  const yearsOk = new Set(src.match(YEARS) ?? []);
  if ((all.match(YEARS) ?? []).some(y => !yearsOk.has(y))) issues.push('fact:year');
  const numsOk = new Set(src.match(/\d+/g) ?? []);
  if ((all.match(/\d+/g) ?? []).some(n => !numsOk.has(n))) issues.push('fact:number');
  for (const x of claimIssues(all)) issues.push(x);
  if (BANNED.test(all)) issues.push('banned');
  if (termLeak(headline)) issues.push('term:headline');
  if (TERM_BODY.test(body)) issues.push('term:body');
  const t = v => v.trim();
  return issues.length ? { ok: false, issues } : { ok: true, issues: [], value: { headline: t(headline), opening: t(opening), sections: sections.map(s => ({ h: t(s.h), body: t(s.body) })), machimi: t(machimi), actions: actions.map(t), caution: t(caution) } };
}

/**
 * 한 주제 다듬기. 실패하면 null(부르는 쪽이 뼈대를 그대로 씀).
 * @param {{ complete:Function }} provider src/ai 공통 형식
 */
export async function polishTopic(provider, topic, { tries = 2, onCheck = null } = {}) {
  if (!provider || !topic.sections?.length) return null;
  const messages = [{ role: 'user', text: polishInput(topic) }];
  for (let i = 0; i < tries; i++) {
    let res;
    try { res = await provider.complete({ system: POLISH_SYSTEM, messages }); } catch { return null; }
    const r = checkPolished(topic, parseJson(res?.text));
    onCheck?.(r.issues);
    if (r.ok) return r.value;
    messages.push({ role: 'assistant', text: res?.text ?? '' }, { role: 'user', text: `검사에 걸렸어요(${r.issues.join(', ')}). 규칙을 지켜 JSON만 다시 써 주세요.` });
  }
  return null;
}
