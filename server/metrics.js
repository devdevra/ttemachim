// 사용 숫자: 날짜별 개수만 셉니다. 누가 무엇을 썼는지, 일정·메모·대화 내용은 남기지 않아요.
// 같은 사람이 하루에 여러 번 해도 한 번만 세는 것(once)은 사람별 표시를 이틀만 두고 지워요.
import { page, escapeHtml as esc } from './auth.js';

const KEEP = 120 * 86400; // 날짜별 개수는 120일 보관
const MARK = 2 * 86400;   // 하루 한 번 세기용 표시

/** 화면 이름과 뜻. 확인 화면과 API가 이 목록만 씁니다. */
export const METRICS = {
  active: '앱을 연 사람',
  return7: '7일 안에 다시 온 사람',
  why_open: "'왜?' 펼친 사람",
  act_shown: '오늘 한 가지를 받은 사람',
  act_answer: '했어요/못 했어요 답한 수',
  act_done: '했어요',
  after_ask: '미팅 후 한 줄을 물은 자리',
  after_saved: '미팅 후 한 줄을 남긴 자리',
  next_click: '다음 만남 잡기 누른 수',
  chat_total: '마침이 대화 답',
  chat_fallback: '검증기가 바꾼 답',
  chat_out: '범위 밖 안내',
  chat_crisis: '위기 안내',
  chat_basic: '기본 마침이 답(모델 없음)',
  pre_join: '프리런칭 참여',
  pre_chat: '프리런칭 똑똑한 마침이 대화',
  pre_feedback: '프리런칭 의견',
  pre_tester: '내부 테스트 신청'
};
/** 화면에서 보내도 되는 이름(나머지는 서버가 직접 세요). */
export const CLIENT_METRICS = new Set(['why_open', 'next_click']);
/** 비율: [분자, 분모, 이름] */
export const RATES = [
  ['why_open', 'active', "'왜?' 펼침 비율"],
  ['act_answer', 'act_shown', '한 가지 응답률'],
  ['after_saved', 'after_ask', '미팅 후 메모 저장률'],
  ['next_click', 'after_saved', '다음 만남 잡기 전환율'],
  ['return7', 'active', '7일 안 재방문'],
  ['chat_fallback', 'chat_total', '대화 폴백 비율']
];

const key = (date, name) => (name.startsWith('chat_') ? `metrics:chat:${date}:${name.slice(5)}` : `metrics:use:${date}:${name}`);
const DAY = 864e5;
const shift = (date, d) => new Date(Date.parse(`${date}T00:00:00Z`) + d * DAY).toISOString().slice(0, 10);

/**
 * @param {{ store: object, today: () => string }} o
 */
export function createMetrics({ store, today }) {
  const bump = async (name, date = today()) => { if (METRICS[name]) await store.incr(key(date, name), KEEP); };
  return {
    bump,
    /** 사람마다 하루 한 번(또는 tag마다 한 번)만 셉니다. */
    async once(uid, name, tag = '') {
      const date = today();
      if ((await store.incr(`metrics:mark:${date}:${name}:${uid}${tag ? `:${tag}` : ''}`, MARK)) === 1) await bump(name, date);
    },
    /** 앱을 연 날: 하루 첫 방문이면 active, 지난 방문이 1~7일 전이면 return7도 셉니다. */
    async visit(uid) {
      const date = today();
      if ((await store.incr(`metrics:mark:${date}:active:${uid}`, MARK)) !== 1) return;
      await bump('active', date);
      const last = await store.get(`metrics:last:${uid}`);
      if (typeof last === 'string' && last < date && last >= shift(date, -7)) await bump('return7', date);
      await store.set(`metrics:last:${uid}`, date, 30 * 86400);
    },
    /** 최근 days일 표. 오늘이 맨 위. */
    async table(days = 14) {
      const end = today();
      const rows = [];
      for (let i = 0; i < days; i++) {
        const date = shift(end, -i);
        const row = { date };
        for (const name of Object.keys(METRICS)) row[name] = Number(await store.get(key(date, name))) || 0;
        rows.push(row);
      }
      const sum = Object.fromEntries(Object.keys(METRICS).map(n => [n, rows.reduce((s, r) => s + r[n], 0)]));
      const rates = RATES.map(([a, b, label]) => ({ label, num: sum[a], den: sum[b], pct: sum[b] ? Math.round((sum[a] / sum[b]) * 100) : null }));
      return { from: shift(end, -(days - 1)), to: end, rows, sum, rates, labels: METRICS };
    },
    /** 탈퇴하면 사람별 표시도 지워요. */
    async forget(uid) { await store.del(`metrics:last:${uid}`); }
  };
}

const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
// 날짜별 표에 보여 줄 칸(짧은 이름)
const COLS = [['active', '연 사람'], ['return7', '재방문'], ['why_open', '왜?'], ['act_shown', '한 가지'], ['act_answer', '응답'], ['after_ask', '후 물음'], ['after_saved', '후 기록'], ['next_click', '다음 만남'], ['chat_total', '대화'], ['chat_basic', '기본 대화'], ['chat_fallback', '폴백'], ['pre_join', '프리 참여'], ['pre_chat', '프리 대화']];

/** 운영자 확인 화면(스크립트 없음). */
export function metricsPage(t, days) {
  const rate = r => `<li><span>${esc(r.label)}</span><b>${r.pct == null ? '–' : `${r.pct}%`}</b><small>${r.num} / ${r.den}</small></li>`;
  const head = COLS.map(([, h]) => `<th>${esc(h)}</th>`).join('');
  const rows = t.rows.map(r => `<tr><td>${md(r.date)}</td>${COLS.map(([k]) => `<td>${r[k] || ''}</td>`).join('')}</tr>`).join('');
  const picks = [7, 14, 30, 90].map(d => (d === days ? `<b>${d}일</b>` : `<a href="/admin/metrics?days=${d}">${d}일</a>`)).join(' · ');
  return page('사용 숫자', `<h1>사용 숫자</h1>
<p class="small muted">${md(t.from)}~${md(t.to)} · ${picks}<br>개수만 세요. 누가 무엇을 했는지와 일정·메모·대화 내용은 남기지 않아요.</p>
<ul class="mx-rates">${t.rates.map(rate).join('')}</ul>
<div class="mx-wrap"><table class="mx-table"><thead><tr><th>날짜</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
<p class="small muted mx-notes">연 사람: 그날 오늘 탭을 연 사람(하루 한 번). 재방문: 그중 지난 방문이 1~7일 전인 사람. 왜?: '왜 이렇게 나왔나요?'를 펼친 사람(하루 한 번). 응답: 오늘 한 가지에 했어요/못 했어요를 처음 답한 수. 후 물음·후 기록: 미팅 후 한 줄을 물은 자리와 실제로 남긴 자리. 다음 만남: '다음 만남 잡기'를 누른 수. 폴백: 대화 검증기가 정해 둔 문장으로 바꾼 답.</p>`);
}
