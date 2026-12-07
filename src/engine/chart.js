// 명식 해석 계산: 오행 분포, 십신, 지장간, 대운. 모두 규칙 계산이고 AI를 쓰지 않습니다.
// 근거(일반 명리 교재의 공통 규칙):
//  - 오행: 천간 甲乙=목 丙丁=화 戊己=토 庚辛=금 壬癸=수, 지지 寅卯=목 巳午=화 辰戌丑未=토 申酉=금 亥子=수.
//  - 음양: 천간은 甲丙戊庚壬이 양. 지지는 子寅辰午申戌이 양(자리 기준).
//  - 십신: 일간을 기준으로 상대 오행이 같으면 비견/겁재, 내가 낳으면 식신/상관, 내가 이기면 편재/정재,
//    나를 이기면 편관/정관, 나를 낳으면 편인/정인. 음양이 같으면 앞의 것(비견·식신·편재·편관·편인).
//  - 지장간: 본기(정기)를 앞에 둡니다. 지지의 십신은 본기로 셉니다.
//  - 대운: 양년생 남자·음년생 여자는 순행(다음 절입까지), 반대는 역행(지난 절입부터).
//    절입까지 걸린 시간을 3일=1년, 1일=4개월, 2시간=10일 비율로 바꿔 대운 시작 시점을 정합니다(분 단위 계산).
// 교차 검증: test/chart.test.js가 lunar-javascript(EightChar)의 십신·지장간·대운과 대조합니다.
import { fourPillars, STEMS, BRANCHES, STEMS_KO, BRANCHES_KO } from './pillars.js';
import { chartDepth } from './depth.js';
import { chartRelations } from './relations.js';

export const ELEMENTS = ['wood', 'fire', 'earth', 'metal', 'water'];
export const ELEMENT_KO = { wood: '목', fire: '화', earth: '토', metal: '금', water: '수' };
export const STEM_ELEMENT = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
export const BRANCH_ELEMENT = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4]; // 子丑寅卯辰巳午未申酉戌亥
const stemYang = s => s % 2 === 0;
const branchYang = b => b % 2 === 0;
// 지장간(본기, 중기, 여기 순). 子午卯酉는 두 글자, 나머지는 세 글자인 표가 일반적입니다.
export const HIDDEN = [
  [9], [5, 9, 7], [0, 2, 4], [1], [4, 1, 9], [2, 6, 4],
  [3, 5], [5, 3, 1], [6, 8, 4], [7], [4, 7, 3], [8, 0]
];
// 子午卯酉: 표마다 다르지만 이 표는 lunar-javascript와 같게 둡니다(子=癸, 午=丁己, 卯=乙, 酉=辛).
export const TEN_GODS = ['비견', '겁재', '식신', '상관', '편재', '정재', '편관', '정관', '편인', '정인'];

/** 일간 기준 다른 천간의 십신 */
export function tenGod(dayStem, stem) {
  const me = STEM_ELEMENT[dayStem], other = STEM_ELEMENT[stem];
  const rel = (other - me + 5) % 5; // 0 같음, 1 내가 낳음, 2 내가 이김, 3 나를 이김, 4 나를 낳음
  const same = stemYang(dayStem) === stemYang(stem);
  return TEN_GODS[rel * 2 + (same ? 0 : 1)];
}

/** 오행 개수. 천간과 지지 글자를 하나씩 셉니다(시주가 없으면 6글자). 지장간 가중치는 쓰지 않습니다. */
export function elementCounts(p) {
  const n = { wood: 0, fire: 0, earth: 0, metal: 0, water: 0 };
  for (const x of [p.year, p.month, p.day, p.hour].filter(Boolean)) {
    n[ELEMENTS[STEM_ELEMENT[x.stem]]]++;
    n[ELEMENTS[BRANCH_ELEMENT[x.branch]]]++;
  }
  return n;
}

const pillarOf = idx => { const s = idx % 10, b = idx % 12; return { stem: s, branch: b, hanja: STEMS[s] + BRANCHES[b], ko: STEMS_KO[s] + BRANCHES_KO[b] }; };
const sixtyIndex = p => { for (let i = 0; i < 60; i++) if (i % 10 === p.stem && i % 12 === p.branch) return i; return -1; };

/** 날짜·시각에 년·월을 더하고(그달 말일을 넘으면 말일로 맞춤), 이어서 일·시를 더합니다. 1월 31일 + 1개월 = 2월 28(29)일. */
function addParts(ms, { y, m, d, h }) {
  const t = new Date(ms);
  const ym = t.getUTCFullYear() * 12 + t.getUTCMonth() + y * 12 + m;
  const Y = Math.floor(ym / 12), M = ym % 12;
  const last = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate();
  return Date.UTC(Y, M, Math.min(t.getUTCDate(), last) + d, t.getUTCHours() + h, t.getUTCMinutes());
}

/**
 * 대운. 출생 시각이 필요합니다(없으면 정오로 계산하고 approximate=true).
 * @param {object} birth { date, time, gender: 'male'|'female', ... fourPillars 옵션 }
 */
export function daeun({ gender, ...birth }, count = 10) {
  if (gender !== 'male' && gender !== 'female') return null;
  const p = fourPillars(birth);
  const forward = stemYang(p.year.stem) === (gender === 'male');
  const birthMs = Date.parse(p.meta.utc);
  const diffMin = Math.max(0, Math.round((forward ? Date.parse(p.meta.termEnd) - birthMs : birthMs - Date.parse(p.meta.termStart)) / 60000));
  // 4320분(3일)=1년, 360분(6시간)=1개월, 12분=1일, 1분=2시간
  const y = Math.floor(diffMin / 4320), m = Math.floor((diffMin % 4320) / 360), d = Math.floor((diffMin % 360) / 12), h = (diffMin % 12) * 2;
  // 시작 시점은 한국 벽시계 기준 출생 일시에 더합니다.
  const [Y, Mo, D] = birth.date.split('-').map(Number);
  const [H, Mi] = birth.time ? birth.time.split(':').map(Number) : [12, 0];
  const start = new Date(addParts(Date.UTC(Y, Mo - 1, D, H, Mi), { y, m, d, h }));
  const base = sixtyIndex(p.month);
  const list = [];
  for (let i = 1; i <= count; i++) {
    const pl = pillarOf((base + (forward ? i : -i) + 600) % 60);
    list.push({ ...pl, startYear: start.getUTCFullYear() + (i - 1) * 10, startAge: y + (i - 1) * 10, tenGod: tenGod(p.day.stem, pl.stem) });
  }
  return {
    forward,
    start: { years: y, months: m, days: d, hours: h, date: start.toISOString().slice(0, 10), at: start.toISOString().slice(0, 16).replace('T', ' ') }, // at: 한국 벽시계
    approximate: !birth.time,
    list
  };
}

/** 명식 전체: 네 기둥, 십신, 지장간, 오행 분포, (성별이 있으면) 대운 */
export function natalChart(birth) {
  const p = fourPillars(birth);
  const dayStem = p.day.stem;
  const col = (key, x) => x && {
    key, ...x,
    stemElement: ELEMENTS[STEM_ELEMENT[x.stem]], branchElement: ELEMENTS[BRANCH_ELEMENT[x.branch]],
    stemYang: stemYang(x.stem), branchYang: branchYang(x.branch),
    stemGod: key === 'day' ? '일간' : tenGod(dayStem, x.stem),
    hidden: HIDDEN[x.branch].map(s => ({ stem: s, hanja: STEMS[s], ko: STEMS_KO[s], god: tenGod(dayStem, s) })),
    branchGod: tenGod(dayStem, HIDDEN[x.branch][0])
  };
  const counts = elementCounts(p);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const max = Math.max(...Object.values(counts));
  return {
    pillars: [col('hour', p.hour), col('day', p.day), col('month', p.month), col('year', p.year)].filter(Boolean),
    dayMaster: { stem: dayStem, hanja: STEMS[dayStem], ko: STEMS_KO[dayStem], element: ELEMENTS[STEM_ELEMENT[dayStem]], yang: stemYang(dayStem) },
    elements: counts,
    elementsTotal: total,
    strongest: ELEMENTS.filter(e => counts[e] === max),
    missing: ELEMENTS.filter(e => counts[e] === 0),
    daeun: daeun(birth),
    // 지장간 비율·월지 무게로 본 깊이(기운 세기, 쓰임 기운, 쉬운 요약). elements는 예전처럼 글자 수예요.
    depth: chartDepth(p),
    // 4단계: 12운성·공망·기둥 사이 관계·길신 네 가지(때마침 기준, 흉살 없음)
    relations: chartRelations(p),
    hourKnown: !!p.hour,
    meta: p.meta
  };
}
