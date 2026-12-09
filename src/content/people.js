// 자주 만나는 사람: 궁합 카드와 함께 만날 시간 찾기. 규칙만 쓰고 AI는 쓰지 않습니다.
// 규칙 근거와 설명: 3단계 설계 문서(때마침 3단계 설계: 궁합 반영 스케줄).
// 상대는 별칭과 일주 번호(0~59)만 저장합니다. 생년월일은 일주를 계산한 뒤 버립니다.
import { fourPillars, STEMS, BRANCHES, STEMS_KO, BRANCHES_KO } from '../engine/pillars.js';
import { natalChart, tenGod, elementCounts, ELEMENTS, ELEMENT_KO, STEM_ELEMENT, TEN_GODS } from '../engine/chart.js';
import { branchRelation, supportElement, STEM_HAP, COMPAT, pairKey } from './today.js';
import { GROUPS, KIND_KO } from './meeting.js';
import { chartDepth, ELEMENT_PLAIN } from '../engine/depth.js';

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

const sixty = p => { for (let i = 0; i < 60; i++) if (i % 10 === p.stem && i % 12 === p.branch) return i; throw new RangeError('기둥을 계산할 수 없습니다.'); };
/**
 * 상대가 직접 넣은 양력 생년월일(과 시각) -> 네 기둥 번호. 생년월일은 여기서 버리고 이 번호만 암호화해 둡니다.
 * @returns {{ year:number, month:number, day:number, hour:number|null }}
 */
export function natalPillars(date, time = null) {
  const p = fourPillars(time ? { date, time } : { date });
  return { year: sixty(p.year), month: sixty(p.month), day: sixty(p.day), hour: p.hour ? sixty(p.hour) : null };
}
/** 기둥 번호 -> 오행 분포와 일간(supportElement에 그대로 넣을 수 있는 모양) */
export function chartOfNatal(n) {
  const at = i => (i == null ? null : pillarOf(i));
  const elements = elementCounts({ year: at(n.year), month: at(n.month), day: at(n.day), hour: at(n.hour) });
  const max = Math.max(...Object.values(elements));
  return { elements, dayMaster: { stem: n.day % 10 }, strongest: ELEMENTS.filter(e => elements[e] === max), hourKnown: n.hour != null };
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
    ...(person.natal ? natalLines(chart, lack, person.natal) : [otherEl === lack ? `내게 적은 ${ELEMENT_KO[lack]} 기운을 가진 사람이에요. 조언을 구해 보세요.` : null])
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
    roles: compatRoles(chart, me, other, person),
    note: NOTE
  };
}

// 5단계: 궁합을 '누가 무엇을 맡으면 좋은지'로 보여 줍니다(점수 없음, 때마침 기준).
export const ROLE = { wood: '기획과 새 길 열기', fire: '결정과 추진', earth: '조율과 약속 지키기', metal: '기준 세우기와 마무리', water: '정리와 숫자 검토' };
const EL_HANJA = { wood: '목', fire: '화', earth: '토', metal: '금', water: '수' };
const LEAD = ['나란히 가는 사이예요.', '내가 받쳐 주기 쉬운 사이예요.', '내가 이끌기 쉬운 사이예요.', '상대가 주도하기 쉬운 사이예요.', '상대가 나를 받쳐 주기 쉬운 사이예요.'];
const STEM_CHUNG = new Set(['0-6', '1-7', '2-8', '3-9']);
/** 받침이 있으면 a, 없으면 b(한글이 아니면 b) */
export const josa = (word, a, b) => { const c = word.charCodeAt(word.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? a : b; };

/**
 * 역할 나누기. 상대 사주 전체를 알면 가장 두터운 기운, 일주만 알면 일간 오행으로 봅니다.
 * @returns {{ basis, me:{hanja,label}, other:{hanja,label}, headline, theyGive:{element,text}, iGive:{element,text}, action, why }}
 */
export function compatRoles(chart, me, other, person) {
  const name = person.name;
  const myEl = ELEMENTS[STEM_ELEMENT[me.stem]], otherEl = ELEMENTS[STEM_ELEMENT[other.stem]];
  const rel = (STEM_ELEMENT[other.stem] - STEM_ELEMENT[me.stem] + 5) % 5;
  const mine = chart.depth;
  let theirs = null;
  if (person.natal) {
    const at = i => (i == null ? null : pillarOf(i));
    theirs = chartDepth({ year: at(person.natal.year), month: at(person.natal.month), day: at(person.natal.day), hour: at(person.natal.hour) });
  }
  // 상대가 채워 줄 것: 내 쓰임 기운이 상대에게 두터우면 그것, 아니면 상대의 가장 두터운 기운(일주만 알면 상대 일간 오행)
  const give = theirs ? (theirs.thickest.includes(mine.useful.element) ? mine.useful.element : theirs.thickest[0]) : otherEl;
  // 내가 채워 줄 것: 상대 쓰임 기운이 내게 두터우면 그것, 아니면 내 가장 두터운 기운 가운데 상대 것과 다른 것
  const back = theirs && mine.thickest.includes(theirs.useful.element) && theirs.useful.element !== give ? theirs.useful.element
    : mine.thickest.find(e => e !== give) ?? (myEl !== give ? myEl : mine.thickest[0]);
  const hap = STEM_HAP.has(pairKey(me.stem, other.stem)), clash = STEM_CHUNG.has(pairKey(me.stem, other.stem));
  const br = branchRelation(me.branch, other.branch);
  const prefix = hap ? (rel === 2 || rel === 3 ? '서로 끌리지만 ' : '서로 끌리고 ') : clash ? '생각이 엇갈리기 쉽고 ' : '';
  const ga = josa(name, '이', '가');
  const ACTION = [
    '처음에 맡을 일을 나눠 정하고 시작하세요.',
    `${name}에게 필요한 자료를 내가 먼저 챙겨 가세요.`,
    `방향은 내가 먼저 제안하되, ${name}의 의견을 한 번 더 물어보세요.`,
    `조건은 내가 먼저 글로 정리해 가고, 결정은 그 자리에서 ${name}${ga} 하게 두세요.`,
    `막히는 부분은 ${name}에게 먼저 조언을 구하세요.`
  ];
  const M = EL_HANJA[myEl], O = EL_HANJA[otherEl];
  const flow = [`같은 ${M} 기운`, `${M}생${O}`, `${M}극${O}`, `${O}극${M}`, `${O}생${M}`][rel];
  const why = [hap ? `${STEMS[other.stem]}${STEMS[me.stem]} 천간합` : clash ? `${STEMS[other.stem]}${STEMS[me.stem]} 천간충` : null, flow,
    br === 'hap' ? `일지 ${BRANCHES[me.branch]}${BRANCHES[other.branch]} 육합` : br === 'chung' ? `일지 ${BRANCHES[me.branch]}${BRANCHES[other.branch]} 충` : null].filter(Boolean).join(', ');
  const basis = !person.natal ? '일주만 알아요 · 일간·일지 두 글자로 봤어요'
    : person.natal.hour == null ? '생일만 알아요 · 시각 없이 여섯 글자로 봤어요' : '네 기둥 여덟 글자로 봤어요';
  return {
    basis,
    me: { hanja: STEMS[me.stem], label: `나 · ${STEMS_KO[me.stem]}${ELEMENT_KO[myEl]}` },
    other: { hanja: STEMS[other.stem], label: `${name} · ${STEMS_KO[other.stem]}${ELEMENT_KO[otherEl]}` },
    headline: prefix + LEAD[rel],
    theyGive: { element: give, text: `${ELEMENT_PLAIN[give]} 기운이 ${theirs ? '두터워' : '중심이라'} ${ROLE[give]}` },
    iGive: { element: back, text: `${ELEMENT_PLAIN[back]} 기운으로 ${ROLE[back]}` },
    action: ACTION[rel] + (br === 'chung' ? ' 결론은 글로 남겨 두세요.' : ''),
    why
  };
}

/** 사업 궁합: 상대가 알려 준 사주 전체(오행 분포)로 서로 채워 주는 기운을 봐요. */
function natalLines(myChart, myLack, natal) {
  const other = chartOfNatal(natal);
  const otherLack = supportElement(other);
  return [
    other.strongest.includes(myLack) ? `내게 적은 ${ELEMENT_KO[myLack]} 기운이 강한 사람이에요. 그 분야 판단은 의견을 구해 보세요.` : null,
    myChart.strongest.includes(otherLack) && otherLack !== myLack ? `상대에게 적은 ${ELEMENT_KO[otherLack]} 기운을 내가 채워 줄 수 있어요. 그 부분은 내가 맡아 보세요.` : null
  ];
}

// 자리와 맞는 내 십신 묶음
export const FIT = { first: ['식상', '재성'], negotiation: ['재성', '인성'], presentation: ['식상', '관성'], internal: ['비겁', '인성'], meal: ['식상', '비겁'] };
const KST = 9 * 3600e3;
const iso = (date, h) => new Date(Date.parse(`${date}T${String(h).padStart(2, '0')}:00:00+09:00`)).toISOString();

// 시간 고르기 순서(2026-12-03 제이크 결정 "현실 먼저, 같으면 사주"):
//   1) 거르기: 평일 9~18시, 내 일정과 겹치지 않는 시간만.
//   2) 현실 조건 순서: 앞뒤 준비·이동 여유(PREP_MIN분) → 점심시간(12시) 피하기(식사 자리는 반대로 12시 우선).
//   3) 현실 조건이 같은 시간끼리만 사주(일진·시지와 두 사람 일지의 합·충, 자리 맞춤)로 가르고, 그래도 같으면 이른 시간.
// 사주는 현실 조건이 더 나은 시간을 절대 밀어내지 않습니다. 사주로 가른 경우 이유에 그렇게 적어요.
export const PREP_MIN = 15;

/**
 * 함께 만날 시간 후보. 서로 다른 날 상위 3개.
 * @param {object} birth 내 프로필
 * @param {object} person { id, name, pillar }
 * @param {object} o { kind, durationMinutes, from: 'YYYY-MM-DD'(이 날 다음 날부터), days=10, events: 내 일정 }
 * @returns {{ date, start, hour, real, why, saju, sajuDecided, score, noChung, reason, dayPillar }[]}
 *   real: 현실 조건 점수(클수록 좋음), why: 이 시간을 고른 현실 이유, saju: 사주 관점 한 줄,
 *   sajuDecided: 현실 조건이 같은 다른 시간과 사주로 갈렸는지, reason: 화면용 한 줄(why + 사주로 갈렸으면 그 이유)
 */
export function findTimes(birth, person, { kind, durationMinutes, from, days = 10, events = [], limit = 3 }) {
  const chart = natalChart(birth);
  const myStem = chart.dayMaster.stem, myBranch = chart.pillars.find(p => p.key === 'day').branch;
  const other = pillarOf(person.pillar);
  const busy = events.filter(e => e.busy !== false).map(e => [Date.parse(e.start), Date.parse(e.end ?? e.start)]);
  const overlaps = (s, e) => busy.some(([a, b]) => s < b && a < e);
  const dur = durationMinutes * 60000, prep = PREP_MIN * 60000;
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
      if (overlaps(s, e)) continue;
      // 현실 조건
      const before = !overlaps(s - prep, s), after = !overlaps(e, e + prep);
      // 일반 자리: 12~13시에 걸치면 점심시간과 겹친 것으로 봐요. 식사 자리: 12시 정각 시작만 '점심 자리'로 우선해요.
      const lunch = h < 13 && h + durationMinutes / 60 > 12;
      const noon = h === 12;
      const lunchOk = kind === 'meal' ? noon : !lunch;
      const real = (before ? 2 : 0) + (after ? 2 : 0) + (lunchOk ? 1 : 0);
      const whyParts = [before && after ? `앞뒤 ${PREP_MIN}분 여유` : before ? `앞 ${PREP_MIN}분 여유(뒤는 일정이 붙어 있음)` : after ? '앞 일정에 바로 붙음(뒤는 여유)' : '앞뒤 일정에 바로 붙음',
        kind === 'meal' ? (noon ? '점심 자리' : null) : (lunch ? null : '점심시간 피함')].filter(Boolean);
      // 사주(같은 현실 조건끼리만 씀)
      const hb = Math.floor((h + 1) / 2) % 12;
      let score = 0; const rel = [];
      const add = (r, chungPts, label) => { if (r === 'chung') { score -= chungPts; rel.push(`${label} 충`); } else if (r === 'hap') { score += 1; rel.push(`${label} 합`); } };
      add(branchRelation(day.branch, myBranch), 3, '이날이 내 일지와');
      add(branchRelation(day.branch, other.branch), 3, `이날이 ${person.name} 일지와`);
      add(branchRelation(hb, myBranch), 2, '이 시간이 내 일지와');
      add(branchRelation(hb, other.branch), 2, `이 시간이 ${person.name} 일지와`);
      const fit = FIT[kind]?.includes(group);
      if (fit) score += 1;
      const noChung = !rel.some(w => w.endsWith('충'));
      const good = [...rel.filter(w => w.endsWith('합')), fit ? `${KIND_KO[kind]}에 맞는 ${group}의 날` : null].filter(Boolean);
      const saju = [...rel.filter(w => w.endsWith('충')), ...good].join(', ') || '두 분 모두 충이 없는 시간';
      all.push({ date, start: new Date(s).toISOString(), hour: h, real, why: whyParts.join(', '), saju, score, noChung, dayPillar: day.ko });
    }
  }
  all.sort((a, b) => b.real - a.real || b.score - a.score || a.start.localeCompare(b.start));
  const picked = [], days_ = new Set();
  for (const c of all) { if (days_.has(c.date)) continue; picked.push(c); days_.add(c.date); if (picked.length === limit) break; }
  for (const c of picked) {
    // 현실 조건이 같은데 사주가 더 낮아 뒤로 밀린 시간이 있으면 '사주로 갈랐다'고 밝혀요.
    c.sajuDecided = all.some(x => !picked.includes(x) && x.real === c.real && x.score < c.score);
    c.reason = c.sajuDecided ? `${c.why}. 같은 조건 중 사주로 고름: ${c.saju}` : c.why;
  }
  return picked;
}

// ───── 상대 정보(내가 입력하는 것만): 사주가 아니라 비즈니스 근거로 고른 팁 ─────
// 4단계 설계(때마침 4단계 설계: 생일 모르는 상대 조언). 성별·나이대는 받지 않아요.
export const RELS = { client: '고객', investor: '투자자', partner: '파트너사', boss: '상사', colleague: '동료', candidate: '면접 후보' };
export const ROLES = { exec: '대표·임원', lead: '팀장', staff: '실무' };
export const STYLES = { conclusion: '결론부터', relation: '관계부터', numbers: '숫자·근거', ideas: '아이디어' };
export const REL_TIPS = {
  client: {
    first: '고객이 지금 겪는 문제부터 물어보세요.',
    negotiation: '고객이 얻는 이득을 먼저 말하고 조건은 뒤에 꺼내세요.',
    presentation: '고객의 문제와 해결 순서로 짜고, 기능 설명은 줄이세요.',
    internal: '고객 입장에서 걸릴 점 하나를 미리 정리해 가세요.',
    meal: '일 이야기는 짧게, 고객의 근황을 더 들어 주세요.'
  },
  investor: {
    first: '한 문장 소개와 지금의 핵심 숫자 세 개를 준비해 가세요.',
    negotiation: '조건표의 숫자는 그 자리에서 다시 읽어 확인하세요.',
    presentation: '첫 장에 숫자와 다음 단계 요청을 두세요.',
    internal: '투자자가 물을 만한 질문 세 개에 답을 적어 가세요.',
    meal: '근황과 다음 소식을 가볍게 전하고, 요청은 다음 만남으로 미뤄도 좋아요.'
  },
  partner: {
    first: '서로 무엇을 주고받을 수 있는지 한 줄로 정리해 가세요.',
    negotiation: '역할과 몫을 표로 나눠 보여 주세요.',
    presentation: '함께했을 때 달라지는 점을 예시 하나로 보여 주세요.',
    internal: '다음 연락 담당자와 날짜를 정하고 끝내세요.',
    meal: '함께 아는 사람이나 업계 소식으로 말문을 열어 보세요.'
  },
  boss: {
    first: '맡을 일과 기대하는 결과를 먼저 여쭤 보세요.',
    negotiation: '원하는 것과 대안 하나를 함께 가져가세요.',
    presentation: '결론과 필요한 결정을 첫 1분에 말하세요.',
    internal: '진행 상황은 숫자로, 막힌 점은 도움이 필요한 부분으로 말하세요.',
    meal: '일 이야기보다 상사의 관심사를 들어 보세요.'
  },
  colleague: {
    first: '서로 맡은 일을 짧게 소개하고 겹치는 부분을 찾아보세요.',
    negotiation: '마감과 일의 몫을 글로 남겨 두세요.',
    presentation: '동료가 바로 쓸 수 있는 정리 한 장을 나눠 주세요.',
    internal: '할 일과 담당자를 정리해 회의 뒤 바로 공유하세요.',
    meal: '편하게 듣고, 도와줄 일이 있는지 물어보세요.'
  },
  candidate: {
    first: '회사와 자리 소개를 먼저 짧게 하고 편하게 시작하세요.',
    negotiation: '처우 조건은 숫자로 정리해 글로 다시 확인하세요.',
    presentation: '과제 발표라면 평가 기준을 미리 알려 주세요.',
    internal: '면접관끼리 볼 기준을 미리 맞춰 두세요.',
    meal: '편한 자리라도 평가 이야기는 꺼내지 마세요.'
  }
};
export const ROLE_TIPS = {
  exec: '결정하는 분이에요. 결론과 요청을 먼저 말하세요.',
  lead: '위에 보고할 분이에요. 전달하기 쉬운 정리 한 장을 남겨 주세요.',
  staff: '실무를 맡은 분이에요. 일정과 할 일을 구체적으로 맞춰 보세요.'
};
export const STYLE_TIPS = {
  conclusion: '결론부터 듣는 걸 좋아해요. 요점 세 줄로 시작하세요.',
  relation: '관계를 먼저 쌓는 편이에요. 안부와 근황으로 시작하세요.',
  numbers: '숫자와 근거를 중시해요. 주장마다 근거 자료를 한 장씩 붙여 가세요.',
  ideas: '새 아이디어를 좋아해요. 가능성을 먼저 보여 주고 세부는 뒤로 미루세요.'
};
const clip = (v, n) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, n) : '');

/** 화면에서 받은 상대 정보 정리. 정해진 값만, 없으면 지움. 잘못된 값은 TypeError */
export function cleanPersonInfo(body = {}) {
  const out = {};
  for (const [k, map] of [['rel', RELS], ['role', ROLES], ['style', STYLES]]) {
    if (!(k in body)) continue;
    const v = body[k];
    if (v === null || v === '') out[k] = null;
    else if (Object.hasOwn(map, v)) out[k] = v;
    else throw new TypeError(`${k} 값이 올바르지 않아요.`);
  }
  if ('job' in body) out.job = clip(body.job, 20) || null;
  if ('memo' in body) out.memo = clip(body.memo, 200) || null;
  return out;
}

/** 상대 정보로 고른 팁(관계 x 자리, 직급, 성향). 사주 근거가 아니라서 화면에 따로 표시해요. */
export function bizTips(person, kind) {
  if (!person) return [];
  return [person.rel && REL_TIPS[person.rel]?.[kind], person.role && ROLE_TIPS[person.role], person.style && STYLE_TIPS[person.style]].filter(Boolean);
}
/** 화면에 보여 줄 상대 정보 꼬리표 */
export const infoTags = p => [p.rel && RELS[p.rel], p.role && ROLES[p.role], p.job, p.style && STYLES[p.style]].filter(Boolean);
