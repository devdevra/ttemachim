// 흐름 겹치기: 대운(10년) → 세운(올해) → 월운(이번 달) → 일진(오늘)을 같은 기준(내 일간에게 무엇인지)으로 놓고
// 쉬운 말 한 줄씩, 맨 아래 "그래서" 한 줄로 묶습니다. 규칙 문장만 쓰고 AI는 쓰지 않습니다.
// 근거와 설명: 기획 문서 "때마침 사주 분석 고도화와 보여주기 기획"(2026-12-06) 3단계.
import { fourPillars, solarMonthAt } from '../engine/pillars.js';
import { natalChart, tenGod, STEM_ELEMENT, ELEMENTS } from '../engine/chart.js';
import { groupOfGod, GROUP_PLAIN } from './reason.js';
import { branchRelation } from './today.js';
import { dayMarks } from '../engine/relations.js';

// 큰 겹(10년·올해·이번 달)의 이름
export const SPAN_WORD = {
  비겁: '사람과 힘을 모으는', 식상: '만들고 보여 주는', 재성: '거래와 숫자가 커지는', 관성: '자리와 책임이 커지는', 인성: '배우고 자격을 갖추는'
};
export const SHORT = { 비겁: '사람', 식상: '표현', 재성: '실속', 관성: '책임', 인성: '배움' };
const DAY_TOPIC = { 비겁: '사람과 나누는 일', 식상: '보여 주고 말하는 일', 재성: '돈과 기회를 다루는 일', 관성: '책임이 걸린 일', 인성: '정리하고 배우는 일' };
const HOW = {
  비겁: '함께할 사람과 나눠 맡으면 좋아요', 식상: '작게라도 밖으로 보여 주면 좋아요', 재성: '숫자로 한 번 더 확인하면 좋아요',
  관성: '조건과 약속을 글로 남겨 두면 좋아요', 인성: '서두르지 말고 한 번 더 살펴보면 좋아요'
};
const kstDate = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

/**
 * 기운 세기와 오늘 기운이 맞는지(때마침 기준). 고른 사주는 쓰임 기운이 들어오는 날만 말합니다.
 * @returns {{ key:string, line:string }|null}
 */
export function dayFit(chart, dayStem) {
  const d = chart.depth;
  if (!d) return null;
  const group = groupOfGod(tenGod(chart.dayMaster.stem, dayStem));
  if (ELEMENTS[STEM_ELEMENT[dayStem]] === d.useful.element) return { key: 'useful', line: '나에게 필요한 기운이 들어오는 날이에요.' };
  const helps = group === '비겁' || group === '인성';
  if (d.strength === 'weak') return helps ? { key: 'boost', line: '힘이 채워지는 날이라 미뤄 둔 일을 꺼내기 좋아요.' } : (group === '관성' || group === '재성') ? { key: 'heavy', line: '힘이 많이 드는 날이라 일을 두세 개로 줄여 두세요.' } : null;
  if (d.strength === 'strong') return helps ? { key: 'over', line: '힘이 넘쳐 고집이 세지기 쉬워요. 한 번 더 들어 보세요.' } : { key: 'flow', line: '넘치는 힘을 쓸 곳이 생기는 날이에요.' };
  return null;
}

/**
 * 오늘을 만든 네 겹.
 * @param {object} birth 프로필(date, time, gender, dayRollover)
 * @param {string} date 'YYYY-MM-DD'(한국)
 */
export function flowLayers(birth, date) {
  const chart = natalChart(birth);
  const dm = chart.dayMaster.stem;
  const natalDay = chart.pillars.find(p => p.key === 'day').branch;
  const now = fourPillars({ date });
  const layer = (key, label, pillar, word, extra = {}) => {
    const god = tenGod(dm, pillar.stem), group = groupOfGod(god);
    return { key, label, pillar: pillar.ko, hanja: pillar.hanja, god, group, word: word(group), relation: branchRelation(pillar.branch, natalDay), ...extra };
  };
  const layers = [];
  const year = Number(date.slice(0, 4));
  const d = chart.daeun;
  const cur = d ? d.list.findIndex((x, i) => year >= x.startYear && (i === d.list.length - 1 || year < d.list[i + 1].startYear)) : -1;
  if (cur >= 0) {
    const x = d.list[cur], next = d.list[cur + 1];
    layers.push(layer('decade', '10년', x, g => `${SPAN_WORD[g]} 시기`, { from: x.startYear, to: next ? next.startYear - 1 : null, approximate: d.approximate }));
  }
  layers.push(layer('year', '올해', now.year, g => `${SPAN_WORD[g]} 해`, { sajuYear: now.meta.sajuYear }));
  const m = solarMonthAt(Date.parse(`${date}T12:00:00+09:00`));
  layers.push(layer('month', '이번 달', now.month, g => `${SPAN_WORD[g]} 달`, { from: kstDate(m.termStartMs), to: kstDate(m.termEndMs - 1) }));
  layers.push(layer('day', '오늘', now.day, g => `${GROUP_PLAIN[g]} 날`, { date }));

  const dec = layers.find(l => l.key === 'decade'), yr = layers.find(l => l.key === 'year'), dy = layers.find(l => l.key === 'day');
  if (dec) dec.note = dec.to ? `${dec.to + 1}년부터 '${SPAN_WORD[groupOfGod(d.list[cur + 1].tenGod)]}' 10년으로 넘어가요.` : null;
  yr.note = dec ? (dec.group === yr.group ? '10년 흐름과 같은 방향이라 힘이 겹쳐요.' : `10년 흐름(${SHORT[dec.group]}) 위에 올해는 ${SHORT[yr.group]}이 더해져요.`) : null;
  // "그래서" 한 줄: 가장 개인적인 큰 겹(대운, 없으면 세운)과 오늘을 잇습니다.
  const big = dec ?? yr, span = dec ? '지금 10년은' : '올해는', unit = dec ? '시기' : '해';
  const so = big.group === dy.group
    ? `${dec ? '10년 흐름' : '올해 흐름'}과 오늘이 같은 방향이에요. 오늘은 ${DAY_TOPIC[dy.group]}에 힘을 실어 보세요.`
    : `${span} ${SHORT[big.group]}의 ${unit}라, 오늘 ${DAY_TOPIC[dy.group]}도 ${HOW[big.group]}.`;
  return {
    date, layers, so,
    aligned: big.group === dy.group || (dec ? dec.group === yr.group : false),
    fit: dayFit(chart, now.day.stem),
    // 4단계: 오늘 일진이 내 명식에 닿는 표시(귀인·삼합·공망·역마·도화·형, 많아야 두 개)
    marks: dayMarks(Object.fromEntries(chart.pillars.map(x => [x.key, x])), now.day),
    needsGender: !d,
    basis: '때마침 기준'
  };
}
