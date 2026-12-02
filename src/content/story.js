// 스토리 스냅샷: 오늘 가장 중요한 자리(primary)와 지금 장면(scene)을 고르는 순수 함수.
// 규칙만 쓰고 AI는 쓰지 않습니다. 메모·체크리스트의 내용은 담지 않고 상태(있음/없음, 개수)만 담습니다.
// 근거: 1단계 설계 문서(때마침 1단계 설계: 스토리 스냅샷과 장면 판정).
import { inferMeta, kstParts, meetingAdvice, dailyBriefing } from './meeting.js';
import { personalToday, THEMES } from './today.js';

const DRESS_RANK = { casual: 0, smart: 1, formal: 2 };
const MIN = 60e3;
export const SCENES = ['pre_meeting', 'in_meeting', 'post_meeting', 'evening', 'empty_day', 'morning'];
export const IMMINENT_MIN = 30;
export const SOON_MIN = 60;
export const POST_WINDOW_MIN = 120;
export const EVENING_HOUR = 17;

const startMs = e => Date.parse(e.start);
const endMs = e => Date.parse(e.end ?? e.start);
const kstHour = ms => new Date(ms + 9 * 3600e3).getUTCHours();

/** 장면과 자리 판정에 쓰는 오늘 일정: 그날(한국 날짜) 시작, 하루 종일·'한가함' 아님. 시작 순. */
export function todayTimed(events, now) {
  const date = kstParts(new Date(now).toISOString()).date;
  return events
    .filter(e => e && e.start && !e.allDay && e.busy !== false && kstParts(e.start).date === date)
    .sort((a, b) => startMs(a) - startMs(b) || String(a.id ?? '').localeCompare(String(b.id ?? '')));
}

const hasPerson = e => !!(e.personId || e.counterpart);
// 비교 기준. 앞에서부터 처음 갈리는 기준이 pickedBy가 됩니다.
const RULES = [
  ['pinned', e => (e.pinned === true ? 1 : 0)],
  ['dress', e => DRESS_RANK[inferMeta(e).dress]],
  ['person', e => (hasPerson(e) ? 1 : 0)],
  ['kind', e => (inferMeta(e).kind !== 'internal' ? 1 : 0)],
  ['time', e => -startMs(e)]
];

/**
 * 오늘 가장 중요한 자리. 아직 끝나지 않은 오늘 일정 중에서 고릅니다.
 * @returns {{ event: object, pickedBy: 'pinned'|'dress'|'person'|'kind'|'time' } | null}
 */
export function pickPrimary(events, now) {
  const list = todayTimed(events, now).filter(e => endMs(e) > now);
  if (!list.length) return null;
  const cmp = (a, b) => { for (const [, f] of RULES) { const d = f(b) - f(a); if (d) return d; } return 0; };
  const sorted = [...list].sort(cmp);
  const top = sorted[0];
  if (top.pinned === true) return { event: top, pickedBy: 'pinned' };
  if (sorted.length === 1) return { event: top, pickedBy: 'time' };
  const second = sorted[1];
  const by = RULES.find(([, f]) => f(top) !== f(second))?.[0] ?? 'time';
  return { event: top, pickedBy: by };
}

/**
 * 지금 장면. 위에서부터 처음 맞는 것.
 * @returns {{ scene: string, reason: string, eventId: string|null }}
 */
export function sceneOf(events, primary, now) {
  const list = todayTimed(events, now);
  const pick = (scene, reason, e = null) => ({ scene, reason, eventId: e?.id ?? null });
  const imminent = list.find(e => startMs(e) > now && startMs(e) - now <= IMMINENT_MIN * MIN);
  if (imminent) return pick('pre_meeting', 'imminent', imminent);
  const during = list.filter(e => startMs(e) <= now && now < endMs(e)).at(-1);
  if (during) return pick('in_meeting', 'during', during);
  const recent = list
    .filter(e => endMs(e) <= now && now - endMs(e) <= POST_WINDOW_MIN * MIN && !e.after && !e.afterSkip)
    .sort((a, b) => endMs(b) - endMs(a))[0];
  if (recent) return pick('post_meeting', 'no_memo', recent);
  const p = primary?.event ?? primary ?? null;
  if (p && startMs(p) > now && startMs(p) - now <= SOON_MIN * MIN) return pick('pre_meeting', 'primary_soon', p);
  if (list.length && !list.some(e => endMs(e) > now) && kstHour(now) >= EVENING_HOUR) return pick('evening', 'day_done');
  if (!list.length) return pick('empty_day', 'no_events');
  return pick('morning', 'default');
}

const memoState = e => (e.after ? 'saved' : e.afterSkip ? 'skipped' : 'none');
const todoCount = e => { const t = Array.isArray(e.todos) ? e.todos : []; return { total: t.length, done: t.filter(x => x?.done === true).length }; };

/**
 * 화면·알림 문장이 쓸 하루 이야기 한 장.
 * @param {object} o
 * @param {object|null} o.birth 내 사주 입력값
 * @param {object[]} o.events 오늘과 내일 일정
 * @param {(e:object)=>object|null} [o.personFor] 일정의 상대
 * @param {object|null} [o.pushSent] push:sent 문서 { morning, ev }
 * @param {object|null} [o.weather]
 * @param {object} [o.setup] { calendar: boolean }
 * @param {number} o.now 밀리초
 */
export function buildStorySnapshot({ birth = null, events = [], personFor = () => null, pushSent = null, weather = null, weatherEnabled = false, setup = {}, now, prefs = {}, acts = null, weekEvents = null }) {
  const nowIso = new Date(now).toISOString();
  const { date } = kstParts(nowIso);
  const tomorrow = kstParts(new Date(now + 864e5).toISOString()).date;
  const primaryPick = pickPrimary(events, now);
  const scene = sceneOf(events, primaryPick, now);
  const brief = dailyBriefing(birth, events, date, personFor);
  const sent = pushSent?.ev ?? {};

  const dayEvents = events
    .filter(e => e?.start && kstParts(e.start).date === date)
    .sort((a, b) => startMs(a) - startMs(b))
    .map(e => {
      const meta = inferMeta(e);
      const status = e.allDay ? 'allday' : endMs(e) <= now ? 'ended' : startMs(e) <= now ? 'now' : 'upcoming';
      return {
        id: e.id ?? null, title: e.title, start: e.start, end: e.end ?? null, time: kstParts(e.start).time,
        allDay: !!e.allDay, busy: e.busy !== false, kind: meta.kind, dress: meta.dress, pinned: e.pinned === true,
        person: hasPerson(e), status, memo: memoState(e), todos: todoCount(e), preSent: !!sent[`${e.id ?? ''}|${e.start}`]
      };
    });

  let primary = null;
  if (primaryPick) {
    const e = primaryPick.event;
    const person = personFor(e);
    primary = { eventId: e.id ?? null, title: e.title, start: e.start, time: kstParts(e.start).time, pickedBy: primaryPick.pickedBy, advice: meetingAdvice(birth, e, person), todos: todoCount(e) };
  }

  const tf = events
    .filter(e => e?.start && !e.allDay && e.busy !== false && kstParts(e.start).date === tomorrow)
    .sort((a, b) => startMs(a) - startMs(b))[0];

  // 장면이 가리키는 일정(미팅 전·중·후, 아침이면 오늘의 자리)
  let focus = null;
  const fe = scene.eventId ? events.find(e => e.id === scene.eventId) : scene.scene === 'morning' ? primaryPick?.event : null;
  if (fe) focus = fe === primaryPick?.event && primary ? primary : { eventId: fe.id ?? null, title: fe.title, start: fe.start, time: kstParts(fe.start).time, advice: meetingAdvice(birth, fe, personFor(fe)), todos: todoCount(fe) };
  if (focus) focus = { ...focus, end: fe.end ?? null, counterpart: fe.counterpart ?? null };

  const missing = [];
  if (!birth) missing.push('birth');
  if (primaryPick && !primaryPick.event.personId && primaryPick.event.counterpart) missing.push('personBirth');
  if (!setup.calendar) missing.push('calendar');
  if (weatherEnabled && !weather) missing.push('weather');

  const snap = {
    meta: { date, now: nowIso, scene: scene.scene, sceneReason: scene.reason, sceneEventId: scene.eventId },
    today: birth ? personalToday(birth, date) : null,
    primary,
    focus,
    day: {
      events: dayEvents,
      free: brief.free ?? [], freeTip: brief.freeTip ?? null, alerts: brief.alerts ?? [],
      outfit: brief.outfit ? { line: brief.outfit.line, short: brief.cards.find(c => c.eventId === brief.outfit.basedOn?.eventId)?.outfit.line ?? brief.outfit.line, hex: brief.outfit.accent?.hex ?? null, eventId: brief.outfit.basedOn?.eventId ?? null } : null,
      morningSent: !!pushSent?.morning,
      tomorrowFirst: tf ? { eventId: tf.id ?? null, title: tf.title, start: tf.start, time: kstParts(tf.start).time } : null
    },
    weather: weather ?? null,
    missing,
    prefs: { sajuVoice: SAJU_VOICES.includes(prefs?.sajuVoice) ? prefs.sajuVoice : 'some' }
  };
  snap.line = storyLine(snap);
  // 재방문 장치(7단계): 하루 한 가지 행동, 했어요/못 했어요, 다음 날 되짚기, 일요일 이번 주 이야기. 점수·연속 기록은 없어요.
  const yesterday = kstParts(new Date(now - 864e5).toISOString()).date;
  snap.acts = { today: actOf(acts?.[date]), yesterday: actOf(acts?.[yesterday]) };
  snap.ask = askOf(snap, date, yesterday);
  snap.recall = snap.ask ? null : recallOf(snap);
  snap.week = weekEvents ? weekStory(weekEvents, acts, now) : null;
  return snap;
}

const ACT_ANSWERS = ['done', 'skip'];
const actOf = r => (r && typeof r.text === 'string' ? { text: r.text, eventId: r.eventId ?? null, answer: ACT_ANSWERS.includes(r.answer) ? r.answer : null } : null);
/** 오늘 한 가지로 기록할 장면: 행동을 권하는 장면만(미팅 후·저녁·미팅 중은 묻거나 정리하는 장면). */
export const ACT_SCENES = new Set(['morning', 'pre_meeting', 'empty_day']);

/** 물어볼 한 가지: 저녁엔 오늘 것, 다음 날 아침엔 아직 답 안 한 어제 것. */
function askOf(snap, date, yesterday) {
  const { scene } = snap.meta;
  const t = snap.acts.today, y = snap.acts.yesterday;
  if (scene === 'evening' && t && !t.answer) return { date, when: 'today', text: t.text };
  if (scene !== 'evening' && y && !y.answer) return { date: yesterday, when: 'yesterday', text: y.text };
  return null;
}

/** 어제 답한 한 가지를 아침에 한 줄로 되짚어요. 못 했어도 탓하지 않아요. */
function recallOf(snap) {
  const y = snap.acts.yesterday;
  if (!y?.answer || !['morning', 'empty_day', 'pre_meeting'].includes(snap.meta.scene)) return null;
  return y.answer === 'done'
    ? variant(['어제 한 가지를 해 보셨어요. 오늘 것도 하나만 골랐어요.', '어제 한 가지는 해냈어요. 오늘도 한 가지만 볼게요.', '어제 권한 것을 해 보셨네요. 오늘 한 가지도 가볍게 가요.'], snap.meta.date)
    : variant(['어제 한 가지는 넘어가도 괜찮아요. 오늘 것만 봐요.', '어제는 바빴나 봐요. 오늘 한 가지만 챙겨 봐요.', '어제 것은 그냥 두고, 오늘 한 가지만 볼게요.'], snap.meta.date);
}

/** 일요일(한국 날짜)에만: 지난 7일 동안 마친 자리, 남긴 기록, 만난 사람, 해 본 한 가지. 개수만 셉니다. */
export function weekStory(events, acts, now) {
  const { date } = kstParts(new Date(now).toISOString());
  if (new Date(`${date}T00:00:00Z`).getUTCDay() !== 0) return null;
  const days = Array.from({ length: 7 }, (_, i) => kstParts(new Date(now - (6 - i) * 864e5).toISOString()).date);
  const inWeek = events.filter(e => e?.start && !e.allDay && e.busy !== false && days.includes(kstParts(e.start).date) && endMs(e) <= now);
  const people = new Set(inWeek.map(e => e.personId ?? (e.counterpart ? `c:${e.counterpart}` : null)).filter(Boolean));
  const asked = days.map(d => actOf(acts?.[d])).filter(Boolean);
  const out = { from: days[0], to: date, meetings: inWeek.length, memos: inWeek.filter(e => e.after).length, people: people.size, acts: asked.length, actsDone: asked.filter(a => a.answer === 'done').length };
  out.line = !out.meetings && !out.acts
    ? '이번 주는 조용했어요. 다음 주에 중요한 자리 하나를 먼저 넣어 보세요.'
    : out.memos
      ? `기록 ${out.memos}개가 쌓였어요. 다음에 같은 사람을 만날 때 꺼내 드려요.`
      : out.meetings ? '이번 주 자리에 한 줄씩 남겨 두면 다음 만남 때 꺼내 드려요.' : '다음 주에도 하루 한 가지만 챙겨 봐요.';
  return out;
}

// 문구 변주: 같은 장면이 이틀 내리 같은 틀로 나오지 않게 날짜로 돌려요(따로 저장하지 않음).
const dayNo = date => Math.floor(Date.parse(`${date}T00:00:00Z`) / 864e5);
export const variant = (list, date, salt = 0) => list[(((dayNo(date) + salt) % list.length) + list.length) % list.length];

export const SAJU_VOICES = ['more', 'some', 'work'];
/**
 * 문장 앞머리 "[오늘의 결]이라, ". 사주 말투 조절: more는 십신 이름까지, some은 주제만, work는 빼고 행동만.
 * @param {string|undefined} tenGod 그날 십신
 */
export function leadOf(tenGod, voice = 'some') {
  const th = tenGod && THEMES[tenGod]?.theme;
  if (!th || voice === 'work') return '';
  return voice === 'more' ? `${th}의 날(${tenGod})이라, ` : `${th}의 날이라, `;
}

// 일정 없는 날 한 가지: 오늘의 결(십신 묶음)마다. 아침 브리핑의 빈 시간 팁과 같은 말.
const EMPTY_TIP = {
  협력: '동료와 짧게 맞춰 보기 좋아요.', 경쟁: '동료와 짧게 맞춰 보기 좋아요.',
  표현: '아이디어를 적어 두기 좋아요.', 돌파: '아이디어를 적어 두기 좋아요.',
  기회: '미뤄 둔 정산을 끝내기 좋아요.', 실속: '미뤄 둔 정산을 끝내기 좋아요.',
  압박: '급한 요청에 대비해 여유를 남겨 두세요.', 신뢰: '급한 요청에 대비해 여유를 남겨 두세요.',
  준비: '자료 정리에 쓰기 좋아요.', 배움: '자료 정리에 쓰기 좋아요.'
};

/**
 * 오늘 탭 맨 위 한 문장. 틀: "[오늘의 결]이라, [시각·자리]에서는 [행동 하나]"
 * 사주는 이유, 일정은 무대, 행동은 하나만. 규칙과 문장 틀만 씁니다.
 * @returns {{ scene, eyebrow, text, short?, eventId, mood, action: null | { kind: 'open'|'after'|'birth'|'add', label }, act?: string|null }}
 */
export function storyLine(snap) {
  const { scene } = snap.meta;
  const t = snap.today, f = snap.focus;
  const lead = leadOf(t?.why?.tenGod, snap.prefs?.sajuVoice);
  const out = (eyebrow, text, extra = {}) => ({ scene, eyebrow, text, eventId: null, mood: t?.mood ?? 'calm', action: null, ...extra });
  const place = x => `${x.time} ${x.title}`;
  const left = x => (x.todos.total > x.todos.done ? ` 준비할 것이 ${x.todos.total - x.todos.done}개 남았어요.` : '');
  const advise = x => (x.advice.attitude ? `${lead}${place(x)}에서는 ${x.advice.attitude}` : `${place(x)} 전에 ${x.advice.prep}`);
  // 일정 카드 안에 실을 때: 시각·제목이 카드에 이미 있으니 뺀 문장
  const adviseShort = x => (x.advice.attitude ? `${lead}${x.advice.attitude}` : x.advice.prep);

  const d = snap.meta.date;
  // 오늘 한 가지(행동만): 했어요/못 했어요로 되묻는 말
  const actOfEvent = x => x.advice.attitude ?? x.advice.prep ?? null;
  if (scene === 'pre_meeting' && f) return out('곧 시작해요', advise(f) + left(f), { short: adviseShort(f) + left(f), eventId: f.eventId, mood: f.advice.mood, action: { kind: 'open', label: '준비 보기' }, act: actOfEvent(f) });
  if (scene === 'in_meeting' && f) return out('지금', variant([`${f.title} 중이에요. 끝나면 어땠는지 한 줄만 남겨 주세요.`, `${f.title} 중이에요. 끝나고 떠오르는 것 하나만 적어 두세요.`, `${f.title} 중이에요. 마치면 기억할 말 한 줄만 남겨 주세요.`], d), { eventId: f.eventId, mood: 'calm' });
  if (scene === 'post_meeting' && f) {
    const who = f.advice.person?.name ?? f.counterpart;
    const next = who ? `다음에 ${who} 님을 만날 때` : '다음 비슷한 자리에서';
    return out('방금 끝난 자리', variant([`${f.title} 어땠나요? 한 줄 남겨 두면 ${next} 꺼내 드려요.`, `${f.title}, 기억할 말이 있었나요? 적어 두면 ${next} 꺼내 드려요.`, `${f.title} 끝났어요. 약속한 것 하나만 적어 두면 ${next} 꺼내 드려요.`], d), { eventId: f.eventId, mood: 'thinking', action: { kind: 'after', label: '한 줄 남기기' } });
  }
  if (scene === 'morning' && f) return out(snap.primary?.pickedBy === 'pinned' ? '내가 고른 오늘의 자리' : '오늘의 자리', advise(f) + left(f), { short: adviseShort(f) + left(f), eventId: f.eventId, mood: f.advice.mood, action: { kind: 'open', label: '자리 카드 보기' }, act: actOfEvent(f) });
  if (scene === 'evening') {
    const done = snap.day.events.filter(e => !e.allDay && e.busy && e.status === 'ended');
    const open = done.filter(e => e.memo === 'none').length;
    const tf = snap.day.tomorrowFirst;
    const tail = tf ? `내일은 ${tf.time} ${tf.title}부터예요.` : '내일은 아직 비어 있어요.';
    const head = variant([`오늘 자리 ${done.length}개를 마쳤어요.`, `수고했어요. 오늘 자리 ${done.length}개가 끝났어요.`, `오늘 자리 ${done.length}개를 잘 지나왔어요.`], d);
    return out('오늘 정리', `${head} ${open ? `기록이 없는 자리가 ${open}개 있어요. ` : ''}${tail}`, { eventId: tf?.eventId ?? null, mood: 'sleepy', action: tf ? { kind: 'open', label: '내일 자리 보기' } : null });
  }
  // 빈 날(또는 남은 일정 없는 낮)
  // 생일이 없으면: 일정이 없을 땐 중요한 미팅 하나부터(첫 실행 순서), 일정이 있으면 생일을 권해요.
  if (!t) return scene === 'empty_day'
    ? out('처음이라면', '가장 중요한 미팅 하나를 넣어 보세요. 그 자리에 맞는 옷차림과 대화 한 줄을 바로 알려 드려요.', { action: { kind: 'add', label: '미팅 넣기' } })
    : out('오늘 할 한 가지', '생일을 넣으면 오늘에 맞는 한 가지를 알려 드려요.', { action: { kind: 'birth', label: '생일 넣기' } });
  const free = scene === 'empty_day' ? '일정 없는 오늘은' : '남은 시간은';
  const tip = EMPTY_TIP[t.theme] ?? EMPTY_TIP.준비;
  return out('오늘 할 한 가지', `${lead}${free} ${tip}`, { action: scene === 'empty_day' ? { kind: 'add', label: '일정 넣기' } : null, act: scene === 'empty_day' ? tip : null });
}
