// 때마침 계산 엔진 v4: 연주·월주·일주·시주.
// 연주와 월주는 절입 시각(천문 계산)과 실제 시점(UTC)을 비교하고, 일주와 시주는 선택한 시계(벽시계 또는 평균태양시)를 씁니다.
import { TERMS, TERM_START_YEAR, TERM_END_YEAR } from './terms-data.js';
import { seoulWallToUtc, seoulOffsetMinutes } from './korea-time.js';

export const STEMS = '甲乙丙丁戊己庚辛壬癸';
export const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
export const STEMS_KO = '갑을병정무기경신임계';
export const BRANCHES_KO = '자축인묘진사오미신유술해';
export const SEOUL_LONGITUDE = 126.978;
export const SUPPORTED = Object.freeze({ from: '1900-02-05', to: '2100-12-31' });

const mod = (n, m) => ((n % m) + m) % m;
const pillar = (s, b) => ({ stem: s, branch: b, hanja: STEMS[s] + BRANCHES[b], ko: STEMS_KO[s] + BRANCHES_KO[b] });

/** 그레고리력 날짜의 율리우스 적일(정오 기준 정수) */
export function julianDayNumber(y, m, d) {
  const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}

/** UTC 시점이 속한 사주 연도와 월 순번(인월=0 … 축월=11), 직전·다음 절입 시각 */
export function solarMonthAt(utcMs) {
  const sec = utcMs / 1000;
  let lo = 0, hi = TERMS.length - 1;
  if (sec < TERMS[1] || sec >= TERMS[hi]) throw new RangeError(`지원 범위(${SUPPORTED.from} ~ ${SUPPORTED.to}) 밖의 시점입니다.`);
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (TERMS[mid] <= sec) lo = mid; else hi = mid - 1; }
  const year = TERM_START_YEAR + Math.floor(lo / 12), k = lo % 12; // k=0 소한, 1 입춘 …
  return { sajuYear: k >= 1 ? year : year - 1, monthIndex: mod(k - 1, 12), termStartMs: TERMS[lo] * 1000, termEndMs: TERMS[lo + 1] * 1000 };
}

/**
 * 네 기둥 계산.
 * @param {object} input
 * @param {string} input.date 'YYYY-MM-DD' (한국 벽시계 날짜)
 * @param {string} [input.time] 'HH:MM'. 없으면 시주를 내지 않고 정오로 연·월·일주를 계산합니다.
 * @param {'midnight'|'zi23'} [input.dayRollover='midnight'] 일주가 바뀌는 시각. midnight=자정(야자시 구분), zi23=23시.
 * @param {'civil'|'meanSolar'} [input.clock='civil'] 일주·시주에 쓰는 시계. meanSolar=경도 기준 평균태양시.
 * @param {number} [input.longitude=126.978] meanSolar일 때 출생지 경도(동경 +).
 */
export function fourPillars({ date, time, dayRollover = 'midnight', clock = 'civil', longitude = SEOUL_LONGITUDE }) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!dm) throw new TypeError('date는 YYYY-MM-DD 형식이어야 합니다.');
  const tm = time == null || time === '' ? null : /^(\d{2}):(\d{2})$/.exec(time);
  if (time && !tm) throw new TypeError('time은 HH:MM 형식이어야 합니다.');
  const [y, mo, d] = [+dm[1], +dm[2], +dm[3]];
  const [h, mi] = tm ? [+tm[1], +tm[2]] : [12, 0];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) throw new RangeError('존재하지 않는 날짜나 시각입니다.');
  if (dayRollover !== 'midnight' && dayRollover !== 'zi23') throw new TypeError('dayRollover 값이 올바르지 않습니다.');
  if (clock !== 'civil' && clock !== 'meanSolar') throw new TypeError('clock 값이 올바르지 않습니다.');

  const utcMs = seoulWallToUtc(y, mo, d, h, mi);
  const { sajuYear, monthIndex, termStartMs, termEndMs } = solarMonthAt(utcMs);
  const ys = mod(sajuYear - 4, 10), yb = mod(sajuYear - 4, 12);
  const year = pillar(ys, yb);
  const month = pillar(mod((ys % 5) * 2 + 2 + monthIndex, 10), mod(monthIndex + 2, 12));

  // 일주·시주용 시계. civil은 입력한 벽시계 그대로, meanSolar는 UTC + 경도/15시간.
  const offsetMin = seoulOffsetMinutes(utcMs);
  const clockMs = clock === 'civil' ? Date.UTC(y, mo - 1, d, h, mi) : utcMs + Math.round(longitude * 4 * 60) * 1000;
  const c = new Date(clockMs);
  const ch = c.getUTCHours();
  const jdn = julianDayNumber(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate());
  const late = ch >= 23; // 밤 11시 이후(야자시 구간)
  const dayIdx = mod(jdn + 49 + (late && dayRollover === 'zi23' ? 1 : 0), 60);
  const day = pillar(dayIdx % 10, dayIdx % 12);

  let hour = null;
  if (tm) {
    const hb = Math.floor((ch + 1) / 2) % 12;
    // 시간은 다음 날 일간 기준으로 세웁니다(야자시도 같음). zi23이면 일주가 이미 다음 날입니다.
    const baseStem = late && dayRollover === 'midnight' ? (day.stem + 1) % 10 : day.stem;
    hour = pillar(mod((baseStem % 5) * 2 + hb, 10), hb);
  }
  return {
    year, month, day, hour,
    meta: {
      utc: new Date(utcMs).toISOString(), utcOffsetMinutes: offsetMin, sajuYear, monthIndex,
      termStart: new Date(termStartMs).toISOString(), termEnd: new Date(termEndMs).toISOString(),
      // 절입 60초 이내는 출처마다 분 단위가 갈릴 수 있어 표시합니다.
      nearTermBoundary: Math.min(utcMs - termStartMs, termEndMs - utcMs) < 120e3,
      clock, dayRollover, clockTime: c.toISOString().slice(0, 16).replace('T', ' '),
      termRangeYears: [TERM_START_YEAR, TERM_END_YEAR]
    }
  };
}
