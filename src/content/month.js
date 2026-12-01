// 이번 달 흐름: 일정 탭이 쓰는 합·충 표시와 신년운세가 쓰는 절기 달 묶음을 한 달치로 모읍니다.
// 새 규칙은 없습니다. 근거와 설명: 3단계 설계 문서 "이번 달 흐름".
import { fourPillars, solarMonthAt } from '../engine/pillars.js';
import { natalChart, tenGod } from '../engine/chart.js';
import { personalToday } from './today.js';
import { MONTH_WORD } from './fortune.js';
import { groupOfGod, monthReason } from './reason.js';
import { kstParts } from './meeting.js';

const kstDate = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dow = date => new Date(`${date}T00:00:00Z`).getUTCDay();
export const MAX_WATCH = 5, MAX_OPEN = 3;

/**
 * @param {object} birth 계산용 프로필
 * @param {string} ym 'YYYY-MM'
 * @param {object[]} events 그 달에 걸친 일정
 * @param {string} today 'YYYY-MM-DD'
 * @param {(date: string) => string|null} holidayName 공휴일 이름(없으면 null)
 */
export function monthFlow(birth, ym, events, today, holidayName = () => null) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) throw new RangeError('달을 YYYY-MM으로 주세요.');
  const first = `${ym}-01`;
  const [y, m] = ym.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = `${ym}-${String(n).padStart(2, '0')}`;
  const dayStem = natalChart(birth).dayMaster.stem;

  // 절기 달: 이 달에 걸친 한두 개
  const terms = [];
  let at = solarMonthAt(Date.parse(`${first}T12:00:00+09:00`));
  for (;;) {
    const from = kstDate(at.termStartMs);
    const mid = kstDate((at.termStartMs + at.termEndMs) / 2);
    const pillar = fourPillars({ date: mid }).month;
    const group = groupOfGod(tenGod(dayStem, pillar.stem));
    terms.push({ from: from < first ? first : from, changes: from > first, pillar: pillar.ko, group, word: MONTH_WORD[group], line: monthReason(group) });
    if (kstDate(at.termEndMs) > last) break;
    at = solarMonthAt(at.termEndMs + 1000);
  }

  const good = [], caution = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const rel = personalToday(birth, d).relation;
    if (rel === 'hap') good.push(d); else if (rel === 'chung') caution.push(d);
  }

  const byDate = new Map();
  for (const e of events) {
    if (e.busy === false || e.allDay) continue;
    const d = kstParts(e.start).date;
    if (d < first || d > last) continue;
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(e);
  }
  // 챙길 일정: 바뀌기 쉬운 날에 잡힌, 오늘 이후의 일정
  const watch = caution.filter(d => d >= today).flatMap(d => (byDate.get(d) ?? []).map(e => ({ id: e.id, title: e.title, start: e.start, date: d })))
    .sort((a, b) => a.start.localeCompare(b.start)).slice(0, MAX_WATCH);
  // 비어 있는 좋은 날: 오늘 이후, 평일, 공휴일 아님, 일정 없음
  const open = good.filter(d => d >= today && dow(d) >= 1 && dow(d) <= 5 && !holidayName(d) && !byDate.has(d)).slice(0, MAX_OPEN);

  return { ym, first, last, today, terms, good, caution, watch, open };
}
