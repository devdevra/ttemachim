// iCalendar(.ics, RFC 5545) 일정을 때마침 일정으로 바꿉니다. 읽기만 하고, 원래 캘린더는 건드리지 않습니다.
// 반복 일정 펼치기와 VTIMEZONE 해석은 ical.js(Mozilla, MPL-2.0)에 맡기고,
// 시간대 정의가 빠진 TZID는 Intl(IANA 이름)로, 시간대가 아예 없는 시각은 한국 시간으로 봅니다.
import ICAL from 'ical.js';

export const KST = 'Asia/Seoul';
export const MAX_EVENTS = 500;
const MAX_STEPS = 5000; // 반복 하나를 펼칠 때 넘기지 않는 횟수(무한 반복 방지)
const TITLE_MAX = 120;

/** 그 시간대에서 utcMs 순간의 UTC 차이(ms). 이름을 모르면 null */
function offsetAt(utcMs, tz) {
  let f;
  try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return null; }
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000;
}
/** 그 시간대의 벽시계 시각 → UTC ms */
export function zonedToUtc(y, mo, d, h, mi, s, tz) {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = offsetAt(wall, tz);
  if (off == null) { tz = KST; off = offsetAt(wall, tz); }
  let t = wall - off;
  const off2 = offsetAt(t, tz); // 서머타임 경계 보정
  if (off2 !== off) t = wall - off2;
  return t;
}

/** ICAL.Time → { ms, allDay } */
function toUtc(time, tzidParam) {
  if (time.isDate) return { ms: zonedToUtc(time.year, time.month, time.day, 0, 0, 0, KST), allDay: true };
  const zone = time.zone;
  if (zone && zone.tzid && zone !== ICAL.Timezone.localTimezone) return { ms: time.toUnixTime() * 1000, allDay: false };
  const f = [time.year, time.month, time.day, time.hour, time.minute, time.second];
  return { ms: zonedToUtc(...f, tzidParam || KST), allDay: false };
}

const tzidOf = (comp, prop) => comp.getFirstProperty(prop)?.getParameter('tzid') ?? null;
const clean = s => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, TITLE_MAX);

/**
 * .ics 글 → 기간 [from, to) 안의 일정 목록. 깨진 파일이면 Error.
 * 반환: { name, events: [{ extId, title, start, end, allDay, busy }], truncated }
 */
export function parseIcs(text, { from, to, max = MAX_EVENTS } = {}) {
  if (typeof text !== 'string' || !/BEGIN:VCALENDAR/i.test(text)) throw new Error('iCalendar(.ics) 형식이 아니에요. 캘린더 화면 주소가 아니라 iCal(.ics) 주소인지 확인해 주세요.');
  let root;
  try { root = new ICAL.Component(ICAL.parse(text)); } catch { throw new Error('캘린더 파일을 읽지 못했어요.'); }
  const cal = root.name === 'vcalendar' ? root : root.getFirstSubcomponent('vcalendar');
  if (!cal) throw new Error('캘린더 파일을 읽지 못했어요.');
  ICAL.TimezoneService.reset();
  for (const tz of cal.getAllSubcomponents('vtimezone')) { try { ICAL.TimezoneService.register(tz); } catch { /* 이상한 정의는 건너뜀 */ } }

  const t0 = Date.parse(from), t1 = Date.parse(to);
  const byUid = new Map();
  for (const v of cal.getAllSubcomponents('vevent')) {
    const uid = String(v.getFirstPropertyValue('uid') ?? '') || `nouid-${byUid.size}`;
    const g = byUid.get(uid) ?? { master: null, exceptions: [] };
    if (v.hasProperty('recurrence-id')) g.exceptions.push(v); else g.master = v;
    byUid.set(uid, g);
  }

  const out = [];
  const add = (uid, item, comp, startTime, endTime, key = null) => {
    if (String(comp.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    const s = toUtc(startTime, tzidOf(comp, 'dtstart'));
    let e = endTime ? toUtc(endTime, tzidOf(comp, 'dtend') ?? tzidOf(comp, 'dtstart')) : null;
    let endMs = e ? e.ms : s.ms + (s.allDay ? 864e5 : 0);
    if (!(endMs >= s.ms)) endMs = s.ms;
    if (!(s.ms < t1 && (endMs > t0 || (endMs === s.ms && s.ms >= t0)))) return;
    const start = new Date(s.ms).toISOString();
    out.push({
      extId: `${uid}|${key ?? start}`, // 반복 회차는 원래 시각으로 묶어서, 옮겨도 고른 자리 성격이 남게
      title: clean(item.summary) || '(제목 없음)',
      start, end: new Date(endMs).toISOString(), allDay: s.allDay,
      busy: !s.allDay && String(comp.getFirstPropertyValue('transp') ?? '').toUpperCase() !== 'TRANSPARENT'
    });
  };

  for (const [uid, g] of byUid) {
    if (!g.master) { // 원본 없이 바뀐 회차만 있는 경우
      for (const x of g.exceptions) { const ev = new ICAL.Event(x); add(uid, ev, x, ev.startDate, ev.endDate); }
      continue;
    }
    const ev = new ICAL.Event(g.master);
    for (const x of g.exceptions) { try { ev.relateException(x); } catch { /* 짝이 안 맞는 예외는 무시 */ } }
    if (!ev.startDate) continue;
    if (!ev.isRecurring()) { add(uid, ev, g.master, ev.startDate, ev.endDate); continue; }
    const it = ev.iterator();
    for (let n = 0, t; n < MAX_STEPS && (t = it.next()); n++) {
      const d = ev.getOccurrenceDetails(t);
      const item = d.item, comp = item.component;
      if (toUtc(d.startDate, tzidOf(comp, 'dtstart')).ms >= t1) break;
      add(uid, item, comp, d.startDate, d.endDate, new Date(toUtc(d.recurrenceId ?? t, tzidOf(g.master, 'dtstart')).ms).toISOString());
    }
  }
  out.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  const name = clean(cal.getFirstPropertyValue('x-wr-calname')) || null;
  return { name, events: out.slice(0, max), truncated: out.length > max };
}
