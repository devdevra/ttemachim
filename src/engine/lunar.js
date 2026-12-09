// 한국 음력 ↔ 양력. 표(lunar-data.js)는 scripts/gen-lunar.mjs가 천문 계산으로 만들고,
// test/lunar.test.js가 한국천문연구원(KASI) 기준 라이브러리와 1900-01-31~2050-12-31 모든 날을 비교합니다.
import { LUNAR, LUNAR_START_YEAR, LUNAR_END_YEAR } from './lunar-data.js';

export { LUNAR_START_YEAR, LUNAR_END_YEAR };
const DAY = 864e5;
const iso = dn => new Date(dn * DAY).toISOString().slice(0, 10);
const dayNo = date => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };

/** 음력 해의 달 목록: [{ month, leap, length, start(날 번호) }] */
export function lunarMonths(year) {
  const row = LUNAR[year - LUNAR_START_YEAR];
  if (!Number.isInteger(year) || !row) throw new RangeError(`음력은 ${LUNAR_START_YEAR}~${LUNAR_END_YEAR}년만 지원해요.`);
  const [start, leap, bits] = row;
  const out = []; let at = start, i = 0;
  for (let m = 1; m <= 12; m++) {
    for (const isLeap of leap === m ? [false, true] : [false]) {
      const length = (bits >> i) & 1 ? 30 : 29;
      out.push({ month: m, leap: isLeap, length, start: at });
      at += length; i++;
    }
  }
  return out;
}

/** 그해 윤달(없으면 0) */
export const leapMonthOf = year => { lunarMonths(year); return LUNAR[year - LUNAR_START_YEAR][1]; };

/** 그달 길이(29나 30). 없는 윤달이면 RangeError */
export function monthLength(year, month, leap = false) {
  const m = lunarMonths(year).find(x => x.month === month && x.leap === !!leap);
  if (!m) throw new RangeError(leap ? `${year}년에는 윤${month}월이 없어요.` : '달은 1~12 사이여야 해요.');
  return m.length;
}

/** 음력 → 양력 'YYYY-MM-DD' */
export function lunarToSolar({ year, month, day, leap = false }) {
  const len = monthLength(year, month, leap);
  if (!Number.isInteger(day) || day < 1 || day > len) throw new RangeError(`${leap ? '윤' : ''}${month}월은 ${len}일까지 있어요.`);
  return iso(lunarMonths(year).find(x => x.month === month && x.leap === !!leap).start + day - 1);
}

/** 양력 'YYYY-MM-DD' → 음력 { year, month, day, leap } */
export function solarToLunar(date) {
  const dn = dayNo(date);
  let y = new Date(dn * DAY).getUTCFullYear();
  if (!LUNAR[y - LUNAR_START_YEAR] || dn < LUNAR[y - LUNAR_START_YEAR][0]) y -= 1;
  const ms = lunarMonths(y);
  const m = ms.findLast(x => x.start <= dn);
  if (!m || dn >= m.start + m.length) throw new RangeError('지원 범위 밖의 날짜예요.');
  return { year: y, month: m.month, day: dn - m.start + 1, leap: m.leap };
}

/** 화면용 '음력 1990년 4월 21일', 윤달이면 '음력 2023년 윤2월 1일' */
export const lunarLabel = l => `음력 ${l.year}년 ${l.leap ? '윤' : ''}${l.month}월 ${l.day}일`;
