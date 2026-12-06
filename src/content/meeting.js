// 미팅 카드와 아침 브리핑. 규칙과 문장 틀만 쓰고 AI는 쓰지 않습니다.
// 규칙 근거와 설명: 2단계 설계 문서(때마침 2단계 설계: 미팅·하루 조언과 복장).
import { fourPillars, BRANCHES } from '../engine/pillars.js';
import { tenGod, natalChart, ELEMENTS, ELEMENT_KO, STEM_ELEMENT, TEN_GODS } from '../engine/chart.js';
import { THEMES, OUTFIT, TIE_HEX, branchRelation, supportElement, colorPick, personalToday } from './today.js';
import { compatCard, pillarOf, bizTips, RELS } from './people.js';
import { attitudeReason, relationReason, colorReason as colorWhy } from './reason.js';

/** 저장된 프로필에서 계산용 입력값만 꺼냅니다(계산 결과는 저장하지 않음). */
export const birthFromProfile = profile => (profile?.date ? { date: profile.date, time: profile.time ?? undefined, gender: profile.gender ?? undefined, dayRollover: profile.dayRollover ?? 'midnight' } : null);

export const KINDS = ['first', 'negotiation', 'presentation', 'internal', 'meal'];
export const KIND_KO = { first: '첫 만남', negotiation: '협상', presentation: '발표', internal: '내부 회의', meal: '식사' };
export const DRESSES = ['formal', 'smart', 'casual'];
export const DRESS_KO = { formal: '정장', smart: '비즈니스 캐주얼', casual: '캐주얼' };
const DRESS_RANK = { casual: 0, smart: 1, formal: 2 };
export const GROUPS = ['비겁', '식상', '재성', '관성', '인성'];

// 대화 태도: 십신 묶음 x 자리 성격. 칸마다 문장 2개를 날짜로 번갈아 씁니다.
export const ATTITUDE = {
  비겁: {
    first: ['공통점부터 꺼내면 금방 가까워져요.', '같은 업계 이야기로 말문을 열어 보세요.'],
    negotiation: ['몫을 나눌 기준을 먼저 정해 두세요.', '주도권 다툼보다 나눌 몫의 기준에 집중하세요.'],
    presentation: ['내 성과보다 팀의 성과로 말해 보세요.', '함께한 사람을 언급하면 설득력이 올라가요.'],
    internal: ['역할을 나눠 두고 시작하세요.', '의견이 부딪히면 각자 맡을 일부터 정리하세요.'],
    meal: ['편하게 들어 주는 쪽이 좋아요.', '내 이야기보다 상대 근황을 물어보세요.']
  },
  식상: {
    first: ['질문을 많이 던지며 분위기를 풀어 보세요.', '준비한 아이디어 하나를 가볍게 꺼내 보세요.'],
    negotiation: ['제안은 여러 개, 양보는 천천히 하세요.', '말이 앞서기 쉬워요. 조건은 글로 남기세요.'],
    presentation: ['생생한 예시 하나가 슬라이드 열 장보다 나아요.', '표현력이 살아나는 날이에요. 이야기로 풀어 보세요.'],
    internal: ['비판은 대안과 함께 꺼내세요.', '새 방식을 제안하기 좋지만 근거를 붙여 주세요.'],
    meal: ['이야기를 이끌기 좋은 자리예요.', '분위기를 띄우되 상대 말할 틈을 남겨 두세요.']
  },
  재성: {
    first: ['헤어지기 전에 다음 만날 날짜를 잡아 두세요.', '관심사를 구체적으로 물어 기회를 넓혀 보세요.'],
    negotiation: ['숫자와 조건을 종이로 정리해 가세요.', '금액과 일정은 그 자리에서 다시 읽어 확인하세요.'],
    presentation: ['결과 숫자를 첫 장에 두세요.', '비용과 효과를 한 문장으로 말할 수 있게 준비하세요.'],
    internal: ['마감과 담당자를 확정하고 끝내세요.', '할 일 목록을 정리해 회의 뒤 바로 공유하세요.'],
    meal: ['계산은 미리 정해 두면 깔끔해요.', '가벼운 자리에서 실속 있는 정보가 나오기 쉬워요.']
  },
  관성: {
    first: ['예의와 격식을 한 단계 올려 가세요.', '첫인상이 오래 남는 날이에요. 약속 시간보다 일찍 도착하세요.'],
    negotiation: ['내 조건을 먼저 정리해 가세요.', '상대가 주도하기 쉬워요. 물러설 선을 미리 정하세요.'],
    presentation: ['예상 질문 3개를 준비해 가세요.', '날카로운 질문이 와도 근거로 차분히 답하세요.'],
    internal: ['결정권자 의견을 먼저 확인하세요.', '절차와 보고 순서를 지키면 일이 빨라져요.'],
    meal: ['예의를 챙기면 충분한 자리예요.', '윗사람과의 자리라면 말보다 경청이에요.']
  },
  인성: {
    first: ['조언을 구하는 태도가 잘 통해요.', '배우려는 질문이 좋은 인상을 남겨요.'],
    negotiation: ['서두르지 말고 한 번 더 확인하세요.', '결정은 자료를 다시 본 뒤에 해도 늦지 않아요.'],
    presentation: ['근거 자료를 부록으로 챙겨 가세요.', '출처와 데이터를 꼼꼼히 보여 주면 신뢰가 쌓여요.'],
    internal: ['기록을 맡아 보세요. 흐름이 잘 보여요.', '정리하는 역할이 돋보이는 날이에요.'],
    meal: ['배울 점을 하나 챙겨 오세요.', '경험 많은 사람의 이야기를 들어 보기 좋아요.']
  }
};

// 준비 한 줄: 사주와 상관없이 자리 성격만 봅니다.
export const PREP = {
  first: '상대 회사와 담당자 소개를 5분만 미리 읽어 두세요.',
  negotiation: '양보할 수 있는 선과 안 되는 선을 미리 적어 가세요.',
  presentation: '첫 1분에 할 말을 소리 내어 한 번 연습해 보세요.',
  internal: '회의에서 정해야 할 것 한 가지를 미리 적어 가세요.',
  meal: '장소와 예약을 한 번 더 확인하고, 이동 시간을 넉넉히 잡으세요.'
};

const BASE = {
  formal: { base: '네이비나 차콜 정장에 흰 셔츠', where: '넥타이나 포켓치프, 스카프' },
  smart: { base: '재킷에 셔츠나 니트(넥타이 없이)', where: '셔츠나 니트, 가방' },
  casual: { base: '평소 차림', where: '양말이나 시계줄 같은 작은 소품' }
};

const TIMING = {
  chung: '이 시간대는 일정이 밀리기 쉬워요. 앞뒤로 15분 여유를 두세요.',
  hap: '합의를 마무리하기 좋은 시간대예요.'
};

/** 제목과 상대 여부로 자리 성격과 격식을 추정합니다. 사용자가 정한 값이 있으면 그것을 씁니다. */
export function inferMeta(event) {
  const t = String(event.title ?? '');
  let kind = null, dress = null;
  if (/면접|인터뷰/.test(t)) { kind = 'presentation'; dress = 'formal'; }
  else if (/투자|IR\b|이사회|주총|계약식|시상|공식/i.test(t)) dress = 'formal';
  if (!kind) {
    if (/협상|계약|단가|견적|조건/.test(t)) kind = 'negotiation';
    else if (/발표|피칭|피치|PT\b|데모|시연|세미나|강연|IR\b|보고/i.test(t)) kind = 'presentation';
    else if (/식사|점심|저녁|런치|디너|회식|술|커피|브런치/i.test(t)) kind = 'meal';
    else if (/회의|스탠드업|주간|월간|1:1|원온원|싱크|팀|스크럼|리뷰/i.test(t)) kind = 'internal';
    else if (/미팅|만남|인사|첫|소개|방문/.test(t) || event.counterpart) kind = 'first';
    else kind = 'internal';
  }
  if (!dress) dress = kind === 'internal' || kind === 'meal' ? 'casual' : 'smart';
  return {
    kind: KINDS.includes(event.kind) ? event.kind : kind,
    dress: DRESSES.includes(event.dress) ? event.dress : dress,
    kindInferred: !KINDS.includes(event.kind),
    dressInferred: !DRESSES.includes(event.dress)
  };
}

const KST = 9 * 3600e3;
/** ISO 시각을 한국 날짜·시각으로 */
export function kstParts(iso) {
  const d = new Date(Date.parse(iso) + KST).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
}
const dayNumber = date => Math.floor(Date.parse(`${date}T00:00:00Z`) / 864e5);
/** 받침이 있으면 '과', 없으면 '와'(한글이 아니면 '와') */
const gwa = w => { const c = String(w).charCodeAt(String(w).length - 1) - 0xAC00; return c >= 0 && c < 11172 && c % 28 ? '과' : '와'; };
const groupOf = god => GROUPS[Math.floor(TEN_GODS.indexOf(god) / 2)];

/**
 * 미팅 카드 하나.
 * @param {object|null} birth 프로필(없으면 격식·준비만)
 * @param {object} event { id, title, start, end, kind?, dress?, counterpart? }
 */
export function meetingAdvice(birth, event, person = null) {
  const meta = inferMeta(event);
  const { date, time } = kstParts(event.start);
  const b = BASE[meta.dress];
  const card = {
    eventId: event.id ?? null, title: event.title, start: event.start, end: event.end ?? null, date, time,
    ...meta, kindKo: KIND_KO[meta.kind], dressKo: DRESS_KO[meta.dress],
    outfit: { base: b.base, accent: null, line: `${DRESS_KO[meta.dress]} 자리예요. ${b.base}.` },
    attitude: null, prep: PREP[meta.kind], timing: null, mood: 'calm', reasons: null, why: null,
    needsProfile: !birth,
    // 상대: 궁합(사주, 생일을 알 때만)과 상대 정보로 고른 팁(비즈니스)을 따로 담아요.
    person: person ? { id: person.id, name: person.name, line: null, biz: bizTips(person, meta.kind), rel: person.rel ? RELS[person.rel] : null, hasBirth: person.pillar != null, fromThem: !!person.sealed } : null
  };
  if (!birth) return card;

  const chart = natalChart(birth);
  const dm = chart.dayMaster.stem;
  const p = fourPillars({ date, time });
  const god = tenGod(dm, p.day.stem);
  const group = groupOf(god);
  const natalDay = chart.pillars.find(x => x.key === 'day');
  const rel = branchRelation(p.hour.branch, natalDay.branch);

  // 포인트 색: 기본은 오늘의 색(가장 적은 오행), 관성 날은 인성(살인상생).
  const resource = ELEMENTS[(STEM_ELEMENT[dm] + 4) % 5];
  const pick = colorPick(chart);
  const color = group === '관성' ? resource : pick.element;
  const o = OUTFIT[color];
  const colorReason = group === '관성'
    ? `미팅 날이 ${god}(관성) 날이라, 압박을 받아 나를 살리는 인성 ${ELEMENT_KO[color]}(${o.name}) 색을 골랐어요`
    : colorWhy(ELEMENT_KO[color], o.name, pick.how).replace(/이에요\.$/, '을 골랐어요');
  const lines = ATTITUDE[group][meta.kind];
  const formalUp = group === '관성' && meta.dress !== 'formal' ? ' 오늘은 격식을 한 단계 올려도 좋아요.' : '';

  card.outfit = {
    base: b.base,
    accent: { element: color, elementKo: ELEMENT_KO[color], name: o.name, tones: o.tones, hex: TIE_HEX[color], where: b.where },
    line: `${DRESS_KO[meta.dress]} 자리예요. ${b.base}. 포인트로 ${o.tones} 톤을 ${b.where}에 더해 보세요.${formalUp}`
  };
  card.attitude = lines[dayNumber(date) % lines.length];
  card.timing = rel ? TIMING[rel] : null;
  card.mood = rel === 'chung' || group === '관성' || god === '겁재' || god === '상관' ? 'caution' : group === '인성' ? 'thinking' : THEMES[god].mood;
  if (person && person.pillar != null) {
    const pc = compatCard(birth, person);
    card.person.line = pc.lines.slice(0, 2).join(' ');
    if (branchRelation(p.day.branch, pillarOf(person.pillar).branch) === 'chung') {
      card.timing = [card.timing, `${person.name}에게도 일정이 바뀌기 쉬운 날이에요. 전날 한 번 더 확인하세요.`].filter(Boolean).join(' ');
    }
  }
  card.reasons = { attitude: attitudeReason(group), outfit: colorWhy(ELEMENT_KO[color], o.name, group === '관성' ? true : pick.how), timing: relationReason(rel, '미팅 시각과') };
  card.why = {
    dayPillar: p.day.ko, dayHanja: p.day.hanja, tenGod: god, group,
    hourBranch: BRANCHES[p.hour.branch],
    relation: rel ? `미팅 시각 ${BRANCHES[p.hour.branch]}시와 내 일지 ${BRANCHES[natalDay.branch]}가 ${rel === 'chung' ? '충' : '합'}` : null,
    colorReason
  };
  return card;
}

/**
 * 아침 브리핑.
 * @param {object|null} birth
 * @param {object[]} events 그날(한국 날짜) 일정, 아무 순서
 * @param {string} date YYYY-MM-DD
 */
export function dailyBriefing(birth, events, date, personFor = () => null) {
  // 하루 종일·'한가함' 일정은 브리핑의 자리·빈 시간 계산에서 뺍니다.
  const list = events.filter(e => e.busy !== false && kstParts(e.start).date === date).sort((a, b) => a.start.localeCompare(b.start));
  const personal = birth ? personalToday(birth, date) : null;
  if (!list.length) return { date, empty: true, personal, cards: [], outfit: null, alerts: [], free: [] };
  const cards = list.map(e => meetingAdvice(birth, e, personFor(e)));
  // 옷 한 벌: 격식이 가장 높은 자리(같으면 이른 자리) 기준
  const key = cards.reduce((best, c) => (DRESS_RANK[c.dress] > DRESS_RANK[best.dress] ? c : best), cards[0]);
  const outfit = { basedOn: { title: key.title, time: key.time, eventId: key.eventId }, ...key.outfit, dress: key.dress, dressKo: key.dressKo, line: `${key.time} ${key.title} 기준으로 골랐어요. ${key.outfit.line}` };

  const alerts = [];
  for (let i = 1; i < list.length; i++) {
    const prevEnd = Date.parse(list[i - 1].end ?? list[i - 1].start), next = Date.parse(list[i].start);
    const gap = (next - prevEnd) / 60000;
    if (gap < 0) alerts.push({ type: 'overlap', text: `${cards[i - 1].time} ${list[i - 1].title}${gwa(list[i - 1].title)} ${cards[i].time} ${list[i].title} 시간이 겹쳐요.` });
    else if (gap < 15) alerts.push({ type: 'tight', text: `${cards[i - 1].title} 끝나고 ${cards[i].title}까지 ${Math.round(gap)}분이라 이동 시간이 빠듯해요.` });
  }
  for (const c of cards) if (c.why?.relation && c.timing === TIMING.chung) alerts.push({ type: 'chung', text: `${c.time} ${c.title}: ${TIMING.chung}` });

  // 업무 시간(9~18시) 안의 1시간 이상 빈 칸
  const free = [];
  let cursor = Date.parse(`${date}T09:00:00+09:00`);
  const close = Date.parse(`${date}T18:00:00+09:00`);
  for (const e of list) {
    const s = Date.parse(e.start), en = Date.parse(e.end ?? e.start);
    if (Math.min(s, close) - cursor >= 3600e3) free.push({ from: kstParts(new Date(cursor).toISOString()).time, to: kstParts(new Date(Math.min(s, close)).toISOString()).time });
    cursor = Math.max(cursor, en);
  }
  if (close - cursor >= 3600e3) free.push({ from: kstParts(new Date(cursor).toISOString()).time, to: '18:00' });
  const freeTip = personal && free.length ? ({ 인성: '자료 정리에 쓰기 좋아요.', 식상: '아이디어를 적어 두기 좋아요.', 재성: '미뤄 둔 정산을 끝내기 좋아요.', 관성: '급한 요청에 대비해 비워 두세요.', 비겁: '동료와 짧게 맞춰 보기 좋아요.' })[groupOf(personal.why.tenGod)] : null;

  return { date, empty: false, personal, cards, outfit, alerts, free, freeTip };
}
