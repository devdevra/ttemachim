import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fourPillars, julianDayNumber } from '../src/engine/pillars.js';
import { seoulWallToUtc, seoulOffsetMinutes } from '../src/engine/korea-time.js';
const { Solar } = createRequire(import.meta.url)('lunar-javascript');
const pad = n => String(n).padStart(2, '0');

test('일주 기준점: 1900-01-01 甲戌, 2000-01-01 戊午', () => {
  assert.equal((julianDayNumber(1900, 1, 1) + 49) % 60, 10);
  assert.equal(fourPillars({ date: '2000-01-01' }).day.hanja, '戊午');
});

test('v3 고정 사례: 절입 전후로 연주·월주가 바뀐다', () => {
  const p = (date, time) => { const r = fourPillars({ date, time }); return r.year.ko + r.month.ko; };
  assert.equal(p('2026-02-04', '05:00'), '을사기축');
  assert.equal(p('2026-02-04', '05:04'), '병오경인');
  assert.equal(p('2026-03-05', '22:57'), '병오경인');
  assert.equal(p('2026-03-05', '23:01'), '병오신묘');
  assert.equal(p('2027-02-04', '10:48'), '정미임인');
});

test('야자시 정책: 2026-11-29 23:30', () => {
  const a = fourPillars({ date: '2026-11-29', time: '23:30', dayRollover: 'midnight' });
  const b = fourPillars({ date: '2026-11-29', time: '23:30', dayRollover: 'zi23' });
  assert.equal(a.day.hanja, '丁未');
  assert.equal(b.day.hanja, '戊申');
  assert.equal(a.hour.hanja, b.hour.hanja); // 시주는 두 정책에서 같다
  assert.equal(a.hour.hanja, '壬子');
});

test('한국 표준시 이력: +8:30 시기와 서머타임', () => {
  assert.equal(seoulOffsetMinutes(Date.UTC(1910, 0, 1)), 510);
  assert.equal(seoulOffsetMinutes(Date.UTC(1958, 0, 1)), 510);
  assert.equal(seoulOffsetMinutes(Date.UTC(1958, 6, 1)), 570);
  assert.equal(seoulOffsetMinutes(Date.UTC(1988, 6, 1)), 600);
  assert.equal(seoulOffsetMinutes(Date.UTC(2026, 6, 1)), 540);
  assert.equal(new Date(seoulWallToUtc(1988, 7, 1, 12, 0)).toISOString(), '1988-07-01T02:00:00.000Z');
});

test('평균태양시: 서울은 벽시계보다 약 32분 느리다', () => {
  const r = fourPillars({ date: '2026-11-29', time: '23:20', clock: 'meanSolar' });
  assert.equal(r.meta.clockTime, '2026-11-29 22:47');
  assert.equal(r.hour.branch, 11); // 亥시
});

test('잘못된 입력과 범위 밖 날짜는 오류', () => {
  assert.throws(() => fourPillars({ date: '2026-02-30' }), RangeError);
  assert.throws(() => fourPillars({ date: '1899-12-31' }), RangeError);
  assert.throws(() => fourPillars({ date: '2026-1-1' }), TypeError);
});

test('lunar-javascript 교차 검증: 1900~2100 무작위 20,000 시점', () => {
  let seed = 20261129; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const start = Date.UTC(1900, 2, 1), span = Date.UTC(2100, 11, 30) - start;
  const bad = []; let skipped = 0;
  for (let i = 0; i < 20000; i++) {
    const w = new Date(start + Math.floor(rnd() * span / 60000) * 60000);
    const [y, mo, d, h, mi] = [w.getUTCFullYear(), w.getUTCMonth() + 1, w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes()];
    const date = `${y}-${pad(mo)}-${pad(d)}`, time = `${pad(h)}:${pad(mi)}`;
    const r = fourPillars({ date, time, dayRollover: 'zi23' });
    // 연·월주: lunar-javascript는 UTC+8 기준이라 같은 시점을 UTC+8 벽시계로 넣는다.
    const c = new Date(Date.parse(r.meta.utc) + 8 * 3600e3);
    const lu = Solar.fromYmdHms(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), c.getUTCHours(), c.getUTCMinutes(), 0).getLunar();
    // 일·시주: 시계 기준이라 한국 벽시계를 그대로 넣는다.
    const lk = Solar.fromYmdHms(y, mo, d, h, mi, 0).getLunar();
    if (r.meta.nearTermBoundary) { skipped++; continue; }
    const got = [r.year.hanja, r.month.hanja, r.day.hanja, r.hour.hanja].join(' ');
    const exp = [lu.getYearInGanZhiExact(), lu.getMonthInGanZhiExact(), lk.getDayInGanZhiExact(), lk.getTimeInGanZhi()].join(' ');
    if (got !== exp) bad.push(`${date} ${time}: ${got} != ${exp}`);
  }
  assert.deepEqual(bad.slice(0, 5), []);
  assert.ok(skipped < 20, `절입 경계 제외 ${skipped}건`);
});
