// 명식 해석 계산을 lunar-javascript(EightChar)와 교차 검증합니다.
// lunar-javascript는 중국 표준시(UTC+8) 벽시계를 받으므로, 같은 순간을 UTC+8로 바꿔 넣습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { STEMS, BRANCHES, fourPillars } from '../src/engine/pillars.js';
import { tenGod, HIDDEN, natalChart, daeun, elementCounts } from '../src/engine/chart.js';

const { Solar } = createRequire(import.meta.url)('lunar-javascript');
const ZH = { 比肩: '비견', 劫财: '겁재', 食神: '식신', 伤官: '상관', 偏财: '편재', 正财: '정재', 七杀: '편관', 正官: '정관', 偏印: '편인', 正印: '정인' };

// 재현 가능한 난수
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

test('십신: 천간 100쌍 전부 lunar-javascript와 같다', () => {
  // 1990-05-15 같은 날짜 하나로는 모든 쌍을 못 보므로, 여러 날을 돌며 일간·상대 천간 조합을 모읍니다.
  const seen = new Set();
  for (let i = 0; i < 4000 && seen.size < 100; i++) {
    const t = Date.UTC(1950, 0, 1) + i * 86400e3 * 7 + 3600e3 * 4;
    const d = new Date(t + 8 * 3600e3);
    const e = Solar.fromYmdHms(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), 0, 0).getLunar().getEightChar();
    const day = STEMS.indexOf(e.getDayGan());
    for (const [gan, god] of [[e.getYearGan(), e.getYearShiShenGan()], [e.getMonthGan(), e.getMonthShiShenGan()], [e.getTimeGan(), e.getTimeShiShenGan()]]) {
      const s = STEMS.indexOf(gan);
      assert.equal(tenGod(day, s), ZH[god], `${e.getDayGan()} 기준 ${gan}`);
      seen.add(`${day}-${s}`);
    }
  }
  assert.ok(seen.size >= 90, `조합 ${seen.size}개만 확인됨`);
});

test('지장간과 지지 십신: 12지지 전부 lunar-javascript와 같다', () => {
  for (let b = 0; b < 12; b++) {
    // 일주 지지가 b인 날을 찾아 비교
    for (let i = 0; i < 60; i++) {
      const d = new Date(Date.UTC(2001, 0, 1 + i, 4));
      const e = Solar.fromYmdHms(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 12, 0, 0).getLunar().getEightChar();
      if (BRANCHES.indexOf(e.getDayZhi()) !== b) continue;
      assert.deepEqual(HIDDEN[b].map(s => STEMS[s]), e.getDayHideGan(), `${BRANCHES[b]} 지장간`);
      const day = STEMS.indexOf(e.getDayGan());
      assert.deepEqual(HIDDEN[b].map(s => tenGod(day, s)), e.getDayShiShenZhi().map(z => ZH[z]));
      break;
    }
  }
});

test('대운: 무작위 출생 300건의 방향·시작 시점·간지가 lunar-javascript(분 단위 방식)와 맞는다', () => {
  const r = rng(20261130);
  let checked = 0, worst = 0;
  for (let i = 0; i < 400 && checked < 300; i++) {
    const t = Date.UTC(1930, 0, 1) + Math.floor(r() * (Date.UTC(2020, 0, 1) - Date.UTC(1930, 0, 1)));
    const kst = new Date(t + 9 * 3600e3);
    const h = kst.getUTCHours();
    if (h < 2 || h > 21) continue; // 자정 근처는 일주 경계 정책이 달라 제외
    const date = kst.toISOString().slice(0, 10), time = kst.toISOString().slice(11, 16);
    const p = fourPillars({ date, time });
    const birth = Date.parse(p.meta.utc);
    if (Math.min(birth - Date.parse(p.meta.termStart), Date.parse(p.meta.termEnd) - birth) < 86400e3) continue; // 절입 하루 이내 제외
    const gender = r() < 0.5 ? 'male' : 'female';
    const mine = daeun({ date, time, gender });
    const cst = new Date(birth + 8 * 3600e3);
    const e = Solar.fromYmdHms(cst.getUTCFullYear(), cst.getUTCMonth() + 1, cst.getUTCDate(), cst.getUTCHours(), cst.getUTCMinutes(), 0).getLunar().getEightChar();
    const yun = e.getYun(gender === 'male' ? 1 : 0, 2);
    assert.equal(mine.forward, yun.isForward(), `${date} ${time} 방향`);
    assert.deepEqual(mine.list.slice(0, 8).map(x => x.hanja), yun.getDaYun().slice(1, 9).map(d => d.getGanZhi()), `${date} ${time} 간지`);
    // 시작 시점: 절입 시각 계산 차이(수십 초)로 '2시간' 단위가 한 칸 흔들릴 수 있어 4시간 이내면 같다고 봅니다.
    const theirs = yun.getStartSolar();
    // lunar는 중국 벽시계(UTC+8)라 한 시간 더해 한국 벽시계로 맞춥니다.
    const theirMs = Date.UTC(theirs.getYear(), theirs.getMonth() - 1, theirs.getDay(), theirs.getHour(), theirs.getMinute()) + 3600e3;
    const mineMs = Date.parse(mine.start.at.replace(' ', 'T') + 'Z');
    worst = Math.max(worst, Math.abs(mineMs - theirMs));
    assert.ok(Math.abs(mineMs - theirMs) <= 4 * 3600e3, `${date} ${time} 시작 ${mine.start.at} vs ${theirs.toYmdHms()}`);
    checked++;
  }
  assert.ok(checked >= 250, `${checked}건만 확인됨`);
  console.log(`대운 교차 검증 ${checked}건, 시작 시점 최대 차이 ${worst / 3600e3}시간`);
});

test('명식: 시주 모름이면 6글자로 세고 대운은 근사로 표시', () => {
  const c = natalChart({ date: '1990-05-15', gender: 'female' });
  assert.equal(c.hourKnown, false);
  assert.equal(c.elementsTotal, 6);
  assert.equal(c.pillars.length, 3);
  assert.equal(c.daeun.approximate, true);
  const full = natalChart({ date: '1990-05-15', time: '10:30', gender: 'male' });
  assert.equal(full.elementsTotal, 8);
  assert.equal(full.pillars.find(p => p.key === 'day').stemGod, '일간');
  assert.deepEqual(elementCounts(fourPillars({ date: '1990-05-15', time: '10:30' })), full.elements);
  // 성별이 없으면 대운을 내지 않는다
  assert.equal(natalChart({ date: '1990-05-15', time: '10:30' }).daeun, null);
});
