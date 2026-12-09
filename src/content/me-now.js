// '지금 나는': 하는 일·분야·요즘 관심사(고르기만, 자유 입력 없음).
// 사주 풀이 문장을 지금 내 상황에 맞추는 데만 써요. AI에는 꼬리표 이름만 가요.
export const WORKS = [
  { key: 'office', label: '직장인' }, { key: 'owner', label: '사업·자영업' }, { key: 'free', label: '프리랜서' },
  { key: 'student', label: '학생' }, { key: 'seeker', label: '취업 준비' }, { key: 'home', label: '육아·살림' }, { key: 'rest', label: '쉬는 중·은퇴' }
];
export const FIELDS = [
  { key: 'sales', label: '영업·마케팅' }, { key: 'it', label: '개발·IT' }, { key: 'design', label: '디자인·콘텐츠' }, { key: 'biz', label: '경영·사무' },
  { key: 'finance', label: '금융·회계' }, { key: 'edu', label: '교육' }, { key: 'care', label: '의료·돌봄' }, { key: 'service', label: '서비스·판매' },
  { key: 'make', label: '제조·기술' }, { key: 'public', label: '공공·법' }, { key: 'art', label: '예술·방송' }, { key: 'etc', label: '기타' }
];
/** 관심사 → 먼저 보여 줄 주제, 힘이 실리는 기운 묶음 */
export const INTERESTS = [
  { key: 'move-job', label: '이직', topic: 'work', fit: ['식상', '재성'] },
  { key: 'promotion', label: '승진·인정', topic: 'work', fit: ['관성', '인성'] },
  { key: 'startup', label: '창업', topic: 'work', fit: ['비겁', '식상', '재성'] },
  { key: 'money', label: '재테크', topic: 'money', fit: ['재성', '식상'] },
  { key: 'love', label: '연애', topic: 'people', fit: ['식상', '재성', '관성'] },
  { key: 'marriage', label: '결혼', topic: 'people', fit: ['재성', '관성'] },
  { key: 'family', label: '가족·육아', topic: 'people', fit: ['인성', '식상'] },
  { key: 'friends', label: '인간관계', topic: 'people', fit: ['비겁', '식상'] },
  { key: 'health', label: '건강', topic: 'rhythm', fit: ['인성', '비겁'] },
  { key: 'mind', label: '쉼·마음', topic: 'rhythm', fit: ['인성'] },
  { key: 'study', label: '공부·자격증', topic: 'work', fit: ['인성'] },
  { key: 'house', label: '이사·독립', topic: 'year', fit: ['재성', '비겁'] }
];
export const MAX_INTERESTS = 3;
const byKey = list => Object.fromEntries(list.map(x => [x.key, x]));
export const WORK = byKey(WORKS), FIELD = byKey(FIELDS), INTEREST = byKey(INTERESTS);

/** 저장 전 정리: 목록에 있는 값만 남겨요. */
export function cleanNow(body = {}) {
  const work = WORK[body.work] ? body.work : null;
  const field = work && !['student', 'home', 'rest'].includes(work) && FIELD[body.field] ? body.field : null;
  const interests = [...new Set(Array.isArray(body.interests) ? body.interests : [])].filter(k => INTEREST[k]).slice(0, MAX_INTERESTS);
  return { work, field, interests, updatedAt: new Date().toISOString() };
}
export const nowEmpty = n => !n || (!n.work && !n.interests?.length);
/** 사람이 읽는 꼬리표: "직장인 · 영업·마케팅 · 관심 이직, 재테크" */
export function nowTag(n) {
  if (nowEmpty(n)) return '';
  return [n.work && WORK[n.work].label, n.field && FIELD[n.field].label, n.interests?.length ? `관심 ${n.interests.map(k => INTEREST[k].label).join(', ')}` : ''].filter(Boolean).join(' · ');
}
export const nowOptions = () => ({ works: WORKS, fields: FIELDS, interests: INTERESTS.map(({ key, label }) => ({ key, label })), max: MAX_INTERESTS });
