// 사주 리포트 하네스: 주제별 이야기의 뼈대(템플릿)와 기본 문장을 알고리즘으로 만듭니다.
// 계산은 엔진(chart·depth·relations·flow·fortune)이 하고, 여기서는 그 값을 정해진 틀에 채웁니다.
// AI는 이 뼈대를 받아 문장만 다듬어요(report-polish.js). AI가 없거나 무료 플랜이면 이 문장을 그대로 보여 줍니다.
// 기획: "때마침 사주 결과 화면 고도화 기획 (주제별·스토리)" 2026-12-09.
import { natalChart, tenGod, TEN_GODS, STEM_ELEMENT, ELEMENTS } from '../engine/chart.js';
import { ELEMENT_PLAIN } from '../engine/depth.js';
import { flowLayers, SPAN_WORD, SHORT } from './flow.js';
import { yearlyFortune, fortuneYearFor } from './fortune.js';
import { STEM_DEEP, DAY_SCENE, MONTH_SEASON, ELEMENT_DEEP, GROUP_DEEP, SITUATIONS, CAUTION, MACHIMI, YEAR_EXTRA, PILLAR_DEEP, DECADE_STAGE, LIFE_STAGE, lifeStageOf, WORK_LINE, FIELD_USE, GROUP_POWER, INTEREST_LINE } from './report-bank.js';
import { cleanNow, nowEmpty, nowTag, FIELD, INTEREST } from './me-now.js';

const GROUPS = ['비겁', '식상', '재성', '관성', '인성'];
const groupOf = god => (god === '일간' ? '비겁' : GROUPS[Math.floor(TEN_GODS.indexOf(god) / 2)]);
const STEMS_HANJA = '甲乙丙丁戊己庚辛壬癸';
const BRANCH_HANJA = '子丑寅卯辰巳午未申酉戌亥';
const md = d => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const jo = (w, a, b) => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return c >= 0 && c < 11172 && c % 28 ? a : b; };

// ── 템플릿 문장 표 ──────────────────────────────────────────
/** 일간 열 가지: 비유, 키워드, 한 줄, 강점, 조심할 점 */
export const STEM_TEXT = [
  { img: '큰 나무', key: ['곧음', '성장', '추진력'], one: '정한 방향으로 꾸준히 밀고 나가는 사람', self: '곧게 위로 자라는 큰 나무처럼, 한번 정한 방향으로 꾸준히 밀고 나가요.', good: '새 일을 시작하고 사람을 이끄는 힘이 있어요.', care: '굽히는 걸 어려워해서 부러질 때까지 버티기 쉬워요.' },
  { img: '풀과 덩굴', key: ['유연함', '적응력', '끈기'], one: '어떤 자리에서도 길을 찾아내는 사람', self: '바람에 휘어도 꺾이지 않는 풀처럼, 상황에 맞춰 길을 찾아내요.', good: '사람 사이를 부드럽게 잇고 기회를 잘 붙잡아요.', care: '남에게 맞추다 내 몫을 놓치기 쉬워요.' },
  { img: '한낮의 해', key: ['밝음', '표현력', '열정'], one: '있는 자리를 환하게 만드는 사람', self: '한낮의 해처럼 있는 자리를 환하게 만들어요.', good: '분위기를 띄우고 생각을 시원하게 드러내요.', care: '뜨거운 만큼 빨리 지치고, 세게 말해 오해를 사기도 해요.' },
  { img: '촛불', key: ['섬세함', '집중력', '따뜻함'], one: '가까운 곳을 조용히 밝히는 사람', self: '어둠 속 촛불처럼 가까운 곳을 조용히 밝혀요.', good: '한 가지에 깊이 몰입하고 사람 마음을 세심하게 살펴요.', care: '속으로 태우는 편이라 서운함을 오래 담아 두기 쉬워요.' },
  { img: '큰 산', key: ['듬직함', '신뢰', '포용력'], one: '쉽게 흔들리지 않고 사람들이 기대는 사람', self: '큰 산처럼 쉽게 흔들리지 않아 사람들이 기대요.', good: '중심을 잡고 여러 사람을 품어 줘요.', care: '움직임이 느려 기회를 흘려보내거나 고집으로 보일 수 있어요.' },
  { img: '기름진 밭', key: ['돌봄', '실속', '현실감'], one: '사람과 일을 길러 내는 사람', self: '씨앗을 키우는 밭처럼 사람과 일을 길러 내요.', good: '꼼꼼하게 챙기고 현실적인 답을 찾아요.', care: '걱정이 많아 혼자 끌어안기 쉬워요.' },
  { img: '단단한 쇠', key: ['결단력', '원칙', '의리'], one: '옳다고 본 것은 끝까지 지키는 사람', self: '단단한 쇠처럼 옳다고 본 것은 끝까지 지켜요.', good: '결단이 빠르고 맺고 끊는 게 분명해요.', care: '말과 태도가 날카롭게 느껴질 수 있어요.' },
  { img: '보석', key: ['안목', '기준', '완성도'], one: '기준이 높고 디테일을 놓치지 않는 사람', self: '잘 다듬은 보석처럼 기준이 높고 디테일을 놓치지 않아요.', good: '완성도를 끌어올리고 남다른 감각을 보여요.', care: '스스로에게도 남에게도 까다로워 예민해지기 쉬워요.' },
  { img: '큰 강', key: ['넓은 시야', '지혜', '흐름'], one: '넓게 보고 판을 읽는 사람', self: '멀리 흐르는 큰 강처럼 넓게 보고 판을 읽어요.', good: '여러 정보를 엮어 큰 그림을 그려요.', care: '흐름만 좇다 한곳에 머무르기 어려워해요.' },
  { img: '단비', key: ['직관', '배려', '스며듦'], one: '조용히 스며들어 주변을 살리는 사람', self: '조용히 스며드는 단비처럼 눈에 띄지 않게 주변을 살려요.', good: '직관이 좋고 상대에게 필요한 걸 먼저 알아채요.', care: '생각이 많아 결정을 미루기 쉬워요.' }
];
/** 일지(태어난 날의 땅) 열두 가지: 일주 이름 앞에 붙는 풍경 */
export const BRANCH_SCENE = ['한겨울 물가의', '언 땅 위의', '이른 봄 숲속의', '봄 들판의', '봄비 머금은 흙 위의', '초여름 햇살 아래', '한여름 한낮의', '늦여름 마른 땅의', '초가을 바위 곁의', '가을 추수 때의', '늦가을 언덕의', '초겨울 강가의'];

export const STRENGTH_TEXT = {
  strong: '내 기운을 받쳐 주는 힘이 많은 사주예요. 스스로 밀고 나가는 힘이 좋아 남 눈치를 덜 봐요. 대신 힘이 고이면 고집이 되니, 쓸 곳을 정해 흘려보내는 게 중요해요.',
  balanced: '기운이 한쪽으로 크게 기울지 않은 사주예요. 상황에 따라 앞에 서기도, 뒤에서 받치기도 해요. 뚜렷한 색이 없다고 느낄 수 있으니 내가 잘하는 한 가지를 정해 두면 좋아요.',
  weak: '내 기운을 받쳐 주는 힘이 적은 사주예요. 혼자 다 하기보다 사람과 배움에서 힘을 얻을 때 일이 수월해져요. 쉬는 시간과 도와줄 사람을 미리 챙겨 두세요.'
};
export const STRENGTH_PLAIN = { strong: '받침 많음', balanced: '고름', weak: '받침 적음' };
export const USEFUL_TEXT = {
  wood: { how: '새로 배우고 기획하는 일', acts: ['아침에 오늘 할 일을 세 줄로 적어 보세요.', '새 분야를 하나 정해 배우기 시작해 보세요.'], color: '초록' },
  fire: { how: '드러내고 말하는 일', acts: ['생각을 글이나 발표로 밖에 보여 주세요.', '해가 있을 때 20분 걸어 보세요.'], color: '빨강·주황' },
  earth: { how: '정리하고 기반을 다지는 일', acts: ['일정과 돈을 한곳에 모아 정리해 두세요.', '매일 같은 시각에 하는 루틴을 하나 만드세요.'], color: '노랑·베이지' },
  metal: { how: '결정하고 마무리하는 일', acts: ['미뤄 둔 결정을 이번 주에 하나 끝내세요.', '꼭 필요하지 않은 약속을 정리하세요.'], color: '흰색·회색' },
  water: { how: '흘려보내고 소통하는 일', acts: ['혼자 끌어안은 일을 말로 꺼내 나눠 보세요.', '하루를 글로 돌아보는 시간을 10분 가져 보세요.'], color: '검정·남색' }
};
/** 가장 가까운 자리(일지)의 십신 묶음 → 가까운 사람과의 모습 */
const CLOSE_TEXT = {
  비겁: '가까운 사람과 친구처럼 대등하게 지내길 바라요. 서로의 영역을 존중할 때 편해요.',
  식상: '아끼는 마음을 말과 표현으로 많이 보여 주는 편이에요. 상대가 반응해 줄 때 힘이 나요.',
  재성: '상대를 실제로 챙기고 생활을 함께 꾸리는 데서 애정을 느껴요.',
  관성: '관계에서 책임감이 커서 약속과 신뢰를 무엇보다 중요하게 여겨요.',
  인성: '편안하게 기댈 수 있는 사람을 원해요. 말없이 이해받을 때 마음이 열려요.'
};
const WORK_TEXT = {
  비겁: '동료와 함께 뛸 때 성과가 커요. 팀을 꾸리거나 파트너와 나눠 맡는 일이 잘 맞아요.',
  식상: '만들고 말하는 일에 강해요. 기획·콘텐츠·영업·발표처럼 내 것을 보여 주는 자리에서 빛나요.',
  재성: '숫자와 결과로 말하는 일이 맞아요. 거래·운영·사업처럼 성과가 바로 보이는 일에 힘이 나요.',
  관성: '조직과 규칙 안에서 인정받는 편이에요. 관리·운영·전문직처럼 책임과 직함이 있는 자리가 맞아요.',
  인성: '배우고 정리하는 힘이 일의 무기예요. 연구·교육·문서·자격이 필요한 일에서 오래 가요.'
};
const MEETING_STYLE = { 비겁: '함께 결정하는 회의', 식상: '발표와 제안', 재성: '조건 협상', 관성: '보고와 승인', 인성: '자료 검토와 자문' };
const MISSING_WORK = {
  비겁: '혼자 다 챙기려는 편이라 같이 할 사람을 일부러 찾는 게 좋아요.',
  식상: '생각을 밖으로 꺼내는 데 시간이 걸려요. 초안을 일찍 보여 주는 습관이 도움이 돼요.',
  재성: '돈 계산보다 일의 의미를 먼저 봐요. 조건은 숫자로 따로 정리해 두세요.',
  관성: '정해진 틀이 없을 때 오히려 편한 편이라, 스스로 마감을 만들어 두면 좋아요.',
  인성: '배운 걸 정리할 틈 없이 달리기 쉬워요. 돌아보는 시간을 일정에 넣어 두세요.'
};
const RHYTHM_TEXT = {
  wood: '머리가 쉬지 않아 잠들기 어려울 수 있어요. 자기 전 화면을 끄는 시각을 정해 두세요.',
  fire: '몰아서 하고 한꺼번에 지치기 쉬워요. 바쁜 주에도 하루는 비워 두세요.',
  earth: '오래 앉아 있기 쉬워요. 한 시간에 한 번 일어나 몸을 움직이세요.',
  metal: '긴장을 몸에 쌓아 두기 쉬워요. 어깨와 목을 푸는 스트레칭을 습관으로 만드세요.',
  water: '생각이 많아 피로가 쌓여요. 걷거나 땀 흘리는 시간으로 머리를 비우세요.'
};
const SEASON_TEXT = [
  '겨울에 태어나 몸을 따뜻하게 두는 게 리듬을 지키는 첫걸음이에요.', '겨울에 태어나 몸을 따뜻하게 두는 게 리듬을 지키는 첫걸음이에요.',
  '봄에 태어나 움직일수록 기운이 도는 편이에요.', '봄에 태어나 움직일수록 기운이 도는 편이에요.', '봄에 태어나 움직일수록 기운이 도는 편이에요.',
  '여름에 태어나 열이 많은 편이라 더위와 과로에 먼저 지쳐요.', '여름에 태어나 열이 많은 편이라 더위와 과로에 먼저 지쳐요.', '여름에 태어나 열이 많은 편이라 더위와 과로에 먼저 지쳐요.',
  '가을에 태어나 정리하고 덜어 낼 때 몸도 가벼워져요.', '가을에 태어나 정리하고 덜어 낼 때 몸도 가벼워져요.', '가을에 태어나 정리하고 덜어 낼 때 몸도 가벼워져요.',
  '겨울에 태어나 몸을 따뜻하게 두는 게 리듬을 지키는 첫걸음이에요.'
];
const MONTH_ACTS = {
  비겁: ['같이 할 사람과 역할을 나눠 적어 두세요.', '오래 못 본 동료에게 먼저 연락해 보세요.', '함께 쓰는 돈은 바로 기록하세요.'],
  식상: ['미뤄 둔 제안을 꺼내 보세요.', '작은 결과물이라도 밖에 공유하세요.', '약속은 지킬 만큼만 하세요.'],
  재성: ['단가와 조건을 숫자로 다시 보세요.', '이번 달 지출을 한 번 정리하세요.', '거래처에 먼저 안부를 전하세요.'],
  관성: ['마감을 달력에 먼저 적어 두세요.', '윗사람·고객과 기대치를 미리 맞추세요.', '늦게까지 일하는 날을 이틀 안으로 줄이세요.'],
  인성: ['자료와 서류를 먼저 정리하세요.', '배울 것 하나를 정해 시작하세요.', '큰 결정 전에 한 번 더 확인하세요.']
};
const MONTH_LINE = {
  비겁: '사람과 힘을 모으기 좋은 달이에요. 혼자보다 같이 할 때 속도가 나요.',
  식상: '내 생각과 결과물을 밖으로 보여 주기 좋은 달이에요.',
  재성: '돈과 성과를 다루는 일이 많아지는 달이에요. 숫자를 한 번 더 확인하세요.',
  관성: '책임과 마감이 무거워지는 달이에요. 약속은 글로 남겨 두세요.',
  인성: '배우고 정리하기 좋은 달이에요. 서두르기보다 준비를 다지세요.'
};
/** 기둥 자리 × 십신 묶음 */
const POS_TEXT = {
  year: {
    비겁: '형제·친구처럼 대등한 관계 속에서 자라, 어릴 때부터 내 몫을 챙기는 법을 익혔어요.', 식상: '어릴 때부터 하고 싶은 말과 재주가 드러나는 뿌리예요.',
    재성: '어려서부터 현실 감각을 보고 배운 환경이에요.', 관성: '규칙과 예의를 중시하는 분위기에서 자란 뿌리예요.', 인성: '보살핌과 배움을 받은 뿌리라 윗사람의 도움을 받는 편이에요.'
  },
  month: {
    비겁: '일터에서는 동료와 겨루며 크는 편이에요.', 식상: '일터에서는 아이디어와 말솜씨로 자리를 만들어요.',
    재성: '일터에서는 성과와 숫자로 인정받아요.', 관성: '일터에서는 책임과 직함이 따라오는 자리에 서요.', 인성: '일터에서는 전문성과 자격이 힘이 돼요.'
  },
  hour: {
    비겁: '나중에는 함께하는 사람들이 큰 자산이 돼요.', 식상: '시간이 갈수록 내가 만든 결과물이 나를 말해 줘요.',
    재성: '뒤로 갈수록 쌓이는 실속이 커지는 자리예요.', 관성: '나이가 들수록 맡는 책임과 이름이 커져요.', 인성: '뒤로 갈수록 경험이 쌓여 남을 가르치는 자리에 서요.'
  }
};
export const PILLAR_NAME = { year: '뿌리', month: '일터의 나', day: '나 자신', hour: '나중의 나' };
const PILLAR_ABOUT = {
  year: '태어난 해의 기둥이에요. 나를 키운 환경과 어릴 때 익숙했던 분위기를 보여 줘요.',
  month: '태어난 달의 기둥이에요. 사회에서 보이는 모습과 일하는 방식을 보여 줘요. 계절의 힘이라 네 기둥 중 가장 무거워요.',
  day: '태어난 날의 기둥이에요. 위 글자는 나 자신, 아래 글자는 가장 가까운 사람과의 자리예요.',
  hour: '태어난 시각의 기둥이에요. 시간이 지나 내가 만들어 내는 것과 뒤따르는 사람들을 보여 줘요.'
};
const GROUP_PLAIN = { 비겁: '나와 같은 기운', 식상: '내 것을 내보내는 기운', 재성: '돈과 성과의 기운', 관성: '책임과 규칙의 기운', 인성: '배움과 보살핌의 기운' };
const GILSIN_TEXT = {
  guiin: '어려울 때 도와줄 사람이 나타나는 표시(천을귀인)가 있어요. 부탁을 망설이지 마세요.',
  dohwa: '사람을 끄는 매력의 표시(도화)가 있어요. 첫인상으로 기회를 얻는 일이 많아요.',
  yeokma: '움직이며 사람을 넓히는 표시(역마)가 있어요. 출장과 새 만남이 기회가 돼요.',
  hwagae: '혼자 깊이 파고드는 표시(화개)가 있어요. 혼자 있는 시간이 오히려 힘이 돼요.'
};

const BOLD = new Set(['겁재', '상관', '편재', '편관', '편인']);
/** 10년 흐름이 바뀔 때 한 줄. 같은 묶음이면 결(크게 벌이기↔차분히 다지기)로 말해요. */
export function turnLine(fromGod, toGod) {
  const a = groupOf(fromGod), b = groupOf(toGod);
  if (a !== b) return `지난 10년이 '${SPAN_WORD[a]}' 시기였다면, 이제 무게가 ${SHORT[b]} 쪽으로 옮겨 가요.`;
  if (BOLD.has(fromGod) === BOLD.has(toGod)) return `지난 10년과 같은 '${SPAN_WORD[b]}' 흐름이 한 번 더 이어져요. 쌓아 온 것을 더 키울 때예요.`;
  return BOLD.has(fromGod) ? `같은 '${SHORT[b]}'의 흐름이지만, 크게 벌이던 결에서 차분히 다지고 지키는 결로 바뀌어요.` : `같은 '${SHORT[b]}'의 흐름이지만, 차분히 다지던 결에서 크게 벌이고 움직이는 결로 바뀌어요.`;
}
const YEAR_ACT = { 비겁: '함께할 사람과 역할·몫을 글로 나눠 두세요.', 식상: '올해 밖에 보여 줄 결과물 하나를 정하세요.', 재성: '단가와 계약 조건을 표로 정리해 두세요.', 관성: '맡은 일의 기한과 범위를 글로 남겨 두세요.', 인성: '올해 딸 자격이나 배울 것 하나를 정하세요.' };
const RECOVER = { strong: '힘이 남아돌 때 오히려 지치는 편이에요. 몸을 쓰는 활동으로 힘을 빼 주세요.', balanced: '한쪽으로 몰리지 않게 일과 쉼을 번갈아 두면 오래 가요.', weak: '기운이 쉽게 빠지는 편이라 잠과 식사 시간을 먼저 지키세요.' };
/** 붙어 있는 달 범위를 하나로 묶어요. */
const mergeSpans = ms => ms.reduce((out, m) => { const last = out[out.length - 1]; if (last && last.end >= m.start.slice(0, 10) || (last && Date.parse(m.start) - Date.parse(last.end) <= 864e5)) last.end = m.end; else out.push({ start: m.start, end: m.end }); return out; }, []);

/** 용어 사전: 화면에서 누르면 뜻이 나와요. */
export const GLOSSARY = {
  일간: '태어난 날의 위 글자. 사주에서 "나"를 뜻해요.',
  일주: '태어난 날의 기둥(위·아래 두 글자). 성격의 중심을 봐요.',
  대운: '10년마다 바뀌는 큰 흐름이에요.',
  세운: '그해 한 해의 기운이에요.',
  '쓰임 기운': '내 사주의 균형을 맞추는 데 가장 도움이 되는 기운(간단 용신, 때마침 기준).',
  지장간: '지지(아래 글자) 속에 숨어 있는 기운이에요.',
  '12운성': '그 자리에서 내 기운이 어느 단계인지(시작·전성·휴식 등)를 열두 단계로 본 것이에요.',
  비겁: '나와 같은 기운. 동료·형제·경쟁을 뜻해요.', 식상: '내가 낳는 기운. 표현·재주·결과물을 뜻해요.',
  재성: '내가 다스리는 기운. 돈·성과·현실을 뜻해요.', 관성: '나를 다스리는 기운. 책임·직함·규칙을 뜻해요.', 인성: '나를 낳는 기운. 배움·보살핌·문서를 뜻해요.',
  합: '두 글자가 서로 끌어당겨 묶이는 관계예요.', 충: '두 글자가 서로 부딪혀 움직이는 관계예요.'
};

export const TOPICS = [
  { key: 'self', title: '나는 어떤 사람' },
  { key: 'year', title: '올해' },
  { key: 'work', title: '일과 직업' },
  { key: 'money', title: '돈' },
  { key: 'people', title: '사람·연애' },
  { key: 'month', title: '이번 달' },
  { key: 'rhythm', title: '건강·리듬' },
  { key: 'decade', title: '내 10년 흐름' }
];
export const PILLAR_TOPICS = ['p-year', 'p-month', 'p-day', 'p-hour'];
/** 무료 플랜은 이 주제의 한 줄 결론과 첫 문단까지만 봐요. */
export const LOCKED_FREE = new Set(['work', 'money', 'people', 'rhythm', 'decade']);
export const BASIS = '때마침 기준: 엔진이 계산한 글자로 정해진 틀에 채운 풀이예요. 과학적 근거는 없어요.';

// ── 계산 묶음 ──────────────────────────────────────────────
function ctxOf(birth, today) {
  const chart = natalChart(birth);
  const dm = chart.dayMaster.stem;
  const P = Object.fromEntries(chart.pillars.map(p => [p.key, p]));
  const S = STEM_TEXT[dm];
  const title = `${BRANCH_SCENE[P.day.branch]} ${S.img}`;
  // 여덟 자리(일간 빼고 일곱)의 십신 묶음 개수. 지지는 본기로 셉니다.
  const counts = Object.fromEntries(GROUPS.map(g => [g, 0]));
  for (const p of chart.pillars) {
    if (p.key !== 'day') counts[groupOf(p.stemGod)]++;
    counts[groupOf(p.branchGod)]++;
  }
  const year = Number(today.slice(0, 4));
  const d = chart.daeun;
  const cur = d ? d.list.findIndex((x, i) => year >= x.startYear && (i === d.list.length - 1 || year < d.list[i + 1].startYear)) : -1;
  // 지금 나이(만)와 인생 시기: 먼 미래보다 지금 와닿는 장면으로 말하려고 써요.
  const by = Number(birth.date.slice(0, 4));
  const age = Math.max(0, year - by - (today.slice(5) < birth.date.slice(5) ? 1 : 0));
  const st = lifeStageOf(age);
  // '지금 나는'(고르기만): 하는 일·분야·관심사
  const now = birth.now && !nowEmpty(birth.now) ? cleanNow(birth.now) : null;
  return { chart, dm, P, S, title, counts, d, cur, today, birth, by, age, st, L: LIFE_STAGE[st], now, W: now?.work ? WORK_LINE[now.work] : null };
}
/** 이 주제에 걸린 관심사 문장(그 사람의 기운 묶음 힘을 넣어서) */
const interestLines = (c, topic, g) => (c.now?.interests ?? []).filter(k => INTEREST[k].topic === topic).map(k => INTEREST_LINE[k].topic.replace('{P}', GROUP_POWER[g]));
const fieldLine = (c, g) => (c.now?.field && c.now.field !== 'etc' ? `${FIELD[c.now.field].label} 일에서는 이 힘이 ${FIELD_USE[g]}으로 드러나요.` : '');
/** 그해 생일이 지난 뒤의 만 나이 */
const ageIn = (c, y) => y - c.by;
const ageSpan = (c, from, to) => (Number.isFinite(to) ? `${ageIn(c, from)}~${ageIn(c, to)}세` : `${ageIn(c, from)}세부터`);

const fact = (label, value) => `${label}: ${value}`;

const B = (...xs) => xs.filter(Boolean).join(' ');
/** '단단한 쇠처럼 ~' 앞의 비유를 떼요(바로 앞 문장에서 이미 비유를 말했을 때). */
const selfRest = S => S.self.replace(/^.*?처럼,?\s*/, '');
const ELEMENT_MACHIMI = { wood: '오늘은 계획 하나를 덜어 내고 일찍 자 봐요. 내일 더 멀리 뻗을 수 있어요.', fire: '불은 쉬어야 다시 타올라요. 오늘 저녁은 아무 약속 없이 비워 봐요.', earth: '한 시간에 한 번, 자리에서 일어나 기지개 한 번. 그거면 충분해요.', metal: '어깨에 힘 들어간 거 느껴져요? 지금 한 번 크게 내려놔 봐요.', water: '생각이 꼬리를 물면 일단 걸어요. 머리는 걸을 때 정리돼요.' };
const MEETING_DEEP = {
  비겁: '상대를 경쟁자보다 같은 편으로 만들 때 대화가 부드러워져요. 서로 얻을 것을 먼저 꺼내 보세요.',
  식상: '말로 설명하는 힘이 좋아서, 그림이나 예시를 곁들이면 상대가 금방 고개를 끄덕여요. 다만 말이 길어지기 쉬우니 결론을 먼저 말하세요.',
  재성: '조건과 숫자를 정리해 가면 대화의 주도권을 잡기 쉬워요. 원하는 선을 미리 적어 가세요.',
  관성: '준비된 자료와 절차가 있을 때 신뢰를 얻어요. 보고하듯 결론, 근거, 요청 순서로 말하면 잘 통해요.',
  인성: '충분히 듣고 정리한 다음 말할 때 무게가 실려요. 회의 전에 질문 세 개를 적어 가면 좋아요.'
};
const PILLAR_ACTS = {
  year: ['어릴 때 칭찬받던 일 하나를 떠올려 적어 보세요.', '집안에서 물려받은 습관 중 지키고 싶은 것을 하나 고르세요.', '오래된 친구에게 안부를 전해 보세요.'],
  month: ['동료에게 내가 어떤 사람으로 보이는지 물어보세요.', '일할 때 가장 시간이 빨리 가는 일을 적어 보세요.', '이번 달 커리어 목표를 한 줄로 정하세요.'],
  day: ['혼자 있을 때 가장 편한 시간을 일정에 넣어 두세요.', '가까운 사람에게 고마운 점을 하나 말로 전하세요.', '오늘 나를 지치게 한 일을 한 줄로 적어 보세요.'],
  hour: ['5년 뒤 내가 남기고 싶은 결과물을 한 줄로 적어 보세요.', '오늘 할 일 중 나중의 나에게 도움 될 일을 하나 고르세요.', '배운 것을 누군가에게 한 번 나눠 보세요.']
};
const PILLAR_CAUTION = {
  year: '어릴 때 익숙했던 방식이 지금도 늘 맞는 건 아니에요. 오래된 습관이 나를 붙잡을 때는 한 번 의심해 보세요.',
  month: '일터의 모습에 너무 오래 머물면 쉬는 날에도 일하는 얼굴이 돼요. 퇴근 뒤에는 옷을 갈아입듯 마음도 바꿔 입으세요.',
  day: '가장 가까운 사람에게 가장 날 선 모습을 보이기 쉬워요. 집에 들어가기 전 한 번 숨을 고르세요.',
  hour: '나중만 생각하다 오늘을 놓치는 장면을 조심하세요. 나중의 나도 오늘의 내가 만들어요.'
};
const QUARTER = ['봄', '여름', '가을', '겨울'];
/** 기둥이 주로 말하는 나이(연주 어린 시절, 월주 청년, 일주 중년, 시주 후반)와 지금 나이를 견줘요. */
function pillarAgeLine(key, age) {
  const now = `만 ${age}세인 지금`;
  if (key === 'year') return age < 16 ? '지금 바로 이 뿌리가 자라는 때예요.' : `${now}은 이미 지나온 시절의 이야기지만, 그때 생긴 습관이 오늘의 말버릇과 선택에 남아 있어요.`;
  if (key === 'month') return age < 16 ? '곧 사회로 나갈 때 꺼내 입을 옷이에요.' : age <= 30 ? `${now}이 바로 이 옷을 한창 입고 있는 때예요.` : `${now}에는 이미 몸에 익은 일터의 옷이에요. 오래 입은 만큼 아직 잘 맞는지 한 번 점검해 보세요.`;
  if (key === 'day') return age >= 31 && age <= 45 ? `${now}이 이 얼굴이 가장 또렷해지는 때예요.` : '나이와 상관없이 평생 함께하는 얼굴이에요.';
  return age < 35 ? `만 ${age}세인 나에게는 멀리서 준비하는 이야기예요. 다만 오늘의 습관이 그 문을 열어요.` : age <= 45 ? `만 ${age}세인 나에게는 곧 문이 열리는 이야기예요. 40대 중반부터 이 모습이 조금씩 드러나요.` : `만 ${age}세인 나에게는 이미 펼쳐지고 있는 이야기예요. 요즘 내 모습에서 이 장면이 보이는지 살펴보세요.`;
}

function topicSelf(c) {
  const { chart, S, title, P, dm } = c, dp = chart.depth;
  const cg = groupOf(P.day.branchGod);
  const lack = dp.absent.length ? dp.absent : dp.hiddenOnly;
  const D = STEM_DEEP[dm], U = USEFUL_TEXT[dp.useful.element];
  const sections = [
    { h: '나를 닮은 자연', body: B(`${title}${jo(S.img, '이에요', '예요')}.`, selfRest(S), DAY_SCENE[dm][cg], S.good) },
    { h: '태어난 계절이 준 성격', body: B(MONTH_SEASON[P.month.branch], `가장 두터운 기운은 ${dp.thickest.map(e => ELEMENT_PLAIN[e]).join('·')}예요.`, ELEMENT_DEEP[dp.thickest[0]].thick, lack.length ? ELEMENT_DEEP[lack[0]].lack : '') },
    { h: '나를 움직이는 힘', body: B(STRENGTH_TEXT[dp.strength], `내 사주의 균형을 맞춰 주는 기운은 ${ELEMENT_PLAIN[dp.useful.element]}예요. 그래서 ${U.how}${jo(U.how, '을', '를')} 할 때 마음이 한결 가벼워져요.`) },
    { h: '남이 보는 나, 내가 아는 나', body: B(D.seen, CLOSE_TEXT[cg]) }
  ];
  return {
    headline: `${title}, ${S.one}이에요.`,
    preview: S.one,
    opening: D.open,
    sections,
    machimi: D.machimi,
    actions: [`마음이 무거운 날엔, ${U.acts[0].replace(/^./, x => x)}`, `균형이 흐트러졌다 느끼면, ${U.acts[1]}`, `나를 소개할 일이 생기면, '${S.key[0]}'과 '${S.key[1]}'을 한 문장에 넣어 보세요.`],
    caution: D.shadow,
    facts: [fact('일주', `${P.day.hanja}(${P.day.ko})`), fact('일간', `${STEMS_HANJA[c.dm]} ${ELEMENT_PLAIN[chart.dayMaster.element]}`), fact('기운 세기', STRENGTH_PLAIN[dp.strength]), fact('가장 두터운 기운', dp.thickest.map(e => ELEMENT_PLAIN[e]).join('·')), fact('쓰임 기운', ELEMENT_PLAIN[dp.useful.element]), fact('일지 십신', `${P.day.branchGod}(${cg})`)],
    terms: ['일주', '일간', '쓰임 기운']
  };
}

function topicWork(c) {
  const { P, counts, chart, dm } = c;
  const mg = groupOf(P.month.stemGod);
  const stage = chart.relations?.stages.month;
  const missing = GROUPS.filter(g => g !== '비겁' && counts[g] === 0);
  const top = GROUPS.filter(g => g !== '비겁').reduce((a, b) => (counts[b] > counts[a] ? b : a), '식상');
  const sections = [
    { h: '일할 때 내 무기', body: B(WORK_TEXT[mg], GROUP_DEEP[mg].work, fieldLine(c, mg)) },
    { h: '잘 맞는 자리와 역할', body: B(STEM_DEEP[dm].work, c.W?.work ?? c.L.work, ...interestLines(c, 'work', mg), top !== mg ? `사주 전체로 보면 ${GROUP_PLAIN[top]}도 많아서, ${WORK_TEXT[top].split('.')[0]}.` : '', POS_TEXT.month[mg], stage ? `일터의 자리에는 '${stage.plain}'의 힘이 있어요.` : '') },
    { h: '미팅하고 협상하는 방식', body: B(`미팅은 ${MEETING_STYLE[mg]} 자리에서 내 장점이 가장 잘 보여요.`, MEETING_DEEP[mg]) },
    { h: '지치는 일과 피하는 법', body: B(GROUP_DEEP[mg].tired, missing.length ? missing.slice(0, 2).map(g => MISSING_WORK[g]).join(' ') : '') }
  ];
  return {
    headline: `${MEETING_STYLE[mg]}에서 빛나는 사람이에요.`,
    preview: WORK_TEXT[mg].split('.')[0],
    opening: `일할 때의 나를 떠올려 보세요. ${MEETING_STYLE[mg]} 자리에서 유독 말이 잘 나오고 시간이 빨리 가지 않나요? 그 자리가 바로 이 사주가 말하는 일터의 나예요. 무엇을 할 때 힘이 나고 무엇을 할 때 지치는지 알면, 같은 일도 훨씬 덜 힘들게 할 수 있어요.`,
    sections,
    machimi: MACHIMI.work[mg],
    actions: [...SITUATIONS.work[mg].slice(0, 2), c.W?.act ?? c.L.workAct],
    caution: CAUTION.work[mg],
    facts: [fact('월주', `${P.month.hanja} ${P.month.stemGod}(${mg})`), ...(stage ? [fact('월지 12운성', `${stage.stage}(${stage.plain})`)] : []), fact('십신 개수', GROUPS.map(g => `${g} ${counts[g]}`).join(', '))],
    terms: ['비겁', '식상', '재성', '관성', '인성', '12운성']
  };
}

function topicMoney(c) {
  const { counts, chart, d, cur } = c, dp = chart.depth, n = counts.재성;
  const top = GROUPS.filter(g => g !== '비겁').reduce((a, b) => (counts[b] > counts[a] ? b : a), '재성');
  const base = n === 0 ? '돈 자체를 쫓기보다 하는 일의 의미를 따라가는 편이에요. 그래서 돈 관리는 마음보다 규칙으로 정해 두는 게 좋아요.'
    : n <= 2 ? '돈을 다루는 감각이 적당히 있어요. 들어오는 길을 하나씩 늘려 가면 차곡차곡 쌓이는 편이에요.'
      : '돈과 기회가 눈에 잘 보이는 사주예요. 벌 기회가 많은 만큼 나가는 돈도 커지기 쉬워요.';
  const how = { strong: '힘이 있어 큰돈을 다룰 수 있는 편이에요. 직접 판을 벌이는 쪽이 맞아요.', weak: '돈을 쫓을수록 지치기 쉬워요. 믿을 사람과 나눠 맡거나 고정 수입을 먼저 다지세요.', balanced: '벌고 지키는 균형이 맞는 편이에요. 계약 조건을 꼼꼼히 보는 습관이 차이를 만들어요.' }[dp.strength];
  const year = Number(c.today.slice(0, 4));
  // 이미 지난 시기와 너무 먼 시기(85세 넘어)는 빼고, 지금부터 가까운 순서로 말해요.
  const wealth = d ? d.list.map((x, i) => ({ ...x, end: d.list[i + 1]?.startYear - 1 })).filter(x => groupOf(x.tenGod) === '재성' && !(x.end < year) && x.startYear - year <= 25) : [];
  const now = d && cur >= 0 ? d.list[cur] : null;
  const timing = wealth.length
    ? `지금부터 돈과 성과가 커지는 시기는 ${wealth.slice(0, 2).map(x => (x.startYear <= year ? (Number.isFinite(x.end) ? `바로 지금(${ageIn(c, x.end)}세까지)` : '바로 지금') : `${ageSpan(c, x.startYear, x.end)}(${x.startYear}년부터)`)).join(', ')}이에요. 이때 벌인 일은 계약과 숫자로 묶어 두세요. 그 밖의 시기에는 크게 벌이기보다 쌓아 둔 것을 지키는 쪽이 맞아요.`
    : d ? '앞으로의 10년 흐름 중에 돈의 기운이 따로 크게 들어오는 시기는 보이지 않아요. 대신 꾸준한 수입을 오래 쌓는 방식이 이 사주에 잘 맞아요.' : '성별을 넣으면 10년 흐름 중 돈이 커지는 시기를 볼 수 있어요. 지금은 타고난 돈 습관부터 살펴봐요.';
  const sections = [
    { h: '돈을 대하는 모습', body: B(base, how, c.W?.money ?? c.L.money) },
    { h: '돈이 들어오는 길', body: B(GROUP_DEEP[top].moneyIn, ...interestLines(c, 'money', top), `내 사주에 필요한 기운으로 보면 ${USEFUL_TEXT[dp.useful.element].how}${jo(USEFUL_TEXT[dp.useful.element].how, '이', '가')} 수입의 길을 넓혀 줘요.`) },
    { h: '돈이 새는 습관', body: GROUP_DEEP[top].moneyOut },
    { h: '돈이 커지는 시기', body: B(timing, now ? `지금 10년은 '${SPAN_WORD[groupOf(now.tenGod)]}' 시기예요.` : '') }
  ];
  return {
    headline: n >= 3 ? '기회가 잘 보이는 만큼 지키는 힘이 중요해요.' : n === 0 ? '의미를 따라가면 돈이 따라오는 편이에요.' : '들어오는 길을 하나씩 늘리면 쌓이는 편이에요.',
    preview: base.split('.')[0],
    opening: c.st === 0 ? '용돈이 들어온 날, 어떤 마음이 드나요? 사고 싶던 것부터 떠오르나요, 아니면 일단 모아 두고 싶나요? 돈을 대하는 마음은 사람마다 다르고, 사주는 그 습관이 어디서 오는지 보여 줘요. 지금 생긴 돈 습관은 어른이 되어서도 오래 남아요.'
      : c.st === 5 ? '한 달 생활비를 꾸릴 때 어떤 마음이 드나요? 넉넉함, 걱정, 아니면 자식과 손주 생각부터 드나요? 돈을 대하는 마음은 사람마다 다르고, 사주는 그 습관이 어디서 오는지 보여 줘요. 버는 길과 새는 길을 알면 같은 돈으로도 훨씬 편하게 지낼 수 있어요.'
      : '월급날 통장을 열어 볼 때 어떤 마음이 드나요? 안도감, 아쉬움, 아니면 벌써 나갈 곳부터 떠오르나요? 돈을 대하는 마음은 사람마다 다르고, 사주는 그 습관이 어디서 오는지 보여 줘요. 버는 길과 새는 길을 알면 같은 수입으로도 훨씬 여유롭게 지낼 수 있어요.',
    sections,
    machimi: MACHIMI.money[top],
    actions: SITUATIONS.money[top],
    caution: CAUTION.money[top],
    facts: [fact('재성 개수', n), fact('기운 세기', STRENGTH_PLAIN[dp.strength]), ...(wealth.length ? [fact('재성 대운', wealth.map(x => `${x.hanja} ${x.startYear}`).join(', '))] : [])],
    terms: ['재성', '대운']
  };
}

function topicPeople(c) {
  const { P, counts, chart, dm } = c;
  const cg = groupOf(P.day.branchGod);
  const gs = chart.relations?.gilsin ?? [];
  const dayRel = (chart.relations?.relations ?? []).filter(r => r.where?.includes('day'));
  const care = dayRel.find(r => r.tone === 'care');
  const peers = counts.비겁 >= 3 ? '주변에 비슷한 사람이 많아 함께 어울리는 걸 좋아하지만, 경쟁심도 같이 커져요.' : counts.비겁 === 0 ? '혼자서도 잘 지내는 편이라, 먼저 연락하는 습관이 관계를 넓혀 줘요.' : '사람 사이에서 적당한 거리를 아는 편이에요.';
  const sections = [
    { h: '끌리는 사람', body: B(GROUP_DEEP[cg].attract, CLOSE_TEXT[cg]) },
    { h: '가까워지는 방식', body: B(STEM_DEEP[dm].people, peers, ...interestLines(c, 'people', cg)) },
    { h: '부딪히는 지점', body: B(GROUP_DEEP[cg].clash, care ? '가까운 자리에 부딪히는 기운도 있어요. 감정이 클 때는 하루 두고 말하는 게 좋아요.' : '') },
    { h: '사람 복과 오래 가는 인연', body: gs.length ? B(...gs.slice(0, 2).map(g => GILSIN_TEXT[g.id]), '이런 표시는 사람 사이에서 기회가 생기기 쉽다는 뜻이에요. 받은 도움은 꼭 다시 돌려주세요.') : '사주에 사람을 끄는 특별한 표시는 따로 없어요. 대신 한번 맺은 인연을 오래 지키는 쪽이 이 사주의 힘이에요. 1년에 한 번씩 고마운 사람에게 안부를 전해 보세요.' }
  ];
  return {
    headline: CLOSE_TEXT[cg].split('.')[0] + '.',
    preview: CLOSE_TEXT[cg].split('.')[0],
    opening: '일할 때의 나와 가까운 사람 앞의 나는 조금 달라요. 회사에서는 똑 부러지던 사람이 집에서는 말이 줄어들기도 하고, 반대로 낯가리던 사람이 친한 사이에선 누구보다 수다스러워지기도 하죠. 사주의 가장 가까운 자리는 그 \'사람 앞의 나\'를 보여 줘요.',
    sections,
    machimi: MACHIMI.people[cg],
    actions: SITUATIONS.people[cg],
    caution: CAUTION.people[cg],
    facts: [fact('일지', `${P.day.hanja[1]} ${P.day.branchGod}(${cg})`), fact('비겁 개수', counts.비겁), ...(gs.length ? [fact('길신', gs.map(g => g.name).join(', '))] : []), ...(dayRel.length ? [fact('일지 관계', dayRel.map(r => r.name).join(', '))] : [])],
    terms: ['비겁', '합', '충']
  };
}

function topicRhythm(c) {
  const { chart, P } = c, dp = chart.depth;
  const t = dp.thickest[0], E = ELEMENT_DEEP[t], U = USEFUL_TEXT[dp.useful.element];
  const sections = [
    { h: '내 몸의 계절', body: B(SEASON_TEXT[P.month.branch], `가장 두터운 기운은 ${ELEMENT_PLAIN[t]}예요.`, E.thick) },
    { h: '힘이 차는 시간대', body: B(E.peakLine, `반대로 힘이 떨어지는 시간에는 회의나 결정 대신 정리처럼 가벼운 일을 두면 하루가 덜 지쳐요.`) },
    { h: '쉽게 지치는 신호', body: B(E.signal, RHYTHM_TEXT[t]) },
    { h: '하루 루틴 처방', body: B(RECOVER[dp.strength], ...interestLines(c, 'rhythm', groupOf(P.day.branchGod)), `마음을 회복하는 데는 ${U.how}${jo(U.how, '이', '가')} 도움이 돼요.`, U.acts[1]) }
  ];
  return {
    headline: `${ELEMENT_PLAIN[t]} 기운이 두터워 ${RHYTHM_TEXT[t].split('.')[0]}.`,
    preview: RHYTHM_TEXT[t].split('.')[0],
    opening: `몸은 생각보다 정직해요. 무리한 주에는 꼭 어딘가 신호를 보내죠. 사주로 보면 사람마다 힘이 차는 시간과 쉽게 지치는 패턴이 달라요. 내 리듬을 알면 같은 하루도 덜 지치게 쓸 수 있어요. 이 풀이는 생활 리듬을 위한 참고이고, 몸이 걱정될 땐 전문가와 상담하는 게 먼저예요.`,
    sections,
    machimi: ELEMENT_MACHIMI[t],
    actions: [`${E.peak}에, 하루 중 가장 중요한 일 하나를 두세요.`, `${E.signal.split('면')[0]}면, ${RHYTHM_TEXT[t].split('. ')[1] ?? '잠깐 쉬어 가세요.'}`, '건강이 걱정되면, 전문가와 상담하세요.'],
    caution: `지쳤다는 신호를 '조금만 더'로 넘기는 장면을 피해 가요. ${E.signal}`,
    facts: [fact('태어난 달', `${P.month.hanja[1]}월`), fact('가장 두터운 기운', ELEMENT_PLAIN[t]), fact('쓰임 기운', ELEMENT_PLAIN[dp.useful.element])],
    terms: ['쓰임 기운']
  };
}

function topicYear(c) {
  const { birth, d, chart, today, S } = c;
  const year = fortuneYearFor(today);
  const f = yearlyFortune(birth, year);
  const idx = d ? d.list.findIndex(x => x.startYear === year) : -1;
  const turn = idx > 0 ? { from: d.list[idx - 1], to: d.list[idx], date: `${year}-${d.start.date.slice(5)}` } : null;
  const usefulIn = ELEMENTS[STEM_ELEMENT['甲乙丙丁戊己庚辛壬癸'.indexOf(f.hanja[0])]] === chart.depth.useful.element;
  const span = m => `${md(m.start)}~${md(m.end)}`;
  const good = mergeSpans(f.months.filter(m => m.meetingFit)), caution = mergeSpans(f.months.filter(m => m.caution));
  // 계절마다 많이 나오는 달 낱말(봄=2~4월 …)
  const seasons = [0, 1, 2, 3].map(q => { const ws = f.months.slice(q * 3, q * 3 + 3).map(m => m.word); return ws.length ? `${QUARTER[q]}은 ${ws.sort((a, b) => ws.filter(x => x === b).length - ws.filter(x => x === a).length)[0]}` : null; }).filter(Boolean);
  const sections = [
    { h: '올해는 어떤 해인가', body: B(`${S.img}에게 ${year}년은 ${SHORT[f.group]}에 무게가 실리는 해예요.`, f.theme, c.W?.year ?? c.L.year, ...(c.now?.interests ?? []).slice(0, 2).map(k => INTEREST_LINE[k][INTEREST[k].fit.includes(f.group) ? 'go' : 'wait']), f.relationLine ?? '', usefulIn ? '게다가 올해는 내 사주에 필요한 기운이 들어오는 해예요.' : '') },
    { h: '일과 돈', body: B(f.areas.find(a => a.key === 'work').line, f.areas.find(a => a.key === 'money').line, turn ? `${md(turn.date)}에는 10년 흐름도 바뀌어요. 그때부터 10년은 '${SPAN_WORD[groupOf(turn.to.tenGod)]}' 시기예요. ${turnLine(turn.from.tenGod, turn.to.tenGod)}` : '') },
    { h: '사람과 컨디션', body: B(f.areas.find(a => a.key === 'people').line, f.areas.find(a => a.key === 'rhythm').line, `바쁜 한 해일수록 내 몸의 신호를 먼저 챙기세요. ${ELEMENT_DEEP[chart.depth.thickest[0]].signal}`) },
    { h: '열두 달 지도', body: B(seasons.length ? `큰 흐름으로 보면 ${seasons.join(', ')}의 계절이에요.` : '', good.length ? `미팅과 제안에 힘이 실리는 때는 ${good.map(span).join(', ')}이에요.` : '미팅에 특히 힘이 실리는 달은 따로 없어요. 고르게 나눠 잡으세요.', caution.length ? `${caution.map(span).join(', ')}에는 약속이 바뀌기 쉬우니 큰 결정은 한 번 더 확인하세요.` : '', '힘이 실리는 달에는 미뤄 둔 제안과 발표를, 그렇지 않은 달에는 정리와 점검을 두면 한 해의 리듬이 맞아요.') }
  ];
  return {
    headline: `${SPAN_WORD[f.group]} 해${turn ? ', 10년 흐름도 바뀌어요' : '예요'}.`,
    preview: f.theme.split('.')[0],
    year,
    turn: !!turn,
    opening: GROUP_DEEP[f.group].yearScene,
    sections,
    machimi: YEAR_EXTRA.machimi[f.group],
    actions: [YEAR_ACT[f.group], ...(good[0] ? [`${md(good[0].start)}~${md(good[0].end)}에 중요한 미팅을 몰아 보세요.`] : []), ...(caution[0] ? [`${md(caution[0].start)}~${md(caution[0].end)}에는 계약 전 한 번 더 확인하세요.`] : ['분기마다 올해 목표를 한 번씩 돌아보세요.'])].slice(0, 3),
    caution: YEAR_EXTRA.caution[f.group],
    months: f.months.map(m => ({ start: m.start, end: m.end, word: m.word, good: m.meetingFit, caution: m.caution })),
    facts: [fact('세운', `${year} ${f.hanja}(${f.pillar}) ${f.god}(${f.group})`), ...(f.relation ? [fact('세운 지지와 내 지지', f.relation === 'hap' ? '합' : '충')] : []), ...(turn ? [fact('대운 전환', `${turn.from.hanja}→${turn.to.hanja} ${turn.date}`)] : []), ...(usefulIn ? [fact('쓰임 기운', '세운 천간과 같음')] : [])],
    terms: ['세운', '대운', '합', '충']
  };
}

function topicMonth(c) {
  const f = flowLayers(c.birth, c.today);
  const m = f.layers.find(l => l.key === 'month'), y = f.layers.find(l => l.key === 'year');
  const g = m.group;
  const sections = [
    { h: '이달의 날씨', body: B(`${md(m.from)}부터 ${md(m.to)}까지는 ${MONTH_LINE[g]}`, c.L.month, m.relation === 'chung' ? '내 태어난 날과 부딪히는 달이라 약속과 일정이 바뀌기 쉬워요. 여유를 넉넉히 두세요.' : m.relation === 'hap' ? '내 태어난 날과 잘 맞물리는 달이라 사람 일이 순조로운 편이에요.' : '') },
    { h: '일에서 힘 받을 것', body: B(GROUP_DEEP[g].work.split('. ').slice(0, 2).join('. ').replace(/\.?$/, '.'), `이번 달엔 이 힘을 쓸 일을 하나 골라 먼저 해 보세요.`, GROUP_DEEP[g].tired) },
    { h: '이달의 만남', body: B(GROUP_DEEP[g].attract.replace('끌려요', '마음이 가기 쉬워요'), GROUP_DEEP[g].clash) },
    { h: '올해 흐름 속에서', body: y.group === g ? `올해 흐름과 같은 방향이라 힘이 겹쳐요. ${SHORT[g]}에 집중하면 성과가 커지기 쉬워요.` : `올해는 ${SHORT[y.group]}의 해인데, 이번 달은 ${SHORT[g]}이 더해져요. 큰 줄기는 지키고 이번 달 일을 그 위에 얹어 보세요.` + ` ${md(m.to)} 무렵에는 한 달을 돌아보고, 잘된 일 하나와 아쉬운 일 하나를 적어 다음 달로 넘겨 보세요.` }
  ];
  return {
    headline: `이번 달은 ${m.word}${jo(m.word, '이에요', '예요')}.`,
    preview: m.word,
    opening: B(`${md(m.from)}, 절기가 바뀌며 새 달이 시작됐어요.`, GROUP_DEEP[g].monthScene),
    sections,
    machimi: MACHIMI.month[g],
    actions: SITUATIONS.month[g],
    caution: CAUTION.month[g],
    from: m.from, to: m.to,
    facts: [fact('월운', `${m.hanja}(${m.pillar}) ${m.god}(${g})`), fact('세운', `${y.hanja} ${y.god}(${y.group})`), ...(m.relation ? [fact('월지와 내 일지', m.relation === 'hap' ? '합' : '충')] : [])],
    terms: ['세운', '합', '충']
  };
}

function topicDecade(c) {
  const { d, cur, today } = c;
  if (!d || cur < 0) {
    return { headline: '성별을 넣으면 10년 흐름을 볼 수 있어요.', preview: '성별을 넣으면 보여요', opening: '', sections: [{ h: '10년 흐름이란', body: '대운은 10년마다 바뀌는 큰 흐름이에요. 방향을 정하려면 성별이 필요해요. 내 정보에서 넣을 수 있어요.' }], machimi: '', actions: [], caution: '', facts: [], terms: ['대운'], needsGender: true };
  }
  const x = d.list[cur], next = d.list[cur + 1], prev = d.list[cur - 1];
  const g = groupOf(x.tenGod);
  const year = Number(today.slice(0, 4));
  const sections = [
    { h: '지금 10년', body: B(`${x.startYear}년부터 ${next ? `${next.startYear - 1}년까지` : '앞으로'}, 나이로는 ${ageSpan(c, x.startYear, next ? next.startYear - 1 : NaN)}가 '${SPAN_WORD[g]}' 시기예요.`, c.L.decade, GROUP_DEEP[g].decadeScene) },
    { h: '지나온 10년', body: prev ? B(`그 전 ${prev.startYear}~${x.startYear - 1}년, ${ageSpan(c, prev.startYear, x.startYear - 1)}는 '${SPAN_WORD[groupOf(prev.tenGod)]}' 시기였어요.`, '그때 쌓은 것이 지금 10년의 바탕이에요. 그 시절 배운 것 하나를 떠올려 보세요.') : '지금이 이야기의 첫 흐름이에요. 이 시기에 몸에 밴 습관이 다음 10년의 바탕이 돼요.' },
    { h: '다음 10년의 문', body: next ? B(`${next.startYear}년, 만 ${ageIn(c, next.startYear)}세${next.startYear - year <= 1 ? '(곧)' : `(${next.startYear - year}년 뒤)`}에 10년 흐름이 바뀌어요. 그때부터는 '${SPAN_WORD[groupOf(next.tenGod)]}' 시기예요.`, turnLine(x.tenGod, next.tenGod)) : '앞으로도 지금의 흐름이 길게 이어져요. 서두르지 않고 지금의 결을 깊게 다져 가면 돼요.' },
    { h: '전환기를 건너는 법', body: next ? B('흐름이 바뀌기 전 1~2년은 정리의 시간이에요. 지금 시기에 벌인 일을 마무리하고, 다음 시기에 쓸 힘을 미리 준비해 두세요.', `특히 '${SHORT[groupOf(next.tenGod)]}' 쪽의 준비를 조금씩 시작하면 전환이 부드러워져요.`) : '큰 전환이 없을 때일수록 해마다 한 번 방향을 점검해 보세요. 작은 조정이 쌓여 큰 차이를 만들어요.' }
  ];
  return {
    headline: `지금은 ${SPAN_WORD[g]} 10년이에요.`,
    preview: `${SPAN_WORD[g]} 시기`,
    opening: `인생을 한 권의 책이라고 하면, 10년마다 바뀌는 큰 흐름은 책의 장과 같아요. 지금 만 ${c.age}세인 나는 ${c.L.name}, ${DECADE_STAGE[[0, 1, 2, 3, 5, 6][c.st]]}에 있어요. 장이 바뀌면 같은 사람도 전혀 다른 이야기를 쓰게 되죠. 지금 장의 분위기와 다음 장의 문을 미리 알아 두면, 넘어가는 길이 훨씬 덜 흔들려요.`,
    sections,
    machimi: MACHIMI.decade[g],
    actions: [...SITUATIONS.decade[g].slice(0, 2), next ? `${next.startYear}년 전환 전에, 지금 하는 일의 마무리 계획을 세워 보세요.` : SITUATIONS.decade[g][2]],
    caution: CAUTION.decade[g],
    // 지난 10년·지금·다음 두 칸만 먼저 보이고(near), 나머지는 접어 둬요.
    list: d.list.map((y, i) => ({ hanja: y.hanja, ko: y.ko, startYear: y.startYear, age: ageIn(c, y.startYear), word: SPAN_WORD[groupOf(y.tenGod)], now: i === cur, near: i >= cur - 1 && i <= cur + 2 })),
    facts: [fact('지금 대운', `${x.hanja}(${x.ko}) ${x.startYear} ${x.tenGod}(${g})`), ...(next ? [fact('다음 대운', `${next.hanja} ${next.startYear} ${next.tenGod}`)] : []), ...(d.approximate ? [fact('주의', '시각을 몰라 정오 기준 근사')] : [])],
    terms: ['대운']
  };
}

function topicPillar(c, key) {
  const p = c.P[key];
  if (!p) return { headline: '태어난 시각을 넣으면 볼 수 있어요.', preview: '시각을 넣으면 보여요', opening: '', sections: [{ h: PILLAR_NAME[key], body: PILLAR_ABOUT[key] }], machimi: '', actions: [], caution: '', facts: [], terms: [], needsTime: true };
  const stage = c.chart.relations?.stages[key];
  const bg = groupOf(p.branchGod);
  const hidden = p.hidden.map(h => `${h.ko}(${SHORT[groupOf(h.god)]})`).join('·');
  const PD = PILLAR_DEEP[key];
  let sections;
  if (key === 'day') {
    sections = [
      { h: '이 자리가 말해 주는 것', body: B(PILLAR_ABOUT.day, pillarAgeLine('day', c.age), PD.use) },
      { h: `${p.hanja[0]}: 혼자 있을 때의 나`, body: B(`${c.title}${jo(c.S.img, '이에요', '예요')}.`, selfRest(c.S), DAY_SCENE[c.dm][bg], STEM_DEEP[c.dm].seen) },
      { h: `${p.hanja[1]}: 가까운 사람 앞의 나`, body: B(CLOSE_TEXT[bg], STEM_DEEP[c.dm].people, stage ? `이 자리의 힘은 '${stage.plain}'이에요.` : '') }
    ];
  } else {
    const sg = groupOf(p.stemGod);
    sections = [
      { h: '이 자리가 말해 주는 것', body: B(PILLAR_ABOUT[key], pillarAgeLine(key, c.age), PD.use) },
      { h: `${p.hanja[0]}: ${GROUP_PLAIN[sg]}`, body: B(POS_TEXT[key][sg], PD.habit[sg], GROUP_DEEP[sg].work.split('. ')[0] + '.') },
      { h: `${p.hanja[1]}: ${GROUP_PLAIN[bg]}`, body: B(bg === sg ? '아래 글자도 같은 기운이라 이 성향이 더 짙어요.' : POS_TEXT[key][bg], bg === sg ? GROUP_DEEP[bg].work.split('. ')[0] + '.' : '', stage ? `이 자리의 힘은 '${stage.plain}'이에요.` : '') }
    ];
  }
  sections.push({ h: '속에 숨은 기운', body: `아래 글자 속에는 ${hidden} 기운이 숨어 있어요. 겉으로 잘 보이지 않지만, 그 기운이 들어오는 해나 달이 오면 드러나기 시작해요. 평소에는 잘 쓰지 않던 면이 어느 날 갑자기 나와도 놀라지 마세요. 원래 내 안에 있던 힘이에요.` });
  return {
    headline: key === 'day' ? `${c.title}, ${c.S.one}이에요.` : POS_TEXT[key][groupOf(p.stemGod)],
    preview: p.hanja,
    opening: PD.scene,
    sections,
    machimi: PD.machimi,
    actions: PILLAR_ACTS[key],
    caution: PILLAR_CAUTION[key],
    pillar: { key, hanja: p.hanja, ko: p.ko, stemGod: p.stemGod, branchGod: p.branchGod, stage: stage?.stage ?? null, hidden: p.hidden.map(h => h.hanja).join('') },
    facts: [fact('기둥', `${p.hanja}(${p.ko})`), fact('천간 십신', p.stemGod), fact('지지 십신', p.branchGod), ...(stage ? [fact('12운성', `${stage.stage}(${stage.plain})`)] : []), fact('지장간', p.hidden.map(h => `${h.hanja}${h.god}`).join(' '))],
    terms: ['지장간', '12운성', ...(key === 'day' ? ['일주', '일간'] : [])]
  };
}

const BUILDERS = { self: topicSelf, work: topicWork, money: topicMoney, people: topicPeople, rhythm: topicRhythm, year: topicYear, month: topicMonth, decade: topicDecade };
const TITLE = Object.fromEntries(TOPICS.map(t => [t.key, t.title]));

/**
 * 한 주제의 뼈대. 문장은 모두 템플릿에서 나와요.
 * @param {object} birth 프로필(date, time, gender ...)
 * @param {string} key TOPICS 또는 'p-year' 같은 기둥
 * @param {string} today 'YYYY-MM-DD'(한국)
 */
export function reportTopic(birth, key, today, c = ctxOf(birth, today)) {
  const pillar = /^p-(year|month|day|hour)$/.exec(key)?.[1];
  const build = pillar ? cc => topicPillar(cc, pillar) : BUILDERS[key];
  if (!build) return null;
  const t = build(c);
  // 모든 주제의 근거 맨 앞에 지금 나이를 둬요(AI가 예시 장면을 그 나이 생활에 맞추게).
  t.facts = [fact('지금 나이', `만 ${c.age}세(${c.L.name})`), ...(c.now ? [fact('지금 나는', nowTag(c.now))] : []), ...t.facts];
  return { key, title: pillar ? PILLAR_NAME[pillar] : TITLE[key], ...t, terms: [...new Set(t.terms)].map(w => ({ word: w, mean: GLOSSARY[w] })).filter(x => x.mean), basis: BASIS };
}

/** 첫 화면: 소개, 지금 읽어 볼 이야기, 주제 카드, 네 기둥 */
export function reportOverview(birth, today) {
  const c = ctxOf(birth, today);
  // 관심사와 이어진 주제는 앞으로(나는 어떤 사람은 늘 맨 앞), '관심' 표시
  const mine = new Set((c.now?.interests ?? []).map(k => INTEREST[k].topic));
  const order = [...TOPICS].sort((a, b) => (a.key === 'self' ? -1 : b.key === 'self' ? 1 : (mine.has(b.key) ? 1 : 0) - (mine.has(a.key) ? 1 : 0)));
  const topics = order.map(t => { const r = reportTopic(birth, t.key, today, c); return { key: t.key, title: t.key === 'year' ? `${r.year} 올해` : t.title, preview: r.preview, mine: mine.has(t.key) }; });
  const yearT = reportTopic(birth, 'year', today, c);
  const turnSoon = yearT.turn;
  const now = turnSoon ? { topic: 'year', line: `${yearT.year}년, 10년 흐름이 바뀌는 해예요. 미리 읽어 보세요.` }
    : Number(today.slice(5, 7)) === 12 ? { topic: 'year', line: `${yearT.year}년 이야기가 나왔어요. ${yearT.headline}` }
      : { topic: 'month', line: `이번 달 이야기: ${reportTopic(birth, 'month', today, c).headline}` };
  return {
    hero: { title: c.title, one: c.S.one, keywords: c.S.key, element: c.chart.dayMaster.element, hanja: c.P.day.hanja },
    now,
    topics,
    pillars: ['year', 'month', 'day', 'hour'].map(k => c.P[k] ? { key: `p-${k}`, name: PILLAR_NAME[k], hanja: c.P[k].hanja, ko: c.P[k].ko } : { key: `p-${k}`, name: PILLAR_NAME[k], hanja: null, ko: null }),
    age: c.age, life: c.L.name,
    me: c.now,
    basis: BASIS
  };
}

/** 무료 플랜 보기: 잠긴 주제는 한 줄 결론과 첫 문단까지 */
export function freeView(topic) {
  if (!LOCKED_FREE.has(topic.key)) return { ...topic, locked: false };
  return { ...topic, sections: topic.sections.slice(0, 1), actions: [], machimi: '', caution: '', locked: true, hiddenSections: topic.sections.slice(1).map(s => s.h) };
}

export const _test = { ctxOf, groupOf, STEMS_HANJA, BRANCH_HANJA };
