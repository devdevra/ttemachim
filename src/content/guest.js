// 미팅사주 맛보기: 미팅 안내를 받은 사람이 자기 생일로 '이날 이 사람과의 미팅 궁합'을 가볍게 봅니다.
// 받은 사람 쪽에서 본 문장이에요(보낸 사람 화면의 궁합 카드와 방향이 반대).
// 간지·일간 이름은 쓰지 않아요. 링크를 연 다른 사람이 생일을 짐작하지 못하게 하려는 것입니다.
import { fourPillars } from '../engine/pillars.js';
import { natalChart, tenGod, STEM_ELEMENT, TEN_GODS } from '../engine/chart.js';
import { branchRelation, STEM_HAP, pairKey } from './today.js';
import { GROUPS } from './meeting.js';
import { pillarOf } from './people.js';

const groupOf = god => GROUPS[Math.floor(TEN_GODS.indexOf(god) / 2)];

/** 이날의 결: 받은 사람의 일간과 미팅 날 일진 */
export const GUEST_DAY = {
  비겁: '편하게 의견을 맞춰 가기 좋은 날이에요.',
  식상: '생각과 아이디어를 꺼내 놓기 좋은 날이에요.',
  재성: '조건과 실속을 이야기하기 좋은 날이에요.',
  관성: '약속과 순서를 또렷이 챙기면 좋은 날이에요.',
  인성: '먼저 듣고 정리하며 풀어 가기 좋은 날이에요.'
};

/** 두 사람: 받은 사람(나)에서 본 보낸 사람(name)과의 관계. 0 같음, 1 내가 낳음, 2 내가 이김, 3 나를 이김, 4 나를 낳음 */
export const GUEST_PAIR = [
  name => `${name}님과 결이 비슷해 말이 잘 통해요. 역할만 분명히 나눠 보세요.`,
  name => `내가 ${name}님을 챙기며 이끌기 쉬운 흐름이에요.`,
  name => `내가 대화를 주도하기 쉬워요. ${name}님 이야기를 먼저 들어 보세요.`,
  name => `${name}님이 대화를 이끌기 쉬워요. 내 조건을 미리 정리해 가세요.`,
  name => `${name}님에게 도움과 조언을 얻기 좋은 흐름이에요.`
];

/**
 * @param {number} guestPillar 받은 사람의 일주 번호(0~59)
 * @param {object|null} ownerBirth 보낸 사람의 생년월일(계산에만, 화면에 쓰지 않음)
 * @param {string} date 미팅 날(YYYY-MM-DD, 한국)
 * @param {string} name 보낸 사람 이름
 */
export function meetingTaste(guestPillar, ownerBirth, date, name) {
  const g = pillarOf(guestPillar);
  const day = fourPillars({ date }).day;
  const dayLine = GUEST_DAY[groupOf(tenGod(g.stem, day.stem))];
  if (!ownerBirth) return { day: dayLine, pair: [], withOwner: false };
  const chart = natalChart(ownerBirth);
  const o = { stem: chart.dayMaster.stem, branch: chart.pillars.find(p => p.key === 'day').branch };
  const rel = (STEM_ELEMENT[o.stem] - STEM_ELEMENT[g.stem] + 5) % 5;
  const br = branchRelation(g.branch, o.branch);
  const pair = [
    `${STEM_HAP.has(pairKey(g.stem, o.stem)) ? '서로 끌리는 조합이에요. ' : ''}${GUEST_PAIR[rel](name)}`,
    br === 'hap' ? '만나면 이야기가 잘 맞물려요.' : br === 'chung' ? '관점이 달라 부딪히기 쉬워요. 결론은 글로 남겨 두세요.' : null
  ].filter(Boolean);
  return { day: dayLine, pair, withOwner: true };
}
