// 사주로 미팅 조언 듣기: 미팅 안내를 받은 사람이 자기 생년월일(과 태어난 시각)으로 이날 미팅 조언을 봅니다.
// 받은 사람 쪽에서 본 문장이에요(보낸 사람 화면의 궁합 카드와 방향이 반대).
// 간지·일간 이름은 쓰지 않아요. 링크를 연 다른 사람이 생일을 짐작하지 못하게 하려는 것입니다.
import { fourPillars } from '../engine/pillars.js';
import { natalChart, tenGod, ELEMENTS, STEM_ELEMENT, TEN_GODS } from '../engine/chart.js';
import { branchRelation, supportElement, STEM_HAP, pairKey } from './today.js';
import { GROUPS } from './meeting.js';
import { pillarOf, chartOfNatal } from './people.js';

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

/** 나의 미팅 강점: 받은 사람 사주에서 가장 많은 오행이 일간에게 무엇인지(비겁~인성) */
export const GUEST_SELF = {
  비겁: '내 뜻을 지키는 힘이 강해요. 같이 갈 지점을 먼저 짚어 두면 대화가 편해져요.',
  식상: '생각을 말로 풀어내는 힘이 강해요. 요점부터 꺼내 보세요.',
  재성: '실속을 따지는 감각이 좋아요. 숫자와 조건을 정리해 가세요.',
  관성: '일을 책임 있게 맺는 편이에요. 다음 할 일과 기한을 정하고 마무리해 보세요.',
  인성: '듣고 정리하는 힘이 강해요. 들은 내용을 마지막에 한 번 정리해 주세요.'
};
const GROUP_BY_REL = ['비겁', '식상', '재성', '관성', '인성'];

/**
 * @param {number|{year:number,month:number,day:number,hour:number|null}} guest 받은 사람의 네 기둥 번호(예전 기록은 일주 번호 하나)
 * @param {object|null} ownerBirth 보낸 사람의 생년월일(계산에만, 화면에 쓰지 않음)
 * @param {string} date 미팅 날(YYYY-MM-DD, 한국)
 * @param {string} name 보낸 사람 이름
 * @returns {{ day:string, self:string|null, pair:string[], withOwner:boolean, hourKnown:boolean }}
 */
export function meetingTaste(guest, ownerBirth, date, name) {
  const natal = typeof guest === 'number' ? null : guest;
  const g = pillarOf(natal ? natal.day : guest);
  const day = fourPillars({ date }).day;
  const dayLine = GUEST_DAY[groupOf(tenGod(g.stem, day.stem))];
  const mine = natal ? chartOfNatal(natal) : null;
  // 가장 많은 오행이 여럿이면 일간과 같은 오행(비겁)보다 다른 쪽을 먼저 봐요.
  const top = mine ? [...mine.strongest].sort((a, b) => (ELEMENTS.indexOf(a) === STEM_ELEMENT[g.stem]) - (ELEMENTS.indexOf(b) === STEM_ELEMENT[g.stem]))[0] : null;
  const self = top ? GUEST_SELF[GROUP_BY_REL[(ELEMENTS.indexOf(top) - STEM_ELEMENT[g.stem] + 5) % 5]] : null;
  const base = { day: dayLine, self, hourKnown: !!mine?.hourKnown };
  if (!ownerBirth) return { ...base, pair: [], withOwner: false };
  const chart = natalChart(ownerBirth);
  const o = { stem: chart.dayMaster.stem, branch: chart.pillars.find(p => p.key === 'day').branch };
  const rel = (STEM_ELEMENT[o.stem] - STEM_ELEMENT[g.stem] + 5) % 5;
  const br = branchRelation(g.branch, o.branch);
  // 서로 채워 주는 기운: 오행 이름은 쓰지 않아요(생일을 짐작하지 못하게).
  const fill = mine ? [
    chart.strongest.includes(supportElement(mine)) ? `${name}님에게 내게 적은 기운이 넉넉해요. 막히는 부분은 의견을 구해 보세요.` : null,
    mine.strongest.includes(supportElement(chart)) ? `내가 ${name}님에게 적은 기운을 채워 줄 수 있어요. 그 부분은 먼저 나서 보세요.` : null
  ] : [];
  const pair = [
    `${STEM_HAP.has(pairKey(g.stem, o.stem)) ? '서로 끌리는 조합이에요. ' : ''}${GUEST_PAIR[rel](name)}`,
    br === 'hap' ? '만나면 이야기가 잘 맞물려요.' : br === 'chung' ? '관점이 달라 부딪히기 쉬워요. 결론은 글로 남겨 두세요.' : null,
    ...fill
  ].filter(Boolean);
  return { ...base, pair, withOwner: true };
}
