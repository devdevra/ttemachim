// 사주 리포트 다듬기: 알고리즘이 만든 뼈대(report.js)를 AI가 이야기로 다듬습니다.
// 원칙
//  - AI에는 뼈대 문장과 근거 목록만 보냅니다. 생년월일·이름·일정은 보내지 않아요.
//  - 새로 계산하거나 새 사실을 더하지 못하게 하고, 결과를 검사해서 하나라도 걸리면 뼈대 문장을 그대로 씁니다.
//  - 지시문은 고정이라 캐시되고, 입력은 짧은 JSON 한 덩어리, 출력도 같은 모양 JSON이라 토큰이 적게 듭니다.
import { createHash } from 'node:crypto';
import { claimIssues, termLeak } from '../assistant/guard.js';

export const POLISH_VERSION = 1;
export const POLISH_SYSTEM = `당신은 사주 앱 '때마침'의 글 편집자입니다. 알고리즘이 만든 사주 풀이 뼈대를 받아, 한 사람의 이야기로 읽히게 다듬습니다.

지켜야 할 것
- 뼈대에 있는 사실만 씁니다. 새로 계산하거나, 뼈대와 근거(facts)에 없는 글자·연도·날짜·숫자·기운을 더하지 마세요.
- 섹션 수와 순서, 행동(actions) 수를 그대로 둡니다. 섹션 제목(h)은 뜻을 지키며 더 쉽게 고쳐도 됩니다.
- 해요체, 문장은 짧게. 섹션 본문은 2~4문장, 180자 안. 한 줄 결론(headline)은 45자 안, 사주 용어 없이.
- 뼈대의 비유(예: 단단한 쇠, 큰 강)를 이야기의 실처럼 섹션끼리 이어 주세요. 앞 섹션과 자연스럽게 연결되게.
- 강점과 조심할 점을 둘 다 남기고, 조심할 점에는 대처를 붙입니다.
- 행동은 오늘 바로 할 수 있게 구체적으로, 명령형 '~하세요/~보세요'로 끝냅니다. 뼈대의 행동 뜻을 바꾸지 마세요.
- 금지: 점수, 길흉 단정(대길·흉일 등), 결과 장담(무조건·반드시 성공·100%), 건강 진단·병명, 투자·주식·코인 권유, 죽음·이혼·사고 예언.

출력: 아래 모양의 JSON 하나만. 설명이나 코드 블록 없이.
{"headline":"...","sections":[{"h":"...","body":"..."}],"actions":["..."]}`;

/** AI에 보낼 입력(짧게) */
export function polishInput(topic) {
  return JSON.stringify({ title: topic.title, headline: topic.headline, sections: topic.sections, actions: topic.actions, facts: topic.facts });
}

/** 같은 뼈대면 같은 열쇠: 뼈대 문장이나 지시문 판이 바뀌면 다시 써요. */
export const polishKey = topic => createHash('sha256').update(`${POLISH_VERSION}|${polishInput(topic)}`).digest('base64url').slice(0, 22);

const HANJA = /[一-鿿]/g;
const YEARS = /(19|20)\d{2}/g;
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
  const { headline, sections, actions } = out;
  if (typeof headline !== 'string' || !headline.trim() || headline.length > 70) issues.push('schema:headline');
  if (!Array.isArray(sections) || sections.length !== topic.sections.length) issues.push('schema:sections');
  else if (sections.some(s => typeof s?.h !== 'string' || typeof s?.body !== 'string' || !s.h.trim() || s.body.length < 15 || s.body.length > 420 || s.h.length > 30)) issues.push('schema:section');
  if (!Array.isArray(actions) || actions.length !== topic.actions.length || actions.some(a => typeof a !== 'string' || !a.trim() || a.length > 90)) issues.push('schema:actions');
  if (issues.length) return { ok: false, issues };
  const src = polishInput(topic);
  const all = [headline, ...sections.flatMap(s => [s.h, s.body]), ...actions].join('\n');
  const hanjaOk = new Set(src.match(HANJA) ?? []);
  if ((all.match(HANJA) ?? []).some(h => !hanjaOk.has(h))) issues.push('fact:hanja');
  const yearsOk = new Set(src.match(YEARS) ?? []);
  if ((all.match(YEARS) ?? []).some(y => !yearsOk.has(y))) issues.push('fact:year');
  for (const x of claimIssues(all)) issues.push(x);
  if (BANNED.test(all)) issues.push('banned');
  if (termLeak(headline)) issues.push('term:headline');
  return issues.length ? { ok: false, issues } : { ok: true, issues: [], value: { headline: headline.trim(), sections: sections.map(s => ({ h: s.h.trim(), body: s.body.trim() })), actions: actions.map(a => a.trim()) } };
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
