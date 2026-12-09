import test from 'node:test';
import assert from 'node:assert/strict';
import KLC from 'korean-lunar-calendar';
import { lunarToSolar, solarToLunar, leapMonthOf, monthLength, lunarLabel } from '../src/engine/lunar.js';

test('음력: 1900-01-31~2050-12-31 모든 날이 KASI 기준 라이브러리와 같다(양쪽 방향)', () => {
  const Cal = KLC.default ?? KLC; const c = new Cal();
  let n = 0;
  for (let dn = Date.UTC(1900, 0, 31) / 864e5; dn <= Date.UTC(2050, 11, 31) / 864e5; dn++) {
    const date = new Date(dn * 864e5).toISOString().slice(0, 10);
    const [Y, M, D] = date.split('-').map(Number);
    assert.ok(c.setSolarDate(Y, M, D));
    const k = c.getLunarCalendar();
    const me = solarToLunar(date);
    assert.deepEqual(me, { year: k.year, month: k.month, day: k.day, leap: k.intercalation }, date);
    assert.equal(lunarToSolar(me), date);
    n++;
  }
  assert.equal(n, 55122);
});

test('음력: 설날·추석과 윤달, 없는 날짜', () => {
  assert.equal(lunarToSolar({ year: 2026, month: 1, day: 1 }), '2026-02-17');
  assert.equal(lunarToSolar({ year: 2026, month: 8, day: 15 }), '2026-09-25');
  assert.equal(lunarToSolar({ year: 1990, month: 4, day: 21 }), '1990-05-15');
  assert.equal(leapMonthOf(2023), 2);
  assert.equal(leapMonthOf(2026), 0);
  assert.equal(lunarToSolar({ year: 2023, month: 2, day: 1, leap: true }), '2023-03-22');
  assert.deepEqual(solarToLunar('2017-06-24'), { year: 2017, month: 5, day: 1, leap: true });
  assert.throws(() => lunarToSolar({ year: 2026, month: 3, day: 1, leap: true }), /윤3월이 없어요/);
  const len = monthLength(2026, 1);
  assert.ok(len === 29 || len === 30);
  if (len === 29) assert.throws(() => lunarToSolar({ year: 2026, month: 1, day: 30 }), /29일까지/);
  assert.throws(() => lunarToSolar({ year: 1899, month: 1, day: 1 }), /1900~2050/);
  assert.equal(lunarLabel({ year: 2023, month: 2, day: 1, leap: true }), '음력 2023년 윤2월 1일');
});
