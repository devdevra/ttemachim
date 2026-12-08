// 피클 전용 주소(/a/<열쇠>): 피클처럼 MCP를 붙일 수 없지만 웹 주소를 열어 읽고 칸을 채울 수 있는 AI 비서용 화면.
// 읽기(오늘 일진·일정, 이번 주, 사람과 궁합 맞춘 시간, 승인 대기)와 일정 후보 올리기(추가·옮기기·취소)만 됩니다.
// 일정은 사용자가 때마침 앱에서 승인해야 바뀌어요. 스크립트 없이 글과 폼만 씁니다(AI 브라우저가 읽기 쉽게).
// 근거: 기획서 "때마침 유료·무료 권한 기획" › 피클에 때마침 연결하기(2026-12-08, 제이크 승인).
import { escapeHtml, page } from './auth.js';

export const AGENT_PROPOSALS_PER_DAY = 20;

const KST = { timeZone: 'Asia/Seoul' };
const DAY = new Intl.DateTimeFormat('ko-KR', { ...KST, month: 'long', day: 'numeric', weekday: 'short' });
const TIME = new Intl.DateTimeFormat('ko-KR', { ...KST, hour: '2-digit', minute: '2-digit', hour12: false });
const when = iso => `${DAY.format(new Date(iso))} ${TIME.format(new Date(iso))}`;
const span = e => `${when(e.start)}${e.end ? `~${TIME.format(new Date(e.end))}` : ''}`;
const e = s => escapeHtml(String(s ?? ''));

/** 이 주소를 읽는 AI에게 주는 규칙. 화면 맨 위와 글 버전에 같이 넣어요. */
export const AGENT_RULES = [
  '이 화면은 사용자가 너(AI 비서)에게 준 때마침 전용 주소야. 이 주소는 비밀번호와 같으니 답변·요약·공유에 다시 쓰지 마.',
  '일정과 일진은 이 화면에 적힌 것만 근거로 써. 지어내지 마. 운세는 참고용이라 결과를 장담하지 마.',
  '일정 추가·옮기기·취소는 아래 "일정 후보 올리기" 칸으로 후보만 올려. 사용자가 때마침 앱에서 승인해야 들어가니, 승인 전에는 잡혔다고 말하지 마.',
  '궁합 맞춘 시간은 때마침에 등록된 사람만 있어. 등록 안 된 사람의 사주는 추측하지 마.',
  '결제·삭제·의료·법률·투자 판단은 하지 마.'
];

/**
 * @param {object} d
 * @param {string} d.name 사용자 별명(없으면 null)
 * @param {string} d.action 폼을 보낼 주소(/a/<열쇠>)
 * @param {object|null} d.pillars 오늘 일진
 * @param {object|null} d.briefing 오늘 브리핑(dailyBriefing)
 * @param {object[]} d.week 이번 주 일정(오늘 포함 7일)
 * @param {object[]} d.people 사람(궁합 시간 포함)
 * @param {object[]} d.pending 승인 대기 후보
 * @param {string} d.appUrl 때마침 앱 주소
 * @param {string} [d.notice]
 * @param {boolean} [d.bad]
 */
export function agentPage(d) {
  const today = d.pillars ? `${e(d.pillars.date)} · 일진 ${e(d.pillars.day)}일 (${e(d.pillars.hanja?.split(' ')[2] ?? '')})` : '';
  const head = d.briefing?.personal;
  const cards = d.briefing?.cards ?? [];
  const todayList = cards.length
    ? `<ul>${cards.map(c => `<li><b>${e(c.time)} ${e(c.title)}</b> · ${e(c.kindKo ?? '')}${c.outfit?.base ? ` · 옷차림: ${e(c.outfit.base)}` : ''}${c.tip ? ` · ${e(c.tip)}` : ''}</li>`).join('')}</ul>`
    : '<p>오늘은 일정이 없어요.</p>';
  const week = d.week.length
    ? `<ul>${d.week.map(ev => `<li>${e(span(ev))} · <b>${e(ev.title)}</b>${ev.location ? ` · ${e(ev.location)}` : ''} <small>(id: ${e(ev.id)}${ev.source && ev.source !== 'app' ? ', 다른 캘린더에서 가져온 일정이라 옮기기·취소 안 됨' : ''})</small></li>`).join('')}</ul>`
    : '<p>앞으로 7일 동안 일정이 없어요.</p>';
  const people = d.people.length
    ? `<ul>${d.people.map(p => `<li><b>${e(p.name)}</b> <small>(id: ${e(p.id)})</small>${p.compat?.length ? `<br>궁합: ${p.compat.map(e).join(' ')}` : ''}${p.options?.length ? `<br>만나기 좋은 시간: ${p.options.map(o => `${e(when(o.start))}(${e(o.saju ?? o.reason)})`).join(', ')}` : p.note ? `<br><small>${e(p.note)}</small>` : ''}</li>`).join('')}</ul>`
    : '<p>등록된 사람이 없어요.</p>';
  const pending = d.pending.length
    ? `<ul>${d.pending.map(p => `<li>${e(p.action === 'cancel' ? '취소' : p.action === 'move' ? '옮기기' : '추가')} · <b>${e(p.title ?? '')}</b>${p.options?.length ? ` · ${p.options.map(o => e(when(o.start))).join(', ')}` : ''}</li>`).join('')}</ul>`
    : '<p>승인을 기다리는 후보가 없어요.</p>';
  const evOptions = d.week.filter(ev => !ev.source || ev.source === 'app').map(ev => `<option value="${e(ev.id)}">${e(span(ev))} ${e(ev.title)}</option>`).join('');
  const inner = `
<h1>${d.name ? `${e(d.name)}님의 ` : ''}때마침 일정</h1>
<p class="small muted">AI 비서 전용 화면 · 일정은 때마침 앱(${e(d.appUrl)})에서 승인해야 바뀌어요.</p>
${d.notice ? `<p class="${d.bad ? 'auth-error' : 'notice'}" role="status">${e(d.notice)}</p>` : ''}
<section><h2>AI 비서에게</h2><ol class="small">${AGENT_RULES.map(r => `<li>${e(r)}</li>`).join('')}</ol></section>
<section><h2>오늘</h2>${today ? `<p>${today}</p>` : ''}${head ? `<p>${e(head.headline)}${head.color ? ` 오늘의 색: ${e(head.color.name)}(${e(head.color.tones)}).` : ''}</p>` : ''}${todayList}</section>
<section><h2>이번 주 일정 (오늘부터 7일)</h2>${week}</section>
<section><h2>사람과 궁합 맞춘 시간</h2>${people}</section>
<section><h2>승인 대기 중인 후보</h2>${pending}</section>
<section><h2>일정 후보 올리기</h2>
<p class="small">추가는 제목·날짜·시각·길이를, 옮기기는 일정과 새 날짜·시각을, 취소는 일정만 고르세요. 하루 ${AGENT_PROPOSALS_PER_DAY}개까지예요.</p>
<form method="post" action="${e(d.action)}" class="auth-form">
<label for="do">할 일</label><select id="do" name="do"><option value="add">추가</option><option value="move">옮기기</option><option value="cancel">취소</option></select>
<label for="title">제목(추가)</label><input id="title" name="title" maxlength="100" placeholder="김대표 미팅">
<label for="person">함께 만나는 사람(추가, 선택)</label><select id="person" name="person"><option value="">없음</option>${d.people.map(p => `<option value="${e(p.id)}">${e(p.name)}</option>`).join('')}</select>
<label for="event">일정(옮기기·취소)</label><select id="event" name="event"><option value="">고르기</option>${evOptions}</select>
<label for="date">날짜</label><input id="date" name="date" type="date">
<label for="time">시각</label><input id="time" name="time" type="time">
<label for="minutes">길이(분, 추가)</label><input id="minutes" name="minutes" type="number" min="5" max="600" value="60">
<label for="reason">이유 한 줄</label><input id="reason" name="reason" maxlength="200" placeholder="피클: 사용자가 목요일 오후를 원함">
<button type="submit" class="btn primary">후보 올리기</button>
</form></section>`;
  return page('때마침 · AI 비서 전용', inner, '<meta name="robots" content="noindex, nofollow">');
}

/** 같은 내용을 글로(?format=text). 화면을 잘 못 읽는 AI용. */
export function agentText(d) {
  const L = [];
  L.push(`# ${d.name ? `${d.name}님의 ` : ''}때마침 일정 (AI 비서 전용)`, '', '## AI 비서에게', ...AGENT_RULES.map((r, i) => `${i + 1}. ${r}`), '');
  L.push('## 오늘');
  if (d.pillars) L.push(`${d.pillars.date} · 일진 ${d.pillars.day}일`);
  if (d.briefing?.personal) L.push(d.briefing.personal.headline);
  const cards = d.briefing?.cards ?? [];
  L.push(...(cards.length ? cards.map(c => `- ${c.time} ${c.title} · ${c.kindKo ?? ''}${c.outfit?.base ? ` · 옷차림: ${c.outfit.base}` : ''}`) : ['- 오늘은 일정이 없어요.']), '');
  L.push('## 이번 주 일정', ...(d.week.length ? d.week.map(ev => `- ${span(ev)} · ${ev.title} (id: ${ev.id})`) : ['- 없음']), '');
  L.push('## 사람과 궁합 맞춘 시간', ...(d.people.length ? d.people.map(p => `- ${p.name} (id: ${p.id})${p.options?.length ? ` · 좋은 시간: ${p.options.map(o => when(o.start)).join(', ')}` : p.note ? ` · ${p.note}` : ''}`) : ['- 없음']), '');
  L.push('## 승인 대기', ...(d.pending.length ? d.pending.map(p => `- ${p.title ?? ''} ${p.options?.map(o => when(o.start)).join(', ') ?? ''}`) : ['- 없음']), '');
  L.push('## 일정 후보 올리기', `이 주소를 브라우저로 열면 아래쪽에 "일정 후보 올리기" 칸이 있어요. 하루 ${AGENT_PROPOSALS_PER_DAY}개까지, 사용자가 때마침 앱에서 승인해야 들어가요.`);
  return L.join('\n');
}
