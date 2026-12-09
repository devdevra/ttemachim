// 기둥 사이 관계·12운성·공망·길신. 모두 규칙 계산이고 AI를 쓰지 않습니다.
// 근거와 범위: 기획 문서 "때마침 사주 분석 고도화와 보여주기 기획"(2026-12-06) 4단계.
//  - 지지 관계: 육합, 충, 삼합(세 글자 전부 또는 가운데 글자를 낀 반합), 방합(세 글자 전부), 형(寅巳申·丑戌未 삼형, 子卯 상형, 辰午酉亥 자형).
//  - 천간 관계: 천간합(甲己·乙庚·丙辛·丁壬·戊癸), 천간충(甲庚·乙辛·丙壬·丁癸).
//  - 12운성: 일간이 각 지지에서 어떤 단계인지. 양간은 장생부터 순행, 음간은 역행(戊는 丙, 己는 丁과 같은 표).
//  - 공망: 일주가 속한 순(旬)에서 짝이 없는 두 지지.
//  - 길신은 네 가지만 씁니다(천을귀인·역마·도화·화개). 흉살은 쓰지 않습니다(때마침 기준, 2026-12-07).
// 교차 검증: test/relations.test.js가 lunar-javascript(EightChar)의 12운성·공망과 대조합니다.
import { STEMS, BRANCHES } from './pillars.js';

const EL = ['wood', 'fire', 'earth', 'metal', 'water'];
const key2 = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const BR_HAP = new Map([['0-1', 'earth'], ['2-11', 'wood'], ['3-10', 'fire'], ['4-9', 'metal'], ['5-8', 'water'], ['6-7', 'fire']]);
const BR_CHUNG = new Set(['0-6', '1-7', '2-8', '3-9', '4-10', '5-11']);
const STEM_HAP = new Map([['0-5', 'earth'], ['1-6', 'metal'], ['2-7', 'water'], ['3-8', 'wood'], ['4-9', 'fire']]);
const STEM_CHUNG = new Set(['0-6', '1-7', '2-8', '3-9']);
// 삼합: [생지, 왕지(가운데), 고지]
export const SAMHAP = [{ b: [8, 0, 4], el: 'water' }, { b: [2, 6, 10], el: 'fire' }, { b: [5, 9, 1], el: 'metal' }, { b: [11, 3, 7], el: 'wood' }];
export const BANGHAP = [{ b: [2, 3, 4], el: 'wood' }, { b: [5, 6, 7], el: 'fire' }, { b: [8, 9, 10], el: 'metal' }, { b: [11, 0, 1], el: 'water' }];
const SAMHYEONG = [[2, 5, 8], [1, 10, 7]];
const SELF_HYEONG = new Set([4, 6, 9, 11]);

export const STAGES = ['장생', '목욕', '관대', '건록', '제왕', '쇠', '병', '사', '묘', '절', '태', '양'];
export const STAGE_PLAIN = {
  장생: '새로 시작하는 힘', 목욕: '꾸미고 드러내는 힘', 관대: '자리를 잡아 가는 힘', 건록: '스스로 서는 힘', 제왕: '가장 센 힘', 쇠: '노련하게 고르는 힘',
  병: '조심스럽게 살피는 힘', 사: '멈추고 생각하는 힘', 묘: '모아 두는 힘', 절: '끊고 새로 바꾸는 힘', 태: '새 구상을 품는 힘', 양: '천천히 키우는 힘'
};
const BIRTH = [11, 6, 2, 9, 2, 9, 5, 0, 8, 3]; // 천간별 장생 자리

/** 12운성: 일간(천간) stem이 지지 branch에서 몇 번째 단계인지 */
export function lifeStage(stem, branch) {
  const s = BIRTH[stem];
  const i = stem % 2 === 0 ? (branch - s + 12) % 12 : (s - branch + 12) % 12;
  return STAGES[i];
}

/** 공망: 기둥(stem, branch)이 속한 순에서 빈 두 지지 */
export function emptyBranches(stem, branch) {
  const head = (branch - stem + 12) % 12; // 그 순의 甲이 앉은 지지
  return [(head + 10) % 12, (head + 11) % 12];
}

// 천을귀인: 일간 기준 두 지지
const GUIIN = [[1, 7], [0, 8], [11, 9], [11, 9], [1, 7], [0, 8], [1, 7], [2, 6], [3, 5], [3, 5]];
const groupOf = b => SAMHAP.find(g => g.b.includes(b));
// 삼합 무리별 역마(생지와 충), 도화(왕지 다음), 화개(고지)
const yeokma = b => (groupOf(b).b[0] + 6) % 12;
const dohwa = b => [9, 3, 6, 0][SAMHAP.indexOf(groupOf(b))]; // 申子辰→酉, 寅午戌→卯, 巳酉丑→午, 亥卯未→子
const hwagae = b => groupOf(b).b[2];

export const GILSIN = {
  guiin: { name: '천을귀인', line: '도움을 주는 사람이 나타나기 쉬워요. 막히면 먼저 도움을 청해 보세요.' },
  yeokma: { name: '역마', line: '움직일수록 기회가 생겨요. 출장·외근처럼 이동이 많은 일과 잘 맞아요.' },
  dohwa: { name: '도화', line: '사람의 눈길을 끄는 힘이 있어요. 발표·영업·첫 만남에서 살아나요.' },
  hwagae: { name: '화개', line: '혼자 깊이 파고드는 힘이 있어요. 기획·연구·글쓰기에 좋아요.' }
};

const POS = { year: '연', month: '월', day: '일', hour: '시' };
export const POS_PLAIN = { year: '바깥·윗사람', month: '일터', day: '나와 가까운 사람', hour: '아랫사람·결과' };
const EL_PLAIN = { wood: '나무(목)', fire: '불(화)', earth: '흙(토)', metal: '쇠(금)', water: '물(수)' };
const jo = (w, a, b) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? a : b; };
// 'A(연)과 B(일)' + 끝 조사(이/가 등)는 괄호 앞 낱말 받침으로 고릅니다.
const both = (a, b, end = null) => `${POS_PLAIN[a]}(${POS[a]})${jo(POS_PLAIN[a], '과', '와')} ${POS_PLAIN[b]}(${POS[b]})${end ? jo(POS_PLAIN[b], end[0], end[1]) : ''}`;

/**
 * 네 기둥 사이 관계.
 * @param {{year,month,day,hour?}} p 기둥마다 stem, branch
 * @returns {{ kind:string, name:string, hanja:string, where:string[], element?:string, tone:'good'|'care'|'mix', line:string }[]}
 */
export function pillarRelations(p) {
  const keys = ['year', 'month', 'day', 'hour'].filter(k => p[k]);
  const out = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const a = keys[i], b = keys[j], A = p[a], B = p[b];
    const sk = key2(A.stem, B.stem), bk = key2(A.branch, B.branch);
    if (STEM_HAP.has(sk)) out.push({ kind: 'stemHap', name: '천간합', hanja: STEMS[A.stem] + STEMS[B.stem], where: [a, b], element: STEM_HAP.get(sk), tone: 'good', line: `${both(a, b)}의 겉 기운이 서로 끌려요. 그 사이 일은 말이 잘 통해요.` });
    if (STEM_CHUNG.has(sk)) out.push({ kind: 'stemChung', name: '천간충', hanja: STEMS[A.stem] + STEMS[B.stem], where: [a, b], tone: 'care', line: `${both(a, b)}의 생각이 엇갈리기 쉬워요. 중요한 건 글로 맞춰 두세요.` });
    if (BR_HAP.has(bk)) out.push({ kind: 'hap', name: '육합', hanja: BRANCHES[A.branch] + BRANCHES[B.branch], where: [a, b], element: BR_HAP.get(bk), tone: 'good', line: `${both(a, b, ['이', '가'])} 서로 묶여 있어요. 그 사이는 손발이 잘 맞아요.` });
    if (BR_CHUNG.has(bk)) out.push({ kind: 'chung', name: '충', hanja: BRANCHES[A.branch] + BRANCHES[B.branch], where: [a, b], tone: 'care', line: `${both(a, b, ['이', '가'])} 부딪혀요. 그 사이 일은 변화가 잦으니 미리 대비해 두세요.` });
    if (bk === '0-3') out.push({ kind: 'hyeong', name: '형', hanja: BRANCHES[A.branch] + BRANCHES[B.branch], where: [a, b], tone: 'care', line: `${both(a, b)} 사이가 날카로워지기 쉬워요. 예의와 절차를 챙기세요.` });
    if (A.branch === B.branch && SELF_HYEONG.has(A.branch)) out.push({ kind: 'hyeong', name: '자형', hanja: BRANCHES[A.branch] + BRANCHES[B.branch], where: [a, b], tone: 'care', line: `${both(a, b)}에 같은 글자가 겹쳐 스스로를 몰아붙이기 쉬워요. 쉬는 시간을 일정에 넣어 두세요.` });
  }
  const at = b => keys.filter(k => p[k].branch === b);
  const combo = (list, kind, name, needCenter) => {
    for (const g of list) {
      const hit = g.b.map(at);
      const n = hit.filter(x => x.length).length;
      const full = n === 3;
      const half = needCenter && n === 2 && hit[1].length;
      if (!full && !half) continue;
      const where = [...new Set(hit.flat())];
      const hanja = g.b.filter((_, i) => hit[i].length).map(b => BRANCHES[b]).join('');
      out.push({ kind, name: full ? name : '반합', hanja, where, element: g.el, tone: 'mix',
        line: full ? `${hanja} 세 글자가 모여 ${EL_PLAIN[g.el]} 기운 한 덩어리를 이뤄요. 이 기운이 겉보다 크게 움직여요.` : `${hanja} 두 글자가 반쯤 모여 ${EL_PLAIN[g.el]} 기운 쪽으로 기울어요.` });
    }
  };
  combo(SAMHAP, 'samhap', '삼합', true);
  combo(BANGHAP, 'banghap', '방합', false);
  for (const t of SAMHYEONG) {
    const hit = t.map(at);
    if (hit.every(x => x.length)) out.push({ kind: 'hyeong', name: '삼형', hanja: t.map(b => BRANCHES[b]).join(''), where: [...new Set(hit.flat())], tone: 'care', line: '세 글자가 서로를 몰아붙이는 모양이에요. 책임이 몰릴 때는 나눠 맡기세요.' });
  }
  return out;
}

/** 길신 네 가지: 일간(귀인), 일지·연지(역마·도화·화개) 기준으로 다른 기둥에 있는지 봅니다. */
export function gilsin(p) {
  const keys = ['year', 'month', 'day', 'hour'].filter(k => p[k]);
  const found = new Map();
  const mark = (id, b, base) => {
    for (const k of keys) if (k !== base && p[k].branch === b) {
      const f = found.get(id) ?? { id, ...GILSIN[id], hanja: '', where: [] };
      if (!f.where.includes(k)) f.where.push(k);
      if (!f.hanja.includes(BRANCHES[b])) f.hanja += BRANCHES[b];
      found.set(id, f);
    }
  };
  for (const b of GUIIN[p.day.stem]) mark('guiin', b, null);
  for (const base of ['day', 'year']) {
    const b = p[base].branch;
    mark('yeokma', yeokma(b), base); mark('dohwa', dohwa(b), base); mark('hwagae', hwagae(b), base);
  }
  return ['guiin', 'yeokma', 'dohwa', 'hwagae'].filter(id => found.has(id)).map(id => found.get(id));
}

/** 명식 관계 묶음. natalChart가 붙여 줍니다. */
export function chartRelations(p) {
  const keys = ['hour', 'day', 'month', 'year'].filter(k => p[k]);
  return {
    stages: Object.fromEntries(keys.map(k => { const s = lifeStage(p.day.stem, p[k].branch); return [k, { stage: s, plain: STAGE_PLAIN[s] }]; })),
    empty: emptyBranches(p.day.stem, p.day.branch).map(b => ({ branch: b, hanja: BRANCHES[b] })),
    relations: pillarRelations(p),
    gilsin: gilsin(p)
  };
}

const DAY_MARK = {
  guiin: '도움 주는 사람이 오는 날(천을귀인)이에요. 부탁할 일은 오늘 꺼내 보세요.',
  yeokma: '움직임이 많은 날(역마)이에요. 이동 시간을 넉넉히 잡으세요.',
  dohwa: '눈길이 모이는 날(도화)이에요. 발표·첫 만남에 좋아요.',
  empty: '헛도는 일이 생기기 쉬운 날(공망)이에요. 큰 결정은 확인을 한 번 더 받으세요.',
  hyeong: '날이 서기 쉬운 날(형)이에요. 절차와 문서를 꼼꼼히 챙기세요.'
};

/**
 * 오늘 일진이 내 명식에 닿는 표시. 많아야 두 개.
 * @param {{year,month,day,hour?}} p 내 네 기둥
 * @param {{stem,branch}} today 오늘 일주
 * @returns {{ key:string, line:string }[]}
 */
export function dayMarks(p, today) {
  const b = today.branch, me = p.day;
  const branches = ['year', 'month', 'day', 'hour'].filter(k => p[k]).map(k => p[k].branch);
  const out = [];
  if (GUIIN[me.stem].includes(b)) out.push({ key: 'guiin', line: DAY_MARK.guiin });
  for (const g of SAMHAP) {
    if (!g.b.includes(b)) continue;
    const others = g.b.filter(x => x !== b);
    if (others.every(x => branches.includes(x)) && !g.b.every(x => branches.includes(x))) {
      out.push({ key: 'samhap', element: g.el, line: `오늘 글자가 내 사주와 모여 ${EL_PLAIN[g.el]} 기운 한 덩어리를 이뤄요. 그 기운 쪽 일이 잘 풀려요.` });
    }
  }
  if (emptyBranches(me.stem, me.branch).includes(b)) out.push({ key: 'empty', line: DAY_MARK.empty });
  if (b === yeokma(me.branch)) out.push({ key: 'yeokma', line: DAY_MARK.yeokma });
  if (b === dohwa(me.branch)) out.push({ key: 'dohwa', line: DAY_MARK.dohwa });
  const hy = SAMHYEONG.some(t => t.includes(b) && t.includes(me.branch) && b !== me.branch) || key2(b, me.branch) === '0-3';
  if (hy) out.push({ key: 'hyeong', line: DAY_MARK.hyeong });
  return out.slice(0, 2);
}
