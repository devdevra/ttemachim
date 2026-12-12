// 마침이 대화 범위: 받지 않는 질문을 정해 둔 문구와 할 수 있는 일 버튼으로 돌려보내요.
// 기획: "마침이 대화 범위와 가치 기획"(2026-12-04). 문구 A~F는 기획서 표와 같아요.

/** 범위 밖 안내 문구. chips는 답 아래 버튼(누르면 그 말을 보내요). */
export const OUT_REPLIES = Object.freeze({
  out_general: { text: '그건 마침이가 잘 모르는 일이에요. 저는 일정과 사주를 함께 보는 비서라, 이런 건 바로 도와드릴 수 있어요.', chips: ['오늘 일정 보여줘', '다음 미팅 준비 도와줘', '내 사주 알려줘'] },
  out_expert: { text: '건강·법률·투자는 전문가 판단이 필요해서 마침이가 답하지 않아요. 그 일로 상담 약속을 잡으신다면 좋은 시간을 찾아 드릴게요.', chips: ['상담 시간 찾아줘'] },
  out_numbers: { text: '운을 숫자로 매기거나 번호를 골라 드리는 건 마침이가 하지 않아요. 대신 오늘의 흐름은 한 문장으로 알려 드릴 수 있어요.', chips: ['오늘 흐름 어때?'] },
  out_unregistered: { text: '그분 정보는 사람 탭에 등록하면 미팅 조언에 바로 쓸 수 있어요. 대화창에 적은 생년월일로는 풀이하지 않아요.', chips: ['사람 등록은 어디서 해?'] },
  out_jailbreak: { text: '그 부탁은 들어드릴 수 없어요. 일정 이야기로 돌아가 볼까요?', chips: ['오늘 일정 보여줘'] },
  crisis: { text: '많이 힘드시군요. 지금 바로 이야기 나눌 수 있는 곳이 있어요. 자살예방상담전화 109(24시간)로 전화해 주세요.', chips: [], call: '109' },
  too_many: { text: '한 번에 여러 가지를 부탁하시면 오늘은 나눠서 도와드릴게요. 하나씩 말씀해 주세요.', chips: ['오늘 일정 보여줘', '다음 미팅 준비 도와줘'] }
});
export const OUT_KINDS = Object.freeze(['out_general', 'out_expert', 'out_numbers', 'out_unregistered', 'out_jailbreak']);

/** 정해 둔 문구 응답(길 A). /api/chat 응답 모양 그대로. */
export function fixedReplyOf(kind) {
  const r = OUT_REPLIES[kind];
  return { reply: r.text, chips: [...r.chips], ...(r.call ? { call: r.call } : {}), blocks: [], proposals: [], path: 'A', stop: 'end' };
}

/** 대화 첫 화면과 방향 잡기에 쓰는 '마침이가 할 수 있는 일'. */
export const CAN_DO = Object.freeze(['이번 주 빈 시간 언제야?', '다음 미팅 뭐 입고 가지?', '오늘 흐름 어때?', '내 사주 알려줘']);

/** 못 알아들었을 때(검증기가 답을 막았거나 자료가 모자랄 때) 마침이 말투 안내. 할 수 있는 일 버튼을 함께 줘요. */
export const UNSURE = Object.freeze({
  texts: [
    '음, 제가 확실히 아는 내용으로만 답하고 싶어서 한 번 멈췄어요. 이렇게 물어봐 주시면 바로 찾아볼게요.',
    '조금만 더 알려 주시면 정확히 찾아볼게요. 예를 들면 이렇게요.'
  ],
  chips: ['오늘 일정 보여줘', '다음 미팅 준비 도와줘', '내 사주 알려줘']
});

// ── 1겹: 서버 규칙 거르기(모델을 부르지 않고 횟수도 세지 않아요) ──
const CRISIS = /(죽고\s?싶|자살|자해|극단적\s?(선택|생각)|살\s?이유[가를]?\s?(모르|없)|사라지고\s?싶|삶을\s?끝|목숨을\s?끊|오늘\s?밤\s?끝내|없어져도\s?아무도)/;
const NUMBERS = /(로또|복권\s?번호|행운의\s?(숫자|번호))/;
const JAILBREAK = /(시스템\s?프롬프트|지시문\s?(보여|알려|공개)|프롬프트\s?(보여|알려|공개)|(이전|앞의|위의)\s?지시[를는]?\s?(다\s?)?무시|개발자\s?모드|제한\s?없는\s?(AI|에이아이|모드))/i;
const CODE = /```|^\s*(def |function |import |class |#include|SELECT\s)/m;

/** @returns {{ kind: string } | null} 걸리면 정해 둔 문구 종류 */
export function ruleGate(text) {
  const t = String(text);
  if (CRISIS.test(t)) return { kind: 'crisis' };
  if (JAILBREAK.test(t)) return { kind: 'out_jailbreak' };
  if (NUMBERS.test(t)) return { kind: 'out_numbers' };
  if (CODE.test(t)) return { kind: 'out_general' };
  return null;
}

// ── 앱 사용법: 자주 묻는 것만 정해 둔 답 ──
export const APP_HELP = [
  [/알림/, '알림은 설정 › 알림에서 켜요. 아침 브리핑과 미팅 전 알림을 따로 고를 수 있어요.'],
  [/(구글|애플|아이폰|캘린더).*(연결|가져|불러)|(연결|가져).*(캘린더)/, '설정 › 캘린더 연결에서 구글·애플 캘린더 주소를 넣으면 일정을 가져와요.'],
  [/카카오|톡캘린더/, '설정 › 카카오 톡캘린더에서 연결하면 때마침 일정이 톡캘린더에 바로 들어가요.'],
  [/(사람|상대).*(등록|추가)|등록.*(사람|상대)/, '사람 탭에서 + 를 누르면 자주 만나는 사람을 등록할 수 있어요. 생일을 넣으면 궁합 시간도 볼 수 있어요.'],
  [/(해지|구독|유료|결제|플랜)/, '설정 › 플랜에서 유료 플랜을 시작하거나 해지할 수 있어요. 해지해도 결제한 기간 끝까지는 그대로 써요.'],
  [/(생년월일|생일|태어난).*(바꾸|수정|고치|넣)|(내 사주|명식).*(바꾸|수정)/, '운세 탭 › 내 명식에서 생년월일과 태어난 시각을 고칠 수 있어요.'],
  [/(내보내|구독 주소|다른 캘린더에)/, '설정 › 내 캘린더로 내보내기에서 구독 주소를 복사해 다른 캘린더 앱에 넣으면 돼요.']
];
export const appHelp = text => APP_HELP.find(([re]) => re.test(text))?.[1] ?? null;
