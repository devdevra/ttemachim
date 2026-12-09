// 명식 깊이 계산(때마침 기준): 지장간 비율로 센 오행, 기운 세기 3단계, 쓰임 기운. 모두 규칙 계산이고 AI를 쓰지 않습니다.
// 근거와 설명: 기획 문서 "때마침 사주 분석 고도화와 보여주기 기획"(2026-12-06).
//  - 지장간 비율: 월률분야(인원용사) 일수표. 최원호·김나현·김기승(2024) 「인원용사의 연원에 관한 연구」가 정리한 보편 표.
//    문헌마다 표가 다르다는 점도 같은 논문이 밝힙니다. 화면에 보이는 지장간 글자(chart.js HIDDEN)는 바꾸지 않고, 무게만 이 표로 셉니다.
//  - 월지 무게: 태어난 달(계절)이 일간의 힘을 가장 크게 정한다는 득령 원칙. 월지는 2배로 셉니다(때마침 기준).
//  - 기운 세기: 나를 돕는 기운(비겁+인성)의 몫. 경계는 1960~2004년생 표본 20,000명에서 약 3:4:3이 되도록 정했습니다
//    (scripts/calibrate-strength.mjs). 신강·신약을 가르는 하나의 정해진 가중치 표준은 없어서 '때마침 기준'으로 밝힙니다.
//  - 쓰임 기운: 억부(강하면 덜고 약하면 돕기)를 먼저, 기운이 고르면 조후(겨울생 화, 여름생 수)를 봅니다.
import { STEM_ELEMENT, ELEMENTS, BRANCH_ELEMENT } from './chart.js';

// 지지별 [천간 번호, 일수]. 여기 → 중기 → 정기(본기) 순, 합 30일.
export const HIDDEN_DAYS = [
  [[8, 10], [9, 20]],          // 子 壬10 癸20
  [[9, 9], [7, 3], [5, 18]],   // 丑 癸9 辛3 己18
  [[4, 7], [2, 7], [0, 16]],   // 寅 戊7 丙7 甲16
  [[0, 10], [1, 20]],          // 卯 甲10 乙20
  [[1, 9], [9, 3], [4, 18]],   // 辰 乙9 癸3 戊18
  [[4, 7], [6, 7], [2, 16]],   // 巳 戊7 庚7 丙16
  [[2, 10], [5, 10], [3, 10]], // 午 丙10 己10 丁10
  [[3, 9], [1, 3], [5, 18]],   // 未 丁9 乙3 己18
  [[4, 7], [8, 7], [6, 16]],   // 申 戊7 壬7 庚16
  [[6, 10], [7, 20]],          // 酉 庚10 辛20
  [[7, 9], [3, 3], [4, 18]],   // 戌 辛9 丁3 戊18
  [[4, 7], [0, 7], [8, 16]]    // 亥 戊7 甲7 壬16
];
export const MONTH_FACTOR = 2;
// 기운 세기 경계(돕는 기운 몫). calibrate-strength.mjs로 정하고 test/depth.test.js가 분포를 지킵니다.
export const STRENGTH_CUT = { weak: 0.315, strong: 0.49 }; // 표본 30%·70% 지점(0.316, 0.488). 가운데 0.400은 다섯 기운 중 둘의 몫(2/5)과 같아요.
export const STRENGTH_KO = { weak: '나를 받치는 힘이 적은 편', balanced: '기운이 고른 편', strong: '나를 받치는 힘이 많은 편' };
export const STRENGTH_SHORT = { weak: '받침 적음', balanced: '고름', strong: '받침 많음' };
// 쉬운 오행 이름(화면 문장용)
export const ELEMENT_PLAIN = { wood: '나무(목)', fire: '불(화)', earth: '흙(토)', metal: '쇠(금)', water: '물(수)' };

const round = x => Math.round(x * 100) / 100;

/**
 * 오행 무게. 천간은 1씩, 지지는 1을 지장간 일수 비율로 나눠 세고 월지는 MONTH_FACTOR배.
 * outer = 지지의 본기(겉에 보이는 오행)와 천간 몫, inner = 여기·중기(지지 속에 숨은 다른 오행) 몫.
 * @param {{year,month,day,hour?}} p fourPillars 결과(기둥마다 stem, branch)
 */
export function elementWeights(p) {
  const outer = [0, 0, 0, 0, 0], inner = [0, 0, 0, 0, 0];
  for (const key of ['year', 'month', 'day', 'hour']) {
    const x = p[key];
    if (!x) continue;
    outer[STEM_ELEMENT[x.stem]] += 1;
    const f = key === 'month' ? MONTH_FACTOR : 1;
    const surface = BRANCH_ELEMENT[x.branch];
    for (const [s, d] of HIDDEN_DAYS[x.branch]) {
      const e = STEM_ELEMENT[s];
      (e === surface ? outer : inner)[e] += f * d / 30;
    }
  }
  const out = {};
  ELEMENTS.forEach((e, i) => { out[e] = { outer: round(outer[i]), inner: round(inner[i]), total: round(outer[i] + inner[i]) }; });
  return out;
}

/** 나를 돕는 기운(비겁+인성)의 몫. 일간 글자 자신은 뺍니다. */
export function supportRatio(p) {
  const w = elementWeights(p);
  const me = STEM_ELEMENT[p.day.stem], res = (me + 4) % 5;
  const total = ELEMENTS.reduce((a, e) => a + w[e].total, 0) - 1;
  return (w[ELEMENTS[me]].total - 1 + w[ELEMENTS[res]].total) / total;
}

export const strengthOf = ratio => (ratio < STRENGTH_CUT.weak ? 'weak' : ratio >= STRENGTH_CUT.strong ? 'strong' : 'balanced');

// 태어난 달 지지로 본 계절: 亥子丑 겨울, 巳午未 여름
const SEASON = ['winter', 'winter', null, null, null, 'summer', 'summer', 'summer', null, null, null, 'winter'];

/**
 * 쓰임 기운(간단 용신, 때마침 기준).
 *  - 약하면: 나를 낳는 인성. 인성이 이미 가장 두터우면 같은 기운(비겁).
 *  - 강하면: 힘을 흘려보낼 식상·재성·관성 가운데 가장 얇은 것.
 *  - 고르면: 겨울생은 화, 여름생은 수(조후). 아니면 가장 얇은 오행.
 * @returns {{ element:string, why:'support'|'release'|'climate'|'thin' }}
 */
export function usefulElement(p, level, weights = elementWeights(p)) {
  const me = STEM_ELEMENT[p.day.stem];
  const t = e => weights[ELEMENTS[e]].total;
  const thinnest = list => list.reduce((a, b) => (t(b) < t(a) ? b : a));
  if (level === 'weak') {
    const res = (me + 4) % 5;
    const max = Math.max(...[0, 1, 2, 3, 4].map(t));
    return { element: ELEMENTS[t(res) === max ? me : res], why: 'support' };
  }
  if (level === 'strong') return { element: ELEMENTS[thinnest([(me + 1) % 5, (me + 2) % 5, (me + 3) % 5])], why: 'release' };
  const season = SEASON[p.month.branch];
  if (season === 'winter') return { element: 'fire', why: 'climate' };
  if (season === 'summer') return { element: 'water', why: 'climate' };
  return { element: ELEMENTS[thinnest([0, 1, 2, 3, 4])], why: 'thin' };
}

/**
 * 명식 깊이 묶음. natalChart가 붙여 줍니다.
 * @returns {{ weights, ratio:number, strength:'weak'|'balanced'|'strong', useful:{element,why}, thickest:string[], hiddenOnly:string[], absent:string[], summary:{headline:string, thick:string, lack:string|null} }}
 */
export function chartDepth(p) {
  const weights = elementWeights(p);
  const ratio = supportRatio(p);
  const strength = strengthOf(ratio);
  const useful = usefulElement(p, strength, weights);
  const totals = ELEMENTS.map(e => weights[e].total);
  const sorted = [...totals].sort((a, b) => b - a);
  // 가장 두터운 것: 1등, 그리고 1등과 0.3 안쪽이면 2등까지
  const thickest = ELEMENTS.filter(e => weights[e].total >= sorted[0] - 0.3 && weights[e].total >= sorted[1]).slice(0, 2);
  const hiddenOnly = ELEMENTS.filter(e => weights[e].outer === 0 && weights[e].inner > 0);
  const absent = ELEMENTS.filter(e => weights[e].total === 0);
  const list = es => es.map(e => ELEMENT_PLAIN[e]).join('·');
  const lack = absent.length ? `없는 기운: ${list(absent)}` : hiddenOnly.length ? `겉에 없고 지지 속에만 있는 기운: ${list(hiddenOnly)}` : null;
  return {
    weights, ratio: round(ratio), strength, useful, thickest, hiddenOnly, absent,
    summary: { headline: `${STRENGTH_KO[strength]}이에요.`, thick: `가장 두터운 기운: ${list(thickest)}`, lack }
  };
}
