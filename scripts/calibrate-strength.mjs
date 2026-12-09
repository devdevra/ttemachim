// 기운 세기 경계 정하기: 1960~2004년생 무작위 표본(시드 고정)의 '돕는 기운 몫' 분포에서 30%·70% 지점을 찾습니다.
// 실행: node scripts/calibrate-strength.mjs [표본 수=20000]
import { fourPillars } from '../src/engine/pillars.js';
import { supportRatio } from '../src/engine/depth.js';
export function sample(n = 20000, seed = 7) {
  let s = seed; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const from = Date.UTC(1960, 0, 1), span = Date.UTC(2005, 0, 1) - from, out = [];
  for (let i = 0; i < n; i++) {
    const date = new Date(from + Math.floor(rnd() * span)).toISOString().slice(0, 10);
    const h = Math.floor(rnd() * 24), m = Math.floor(rnd() * 60);
    out.push({ date, time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, gender: rnd() < 0.5 ? 'male' : 'female' });
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] ?? 20000);
  const r = sample(n).map(b => supportRatio(fourPillars(b))).sort((a, b) => a - b);
  const q = x => r[Math.floor(x * (r.length - 1))];
  console.log({ n, p30: q(0.3).toFixed(3), p50: q(0.5).toFixed(3), p70: q(0.7).toFixed(3) });
}
