// 공휴일 계산. 바깥 서비스를 부르지 않고 「관공서의 공휴일에 관한 규정」(대통령령 제36290호, 2026-05-11 시행본)의
// 제2조(공휴일)·제3조(대체공휴일)와 음력 계산(src/engine/lunar.js, 한국천문연구원 기준)으로 구합니다.
//  - 선거일(제2조 10의2)과 정부가 수시로 정하는 날(11호)은 계산할 수 없어 빠집니다.
//  - 규정이 2026년 5월에 바뀌어(노동절·제헌절) 그 전 날짜는 답하지 않습니다.
// 검증: test/holidays.test.js가 한국천문연구원 2027년 표(24일)와 맞춰 봅니다.
import { lunarToSolar, LUNAR_END_YEAR } from '../engine/lunar.js';

export const HOLIDAYS_FROM = '2026-05-11';
const DAY = 864e5;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const ms = d => Date.parse(`${d}T00:00:00Z`);
const dow = d => new Date(ms(d)).getUTCDay();
const next = (d, n = 1) => iso(ms(d) + n * DAY);

// kind: 'ss' = 토·일과 겹치면 대체(국경일, 부처님 오신 날, 노동절, 어린이날, 기독탄신일), 's' = 일요일만(설·추석), '' = 대체 없음
const FIXED = [
  ['01-01', '1월 1일', ''], ['03-01', '3·1절', 'ss'], ['05-01', '노동절', 'ss'], ['05-05', '어린이날', 'ss'], ['06-06', '현충일', ''],
  ['07-17', '제헌절', 'ss'], ['08-15', '광복절', 'ss'], ['10-03', '개천절', 'ss'], ['10-09', '한글날', 'ss'], ['12-25', '기독탄신일', 'ss']
];

const cache = new Map();
/** 그 해의 공휴일 Map<'YYYY-MM-DD', 이름>. 대체공휴일은 '대체공휴일(어린이날)'처럼 붙습니다. */
export function holidaysOf(year) {
  if (cache.has(year)) return cache.get(year);
  const base = []; // [date, name, kind]
  for (const [md, name, kind] of FIXED) base.push([`${year}-${md}`, name, kind]);
  if (year <= LUNAR_END_YEAR) {
    try {
      const seol = lunarToSolar({ year, month: 1, day: 1 });
      base.push([next(seol, -1), '설날 연휴', 's'], [seol, '설날', 's'], [next(seol), '설날 연휴', 's']);
      base.push([lunarToSolar({ year, month: 4, day: 8 }), '부처님 오신 날', 'ss']);
      const chu = lunarToSolar({ year, month: 8, day: 15 });
      base.push([next(chu, -1), '추석 연휴', 's'], [chu, '추석', 's'], [next(chu), '추석 연휴', 's']);
    } catch { /* 음력 표 범위 밖이면 양력 공휴일만 */ }
  }
  base.sort((a, b) => a[0].localeCompare(b[0]));
  const names = new Map();
  for (const [d, name] of base) names.set(d, names.has(d) ? `${names.get(d)}·${name}` : name);
  const count = new Map();
  for (const [d] of base) count.set(d, (count.get(d) ?? 0) + 1);
  const isHoliday = d => dow(d) === 0 || names.has(d);
  const label = n => n.replace(' 연휴', '');
  for (const [d, name, kind] of base) {
    if (!kind) continue;
    const w = dow(d);
    const hit = (kind === 'ss' && (w === 0 || w === 6)) || (kind === 's' && w === 0) || (w !== 0 && w !== 6 && count.get(d) > 1);
    if (!hit) continue;
    // 그 공휴일 다음의 첫 번째 비공휴일. 토요일이면 그다음 비공휴일(제3조 3항). 이미 대체공휴일인 날도 건너뜁니다(2항).
    let s = next(d);
    while (isHoliday(s) || dow(s) === 6) s = next(s);
    if (s.slice(0, 4) === String(year)) names.set(s, `대체공휴일(${label(name)})`);
    if (count.get(d) > 1) count.set(d, 1); // 평일에 둘이 겹친 날은 대체일 하나만
  }
  const out = new Map([...names].filter(([d]) => d >= HOLIDAYS_FROM).sort((a, b) => a[0].localeCompare(b[0])));
  cache.set(year, out);
  return out;
}
/** 날짜 하나의 공휴일 이름. 없으면 null */
export const holidayName = date => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? holidaysOf(Number(date.slice(0, 4))).get(date) ?? null : null);
