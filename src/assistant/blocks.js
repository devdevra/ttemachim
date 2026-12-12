// 대화 답 아래에 붙는 정리 카드(agent UI).
// 모델이 쓴 글을 다시 읽어 내지 않고, 이번 턴에 실제로 부른 도구의 결과만으로 만듭니다.
// 그래서 카드의 날짜·시간·제목은 캘린더와 계산 엔진에서 나온 그대로예요.
const KST = 9 * 3600e3, DAY = 864e5;
const kstDate = ms => new Date(ms + KST).toISOString().slice(0, 10);
const MAX_DAYS = 14; // 이보다 긴 기간이면 일정 있는 날만 보여 줘요.
const MAX_ITEMS = 40;

/** 이번 턴(마지막 사용자 말 뒤)의 도구 호출과 결과를 짝지어요. 오류 난 호출은 뺍니다. */
export function toolRuns(messages) {
  const i = messages.map(m => m.role).lastIndexOf('user');
  const turn = messages.slice(i + 1);
  const calls = new Map(turn.filter(m => m.role === 'assistant').flatMap(m => m.toolCalls ?? []).map(c => [c.id, c]));
  return turn.filter(m => m.role === 'tool').flatMap(m => m.results)
    .filter(r => !r.isError && calls.has(r.id))
    .map(r => ({ name: calls.get(r.id).name, input: calls.get(r.id).input ?? {}, output: r.output }));
}

export function eventsBlock(run, pending = []) {
  const from = Date.parse(run.input.from), to = Date.parse(run.input.to);
  if (Number.isNaN(from) || Number.isNaN(to) || to <= from) return null;
  const pick = e => ({ id: e.id, title: e.title, start: e.start, end: e.end, ...(e.allDay ? { allDay: true } : {}), ...(e.counterpart ? { counterpart: e.counterpart } : {}), ...(e.busy === false ? { free: true } : {}) });
  const items = run.output.events.slice(0, MAX_ITEMS).map(pick);
  // 같은 기간에 걸친 승인 대기 후보(추천 시간 기준)도 함께, 아직 확정 아님 표시로.
  const waiting = pending.filter(p => p.action !== 'cancel' && p.action !== 'move').flatMap(p => {
    const s = Date.parse(p.options[0].start);
    return s >= from && s < to ? [{ proposalId: p.id, title: p.title, start: p.options[0].start, end: p.options[0].end, pending: true }] : [];
  });
  const all = [...items, ...waiting].sort((a, b) => a.start.localeCompare(b.start));
  const first = kstDate(from), last = kstDate(to - 1);
  const span = Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY) + 1;
  const byDay = new Map();
  if (span <= MAX_DAYS) for (let d = 0; d < span; d++) byDay.set(kstDate(Date.parse(`${first}T00:00:00+09:00`) + d * DAY), []);
  for (const e of all) {
    const d = kstDate(Math.max(Date.parse(e.start), from));
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(e);
  }
  const days = [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => ({ date, items: list }));
  return { type: 'events', from: first, to: last, count: items.length, days, more: run.output.events.length > MAX_ITEMS };
}

function briefingBlock(b) {
  return {
    type: 'briefing', date: b.date, empty: b.empty,
    headline: b.personal?.headline ?? null,
    outfit: b.outfit ? { line: b.outfit.line, hex: b.outfit.accent?.hex ?? null, name: b.outfit.accent?.name ?? null, base: b.outfit.base } : null,
    items: b.cards.map(c => ({ id: c.eventId, start: c.start, end: c.end, time: c.time, title: c.title, kindKo: c.kindKo, attitude: c.attitude })),
    alerts: b.alerts.map(a => a.text), free: b.free, freeTip: b.freeTip ?? null
  };
}

function adviceBlock(a) {
  return {
    type: 'advice', id: a.eventId, title: a.title, start: a.start, kindKo: a.kindKo, dressKo: a.dressKo,
    outfit: a.outfit.line, hex: a.outfit.accent?.hex ?? null, color: a.outfit.accent?.name ?? null,
    attitude: a.attitude, prep: a.prep, timing: a.timing, person: a.person?.line ?? null, needsProfile: !!a.needsProfile
  };
}

/**
 * @param {object[]} messages chatTurn이 돌려준 전체 메시지
 * @param {{ created: object[], pending: object[], reply: string }} ctx 이번 턴에 새로 올린 후보, 지금 승인 대기 전체, 모델의 답
 * @returns {object[]} 화면에 보여 줄 카드 목록(최대 3개)
 */
export function buildBlocks(messages, { created = [], pending = [], reply = '' } = {}) {
  const runs = toolRuns(messages);
  const last = name => runs.filter(r => r.name === name).at(-1);
  const out = [];
  const proposed = created.length > 0;

  // 후보를 올린 턴의 list_events는 겹침 확인용이라 따로 보여 주지 않아요(승인 카드가 주인공).
  if (!proposed) {
    const ev = runs.filter(r => r.name === 'list_events')
      .sort((a, b) => (Date.parse(b.input.to) - Date.parse(b.input.from)) - (Date.parse(a.input.to) - Date.parse(a.input.from)))[0];
    const b = ev && eventsBlock(ev, pending);
    if (b) out.push(b);
  }
  const br = last('get_daily_briefing'); if (br) out.push(briefingBlock(br.output));
  const ad = last('get_meeting_advice'); if (ad && !br) out.push(adviceBlock(ad.output));
  const ft = last('find_times_with');
  if (ft && !proposed && ft.output.options.length) out.push({ type: 'times', person: ft.output.person, options: ft.output.options });
  const tr = last('get_tarot');
  if (tr) out.push({ type: 'tarot', kind: tr.output.kind, title: tr.output.title ?? null, cards: tr.output.kind === 'daily' ? [tr.output.card] : tr.output.cards, note: tr.output.note });
  const ms = last('get_my_saju');
  if (ms) { const m = ms.output; out.push({ type: 'saju', title: m.title, dayPillar: m.dayPillar, one: m.one, keywords: m.keywords, strength: m.strength, thick: m.thick, useful: m.useful, note: m.note }); }
  const yf = last('get_yearly_fortune');
  if (yf) { const f = yf.output; out.push({ type: 'fortune', year: f.year, pillar: f.pillar, theme: f.theme, areas: f.areas, goodMonths: f.goodMonths.map(m => m.name) }); }

  // 이번 턴에 올린 게 아닌 승인 대기 후보를 답이 언급하면, 바로 고르러 갈 수 있게 줄로 묶어요.
  const old = pending.filter(p => !created.some(c => c.id === p.id));
  if (old.length && (/승인|후보/.test(reply) || old.some(p => reply.includes(p.title)))) {
    out.push({ type: 'pending', items: old.map(p => ({ id: p.id, title: p.title, action: p.action ?? 'create', start: p.options[0].start, count: p.options.length })) });
  }
  return out.slice(0, 3);
}
