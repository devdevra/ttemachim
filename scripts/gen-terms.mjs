// 절입(12절) 시각 표를 astronomy-engine으로 생성합니다. 실행: npm run gen:terms
// 값은 UTC 기준 epoch 초이며, 해마다 소한(285°)부터 대설(255°)까지 12개입니다.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const A = createRequire(import.meta.url)('astronomy-engine');
const LON = [285, 315, 345, 15, 45, 75, 105, 135, 165, 195, 225, 255];
const START = 1900, END = 2101; // 2101년 소한·입춘까지 있어야 2100년 말을 판정할 수 있습니다.
const rows = [];
for (let y = START; y <= END; y++) {
  rows.push(LON.map((lon, i) => {
    const t = A.SearchSunLongitude(lon, new Date(Date.UTC(y, i, 1)), 40);
    if (!t) throw new Error(`no term ${y} ${lon}`);
    return Math.round(t.date.getTime() / 1000);
  }));
}
const body = `// 자동 생성 파일입니다. 직접 고치지 말고 npm run gen:terms 로 다시 만드세요.
// 출처: astronomy-engine 2.1.19 SearchSunLongitude. 단위: UTC epoch 초.
export const TERM_START_YEAR = ${START};
export const TERM_END_YEAR = ${END};
export const TERMS = Object.freeze([
${rows.map(r => '  ' + r.join(',')).join(',\n')}
]);
`;
writeFileSync(new URL('../src/engine/terms-data.js', import.meta.url), body);
console.log('years', rows.length, 'values', rows.length * 12);
