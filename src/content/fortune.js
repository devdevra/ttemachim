// 신년운세: 세운 기둥과 내 원국을 맞대 본 규칙 문장. AI는 쓰지 않습니다.
// 규칙 근거와 설명: 4단계 설계 문서(때마침 4단계 설계: 타로·신년운세).
import { fourPillars, solarMonthAt } from '../engine/pillars.js';
import { natalChart, tenGod, TEN_GODS } from '../engine/chart.js';
import { branchRelation } from './today.js';
import { GROUPS } from './meeting.js';

export const NOTE = '세운과 일간·일지만 본 간단한 참고예요. 과학적 근거는 없어요.';
const groupOf = god => GROUPS[Math.floor(TEN_GODS.indexOf(god) / 2)];

export const YEAR_THEME = {
  비겁: '같이 할 사람을 모으는 해예요. 동업과 협업은 역할과 몫을 글로 나눠 두세요.',
  식상: '만들고 보여 주는 해예요. 새 제안과 발표가 기회가 돼요.',
  재성: '거래와 숫자의 해예요. 단가와 계약 조건을 꼼꼼히 챙기세요.',
  관성: '책임과 자리가 커지는 해예요. 규칙과 절차를 지키면 인정받아요.',
  인성: '배우고 자격을 갖추는 해예요. 서류·계약·인증이 순조로워요.'
};

export const AREAS = ['work', 'money', 'people', 'rhythm'];
export const AREA_KO = { work: '일', money: '재물', people: '사람', rhythm: '컨디션' };
export const AREA_LINES = {
  비겁: { work: '혼자보다 팀으로 할 때 속도가 나요. 협업 범위를 먼저 정하세요.', money: '나눠 쓰는 돈이 늘 수 있어요. 공동 비용은 기록해 두세요.', people: '비슷한 목표를 가진 동료가 생겨요. 경쟁보다 연대를 고르세요.', rhythm: '사람 만나는 일정이 몰리기 쉬워요. 혼자 쉬는 저녁을 일부러 비워 두세요.' },
  식상: { work: '기획과 콘텐츠가 빛나요. 아이디어를 작게라도 내보이세요.', money: '새 상품이나 서비스로 수익을 시험해 보기 좋아요.', people: '말이 잘 통하는 사람을 만나요. 다만 약속은 지킬 만큼만 하세요.', rhythm: '하고 싶은 일이 많아 쉬지 못하기 쉬워요. 일주일에 하루는 비워 두세요.' },
  재성: { work: '영업과 협상이 중심이 돼요. 숫자로 성과를 보여 주세요.', money: '들어오고 나가는 돈이 모두 커져요. 분기마다 현금 흐름을 점검하세요.', people: '거래처와의 관계가 일의 크기를 정해요. 정기적으로 안부를 전하세요.', rhythm: '바쁜 달이 이어지기 쉬워요. 큰 계약 뒤에는 하루 쉬는 날을 잡으세요.' },
  관성: { work: '맡는 일과 직함이 커질 수 있어요. 기한과 절차를 지키세요.', money: '돈보다 신뢰가 먼저 쌓이는 해예요. 무리한 투자는 미루세요.', people: '윗사람과 고객의 기대가 커져요. 기대치를 미리 맞춰 두세요.', rhythm: '책임감에 늦게까지 일하기 쉬워요. 퇴근 시간을 정해 두세요.' },
  인성: { work: '공부와 자격, 문서 작업이 성과로 이어져요.', money: '당장 수익보다 실력에 쓰는 돈이 나중에 돌아와요.', people: '조언해 주는 선배나 전문가가 생겨요. 먼저 물어보세요.', rhythm: '생각이 많아지기 쉬워요. 걷는 시간을 일정에 넣어 보세요.' }
};
export const MONTH_WORD = { 비겁: '사람 모으기', 식상: '제안·발표', 재성: '거래·협상', 관성: '책임·마감', 인성: '공부·문서' };
const MEETING_GROUPS = new Set(['재성', '식상']);
const MONTH_NAMES = ['인월', '묘월', '진월', '사월', '오월', '미월', '신월', '유월', '술월', '해월', '자월', '축월'];
const kstDate = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

/** 사주 연도(입춘~다음 입춘)의 12달: 시작·끝 날짜와 월주 */
export function solarMonths(year) {
  let at = solarMonthAt(Date.parse(`${year}-02-20T00:00:00+09:00`));
  if (at.sajuYear !== year || at.monthIndex !== 0) throw new RangeError('입춘을 찾을 수 없습니다.');
  const out = [];
  for (let i = 0; i < 12; i++) {
    const start = kstDate(at.termStartMs), end = kstDate(at.termEndMs - 1);
    const mid = kstDate((at.termStartMs + at.termEndMs) / 2);
    out.push({ index: i, name: MONTH_NAMES[i], start, end, startAt: new Date(at.termStartMs).toISOString(), pillar: fourPillars({ date: mid }).month });
    at = solarMonthAt(at.termEndMs + 1000);
  }
  return out;
}

/** 신년운세 카드 */
export function yearlyFortune(birth, year) {
  const chart = natalChart(birth);
  const dayStem = chart.dayMaster.stem;
  const myDay = chart.pillars.find(p => p.key === 'day').branch, myYear = chart.pillars.find(p => p.key === 'year').branch;
  const yp = fourPillars({ date: `${year}-06-01` }).year;
  const god = tenGod(dayStem, yp.stem), group = groupOf(god);
  const rels = [branchRelation(yp.branch, myDay), branchRelation(yp.branch, myYear)];
  const relation = rels.includes('chung') ? 'chung' : rels.includes('hap') ? 'hap' : null;
  const relationLine = relation === 'chung' ? '변화가 많은 해예요. 중요한 결정은 한 번 더 살펴보세요.' : relation === 'hap' ? '흐름을 타기 좋은 해예요. 들어오는 제안을 반갑게 맞아 보세요.' : null;
  const months = solarMonths(year).map(m => {
    const g = groupOf(tenGod(dayStem, m.pillar.stem));
    const chung = branchRelation(m.pillar.branch, myDay) === 'chung';
    return { name: m.name, start: m.start, end: m.end, pillar: m.pillar.ko, hanja: m.pillar.hanja, group: g, word: MONTH_WORD[g], caution: chung, meetingFit: MEETING_GROUPS.has(g) && !chung };
  });
  const goodMonths = months.filter(m => m.meetingFit).slice(0, 3).map(m => ({ name: m.name, start: m.start, end: m.end }));
  return {
    year, pillar: yp.ko, hanja: yp.hanja, startsAt: solarMonths(year)[0].startAt,
    god, group, theme: YEAR_THEME[group], relation, relationLine,
    areas: AREAS.map(a => ({ key: a, ko: AREA_KO[a], line: AREA_LINES[group][a] })),
    months, goodMonths,
    why: `내 일간과 ${yp.ko}년 천간의 관계는 ${god}(${group})${relation ? `, 세운 지지와 내 지지는 ${relation === 'chung' ? '충' : '합'}` : ''}.`,
    note: NOTE
  };
}

/** 보여 줄 연도: 12월부터는 다음 해, 그 전에는 올해 */
export const fortuneYearFor = today => { const [y, m] = today.split('-').map(Number); return m >= 12 ? y + 1 : y; };
