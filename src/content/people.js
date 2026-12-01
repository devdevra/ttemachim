// 자주 만나는 사람: 궁합 카드와 함께 만날 시간 찾기. 규칙만 쓰고 AI는 쓰지 않습니다.
// 규칙 근거와 설명: 3단계 설계 문서(때마침 3단계 설계: 궁합 반영 스케줄).
// 상대는 별칭과 일주 번호(0~59)만 저장합니다. 생년월일은 일주를 계산한 뒤 버립니다.
import { fourPillars, STEMS, BRANCHES, STEMS_KO, BRANCHES_KO } from '../engine/pillars.js';
import { natalChart, tenGod, ELEMENTS, ELEMENT_KO, STEM_ELEMENT, TEN_GODS } from '../engine/chart.js';
import { branchRelation, supportElement, STEM_HAP, COMPAT, pairKey } from './today.js';
import { GROUPS, KIND_KO } from './meeting.js';

export const MAX_PEOPLE = 50;
export const NOTE = '일간과 일지만 본 간단한 참고예요. 과학적 근거는 없어요.';

/** 60갑자 번호 -> 기둥 */
export const pillarOf = idx => { const s = idx % 10, b = idx % 12; return { index: idx, stem: s, branch: b, hanja: STEMS[s] + BRANCHES[b], ko: STEMS_KO[s] + BRANCHES_KO[b] }; };
/** 양력 생년월일 -> 일주 번호(0~59). 저장은 이 번호만 합니다. */
export function dayPillarIndex(date) {
  const d = fourPillars({ date }).day;
  for (let i = 0; i < 60; i++) if (i % 10 === d.stem && i % 12 === d.branch) return i;
  throw new RangeError('일주를 계산할 수 없습니다.');
}

const groupOf = god => GROUPS[Math.floor(TEN_GODS.indexOf(god) / 2)];

/** 궁합 카드: 네 줄, 점수 없음 */
export function compatCard(birth, person) {
  const chart = natalChart(birth);
  const me = { stem: chart.dayMaster.stem, branch: chart.pillars.find(p => p.key === 'day').branch };
  const other = pillarOf(person.pillar);
  const rel = (STEM_ELEMENT[other.stem] - STEM_ELEMENT[me.stem] + 5) % 5;
  const hap = STEM_HAP.has(pairKey(me.stem, other.stem));
  const br = branchRelation(me.branch, other.branch);
  const lack = supportElement(chart);
  const otherEl = ELEMENTS[STEM_ELEMENT[other.stem]];
  const lines = [
    `${hap ? '서로 끌리는 조합이에요. ' : ''}${COMPAT[rel]}`,
    br === 'hap' ? '만나면 이야기가 잘 맞물려요.' : br === 'chung' ? '관점이 달라 부딪히기 쉬워요. 결론은 글로 정리해 두세요.' : null,
    otherEl === lack ? `내게 적은 ${ELEMENT_KO[lack]} 기운을 가진 사람이에요. 조언을 구해 보세요.` : null
  ].filter(Boolean);
  return {
    person: { id: person.id, name: person.name, pillar: other.ko, hanja: other.hanja, element: otherEl, elementKo: ELEMENT_KO[otherEl] },
    lines,
    summary: lines[0],
    why: {
      me: `${STEMS_KO[me.stem]}${ELEMENT_KO[ELEMENTS[STEM_ELEMENT[me.stem]]]} 일간, 일지 ${BRANCHES[me.branch]}`,
      other: `${STEMS_KO[other.stem]}${ELEMENT_KO[otherEl]} 일간, 일지 ${BRANCHES[other.branch]}`,
      stemHap: hap, branch: br
    },
    note: NOTE
  };
}

// 자리와 맞는 내 십신 묶음
export const FIT = { first: ['식상', '재성'], negotiation: ['재성', '인성'], presentation: ['식상', '관성'], internal: ['비겁', '인성'], meal: ['식상', '비겁'] };
const KST = 9 * 3600e3;
const iso = (date, h) => new Date(Date.parse(`${date}T${String(h).padStart(2, '0')}:00:00+09:00`)).toISOString();

/**
 * 함께 만날 시간 후보. 서로 다른 날 상위 3개.
 * @param {object} birth 내 프로필
 * @param {object} person { id, name, pillar }
 * @param {object} o { kind, durationMinutes, from: 'YYYY-MM-DD'(이 날 다음 날부터), days=10, events: 내 일정 }
 */
export function findTimes(birth, person, { kind, durationMinutes, from, days = 10, events = [], limit = 3 }) {
  const chart = natalChart(birth);
  const myStem = chart.dayMaster.stem, myBranch = chart.pillars.find(p => p.key === 'day').branch;
  const other = pillarOf(person.pillar);
  const busy = events.filter(e => e.busy !== false).map(e => [Date.parse(e.start), Date.parse(e.end ?? e.start)]);
  const dur = durationMinutes * 60000;
  const all = [];
  let checked = 0;
  for (let i = 1; checked < days && i < days * 2 + 7; i++) {
    const t = new Date(Date.parse(`${from}T12:00:00+09:00`) + i * 864e5);
    const date = new Date(t.getTime() + KST).toISOString().slice(0, 10);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    checked++;
    const day = fourPillars({ date }).day;
    const group = groupOf(tenGod(myStem, day.stem));
    for (let h = 9; h + durationMinutes / 60 <= 18; h++) {
      const s = Date.parse(iso(date, h)), e = s + dur;
      if (busy.some(([a, b]) => s < b && a < e)) continue;
      const hb = Math.floor((h + 1) / 2) % 12;
      let score = 0; const why = [];
      const add = (rel, chungPts, label) => { if (rel === 'chung') { score -= chungPts; why.push(`${label} 충`); } else if (rel === 'hap') { score += 1; why.push(`${label} 합`); } };
      add(branchRelation(day.branch, myBranch), 3, '이날이 내 일지와');
      add(branchRelation(day.branch, other.branch), 3, `이날이 ${person.name} 일지와`);
      add(branchRelation(hb, myBranch), 2, '이 시간이 내 일지와');
      add(branchRelation(hb, other.branch), 2, `이 시간이 ${person.name} 일지와`);
      const fit = FIT[kind]?.includes(group);
      if (fit) score += 1;
      const noChung = !why.some(w => w.endsWith('충'));
      const reason = [noChung ? '두 분 모두 충이 없는 시간' : null, ...why.filter(w => w.endsWith('합')), fit ? `${KIND_KO[kind]}에 맞는 ${group}의 날` : null].filter(Boolean).join(', ');
      all.push({ date, start: new Date(s).toISOString(), hour: h, score, noChung, reason: reason || '내 일정이 비어 있는 시간', dayPillar: day.ko });
    }
  }
  all.sort((a, b) => b.score - a.score || a.start.localeCompare(b.start));
  const picked = [], days_ = new Set();
  for (const c of all) { if (days_.has(c.date)) continue; picked.push(c); days_.add(c.date); if (picked.length === limit) break; }
  return picked;
}
