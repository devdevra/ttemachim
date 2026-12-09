// 사주 리포트 하네스: 주제별 이야기의 뼈대(템플릿)와 기본 문장을 알고리즘으로 만듭니다.
// 계산은 엔진(chart·depth·relations·flow·fortune)이 하고, 여기서는 그 값을 정해진 틀에 채웁니다.
// AI는 이 뼈대를 받아 문장만 다듬어요(report-polish.js). AI가 없거나 무료 플랜이면 이 문장을 그대로 보여 줍니다.
// 기획: "때마침 사주 결과 화면 고도화 기획 (주제별·스토리)" 2026-12-09.
import { natalChart, tenGod, TEN_GODS, STEM_ELEMENT, ELEMENTS } from '../engine/chart.js';
import { ELEMENT_PLAIN } from '../engine/depth.js';
import { flowLayers, SPAN_WORD, SHORT } from './flow.js';
import { yearlyFortune, fortuneYearFor } from './fortune.js';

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
const THICK_TEXT = { wood: '하고 싶은 일이 많고 계속 뻗어 나가려 해요.', fire: '열정이 넘치고 표현이 빨라요.', earth: '신중하고 버티는 힘이 커요.', metal: '판단이 분명하고 기준이 단단해요.', water: '생각이 깊고 정보를 많이 모아요.' };
const LACK_TEXT = { wood: '새로 시작하는 힘', fire: '드러내고 알리는 힘', earth: '중심을 잡고 버티는 힘', metal: '끊고 정리하는 힘', water: '쉬며 돌아보는 힘' };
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
const MISSING_ACT = { 비겁: '같이 할 사람을 한 명 정해 보세요.', 식상: '초안을 일찍 공유해 보세요.', 재성: '조건을 숫자로 정리해 두세요.', 관성: '스스로 마감을 정해 달력에 적으세요.', 인성: '한 주를 돌아보는 시간을 일정에 넣으세요.' };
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
  return { chart, dm, P, S, title, counts, d, cur, today, birth };
}

const fact = (label, value) => `${label}: ${value}`;

function topicSelf(c) {
  const { chart, S, title, P } = c, dp = chart.depth;
  const closeGroup = groupOf(P.day.branchGod);
  const lack = dp.absent.length ? dp.absent : dp.hiddenOnly;
  const sections = [
    { h: '타고난 모습', body: `${title}${jo(S.img, '이에요', '예요')}. ${S.self} ${S.good}` },
    { h: '기운의 균형', body: `${STRENGTH_TEXT[dp.strength]} 가장 두터운 기운은 ${dp.thickest.map(e => ELEMENT_PLAIN[e]).join('·')}라서 ${THICK_TEXT[dp.thickest[0]]}${lack.length ? ` 반대로 ${lack.map(e => LACK_TEXT[e]).join('과 ')}은 겉으로 잘 드러나지 않아요.` : ''}` },
    { h: '가까운 사람과', body: CLOSE_TEXT[closeGroup] },
    { h: '조심할 점', body: `${S.care} 그럴 땐 ${USEFUL_TEXT[dp.useful.element].how}${jo(USEFUL_TEXT[dp.useful.element].how, '이', '가')} 균형을 잡아 줘요.` }
  ];
  return {
    headline: `${title}, ${S.one}이에요.`,
    preview: S.one,
    sections,
    actions: [...USEFUL_TEXT[dp.useful.element].acts, `나를 소개할 때 '${S.key[0]}'과 '${S.key[1]}'을 한 문장에 넣어 보세요.`],
    facts: [fact('일주', `${P.day.hanja}(${P.day.ko})`), fact('일간', `${STEMS_HANJA[c.dm]} ${ELEMENT_PLAIN[chart.dayMaster.element]}`), fact('기운 세기', STRENGTH_PLAIN[dp.strength]), fact('가장 두터운 기운', dp.thickest.map(e => ELEMENT_PLAIN[e]).join('·')), fact('쓰임 기운', ELEMENT_PLAIN[dp.useful.element]), fact('일지 십신', `${P.day.branchGod}(${closeGroup})`)],
    terms: ['일주', '일간', '쓰임 기운']
  };
}

function topicWork(c) {
  const { P, counts, chart } = c;
  const mg = groupOf(P.month.stemGod);
  const stage = chart.relations?.stages.month;
  const missing = GROUPS.filter(g => g !== '비겁' && counts[g] === 0);
  const top = GROUPS.filter(g => g !== '비겁').reduce((a, b) => (counts[b] > counts[a] ? b : a), '식상');
  const sections = [
    { h: '잘 맞는 일', body: `${WORK_TEXT[mg]}${top !== mg ? ` 사주 전체로 보면 ${GROUP_PLAIN[top]}도 많아서 ${WORK_TEXT[top].split('.')[0]}.` : ''}` },
    { h: '일하는 방식', body: `${POS_TEXT.month[mg]}${stage ? ` 일터의 자리에는 '${stage.plain}'이 있어요.` : ''} 미팅은 ${MEETING_STYLE[mg]} 자리에서 내 장점이 가장 잘 보여요.` },
    ...(missing.length ? [{ h: '채우면 좋은 점', body: missing.slice(0, 2).map(g => MISSING_WORK[g]).join(' ') }] : [])
  ];
  return {
    headline: `${MEETING_STYLE[mg]}에서 빛나는 사람이에요.`,
    preview: WORK_TEXT[mg].split('.')[0],
    sections,
    actions: [`다음 ${MEETING_STYLE[mg]} 자리를 이번 달 일정에 하나 넣어 보세요.`, missing.length ? MISSING_ACT[missing[0]] : '잘한 일을 한 줄씩 기록해 두세요.', '내가 맡을 일과 넘길 일을 한 장에 나눠 적어 보세요.'],
    facts: [fact('월주', `${P.month.hanja} ${P.month.stemGod}(${mg})`), ...(stage ? [fact('월지 12운성', `${stage.stage}(${stage.plain})`)] : []), fact('십신 개수', GROUPS.map(g => `${g} ${counts[g]}`).join(', '))],
    terms: ['비겁', '식상', '재성', '관성', '인성', '12운성']
  };
}

function topicMoney(c) {
  const { counts, chart, d } = c, dp = chart.depth, n = counts.재성;
  const base = n === 0 ? '돈 자체를 쫓기보다 하는 일의 의미를 따라가는 편이에요. 그래서 돈 관리는 규칙으로 정해 두는 게 좋아요.'
    : n <= 2 ? '돈을 다루는 감각이 적당히 있어요. 들어오는 길을 하나씩 늘려 가면 안정적으로 쌓여요.'
      : '돈과 기회가 눈에 잘 보이는 사주예요. 벌 기회가 많은 만큼 나가는 돈도 커지기 쉬워요.';
  const how = { strong: '힘이 있어 큰돈을 다룰 수 있는 편이에요. 직접 판을 벌이는 쪽이 맞아요.', weak: '돈을 쫓을수록 지치기 쉬워요. 믿을 사람과 나눠 맡거나 고정 수입을 먼저 다지세요.', balanced: '벌고 지키는 균형이 맞는 편이에요. 계약 조건을 꼼꼼히 보는 습관이 차이를 만들어요.' }[dp.strength];
  const wealth = d ? d.list.map((x, i) => ({ ...x, end: d.list[i + 1]?.startYear - 1 })).filter(x => groupOf(x.tenGod) === '재성' && x.startYear < 2100) : [];
  const sections = [
    { h: '돈을 대하는 모습', body: base },
    { h: '나에게 맞는 방식', body: how },
    ...(wealth.length ? [{ h: '돈이 커지는 시기', body: `10년 흐름 중 돈과 성과가 커지는 시기는 ${wealth.slice(0, 3).map(x => (Number.isFinite(x.end) ? `${x.startYear}~${x.end}년` : `${x.startYear}년부터`)).join(', ')}이에요. 이때 벌인 일은 계약과 숫자로 묶어 두세요.` }] : [])
  ];
  return {
    headline: n >= 3 ? '기회가 잘 보이는 만큼 지키는 힘이 중요해요.' : n === 0 ? '의미를 따라가면 돈이 따라오는 편이에요.' : '들어오는 길을 하나씩 늘리면 쌓이는 편이에요.',
    preview: base.split('.')[0],
    sections,
    actions: ['한 달 고정 지출을 한 장에 적어 보세요.', dp.strength === 'weak' ? '돈 이야기는 믿을 사람과 같이 보세요.' : '큰 계약 전에는 조건을 숫자로 한 번 더 확인하세요.', '수입이 들어오는 길을 하나 더 적어 보세요.'],
    facts: [fact('재성 개수', n), fact('기운 세기', STRENGTH_PLAIN[dp.strength]), ...(wealth.length ? [fact('재성 대운', wealth.map(x => `${x.hanja} ${x.startYear}`).join(', '))] : [])],
    terms: ['재성', '대운']
  };
}

function topicPeople(c) {
  const { P, counts, chart } = c;
  const closeGroup = groupOf(P.day.branchGod);
  const gs = chart.relations?.gilsin ?? [];
  const dayRel = (chart.relations?.relations ?? []).filter(r => r.where?.includes('day'));
  const care = dayRel.find(r => r.tone === 'care');
  const peers = counts.비겁 >= 3 ? '주변에 비슷한 사람이 많아 함께 어울리는 걸 좋아하지만, 경쟁심도 같이 커져요.' : counts.비겁 === 0 ? '혼자서도 잘 지내는 편이라, 먼저 연락하는 습관이 관계를 넓혀 줘요.' : '사람 사이에서 적당한 거리를 아는 편이에요.';
  const sections = [
    { h: '가까운 사람과', body: CLOSE_TEXT[closeGroup] },
    { h: '사람을 만나는 방식', body: `${peers}${gs.length ? ' ' + gs.slice(0, 2).map(g => GILSIN_TEXT[g.id]).join(' ') : ''}` },
    ...(care ? [{ h: '조심할 점', body: '가까운 자리에 부딪히는 기운이 있어요. 감정이 클 때는 하루 두고 말하는 게 좋아요.' }] : [])
  ];
  return {
    headline: CLOSE_TEXT[closeGroup].split('.')[0] + '.',
    preview: CLOSE_TEXT[closeGroup].split('.')[0],
    sections,
    actions: ['가까운 사람에게 고마운 점을 하나 말로 전해 보세요.', counts.비겁 === 0 ? '이번 주에 먼저 연락할 사람 한 명을 정하세요.' : '함께하는 일은 역할을 글로 나눠 두세요.', '사람 탭에서 자주 만나는 사람과 궁합을 확인해 보세요.'],
    facts: [fact('일지', `${P.day.hanja[1]} ${P.day.branchGod}(${closeGroup})`), fact('비겁 개수', counts.비겁), ...(gs.length ? [fact('길신', gs.map(g => g.name).join(', '))] : []), ...(dayRel.length ? [fact('일지 관계', dayRel.map(r => r.name).join(', '))] : [])],
    terms: ['비겁', '합', '충']
  };
}

function topicRhythm(c) {
  const { chart, P } = c, dp = chart.depth;
  const t = dp.thickest[0];
  const sections = [
    { h: '타고난 리듬', body: `${SEASON_TEXT[P.month.branch]} ${RHYTHM_TEXT[t]}` },
    { h: '기운이 빠질 때', body: `${RECOVER[dp.strength]} 마음을 회복하는 데는 ${USEFUL_TEXT[dp.useful.element].how}${jo(USEFUL_TEXT[dp.useful.element].how, '이', '가')} 도움이 돼요.` }
  ];
  return {
    headline: `${ELEMENT_PLAIN[t]} 기운이 두터워 ${RHYTHM_TEXT[t].split('.')[0]}.`,
    preview: RHYTHM_TEXT[t].split('.')[0],
    sections,
    actions: [RHYTHM_TEXT[t].split('. ')[1] ?? RHYTHM_TEXT[t], USEFUL_TEXT[dp.useful.element].acts[1], '건강이 걱정되면 전문가와 상담하세요. 이 풀이는 생활 리듬 참고예요.'],
    facts: [fact('태어난 달', `${P.month.hanja[1]}월`), fact('가장 두터운 기운', ELEMENT_PLAIN[t]), fact('쓰임 기운', ELEMENT_PLAIN[dp.useful.element])],
    terms: ['쓰임 기운']
  };
}

function topicYear(c) {
  const { birth, d, chart, today } = c;
  const year = fortuneYearFor(today);
  const f = yearlyFortune(birth, year);
  const idx = d ? d.list.findIndex(x => x.startYear === year) : -1;
  const turn = idx > 0 ? { from: d.list[idx - 1], to: d.list[idx], date: `${year}-${d.start.date.slice(5)}` } : null;
  const usefulIn = ELEMENTS[STEM_ELEMENT['甲乙丙丁戊己庚辛壬癸'.indexOf(f.hanja[0])]] === chart.depth.useful.element;
  const span = m => `${md(m.start)}~${md(m.end)}`;
  const good = mergeSpans(f.months.filter(m => m.meetingFit)), caution = mergeSpans(f.months.filter(m => m.caution));
  const sections = [
    { h: '올해의 큰 줄기', body: `${f.theme}${f.relationLine ? ' ' + f.relationLine : ''}${usefulIn ? ' 게다가 올해는 내 사주에 필요한 기운이 들어오는 해예요.' : ''}` },
    ...(turn ? [{ h: '10년 흐름이 바뀌어요', body: `${md(turn.date)}부터 10년은 '${SPAN_WORD[groupOf(turn.to.tenGod)]}' 시기예요. ${turnLine(turn.from.tenGod, turn.to.tenGod)}` }] : []),
    { h: '일과 돈', body: `${f.areas.find(a => a.key === 'work').line} ${f.areas.find(a => a.key === 'money').line}` },
    { h: '사람과 컨디션', body: `${f.areas.find(a => a.key === 'people').line} ${f.areas.find(a => a.key === 'rhythm').line}` },
    { h: '달마다', body: `${good.length ? `미팅과 제안에 힘이 실리는 때는 ${good.map(span).join(', ')}이에요.` : '미팅에 특히 힘이 실리는 달은 따로 없어요. 고르게 나눠 잡으세요.'}${caution.length ? ` ${caution.map(span).join(', ')}에는 일정이 바뀌기 쉬우니 큰 결정은 한 번 더 확인하세요.` : ''}` }
  ];
  return {
    headline: `${SPAN_WORD[f.group]} 해${turn ? ', 10년 흐름도 바뀌어요' : '예요'}.`,
    preview: f.theme.split('.')[0],
    year,
    sections,
    actions: [YEAR_ACT[f.group], ...(good[0] ? [`${md(good[0].start)}~${md(good[0].end)}에 중요한 미팅을 몰아 보세요.`] : []), ...(caution[0] ? [`${md(caution[0].start)}~${md(caution[0].end)}에는 계약 전 한 번 더 확인하세요.`] : ['분기마다 올해 목표를 한 번씩 돌아보세요.'])].slice(0, 3),
    months: f.months.map(m => ({ start: m.start, end: m.end, word: m.word, good: m.meetingFit, caution: m.caution })),
    facts: [fact('세운', `${year} ${f.hanja}(${f.pillar}) ${f.god}(${f.group})`), ...(f.relation ? [fact('세운 지지와 내 지지', f.relation === 'hap' ? '합' : '충')] : []), ...(turn ? [fact('대운 전환', `${turn.from.hanja}→${turn.to.hanja} ${turn.date}`)] : []), ...(usefulIn ? [fact('쓰임 기운', '세운 천간과 같음')] : [])],
    terms: ['세운', '대운', '합', '충']
  };
}

function topicMonth(c) {
  const f = flowLayers(c.birth, c.today);
  const m = f.layers.find(l => l.key === 'month'), y = f.layers.find(l => l.key === 'year');
  const sections = [
    { h: '이번 달 흐름', body: `${md(m.from)}부터 ${md(m.to)}까지는 ${MONTH_LINE[m.group]}${m.relation === 'chung' ? ' 내 태어난 날과 부딪히는 달이라 일정이 바뀌기 쉬워요.' : m.relation === 'hap' ? ' 내 태어난 날과 잘 맞물리는 달이라 사람 일이 순조로운 편이에요.' : ''}` },
    { h: '올해 흐름 속에서', body: y.group === m.group ? `올해 흐름과 같은 방향이라 힘이 겹쳐요. ${SHORT[m.group]}에 집중하면 성과가 커져요.` : `올해는 ${SHORT[y.group]}의 해인데, 이번 달은 ${SHORT[m.group]}이 더해져요. 큰 줄기는 지키고 이번 달 일을 그 위에 얹어 보세요.` }
  ];
  return {
    headline: `이번 달은 ${m.word}${jo(m.word, '이에요', '예요')}.`,
    preview: m.word,
    sections,
    actions: MONTH_ACTS[m.group],
    from: m.from, to: m.to,
    facts: [fact('월운', `${m.hanja}(${m.pillar}) ${m.god}(${m.group})`), fact('세운', `${y.hanja} ${y.god}(${y.group})`), ...(m.relation ? [fact('월지와 내 일지', m.relation === 'hap' ? '합' : '충')] : [])],
    terms: ['세운', '합', '충']
  };
}

function topicDecade(c) {
  const { d, cur, today } = c;
  if (!d || cur < 0) {
    return { headline: '성별을 넣으면 10년 흐름을 볼 수 있어요.', preview: '성별을 넣으면 보여요', sections: [{ h: '10년 흐름이란', body: '대운은 10년마다 바뀌는 큰 흐름이에요. 방향을 정하려면 성별이 필요해요. 내 정보에서 넣을 수 있어요.' }], actions: [], facts: [], terms: ['대운'], needsGender: true };
  }
  const x = d.list[cur], next = d.list[cur + 1], prev = d.list[cur - 1];
  const g = groupOf(x.tenGod);
  const year = Number(today.slice(0, 4));
  const sections = [
    { h: '지금 10년', body: `${x.startYear}년부터 ${next ? `${next.startYear - 1}년까지` : '앞으로'}는 '${SPAN_WORD[g]}' 시기예요. ${MONTH_LINE[g].replace('달이에요', '시기예요').replace('달이', '시기가')}` },
    ...(prev ? [{ h: '지나온 10년', body: `그 전 ${prev.startYear}~${x.startYear - 1}년은 '${SPAN_WORD[groupOf(prev.tenGod)]}' 시기였어요. 그때 쌓은 것이 지금의 바탕이에요.` }] : []),
    ...(next ? [{ h: '다음 전환점', body: `${next.startYear}년${next.startYear - year <= 1 ? '(곧)' : `(${next.startYear - year}년 뒤)`}에 10년 흐름이 바뀌어요. ${turnLine(x.tenGod, next.tenGod)} 남은 시간 동안 지금 시기의 일을 마무리해 두세요.` }] : [])
  ];
  return {
    headline: `지금은 ${SPAN_WORD[g]} 10년이에요.`,
    preview: `${SPAN_WORD[g]} 시기`,
    sections,
    actions: MONTH_ACTS[g].slice(0, 2).concat(next ? [`${next.startYear}년 전환 전에 지금 하는 일의 마무리 계획을 세워 보세요.`] : []),
    list: d.list.map((y, i) => ({ hanja: y.hanja, ko: y.ko, startYear: y.startYear, word: SPAN_WORD[groupOf(y.tenGod)], now: i === cur })),
    facts: [fact('지금 대운', `${x.hanja}(${x.ko}) ${x.startYear} ${x.tenGod}(${g})`), ...(next ? [fact('다음 대운', `${next.hanja} ${next.startYear} ${next.tenGod}`)] : []), ...(d.approximate ? [fact('주의', '시각을 몰라 정오 기준 근사')] : [])],
    terms: ['대운']
  };
}

function topicPillar(c, key) {
  const p = c.P[key];
  if (!p) return { headline: '태어난 시각을 넣으면 볼 수 있어요.', preview: '시각을 넣으면 보여요', sections: [{ h: PILLAR_NAME[key], body: PILLAR_ABOUT[key] }], actions: [], facts: [], terms: [], needsTime: true };
  const stage = c.chart.relations?.stages[key];
  const bg = groupOf(p.branchGod);
  const hidden = p.hidden.map(h => `${h.ko}(${groupOf(h.god)})`).join('·');
  let sections;
  if (key === 'day') {
    sections = [
      { h: '이 자리가 말해 주는 것', body: PILLAR_ABOUT.day },
      { h: `${p.hanja[0]}: 나 자신`, body: `${c.title}${jo(c.S.img, '이에요', '예요')}. ${c.S.self} ${c.S.good}` },
      { h: `${p.hanja[1]}: 가까운 자리`, body: `${CLOSE_TEXT[bg]}${stage ? ` 이 자리의 힘은 '${stage.plain}'이에요.` : ''}` }
    ];
  } else {
    const sg = groupOf(p.stemGod);
    sections = [
      { h: '이 자리가 말해 주는 것', body: PILLAR_ABOUT[key] },
      { h: `${p.hanja[0]}: ${GROUP_PLAIN[sg]}`, body: POS_TEXT[key][sg] },
      { h: `${p.hanja[1]}: ${GROUP_PLAIN[bg]}`, body: `${bg === sg ? '아래 글자도 같은 기운이라 이 성향이 더 짙어요.' : POS_TEXT[key][bg]}${stage ? ` 이 자리의 힘은 '${stage.plain}'이에요.` : ''}` }
    ];
  }
  sections.push({ h: '속에 든 기운', body: `아래 글자 속에는 ${hidden} 기운이 숨어 있어요. 겉으로 잘 보이지 않지만 때가 되면 드러나는 기운이에요.` });
  return {
    headline: key === 'day' ? `${c.title}, ${c.S.one}이에요.` : POS_TEXT[key][groupOf(p.stemGod)],
    preview: p.hanja,
    sections,
    actions: [],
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
  return { key, title: pillar ? PILLAR_NAME[pillar] : TITLE[key], ...t, terms: [...new Set(t.terms)].map(w => ({ word: w, mean: GLOSSARY[w] })).filter(x => x.mean), basis: BASIS };
}

/** 첫 화면: 소개, 지금 읽어 볼 이야기, 주제 카드, 네 기둥 */
export function reportOverview(birth, today) {
  const c = ctxOf(birth, today);
  const topics = TOPICS.map(t => { const r = reportTopic(birth, t.key, today, c); return { key: t.key, title: t.key === 'year' ? `${r.year} 올해` : t.title, preview: r.preview }; });
  const yearT = reportTopic(birth, 'year', today, c);
  const turnSoon = yearT.sections.some(s => s.h === '10년 흐름이 바뀌어요');
  const now = turnSoon ? { topic: 'year', line: `${yearT.year}년, 10년 흐름이 바뀌는 해예요. 미리 읽어 보세요.` }
    : Number(today.slice(5, 7)) === 12 ? { topic: 'year', line: `${yearT.year}년 이야기가 나왔어요. ${yearT.headline}` }
      : { topic: 'month', line: `이번 달 이야기: ${reportTopic(birth, 'month', today, c).headline}` };
  return {
    hero: { title: c.title, one: c.S.one, keywords: c.S.key, element: c.chart.dayMaster.element, hanja: c.P.day.hanja },
    now,
    topics,
    pillars: ['year', 'month', 'day', 'hour'].map(k => c.P[k] ? { key: `p-${k}`, name: PILLAR_NAME[k], hanja: c.P[k].hanja, ko: c.P[k].ko } : { key: `p-${k}`, name: PILLAR_NAME[k], hanja: null, ko: null }),
    basis: BASIS
  };
}

/** 무료 플랜 보기: 잠긴 주제는 한 줄 결론과 첫 문단까지 */
export function freeView(topic) {
  if (!LOCKED_FREE.has(topic.key)) return { ...topic, locked: false };
  return { ...topic, sections: topic.sections.slice(0, 1), actions: [], locked: true, hiddenSections: topic.sections.slice(1).map(s => s.h) };
}

export const _test = { ctxOf, groupOf, STEMS_HANJA, BRANCH_HANJA };
