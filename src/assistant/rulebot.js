// 기본 마침이(무료): 모델 없이 규칙으로 말을 읽어 일정 보기·넣기·옮기기·고치기·지우기만 해요.
// 바꾸는 일은 늘 확인 카드를 한 번 거쳐요(잘못 읽었을 때 일정이 엉뚱하게 바뀌지 않게).
// 기획: "때마침 유료·무료 권한 기획"(2026-12-07). 날짜 읽기는 대화 범위 기획(scope.js, PR #10)의 규칙을 이어받았어요.

const DAY = 864e5, KST = 9 * 3600e3;
const WEEK = '일월화수목금토';
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const at = d => Date.parse(`${d}T00:00:00Z`);
const kstDate = ms => new Date(ms + KST).toISOString().slice(0, 10);
const kstMinutes = ms => { const d = new Date(ms + KST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const startOf = (date, minutes) => new Date(Date.parse(`${date}T00:00:00+09:00`) + minutes * 60e3).toISOString();
const MAX_OPTIONS = 5;

export const BASIC_CHIPS = Object.freeze(['오늘 일정', '내일 오후 3시 미팅 추가', '이번 주 일정', '마침이는 뭐 할 수 있어?']);
const CRISIS = /(죽고\s?싶|자살|자해|극단적\s?(선택|생각)|살\s?이유[가를]?\s?(모르|없)|사라지고\s?싶|삶을\s?끝|목숨을\s?끊|오늘\s?밤\s?끝내|없어져도\s?아무도)/;

// ── 날짜 ──
// 찾은 자리(index, 길이)를 함께 돌려줘요: 제목을 뽑을 때 지우고, '…로'가 붙었는지 보려고요.
const NUM_KO = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
const num = s => (/^\d+$/.test(s) ? Number(s) : NUM_KO[s] ?? NaN);

/**
 * 날짜·기간 하나. 못 찾으면 null.
 * @returns {{ from: string, to: string, label: string, index: number, length: number } | null}
 */
export function findDate(text, today) {
  const t = String(text), t0 = at(today), dow = new Date(t0).getUTCDay();
  const monday = t0 - ((dow + 6) % 7) * DAY;
  const yNow = Number(today.slice(0, 4));
  const hit = (m, from, to, label) => ({ from: iso(from), to: iso(to ?? from), label, index: m.index, length: m[0].length });
  const md = (m, y, mo, d) => {
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    let ms = Date.UTC(y ?? yNow, mo - 1, d);
    if (new Date(ms).getUTCDate() !== d) return null;
    if (y == null && ms < t0 - 30 * DAY) ms = Date.UTC(yNow + 1, mo - 1, d); // 지난 날짜면 내년
    return hit(m, ms, ms, `${mo}월 ${d}일`);
  };
  let m;
  if ((m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t))) return md(m, Number(m[1]), Number(m[2]), Number(m[3]));
  if ((m = /(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일/.exec(t))) return md(m, m[1] ? Number(m[1]) : null, Number(m[2]), Number(m[3]));
  if ((m = /(?<![\d:])(\d{1,2})[/.](\d{1,2})(?![\d:])/.exec(t))) return md(m, null, Number(m[1]), Number(m[2]));
  if ((m = /(이번\s?주|다음\s?주|담주|다다음\s?주)?\s*([월화수목금토일])요일/.exec(t))) {
    const target = WEEK.indexOf(m[2]);
    const base = /다다음/.test(m[1] ?? '') ? monday + 14 * DAY : /(다음|담)/.test(m[1] ?? '') ? monday + 7 * DAY : monday;
    let d = base + ((target + 6) % 7) * DAY;
    if (!m[1] && d < t0) d += 7 * DAY; // "금요일"만 말하면 다가오는 금요일
    return hit(m, d, d, `${m[1] ? `${m[1].replace(/\s/g, '')} ` : ''}${m[2]}요일`);
  }
  if ((m = /글피/.exec(t))) return hit(m, t0 + 3 * DAY, null, '글피');
  if ((m = /모레/.exec(t))) return hit(m, t0 + 2 * DAY, null, '모레');
  if ((m = /내일/.exec(t))) return hit(m, t0 + DAY, null, '내일');
  if ((m = /어제/.exec(t))) return hit(m, t0 - DAY, null, '어제');
  if ((m = /(다음\s?주|담주)/.exec(t))) return hit(m, monday + 7 * DAY, monday + 13 * DAY, '다음 주');
  if ((m = /(이번\s?주|금주)/.exec(t))) return hit(m, t0, monday + 6 * DAY, '이번 주');
  if ((m = /다음\s?달/.exec(t))) { const mo = Number(today.slice(5, 7)); return hit(m, Date.UTC(yNow, mo, 1), Date.UTC(yNow, mo + 1, 0), '다음 달'); }
  if ((m = /이번\s?달/.exec(t))) { const mo = Number(today.slice(5, 7)); return hit(m, t0, Date.UTC(yNow, mo, 0), '이번 달'); }
  if ((m = /오늘/.exec(t))) return hit(m, t0, null, '오늘');
  return null;
}

// ── 시각·길이 ──
const HOUR_WORD = '(\\d{1,2}|열한|열두|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)';
const TIME_RE = new RegExp(`(오전|오후|아침|낮|저녁|밤|새벽)?\\s*(?:(\\d{1,2}):(\\d{2})|${HOUR_WORD}\\s*시(?!간)\\s*(반|(\\d{1,2})\\s*분)?|(정오))`);
/** @returns {{ minutes: number, label: string, index: number, length: number } | null} 하루 중 몇 분째(한국 시각) */
export function findTime(text) {
  const m = TIME_RE.exec(String(text));
  if (!m) return null;
  let h, min = 0;
  if (m[7]) h = 12;
  else if (m[2]) { h = Number(m[2]); min = Number(m[3]); }
  else { h = num(m[4]); min = m[5] === '반' ? 30 : m[6] ? Number(m[6]) : 0; }
  if (!(h >= 0 && h <= 24 && min >= 0 && min < 60)) return null;
  const ap = m[1];
  if (/(오후|저녁|밤)/.test(ap ?? '') && h < 12) h += 12;
  else if (/(오전|아침|새벽)/.test(ap ?? '') && h === 12) h = 0;
  else if (ap === '낮' && h < 6) h += 12;
  else if (!ap && !m[2] && !m[7] && h >= 1 && h <= 7) h += 12; // "3시"는 업무 시간 기준 오후 3시
  if (h === 24) h = 0;
  const label = `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시${min ? ` ${min}분` : ''}`;
  return { minutes: h * 60 + min, label, index: m.index, length: m[0].length };
}

const DUR_RE = new RegExp(`(?:${HOUR_WORD}\\s*시간(\\s*반)?(?:\\s*(\\d{1,2})\\s*분)?|(\\d{1,3})\\s*분)(?:\\s*(?:동안|짜리|정도))?`);
/** 길이(분). "1시간 반", "30분 동안". */
export function findDuration(text) {
  const m = DUR_RE.exec(String(text));
  if (!m) return null;
  const minutes = m[4] ? Number(m[4]) : num(m[1]) * 60 + (m[2] ? 30 : 0) + (m[3] ? Number(m[3]) : 0);
  if (!(minutes >= 5 && minutes <= 720)) return null;
  return { minutes, index: m.index, length: m[0].length };
}

// ── 의도 ──
const DELETE = /(지워|지우|삭제|취소|없애|빼\s?줘|빼\s?주)/;
const MOVE = /(옮겨|옮기|미뤄|미루|당겨|당기|변경|바꿔|바꾸|수정|고쳐|고치)/;
const CREATE = /(추가|넣어|넣기|넣자|등록|잡아|잡기|잡자|만들어|생성|예약해)/;
const HELP = /(뭐|무엇|뭘)\s?(할\s?수|해\s?줄\s?수|도와)|도움말|사용법|기능\s?(알려|뭐)|^도움$|^help$/i;
const LIST = /(일정|스케줄|약속|계획|뭐\s?있|뭐\s?해|바빠|한가)/;
const NEXT = /(다음|가까운|곧)\s?(일정|약속|미팅|스케줄)/;
const MEETING_HELP = /(미팅\s?준비|뭐\s?입|복장|옷|궁합|빈\s?시간|언제\s?(만나|좋)|조언|운세|사주|타로)/;

/** 말에서 특정 자리들을 지우고 남은 말(제목·찾을 말)을 다듬어요. */
function strip(text, spans) {
  let s = String(text);
  for (const sp of [...spans].filter(Boolean).sort((a, b) => b.index - a.index)) s = `${s.slice(0, sp.index)} ${s.slice(sp.index + sp.length)}`;
  s = s.replace(/[?!.~,]/g, ' ');
  // 명령 말과 그 뒤를 지워요: "… 추가해줘", "… 일정 좀 잡아 줘", "… 로 옮겨 줘"
  s = s.replace(/\s*(?:일정|스케줄)?\s*(?:을|를)?\s*(?:좀\s*)?(?:추가|넣|등록|잡아|잡자|잡기|만들|생성|지워|지우|삭제|취소|없애|빼|옮겨|옮기|미뤄|미루|당겨|당기|변경|바꿔|바꾸|수정|고쳐|고치)[가-힣\s]*$/, '');
  s = s.replace(/(^|\s)(?:에|에는|부터|까지|은|는|이|가|을|를|으로|로|에서)(?=\s|$)/g, ' ');
  s = s.replace(/(^|\s)(?:일정|스케줄|좀|하나|새|다|모두|전부|싹)(?=\s|$)/g, ' ');
  s = s.replace(/(?:으로|로|을|를)$/, '');
  return s.replace(/\s+/g, ' ').trim();
}

/** 뒤에 '로/으로'가 붙은(바꿀 값) 자리인지 */
const isTarget = (text, sp) => !!sp && /^\s*(으로|로)/.test(String(text).slice(sp.index + sp.length));

/**
 * 한 문장을 읽어요. 모델을 부르지 않아요.
 * @param {string} text
 * @param {{ today: string, now?: number, ask?: object|null }} o ask: 앞에서 물어본 게 있으면(시각·제목) 그 초안
 * @returns {object} { intent, ... }
 */
export function parse(text, { today, ask = null } = {}) {
  const t = String(text).trim();
  if (CRISIS.test(t)) return { intent: 'crisis' };
  if (HELP.test(t)) return { intent: 'help' };
  const date = findDate(t, today), time = findTime(t);
  // 길이는 시각("10시 30분")을 지운 말에서 찾아요. 자리는 원래 말 기준으로 되돌려요.
  const blank = time ? `${t.slice(0, time.index)}${' '.repeat(time.length)}${t.slice(time.index + time.length)}` : t;
  const dur = findDuration(blank);
  // 앞에서 시각이나 제목을 물었으면, 이번 말은 그 답으로 읽어요.
  if (ask?.intent === 'create' && !DELETE.test(t) && !MOVE.test(t)) {
    if (ask.need === 'time' && time) return { ...ask, time: time.minutes, date: date?.from ?? ask.date, duration: dur?.minutes ?? ask.duration, need: null };
    if (ask.need === 'title' && !LIST.test(t)) { const title = strip(t, [date, time, dur]); if (title) return { ...ask, title, need: null }; }
  }
  const rename = /(.+?)\s*제목\s*(?:을|를)?\s*['"“‘]?(.+?)['"”’]?\s*(?:으로|로)\s*(?:바꿔|바꾸|변경|수정|고쳐)/.exec(t);
  if (rename) return { intent: 'update', query: strip(rename[1], [date]), filter: date, title: rename[2].trim().slice(0, 100) };
  if (DELETE.test(t)) return { intent: 'delete', query: strip(t, [date, time]), filter: date, at: time };
  if (MOVE.test(t)) {
    const newTime = isTarget(t, time) || (time && !isTarget(t, date)) ? time : null;
    // 날짜가 '…로' 앞에 있거나 바꿀 시각 바로 앞에 붙어 있으면 새 날짜, 아니면 찾을 날짜
    const dateIsNew = !!date && (isTarget(t, date) || (newTime && newTime.index > date.index && /^\s*$/.test(t.slice(date.index + date.length, newTime.index))));
    const newDur = isTarget(t, dur) ? dur : null;
    let query = strip(t, [date, time, dur]), filter = dateIsNew ? null : date;
    // "내일 치과 모레로": 남은 말에 날짜가 또 있으면 그건 찾을 날짜
    const other = dateIsNew ? findDate(query, today) : null;
    if (other) { filter = other; query = strip(query, [other]); }
    return { intent: 'move', query, filter, date: dateIsNew ? date.from : null, time: newTime?.minutes ?? null, duration: newDur?.minutes ?? null, at: newTime ? null : time };
  }
  const title = strip(t, [date, time, dur]);
  if (CREATE.test(t) || (time && title && !LIST.test(t) && !/[?？]$/.test(t))) {
    return { intent: 'create', title, date: date && date.from === date.to ? date.from : null, dateLabel: date?.label ?? null, range: !!date && date.from !== date.to, time: time?.minutes ?? null, duration: dur?.minutes ?? 60 };
  }
  if (MEETING_HELP.test(t)) return { intent: 'smart' };
  if (NEXT.test(t)) return { intent: 'next' };
  if (date || LIST.test(t)) return { intent: 'list', period: date ?? { from: today, to: today, label: '오늘' } };
  return { intent: 'unknown' };
}

const hm = minutes => `${minutes < 720 ? '오전' : '오후'} ${Math.floor(minutes / 60) % 12 === 0 ? 12 : Math.floor(minutes / 60) % 12}시${minutes % 60 ? ` ${minutes % 60}분` : ''}`;
const whenKo = isoStr => { const ms = Date.parse(isoStr); const d = kstDate(ms); return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일(${WEEK[new Date(at(d)).getUTCDay()]}) ${hm(kstMinutes(ms))}`; };
const lenKo = m => (m % 60 ? (m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`) : `${m / 60}시간`);
const pick = e => ({ id: e.id, title: e.title, start: e.start, end: e.end, ...(e.source ? { imported: e.source.name ?? '다른 캘린더' } : {}) });
const reply = (text, extra = {}) => ({ reply: text, chips: [], blocks: [], ...extra });

/**
 * 말 속 낱말로 일정을 찾아요. 다가오는 60일과 지난 7일, 날짜를 말했으면 그날만.
 * 낱말이 많이 겹칠수록 앞에, 같으면 가까운 일정 먼저.
 */
export function findEvents(events, { query, filter, at: atTime }, nowMs) {
  const from = filter ? Date.parse(`${filter.from}T00:00:00+09:00`) : nowMs - 7 * DAY;
  const to = filter ? Date.parse(`${filter.to}T00:00:00+09:00`) + DAY : nowMs + 60 * DAY;
  let list = events.filter(e => Date.parse(e.end ?? e.start) > from && Date.parse(e.start) < to);
  if (atTime) list = list.filter(e => kstMinutes(Date.parse(e.start)) === atTime.minutes);
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(w => w.length >= 1).map(w => w.replace(/님$/, ''));
  if (words.length) {
    const scored = list.map(e => {
      const hay = [e.title, e.counterpart, e.location].filter(Boolean).join(' ').toLowerCase();
      return { e, s: words.filter(w => w && hay.includes(w)).length };
    }).filter(x => x.s > 0);
    const best = Math.max(0, ...scored.map(x => x.s));
    list = scored.filter(x => x.s === best).map(x => x.e);
  } else if (!filter && !atTime) return [];
  const dist = e => Math.abs(Date.parse(e.start) - nowMs) + (Date.parse(e.start) < nowMs ? 30 * DAY : 0); // 지난 일정은 뒤로
  return list.sort((a, b) => dist(a) - dist(b));
}

/**
 * 기본 마침이 한 턴.
 * @param {object} o
 * @param {string} o.text
 * @param {object} o.schedule createSchedule 결과
 * @param {string} o.today 'YYYY-MM-DD'(한국)
 * @param {number} o.now
 * @param {object|null} [o.ask] 앞 턴에서 물어본 초안
 * @param {(run: object) => object|null} [o.eventsBlock] 일정 목록 카드 만들기
 * @returns {{ reply: string, chips: string[], blocks: object[], draft?: object, ask?: object, call?: string }}
 */
export function ruleTurn({ text, schedule, today, now, ask = null, eventsBlock = null }) {
  const p = parse(text, { today, ask });
  const all = schedule.listEvents(new Date(now - 400 * DAY).toISOString(), new Date(now + 400 * DAY).toISOString());
  const listCard = (from, to) => {
    const fromIso = `${from}T00:00:00+09:00`, toIso = new Date(Date.parse(`${to}T00:00:00+09:00`) + DAY).toISOString();
    const events = schedule.listEvents(fromIso, toIso);
    return { events, block: eventsBlock ? eventsBlock({ input: { from: fromIso, to: toIso }, output: { events } }, schedule.pending()) : null };
  };

  switch (p.intent) {
    case 'crisis':
      return reply('많이 힘드시군요. 지금 바로 이야기 나눌 수 있는 곳이 있어요. 자살예방상담전화 109(24시간)로 전화해 주세요.', { call: '109' });
    case 'help':
      return reply('기본 마침이는 일정만 도와드려요. 이렇게 말해 보세요.\n- 보기: "오늘 일정", "다음 주 수요일 일정"\n- 넣기: "내일 오후 3시 김대표 미팅 추가"\n- 옮기기: "김대표 미팅 4시로 옮겨줘"\n- 지우기: "치과 일정 지워줘"\n빈 시간 찾기, 미팅 조언, 궁합 맞춘 시간은 똑똑한 마침이(유료)가 해요.', { chips: [...BASIC_CHIPS.slice(0, 3)] });
    case 'smart':
      return reply('미팅 조언과 복장은 일정을 누르면 나오는 미팅 카드에서 볼 수 있어요. 기본 마침이는 일정 보기·넣기·옮기기·지우기를 해요.', { chips: ['다음 일정', '오늘 일정'], upsell: true });
    case 'unknown':
      return reply('기본 마침이는 일정 보기·넣기·옮기기·지우기만 알아들어요. 아래처럼 말해 주세요.', { chips: [...BASIC_CHIPS], upsell: true });
    case 'list': {
      const { events, block } = listCard(p.period.from, p.period.to);
      return reply(events.length ? `${p.period.label} 일정 ${events.length}건이에요.` : `${p.period.label}은 비어 있어요.`, { blocks: block ? [block] : [], chips: events.length ? [] : ['내일 오후 3시 미팅 추가'] });
    }
    case 'next': {
      const e = all.find(x => Date.parse(x.end ?? x.start) > now);
      if (!e) return reply('앞으로 잡힌 일정이 없어요.', { chips: ['내일 오후 3시 미팅 추가'] });
      const d = kstDate(Date.parse(e.start));
      const { block } = listCard(d, d);
      return reply(`다음 일정은 ${whenKo(e.start)} '${e.title}'이에요.`, { blocks: block ? [block] : [] });
    }
    case 'create': {
      if (p.range) return reply(`${p.dateLabel} 중 어느 날에 넣을까요? 예: "수요일 오후 3시 ${p.title || '미팅'}"`);
      if (!p.title) return reply('무슨 일정인지 알려 주세요. 예: "김대표 미팅"', { ask: { ...p, need: 'title' } });
      if (p.time == null) return reply(`'${p.title}'은 몇 시에 넣을까요?`, { ask: { ...p, need: 'time' }, chips: ['오전 10시', '오후 2시', '오후 4시'] });
      let date = p.date;
      if (!date) { date = today; if (Date.parse(startOf(today, p.time)) < now) date = iso(at(today) + DAY); }
      const start = startOf(date, p.time), end = new Date(Date.parse(start) + p.duration * 60e3).toISOString();
      if (Date.parse(start) < now - DAY) return reply('지난 날짜에는 넣지 않아요. 날짜를 다시 알려 주세요.');
      const conflicts = all.filter(e => e.busy !== false && Date.parse(e.start) < Date.parse(end) && Date.parse(start) < Date.parse(e.end)).map(e => e.title);
      return reply(conflicts.length ? `다른 일정과 시간이 겹쳐요. 그래도 넣으려면 넣기를 눌러 주세요.` : '맞으면 넣기를 눌러 주세요.', { draft: { action: 'create', title: p.title.slice(0, 100), start, durationMinutes: p.duration, options: [{ title: p.title.slice(0, 100), start, end, conflicts }] } });
    }
    case 'delete':
    case 'move':
    case 'update': {
      const found = findEvents(all, p, now);
      if (!found.length) return reply(p.query ? `'${p.query}' 일정을 찾지 못했어요. 일정 제목에 들어간 낱말로 다시 말해 주세요.` : '어떤 일정인지 알려 주세요. 예: "치과 일정 지워줘"', { chips: ['이번 주 일정'] });
      const mine = found.filter(e => !e.source), imported = found.filter(e => e.source);
      if (!mine.length) return reply(`'${imported[0].title}'은 ${imported[0].source.name ?? '다른 캘린더'}에서 가져온 일정이라 그 캘린더에서 바꿔 주세요.`);
      const targets = mine.slice(0, MAX_OPTIONS);
      if (p.intent === 'delete') {
        return reply(targets.length > 1 ? `'${p.query || '그날'}' 일정이 ${mine.length}개예요. 지울 일정을 골라 주세요.` : '맞으면 지우기를 눌러 주세요. 지운 뒤에도 잠깐 되살릴 수 있어요.', { draft: { action: 'delete', options: targets.map(pick) } });
      }
      if (p.intent === 'update') {
        return reply(targets.length > 1 ? '어느 일정의 제목을 바꿀까요?' : '맞으면 바꾸기를 눌러 주세요.', { draft: { action: 'update', title: p.title, options: targets.map(e => ({ ...pick(e), newTitle: p.title })) } });
      }
      if (p.date == null && p.time == null && p.duration == null) return reply(`'${targets[0].title}'을 언제로 옮길까요? 예: "${targets[0].title} 금요일 오후 4시로 옮겨줘"`);
      const opts = targets.map(e => {
        const s0 = Date.parse(e.start), len = Math.round((Date.parse(e.end) - s0) / 60e3);
        const minutes = p.time ?? kstMinutes(s0), date = p.date ?? kstDate(s0), duration = p.duration ?? len;
        const start = startOf(date, minutes), end = new Date(Date.parse(start) + duration * 60e3).toISOString();
        const conflicts = all.filter(x => x.id !== e.id && x.busy !== false && Date.parse(x.start) < Date.parse(end) && Date.parse(start) < Date.parse(x.end)).map(x => x.title);
        return { ...pick(e), to: { start, end }, durationMinutes: duration, conflicts };
      });
      return reply(opts.length > 1 ? '어느 일정을 옮길까요?' : `${whenKo(opts[0].to.start)}로 옮겨요. 맞으면 옮기기를 눌러 주세요.`, { draft: { action: 'move', options: opts } });
    }
    default:
      return reply('다시 한 번 말해 주세요.', { chips: [...BASIC_CHIPS] });
  }
}
