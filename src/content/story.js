// 스토리 스냅샷: 오늘 가장 중요한 자리(primary)와 지금 장면(scene)을 고르는 순수 함수.
// 규칙만 쓰고 AI는 쓰지 않습니다. 메모·체크리스트의 내용은 담지 않고 상태(있음/없음, 개수)만 담습니다.
// 근거: 1단계 설계 문서(때마침 1단계 설계: 스토리 스냅샷과 장면 판정).
import { inferMeta, kstParts, meetingAdvice, dailyBriefing } from './meeting.js';
import { personalToday } from './today.js';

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
export function buildStorySnapshot({ birth = null, events = [], personFor = () => null, pushSent = null, weather = null, weatherEnabled = false, setup = {}, now, prefs = {} }) {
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
    const person = birth ? personFor(e) : null;
    primary = { eventId: e.id ?? null, title: e.title, start: e.start, time: kstParts(e.start).time, pickedBy: primaryPick.pickedBy, advice: meetingAdvice(birth, e, person), todos: todoCount(e) };
  }

  const tf = events
    .filter(e => e?.start && !e.allDay && e.busy !== false && kstParts(e.start).date === tomorrow)
    .sort((a, b) => startMs(a) - startMs(b))[0];

  const missing = [];
  if (!birth) missing.push('birth');
  if (primaryPick && !primaryPick.event.personId && primaryPick.event.counterpart) missing.push('personBirth');
  if (!setup.calendar) missing.push('calendar');
  if (weatherEnabled && !weather) missing.push('weather');

  return {
    meta: { date, now: nowIso, scene: scene.scene, sceneReason: scene.reason, sceneEventId: scene.eventId },
    today: birth ? personalToday(birth, date) : null,
    primary,
    day: {
      events: dayEvents,
      free: brief.free ?? [], freeTip: brief.freeTip ?? null, alerts: brief.alerts ?? [],
      morningSent: !!pushSent?.morning,
      tomorrowFirst: tf ? { eventId: tf.id ?? null, title: tf.title, start: tf.start, time: kstParts(tf.start).time } : null
    },
    weather: weather ?? null,
    missing,
    prefs: { sajuVoice: ['more', 'some', 'work'].includes(prefs.sajuVoice) ? prefs.sajuVoice : 'some' }
  };
}
