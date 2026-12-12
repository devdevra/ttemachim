// 마침이 대화 답 검증기(Output Validator).
// 모델이 쓴 답을 화면에 내보내기 전에 서버가 다섯 단계로 검사하고, 하나라도 걸리면 규칙 문장으로 대신합니다.
//   1. 형식(스키마)  2. 이름·시각·날짜가 이번 대화의 자료에 있는지  3. 금지어(어절 단위)
//   4. 보장 어미  5. 실패하면 규칙 문장(fallbackReply)
// 사주 용어 검사는 첫 문장(결론)에만 합니다. 뒷문장은 근거 칸(reason_hidden)처럼 용어를 써도 돼요.
// 금지어·보장 어미 검사는 답 전체에 합니다(용어만 면제하고 단정은 면제하지 않아요).
// 검사 결과는 규칙 이름만 돌려줍니다. 사용자 말이나 답의 내용은 기록하지 않아요.
import { UNSURE } from './scope.js';

const KST = 9 * 3600e3;
export const MAX_REPLY = 600;

// ── 어절 나누기 ─────────────────────────────────────────────
const PUNCT = /^[\s"'“”‘’()[\]{}<>「」『』.,!?…·~:;*\-]+|[\s"'“”‘’()[\]{}<>「」『』.,!?…·~:;*\-]+$/g;
export const eojeols = text => String(text).split(/\s+/).map(w => w.replace(PUNCT, '')).filter(Boolean);

// 어절 뒤에 붙어도 같은 말로 보는 조사·어미. 이 밖의 꼬리가 붙으면(예: "이긴다고") 다른 말로 봅니다.
const JOSA = ['', '이', '가', '은', '는', '을', '를', '의', '도', '만', '로', '으로', '이에요', '예요', '입니다', '이다', '이라', '이라고', '이라서', '이네요', '인', '일', '이죠', '죠', '한', '할', '하다', '해요', '이야', '야'];
const stemRule = (name, stems, tails = JOSA) => ({ name, test: w => stems.some(s => w.startsWith(s) && tails.includes(w.slice(s.length))) });

// 3단계 금지어: 점수화, 길흉 단정, 승패 단정.
const FORBIDDEN = [
  stemRule('score', ['점수']),
  { name: 'score', test: w => /^\d{1,3}점(이에요|입니다|이다|이네요|이야|짜리|은|이|을|의|만점)?$/.test(w) },
  { name: 'score', test: (w, next) => w === '몇' && /^점/.test(next ?? '') },
  stemRule('fortune_label', ['대길', '대흉', '흉일', '길일', '흉운', '대운날']),
  { name: 'fortune_label', test: (w, next) => /^흉한$/.test(w) && /^(날|날이에요|날입니다|시간)/.test(next ?? '') },
  { name: 'win_claim', test: w => /^(이긴다|이깁니다)$/.test(w) },
  { name: 'win_claim', test: (w, next) => /^(성공|계약)$/.test(w) && /^보장/.test(next ?? '') },
  stemRule('win_claim', ['성공보장']),
  { name: 'lucky_time', test: (w, next) => /^행운의$/.test(w) && /^(시간|시각|색|숫자)/.test(next ?? '') }
];

// 4단계 보장 어미: 결과를 장담하는 말.
const GUARANTEE = [
  /무조건/,
  /성사(돼요|됩니다|될\s?거예요|될\s?겁니다|돼\s?있어요|된다)/,
  /잘\s?풀(려요|립니다|릴\s?거예요|릴\s?겁니다|린다)/,
  /운이\s?막(혀요|힘|혔|힌다|힙니다)/,
  /(100|백)\s?(%|퍼센트)/,
  /(틀림없이|확실히)\s?(성공|성사|잘|계약)/,
  /보장(돼요|됩니다|해요|합니다|할게요)/
];

// 사주 전문 용어(결론 문장에는 쓰지 않아요).
const TERMS = ['비겁', '비견', '겁재', '식상', '식신', '상관', '재성', '정재', '편재', '관성', '정관', '편관', '인성', '정인', '편인', '일진', '천간', '지지', '십신', '일주', '월주', '연주', '시주', '용신', '신살', '육합', '삼합'];
const TERM_RE = new RegExp(`(${TERMS.join('|')})|[子丑寅卯辰巳午未申酉戌亥]{2}[沖衝合]|충\\(`);
// 사용자가 이렇게 물으면 첫 문장에서도 용어를 써도 돼요.
const ASKS_WHY = new RegExp(`사주|간지|명리|왜|이유|근거|${TERMS.join('|')}`);

// ── 이름·시각·날짜 뽑기 ───────────────────────────────────────
const MERIDIEM = { 오전: 'am', 아침: 'am', 새벽: 'am', 오후: 'pm', 낮: 'pm', 저녁: 'pm', 밤: 'pm' };
/** 글에서 시각을 'HH:MM' 후보 목록으로. 오전·오후가 없으면 두 가지를 다 후보로 둡니다. */
export function timesIn(text) {
  const out = [];
  const s = String(text);
  const add = (h, m, mer) => {
    if (h > 24 || m > 59) return;
    const hs = mer === 'pm' ? [h < 12 ? h + 12 : h] : mer === 'am' ? [h === 12 ? 0 : h] : h <= 12 ? [h, (h + 12) % 24] : [h];
    out.push(hs.map(x => `${String(x % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`));
  };
  // "오후 3시 30분", "3시 반", "15시" ("1시간"은 시각이 아니에요)
  for (const m of s.matchAll(/(오전|오후|아침|새벽|낮|저녁|밤)?\s*(\d{1,2})시(?!간)(?:\s*(\d{1,2})분|\s*(반))?/g)) add(Number(m[2]), m[3] ? Number(m[3]) : m[4] ? 30 : 0, MERIDIEM[m[1]]);
  // "15:30" (ISO 시각 안의 숫자는 따로 다뤄요)
  for (const m of s.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?/g, ' ').matchAll(/(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])/g)) add(Number(m[1]), Number(m[2]), Number(m[1]) > 12 ? 'pm' : null);
  return out;
}
/** 글에서 날짜를 'M-D'로. */
export const datesIn = text => [...String(text).matchAll(/(\d{1,2})월\s*(\d{1,2})일/g)].map(m => `${Number(m[1])}-${Number(m[2])}`);

// 사람 이름 뒤에 오는 호칭. 앞 어절이 이름이에요("김 대표님" → "김").
const TITLES = /^(대표|이사|상무|전무|부사장|사장|회장|본부장|실장|부장|차장|과장|팀장|대리|주임|매니저|선생|교수|원장|작가|변호사|세무사|고객|손님|사용자|상대|상대방|담당자|그분|이분|저분|여러분|선배|후배|대표이사)$/;
/** 글에서 '○○님'으로 부른 사람 이름. 호칭만 있으면("대표님") 이름이 없는 것으로 봅니다. */
export function namesIn(text) {
  const ws = String(text).split(/\s+/).map(w => w.replace(PUNCT, ''));
  const out = [];
  ws.forEach((w, i) => {
    const m = /^([가-힣A-Za-z0-9]+?)님[가-힣]{0,4}$/.exec(w);
    if (!m) return;
    const stem = m[1];
    if (TITLES.test(stem)) { const prev = ws[i - 1]; if (prev && /^[가-힣A-Za-z]{1,6}$/.test(prev) && !/^(오늘|내일|모레|이번|다음|그|이|저|새|첫|모든|각|두|세|네)$/.test(prev)) out.push(prev); return; }
    // "김대표님"처럼 붙여 쓴 경우 호칭을 떼요.
    const t = /^(.+?)(대표|이사|상무|전무|사장|회장|본부장|실장|부장|차장|과장|팀장|대리|매니저|선생|교수|원장|작가)$/.exec(stem);
    out.push(t ? t[1] : stem);
  });
  return out;
}

/** 이번 대화에서 모델이 본 자료(사용자 말, 도구 결과, 등록한 사람, 오늘)를 모아요. */
export function groundOf({ messages = [], people = [], today = null, extra = '' } = {}) {
  const parts = [extra, today ?? '', ...people.map(p => p.name ?? '')];
  for (const m of messages) {
    if (m.role === 'user') parts.push(m.text ?? '');
    else if (m.role === 'tool') for (const r of m.results ?? []) parts.push(JSON.stringify(r.output ?? ''));
    else if (m.role === 'assistant') for (const c of m.toolCalls ?? []) parts.push(JSON.stringify(c.input ?? ''));
  }
  const text = parts.join('\n');
  const times = new Set(), dates = new Set();
  for (const iso of text.matchAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/g)) {
    const ms = Date.parse(iso[0]);
    if (Number.isNaN(ms)) continue;
    const k = new Date(ms + KST).toISOString();
    times.add(k.slice(11, 16));
    dates.add(`${Number(k.slice(5, 7))}-${Number(k.slice(8, 10))}`);
  }
  for (const d of text.matchAll(/\d{4}-(\d{2})-(\d{2})(?!T)/g)) dates.add(`${Number(d[1])}-${Number(d[2])}`);
  for (const cands of timesIn(text)) cands.forEach(t => times.add(t));
  for (const d of datesIn(text)) dates.add(d);
  return { text, times, dates };
}

// ── 검사 ────────────────────────────────────────────────────
/** 3·4단계만: 금지어와 보장 어미. 규칙 엔진 문장 검사에도 씁니다. @returns 걸린 규칙 이름 목록 */
export function claimIssues(text) {
  const issues = new Set();
  const ws = eojeols(text);
  ws.forEach((w, i) => { for (const r of FORBIDDEN) if (r.test(w, ws[i + 1])) issues.add(`forbidden:${r.name}`); });
  for (const re of GUARANTEE) if (re.test(text)) issues.add('guarantee');
  return [...issues];
}

/** 결론(첫 문장)에 사주 용어가 있는지. */
export const firstSentence = text => String(text).trim().split(/(?<=[.!?。])\s+|\n+/)[0] ?? '';
export const termLeak = text => TERM_RE.test(firstSentence(text));

/**
 * 모델 답을 검사합니다.
 * @param {string} reply 모델 답
 * @param {{ text:string, times:Set<string>, dates:Set<string> }} ground groundOf 결과
 * @param {{ userText?: string }} [o]
 * @returns {{ ok: boolean, issues: string[] }}
 */
export function checkReply(reply, ground, { userText = '' } = {}) {
  const issues = [];
  // 1. 형식
  if (typeof reply !== 'string' || !reply.trim()) return { ok: false, issues: ['schema:empty'] };
  if (reply.length > MAX_REPLY) issues.push('schema:too_long');
  if (/^\s*#{1,6}\s/m.test(reply)) issues.push('schema:heading');
  if (/```/.test(reply)) issues.push('schema:code');
  if (/^\s*\|.*\|\s*$/m.test(reply)) issues.push('schema:table');
  // 2. 이름·시각·날짜 대조. 따옴표 안은 말하는 법 예시("3시에 잡아 줘"처럼)라 빼요.
  const plain = reply.replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|'[^'\n]*'/g, ' ');
  for (const cands of timesIn(plain)) if (!cands.some(t => ground.times.has(t))) { issues.push('slot:time'); break; }
  for (const d of datesIn(plain)) if (!ground.dates.has(d)) { issues.push('slot:date'); break; }
  for (const n of namesIn(plain)) if (!ground.text.includes(n)) { issues.push('slot:name'); break; }
  // 사주 용어는 결론 문장에만, 사용자가 이유를 묻지 않았을 때만 검사해요.
  if (!ASKS_WHY.test(userText) && termLeak(reply)) issues.push('term:headline');
  // 3·4. 금지어와 보장 어미(답 전체)
  issues.push(...claimIssues(reply));
  return { ok: issues.length === 0, issues };
}

// ── 5. 규칙 문장 ─────────────────────────────────────────────
const md = d => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : '');
const pick = (list, seed) => list[Math.abs(seed) % list.length];

/**
 * 검사를 못 넘은 답 대신 쓸 문장. 이번 턴의 카드(blocks)와 올린 후보만으로 만듭니다.
 * @param {object[]} blocks buildBlocks 결과
 * @param {object[]} created 이번 턴에 올린 승인 후보
 * @param {number} seed 문장 변주용 숫자(같은 턴에는 같은 문장)
 */
export function fallbackReply(blocks = [], created = [], seed = 0) {
  if (created.length) {
    const p = created[0];
    const what = p.action === 'cancel' ? '취소' : p.action === 'move' ? '옮기기' : '일정';
    return pick([`'${p.title}' ${what} 후보를 올렸어요. 아래 카드에서 확인하고 골라 주세요.`, `'${p.title}' ${what} 후보를 카드로 준비했어요. 고르기 전까지는 캘린더가 바뀌지 않아요.`], seed);
  }
  const b = blocks[0];
  switch (b?.type) {
    case 'events': return b.count
      ? pick([`${md(b.from)}${b.to !== b.from ? `부터 ${md(b.to)}까지` : ''} 일정 ${b.count}개를 아래에 모았어요.`, `확인한 일정 ${b.count}개를 날짜별로 아래에 정리했어요.`], seed)
      : `${md(b.from)}${b.to !== b.from ? `부터 ${md(b.to)}까지` : ''}는 잡힌 일정이 없어요.`;
    case 'briefing': return pick([`${md(b.date)} 하루 정리를 아래 카드에 담았어요.`, `${md(b.date)} 입을 옷과 일정별 한 줄을 아래에 정리했어요.`], seed);
    case 'advice': return pick([`'${b.title}' 미팅 카드를 아래에 준비했어요.`, `'${b.title}' 준비할 점을 아래 카드에 정리했어요.`], seed);
    case 'times': return `${b.person.name}님과 만나기 좋은 시간 ${b.options.length}개를 아래에 골랐어요. 마음에 드는 시간으로 후보를 올려 달라고 말해 주세요.`;
    case 'tarot': return '타로 카드를 아래에 펼쳤어요. 재미로 보는 참고로만 봐 주세요.';
    case 'fortune': return `${b.year}년 신년운세를 아래에 정리했어요. 참고로만 봐 주세요.`;
    case 'pending': return `승인을 기다리는 후보가 ${b.items.length}개 있어요. 아래에서 골라 주세요.`;
    case 'saju': return pick([`제가 본 당신은 '${b.title}'예요. 아래 카드에 쉽게 정리했어요.`, `당신의 사주를 아래 카드에 정리했어요. 자세한 풀이는 운세 탭에 있어요.`], seed);
    default: return pick(UNSURE.texts, seed);
  }
}
