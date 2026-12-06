// 사주 고도화 1~3단계: 지장간 비율, 기운 세기, 쓰임 기운, 흐름 네 겹
import test from 'node:test';
import assert from 'node:assert/strict';
import { HIDDEN_DAYS, elementWeights, chartDepth, supportRatio, strengthOf, STRENGTH_CUT } from '../src/engine/depth.js';
import { HIDDEN, natalChart, ELEMENTS } from '../src/engine/chart.js';
import { fourPillars } from '../src/engine/pillars.js';
import { personalToday } from '../src/content/today.js';
import { flowLayers, dayFit } from '../src/content/flow.js';
import { sample } from '../scripts/calibrate-strength.mjs';

test('지장간 일수표: 지지마다 30일, 정기(본기)는 화면에 보이는 지장간 첫 글자와 같음', () => {
  assert.equal(HIDDEN_DAYS.length, 12);
  HIDDEN_DAYS.forEach((row, b) => {
    assert.equal(row.reduce((a, [, d]) => a + d, 0), 30, `지지 ${b}`);
    assert.equal(row[row.length - 1][0], HIDDEN[b][0], `지지 ${b} 본기`);
  });
  // 월률분야 표(최원호 외 2024)의 대표 칸
  assert.deepEqual(HIDDEN_DAYS[2], [[4, 7], [2, 7], [0, 16]]); // 寅 戊7 丙7 甲16
  assert.deepEqual(HIDDEN_DAYS[6], [[2, 10], [5, 10], [3, 10]]); // 午 丙10 己10 丁10
});

test('오행 무게: 천간 1, 지지는 지장간 비율, 월지는 2배. 합은 시주가 있으면 9', () => {
  const p = fourPillars({ date: '1992-04-15', time: '10:00' }); // 壬申 甲辰 辛酉 癸巳
  const w = elementWeights(p);
  const sum = ELEMENTS.reduce((a, e) => a + w[e].total, 0);
  assert.ok(Math.abs(sum - 9) < 0.05, `${sum}`);
  // 辰(월지): 戊18 겉 토 1.2, 속 乙9 목 0.6·癸3 수 0.2(2배)
  assert.ok(w.earth.outer >= 1.2 && w.wood.inner >= 0.6);
});

test('"없어요"는 지장간에도 없을 때만: 지지 속에 있으면 "겉에 없고 지지 속에만"', () => {
  for (const b of sample(3000, 11)) {
    const c = natalChart(b), d = c.depth;
    for (const e of d.absent) assert.equal(d.weights[e].total, 0);
    for (const e of d.hiddenOnly) assert.ok(d.weights[e].inner > 0 && d.weights[e].outer === 0);
    if (d.summary.lack) assert.doesNotMatch(d.summary.lack, /undefined/);
  }
});

test('기운 세기 분포: 표본 20,000명에서 약 3:4:3', () => {
  const n = { weak: 0, balanced: 0, strong: 0 };
  for (const b of sample(20000, 7)) n[strengthOf(supportRatio(fourPillars(b)))]++;
  assert.ok(n.weak / 200 > 27 && n.weak / 200 < 33, JSON.stringify(n));
  assert.ok(n.strong / 200 > 27 && n.strong / 200 < 33, JSON.stringify(n));
  assert.ok(STRENGTH_CUT.weak < 0.4 && STRENGTH_CUT.strong > 0.4);
});

test('쓰임 기운: 강하면 흘려보낼 기운, 약하면 인성, 겨울·여름생으로 고르면 조후', () => {
  const strong = natalChart({ date: '1990-05-15', time: '10:30' }); // 庚午 辛巳 庚辰 辛巳
  assert.equal(strong.depth.strength, 'strong');
  assert.equal(strong.depth.useful.element, 'water'); // 식상 수가 재성 목·관성 화보다 얇음
  for (const b of sample(2000, 3)) {
    const c = natalChart(b), d = c.depth, me = ELEMENTS.indexOf(c.dayMaster.element);
    if (d.strength === 'weak') assert.ok([me, (me + 4) % 5].includes(ELEMENTS.indexOf(d.useful.element)));
    if (d.strength === 'strong') assert.ok(![me, (me + 4) % 5].includes(ELEMENTS.indexOf(d.useful.element)));
  }
});

const g_so = () => flowLayers({ date: '1992-04-15', time: '10:00' }, '2026-12-07').so;
test('흐름 네 겹: 10년·올해·이번 달·오늘, 같은 기준(내 일간)으로', () => {
  const f = flowLayers({ date: '1992-04-15', time: '10:00', gender: 'male' }, '2026-12-07');
  assert.deepEqual(f.layers.map(l => l.key), ['decade', 'year', 'month', 'day']);
  assert.deepEqual(f.layers.map(l => l.hanja), ['丁未', '丙午', '庚子', '乙卯']);
  assert.deepEqual(f.layers.map(l => l.god), ['편관', '정관', '겁재', '편재']);
  assert.equal(f.layers[3].relation, 'chung'); // 卯酉
  assert.match(f.layers[1].note, /겹쳐요/);
  assert.match(f.so, /^지금 10년은 책임의 시기라, 오늘 돈과 기회를 다루는 일도 조건과 약속을 글로/);
  assert.match(g_so(), /^올해는 책임의 해라/);
  // 성별이 없으면 대운 없이 세 겹
  const g = flowLayers({ date: '1992-04-15', time: '10:00' }, '2026-12-07');
  assert.deepEqual(g.layers.map(l => l.key), ['year', 'month', 'day']);
  assert.equal(g.needsGender, true);
});

test('같은 날 같은 일간이어도 갈림: 문장 조합이 40가지 이상', () => {
  const combos = new Set(), byStem = new Map();
  for (const b of sample(5000, 5)) {
    const t = personalToday(b, '2026-12-07'), f = flowLayers(b, '2026-12-07');
    const key = `${t.headline}|${f.fit?.key ?? '-'}|${f.so}`;
    combos.add(key);
    const s = natalChart(b).dayMaster.stem;
    if (!byStem.has(s)) byStem.set(s, new Set());
    byStem.get(s).add(key);
  }
  assert.ok(combos.size >= 40, `${combos.size}`);
  for (const [s, set] of byStem) assert.ok(set.size >= 3, `일간 ${s}: ${set.size}`);
});

test('기운이 맞는 날: 쓰임 기운이 들어오면 먼저 말함', () => {
  const c = natalChart({ date: '1990-05-15', time: '10:30' });
  assert.equal(dayFit(c, 8).key, 'useful'); // 壬(수) 날
  assert.equal(dayFit(c, 6).key, 'over'); // 庚(비겁) 날, 받침 많은 사주
});
