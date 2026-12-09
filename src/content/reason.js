// 조언 근거 한 줄. 이미 계산한 값(십신 묶음, 합·충, 색)으로 쉬운 말 문장을 만듭니다. AI는 쓰지 않습니다.
// 근거와 설명: 3단계 설계 문서(때마침 3단계 설계: 조언 근거, 이번 달 흐름, 날씨) "조언 근거 한 줄".
import { TEN_GODS } from '../engine/chart.js';

const GROUPS = ['비겁', '식상', '재성', '관성', '인성'];
export const groupOfGod = god => GROUPS[Math.floor(TEN_GODS.indexOf(god) / 2)];

/** 다섯 묶음을 쉬운 말로. '~ 날', '~ 달' 앞에 붙여 씁니다. */
export const GROUP_PLAIN = {
  비겁: '나와 같은 기운이 모이는',
  식상: '내 것을 밖으로 내보내는',
  재성: '돈과 성과를 다루는',
  관성: '책임과 규칙이 무거워지는',
  인성: '배우고 정리하기 좋은'
};
export const REL_PLAIN = { hap: '서로 맞아서(합)', chung: '서로 부딪혀서(충)' };

/** 오늘의 한마디 아래: 오늘이 나에게 어떤 날인지 */
export const dayReason = (group, what = '오늘은') => `${what} 나에게 '${GROUP_PLAIN[group]} 날(${group})'이라 그래요.`;
/** 미팅 카드 대화 팁 아래 */
export const attitudeReason = group => `미팅 날이 '${GROUP_PLAIN[group]} 날(${group})'이라 골랐어요.`;
/** 합·충 표시 아래. subject 예: '이날과', '미팅 시각과' */
export const relationReason = (rel, subject = '이날과') => (rel ? `${subject} 내 태어난 날의 기운이 ${REL_PLAIN[rel]} 그래요.` : null);
/** 색을 고른 이유. how: true(관성 날 압박) 또는 쓰임 기운의 이유('support'|'release'|'climate-winter'|'climate-summer'|'thin') */
export const colorReason = (elementKo, colorName, how = 'thin') => {
  const c = `${elementKo}(${colorName})`;
  if (how === true) return `책임이 무거운 날이라 나를 받쳐 주는 ${c} 색을 골랐어요.`;
  if (how === 'support') return `나를 받치는 힘이 적은 편이라 힘을 보태는 ${c} 색이에요.`;
  if (how === 'release') return `나를 받치는 힘이 많은 편이라 그 힘을 흘려보낼 ${c} 색이에요.`;
  if (how === 'climate-winter') return `추운 달에 태어나 온기를 더하는 ${c} 색이에요.`;
  if (how === 'climate-summer') return `더운 달에 태어나 열을 식히는 ${c} 색이에요.`;
  return `내 사주에 ${c} 기운이 가장 적어서 채우는 색이에요.`;
};
/** 달의 한마디 */
export const monthReason = group => `'${GROUP_PLAIN[group]} 달(${group})'이에요.`;
