// 4단계 관계 계산: 12운성·공망은 lunar-javascript(EightChar)와 대조하고, 관계·길신은 교재 표 사례로 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { STEMS, BRANCHES } from '../src/engine/pillars.js';
import { lifeStage, emptyBranches, pillarRelations, gilsin, dayMarks, chartRelations } from '../src/engine/relations.js';
import { natalChart } from '../src/engine/chart.js';

const { Solar } = createRequire(import.meta.url)('lunar-javascript');
const ZH = { 长生: '장생', 沐浴: '목욕', 冠带: '관대', 临官: '건록', 帝旺: '제왕', 衰: '쇠', 病: '병', 死: '사', 墓: '묘', 绝: '절', 胎: '태', 养: '양' };
const P = s => ({ stem: STEMS.indexOf(s[0]), branch: BRANCHES.indexOf(s[1]) });

test('12운성: 일간 10개 × 지지 12개 전부 lunar-javascript와 같다', () => {
  const seen = new Set();
  for (let i = 0; i < 3000 && seen.size < 120; i++) {
    const d = new Date(Date.UTC(1960, 0, 1) + i * 86400e3 * 3);
    const e = Solar.fromYmdHms(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 12, 0, 0).getLunar().getEightChar();
    const day = STEMS.indexOf(e.getDayGan());
    for (const [zhi, ds] of [[e.getYearZhi(), e.getYearDiShi()], [e.getMonthZhi(), e.getMonthDiShi()], [e.getDayZhi(), e.getDayDiShi()], [e.getTimeZhi(), e.getTimeDiShi()]]) {
      const b = BRANCHES.indexOf(zhi);
      assert.equal(lifeStage(day, b), ZH[ds], `${e.getDayGan()} 일간, ${zhi}`);
      seen.add(`${day}-${b}`);
    }
  }
  assert.equal(seen.size, 120);
});

test('공망: 60일주 전부 lunar-javascript와 같다', () => {
  const seen = new Set();
  for (let i = 0; i < 80; i++) {
    const d = new Date(Date.UTC(2010, 0, 1) + i * 86400e3);
    const e = Solar.fromYmdHms(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 12, 0, 0).getLunar().getEightChar();
    const s = STEMS.indexOf(e.getDayGan()), b = BRANCHES.indexOf(e.getDayZhi());
    assert.equal(emptyBranches(s, b).map(x => BRANCHES[x]).join(''), e.getDayXunKong(), e.getDayGan() + e.getDayZhi());
    seen.add(`${s}-${b}`);
  }
  assert.equal(seen.size, 60);
});

test('관계: 삼합·반합·방합·충·육합·형·천간합·천간충', () => {
  const names = p => pillarRelations(p).map(r => `${r.name}:${r.hanja}`).sort();
  // 申子辰 삼합 + 甲庚 천간충
  const r = names({ year: P('甲申'), month: P('丙子'), day: P('庚辰'), hour: P('丁丑') });
  assert.ok(r.includes('삼합:申子辰'));
  assert.ok(r.includes('육합:子丑'));
  assert.ok(r.includes('천간충:甲庚'));
  assert.ok(!r.some(x => x.startsWith('방합')), '방합은 세 글자 다 있어야');
  // 寅巳申 삼형 + 巳申 육합 + 寅申 충
  const t = names({ year: P('壬寅'), month: P('乙巳'), day: P('戊申'), hour: P('癸亥') });
  for (const x of ['삼형:寅巳申', '육합:巳申', '충:寅申', '충:巳亥', '육합:寅亥', '천간합:戊癸']) assert.ok(t.includes(x), `${x} 없음: ${t}`);
  // 子卯 형, 午午 자형, 반합은 가운데 글자가 있어야
  const u = names({ year: P('甲子'), month: P('丁卯'), day: P('庚午'), hour: P('壬午') });
  assert.ok(u.includes('형:子卯') && u.includes('자형:午午') && u.includes('충:子午'));
  const v = names({ year: P('甲申'), month: P('丙辰'), day: P('庚戌') });
  assert.ok(!v.some(x => x.startsWith('반합')), '申辰은 가운데(子)가 없어 반합 아님');
});

test('길신: 귀인·역마·도화·화개', () => {
  // 甲 일간 귀인 丑未, 일지 子(申子辰): 역마 寅, 도화 酉, 화개 辰
  const g = gilsin({ year: P('乙丑'), month: P('丙寅'), day: P('甲子'), hour: P('癸酉') });
  assert.deepEqual(g.map(x => x.id), ['guiin', 'yeokma', 'dohwa']);
  assert.deepEqual(g.find(x => x.id === 'guiin').where, ['year']);
  const h = gilsin({ year: P('戊辰'), month: P('丙辰'), day: P('甲子') });
  assert.deepEqual(h.map(x => x.id), ['hwagae']);
  assert.ok(gilsin({ year: P('丁巳'), month: P('丙巳'.replace('巳', '午')), day: P('甲子') }).every(x => x.id !== 'yeokma'));
});

test('오늘 표시: 두 개까지, 귀인·공망 잡힘', () => {
  const p = { year: P('甲申'), month: P('丙子'), day: P('甲子') }; // 甲子 공망 戌亥, 귀인 丑未
  assert.equal(dayMarks(p, P('乙丑'))[0].key, 'guiin');
  assert.ok(dayMarks(p, P('壬戌')).some(m => m.key === 'empty'));
  assert.ok(dayMarks(p, P('戊辰')).some(m => m.key === 'samhap' && m.element === 'water'));
  for (let s = 0; s < 10; s++) for (let b = 0; b < 12; b++) assert.ok(dayMarks(p, { stem: s, branch: b }).length <= 2);
});

test('natalChart에 relations가 붙고, 시각 모르면 시주 자리는 비어 있다', () => {
  const c = natalChart({ date: '1990-05-15', time: '09:30' });
  assert.deepEqual(Object.keys(c.relations.stages), ['hour', 'day', 'month', 'year']);
  assert.equal(c.relations.empty.length, 2);
  const n = natalChart({ date: '1990-05-15' });
  assert.ok(!('hour' in n.relations.stages));
  assert.ok(chartRelations({ year: P('甲子'), month: P('甲子'), day: P('甲子') }).relations.every(r => !r.where.includes('hour')));
});

test('궁합 역할 나누기: 주도·받침 문장, 일주만/생일만/네 기둥 표시, 이름 조사', async () => {
  const { compatCard, dayPillarIndex, natalPillars, josa } = await import('../src/content/people.js');
  const me = { date: '1991-02-20', time: '10:00' }; // 辛 일간
  const dayOnly = compatCard(me, { id: 'a', name: '김대표', pillar: dayPillarIndex('1980-01-11') }).roles;
  assert.match(dayOnly.basis, /^일주만/);
  assert.ok(dayOnly.headline.endsWith('사이예요.'));
  const six = compatCard(me, { id: 'b', name: '박팀장', pillar: dayPillarIndex('1975-08-02'), natal: natalPillars('1975-08-02') }).roles;
  assert.match(six.basis, /^생일만/);
  for (const r of [dayOnly, six]) { assert.ok(r.theyGive.text && r.iGive.text && r.action); assert.notEqual(r.theyGive.element, undefined); }
  assert.equal(josa('김대표', '이', '가'), '가');
  assert.equal(josa('이준', '이', '가'), '이');
  // 상대가 나를 이기는 오행(火→金)이면 '상대가 주도'
  let found = false;
  for (let i = 0; i < 400 && !found; i++) {
    const d = new Date(Date.UTC(1970, 0, 1) + i * 86400e3).toISOString().slice(0, 10);
    const r = compatCard(me, { id: 'c', name: '이준', pillar: dayPillarIndex(d) }).roles;
    if (r.other.hanja === '丙') { found = true; assert.match(r.headline, /서로 끌리지만 상대가 주도하기 쉬운 사이예요/); assert.match(r.action, /이준이 하게 두세요/); assert.match(r.why, /丙辛 천간합, 화극금/); }
  }
  assert.ok(found);
});
