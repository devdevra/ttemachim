// 한국 음력 표를 astronomy-engine으로 생성합니다. 실행: npm run gen:lunar
// 규칙: 합삭이 든 날(한국 시각)이 그달 1일, 동지가 든 달이 11월, 동지~동지 사이가 13달이면 중기(태양 황경 30° 배수)가 없는 첫 달이 윤달.
// 날짜를 자르는 시각: 1912년 전 UTC+8, 1954-03-21~1961-08-09 UTC+8:30(법정 표준시), 그 밖 UTC+9.
// 1912년 전 UTC+8은 한국천문연구원(KASI) 기준 표(korean-lunar-calendar, kor-lunar)와 맞춰 본 값입니다(음력 생일 설계 문서).
// 검증: test/lunar.test.js가 1900-01-31~2050-12-31 모든 날을 KASI 기준 라이브러리와 비교합니다.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const A = createRequire(import.meta.url)('astronomy-engine');
const DAY = 864e5;
const START = 1900, END = 2050;
const offMin = ms => {
  if (ms < Date.UTC(1912, 0, 1) - 8 * 36e5) return 480;
  if (ms >= Date.UTC(1954, 2, 20, 15) && ms < Date.UTC(1961, 7, 9, 15, 30)) return 510;
  return 540;
};
const dayNo = ms => Math.floor((ms + offMin(ms) * 6e4) / DAY);

const nm = [];
for (let t = A.MakeTime(new Date(Date.UTC(START - 2, 0, 1))); ;) {
  const r = A.SearchMoonPhase(0, t, 40);
  if (r.date.getUTCFullYear() > END + 2) break;
  nm.push(dayNo(r.date.getTime())); t = r.AddDays(1);
}
const zq = [];
for (let y = START - 2; y <= END + 2; y++) for (let lon = 0; lon < 360; lon += 30) {
  const r = A.SearchSunLongitude(lon, A.MakeTime(new Date(Date.UTC(y, 0, 1))), 366);
  if (r) zq.push({ d: dayNo(r.date.getTime()), lon });
}
const ws = zq.filter(z => z.lon === 270).map(z => z.d).sort((a, b) => a - b);
const idx = d => { let i = nm.length - 1; while (nm[i] > d) i--; return i; };
const months = [];
for (let k = 0; k + 1 < ws.length; k++) {
  const a = idx(ws[k]), b = idx(ws[k + 1]);
  let leapAt = -1;
  if (b - a === 13) for (let i = a + 1; i < b; i++) if (!zq.some(z => z.d >= nm[i] && z.d < nm[i + 1])) { leapAt = i; break; }
  let num = 11;
  for (let i = a; i < b; i++) {
    if (i === leapAt) { months.push({ start: nm[i], len: nm[i + 1] - nm[i], num: months.at(-1).num, leap: true }); continue; }
    months.push({ start: nm[i], len: nm[i + 1] - nm[i], num, leap: false }); num = num === 12 ? 1 : num + 1;
  }
}
// 음력 해마다: [1월 1일의 날 번호(1970-01-01=0), 윤달(0=없음), 달 길이 비트(1월부터, 윤달은 본달 바로 뒤, 1=30일)]
const rows = [];
for (let y = START; y <= END; y++) {
  const first = months.findIndex(m => m.num === 1 && !m.leap && new Date(m.start * DAY).getUTCFullYear() === y);
  const list = [];
  for (let i = first; ; i++) { if (i > first && months[i].num === 1 && !months[i].leap) break; list.push(months[i]); }
  const leap = list.find(m => m.leap)?.num ?? 0;
  const bits = list.reduce((acc, m, i) => acc | ((m.len === 30 ? 1 : 0) << i), 0);
  if (list.some(m => m.len !== 29 && m.len !== 30)) throw new Error(`bad month length ${y}`);
  rows.push([list[0].start, leap, bits]);
}
const body = `// 자동 생성 파일입니다. 직접 고치지 말고 npm run gen:lunar 로 다시 만드세요.
// 출처: astronomy-engine 2.1.19 합삭·중기, 한국 시각으로 날짜 자름(scripts/gen-lunar.mjs).
// 행: [음력 1월 1일의 날 번호(UTC 1970-01-01=0), 윤달(0=없음), 달 길이 비트(1=30일, 윤달은 본달 바로 뒤)]
export const LUNAR_START_YEAR = ${START};
export const LUNAR_END_YEAR = ${END};
export const LUNAR = Object.freeze([
${rows.map(r => '  [' + r.join(',') + ']').join(',\n')}
]);
`;
writeFileSync(new URL('../src/engine/lunar-data.js', import.meta.url), body);
console.log('years', rows.length);
