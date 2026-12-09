// 나만의 오늘의 결과 궁합 맛보기. 규칙과 문장 틀만 쓰고 AI는 쓰지 않습니다.
// 규칙 근거와 설명: 1단계 설계 문서(때마침 1단계 설계: 내 명식과 오늘의 결) "오늘의 결", "궁합 맛보기".
import { fourPillars, BRANCHES } from '../engine/pillars.js';
import { tenGod, natalChart, ELEMENTS, ELEMENT_KO, STEM_ELEMENT } from '../engine/chart.js';
import { groupOfGod, dayReason, relationReason, colorReason as colorWhy } from './reason.js';

// 십신별 주제와 문장 3개. 날짜로 돌려서 매일 같은 말이 나오지 않게 합니다.
export const THEMES = {
  비견: { theme: '협력', mood: 'calm', lines: ['동료와 힘을 모으기 좋은 날이에요.', '같은 목표를 가진 사람과 손발을 맞춰 보세요.', '혼자보다 함께할 때 속도가 나는 날이에요.'] },
  겁재: { theme: '경쟁', mood: 'caution', lines: ['주도권을 두고 부딪히기 쉬워요. 역할을 먼저 나눠 두세요.', '비용과 몫을 나눌 때 기준을 분명히 해 두세요.', '경쟁 상대가 눈에 띄는 날이에요. 내 강점 하나에 집중하세요.'] },
  식신: { theme: '표현', mood: 'happy', lines: ['아이디어를 꺼내고 편하게 풀어 가기 좋아요.', '준비한 것을 보여 주기 좋은 날이에요.', '여유 있게 이야기할수록 좋은 반응이 와요.'] },
  상관: { theme: '돌파', mood: 'caution', lines: ['말이 앞설 수 있어요. 비판은 부드럽게 해 보세요.', '새로운 방식을 제안하기 좋지만, 상대 체면도 챙겨 주세요.', '규칙을 바꾸자는 말은 근거와 함께 꺼내세요.'] },
  편재: { theme: '기회', mood: 'happy', lines: ['새 거래나 제안을 넓히기 좋은 날이에요.', '처음 만나는 사람에게서 기회가 오기 쉬워요.', '움직이는 만큼 기회가 보이는 날이에요.'] },
  정재: { theme: '실속', mood: 'happy', lines: ['숫자와 계약 조건을 꼼꼼히 챙기기 좋아요.', '작은 약속을 지키는 것이 성과로 이어져요.', '정리하고 마무리하기 좋은 날이에요.'] },
  편관: { theme: '압박', mood: 'caution', lines: ['급한 요청이 올 수 있어요. 우선순위부터 정하세요.', '일정이 몰리기 쉬워요. 거절할 것은 미리 정해 두세요.', '긴장되는 자리라면 첫 5분을 미리 준비해 가세요.'] },
  정관: { theme: '신뢰', mood: 'happy', lines: ['약속과 절차를 지키면 신뢰가 쌓이는 날이에요.', '공식적인 자리에서 좋은 인상을 남기기 좋아요.', '맡은 일을 정확히 해내는 모습이 돋보여요.'] },
  편인: { theme: '준비', mood: 'thinking', lines: ['혼자 정리하고 준비하는 시간이 힘이 돼요.', '자료를 한 번 더 살펴보면 놓친 것이 보여요.', '직감이 잘 맞는 날이에요. 메모해 두세요.'] },
  정인: { theme: '배움', mood: 'thinking', lines: ['조언을 구하고 배우기 좋은 날이에요.', '선배나 전문가에게 물어보면 길이 빨라져요.', '서류와 확인 절차가 순조로운 날이에요.'] }
};

// 육충·육합(지지 번호 쌍, 子=0)
const CHUNG = new Set(['0-6', '1-7', '2-8', '3-9', '4-10', '5-11']);
const HAP = new Set(['0-1', '2-11', '3-10', '4-9', '5-8', '6-7']);
export const pairKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
export const branchRelation = (a, b) => (CHUNG.has(pairKey(a, b)) ? 'chung' : HAP.has(pairKey(a, b)) ? 'hap' : null);

export const OUTFIT = {
  wood: { name: '초록', tones: '초록·올리브', items: '넥타이나 스카프, 작은 소품' },
  fire: { name: '다홍', tones: '코랄·버건디', items: '넥타이나 포켓치프, 립 컬러' },
  earth: { name: '황토', tones: '베이지·카멜', items: '니트나 가방, 구두' },
  metal: { name: '은백', tones: '화이트·실버 그레이', items: '셔츠나 시계, 액세서리' },
  water: { name: '쪽빛', tones: '네이비·차콜', items: '재킷이나 넥타이' }
};
export const TIE_HEX = { wood: '#398477', fire: '#D75D47', earth: '#CC943E', metal: '#D2D6DD', water: '#315B9B' };

/** 원국에서 가장 적은 오행. 동률이면 일간을 생하는 오행(인성) 먼저, 그다음 목화토금수 순. */
export function supportElement(chart) {
  const min = Math.min(...Object.values(chart.elements));
  const tied = ELEMENTS.filter(e => chart.elements[e] === min);
  const resource = ELEMENTS[(STEM_ELEMENT[chart.dayMaster.stem] + 4) % 5];
  return tied.includes(resource) ? resource : tied[0];
}

/**
 * 오늘의 색에 쓸 오행과 이유. 전체 명식이면 쓰임 기운(지장간·기운 세기 기준), 아니면 예전처럼 가장 적은 오행.
 * @returns {{ element:string, how:string }}
 */
export function colorPick(chart) {
  const u = chart.depth?.useful;
  if (!u) return { element: supportElement(chart), how: 'thin' };
  return { element: u.element, how: u.why === 'climate' ? (u.element === 'fire' ? 'climate-winter' : 'climate-summer') : u.why };
}

const dayNumber = date => Math.floor(Date.parse(`${date}T00:00:00Z`) / 864e5);

/**
 * 나만의 오늘의 결
 * @param {object} birth 프로필(date, time, gender, dayRollover)
 * @param {string} date 오늘(YYYY-MM-DD, 한국 날짜)
 */
export function personalToday(birth, date) {
  const chart = natalChart(birth);
  const day = fourPillars({ date }).day;
  const natalDay = chart.pillars.find(p => p.key === 'day');
  const god = tenGod(chart.dayMaster.stem, day.stem);
  const t = THEMES[god];
  const rel = branchRelation(day.branch, natalDay.branch);
  const pick = colorPick(chart), color = pick.element;
  const mood = rel === 'chung' ? 'caution' : t.mood;
  const sub = rel === 'chung' ? '일정이 바뀌기 쉬워요. 앞뒤로 여유 시간을 두세요.' : rel === 'hap' ? '사람과 잘 맞물리는 날이에요.' : null;
  return {
    date,
    headline: t.lines[dayNumber(date) % t.lines.length],
    sub,
    theme: t.theme,
    mood,
    relation: rel,
    color: { element: color, elementKo: ELEMENT_KO[color], hex: TIE_HEX[color], ...OUTFIT[color] },
    // 늘 보이는 근거 한 줄(쉬운 말). 자세한 풀이는 why.
    reasons: { headline: dayReason(groupOfGod(god)), sub: relationReason(rel, '오늘과'), color: colorWhy(ELEMENT_KO[color], OUTFIT[color].name, pick.how) },
    why: {
      dayPillar: day.ko, dayHanja: day.hanja,
      dayMaster: `${chart.dayMaster.ko}${ELEMENT_KO[chart.dayMaster.element]}`,
      tenGod: god,
      relation: rel ? `오늘 ${BRANCHES[day.branch]}와 내 일지 ${BRANCHES[natalDay.branch]}가 ${rel === 'chung' ? '충' : '합'}` : null,
      colorReason: colorWhy(ELEMENT_KO[color], OUTFIT[color].name, pick.how)
    }
  };
}

// 천간합: 甲己 乙庚 丙辛 丁壬 戊癸
export const STEM_HAP = new Set(['0-5', '1-6', '2-7', '3-8', '4-9']);
export const COMPAT = [
  '비슷한 결이라 말이 잘 통해요. 역할만 분명히 나누세요.',
  '내가 챙겨 주고 이끄는 관계예요.',
  '내가 주도하기 쉬워요. 상대 의견을 먼저 들어 보세요.',
  '상대가 주도하기 쉬워요. 내 조건을 미리 정리해 가세요.',
  '상대에게 도움과 조언을 받기 쉬워요.'
];

/** 궁합 맛보기: 두 사람의 일간 관계 한 줄. 상대 정보는 저장하지 않습니다. */
export function compatTaste(myBirth, otherDate) {
  const me = fourPillars({ date: myBirth.date, time: myBirth.time, dayRollover: myBirth.dayRollover }).day.stem;
  const other = fourPillars({ date: otherDate }).day.stem;
  const rel = (STEM_ELEMENT[other] - STEM_ELEMENT[me] + 5) % 5;
  const hap = STEM_HAP.has(pairKey(me, other));
  return {
    line: `${hap ? '서로 끌리는 조합이에요. ' : ''}${COMPAT[rel]}`,
    me: { stem: me, element: ELEMENTS[STEM_ELEMENT[me]] },
    other: { stem: other, element: ELEMENTS[STEM_ELEMENT[other]] },
    note: '일간 하나만 본 간단한 참고예요. 과학적 근거는 없어요.'
  };
}
