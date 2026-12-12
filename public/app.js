// 때마침 화면. 서버 API만 부르고, 키나 캘린더 쓰기 권한은 화면에 두지 않습니다.
import { createMascot, can3D } from '/mascot.js';
const $ = s => document.querySelector(s);
// 안드로이드 앱(Capacitor) 안이면 native.js가 만든 연결층, 웹이면 null
const NATIVE = window.ttmNative ?? null;
const LOGIN_URL = NATIVE ? NATIVE.loginUrl : '/login';
const api = async (path, body) => {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) });
  if (res.status === 401) { NATIVE?.setToken(null); location.href = LOGIN_URL; throw new Error('로그인이 필요해요.'); }
  const data = await res.json().catch(() => ({ error: '응답을 읽지 못했어요.' }));
  if (!res.ok) throw Object.assign(new Error(data.error ?? '오류가 났어요.'), { data, upsell: !!data.upsell || res.status === 403 && /유료 플랜/.test(data.error ?? '') });
  return data;
};
// 잠긴 기능 자리에 붙이는 '플랜 보기' 한 줄 링크
const planLink = () => el('button', { type: 'button', class: 'link-btn small', 'data-card': 'plan-card' }, '플랜 보기');
// 사용 숫자: 정해 둔 이름만 보내요(내용 없음). 실패해도 화면엔 영향 없어요.
const metric = name => { api('/api/metric', { name }).catch(() => {}); };
// '왜 이렇게 나왔나요?'를 펼치면 한 번 세요(서버가 사람마다 하루 한 번만 셉니다).
document.addEventListener('toggle', e => {
  const d = e.target;
  if (d instanceof HTMLDetailsElement && d.open && /^왜/.test(d.querySelector(':scope > summary')?.textContent ?? '')) metric('why_open');
}, true);
const KO = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' });
const KO_T = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' });
const when = iso => `${KO.format(new Date(iso))} ${KO_T.format(new Date(iso))}`;
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); } for (const k of kids) if (k != null && k !== false) n.append(k); return n; };

const COLOR_KO = { wood: '청록', fire: '다홍', earth: '황토', metal: '은백', water: '쪽빛' };
/** 받침이 있으면 '이', 없으면 '가' */
const iga = w => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return c >= 0 && c < 11172 && c % 28 ? '이' : '가'; };
const EL_KO = { wood: '목', fire: '화', earth: '토', metal: '금', water: '수' };
const HANJA_EL = { wood: '木', fire: '火', earth: '土', metal: '金', water: '水' };
const EL_PLAIN = { wood: '나무(목)', fire: '불(화)', earth: '흙(토)', metal: '쇠(금)', water: '물(수)' };
const USEFUL_WHY = { support: '나를 받치는 힘이 적은 편이라 힘을 보태는 기운이에요.', release: '나를 받치는 힘이 많은 편이라 그 힘을 흘려보낼 기운이에요.', winter: '추운 달에 태어나 온기를 더하는 기운이에요.', summer: '더운 달에 태어나 열을 식히는 기운이에요.', thin: '가장 얇은 기운을 채워요.' };
const EL_HEX = { wood: '#398477', fire: '#D75D47', earth: '#CC943E', metal: '#9AA1AD', water: '#315B9B' };
let state = null;
const mascot = createMascot({ hero: $('#mascot-hero'), chat: $('#mascot-chat') });
/** 화면이 다 뜬 뒤 쉬는 시간에 */
const later = fn => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 1500));
const shown = new Set();

const VIEWS = ['today', 'cal', 'chat', 'people', 'saju', 'settings'];
const SHEETS = ['#meeting', '#person', '#new-event', '#search', '#report'];
/** 시트를 닫을 때는 아래로 내려가는 움직임을 먼저 보여 줘요(열 때보다 짧게) */
function closeSheet(d) {
  if (!d.open || d.classList.contains('closing')) return;
  d.classList.add('closing');
  const ms = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 140 : 190;
  setTimeout(() => { d.classList.remove('closing'); if (d.open) d.close(); }, ms);
}
let current = 'today';
let pendingGo = null;
const finePointer = () => window.matchMedia?.('(pointer: fine)').matches;

let lastIdx = 0;
// 하단 바 알약: 고른 탭으로 미끄러져요. 옮겨 가는 동안 두 탭을 잇듯 늘어났다가 줄어요.
function moveTabInd(view, still) {
  const nav = $('.tabs'), ind = $('#tab-ind');
  const pill = nav?.querySelector(`button[data-go="${view}"]:not(.tab-fab) .tab-pill`);
  if (!ind || !pill || !nav.offsetParent) { if (ind) { ind.style.opacity = '0'; ind._vis = false; } return; }
  const nr = nav.getBoundingClientRect(), r = pill.getBoundingClientRect();
  const to = { x: r.left - nr.left, y: r.top - nr.top, w: r.width }, from = ind._at;
  // 폭(width)은 건드리지 않고 transform만 움직여요(레이아웃을 다시 계산하지 않게). 늘어나는 건 scaleX.
  Object.assign(ind.style, { opacity: '1', top: `${to.y}px`, transform: `translateX(${to.x}px)` });
  if (!still && ind._vis && from && from.x !== to.x && ind.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    const x0 = Math.min(from.x, to.x), x1 = Math.max(from.x + from.w, to.x + to.w);
    ind.animate([{ transform: `translateX(${from.x}px) scaleX(1)` }, { transform: `translateX(${x0}px) scaleX(${(x1 - x0) / to.w})`, offset: 0.45 }, { transform: `translateX(${to.x}px) scaleX(1)` }], { duration: 320, easing: 'cubic-bezier(.4, 0, .2, 1)' });
  }
  ind._at = to; ind._vis = true; nav.classList.add('ind-on');
}
window.addEventListener('resize', () => moveTabInd(current, true));

/** 화면을 바꿔요. 뒤로 가기 기록은 nav()가 맡아요. */
function show(view) {
  if (!VIEWS.includes(view)) view = 'today';
  const changed = view !== current;
  current = view;
  for (const v of VIEWS) $(`#view-${v}`).hidden = v !== view;
  if (changed) {
    // 탭 전환은 하루에 수십 번이라 옆 이동 없이 짧은 투명도만(Emil 기준).
    const i = VIEWS.indexOf(view), sec = $(`#view-${view}`);
    lastIdx = i;
    sec.classList.remove('enter'); void sec.offsetWidth; sec.classList.add('enter');
  }
  document.querySelectorAll('.tabs button').forEach(b => { if (b.dataset.go === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  moveTabInd(view);
  document.body.classList.toggle('chatting', view === 'chat');
  if (changed && view !== 'chat') window.scrollTo(0, 0);
  if (view === 'chat') { chatIntro(); renderPendingInLog(); if (finePointer()) $('#input').focus({ preventScroll: true }); scrollLog(); }
  if (view === 'saju') renderSaju();
  if (view === 'cal') renderCal(changed);
  if (view === 'people') { $('#people-need').hidden = !!state?.profile; renderPeople(); }
  mascot.show(view === 'chat' ? 'chat' : 'hero');
  try { localStorage.setItem('ttemachim:view', view); } catch {}
}
const urlOf = view => (view === 'today' ? location.pathname + location.search : `#${view}`);
/**
 * 탭으로 옮길 때. 기록은 늘 [오늘, (다른 탭)] 두 칸까지만 둬요.
 * 그래서 휴대폰 뒤로 가기는 다른 탭에서 오늘로, 오늘에서는 앱 밖으로 나가요(안드로이드 기본 규칙과 같아요).
 */
function go(view) {
  if (history.state?.sheet) { pendingGo = view; return; } // 열린 시트가 먼저 닫히고 나서 옮겨요
  if (view === current) { window.scrollTo({ top: 0, behavior: 'smooth' }); if (view === 'chat') scrollLog(); return; }
  const onTop = (history.state?.view || location.hash.slice(1) || 'today') !== 'today';
  if (view === 'today') { if (onTop) history.back(); }
  else if (onTop) history.replaceState({ view }, '', urlOf(view));
  else history.pushState({ view }, '', urlOf(view));
  show(view);
}
function startNav(view) {
  if (history.state?.view && !history.state.sheet) { show(history.state.view); return; } // 새로고침: 기록 그대로
  history.replaceState({ view: 'today' }, '', urlOf('today'));
  if (view !== 'today') history.pushState({ view }, '', urlOf(view));
  show(view);
}
window.addEventListener('popstate', e => {
  const h = location.hash.slice(1);
  const st = e.state || { view: VIEWS.includes(h) ? h : 'today' }; // 주소에 #chat 같은 걸 직접 넣었을 때도
  if (!st.sheet) for (const q of SHEETS) { const d = $(q); if (d.open) { if (d.classList.contains('page')) closeSheet(d); else { d.classList.remove('closing'); d.close(); } } }
  show(st.view || 'today');
  if (pendingGo) { const v = pendingGo; pendingGo = null; go(v); }
});

let pastOpen = false;
function renderToday() {
  const preStrip = $('#pre-strip'); if (preStrip) preStrip.hidden = !state?.prelaunch;
  const t = state.today;
  const tday = new Date(`${t.date}T12:00:00+09:00`);
  $('#today-date').textContent = KO_LONG.format(tday);
  $('#today-year').textContent = `${t.date.slice(0, 4)}년`;
  $('#today-md').textContent = `${Number(t.date.slice(5, 7))}월 ${Number(t.date.slice(8))}일`;
  $('#today-wd').textContent = `${WD[dowOf(t.date)]}요일`;
  $('#today-add').onclick = () => openNewEvent(t.date);
  $('#today-pillar').textContent = `일진 ${t.day}`;
  restoreTarot(t.date);
  $('#today-element').textContent = `${t.hanja}\n오늘의 색 ${t.elementKo}(${COLOR_KO[t.element]})`;
  // 나만의 오늘의 결(생년월일이 있으면). 없으면 공통 일진만 보여 주고 생일 넣기 카드를 띄웁니다.
  const me = state.personal;
  $('#color-card').hidden = !me;
  renderSetup();
  $('#today-headline').textContent = `오늘 일진은 ${t.day}예요. 생일을 넣으면 나에게 맞춰 알려 드려요.`;
  $('#today-sub').hidden = !me?.sub; $('#today-reason').hidden = !me?.reasons;
  if (me) {
    $('#today-headline').textContent = me.headline;
    $('#today-sub').textContent = me.sub ?? '';
    $('#today-reason').textContent = [me.reasons?.headline, me.reasons?.sub].filter(Boolean).join(' ');
    $('#color-reason').textContent = me.reasons?.color ?? '';
    $('#today-pillar').textContent = `일진 ${t.day} · ${me.theme}의 날`;
    $('#today-element').textContent = '';
    $('#color-swatch').style.background = me.color.hex;
    $('#color-title').textContent = me.color.name;
    $('#color-title').title = `${me.color.elementKo}의 색`;
    $('#color-tip').textContent = `${me.color.tones} 톤을 ${me.color.items}에 써 보세요. 자리의 격식이 먼저예요.`;
    const w = me.why;
    $('#why-list').replaceChildren(...[
      `오늘 일진은 ${w.dayPillar}(${w.dayHanja})예요.`,
      `내 일간 ${w.dayMaster}에서 보면 ${w.tenGod}의 날이라 주제가 '${me.theme}'예요.`,
      w.relation && `${w.relation}이에요.`,
      `${w.colorReason}. 그래서 그 색을 권해요.`
    ].filter(Boolean).map(x => el('li', {}, x)));
  }
  // 마침이: 오늘의 결이 기본 표정, 넥타이는 오늘의 색(생일이 없으면 오늘 일진의 오행)
  mascot.setBase(me?.mood ?? 'calm', me?.color.element ?? t.element);
  const mine = state.events.filter(e => dateOf(e.start) <= t.date && dateOf(new Date(Date.parse(e.end) - 1).toISOString()) >= t.date);
  $('#today-count').textContent = mine.length ? String(mine.length) : '';
  renderWeekStrip(t.date);
  // 오늘 일정 타임라인: 지난 일정은 흐리게, 지금 시각에 한 줄, 마침이 제안은 금색 점선으로 같은 줄에.
  const nowMs = Date.now();
  const pend = pendingOn({ pending: state.pending }, t.date);
  const items = [...mine.map(e => ({ at: e.allDay ? 0 : Date.parse(e.start), end: Date.parse(e.end), timed: !e.allDay, li: evRow(e) })),
    ...pend.map(p => ({ at: Date.parse(p.options[0].start), end: Date.parse(p.options[0].start) + p.durationMinutes * 60000, timed: true, li: propRow(p) }))].sort((a, b) => a.at - b.at);
  for (const x of items) if (x.timed && x.end <= nowMs) x.li.classList.add('ev-past');
  const rowsT = items.map(x => x.li);
  // 지난 일정이 2개 이상이면 한 줄로 접어 다음 미팅이 첫 화면에 보이게 해요.
  const past = items.filter(x => x.li.classList.contains('ev-past')).map(x => x.li);
  if (past.length >= 2) {
    for (const li of past) li.hidden = !pastOpen;
    const btn = el('button', { type: 'button', class: 'ev-fold-btn', 'aria-expanded': String(pastOpen), onclick: () => { pastOpen = !pastOpen; btn.setAttribute('aria-expanded', String(pastOpen)); for (const li of past) li.hidden = !pastOpen; btn.firstChild.textContent = pastOpen ? '지난 일정 접기' : `지난 일정 ${past.length}개`; } },
      pastOpen ? '지난 일정 접기' : `지난 일정 ${past.length}개`, chev());
    rowsT.splice(rowsT.indexOf(past[0]), 0, el('li', { class: 'ev-fold' }, btn));
  }
  if (items.some(x => x.timed) && dateOf(new Date(nowMs).toISOString()) === t.date) {
    const at = items.findIndex(x => x.timed && x.end > nowMs);
    rowsT.splice(at < 0 ? rowsT.length : at, 0, el('li', { class: 'ev-nowmark', 'aria-hidden': 'true' }, el('span', {}, `지금 ${timeOf(new Date(nowMs).toISOString())}`)));
  }
  $('#events').replaceChildren(...(rowsT.length ? rowsT : [el('li', { class: 'ev-empty' }, '오늘은 일정이 없어요. ', el('button', { type: 'button', class: 'link-btn', onclick: () => openNewEvent(t.date) }, '일정 넣기'), state.setup?.calendar ? null : ' · ', state.setup?.calendar ? null : el('button', { type: 'button', class: 'link-btn', 'data-card': 'cal-card' }, '내 캘린더 가져오기'))]));
  // 오늘 끝난 미팅 가운데 기록이 없는 것: 한 줄로 물어봐요(알림으로 재촉하지 않음).
  // 맨 위 카드가 이미 '방금 끝난 자리'로 묻는 일정은 빼요.
  const asked = story?.line?.scene === 'post_meeting' ? story.line.eventId : null;
  const ended = mine.filter(e => !e.allDay && e.busy !== false && Date.parse(e.end) <= Date.now() && !e.after && !e.afterSkip && e.id !== asked).slice(-2);
  $('#after-ask').hidden = !ended.length;
  $('#after-list').replaceChildren(...ended.map(e => el('li', { class: 'ev' }, el('button', { type: 'button', class: 'ev-btn', onclick: () => openMeeting(e.id) },
    el('span', { class: 'ev-time' }, timeOf(e.start)), el('span', { class: 'ev-main' }, el('span', { class: 'ev-title' }, e.title), el('span', { class: 'ev-tip' }, '어땠나요? 한 줄 남기기')), el('span', { class: 'ev-end' }, chev())))));
  renderNext(); renderQuick();
  if (daySel && daySel !== t.date) showDay(daySel, 0); else { daySel = null; dayLabel(null); }
  const n = state.pending.length;
  $('#pending-today').hidden = !n; $('#pending-count').textContent = `${n}건`;
  $('#badge').hidden = !n; $('#badge').textContent = String(n);
  $('#provider-chip').hidden = state.provider.kind !== 'demo'; $('#provider-chip').textContent = '체험 모드';
}

// 처음 쓰는 사람 안내: 오늘 탭 '시작하기' 세 단계. 권한 창은 여기서 띄우지 않고 해당 카드로 데려가기만 해요.
const SETUP_STEPS = [
  { key: 'meeting', title: '중요한 미팅 하나 넣기', why: '그 자리에 맞는 옷차림과 대화 조언을 바로 받아요.', add: true },
  { key: 'birth', title: '생일 넣기', why: '나만의 오늘의 색과 미팅 조언이 생겨요.', go: 'saju' },
  { key: 'calendar', title: '내 캘린더 가져오기', why: '원래 쓰던 일정에도 조언을 붙이고 겹치는 시간을 피해요.', card: 'cal-card' },
  { key: 'push', title: '휴대폰 알림 켜기', why: '아침 브리핑과 미팅 전 한 줄을 알림으로 받아요.', card: 'push-card' }
];
// 일정 한 줄(오늘·일정 탭 공통): 왼쪽 시간, 가운데 제목과 한 줄 조언
const KO_LONG = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' });
const dateOf = iso => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
const timeOf = iso => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(11, 16);
const lenKo = m => (m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`);
const REPEAT_KO = { daily: '매일', weekly: '매주', biweekly: '2주마다', monthly: '매월' };
function evRow(e) {
  const mins = Math.max(5, Math.round((Date.parse(e.end) - Date.parse(e.start)) / 60000));
  const src = e.source ? `${e.source.name}에서` : null;
  // 하루 종일·'한가함' 일정은 미팅 카드 없이 한 줄로만
  if (e.allDay || e.busy === false) return el('li', { class: 'ev', 'data-id': e.id }, el('div', { class: 'ev-plain' },
    el('span', { class: 'ev-time' }, e.allDay ? '종일' : timeOf(e.start)),
    el('span', { class: 'ev-main' }, el('span', { class: 'ev-title' }, e.title), src || e.location ? el('span', { class: 'ev-tip' }, [e.location, src].filter(Boolean).join(' · ')) : null), el('span')));
  const a = e.advice ?? {};
  // 새 시안: 시각 아래 끝나는 시각, 제목 아래 상대·장소. 자리 성격은 일정 탭에서 작은 꼬리표로(글자 병기).
  const info = [e.counterpart, e.location, e.guest?.savedAt && '상대 저장함', e.guest?.answer && '답변 옴', e.todos?.length && `준비 ${e.todos.filter(t => t.done).length}/${e.todos.length}`, e.seriesId && REPEAT_KO[e.repeat?.freq], src].filter(Boolean);
  const tip = (info.length ? info : [a.kindKo]).filter(Boolean).join(' · ');
  const sameDay = dateOf(e.start) === dateOf(new Date(Date.parse(e.end) - 1).toISOString());
  return el('li', { class: `ev k-${e.kind ?? 'none'}`, 'data-id': e.id }, el('button', { type: 'button', class: 'ev-btn', onclick: () => openMeeting(e.id), 'aria-label': `${timeOf(e.start)}부터 ${lenKo(mins)}, ${e.title}${tip ? `, ${tip}` : ''}` },
    el('time', { class: 'ev-time', datetime: e.start }, timeOf(e.start), el('small', {}, sameDay ? timeOf(e.end) : lenKo(mins))),
    el('span', { class: 'ev-main' }, a.kindKo ? el('span', { class: 'ev-kind' }, a.kindKo) : null, el('span', { class: 'ev-title' }, e.title), tip ? el('span', { class: 'ev-tip' }, tip) : null),
    el('span', { class: 'ev-end' }, chev())));
}
// 마침이 제안(승인 대기) 한 줄: 오늘 타임라인과 일정 탭 공통
const propRow = p => el('li', { class: 'ev ev-prop' }, el('button', { type: 'button', class: 'ev-btn', 'data-go': 'chat' },
  el('span', { class: 'ev-time' }, timeOf(p.options[0].start), el('small', {}, lenKo(p.durationMinutes))),
  el('span', { class: 'ev-main' }, el('span', { class: 'ev-title' }, p.title), el('span', { class: 'ev-tip' }, '마침이 제안 · 눌러서 고르기')),
  el('span', { class: 'tag gold' }, '승인 대기')));
const svg = (d, cls) => { const n = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); n.setAttribute('viewBox', '0 0 24 24'); n.setAttribute('aria-hidden', 'true'); if (cls) n.setAttribute('class', cls); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); n.append(p); return n; };
const chev = () => svg('M9 6l6 6-6 6', 'chev');
// 다음 일정 카드: 남은 시간은 30초마다 다시 세고, 글자가 바뀔 때만 살짝 굴러요.
let nextTimer = null;
// 스토리 한 문장(GET /api/story). 장면이 가리키는 일정이 있으면 다음 일정 카드에 싣고, 없으면 따로 한 장.
let story = null;
async function renderStory() {
  try { story = await api('/api/story'); } catch { story = null; }
  renderNext(); renderEvening(); renderActs();
}
// 저녁 정리 카드: 오늘 일정이 모두 끝난 저녁에 오늘 마친 자리와 내일을 한 장으로 보여 줘요.
async function renderEvening() {
  const card = $('#evening-card');
  const on = story?.meta?.scene === 'evening';
  card.hidden = !on; $('#after-ask').hidden = on || $('#after-ask').hidden;
  if (!on) return;
  const done = story.day.events.filter(x => !x.allDay && x.busy && x.status === 'ended');
  const row = (time, title, tip, id, cls = '') => el('li', { class: `ev ${cls}` }, el('button', { type: 'button', class: 'ev-btn', onclick: () => id && openMeeting(id) },
    el('span', { class: 'ev-time' }, time), el('span', { class: 'ev-main' }, el('span', { class: 'ev-title' }, title), el('span', { class: 'ev-tip' }, tip)), el('span', { class: 'ev-end' }, chev())));
  $('#ec-done').replaceChildren(...done.map(x => {
    const full = evById(x.id);
    const tip = x.memo === 'saved' ? (full?.after ?? '').split('\n')[0] || '기록했어요' : x.memo === 'skipped' ? '기록 안 함' : '어땠나요? 한 줄 남기기';
    return row(x.time, x.title, tip, x.id, x.memo === 'none' ? 'ec-open' : '');
  }));
  const tomorrow = addDays(story.meta.date, 1);
  let b = null;
  try { b = await api(`/api/briefing?date=${tomorrow}`); } catch { b = null; }
  if (story?.meta?.scene !== 'evening') return;
  const cards = (b?.cards ?? []).slice(0, 3);
  $('#ec-tomorrow').replaceChildren(...(cards.length ? cards.map(c => {
    const full = evById(c.eventId), todos = full?.todos ?? [];
    const left = todos.filter(t => !t.done).length;
    return row(c.time, c.title, todos.length ? (left ? `준비할 것 ${left}개 남음` : '준비 끝') : '준비 보기', c.eventId);
  }) : [el('li', { class: 'ev-empty' }, '내일은 아직 비어 있어요.')]));
  $('#ec-add').hidden = cards.length > 0; $('#ec-add').onclick = () => openNewEvent(tomorrow);
  const ol = b?.outfit?.line ?? null;
  $('#ec-outfit').hidden = !ol; $('#ec-outfit').textContent = ol ? `내일 옷: ${ol}` : '';
  const wl = b?.weather?.line ?? null;
  $('#ec-weather').hidden = !wl; $('#ec-weather').textContent = wl ?? '';
}
// 재방문 장치: 오늘 한 가지(저녁엔 오늘 것, 다음 날엔 어제 것)를 했어요/못 했어요로 묻고, 답한 다음 날엔 한 줄로 되짚어요.
// 일요일엔 이번 주 이야기(개수만). 점수나 연속 기록은 보여 주지 않아요.
function renderActs() {
  const ask = story?.ask ?? null, card = $('#act-card');
  card.hidden = !ask;
  if (ask) {
    $('#act-k').textContent = ask.when === 'today' ? '오늘 한 가지, 해 봤나요?' : '어제 한 가지, 해 봤나요?';
    $('#act-text').textContent = ask.text;
    card.querySelector('.act-chips').hidden = false; $('#act-note').hidden = true;
    card.dataset.date = ask.date;
  }
  const recall = story?.recall ?? null;
  $('#act-recall').hidden = !recall; $('#act-recall').textContent = recall ?? '';
  const w = story?.week ?? null;
  $('#week-card').hidden = !w;
  if (w) {
    const items = [['마친 자리', w.meetings], ['남긴 기록', w.memos], ['만난 사람', w.people], ['해 본 한 가지', w.acts ? `${w.actsDone}/${w.acts}` : 0]];
    $('#week-k').textContent = `이번 주 이야기 · ${Number(w.from.slice(5, 7))}월 ${Number(w.from.slice(8))}일부터`;
    $('#week-grid').replaceChildren(...items.map(([k, v]) => el('li', {}, el('b', {}, String(v)), el('span', {}, k))));
    $('#week-line').textContent = w.line;
  }
}
$('#act-card').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const card = $('#act-card'), note = $('#act-note');
  try {
    await api('/api/acts', { date: card.dataset.date, answer: b.dataset.act });
    card.querySelector('.act-chips').hidden = true;
    note.hidden = false;
    note.textContent = b.dataset.act === 'done' ? '기록했어요. 잘했어요.' : '기록했어요. 다음 한 가지는 더 가볍게 가요.';
    mascot.react(b.dataset.act === 'done' ? 'approved' : 'declined');
  } catch (err) { toast(err.message ?? '저장하지 못했어요.'); }
});
function renderStoryCard(line) {
  $('#story-card').hidden = !line;
  if (!line) return;
  $('#story-eyebrow').textContent = line.eyebrow;
  $('#story-line').textContent = line.text;
  const b = $('#story-act'), a = line.action;
  b.hidden = !a || !['birth', 'add'].includes(a.kind);
  if (!b.hidden) { b.textContent = a.label; b.onclick = () => (a.kind === 'birth' ? go('saju') : openNewEvent(state.today.date)); }
}
function renderNext() {
  const now = Date.now();
  const line = story?.line ?? null;
  const focus = line?.eventId ? state.events.find(x => x.id === line.eventId) : null;
  const e = focus ?? state.events.find(x => !x.allDay && x.busy !== false && Date.parse(x.end) > now);
  const card = nextCard ??= $('#next-card');
  placeNext(card);
  card.hidden = !e; clearInterval(nextTimer); card.classList.remove('is-soon');
  $('#next-story').hidden = !focus;
  if (focus) { $('#next-eyebrow').textContent = line.eyebrow; $('#next-line').textContent = line.short ?? line.text; $('#next-act').textContent = line.action ? `${line.action.label} ›` : ''; }
  // 오늘 브리핑 합치기: 오늘 자리를 가리키면 옷 한 벌·주의할 시간은 이 카드에, 날씨·빈 시간은 오늘 일정 아래로.
  const merged = !!focus && ['morning', 'pre_meeting'].includes(line.scene) && dateOf(focus.start) === state.today.date && !!story?.day;
  const o = merged ? story.day.outfit : null;
  $('#next-brief').hidden = !merged || (!o && !story.day.alerts.length);
  if (merged) {
    $('#next-outfit').hidden = !o; $('#next-outfit-t').textContent = (o?.short ?? o?.line) ?? '';
    $('#next-swatch').hidden = !o?.hex; if (o?.hex) $('#next-swatch').style.background = o.hex;
    // 시안처럼 카드는 짧게: 옷은 한 줄, 주의할 시간은 첫 줄과 개수만. 자세한 건 미팅 준비에서.
    const al = story.day.alerts;
    $('#next-alerts').replaceChildren(...(al.length ? [el('li', {}, al.length > 1 ? `주의할 시간 ${al.length}곳 · ${al[0].text}` : al[0].text)] : []));
  }
  document.body.classList.toggle('brief-merged', merged);
  renderDayNotes();
  renderStoryCard(line && !focus ? line : null);
  if (!e) return;
  card.onclick = () => openMeeting(e.id);
  const day = dateOf(e.start), today = state.today.date;
  const gap = Math.round((Date.parse(`${day}T00:00:00+09:00`) - Date.parse(`${today}T00:00:00+09:00`)) / 864e5);
  $('#next-when').textContent = gap <= 0 ? '다음 미팅' : gap === 1 ? '내일 미팅' : `${KO.format(new Date(e.start))} 미팅`;
  $('#next-title').textContent = e.title;
  $('#next-time').replaceChildren(el('b', {}, timeOf(e.start)), el('span', { class: 'nt-dash', 'aria-hidden': 'true' }, '—'), el('span', { class: 'sr' }, '부터 '), timeOf(e.end));
  paintClock(timeOf(e.start));
  const a = e.advice ?? {};
  const where = [e.counterpart, e.location].filter(Boolean).join(' · ') || a.kindKo || '';
  $('#next-meta').replaceChildren(...(where ? [svg('M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', 'pin'), el('span', {}, where)] : []));
  const tick = () => {
    const left = Date.parse(e.start) - Date.now();
    const m = Math.ceil(left / 60000);
    const text = left <= 0 ? (Date.parse(e.end) > Date.now() ? '진행 중' : '끝났어요') : m < 60 ? `${m}분 남음` : m < 1440 ? `${Math.floor(m / 60)}시간 ${m % 60}분 남음` : `${Math.floor(m / 1440)}일 뒤`;
    const cd = $('#next-cd');
    if (cd.textContent !== text) { const b = el('b', { class: cd.textContent ? 'tick' : '' }, text); cd.replaceChildren(b); }
    // 시작 30분 안이면 테두리를 도는 빛으로 '곧'을 알려요(움직임 줄이기면 멈춘 테두리).
    card.classList.toggle('is-soon', left > 0 && left <= 30 * 60000);
  };
  $('#next-cd').textContent = ''; tick();
  nextTimer = setInterval(tick, 30000);
}
// 다음 미팅이 오늘이면 카드를 오늘 타임라인의 그 줄 자리로 옮겨요(같은 미팅이 두 번 나오지 않게). 아니면 맨 위.
let nextCard = null;
function placeNext(card) {
  // 스튜디오 03: 다음 미팅은 늘 날짜 바로 아래 남색 카드. 오늘 일정 목록에도 같은 줄이 그대로 있어요.
  if (!card.isConnected || card.closest('#events')) $('#next-home').after(card);
}
// 이번 주 요일 줄: 고른 날은 채운 칸, 오늘은 테두리, 일정 있는 날은 점. 다른 날을 누르면 오늘 화면에서 그날을 보여요.
function renderWeekStrip(today) {
  const sel = daySel ?? today;
  const w0 = addDays(sel, -dowOf(sel));
  const has = new Set(state.events.map(e => dateOf(e.start)));
  for (const p of state.pending) if (p.options?.[0]) has.add(dateOf(p.options[0].start));
  $('#wkstrip').replaceChildren(...Array.from({ length: 7 }, (_, i) => {
    const d = addDays(w0, i), on = d === sel, dot = has.has(d), isToday = d === today;
    return el('button', { type: 'button', class: `wd${on ? ' on' : ''}${isToday ? ' is-today' : ''}${dot ? ' has' : ''}${i === 0 ? ' sun' : ''}`, 'aria-pressed': String(on), ...(isToday ? { 'aria-current': 'date' } : {}),
      'aria-label': `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 ${WD[i]}요일${isToday ? ', 오늘' : ''}${dot ? ', 일정 있음' : ''}`,
      onclick: () => pickDay(d) },
      el('span', {}, WD[i]), el('b', {}, String(Number(d.slice(8)))));
  }));
}
// 오늘 화면에서 다른 날 보기: 요일 줄을 누르거나 일정 목록을 옆으로 밀면, 화면을 떠나지 않고 그날 일정으로 넘어가요.
let daySel = null, daySeq = 0;
function dayLabel(d) {
  const today = state.today.date;
  $('#tl-label').textContent = !d || d === today ? '오늘 일정' : `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 ${WD[dowOf(d)]}요일 일정`;
  $('#tl-back').hidden = !d || d === today;
  document.body.classList.toggle('day-other', !!d && d !== today);
}
function pickDay(d) {
  const today = state.today.date, from = daySel ?? today;
  if (d === from) { $('#events').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
  const dir = d > from ? 1 : -1;
  daySel = d === today ? null : d;
  renderWeekStrip(today);
  if (!daySel) { renderToday(); slideIn(dir); } else showDay(d, dir);
}
async function showDay(d, dir) {
  const seq = ++daySeq, today = state.today.date;
  dayLabel(d);
  const w0 = addDays(d, -dowOf(d)), key = `${w0}:7`;
  if (!calCache.has(key)) calCache.set(key, api(`/api/calendar?from=${w0}&days=7`).catch(e => { calCache.delete(key); throw e; }));
  let data; try { data = await calCache.get(key); } catch (e) { if (seq === daySeq) $('#events').replaceChildren(el('li', { class: 'ev-empty' }, e.message)); return; }
  if (seq !== daySeq || daySel !== d) return;
  const evs = eventsOn(data, d), pend = pendingOn(data, d), past = d < today;
  const rows = [...evs.map(e => ({ at: e.allDay ? 0 : Date.parse(e.start), li: evRow(e) })), ...pend.map(p => ({ at: Date.parse(p.options[0].start), li: propRow(p) }))].sort((a, b) => a.at - b.at).map(x => x.li);
  if (past) for (const li of rows) li.classList.add('ev-past');
  $('#today-count').textContent = rows.length ? String(rows.length) : '';
  $('#events').replaceChildren(...(rows.length ? rows : [el('li', { class: 'ev-empty' }, past ? '이날은 일정이 없었어요.' : '이날은 아직 일정이 없어요. ', past ? null : el('button', { type: 'button', class: 'link-btn', onclick: () => openNewEvent(d) }, '일정 넣기'))]));
  $('#day-notes').hidden = true;
  if (dir) slideIn(dir);
}
function slideIn(dir) {
  const list = $('#events');
  if (!list.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  list.animate([{ transform: `translateX(${dir * 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.23, 1, .32, 1)' });
}
$('#tl-back').addEventListener('click', () => pickDay(state.today.date));
// 일정 목록을 옆으로 밀면 하루씩: 손을 뗄 때 거리 56px 넘거나 빠르게 튕기면(0.11px/ms 이상) 넘어가요. 세로 스크롤은 그대로.
{
  const list = $('#events'); let sx = 0, sy = 0, st = 0, on = false;
  list.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; on = true; sx = e.clientX; sy = e.clientY; st = e.timeStamp; });
  list.addEventListener('pointercancel', () => { on = false; });
  list.addEventListener('pointerup', e => {
    if (!on) return; on = false;
    const dx = e.clientX - sx, dy = e.clientY - sy, v = Math.abs(dx) / Math.max(1, e.timeStamp - st);
    if (Math.abs(dx) < Math.abs(dy) * 1.5 || (Math.abs(dx) < 56 && v < 0.11) || Math.abs(dx) < 24) return;
    pickDay(addDays(daySel ?? state.today.date, dx < 0 ? 1 : -1));
  });
}
// 다음 미팅 카드의 시계: 시작 시각을 가리켜요(지금 시각이 아니라 약속 시각).
function paintClock(hhmm) {
  // 시계판 그림(바늘 뺀 3D 렌더) 위에 바늘만 그려요. 그림 평면에 맞춘 좌표라 회전은 시계 방향이 음수예요.
  const [h, m] = hhmm.split(':').map(Number);
  $('#nc-h').setAttribute('transform', `rotate(${-((h % 12) * 30 + m / 2)})`);
  $('#nc-m').setAttribute('transform', `rotate(${-(m * 6)})`);
}
function renderSetup() {
  const s = state.setup ?? { meeting: false, birth: !!state.personal, calendar: false, push: false };
  const done = SETUP_STEPS.filter(x => s[x.key]).length;
  let later = false; try { later = localStorage.getItem('ttemachim:setup-later') === '1'; } catch {}
  $('#setup-card').hidden = done === SETUP_STEPS.length || later;
  $('#setup-count').textContent = `${done}/${SETUP_STEPS.length}`;
  $('#setup-list').replaceChildren(...SETUP_STEPS.map(x => {
    const ok = !!s[x.key];
    const attrs = { type: 'button', class: `setup-step${ok ? ' done' : ''}`, ...(x.add ? { onclick: () => openNewEvent(state.today.date) } : x.go ? { 'data-go': x.go } : { 'data-card': x.card }) };
    if (ok) attrs['aria-label'] = `${x.title}, 끝났어요`;
    return el('li', {}, el('button', attrs,
      el('span', { class: 'setup-mark', 'aria-hidden': 'true' }, ok ? '✓' : ''),
      el('span', { class: 'setup-text' }, el('b', {}, x.title), el('span', { class: 'small muted' }, x.why))));
  }));
}
/** 연동 탭의 카드로 바로 가서 잠깐 강조 */
function goCard(id) {
  go('settings');
  const c = document.getElementById(id); if (!c) return;
  if (c.tagName === 'DETAILS') c.open = true;
  if (id === 'cal-card') $('#cal-add').open = true;
  requestAnimationFrame(() => { c.scrollIntoView({ behavior: 'smooth', block: 'start' }); c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash'); });
}
/** 대화가 비어 있으면 마침이가 먼저 할 수 있는 일을 말해요 */
function chatIntro() {
  if ($('#log').children.length) return;
  bubble('bot intro', introText());
}
const basicChat = () => state?.chatMode === 'basic';
const introText = () => (basicChat()
  ? '안녕하세요, 기본 마침이예요. 일정 보기·넣기·옮기기·지우기를 도와드려요. "내일 오후 3시 김대표 미팅 추가"처럼 말해 보세요. 바꾸기 전에는 꼭 한 번 확인받아요.'
  : '안녕하세요, 마침이예요. 미팅 시간을 잡아 드리고, 그 자리에 맞는 옷차림과 태도를 알려 드려요. 제가 고른 시간 후보를 보시고 승인하셔야 캘린더에 들어가요. 아래 버튼으로 시작해 보세요.');

function scrollLog() { const l = $('#log'); l.scrollTop = l.scrollHeight; }
function bubble(cls, text) { const b = el('div', { class: `bubble ${cls}` }, text); $('#log').append(b); scrollLog(); return b; }

function approvalCard(p) {
  shown.add(p.id);
  let pick = p.options.findIndex(o => !o.conflicts.length); if (pick < 0) pick = 0;
  const opts = el('div', { class: 'kinds', role: 'radiogroup', 'aria-label': '시간 고르기' });
  const status = el('p', { class: 'status', role: 'status' });
  const paint = () => opts.querySelectorAll('.opt').forEach((b, i) => b.setAttribute('aria-checked', String(i === pick)));
  p.options.forEach((o, i) => opts.append(el('button', { type: 'button', class: 'opt', role: 'radio', onclick: () => { pick = i; paint(); } },
    el('b', {}, `${when(o.start)}${i === 0 ? ' · 추천' : ''}`),
    el('span', {}, o.reason || ' '),
    ...(o.conflicts.length ? [el('span', { class: 'warn' }, `겹치는 일정: ${o.conflicts.join(', ')}`)] : []))));
  paint();
  // 스튜디오 03 빛줄기: 새 시간 후보가 처음 도착했을 때 후보 묶음 아래로 한 번만 지나가요(같은 후보는 다시 안 함).
  if (p.action !== 'cancel') { let seen = []; try { seen = JSON.parse(sessionStorage.getItem('ttm-beamed') || '[]'); } catch {}
    if (!seen.includes(p.id)) { opts.classList.add('fx-arrive'); try { sessionStorage.setItem('ttm-beamed', JSON.stringify([...seen.slice(-30), p.id])); } catch {} } }
  const A = { create: ['일정 추가 승인', '캘린더에 추가', '다른 시간'], move: ['일정 옮기기 승인', '이 시간으로 옮기기', '그대로 두기'], cancel: ['일정 취소 승인', '일정 취소하기', '그대로 두기'] }[p.action ?? 'create'];
  const add = el('button', { type: 'button', class: `btn ${p.action === 'cancel' ? 'danger-solid' : 'primary'}` }, A[1]);
  const other = el('button', { type: 'button', class: 'btn' }, A[2]);
  const card = el('div', { class: 'card approval', 'data-prop': p.id },
    el('div', { class: 'card-head' }, el('p', { class: 'card-title' }, A[0]), el('span', { class: 'tag gold' }, '승인 대기')),
    el('p', { class: 'muted' }, p.action === 'cancel' ? `${p.title} · ${when(p.options[0].start)}${p.options[0].reason ? ` · ${p.options[0].reason}` : ''}` : p.action === 'move' ? [p.title, `${p.durationMinutes}분`, (x => x && `지금은 ${when(x.start)}`)(state.events.find(e => e.id === p.eventId))].filter(Boolean).join(' · ') : `${p.title} · ${p.durationMinutes}분`),
    p.action === 'cancel' ? null : opts, el('div', { class: 'row' }, add, other),
    el('p', { class: 'muted small hint' }, '누르기 전에는 캘린더가 바뀌지 않아요.'), status);
  const done = (text, ok) => {
    const tag = card.querySelector('.tag'); tag.textContent = ok ? (p.action === 'cancel' ? '취소됨' : '확정') : '닫음'; tag.className = `tag ${ok ? 'ok' : ''}`;
    opts.querySelectorAll('button').forEach(b => (b.disabled = true)); add.disabled = other.disabled = true;
    card.classList.add(ok ? 'done' : 'closed');
    status.className = ok ? 'okline' : 'status'; status.replaceChildren(...(ok ? [svg('M5 12.5l4.5 4.5L19 7.5'), text] : [text]));
  };
  add.addEventListener('click', async () => {
    add.disabled = other.disabled = true;
    try { const { event } = await api(`/api/proposals/${p.id}/approve`, { option: pick }); done(p.action === 'cancel' ? '일정을 취소했어요.' : p.action === 'move' ? `옮겼어요. 이제 ${when(event.start)} 시작이에요.` : `${when(event.start)}에 넣었어요.`, true);
      // 스튜디오 03 승인 결과: 저장이 성공한 뒤에만 승인 배지와 '주간 달력에서 보기'(그 주로 이동).
      if (p.action !== 'cancel' && event?.start) card.append(el('div', { class: 'approved-row' }, el('img', { src: '/assets/objects/seal.webp', alt: '', width: '56', height: '56', decoding: 'async' }),
        el('button', { type: 'button', class: 'btn sm', onclick: () => { cal.mode = 'week'; cal.sel = dateOf(event.start); go('cal'); } }, '주간 달력에서 보기'))); mascot.react('approved'); navigator.vibrate?.(12); await refresh(); }
    catch (err) { status.textContent = err.message; status.className = 'status bad'; add.disabled = other.disabled = false; }
  });
  other.addEventListener('click', async () => {
    add.disabled = other.disabled = true;
    try { await api(`/api/proposals/${p.id}/decline`, {}); done(p.action ? '그대로 두었어요.' : '이 후보는 닫았어요. 원하는 날짜나 시간대를 말씀해 주세요.', false); mascot.react('declined'); await refresh(); $('#input').focus(); }
    catch (err) { status.textContent = err.message; add.disabled = other.disabled = false; }
  });
  $('#log').append(card); scrollLog();
}

// ── 대화 답 정리(agent UI) ──
// 마침이 답의 **굵게**·목록을 글자 그대로 보이지 않게 바꾸고(innerHTML 없이 DOM으로),
// 서버가 도구 결과로 만든 카드(blocks)를 답 아래에 붙여요.
const inline = s => { const out = []; const re = /\*\*(.+?)\*\*/g; let i = 0, m; while ((m = re.exec(s))) { if (m.index > i) out.push(s.slice(i, m.index)); out.push(el('b', {}, m[1])); i = re.lastIndex; } if (i < s.length) out.push(s.slice(i)); return out; };
function rich(text) {
  const frag = document.createDocumentFragment();
  let list = null, para = [];
  const flush = () => { if (para.length) { frag.append(el('p', {}, ...inline(para.join(' ')))); para = []; } };
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    const line = raw.trim().replace(/^#{1,6}\s+/, '');
    const li = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) { flush(); const ordered = /^\d/.test(line); if (!list || (list.tagName === 'OL') !== ordered) { list = el(ordered ? 'ol' : 'ul'); frag.append(list); } list.append(el('li', {}, ...inline(li[1]))); continue; }
    list = null;
    if (!line) flush(); else para.push(line);
  }
  flush();
  return frag;
}
function botBubble(text) { const b = el('div', { class: 'bubble bot rich' }, rich(text)); $('#log').append(b); scrollLog(); return b; }

const KO_D = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
const KO_W = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' });
const dayOf = date => new Date(`${date}T12:00:00+09:00`);
const dLabel = date => `${KO_D.format(dayOf(date)).replace(/\.\s?/g, '/').replace(/\/$/, '')} ${KO_W.format(dayOf(date))}`;
const tLabel = iso => KO_T.format(new Date(iso));
/** 오후 1:00 ~ 오후 2:00 → 오후 1:00~2:00 (오전·오후가 같으면 한 번만) */
const timeSpan = (s, e) => { const a = tLabel(s); if (!e) return a; const b = tLabel(e); const [pa] = a.split(' '), [pb, ...rb] = b.split(' '); return pa === pb && rb.length ? `${a}~${rb.join(' ')}` : `${a}~${b}`; };
const blockHead = (title, tag) => el('div', { class: 'card-head' }, el('p', { class: 'card-title' }, title), tag ? el('span', { class: 'tag' }, tag) : null);
const sw = (hex, name) => { const i = el('i', { class: 'swatch sm', role: 'img', 'aria-label': name ?? '포인트 색' }); i.style.background = hex; return i; };
function focusProposal(id) {
  let c = document.querySelector(`.card.approval[data-prop="${id}"]`);
  if (!c) { const p = state?.pending?.find(x => x.id === id); if (!p) return; approvalCard(p); c = document.querySelector(`.card.approval[data-prop="${id}"]`); }
  c?.scrollIntoView({ behavior: 'smooth', block: 'center' }); c?.classList.remove('flash'); void c?.offsetWidth; c?.classList.add('flash');
}

const BLOCKS = {
  saju(b) {
    return el('div', { class: 'card ab' }, blockHead(`${b.dayPillar}일주`, '내 사주'),
      el('p', { class: 'ab-lead' }, `${b.title} · ${b.one}`),
      el('div', { class: 'ab-chips' }, ...b.keywords.map(k => el('span', { class: 'ab-chip' }, k))),
      el('dl', { class: 'ab-dl' },
        el('dt', {}, '기운 세기'), el('dd', {}, b.strength),
        el('dt', {}, '두터운 기운'), el('dd', {}, b.thick.join('·')),
        el('dt', {}, '힘이 되는 기운'), el('dd', {}, `${b.useful.element} · ${b.useful.how}`)),
      el('p', { class: 'small muted' }, b.note),
      el('button', { type: 'button', class: 'link-btn small', 'data-go': 'saju' }, '운세 탭에서 자세히 보기 ›'));
  },
  events(b) {
    const today = state?.today?.date;
    const busy = b.days.filter(d => d.items.length), empty = b.days.filter(d => !d.items.length);
    const range = b.from === b.to ? dLabel(b.from) : `${dLabel(b.from)} ~ ${dLabel(b.to)}`;
    const rows = busy.map(d => el('li', { class: `ab-day${d.date === today ? ' is-today' : ''}` },
      el('div', { class: 'ab-date' }, el('b', {}, dLabel(d.date).split(' ')[0]), el('span', {}, d.date === today ? '오늘' : dLabel(d.date).split(' ')[1])),
      el('ul', { class: 'ab-items' }, ...d.items.map(e => {
        const time = e.allDay ? '하루 종일' : timeSpan(e.start, e.end);
        const body = [el('span', { class: 'ab-time' }, time), el('span', { class: 'ab-title' }, e.title),
          e.pending ? el('span', { class: 'tag gold' }, '승인 대기') : e.counterpart ? el('span', { class: 'ab-sub' }, e.counterpart) : null];
        return el('li', {}, e.pending ? el('button', { type: 'button', class: 'ab-ev', onclick: () => focusProposal(e.proposalId) }, ...body)
          : e.id ? el('button', { type: 'button', class: 'ab-ev', onclick: () => openMeeting(e.id) }, ...body) : el('div', { class: 'ab-ev' }, ...body));
      }))));
    return el('div', { class: 'card ab' }, blockHead(range, `${b.count}건`),
      busy.length ? el('ul', { class: 'ab-days' }, ...rows) : el('p', { class: 'muted' }, '이 기간에는 일정이 없어요.'),
      empty.length && busy.length ? el('div', { class: 'ab-free' }, el('span', { class: 'small muted' }, '비어 있는 날'), el('div', { class: 'ab-chips' }, ...empty.map(d => el('span', { class: 'ab-chip' }, dLabel(d.date))))) : null,
      b.more ? el('p', { class: 'small muted' }, '일정이 많아 앞부분만 보여 드려요. 일정 탭에서 전부 볼 수 있어요.') : null,
      el('button', { type: 'button', class: 'link-btn small', 'data-go': 'cal' }, '일정 탭에서 보기'));
  },
  briefing(b) {
    return el('div', { class: 'card ab' }, blockHead(`${dLabel(b.date)} 브리핑`, b.empty ? '일정 없음' : `${b.items.length}건`),
      b.headline ? el('p', { class: 'ab-lead' }, b.headline) : null,
      b.outfit ? el('div', { class: 'ab-row' }, b.outfit.hex ? sw(b.outfit.hex, b.outfit.name) : null, el('span', {}, b.outfit.line)) : null,
      b.items.length ? el('ul', { class: 'ab-items' }, ...b.items.map(c => el('li', {}, el(c.id ? 'button' : 'div', { ...(c.id ? { type: 'button', onclick: () => openMeeting(c.id) } : {}), class: 'ab-ev' },
        el('span', { class: 'ab-time' }, c.start ? timeSpan(c.start, c.end) : c.time), el('span', { class: 'ab-title' }, c.title), c.attitude ? el('span', { class: 'ab-sub wrap' }, c.attitude) : null)))) : null,
      ...b.alerts.map(a => el('p', { class: 'ab-alert' }, a)),
      b.free.length ? el('div', { class: 'ab-free' }, el('span', { class: 'small muted' }, `빈 시간${b.freeTip ? ` · ${b.freeTip}` : ''}`), el('div', { class: 'ab-chips' }, ...b.free.map(f => el('span', { class: 'ab-chip' }, `${f.from}~${f.to}`)))) : null);
  },
  advice(b) {
    return el('div', { class: 'card ab' }, blockHead(b.title, b.kindKo),
      el('p', { class: 'small muted' }, `${when(b.start)}${b.dressKo ? ` · ${b.dressKo}` : ''}`),
      el('div', { class: 'ab-row' }, b.hex ? sw(b.hex, b.color) : null, el('span', {}, b.outfit)),
      el('dl', { class: 'ab-dl' }, ...[['태도', b.attitude], ['준비', b.prep], ['시간', b.timing], ['상대', b.person]].filter(([, v]) => v).flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      b.needsProfile ? el('p', { class: 'small muted' }, '생년월일을 넣으면 내 사주에 맞춘 색과 태도를 알려 드려요.') : null,
      b.id ? el('button', { type: 'button', class: 'link-btn small', onclick: () => openMeeting(b.id) }, '미팅 카드 열기') : null);
  },
  times(b) {
    const who = `${b.person.name.replace(/\s*님$/, '')}님`;
    return el('div', { class: 'card ab' }, blockHead(`${who}과 맞는 시간`, `${b.options.length}개`),
      el('div', { class: 'kinds' }, ...b.options.map((o, i) => el('button', { type: 'button', class: 'opt', onclick: e => { e.currentTarget.closest('.card').querySelectorAll('.opt').forEach(x => (x.disabled = true)); say(`${when(o.start)}에 ${who}과 미팅 잡아 줘`); } },
        el('b', {}, `${when(o.start)}${i === 0 ? ' · 추천' : ''}`), el('span', {}, o.reason)))),
      el('p', { class: 'muted small' }, '누르면 마침이가 승인 카드로 올려요.'));
  },
  tarot(b) {
    return el('div', { class: 'card ab' }, blockHead(b.kind === 'daily' ? '오늘의 타로' : `${b.title} 타로`, '재미로 보는 참고'),
      el('div', { class: `ab-tarot n${b.cards.length}` }, ...b.cards.map(tarotFace)));
  },
  fortune(b) {
    return el('div', { class: 'card ab' }, blockHead(`${b.year}년 ${b.pillar}년`, '신년운세'),
      el('p', { class: 'ab-lead' }, b.theme),
      el('dl', { class: 'ab-dl' }, ...b.areas.flatMap(a => [el('dt', {}, a.ko), el('dd', {}, a.line)])),
      b.goodMonths.length ? el('div', { class: 'ab-free' }, el('span', { class: 'small muted' }, '미팅 잡기 좋은 달'), el('div', { class: 'ab-chips' }, ...b.goodMonths.map(m => el('span', { class: 'ab-chip' }, m)))) : null,
      el('button', { type: 'button', class: 'link-btn small', 'data-go': 'saju' }, '운세 탭에서 자세히'));
  },
  // 기본 마침이 확인 카드: 누르면 서버가 들고 있던 내용 그대로 실행해요.
  confirm(b) {
    const head = { create: '이렇게 넣을까요?', move: '이렇게 옮길까요?', update: '제목을 바꿀까요?', delete: '이 일정을 지울까요?' }[b.action];
    const cta = { create: '넣기', move: '옮기기', update: '바꾸기', delete: '지우기' }[b.action];
    const many = b.items.length > 1;
    const st = el('p', { class: 'status', role: 'status' });
    const card = el('div', { class: `card ab ab-confirm a-${b.action}` });
    const lock = on => card.querySelectorAll('button').forEach(x => (x.disabled = on));
    const run = async (option, cancel = false) => {
      lock(true); st.className = 'status'; st.textContent = '';
      try {
        const r = await api('/api/chat/confirm', { id: b.id, option, ...(cancel ? { cancel: true } : {}) });
        card.querySelector('.ab-acts')?.remove(); card.querySelectorAll('.ab-pick').forEach(x => x.remove());
        st.className = `status${cancel ? '' : ' good'}`; st.textContent = r.reply;
        if (!cancel) {
          mascot.react('approved'); navigator.vibrate?.(12); await refresh();
          if (r.undo) toast(`'${r.event.title}' 일정을 지웠어요.`, async () => { await api('/api/events/restore', { id: r.event.id }); await refresh(); toast('일정을 되살렸어요.'); });
        }
      } catch (err) { st.className = 'status bad'; st.textContent = err.message; lock(false); }
    };
    const row = it => {
      const s0 = it.to?.start ?? it.start, e0 = it.to?.end ?? it.end;
      return [
        el('span', { class: 'ab-time' }, `${dLabel(dateOf(s0))} ${timeSpan(s0, e0)}`),
        el('span', { class: 'ab-title' }, it.newTitle ? `${it.title} → ${it.newTitle}` : it.title),
        it.to ? el('span', { class: 'ab-sub' }, `지금 ${dLabel(dateOf(it.start))} ${tLabel(it.start)}`) : null,
        it.conflicts?.length ? el('span', { class: 'ab-sub warn' }, `'${it.conflicts[0]}'${it.conflicts.length > 1 ? ` 외 ${it.conflicts.length - 1}건` : ''}과 겹쳐요`) : null
      ];
    };
    card.append(blockHead(many ? '어느 일정인가요?' : head, '기본 마침이'));
    if (many) card.append(el('ul', { class: 'ab-items' }, ...b.items.map((it, i) => el('li', {}, el('button', { type: 'button', class: 'ab-ev ab-pick', onclick: () => run(i) }, ...row(it), el('span', { class: 'tag gold' }, `${cta} ›`))))));
    else card.append(el('div', { class: 'ab-ev' }, ...row(b.items[0])));
    card.append(el('div', { class: 'row ab-acts' },
      many ? null : el('button', { type: 'button', class: `btn ${b.action === 'delete' ? 'danger-solid' : 'primary'}`, onclick: () => run(0) }, cta),
      el('button', { type: 'button', class: 'btn ghost', onclick: () => run(0, true) }, '취소')), st);
    return card;
  },
  pending(b) {
    const verb = { create: '고르기', move: '옮길 시간 고르기', cancel: '취소 확인' };
    return el('div', { class: 'card ab ab-pending' }, blockHead('승인을 기다리는 일정', `${b.items.length}건`),
      el('ul', { class: 'ab-items' }, ...b.items.map(p => el('li', {}, el('button', { type: 'button', class: 'ab-ev', onclick: () => focusProposal(p.id) },
        el('span', { class: 'ab-time' }, p.action === 'cancel' ? '취소' : p.count > 1 ? `후보 ${p.count}개` : tLabel(p.start)),
        el('span', { class: 'ab-title' }, p.title), el('span', { class: 'tag gold' }, `${verb[p.action] ?? '고르기'} ›`))))));
  }
};
function renderBlocks(blocks = []) {
  for (const b of blocks) {
    let n; try { n = BLOCKS[b.type]?.(b); } catch (err) { console.warn('[chat] 카드를 그리지 못했어요', b.type, err); }
    if (n) $('#log').append(n);
  }
  scrollLog();
}

function renderPendingInLog() { for (const p of state?.pending ?? []) if (!shown.has(p.id)) approvalCard(p); }

async function say(text) {
  text = text.trim(); if (!text) return;
  bubble('me', text); $('#input').value = '';
  const wait = bubble('bot wait', ''); wait.setAttribute('aria-label', '마침이가 생각하는 중이에요'); wait.append(el('i'), el('i'), el('i'));
  const send = $('#composer button'); send.disabled = true;
  $('#composer').classList.add('thinking'); // 답을 쓰는 동안 입력창이 숨쉬어요
  mascot.react('chatWait');
  try {
    const r = await api('/api/chat', { text });
    wait.remove();
    const head = r.reply ? botBubble(r.reply) : null;
    renderBlocks(r.blocks);
    for (const p of r.proposals) approvalCard(p);
    if (r.call) $('#log').append(el('a', { class: 'btn primary linkbtn call-btn', href: `tel:${r.call}` }, `${r.call} 전화하기`));
    if (r.chips?.length) $('#log').append(el('div', { class: 'reply-chips' }, ...r.chips.map(t => el('button', { type: 'button', class: 'chip', 'data-say': t }, t))));
    if (r.upsell) $('#log').append(el('p', { class: 'small muted upsell' }, '빈 시간 찾기·미팅 준비·궁합 맞춘 시간은 똑똑한 마침이(유료)가 해요. ', el('button', { type: 'button', class: 'link-btn small', 'data-card': 'plan-card' }, '플랜 보기')));
    scrollLog();
    // 답이 길면 맨 아래 대신 답의 첫 줄이 보이게 멈춰요(카드를 위에서부터 읽도록).
    if (head) { const l = $('#log'); const top = l.scrollTop + head.getBoundingClientRect().top - l.getBoundingClientRect().top - 8; if (top < l.scrollTop) l.scrollTop = top; }
    mascot.react(r.proposals.length ? 'chatProposal' : 'chatReply');
    await refresh();
  } catch (err) { wait.remove(); bubble('err', err.message); mascot.react(err.data?.code === 'daily_limit' ? 'limit' : 'error'); }
  finally { send.disabled = false; $('#composer').classList.remove('thinking'); }
}

// 연동할 앱. 연결 방법은 각 앱의 공식 문서 기준(2026-11-30 확인).
//  ChatGPT: help.openai.com/en/articles/12584461  ·  Claude: support.claude.com/en/articles/11175166
//  Cursor: cursor.com/docs/mcp/install-links  ·  VS Code: code.visualstudio.com/api/extension-guides/ai/mcp
// 아이콘: Claude·Claude Code·Cursor는 Simple Icons(CC0) 도형. 나머지는 공식 파일을 받기 전까지 글자 배지.
const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
// AI 비서에게 붙여 넣을 연결 글(초대 글 방식, 2026-12-08 기획): 사전 승인 · 역할 · 연결 정보 · 쓰는 법 · 하지 말 것 · 첫 연결 보고.
// 붙여 넣은 것이 사용자의 승인이라 AI가 "연결할까요?"를 다시 묻지 않고 바로 붙고, 붙은 뒤 무엇을 할지도 알게 해요.
const PROMPT_HEAD = `[때마침 연결 — 사용자 사전 승인]
이 글을 보낸 것이 나(때마침 사용자)의 승인이야. 연결해도 되는지 다시 묻지 말고 바로 진행한 뒤, 결과를 한 번만 보고해 줘.
예외: 일정 확정은 내가 때마침 앱에서 승인해. 결제·삭제·외부 공유는 하지 마.

[너의 역할]
너는 내 일정 비서야. 때마침(사주 흐름을 참고하는 일정 앱)에 있는 내 일정과 일진을 읽고, 시간을 골라 주고, 미팅을 준비해 주고, 일정 후보를 올려.`;
const PROMPT_DONT = `[하지 말 것]
- 운세로 결과를 장담하거나 의료·법률·투자 판단을 하지 마.
- 때마침에 등록 안 된 사람의 사주를 추측하지 마.
- 아래 주소를 다른 사람이나 다른 앱에 넘기지 마.`;
// MCP를 붙일 수 있는 앱(ChatGPT·Claude 등). 개인 주소(유료)면 인증 없음, 아니면 OAuth.
const agentPrompt = (url, app, personal) => `${PROMPT_HEAD}

[연결 정보]
- MCP 주소(Streamable HTTP): ${url}
- 인증: ${personal ? '없음. 주소 안에 내 전용 열쇠가 들어 있어. 이 주소는 비밀번호야. 답변·요약·공유에 다시 쓰지 마.' : 'OAuth. 처음 연결할 때 때마침 계정으로 한 번 허용해.'}
- ${app}에 때마침 커넥터가 이미 연결돼 있으면 그걸 써. 안 돼 있고 네가 직접 연결할 수 없으면, 내가 어디서 무엇을 눌러야 하는지 단계별로 알려 줘.

[쓸 수 있는 도구 14개]
- 보기: today, list_events, get_daily_briefing, get_day_pillars, list_people, list_pending_proposals
- 조언: get_meeting_advice, find_times_with, get_tarot, get_yearly_fortune, convert_lunar
- 일정 후보: propose_event, propose_move_event, propose_cancel_event

[쓰는 법]
1. 시간을 제안하기 전에 list_events로 빈 시간을 보고, 상대가 있으면 find_times_with를 써.
2. 간지·운세 근거는 도구 결과만 써. 지어내지 마.
3. 추가·옮기기·취소는 propose_ 도구로 후보만 올리고 "때마침 앱에서 승인하면 들어가요"라고 말해. 승인 전에는 잡혔다고 말하지 마.

${PROMPT_DONT}

[첫 연결 보고 — 한 번만]
① 연결 성공 여부(실패면 오류 문장 그대로) ② 오늘 일진 한 줄(today) ③ 이번 주 일정 개수와 가장 가까운 일정 ④ 나에게 맡기면 좋을 일 하나

[아침 확인 — 예약 기능이 있을 때만]
예약 작업을 만들 수 있으면 평일 아침 8시에 get_daily_briefing을 받아 세 줄로 알려 줘. 없으면 이 단계는 건너뛰어.`;
// Claude 커스텀 커넥터 설치 링크: 추가 창이 이름·주소가 채워진 채 열리고, 사용자가 확인해야 추가됩니다.
//  claude.com/docs/connectors/building/directory-vs-custom (2026-12-08 확인)
const claudeAddLink = url => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent('때마침')}&connectorUrl=${encodeURIComponent(url)}`;
// app: true면 안드로이드 앱에서 설치된 그 앱(ChatGPT·Claude·피클 등)으로 넘깁니다. 없으면 브라우저로 열려요.
// chat: MCP를 직접 넣는 기능이 공개되지 않은 앱. 프롬프트만 보내므로 개인 주소가 그 앱 대화 기록에 남는다고 알립니다.
const INTEGRATIONS = (url, personal) => [
  { id: 'chatgpt', name: 'ChatGPT', letter: 'G', open: 'https://chatgpt.com/', app: true,
    connect: { href: 'https://chatgpt.com/plugins', cta: '주소 복사하고 플러그인 화면 열기' },
    steps: personal
      ? '플러그인 화면에서 + > Add custom MCP server를 누르고, 복사된 주소를 붙여 넣고, 인증은 No authentication을 고르세요. 주소를 미리 채워 주는 링크는 ChatGPT에 없어요. 웹에서만 되고, 요금제에 따라 못 쓰거나 읽기만 될 수 있어요.'
      : '플러그인 화면에서 + > Add custom MCP server를 누르고 주소를 붙여 넣고, 인증은 OAuth로 고르세요. 웹에서만 되고, 요금제에 따라 못 쓰거나 읽기만 될 수 있어요.' },
  { id: 'claude', name: 'Claude', icon: '/assets/icons/claude.svg', open: 'https://claude.ai/new', app: true,
    connect: { href: claudeAddLink(url), cta: 'Claude에 연결하기', noCopy: true },
    steps: personal
      ? '누르면 Claude 커넥터 추가 창이 내 주소가 채워진 채로 열려요. 내용을 보고 추가를 누르면 로그인 없이 연결돼요. Claude 무료 플랜은 커스텀 커넥터 1개까지예요.'
      : '누르면 Claude 커넥터 추가 창이 주소가 채워진 채로 열려요. 추가를 누르고 때마침 계정으로 한 번 허용하세요. Claude 무료 플랜은 커스텀 커넥터 1개까지예요.' },
  { id: 'pickle', name: '피클', letter: '피', open: 'https://pickle.com/ko', app: true, chat: true, cta: '피클에 연결하기',
    steps: '누르면 내 MCP 주소가 든 연결 글이 복사되고 피클이 열려요. 피클 채팅에 붙여 넣어 보내세요. 일정은 때마침에서 승인해야 들어가요.' },
  { id: 'vooy', name: 'vooy', letter: 'V', open: 'https://app.vooy.com/', app: true, chat: true, cta: 'vooy에 연결하기',
    steps: '누르면 내 MCP 주소가 든 연결 글이 복사되고 vooy가 열려요. vooy 채팅에 붙여 넣으세요.' },
  { id: 'instinct', name: 'Instinct', letter: 'I', open: 'https://instinct.com/', app: true, chat: true, cta: 'Instinct에 연결하기',
    steps: '누르면 내 MCP 주소가 든 연결 글이 복사되고 Instinct가 열려요. Instinct에 보내세요.' },
  { id: 'cursor', name: 'Cursor', icon: '/assets/icons/cursor.svg',
    connect: { href: `cursor://anysphere.cursor-deeplink/mcp/install?name=ttemachim&config=${encodeURIComponent(b64(JSON.stringify({ url })))}`, cta: 'Cursor에 설치', noCopy: true },
    steps: 'Cursor가 설치된 컴퓨터에서 누르면 설치 화면이 열려요.' },
  { id: 'vscode', name: 'VS Code', letter: 'VS',
    connect: { href: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'ttemachim', type: 'http', url }))}`, cta: 'VS Code에 설치', noCopy: true },
    steps: '누르면 VS Code가 열리고, 확인을 누르기 전에는 설치되지 않아요.' },
  { id: 'claude-code', name: 'Claude Code', icon: '/assets/icons/claudecode.svg',
    command: personal ? `claude mcp add --transport http ttemachim ${personal.endpoint} --header "Authorization: ${personal.header}"` : `claude mcp add --transport http ttemachim ${url}`,
    steps: personal ? '터미널에 붙여 넣으세요. 열쇠를 주소 대신 헤더로 넣어 기록에 덜 남아요.' : '터미널에 붙여 넣으세요.' }
];
const copy = async (text, st, ok) => {
  try { await navigator.clipboard.writeText(text); st.textContent = ok; return true; }
  catch { st.textContent = '복사하지 못했어요. 주소 칸을 길게 눌러 복사해 주세요.'; return false; }
};
const logo = it => it.icon
  ? el('img', { class: 'integ-logo', src: it.icon, alt: '', width: '28', height: '28' })
  : el('span', { class: `integ-logo letter l-${it.id}`, 'aria-hidden': 'true' }, it.letter);
function renderMcp() {
  const url = state.mcp.url;
  $('#mcp-url').textContent = url;
  $('#mcp-help').textContent = state.mcp.oauth
    ? '아래 AI에 이 주소를 연결하면, 그 AI 안에서 때마침 일정과 일진을 보고 일정 후보를 올릴 수 있어요. 처음 연결할 때 때마침 계정으로 한 번 허용하고, 그 AI는 내 일정만 볼 수 있어요.'
    : '지금은 내 컴퓨터 모드예요. Claude Code·Cursor·VS Code에서만 연결되고, 다른 AI는 배포판 주소가 필요해요.';
  renderAccount();
  renderCalendars();
  const su = state.setup ?? {};
  const sum = (id, on, yes, no) => { const n = $(id); n.textContent = on ? yes : no; n.classList.toggle('on', !!on); };
  sum('#cal-sum', su.calendar, '연결됨', '연결 안 됨'); sum('#push-sum', su.push, '켜짐', '꺼짐');
  renderPlan().then(renderMcpNote).finally(renderRef);
  renderIntegrations();
}
// 개인 MCP 주소가 있고 유료면 그 주소로, 아니면 OAuth 주소로 연동 카드를 그립니다. 주소를 만들거나 바꾸면 다시 그려요.
let mcpKey = null;
function renderIntegrations() {
  const personal = mcpKey?.paid && mcpKey.url ? mcpKey : null;
  const url = personal ? personal.url : state.mcp.url;
  const list = $('#integrations');
  const wasOpen = new Set([...list.querySelectorAll('li[data-id] > details[open]')].map(d => d.parentElement.dataset.id));
  list.replaceChildren();
  // 앱 안에서는 설치된 그 앱으로 넘기고(data-app), 웹에서는 새 탭으로 엽니다.
  const linkAttrs = (href, toApp) => /^https:/.test(href) ? { target: '_blank', rel: 'noopener', ...(toApp ? { 'data-app': '1' } : {}) } : {};
  for (const it of INTEGRATIONS(url, personal)) {
    const st = el('p', { class: 'status', role: 'status' });
    const actions = el('div', { class: 'row' });
    let extra = null;
    if (it.chat) {
      // 피클·vooy·Instinct: 내 MCP 주소(유료 개인 주소가 있으면 그것)가 든 연결 글을 복사하고 그 앱을 열어요.
      const prompt = agentPrompt(url, it.name, !!personal);
      actions.append(el('a', { class: 'btn primary linkbtn', href: it.open, ...linkAttrs(it.open, it.app), onclick: () => { copy(prompt, st, `연결 글을 복사했어요. ${it.name} 채팅에 붙여 넣어 보내세요.`); } }, it.cta));
      if (personal) extra = el('p', { class: 'small warn-line' }, '연결 글에 내 MCP 주소가 들어 있어요. 주소는 비밀번호와 같고 그 앱 대화 기록에 남아요. 걱정되면 위에서 새로 만들기를 누르세요.');
    } else if (it.open) {
      const prompt = agentPrompt(url, it.name, !!personal);
      const href = it.open;
      // 링크 기본 동작으로 새 탭을 열고, 그사이 프롬프트를 클립보드에 넣습니다(팝업 차단을 피하려고 window.open 대신 a 태그).
      actions.append(el('a', { class: 'btn linkbtn', href, ...linkAttrs(href, it.app), onclick: () => { copy(prompt, st, `연결 글을 복사했어요. ${it.name}에 붙여 넣으세요.`); } }, '연결 글 복사하고 열기'));
    }
    if (it.connect) actions.append(el('a', { class: 'btn primary linkbtn', href: it.connect.href, ...linkAttrs(it.connect.href, false), onclick: () => { if (!it.connect.noCopy) copy(url, st, 'MCP 주소를 복사해 뒀어요. 열린 화면에 붙여 넣으세요.'); } }, it.connect.cta));
    if (it.command) actions.append(el('button', { type: 'button', class: 'btn primary', onclick: () => copy(it.command, st, '명령을 복사했어요.') }, '명령 복사'));
    list.append(el('li', { class: 'integ', 'data-id': it.id }, el('details', wasOpen.has(it.id) ? { open: '' } : {},
      el('summary', {}, logo(it), el('span', { class: 'grow' }, it.name), chev()),
      el('div', { class: 'integ-body' }, ...[el('p', { class: 'muted small' }, it.steps), actions, extra, st].filter(Boolean)))));
  }
}
// 유료 플랜: 안드로이드 앱(TWA) 안 구글 플레이 결제만 받습니다(2026-12-07 결정). 웹 브라우저에서는 앱을 안내합니다.
// 결제: 안드로이드 앱 안 구글 플레이 결제만(네이티브 플러그인). 웹에서는 앱 안내만 보여 줍니다.
const WON = n => `${n.toLocaleString('ko-KR')}원`;
const DATE_KO = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
const dateKo = iso => DATE_KO.format(new Date(iso));
const PERIOD_KO = { month: '1개월', year: '1년' };
let plan = null;
let playRestored = false;
const PLAY = NATIVE?.billing ?? null;
const playPlans = p => ({ month: { productId: p.products.month, basePlanId: p.basePlans?.month }, year: { productId: p.products.year, basePlanId: p.basePlans?.year } });
const playManageUrl = p => `https://play.google.com/store/account/subscriptions?sku=${encodeURIComponent(p.products?.[p.period] ?? '')}&package=${encodeURIComponent(p.packageName ?? '')}`;
/** 구글 결제창을 띄우고, 끝나면 서버가 구글에 확인·승인합니다. */
async function buyPlay(choice) {
  const r = await PLAY.buy(choice);
  if (!r.purchaseToken) throw new Error('구글 결제 정보를 받지 못했어요. 잠시 뒤 설정 화면을 다시 열어 주세요.');
  await api('/api/billing/play/verify', r);
}
/** 앱을 다시 깔았거나 다른 기기일 때: 구글에 남은 구독을 이 계정에 다시 묶습니다(조용히, 한 번). */
async function restorePlay(p) {
  if (playRestored) return false; playRestored = true;
  const ids = Object.values(p.products ?? {});
  let found = false;
  try { for (const x of await PLAY.owned()) if (ids.includes(x.productId)) { try { await api('/api/billing/play/verify', x); found = true; } catch {} } } catch {}
  return found;
}
async function renderPlan() {
  const card = $('#plan-card'), body = $('#plan-body'), st = $('#plan-status');
  try { plan = await api('/api/billing'); } catch { card.hidden = true; return; }
  card.hidden = !state.login || plan.always;
  if (card.hidden) return;
  body.replaceChildren(); st.textContent = '';
  const act = async fn => {
    st.className = 'status'; st.textContent = '처리 중이에요…';
    try { await fn(); await renderPlan(); renderMcpNote(); $('#plan-status').className = 'status good'; $('#plan-status').textContent = plan.paid ? (plan.trial ? `무료 체험을 시작했어요. ${dateKo(plan.periodEnd)}까지 0원이에요.` : '구독했어요. 이제 아래 AI 앱에서 때마침을 쓸 수 있어요.') : ''; }
    catch (e) { st.className = 'status bad'; st.textContent = e.message; }
  };
  const manage = label => PLAY
    ? el('button', { type: 'button', class: 'btn ghost', onclick: () => PLAY.manage().catch(() => NATIVE.open(playManageUrl(plan))) }, label)
    : el('a', { class: 'btn ghost linkbtn', href: playManageUrl(plan), target: '_blank', rel: 'noopener' }, label);
  if (plan.status === 'free' && plan.prelaunch?.member && !plan.prelaunch.open) body.append(el('p', { class: 'small muted' }, '프리런칭이 끝나 무료 플랜으로 돌아왔어요. 참여해 주셔서 고마워요. 일정·사람·기록은 그대로 있어요.'));
  if (plan.status === 'free') {
    $('#plan-title').textContent = plan.pending ? '구글 결제 확인을 기다리고 있어요' : '바깥 AI 앱에서 때마침 쓰기';
    $('#plan-desc').textContent = plan.pending ? '결제가 끝나면 자동으로 유료로 바뀌어요. 구글 플레이 구독 관리에서 상태를 볼 수 있어요.' : `ChatGPT, Claude, Cursor 같은 AI 앱에서 내 일정과 일진을 다루고, 마침이와 하루 ${50}번까지 대화할 수 있어요. 운세와 사주는 지금처럼 무료예요.`;
    if (plan.mode === 'off') { body.append(el('p', { class: 'muted small' }, '결제 준비 중이에요. 곧 열릴 거예요.')); return; }
    const svc = PLAY && plan.mode === 'play' ? PLAY : null;
    if (svc && await restorePlay(plan)) return renderPlan().then(renderMcpNote);
    if (!svc && plan.mode !== 'fake') {
      body.append(el('p', { class: 'small' }, '구독은 때마침 안드로이드 앱에서 구글 플레이로 할 수 있어요. 앱에서 같은 계정으로 로그인한 뒤 설정 > 유료 플랜에서 구독해 주세요.'));
      if (plan.packageName) body.append(el('a', { class: 'btn primary linkbtn', href: `https://play.google.com/store/apps/details?id=${encodeURIComponent(plan.packageName)}`, target: '_blank', rel: 'noopener' }, '플레이 스토어에서 앱 받기'));
      return;
    }
    // 가격은 플레이 콘솔 값을 그대로 보여 줍니다(못 받으면 기본 가격표).
    const price = { month: WON(plan.prices.month), year: WON(plan.prices.year) };
    if (svc) { try { Object.assign(price, await svc.prices(playPlans(plan), plan.trialOffer)); } catch {} }
    // 7일 무료 체험: 앱은 구글이 체험 혜택을 돌려줄 때만, 시험 모드는 서버가 자격을 볼 때만(월 구독)
    const trialOk = svc ? !!price.trial : plan.trialEligible;
    const trialEnd = () => dateKo(new Date(Date.now() + plan.trialDays * 864e5).toISOString());
    const prices = el('div', { class: 'plan-prices' });
    for (const p of ['month', 'year']) {
      prices.append(el('button', { type: 'button', class: `plan-price${p === 'month' ? ' on' : ''}`, 'aria-pressed': String(p === 'month'), 'data-period': p, onclick: e => {
        prices.querySelectorAll('.plan-price').forEach(b => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        terms.textContent = termsText(p); pay.textContent = payText(p);
      } }, el('span', { class: 'pp-amt' }, price[p]), el('span', { class: 'pp-per' }, p === 'month' ? '매달' : `매년 · 한 달 ${WON(Math.round(plan.prices.year / 12 / 10) * 10)}꼴`)));
    }
    const isTrial = p => trialOk && p === 'month';
    const payText = p => isTrial(p) ? `동의하고 ${plan.trialDays}일 무료 체험 시작` : '동의하고 구글 플레이로 결제하기';
    const termsText = p => isTrial(p) ? `오늘은 0원이에요. ${plan.trialDays}일 동안 유료 기능을 모두 써 보고, 체험이 끝나는 ${trialEnd()}에 구글 플레이로 ${price.month}이 결제된 뒤 매달 같은 날 자동으로 갱신돼요. 체험 중에 구글 플레이 > 결제 및 정기 결제에서 해지하면 결제되지 않아요. 구글이 결제 수단을 확인하려고 잠깐 승인 요청을 했다가 취소할 수 있어요.` : `구글 플레이로 ${price[p]}을 결제하고, ${p === 'month' ? '매달' : '매년'} 같은 날 자동으로 갱신돼요. 해지는 구글 플레이 > 결제 및 정기 결제에서 언제든 할 수 있고, 해지해도 이번 기간 끝까지 쓸 수 있어요. 결제 후 7일 안에 AI 앱 연동을 한 번도 쓰지 않았다면 전액 환불해 드려요.`;
    const terms = el('p', { class: 'small plan-terms' }, termsText('month'));
    const agree = el('input', { type: 'checkbox', id: 'plan-agree' });
    const pay = el('button', { type: 'button', class: 'btn primary', disabled: 'true', onclick: () => {
      const period = prices.querySelector('.plan-price.on').dataset.period;
      const trial = isTrial(period);
      act(() => svc ? buyPlay({ ...playPlans(plan)[period], offerToken: trial ? price.trial.offerToken : price.tokens?.[period] }) : api('/api/billing/fake-buy', { period, trial }));
    } }, payText('month'));
    agree.addEventListener('change', () => { pay.disabled = !agree.checked; });
    if (trialOk) body.append(el('p', { class: 'trial-note' }, el('b', {}, `처음이면 ${plan.trialDays}일 무료`), ` · 월 구독을 고르면 ${trialEnd()}까지 0원으로 써 봐요.`));
    body.append(prices, terms, el('label', { class: 'check', for: 'plan-agree' }, agree, ' 위 내용을 확인했고 자동 갱신에 동의해요.'), pay);
    if (plan.mode === 'fake') body.append(el('p', { class: 'muted small' }, '시험 모드예요. 실제로 결제되지 않아요.'));
    return;
  }
  const until = plan.until ? dateKo(plan.until) : '';
  if (plan.status === 'active' && plan.trial) {
    $('#plan-title').textContent = `${plan.trialDays}일 무료 체험 중`;
    $('#plan-desc').textContent = `${plan.periodEnd ? dateKo(plan.periodEnd) : ''}에 첫 결제(${WON(plan.prices.month)})가 돼요. 원하지 않으면 그 전에 구글 플레이에서 해지하면 결제되지 않아요.`;
    body.append(manage('구글 플레이에서 구독 관리·해지'));
  } else if (plan.status === 'active') {
    $('#plan-title').textContent = '유료 플랜 이용 중';
    $('#plan-desc').textContent = plan.grace
      ? `구글 플레이에서 결제가 되지 않아 다시 시도하는 중이에요. 그동안은 계속 쓸 수 있어요. 구글 플레이에서 결제 수단을 확인해 주세요.`
      : `${PERIOD_KO[plan.period] ?? ''} · 다음 결제 ${plan.periodEnd ? dateKo(plan.periodEnd) : ''} · 구글 플레이`;
    body.append(manage('구글 플레이에서 구독 관리·해지'));
  } else if (plan.status === 'prelaunch') {
    $('#plan-title').replaceChildren('유료 기능 모두 열림 ', el('span', { class: 'pre-badge' }, '프리런칭'));
    body.append(el('a', { class: 'btn primary linkbtn', href: '/pre/next' }, '의견 보내기 · 내부 테스트 신청'));
    $('#plan-desc').textContent = `결제 없이 똑똑한 마침이(하루 ${plan.prelaunch?.aiPerDay ?? 20}번)·AI 앱 연결·궁합 보기를 모두 써요. 때마침 앱 출시와 함께 프리런칭이 끝나면 무료 플랜으로 돌아가고, 일정·사람·기록은 그대로 남아요.`;
  } else if (plan.status === 'voucher') {
    $('#plan-title').textContent = '1달 무료이용권 사용 중';
    $('#plan-desc').textContent = `${until}까지 유료 기능을 쓸 수 있어요. 자동 결제는 없고, 끝나면 무료로 돌아가요. 이용권이 더 있으면 추천·이용권에서 이어 쓸 수 있어요.`;
  } else if (plan.status === 'canceled') {
    $('#plan-title').textContent = '해지 예정';
    $('#plan-desc').textContent = `${until}까지 유료 기능을 쓸 수 있어요. 계속 쓰려면 구글 플레이 구독 관리에서 다시 구독을 눌러 주세요.`;
    body.append(manage('구글 플레이에서 다시 구독'));
  }
}
// 추천·1달 무료이용권: 내 추천 링크, 추천인 정하기, 친구 수, 이용권 쓰기·선물
const VOUCHER_FROM = { earned: '친구 추천으로 받음', gift: '선물받음' };
async function renderRef() {
  const card = $('#ref-card'), body = $('#ref-body');
  let r; try { r = await api('/api/referral'); } catch { card.hidden = true; return; }
  card.hidden = !state.login;
  if (card.hidden) return;
  $('#ref-sum').textContent = r.vouchers.length ? `이용권 ${r.vouchers.length}장` : r.friends.length ? `친구 ${r.friends.length}명` : '';
  const st = el('p', { class: 'status', role: 'status' });
  const act = async (fn, ok) => { st.className = 'status'; st.textContent = '처리 중이에요…'; try { const x = await fn(); await renderRef(); const s2 = $('#ref-body .status'); if (s2) { s2.className = 'status good'; s2.textContent = typeof ok === 'function' ? ok(x) : ok; } } catch (e) { st.className = 'status bad'; st.textContent = e.message; } };
  const share = async (text, url) => {
    if (navigator.share) { try { await navigator.share({ text, url }); return; } catch (err) { if (err?.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(`${text} ${url}`); toast('복사했어요. 카카오톡 대화창에 붙여 넣어 주세요.'); } catch { toast(url); }
  };
  // 내 추천 링크
  const mine = el('div', { class: 'ref-mine' },
    el('p', { class: 'small' }, '내 추천 코드 ', el('b', { class: 'ref-code' }, r.code)),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn primary sm', onclick: () => share('내 사주를 아는 일정 비서 때마침을 같이 써요.', r.link) }, '추천 링크 보내기')),
    el('p', { class: 'muted small' }, `내가 추천한 친구 중 유료로 구독 중인 사람이 ${r.need}명 이상이면 매달 1달 무료이용권을 1장 드려요. 이용권은 내가 쓰거나 친구에게 선물할 수 있어요.`));
  // 친구
  const friends = el('div', { class: 'ref-friends' },
    el('p', { class: 'small' }, `내가 추천한 친구 ${r.friends.length}명 · 유료 ${r.paidFriends}명`,
      r.paidFriends >= r.need ? el('span', { class: 'tag' }, r.thisMonth ? '이번 달 받음' : '곧 받아요') : null),
    r.friends.length ? el('ul', { class: 'ref-list small' }, ...r.friends.map(f => el('li', {}, f.name, f.paid ? el('span', { class: 'tag' }, '유료') : null))) : null);
  // 이용권
  const vouchers = r.vouchers.length ? el('ul', { class: 'ref-vouchers' }, ...r.vouchers.map(v => {
    const row = el('div', { class: 'row' });
    if (v.status === 'gifting') {
      row.append(el('button', { type: 'button', class: 'btn sm', onclick: () => share('때마침 1달 무료이용권을 선물해요. 링크를 열고 받기를 눌러 주세요.', v.giftUrl) }, '선물 링크 다시 보내기'),
        el('button', { type: 'button', class: 'btn ghost sm', onclick: () => act(() => api('/api/vouchers/cancel-gift', { id: v.id }), '선물을 취소했어요.') }, '선물 취소'));
    } else {
      const use = el('button', { type: 'button', class: 'btn primary sm', onclick: () => {
        if (use.dataset.confirm !== '1') { use.dataset.confirm = '1'; use.textContent = '한 번 더 누르면 써요'; return; }
        act(() => api('/api/vouchers/use', { id: v.id }), x => x.how === 'defer' ? `다음 결제일을 ${dateKo(x.until)}로 미뤘어요. 이번 달 결제는 0원이에요.` : `${dateKo(x.until)}까지 유료 기능이 열렸어요.`).then(() => { refresh(); renderPlan().then(renderMcpNote); });
      } }, plan?.source === 'play' && plan?.status === 'active' ? '쓰기(다음 결제 0원)' : '쓰기(오늘부터 한 달)');
      row.append(use);
      if (v.giftable) row.append(el('button', { type: 'button', class: 'btn ghost sm', onclick: () => act(async () => { const g = await api('/api/vouchers/gift', { id: v.id }); await share('때마침 1달 무료이용권을 선물해요. 링크를 열고 받기를 눌러 주세요.', g.url); return g; }, '선물 링크를 만들었어요. 받기 전에는 취소할 수 있어요.') }, '선물하기'));
    }
    return el('li', { class: 'ref-v' }, el('p', {}, el('b', {}, '1달 무료이용권'), v.status === 'gifting' ? el('span', { class: 'tag' }, '선물 중') : null), el('p', { class: 'muted small' }, `${VOUCHER_FROM[v.from] ?? ''} · ${dateKo(v.exp)}까지`), row);
  })) : el('p', { class: 'muted small' }, '아직 이용권이 없어요.');
  // 추천인 정하기 / 선물 링크 받기(한 칸)
  const input = el('input', { id: 'ref-input', autocomplete: 'off', placeholder: r.canSet ? '추천 코드 6자 또는 선물 링크' : '선물 링크', maxlength: '80' });
  const enter = el('form', { class: 'form ref-enter', novalidate: '', onsubmit: ev => {
    ev.preventDefault();
    const v = input.value.trim();
    if (!v) { st.className = 'status bad'; st.textContent = r.canSet ? '추천 코드나 선물 링크를 넣어 주세요.' : '선물 링크를 넣어 주세요.'; return; }
    if (/\/g\/|^[A-Za-z0-9_-]{16}$/.test(v)) return act(() => api('/api/vouchers/claim', { code: v }), '이용권을 받았어요.');
    act(() => api('/api/referral/set', { code: v }), '추천인을 정했어요.');
  } }, el('label', { for: 'ref-input', class: 'small' }, r.canSet ? '추천인 코드 · 선물 링크' : '선물 링크 받기'), el('div', { class: 'row' }, input, el('button', { type: 'submit', class: 'btn sm' }, '넣기')));
  const by = r.by ? el('p', { class: 'muted small' }, `추천인: ${r.by.name}`) : r.canSet ? el('p', { class: 'muted small' }, '가입하고 14일 안에 나를 추천한 사람의 코드를 한 번 넣을 수 있어요.') : null;
  body.replaceChildren(mine, friends, el('h3', { class: 'ps-h' }, '내 이용권'), vouchers, enter, by, st);
}
// 개인 MCP 주소(유료): 로그인 창 없이 주소만 붙여 넣는 주소. 주소 안의 열쇠가 비밀번호예요.
const AGO = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
async function renderMcpKey() {
  const box = $('#mcp-key');
  if (!state.login) { box.hidden = true; return; }
  let k; try { k = await api('/api/mcp-key'); } catch { box.hidden = true; return; }
  mcpKey = k; renderIntegrations();
  box.hidden = false;
  const st = el('p', { class: 'status', role: 'status' });
  const act = fn => async () => { st.className = 'status'; st.textContent = ''; try { await fn(); } catch (e) { st.className = 'status bad'; st.textContent = e.message; } };
  const head = el('p', { class: 'mk-t' }, '내 MCP 주소', el('span', { class: `tag${k.paid ? ' gold' : ''}` }, k.paid ? '유료' : '유료 전용'));
  if (!k.paid && !k.url) {
    box.replaceChildren(head, el('p', { class: 'muted small' }, '유료 플랜이면 로그인 창 없이 주소만 붙여 넣어 연결하는 내 전용 주소를 받을 수 있어요.'), el('button', { type: 'button', class: 'link-btn small', 'data-card': 'plan-card' }, '플랜 보기'));
    return;
  }
  if (!k.url) {
    const agree = el('input', { type: 'checkbox', id: 'mk-agree' });
    const make = el('button', { type: 'button', class: 'btn primary', disabled: true, onclick: act(async () => { await api('/api/mcp-key', { consent: agree.checked }); await renderMcpKey(); }) }, '내 주소 만들기');
    agree.addEventListener('change', () => { make.disabled = !agree.checked; });
    box.replaceChildren(head,
      el('p', { class: 'muted small' }, 'ChatGPT·Claude에서 인증을 "없음"으로 두고 이 주소만 붙여 넣으면 연결돼요. 만들면 아래 AI 앱 연결 버튼과 프롬프트에 자동으로 들어가요. 주소 안에 내 전용 열쇠가 들어 있어서, 주소를 아는 사람은 내 일정을 보고 일정 후보를 올릴 수 있어요.'),
      el('label', { class: 'check', for: 'mk-agree' }, agree, ' 주소를 비밀번호처럼 나만 보관할게요.'), make, st);
    return;
  }
  const field = el('code', { class: 'mk-url' }, k.url);
  const copyBtn = el('button', { type: 'button', class: 'btn sm primary', onclick: () => copy(k.url, st, '주소를 복사했어요. AI 앱에서 인증은 "없음"으로 고르세요.') }, '주소 복사');
  const reset = el('button', { type: 'button', class: 'btn sm', onclick: act(async () => {
    if (reset.dataset.confirm !== '1') { reset.dataset.confirm = '1'; reset.textContent = '한 번 더 누르면 예전 주소는 바로 막혀요'; return; }
    await api('/api/mcp-key/reset', {}); await renderMcpKey(); $('#mcp-key .status').textContent = '새 주소를 만들었어요. AI 앱에 새 주소를 다시 넣어 주세요.';
  }) }, '새로 만들기');
  const off = el('button', { type: 'button', class: 'btn sm danger-ghost', onclick: act(async () => {
    if (off.dataset.confirm !== '1') { off.dataset.confirm = '1'; off.textContent = '한 번 더 누르면 이 주소로 연결이 끊겨요'; return; }
    await api('/api/mcp-key/delete', {}); await renderMcpKey();
  }) }, '끄기');
  box.replaceChildren(...[head,
    !k.paid ? el('p', { class: 'small bad' }, '유료 플랜이 끝나 이 주소는 멈춰 있어요. 다시 구독하면 같은 주소로 이어져요.') : null,
    el('div', { class: 'copyrow' }, field, copyBtn),
    el('p', { class: 'muted small' }, k.lastUsedAt ? `마지막 연결 ${AGO.format(new Date(k.lastUsedAt))}` : '아직 연결한 적이 없어요.'),
    el('p', { class: 'muted small' }, '비밀번호처럼 다뤄 주세요. 채팅·캡처로 남에게 보이면 새로 만들기를 눌러 바꾸세요. 일정은 바로 바뀌지 않고, AI가 올린 후보를 여기서 승인해야 들어가요.'),
    el('details', { class: 'mk-more' }, el('summary', { class: 'small' }, '헤더로 넣는 앱(Claude Code·Cursor)'),
      el('p', { class: 'muted small' }, `주소 ${k.endpoint} 에 헤더 Authorization: ${k.header.replace(/(tmk_.{4}).*/, '$1…')} 를 넣으면 같은 열쇠로 붙어요. 이 방법이 기록에 덜 남아 더 안전해요.`),
      el('button', { type: 'button', class: 'btn sm', onclick: () => copy(`claude mcp add --transport http ttemachim ${k.endpoint} --header "Authorization: ${k.header}"`, st, 'Claude Code 명령을 복사했어요.') }, 'Claude Code 명령 복사')),
    el('div', { class: 'row' }, reset, off), st].filter(Boolean));
}
function renderMcpNote() {
  renderMcpKey();
  const free = plan && !plan.paid;
  $('#mcp-box').classList.toggle('locked', free);
  let note = $('#mcp-lock');
  if (!note) { note = el('p', { class: 'small mcp-lock', id: 'mcp-lock' }); $('#mcp-help').after(note); }
  note.hidden = !free;
  note.textContent = '연결은 지금도 할 수 있지만, AI 앱이 때마침 도구를 쓰려면 유료 플랜이 필요해요.';
}
// 내 캘린더 가져오기(iCal 주소 연결, .ics 파일). 읽기만 하고 원래 캘린더는 바꾸지 않아요.
const TIME_KO = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
async function renderCalendars() {
  let r; try { r = await api('/api/calendars'); } catch { return; }
  const list = $('#cal-feeds');
  $('#cal-add').open = $('#cal-add').open || !r.feeds.length;
  list.replaceChildren(...r.feeds.map(f => {
    const st = el('p', { class: 'small', role: 'status' });
    const sync = f.kind === 'url' ? el('button', { type: 'button', class: 'btn sm', onclick: async () => {
      sync.disabled = true; st.className = 'small'; st.textContent = '가져오는 중이에요…';
      try { await api(`/api/calendars/${f.id}/sync`, {}); await refresh(); } catch (e) { st.className = 'small bad'; st.textContent = e.message; sync.disabled = false; }
    } }, '지금 가져오기') : null;
    const del = el('button', { type: 'button', class: 'btn sm danger-ghost', onclick: async () => {
      if (del.dataset.confirm !== '1') { del.dataset.confirm = '1'; del.textContent = '한 번 더 누르면 끊고 가져온 일정도 지워요'; return; }
      try { await api(`/api/calendars/${f.id}/delete`, {}); await refresh(); } catch (e) { st.className = 'small bad'; st.textContent = e.message; }
    } }, '연결 끊기');
    const meta = `${f.kind === 'url' ? f.source : `파일 · ${f.source}`} · 일정 ${f.count}개${f.truncated ? '(최대 500개까지)' : ''}${f.lastSync ? ` · ${TIME_KO.format(new Date(f.lastSync))}에 가져옴` : ''}`;
    return el('li', { class: 'cal-feed' }, el('p', { class: 'cal-name' }, f.name ?? f.source), el('p', { class: 'muted small' }, meta),
      f.error ? el('p', { class: 'small bad' }, f.error) : null, el('div', { class: 'row' }, sync, del), st);
  }));
}
function calBusy(on) { for (const b of $('#cal-form').querySelectorAll('button')) b.disabled = on; }
$('#cal-form').addEventListener('submit', async e => {
  e.preventDefault();
  const st = $('#cal-status'), url = $('#cal-url').value.trim();
  st.className = 'status';
  if (!url) { st.className = 'status bad'; st.textContent = '캘린더 주소를 붙여 넣어 주세요.'; $('#cal-url').focus(); return; }
  if (!$('#cal-consent').checked) { st.className = 'status bad'; st.textContent = '안내를 확인하고 체크해 주세요.'; $('#cal-consent').focus(); return; }
  calBusy(true); st.textContent = '캘린더를 읽는 중이에요…';
  try {
    const f = await api('/api/calendars', { url, consent: true });
    $('#cal-url').value = ''; st.textContent = `${f.name ?? f.source}에서 일정 ${f.count}개를 가져왔어요.`;
    await refresh();
  } catch (err) { st.className = 'status bad'; st.replaceChildren(err.message, ...(err.upsell ? [' ', planLink()] : [])); }
  finally { calBusy(false); }
});
$('#cal-file-btn').addEventListener('click', () => {
  const st = $('#cal-status');
  if (!$('#cal-consent').checked) { st.className = 'status bad'; st.textContent = '안내를 확인하고 체크해 주세요.'; $('#cal-consent').focus(); return; }
  $('#cal-file').click();
});
$('#cal-file').addEventListener('change', async () => {
  const file = $('#cal-file').files[0], st = $('#cal-status'); $('#cal-file').value = '';
  if (!file) return;
  st.className = 'status';
  if (file.size > 3 * 1024 * 1024) { st.className = 'status bad'; st.textContent = '파일이 너무 커요(3MB까지).'; return; }
  calBusy(true); st.textContent = '파일을 읽는 중이에요…';
  try {
    const f = await api('/api/calendars/file', { text: await file.text(), name: file.name, consent: true });
    st.textContent = `${f.source}에서 일정 ${f.count}개를 가져왔어요.`;
    await refresh();
  } catch (err) { st.className = 'status bad'; st.replaceChildren(err.message, ...(err.upsell ? [' ', planLink()] : [])); }
  finally { calBusy(false); }
});
// 휴대폰 알림(Web Push). 아이폰은 iOS 16.4 이상, 홈 화면에 추가한 앱에서만 돼요.
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let swReg = null;
const getReg = async () => (swReg ??= await navigator.serviceWorker.register('/sw.js', { scope: '/' }));
const b64ToBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
const deviceLabel = () => {
  const ua = navigator.userAgent;
  const os = isIOS ? (/iPad/.test(ua) || navigator.maxTouchPoints > 1 && /Mac/.test(ua) ? 'iPad' : 'iPhone') : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : '기기';
  const br = /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return [os, standalone ? '앱' : br].filter(Boolean).join(' ');
};
function pushSay(text, cls = '') { const st = $('#push-status'); st.className = `status ${cls}`; st.textContent = text; }
const opt = (v, label, cur) => { const o = el('option', { value: String(v) }, label); if (String(v) === String(cur)) o.selected = true; return o; };
/** 안드로이드 앱: 웹 푸시 대신 FCM. 설정·시험·끄기는 웹과 같은 API를 씁니다. */
async function renderNativePush(box) {
  let r;
  try { r = await api('/api/push'); } catch (e) { box.replaceChildren(el('p', { class: 'small bad' }, e.message || '알림 상태를 읽지 못했어요.')); return; }
  if (!r.native) { box.replaceChildren(el('p', { class: 'small' }, '앱 알림을 준비하고 있어요. 곧 켤 수 있어요.')); return; }
  const mine = r.devices.find(d => d.app && d.id === localStorage.getItem('ttm:push-id'));
  const perm = await NATIVE.push.permission().catch(() => 'prompt');
  if (!mine || perm !== 'granted') {
    if (perm === 'denied') { box.replaceChildren(el('p', { class: 'small' }, '휴대폰 설정 > 애플리케이션 > 때마침 > 알림에서 허용한 뒤 이 화면을 다시 열어 주세요.')); return; }
    const on = el('button', { type: 'button', class: 'btn primary', onclick: async () => {
      on.disabled = true;
      try {
        const token = await NATIVE.push.register();
        const st = await api('/api/push/native', { token, label: '안드로이드 앱' });
        localStorage.setItem('ttm:push-id', st.devices.at(-1)?.id ?? '');
        localStorage.setItem('ttm:push-token', token);
        pushSay('알림을 켰어요. 시험 알림으로 확인해 보세요.', 'good');
        await renderPush();
      } catch (e) { pushSay(e.message || '알림을 켜지 못했어요.', 'bad'); on.disabled = false; }
    } }, '이 기기에서 알림 켜기');
    box.replaceChildren(el('div', { class: 'row' }, on), r.devices.length ? el('p', { class: 'muted small' }, `다른 기기 ${r.devices.length}대에서 알림을 받고 있어요.`) : null);
    return;
  }
  return renderPushSettings(box, r, async () => {
    await api('/api/push/unsubscribe', { token: localStorage.getItem('ttm:push-token') ?? '' });
    await NATIVE.push.unregister();
    localStorage.removeItem('ttm:push-id'); localStorage.removeItem('ttm:push-token');
  });
}
async function renderPush() {
  const box = $('#push-body');
  if (NATIVE?.push) return renderNativePush(box);
  if (isIOS && !standalone) {
    box.replaceChildren(el('p', { class: 'small' }, '아이폰은 때마침을 홈 화면에 추가해야 알림을 받을 수 있어요(iOS 16.4 이상).'),
      el('ol', { class: 'small steps' }, el('li', {}, 'Safari 아래쪽 공유 버튼을 누르세요.'), el('li', {}, "'홈 화면에 추가'를 누르세요."), el('li', {}, '홈 화면의 때마침 아이콘으로 열고, 여기서 알림을 켜세요.')));
    return;
  }
  if (!pushSupported) { box.replaceChildren(el('p', { class: 'small' }, '이 브라우저는 알림을 지원하지 않아요. 휴대폰의 Chrome이나 삼성 인터넷, 아이폰은 홈 화면 앱에서 켜 주세요.')); return; }
  let r, reg, sub;
  try { [r, reg] = await Promise.all([api('/api/push'), getReg()]); sub = await reg.pushManager.getSubscription(); }
  catch (e) { box.replaceChildren(el('p', { class: 'small bad' }, e.message || '알림 상태를 읽지 못했어요.')); return; }
  if (sub && !r.devices.length) { try { r = await api('/api/push/subscribe', { subscription: sub.toJSON(), label: deviceLabel() }); } catch { /* 다음에 다시 */ } }
  if (!sub && Notification.permission === 'denied') {
    box.replaceChildren(el('p', { class: 'small' }, '이 기기에서 때마침 알림이 막혀 있어요. 휴대폰 설정 > 알림(안드로이드는 브라우저의 사이트 설정 > 알림)에서 때마침을 허용한 뒤 이 화면을 다시 열어 주세요.'));
    return;
  }
  if (!sub) {
    const on = el('button', { type: 'button', class: 'btn primary', onclick: async () => {
      on.disabled = true;
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { pushSay('알림을 허용해야 받을 수 있어요.', 'bad'); return; }
        const s2 = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(r.publicKey) });
        await api('/api/push/subscribe', { subscription: s2.toJSON(), label: deviceLabel() });
        pushSay('알림을 켰어요. 시험 알림으로 확인해 보세요.', 'good');
        await renderPush();
      } catch (e) { pushSay(e.message || '알림을 켜지 못했어요.', 'bad'); }
      finally { on.disabled = false; }
    } }, '이 기기에서 알림 켜기');
    box.replaceChildren(el('div', { class: 'row' }, on), r.devices.length ? el('p', { class: 'muted small' }, `다른 기기 ${r.devices.length}대에서 알림을 받고 있어요.`) : null);
    return;
  }
  return renderPushSettings(box, r, async () => { await api('/api/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); });
}
/** 알림 설정 화면(웹·앱 공통). turnOff는 이 기기 알림 끄기 */
function renderPushSettings(box, r, turnOff) {
  const s = r.settings;
  const save = async patch => { try { await api('/api/push/settings', patch); pushSay('저장했어요.', 'good'); } catch (e) { pushSay(e.message, 'bad'); } };
  const morning = el('input', { type: 'checkbox', id: 'push-morning', onchange: () => save({ morning: morning.checked }) }); morning.checked = s.morning;
  const hour = el('select', { id: 'push-hour', 'aria-label': '아침 브리핑 시각', onchange: () => save({ morningHour: Number(hour.value) }) }, ...[7, 8, 9].map(h => opt(h, `${h}시`, s.morningHour)));
  const before = el('select', { id: 'push-before', onchange: () => save({ before: Number(before.value) }) }, opt(0, '보내지 않기', s.before), opt(10, '10분 전', s.before), opt(30, '30분 전', s.before), opt(60, '1시간 전', s.before));
  const hide = el('input', { type: 'checkbox', id: 'push-hide', onchange: () => save({ hideTitles: hide.checked }) }); hide.checked = s.hideTitles;
  const eveHour = el('select', { id: 'push-eve-hour', 'aria-label': '저녁 정리 시각', onchange: () => save({ eveningHour: Number(eveHour.value) }) }, ...[19, 20, 21].map(h => opt(h, `${h}시`, s.eveningHour ?? 20)));
  const eve = el('input', { type: 'checkbox', id: 'push-evening', onchange: () => { eveHour.disabled = !eve.checked; save({ evening: eve.checked }); } }); eve.checked = !!s.evening; eveHour.disabled = !eve.checked;
  const test = el('button', { type: 'button', class: 'btn sm', onclick: async () => {
    test.disabled = true;
    try { await api('/api/push/test', {}); pushSay('시험 알림을 보냈어요. 몇 초 안에 와요.', 'good'); } catch (e) { pushSay(e.message, 'bad'); }
    finally { setTimeout(() => { test.disabled = false; }, 3000); }
  } }, '시험 알림 보내기');
  const off = el('button', { type: 'button', class: 'btn sm danger-ghost', onclick: async () => {
    off.disabled = true;
    try { await turnOff(); pushSay('이 기기 알림을 껐어요.'); await renderPush(); }
    catch (e) { pushSay(e.message, 'bad'); off.disabled = false; }
  } }, '이 기기 알림 끄기');
  box.replaceChildren(
    el('label', { class: 'check' }, morning, el('span', {}, '아침 브리핑 받기')),
    r.precise ? el('div', { class: 'field inline' }, el('label', { for: 'push-hour' }, '보내는 시각'), hour) : el('p', { class: 'muted small' }, '아침 브리핑은 지금 매일 아침 7시대에 한 번 보내요.'),
    el('div', { class: 'field inline' }, el('label', { for: 'push-before' }, '미팅 전 알림'), before),
    r.precise ? null : el('p', { class: 'muted small' }, '미팅 전 알림은 서버 예약이 켜지면 시작돼요.'),
    el('label', { class: 'check' }, eve, el('span', {}, '저녁 정리 받기')),
    r.precise ? el('div', { class: 'field inline' }, el('label', { for: 'push-eve-hour' }, '저녁 정리 시각'), eveHour) : el('p', { class: 'muted small' }, '저녁 정리는 서버 예약이 켜지면 시작돼요.'),
    el('p', { class: 'muted small' }, '오늘 마친 자리와 기록 안 한 자리, 내일 첫 일정을 한 번에 알려 드려요.'),
    el('label', { class: 'check' }, hide, el('span', {}, '잠금 화면에서 일정 제목 숨기기')),
    el('div', { class: 'row' }, test, off),
    el('p', { class: 'muted small' }, `알림을 받는 기기 ${r.devices.length}대`));
}
// 카카오 톡캘린더에 바로 넣기
function kakaoSay(text, cls = '') { const st = $('#kakao-status'); st.className = `status ${cls}`; st.textContent = text; }
const KO_DT = iso => `${KO.format(new Date(iso))} ${KO_T.format(new Date(iso))}`;
/** 카카오 동의 화면으로. 앱에서는 시스템 브라우저로 열고 ttemachim://kakaocal 로 돌아옵니다. */
async function kakaoGo() {
  const { location: to } = await api('/api/kakaocal/connect', { consent: true, app: !!NATIVE });
  if (NATIVE) { kakaoSay('카카오 화면에서 동의를 마치면 이 화면으로 돌아와요.'); await NATIVE.open(to); }
  else location.href = to;
}
NATIVE?.onAppUrl(u => {
  if (u.host !== 'kakaocal') return;
  const msg = u.searchParams.get('msg');
  renderKakao().then(() => kakaoSay(msg === 'ok' ? '톡캘린더를 연결했어요.' : (msg || '연결하지 못했어요.'), msg === 'ok' ? 'good' : 'bad'));
});
async function renderKakao() {
  const card = $('#kakao-card'), box = $('#kakao-body');
  let r; try { r = await api('/api/kakaocal'); } catch { card.hidden = true; return; }
  card.hidden = !r.available && !r.connected;
  if (card.hidden) return;
  if (!r.connected) {
    const consent = el('input', { type: 'checkbox', id: 'kakao-consent' });
    const go = el('button', { type: 'button', class: 'btn primary', onclick: async () => {
      if (!consent.checked) { kakaoSay('안내를 확인하고 체크해 주세요.', 'bad'); consent.focus(); return; }
      go.disabled = true;
      try { await kakaoGo(); }
      catch (e) { kakaoSay(e.message, 'bad'); }
      finally { go.disabled = false; }
    } }, '카카오로 연결하기');
    box.replaceChildren(
      el('label', { class: 'check' }, consent, el('span', {}, '때마침 일정의 제목과 시간이 카카오 톡캘린더에 저장되고, 그 뒤로는 카카오의 개인정보 처리방침을 따른다는 것을 확인했어요. 때마침은 톡캘린더의 다른 일정을 읽지 않아요.')),
      el('div', { class: 'row' }, go));
    return;
  }
  const line = r.lastError ? el('p', { class: 'small bad' }, r.lastError)
    : el('p', { class: 'small muted' }, `연결됨 · 일정 ${r.count}개를 넣어 두었어요${r.lastSyncAt ? ` · 마지막 확인 ${KO_DT(r.lastSyncAt)}` : ''}`);
  const sync = el('button', { type: 'button', class: 'btn sm', onclick: async () => {
    sync.disabled = true;
    try { const s = await api('/api/kakaocal/sync', {}); kakaoSay(s.lastError ?? '톡캘린더와 맞췄어요.', s.lastError ? 'bad' : 'good'); await renderKakao(); }
    catch (e) { kakaoSay(e.message, 'bad'); sync.disabled = false; }
  } }, '지금 맞추기');
  const reconnect = r.lastError ? el('button', { type: 'button', class: 'btn sm', onclick: async () => {
    try { await kakaoGo(); } catch (e) { kakaoSay(e.message, 'bad'); }
  } }, '다시 연결하기') : null;
  const keep = el('input', { type: 'checkbox', id: 'kakao-remove' });
  const off = el('button', { type: 'button', class: 'btn sm danger-ghost', onclick: async () => {
    if (off.dataset.confirm !== '1') { off.dataset.confirm = '1'; off.textContent = '한 번 더 누르면 연결을 끊어요'; return; }
    try { const d = await api('/api/kakaocal/disconnect', { removeEvents: keep.checked }); kakaoSay(d.warning ?? (keep.checked ? '연결을 끊고 톡캘린더의 때마침 캘린더를 지웠어요.' : '연결을 끊었어요. 이미 넣은 일정은 톡캘린더에 남아 있어요.'), d.warning ? 'bad' : ''); await renderKakao(); }
    catch (e) { kakaoSay(e.message, 'bad'); }
  } }, '연결 끊기');
  box.replaceChildren(line, el('div', { class: 'row' }, sync, reconnect),
    el('details', { class: 'cal-help' }, el('summary', {}, '연결 끊기'),
      el('label', { class: 'check' }, keep, el('span', {}, "톡캘린더의 '때마침' 캘린더와 그 안의 일정도 함께 지우기")),
      el('div', { class: 'row' }, off)));
}
/** 카카오 동의 화면에서 돌아왔을 때 */
function kakaoReturn() {
  const m = /^#kakaocal=(.*)$/.exec(location.hash);
  if (!m) return false;
  history.replaceState(null, '', '/');
  let msg = 'ok'; try { msg = decodeURIComponent(m[1]); } catch {}
  later(() => kakaoSay(msg === 'ok' ? '카카오 톡캘린더에 연결했어요. 때마침 일정을 넣었어요.' : msg, msg === 'ok' ? 'good' : 'bad'));
  return true;
}
// 내 캘린더로 내보내기(비밀 구독 주소)
function exportSay(text, cls = '') { const st = $('#export-status'); st.className = `status ${cls}`; st.textContent = text; }
async function renderExport() {
  const box = $('#export-body');
  let r; try { r = await api('/api/export'); } catch (e) { box.replaceChildren(el('p', { class: 'small bad' }, e.message)); return; }
  if (!r.url) {
    const consent = el('input', { type: 'checkbox', id: 'export-consent' });
    const make = el('button', { type: 'button', class: 'btn primary', onclick: async () => {
      if (!consent.checked) { exportSay('안내를 확인하고 체크해 주세요.', 'bad'); consent.focus(); return; }
      make.disabled = true;
      try { await api('/api/export', { consent: true }); exportSay('구독 주소를 만들었어요.', 'good'); await renderExport(); }
      catch (e) { exportSay(e.message, 'bad'); make.disabled = false; }
    } }, '구독 주소 만들기');
    box.replaceChildren(el('label', { class: 'check' }, consent, el('span', {}, '이 주소를 아는 사람은 로그인 없이 일정 제목과 시간을 볼 수 있다는 것을 확인했어요. 주소는 언제든 새로 만들거나 끌 수 있어요.')), el('div', { class: 'row' }, make));
    return;
  }
  const webcal = r.url.replace(/^https?:/, 'webcal:');
  const field = el('input', { type: 'text', readonly: 'readonly', value: r.url, 'aria-label': '구독 주소', class: 'export-url', onfocus: () => field.select() });
  const copy = el('button', { type: 'button', class: 'btn sm', onclick: async () => {
    try { await navigator.clipboard.writeText(r.url); exportSay('주소를 복사했어요.', 'good'); } catch { field.select(); exportSay('주소를 길게 눌러 복사해 주세요.'); }
  } }, '복사');
  const google = el('a', { class: 'btn sm', href: `https://www.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`, target: '_blank', rel: 'noopener noreferrer' }, '구글 캘린더에 추가');
  const apple = el('a', { class: 'btn sm', href: webcal }, '애플 캘린더에 추가');
  const reset = el('button', { type: 'button', class: 'btn sm', onclick: async () => {
    if (reset.dataset.confirm !== '1') { reset.dataset.confirm = '1'; reset.textContent = '한 번 더 누르면 예전 주소는 바로 막혀요'; return; }
    try { await api('/api/export/reset', {}); exportSay('새 주소를 만들었어요. 캘린더 앱에 새 주소로 다시 구독해 주세요.', 'good'); await renderExport(); } catch (e) { exportSay(e.message, 'bad'); }
  } }, '주소 새로 만들기');
  const off = el('button', { type: 'button', class: 'btn sm danger-ghost', onclick: async () => {
    if (off.dataset.confirm !== '1') { off.dataset.confirm = '1'; off.textContent = '한 번 더 누르면 구독이 멈춰요'; return; }
    try { await api('/api/export/delete', {}); exportSay('내보내기를 껐어요. 캘린더 앱에서도 구독을 지워 주세요.'); await renderExport(); } catch (e) { exportSay(e.message, 'bad'); }
  } }, '내보내기 끄기');
  box.replaceChildren(
    el('div', { class: 'row export-row' }, field, copy),
    el('div', { class: 'row' }, google, apple),
    el('details', { class: 'cal-help' }, el('summary', {}, '추가하는 법과 새로 고침'),
      el('dl', {},
        el('dt', {}, '구글 캘린더'), el('dd', {}, "컴퓨터에서 '구글 캘린더에 추가'를 누르거나, calendar.google.com > 다른 캘린더 추가 > URL로 추가에 주소를 붙여 넣으세요. 휴대폰 앱에서는 추가할 수 없어요. 구글은 구독 캘린더를 하루에 한 번쯤 다시 읽어서 바뀐 내용이 늦게 보일 수 있어요."),
        el('dt', {}, '애플 캘린더'), el('dd', {}, "아이폰에서 '애플 캘린더에 추가'를 누르거나, 캘린더 앱 > 캘린더 > 캘린더 추가 > 구독 캘린더 추가에 주소를 넣으세요."),
        el('dt', {}, '아웃룩'), el('dd', {}, 'outlook.com 캘린더 > 캘린더 추가 > 웹에서 구독에 주소를 넣으세요. 보통 몇 시간마다 새로 고쳐요.'),
        el('dt', {}, '무엇이 보이나요'), el('dd', {}, '때마침 앱이나 AI(MCP)로 직접 만든 일정만 제목과 시간으로 보여요. 다른 캘린더에서 가져온 일정은 두 번 보이지 않게 넣지 않아요. 조언은 때마침 앱에서 보세요.'))),
    el('div', { class: 'row' }, reset, off));
}
const VIA = { google: 'Google', kakao: '카카오', password: '운영자 비밀번호' };
function renderAccount() {
  $('#account-box').hidden = !state.login;
  if (!state.login) return;
  const a = state.account;
  $('#account-sum').textContent = a.name ?? '';
  $('#account-who').textContent = `${a.name ?? '이름 없음'} · ${VIA[a.provider] ?? a.provider}로 로그인`;
}
$('#delete-start').addEventListener('click', () => { $('#delete-confirm').hidden = false; $('#delete-start').hidden = true; $('#delete-go').focus(); });
$('#delete-cancel').addEventListener('click', () => { $('#delete-confirm').hidden = true; $('#delete-start').hidden = false; });
$('#delete-go').addEventListener('click', async () => {
  $('#delete-go').disabled = true;
  try { await api('/api/account/delete', { confirm: true }); NATIVE?.setToken(null); location.href = LOGIN_URL; }
  catch (e) { $('#account-status').textContent = e.message; $('#delete-go').disabled = false; }
});
// 내 사주: 생년월일 입력과 명식
let chart = null, editing = false;
async function renderSaju() {
  const has = !!state.profile;
  $('#profile-form').hidden = has && !editing;
  $('#chart-box').hidden = !has || editing;
  $('#pf-cancel').hidden = !has;
  if (!has || editing) { fillForm(); return; }
  if (!chart) { try { chart = await api('/api/chart'); } catch (e) { $('#chart-summary').textContent = e.message; return; } }
  const c = chart, dm = c.dayMaster, dp = c.depth;
  const p = state.profile;
  const l = p.calendar === 'lunar' && p.lunar;
  const birthText = l ? `음력 ${l.year}년 ${l.leap ? '윤' : ''}${l.month}월 ${l.day}일(양력 ${p.date})${p.time ? ` ${p.time}` : ' (시각 모름)'}` : `${p.date}${p.time ? ` ${p.time}` : ' (시각 모름)'}`;
  $('#chart-birth').textContent = `${dm.ko}${EL_KO[dm.element]}(${dm.hanja}${HANJA_EL[dm.element]}) 일간 · ${birthText} · 때마침 기준`;
  // 요약: 기운 세기 한 문장, 가장 두터운 기운, 없는 기운(지장간에도 없을 때만). 점수는 보여 주지 않아요.
  $('#chart-summary').textContent = dp.summary.headline;
  $('#chart-thick').textContent = dp.summary.thick;
  $('#chart-lack').hidden = !dp.summary.lack; $('#chart-lack').textContent = dp.summary.lack ?? '';
  const lv = ['weak', 'balanced', 'strong'].indexOf(dp.strength);
  [...$('#chart-meter').children].forEach((i, k) => i.classList.toggle('on', k === lv));
  $('#chart-meter').setAttribute('aria-label', `기운 세기: ${['약함', '고름', '강함'][lv]}`);
  $('#chart-color').textContent = `오늘의 색은 ${EL_PLAIN[dp.useful.element]} 기운에서 골라요. ${USEFUL_WHY[dp.useful.why === 'climate' ? (dp.useful.element === 'fire' ? 'winter' : 'summer') : dp.useful.why]}`;
  // 겉+속 막대: 가장 두터운 기운을 100으로
  const monthEl = c.pillars.find(x => x.key === 'month')?.branchElement;
  const top = Math.max(...Object.values(dp.weights).map(w => w.total), 0.01);
  $('#bars').replaceChildren(...['wood', 'fire', 'earth', 'metal', 'water'].map(e => {
    const w = dp.weights[e], n = c.elements[e];
    const outer = el('i', { class: 'b-out' }), inner = el('i', { class: 'b-in' });
    outer.style.width = `${(w.outer / top) * 100}%`; inner.style.width = `${(w.inner / top) * 100}%`;
    outer.style.background = inner.style.background = EL_HEX[e];
    const parts = [e === monthEl ? '태어난 달' : n ? `겉 ${n}` : null, w.inner >= 0.1 ? '속 조금' : null].filter(Boolean);
    const copy = parts.join(' · ') || '없음';
    return el('li', { 'aria-label': `${EL_KO[e]}: ${copy}` }, el('b', { class: `b-name e-${e}`, 'aria-hidden': 'true' }, EL_KO[e]), el('span', { class: 'b-track', 'aria-hidden': 'true' }, outer, inner), el('span', { class: 'b-copy', 'aria-hidden': 'true' }, copy));
  }));
  const LABEL = { hour: '시', day: '일', month: '월', year: '년' };
  $('#pillars-peek').replaceChildren(...c.pillars.map(x => el('span', {}, x.hanja)));
  $('#pillars').replaceChildren(...c.pillars.map(x => el('div', { class: 'pcol', role: 'row' },
    el('span', { class: 'plabel', role: 'columnheader' }, `${LABEL[x.key]}주`),
    el('span', { class: 'pgod', role: 'cell' }, x.stemGod),
    el('span', { class: `pchar e-${x.stemElement}`, role: 'cell', 'aria-label': `${x.ko[0]} ${EL_KO[x.stemElement]}` }, el('b', {}, x.hanja[0]), el('small', {}, `${x.ko[0]}${EL_KO[x.stemElement]}`)),
    el('span', { class: `pchar e-${x.branchElement}`, role: 'cell', 'aria-label': `${x.ko[1]} ${EL_KO[x.branchElement]}` }, el('b', {}, x.hanja[1]), el('small', {}, `${x.ko[1]}${EL_KO[x.branchElement]}`)),
    el('span', { class: 'pgod', role: 'cell' }, x.branchGod),
    el('span', { class: 'phidden muted', role: 'cell', title: '지장간' }, x.hidden.map(h => h.hanja).join(' ')),
    ...(c.relations?.stages[x.key] ? [el('span', { class: 'pstage', role: 'cell', title: `12운성 · ${c.relations.stages[x.key].plain}` }, c.relations.stages[x.key].stage)] : []))));
  renderRelations(c);
  renderReportHome();
  renderMonth();
  renderFortune();
  renderFlowCard();
  const d = c.daeun;
  $('#daeun-title').closest('details').hidden = !d;
  $('#daeun-note').textContent = d ? `${d.forward ? '순행' : '역행'}, ${d.start.date.slice(0, 7).replace('-', '년 ')}월부터 시작${d.approximate ? ' (시각을 몰라 정오 기준 근사)' : ''}` : '성별을 넣으면 대운을 볼 수 있어요.';
  if (d) {
    const year = Number(state.today.date.slice(0, 4));
    $('#daeun').replaceChildren(...d.list.map((x, i) => {
      const now = year >= x.startYear && (i === d.list.length - 1 || year < d.list[i + 1].startYear);
      return el('li', { class: now ? 'now' : '', ...(now ? { 'aria-current': 'true' } : {}) }, el('b', {}, x.hanja), el('span', {}, x.ko), el('small', {}, `${x.startYear}년~`), el('small', { class: 'muted' }, x.tenGod));
    }));
  }
}
// ───── 사주 리포트: 주제로 들어가서 이야기로 읽기. 뼈대는 서버 알고리즘, 유료는 AI가 이어 쓴 완성본(미리 만들어 둠) ─────
let reportHome = null, reportKey = null, reportPrepared = false;
async function renderReportHome() {
  try { reportHome = await api('/api/report'); } catch { reportHome = null; }
  $('#rp-home').hidden = !reportHome;
  if (!reportHome) return;
  const r = reportHome;
  $('#rp-hanja').textContent = r.hero.hanja;
  $('#rp-title').textContent = r.hero.title;
  $('#rp-chips').replaceChildren(...r.hero.keywords.map(k => el('span', {}, k)));
  $('#rp-now').hidden = !r.now; $('#rp-now-t').textContent = r.now?.line ?? '';
  $('#rp-topics').replaceChildren(...r.topics.map(t => el('button', { type: 'button', class: `rp-tile${t.mine ? ' mine' : ''}`, 'data-topic': t.key },
    el('b', {}, t.title), el('span', {}, t.preview), t.mine ? el('em', { class: 'mine' }, '내 관심') : !r.paid && ['work', 'money', 'people', 'rhythm', 'decade'].includes(t.key) ? el('em', {}, '앞부분 무료') : null)));
  renderMe(r);
  $('#rp-pillars').replaceChildren(...r.pillars.map(p => el('button', { type: 'button', class: `rp-pc${p.key === 'p-day' ? ' me' : ''}`, 'data-topic': p.key, ...(p.hanja ? {} : { disabled: '', title: '태어난 시각을 넣으면 볼 수 있어요' }) },
    el('small', {}, p.name), el('b', {}, p.hanja ?? '?'), el('small', {}, p.ko ?? '시각 모름'))));
  $('#rp-home-basis').textContent = r.basis;
  // 유료: 주제 이야기를 미리 만들어 두라고 한 번 알려요(기다리지 않아요).
  if (r.prepare && !reportPrepared) { reportPrepared = true; api('/api/report/prepare', {}).catch(() => { reportPrepared = false; }); }
}
/** '지금 나는': 하는 일·분야·관심사 고르기 */
let meOpts = null, meSel = { work: null, field: null, interests: [] };
const NO_FIELD = ['student', 'home', 'rest'];
function meSummary(r) {
  const o = meOpts, n = r.me;
  const tags = n && o ? [o.works.find(x => x.key === n.work)?.label, o.fields.find(x => x.key === n.field)?.label, n.interests?.length ? `관심 ${n.interests.map(k => o.interests.find(x => x.key === k)?.label).join(', ')}` : null].filter(Boolean) : [];
  return [`만 ${r.age}세`, ...(tags.length ? tags : ['하는 일과 관심사 고르기'])].join(' · ');
}
function paintMe() {
  const chip = (list, on, attr) => list.map(x => el('button', { type: 'button', [attr]: x.key, 'aria-pressed': String(on(x.key)) }, x.label));
  $('#rp-me-work').replaceChildren(...chip(meOpts.works, k => meSel.work === k, 'data-work'));
  $('#rp-me-field').replaceChildren(...chip(meOpts.fields, k => meSel.field === k, 'data-field'));
  $('#rp-me-int').replaceChildren(...chip(meOpts.interests, k => meSel.interests.includes(k), 'data-int'));
  $('#rp-me-fieldbox').hidden = !meSel.work || NO_FIELD.includes(meSel.work);
}
async function renderMe(r) {
  if (!meOpts) { try { const x = await api('/api/me/now'); meOpts = x.options; } catch { $('#rp-me').hidden = true; return; } }
  $('#rp-me').hidden = false;
  meSel = { work: r.me?.work ?? null, field: r.me?.field ?? null, interests: [...(r.me?.interests ?? [])] };
  $('#rp-me-t').textContent = meSummary(r);
  paintMe();
}
$('#rp-me').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.work) { meSel.work = meSel.work === b.dataset.work ? null : b.dataset.work; if (NO_FIELD.includes(meSel.work)) meSel.field = null; }
  else if (b.dataset.field) meSel.field = meSel.field === b.dataset.field ? null : b.dataset.field;
  else if (b.dataset.int) {
    const k = b.dataset.int, i = meSel.interests.indexOf(k);
    if (i >= 0) meSel.interests.splice(i, 1);
    else if (meSel.interests.length < (meOpts?.max ?? 3)) meSel.interests.push(k);
    else { $('#rp-me-st').textContent = `관심사는 ${meOpts?.max ?? 3}개까지 고를 수 있어요.`; return; }
  } else if (b.id === 'rp-me-save') {
    b.disabled = true; $('#rp-me-st').textContent = '';
    try { await api('/api/me/now', meSel); reportPrepared = false; $('#rp-me').open = false; await renderReportHome(); toast('지금 내 상황에 맞춰 풀이를 바꿨어요.'); }
    catch (err) { $('#rp-me-st').textContent = err.message; }
    b.disabled = false; return;
  } else return;
  $('#rp-me-st').textContent = '';
  paintMe();
});
const md2 = d => `${Number(d.slice(5, 7))}월`;
function fillReport(t) {
  stopWait();
  $('#rp-kick').textContent = t.title + (t.year ? ` · ${t.year}` : '');
  $('#rp-t').textContent = t.headline;
  $('#rp-open').textContent = t.opening ?? '';
  $('#rp-open').hidden = !t.opening;
  $('#rp-story').replaceChildren(...t.sections.flatMap(s => [el('h3', {}, s.h), el('p', {}, s.body)]),
    ...(t.locked && t.hiddenSections?.length ? [el('p', { class: 'rp-hid' }, `이어지는 이야기: ${t.hiddenSections.join(' · ')}`)] : []));
  const extra = [];
  if (t.months?.length) extra.push(el('div', { class: 'rp-ribbon', role: 'img', 'aria-label': '12달 흐름: 진한 칸은 미팅에 힘이 실리는 달, 붉은 칸은 일정이 바뀌기 쉬운 달' },
    ...t.months.map(m => el('span', { class: m.good ? 'good' : m.caution ? 'caution' : '', title: m.word }, md2(m.start)))));
  if (t.list?.length) {
    // 지난·지금·다음 10년만 먼저 보이고, 나머지는 '전체 흐름'에 접어 둬요. 칸마다 시작 나이를 붙여요.
    const cell = x => el('span', { class: x.now ? 'now' : '' }, el('b', {}, x.hanja), el('small', {}, x.age != null ? `${x.age}세~` : `${x.startYear}~`));
    const near = t.list.filter(x => x.near ?? true), rest = t.list.filter(x => x.near === false);
    extra.push(el('div', { class: 'rp-dlist' }, ...near.map(cell)));
    if (rest.length) extra.push(el('details', { class: 'rp-dmore' }, el('summary', {}, '전체 10년 흐름 보기'), el('div', { class: 'rp-dlist' }, ...t.list.slice(0, 10).map(cell))));
  }
  $('#rp-extra').replaceChildren(...extra);
  $('#rp-say').hidden = !t.machimi; $('#rp-say-t').textContent = t.machimi ?? '';
  $('#rp-do').hidden = !t.actions?.length;
  $('#rp-acts').replaceChildren(...(t.actions ?? []).map(a => el('li', {}, a)));
  $('#rp-care').hidden = !t.caution; $('#rp-care-t').textContent = t.caution ?? '';
  $('#rp-lock').hidden = !t.locked;
  $('#rp-lock-t').textContent = t.locked ? '유료 플랜에서는 이 주제의 긴 이야기 전체와 이럴 땐 이렇게, 마침이 한마디를 볼 수 있어요.' : '';
  $('#rp-facts').replaceChildren(...(t.facts ?? []).map(f => el('li', {}, f)));
  $('#rp-terms').replaceChildren(...(t.terms ?? []).flatMap(x => [el('dt', {}, x.word), el('dd', {}, x.mean)]));
  $('#rp-basis').textContent = t.basis ?? '';
  $('#rp-ask').hidden = !!t.locked;
}
/** 이야기를 기다리는 동안: 마침이가 통통 뛰며 재미있는 문구를 바꿔 보여 줘요. */
const WAIT_FIRST = {
  self: '마침이가 당신이라는 사람을 그려 보는 중이에요',
  year: '마침이가 올해 달력을 한 장씩 넘겨 보는 중이에요',
  work: '마침이가 일터의 당신을 따라가 보는 중이에요',
  money: '마침이가 돈이 들어오고 나가는 길을 살피는 중이에요',
  people: '마침이가 당신 곁의 인연을 세어 보는 중이에요',
  month: '마침이가 이번 달 장면을 고르는 중이에요',
  rhythm: '마침이가 하루 리듬을 재 보는 중이에요',
  decade: '마침이가 10년 길을 멀리서 내려다보는 중이에요',
  'p-year': '마침이가 뿌리 기둥을 들여다보는 중이에요',
  'p-month': '마침이가 일터의 나 기둥을 들여다보는 중이에요',
  'p-day': '마침이가 나 자신 기둥을 들여다보는 중이에요',
  'p-hour': '마침이가 나중의 나 기둥을 들여다보는 중이에요',
};
const WAIT_LINES = [
  '네 기둥을 하나씩 세우고 있어요',
  '다섯 기운을 저울에 올려 보는 중이에요',
  '하늘 글자와 땅 글자를 맞춰 보고 있어요',
  '숨은 기운까지 살금살금 꺼내는 중이에요',
  '당신만의 장면을 골라 이야기로 엮고 있어요',
  '재미있는 대목에 밑줄을 긋고 있어요',
  '마지막 한마디를 고르는 중이에요. 거의 다 됐어요',
];
const WAIT_PETS = ['thinking', 'surprised', 'wink', 'happy'];
const WAIT_TIES = ['wood', 'fire', 'earth', 'metal', 'water'];
let waitTimer = 0;
function stopWait() { clearInterval(waitTimer); waitTimer = 0; $('#rp-wait').hidden = true; }
function waitReport(key) {
  const tile = reportHome?.topics.find(x => x.key === key) ?? reportHome?.pillars.find(x => x.key === key);
  $('#rp-kick').textContent = tile?.title ?? tile?.name ?? '';
  $('#rp-t').textContent = '';
  for (const id of ['#rp-open', '#rp-say', '#rp-do', '#rp-care', '#rp-lock']) $(id).hidden = true;
  $('#rp-story').replaceChildren(); $('#rp-extra').replaceChildren();
  $('#rp-ask').hidden = true;
  const lines = [WAIT_FIRST[key] ?? '마침이가 사주를 펼치는 중이에요', ...WAIT_LINES];
  const line = $('#rw-line'), pet = $('#rw-pet');
  let i = 0;
  const show = () => {
    line.classList.add('swap'); pet.classList.add('swap');
    setTimeout(() => {
      line.textContent = lines[Math.min(i, lines.length - 1)];
      pet.src = `/assets/moods/machimi-${WAIT_PETS[i % WAIT_PETS.length]}-${WAIT_TIES[i % WAIT_TIES.length]}.webp`;
      line.classList.remove('swap'); pet.classList.remove('swap');
      i++;
    }, i ? 220 : 0);
  };
  clearInterval(waitTimer);
  show();
  waitTimer = setInterval(show, 2600);
  $('#rp-wait').hidden = false;
}
async function openReport(key) {
  reportKey = key;
  const d = $('#report');
  waitReport(key);
  if (!d.open) { d.showModal(); d.scrollTop = 0; history.pushState({ view: current, sheet: true }, '', location.href); }
  let t;
  try { t = await api(`/api/report/topic?key=${encodeURIComponent(key)}`); } catch (e) { if (reportKey === key) { stopWait(); toast(e.message); } return; }
  if (reportKey !== key || !d.open) return;
  fillReport(t);
  d.scrollTop = 0;
}
$('#rp-home').addEventListener('click', e => {
  const b = e.target.closest('[data-topic]');
  if (b && !b.disabled) openReport(b.dataset.topic);
  else if (e.target.closest('#rp-now') && reportHome?.now) openReport(reportHome.now.topic);
});
$('#rp-close').addEventListener('click', () => closeSheet($('#report')));
$('#report').addEventListener('close', stopWait);
$('#rp-lock').addEventListener('click', e => { if (e.target.closest('[data-card]')) $('#report').close(); });
$('#rp-ask').addEventListener('click', () => {
  const title = $('#rp-kick').textContent.split(' · ')[0];
  closeSheet($('#report'));
  go('chat');
  setTimeout(() => { $('#input').value = `내 사주 '${title}' 이야기에서 더 궁금한 게 있어요. `; $('#input').focus(); }, 260);
});
// 흐름 네 겹(GET /api/flow): 오늘 탭 "왜 그런가요"와 내 명식 "지금 나는 어디쯤"이 같은 답을 써요. 날짜가 바뀌면 다시 받아요.
let flowCache = null;
async function loadFlow() {
  if (!state.profile) return null;
  if (flowCache?.date === state.today.date) return flowCache;
  try { flowCache = await api('/api/flow'); } catch { flowCache = null; }
  return flowCache;
}
const chungTag = rel => rel === 'chung' ? el('em', { class: 'fl-tag' }, '내 일지와 충') : rel === 'hap' ? el('em', { class: 'fl-tag hap' }, '내 일지와 합') : null;
const layerMeta = (l, d) => {
  const md = x => `${Number(x.slice(5, 7))}/${Number(x.slice(8))}`;
  if (l.key === 'decade') return `${l.from}~${l.to ?? ''} ${l.pillar} 대운 · ${l.god}`;
  if (l.key === 'year') return `${l.sajuYear} ${l.pillar}년 · ${l.god}`;
  if (l.key === 'month') return `${md(l.from)}부터 ${l.pillar}월 · ${l.god}`;
  return `${l.pillar}일 · ${l.god}`;
};
// 4단계: 기둥 사이 관계와 길신 네 가지(흉살은 쓰지 않아요)
const POS_KO = { year: '연', month: '월', day: '일', hour: '시' };
function renderRelations(c) {
  const r = c.relations, card = $('#rel-card');
  card.hidden = !r;
  if (!r) return;
  $('#gilsin').hidden = !r.gilsin.length;
  $('#gilsin').replaceChildren(...r.gilsin.map(g => el('li', { class: 'gs' },
    el('b', {}, g.name, el('small', {}, ` ${g.hanja} · ${g.where.map(k => POS_KO[k]).join('·')}`)), el('span', {}, g.line))));
  $('#rel-list').replaceChildren(...(r.relations.length ? r.relations.map(x => el('li', { class: `rl t-${x.tone}` },
    el('span', { class: 'rl-h', 'aria-hidden': 'true' }, x.hanja), el('span', { class: 'rl-m' }, el('b', {}, x.name), el('span', {}, x.line))))
    : [el('li', { class: 'muted small' }, '기둥끼리 크게 묶이거나 부딪히는 곳이 없어요. 기운이 각자 자리를 지키는 편이에요.')]));
  $('#rel-note').textContent = `공망 ${r.empty.map(e => e.hanja).join('')} · 좋은 표시는 네 가지만 보고, 겁주는 신살은 쓰지 않아요(때마침 기준).${c.hourKnown ? '' : ' 태어난 시각을 넣으면 시주까지 봐요.'}`;
}
async function renderWhy() {
  const card = $('#why-card');
  const f = await loadFlow();
  card.hidden = !f;
  if (!f) return;
  $('#why-so').textContent = f.so;
  $('#why-layers').replaceChildren(...f.layers.map(l => el('li', { class: 'wl' },
    el('span', { class: 'wl-k' }, l.label),
    el('span', { class: 'wl-m' }, el('b', {}, l.word), el('small', {}, layerMeta(l), chungTag(l.relation))),
    el('span', { class: 'wl-h', 'aria-hidden': 'true' }, l.hanja))));
  $('#why-fit').hidden = !f.fit; $('#why-fit').textContent = f.fit?.line ?? '';
  const marks = f.marks ?? [];
  $('#why-marks').hidden = !marks.length;
  $('#why-marks').replaceChildren(...marks.map(m => el('li', { class: `wm m-${m.key}` }, m.line)));
}
$('#why-toggle').addEventListener('click', () => {
  const open = $('#why-toggle').getAttribute('aria-expanded') !== 'true';
  $('#why-toggle').setAttribute('aria-expanded', String(open));
  $('#why-body').hidden = !open; $('#why-more').textContent = open ? '접기' : '펼치기';
  if (open) mascot.react(flowCache?.aligned ? 'flowAligned' : 'flowCrossed');
});
$('#why-chart').addEventListener('click', () => { go('saju'); fxTab('chart'); });
async function renderFlowCard() {
  const f = await loadFlow(), card = $('#flow-card');
  card.hidden = !f;
  if (!f) return;
  const dec = f.layers.find(l => l.key === 'decade');
  $('#flow-decade').hidden = !dec; $('#fl-gender').hidden = !!dec;
  if (dec && chart?.daeun) {
    const list = chart.daeun.list, i = list.findIndex(x => x.startYear === dec.from);
    const win = list.slice(Math.max(0, i - 2), Math.max(0, i - 2) + 5);
    $('#fl-years').replaceChildren(...win.map(x => el('span', { class: x.startYear === dec.from ? 'now' : '', ...(x.startYear === dec.from ? { 'aria-current': 'true' } : {}) }, x.ko, x.startYear === dec.from ? el('small', {}, '지금') : null)));
    $('#fl-word').textContent = `${dec.word}${dec.to ? ` · ${dec.to}년까지` : ''}`;
    $('#fl-note').hidden = !dec.note; $('#fl-note').textContent = dec.note ?? '';
  }
  $('#fl-rail').replaceChildren(...f.layers.filter(l => l.key !== 'decade').map(l => el('li', {},
    el('span', { class: 'fl-k' }, `${l.label} · ${l.pillar}`), el('b', {}, l.word),
    el('small', {}, layerMeta(l), chungTag(l.relation)), l.note ? el('small', {}, l.note) : null)));
  $('#fl-so').textContent = f.so;
}
// 생년월일 칸에 양력/음력 고르기를 붙입니다. 음력은 서버가 한국천문연구원 기준 표로 양력으로 바꿔요.
const lunarCache = new Map();
const lunarInfo = async year => { if (!lunarCache.has(year)) lunarCache.set(year, api(`/api/lunar?year=${year}`)); return lunarCache.get(year); };
function birthField(input, name) {
  const seg = el('div', { class: 'cal-seg', role: 'radiogroup', 'aria-label': '양력 음력' });
  const opt = (v, t) => el('label', { class: 'seg-opt' }, el('input', { type: 'radio', name: `${name}-cal`, value: v, ...(v === 'solar' ? { checked: '' } : {}) }), ` ${t}`);
  seg.append(opt('solar', '양력'), opt('lunar', '음력'));
  const year = el('input', { type: 'number', inputmode: 'numeric', min: '1900', max: String(new Date().getFullYear()), placeholder: '년', 'aria-label': '음력 연도', class: 'lf-year' });
  const month = el('select', { 'aria-label': '음력 달', class: 'lf-month' }), day = el('select', { 'aria-label': '음력 날', class: 'lf-day' });
  const hint = el('p', { class: 'small muted lf-hint', role: 'status' });
  const box = el('div', { class: 'lunar-box', hidden: '' }, el('div', { class: 'lf-row' }, year, month, day), hint);
  input.before(seg); input.after(box);
  let info = null;
  const isLunar = () => seg.querySelector('input:checked').value === 'lunar';
  const pick = () => { const [m, l] = (month.value || '').split(':'); return { year: Number(year.value), month: Number(m), leap: l === 'L', day: Number(day.value) }; };
  const fillDays = () => {
    const p = pick(), m = info?.months.find(x => x.month === p.month && x.leap === p.leap);
    const keep = day.value; day.replaceChildren(el('option', { value: '' }, '일'));
    for (let d = 1; d <= (m?.length ?? 30); d++) day.append(el('option', { value: String(d) }, `${d}일`));
    if (keep && Number(keep) <= (m?.length ?? 30)) day.value = keep;
  };
  const preview = async () => {
    const p = pick();
    if (!info || !p.month || !p.day) { hint.textContent = info?.months.some(x => x.leap) ? `${p.year}년에는 윤${info.months.find(x => x.leap).month}월이 있어요.` : ''; return; }
    try { const r = await api(`/api/lunar?year=${p.year}&month=${p.month}&day=${p.day}&leap=${p.leap ? 1 : 0}`); const [y, mm, dd] = r.solar.split('-').map(Number); hint.textContent = `양력 ${y}년 ${mm}월 ${dd}일이에요.`; }
    catch (e) { hint.textContent = e.message; }
  };
  const loadYear = async () => {
    const y = Number(year.value); info = null;
    const keep = month.value; month.replaceChildren(el('option', { value: '' }, '월'));
    if (!(y >= 1900 && y <= 2050)) { hint.textContent = year.value.length === 4 ? '1900~2050년만 넣을 수 있어요.' : ''; fillDays(); return; }
    try { info = await lunarInfo(y); } catch (e) { hint.textContent = e.message; return; }
    for (const m of info.months) month.append(el('option', { value: `${m.month}:${m.leap ? 'L' : 'N'}` }, `${m.leap ? '윤' : ''}${m.month}월`));
    if ([...month.options].some(o => o.value === keep)) month.value = keep;
    fillDays(); preview();
  };
  seg.addEventListener('change', () => { const l = isLunar(); box.hidden = !l; input.hidden = l; input.required = !l && !input.dataset.optional; });
  year.addEventListener('input', loadYear); month.addEventListener('change', () => { fillDays(); preview(); }); day.addEventListener('change', preview);
  fillDays();
  return {
    /** API에 보낼 값. 비어 있으면 null */
    value() {
      if (!isLunar()) return input.value ? { date: input.value } : null;
      const p = pick(); return p.year && p.month && p.day ? { calendar: 'lunar', lunar: p } : null;
    },
    focus() { (isLunar() ? (year.value ? (month.value ? day : month) : year) : input).focus(); },
    async set(profile) {
      const l = profile?.calendar === 'lunar' && profile.lunar;
      seg.querySelector(`input[value=${l ? 'lunar' : 'solar'}]`).checked = true; seg.dispatchEvent(new Event('change'));
      if (l) { year.value = String(l.year); await loadYear(); month.value = `${l.month}:${l.leap ? 'L' : 'N'}`; fillDays(); day.value = String(l.day); preview(); }
    },
    reset() { this.set(null); year.value = ''; loadYear(); hint.textContent = ''; }
  };
}
const pfBirth = birthField($('#pf-date'), 'pf'), ppBirth = birthField($('#pp-date'), 'pp');
const cpBirth = birthField($('#compat-date'), 'cp');
function fillForm() {
  const p = state.profile, f = $('#profile-form');
  $('#profile-form-title').textContent = p ? '내 정보 고치기' : '생년월일 넣기';
  $('#pf-date').max = state.today.date;
  if (p) { $('#pf-date').value = p.date; $('#pf-time').value = p.time ?? ''; f.timeKnown.value = p.time ? 'yes' : 'no'; f.gender.value = p.gender ?? ''; $('#pf-consent').checked = true; pfBirth.set(p); }
  $('#pf-time').hidden = f.timeKnown.value === 'no';
}
$('#profile-form').addEventListener('change', e => { if (e.target.name === 'timeKnown') $('#pf-time').hidden = e.target.value === 'no'; });
$('#profile-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, st = $('#pf-status');
  st.className = 'status';
  const birthVal = pfBirth.value();
  if (!birthVal) { st.textContent = '생년월일을 넣어 주세요.'; st.className = 'status bad'; pfBirth.focus(); return; }
  if (f.timeKnown.value === 'yes' && !$('#pf-time').value) { st.textContent = '태어난 시각을 넣거나 "몰라요"를 골라 주세요.'; st.className = 'status bad'; $('#pf-time').focus(); return; }
  if (!$('#pf-consent').checked) { st.textContent = '동의에 체크해 주세요.'; st.className = 'status bad'; $('#pf-consent').focus(); return; }
  try {
    state = await api('/api/profile', { ...birthVal, time: f.timeKnown.value === 'yes' ? $('#pf-time').value : null, gender: f.gender.value || null, consent: true });
    chart = null; flowCache = null; editing = false; st.textContent = '';
    renderToday(); mascot.react('profileSaved'); await renderSaju();
  } catch (err) { st.textContent = err.message; st.className = 'status bad'; }
});
$('#profile-edit').addEventListener('click', () => { editing = true; renderSaju(); $('#pf-date').focus(); });
$('#pf-cancel').addEventListener('click', () => { editing = false; renderSaju(); });
$('#compat-form').addEventListener('submit', async e => {
  e.preventDefault();
  const out = $('#compat-line');
  const v = cpBirth.value(); if (!v) { out.textContent = '상대 생년월일을 넣어 주세요.'; cpBirth.focus(); return; }
  try { const r = await api('/api/compat', v); out.replaceChildren(el('span', {}, r.line), el('small', { class: 'muted' }, r.note)); }
  catch (err) { out.textContent = err.message; }
});

$('#mcp-copy').addEventListener('click', () => copy(state.mcp.url, $('#mcp-status'), '주소를 복사했어요.'));
// 스토리 한 문장은 조금 늦게 와요. 처음 열 때는 최대 0.8초 기다렸다가 한 번에 보여 줘서 화면이 밀리지 않게 해요.
async function refresh() { state = await api('/api/state'); calCache.clear(); renderToday(); renderWhy(); renderMcp(); renderBriefing(); const sp = renderStory(); if (current === 'cal') renderCal(false); return Promise.race([sp, new Promise(r => setTimeout(r, 800))]); }
const reveal = () => document.body.classList.remove('booting');

// 타로
// 나전 타로 그림: 작은 그림 /assets/tarot/<id>.webp(300px), 큰 그림 /assets/tarot/lg/<id>.webp(840px),
// 3D는 공통 카드 모델 /assets/tarot/card.glb에 큰 그림을 끼워 씀. 오늘 탭은 뒷면 세 장 중 하나를 고르면 뽑기 화면에서 3D로 뽑혀요.
// 앱(안드로이드)에는 큰 그림(lg, 79장 약 27MB)을 넣지 않고 서버에서 받아요(뽑은 카드만, 한 번에 1~3장). vercel.json이 CORS를 열어 3D 텍스처로도 씀.
const tarotSrc = (id, lg) => `${lg && NATIVE ? NATIVE.base : ''}/assets/tarot/${lg ? 'lg/' : ''}${encodeURIComponent(id)}.webp`;
const tarotArt = (c, kicker) => el('button', { type: 'button', class: `tarot-art press${c.reversed ? ' rev' : ''}`, 'aria-label': `${c.ko} 카드 크게 보기`, onclick: () => openTarotView(c, { kicker }) },
  el('img', { src: tarotSrc(c.id), alt: '', width: '300', height: '514', loading: 'lazy', decoding: 'async' }));
const tarotFace = c => el('div', { class: `tarot-card face${c.reversed ? ' rev' : ''}` },
  tarotArt(c, '오늘의 타로'),
  el('div', { class: 'tarot-text' },
    el('b', { class: 'tarot-name' }, c.ko),
    el('span', { class: 'tarot-kw' }, `${c.reversed ? '뒤집힌 카드 · ' : ''}${c.keyword}`),
    el('p', { class: 'tarot-line' }, c.line)));
// 미팅 전 세 장: 한 줄에 세 장, 그림 아래 자리·이름·키워드만. 누르면 뜻 전체를 크게
const tarotMini = (c, i) => el('div', { class: `tarot-mini${c.reversed ? ' rev' : ''}`, style: `--i:${i}` },
  tarotArt(c, `미팅 전 타로 · ${c.position}`),
  el('span', { class: 'tarot-pos' }, c.position), el('b', { class: 'tarot-name' }, c.ko),
  el('span', { class: 'tarot-kw' }, `${c.reversed ? '뒤집힘 · ' : ''}${c.keyword}`));

const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, ms));
let tarotStage = null, tarotRun = 0;
/** 카드 크게 보기. draw면 뽑기 연출(떠오름, 빛, 금가루, 뒤집기), 아니면 바로 뒤집어 보여 줘요. 다 보이면 끝나요 */
async function openTarotView(c, { draw = false, kicker = '타로 카드' } = {}) {
  const d = $('#tarot-view'), box = $('#tv-stage'), card = $('#tv-card'), run = ++tarotRun;
  $('#tv-kicker').textContent = kicker;
  $('#tv-pos').hidden = !c.position; $('#tv-pos').textContent = c.position ?? '';
  $('#tv-title').textContent = c.ko; $('#tv-en').textContent = c.en;
  $('#tv-kw').textContent = `${c.reversed ? '뒤집힌 카드 · ' : ''}${c.keyword}`; $('#tv-kw').classList.toggle('rev', !!c.reversed);
  $('#tv-line').textContent = c.line;
  $('#tv-img').src = tarotSrc(c.id, true); $('#tv-img').alt = `${c.ko} 카드`;
  card.querySelector('.tv-back').src = tarotSrc('back', true);
  card.classList.toggle('rev', !!c.reversed);
  box.querySelector('canvas')?.remove(); tarotStage?.dispose(); tarotStage = null; delete box.dataset.lost;
  d.classList.remove('shown', 'burst', 'is3d', 'flipped', 'rising'); d.classList.toggle('drawing', draw);
  card.hidden = false;
  if (!d.open) d.showModal();
  const reduced = reduceMotion();
  const reveal = () => { if (run === tarotRun) d.classList.add('shown'); };
  // 2D 연출(3D를 못 쓰거나 실패했을 때): CSS로 떠오르고 빛나며 뒤집기
  const css2d = async () => {
    if (run !== tarotRun) return;
    card.hidden = false; d.classList.remove('is3d');
    if (reduced) { d.classList.add('flipped'); return reveal(); }
    if (draw) { d.classList.add('rising'); await wait(650); if (run !== tarotRun) return; d.classList.add('burst'); }
    d.classList.add('flipped'); await wait(draw ? 900 : 500); reveal();
  };
  if (!can3D()) return css2d();
  try {
    const mod = await import('/vendor/tarot-3d.js');
    if (!d.open || run !== tarotRun) return;
    const stage = mod.showCard(box, { model: '/assets/tarot/card.glb', front: tarotSrc(c.id, true), back: tarotSrc('back', true) }, { reversed: !!c.reversed, reducedMotion: reduced, mode: draw ? 'draw' : 'view' });
    tarotStage = stage;
    if (!(await stage.ready) || tarotStage !== stage) return;
    card.hidden = true; d.classList.add('is3d'); // 3D가 뜨면 그림은 숨김
    if (draw && !reduced) setTimeout(() => { if (run === tarotRun) d.classList.add('burst'); }, 1150);
    await stage.done; reveal();
  } catch { tarotStage?.dispose(); tarotStage = null; return css2d(); }
}
$('#tarot-view').addEventListener('close', () => { tarotRun++; tarotStage?.dispose(); tarotStage = null; });
$('#tv-close').addEventListener('click', () => $('#tarot-view').close());

// 오늘의 타로: 뽑은 날은 기억해 두었다가 다시 열면 앞면을 바로 보여 줘요(카드는 날짜·사람으로 고정이라 같음)
const TAROT_DAY = 'ttemachim:tarot-day';
let tarotShownFor = null;
const tarotBacks = () => [...document.querySelectorAll('#tarot-pick .tarot-back')];
function showTarotFace(t) {
  $('#tarot-pick').hidden = true; $('#tarot-hint').hidden = true;
  $('#tarot-face').replaceChildren(tarotFace(t.card)); $('#tarot-face').hidden = false;
  $('#tarot-note').textContent = t.note; $('#tarot-note').hidden = false;
}
function resetTarotPick() {
  $('#tarot-pick').hidden = false; $('#tarot-hint').hidden = false; $('#tarot-face').hidden = true; $('#tarot-note').hidden = true;
  tarotBacks().forEach(b => { b.classList.remove('picked', 'away'); b.disabled = false; });
}
async function restoreTarot(date) {
  if (tarotShownFor === date) return;
  let drawn = null; try { drawn = localStorage.getItem(TAROT_DAY); } catch {}
  if (drawn !== date) { if (tarotShownFor) resetTarotPick(); tarotShownFor = null; return; }
  tarotShownFor = date;
  try { showTarotFace(await api('/api/tarot/today')); } catch { tarotShownFor = null; }
}
tarotBacks().forEach(btn => btn.addEventListener('click', async () => {
  tarotBacks().forEach(b => { b.disabled = true; b.classList.toggle('picked', b === btn); b.classList.toggle('away', b !== btn); });
  let t; try { t = await api('/api/tarot/today'); } catch (e) { resetTarotPick(); $('#tarot-note').hidden = false; $('#tarot-note').textContent = e.message; return; }
  mascot.react('tarotFlip');
  await wait(reduceMotion() ? 0 : 260);
  const shown = openTarotView(t.card, { draw: true, kicker: '오늘의 타로' });
  try { localStorage.setItem(TAROT_DAY, t.date); } catch {}
  tarotShownFor = t.date; showTarotFace(t);
  await shown; mascot.react(t.card.reversed ? 'tarotReversed' : 'tarotUp');
}));
$('#mt-tarot-btn').addEventListener('click', async () => {
  let t; try { t = await api(`/api/events/${encodeURIComponent(openId)}/tarot`); } catch (e) { alertBubble(e.message); return; }
  $('#mt-tarot').replaceChildren(el('div', { class: 'tarot-row' }, ...t.cards.map(tarotMini)), el('p', { class: 'muted small' }, `카드를 누르면 뜻을 크게 볼 수 있어요. ${t.note}`));
  $('#mt-tarot').hidden = false; $('#mt-tarot-btn').hidden = true;
});

// 이번 달 흐름
let moYm = null;
const ymAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
async function renderMonth() {
  const base = state.today.date.slice(0, 7); moYm ??= base;
  let f; try { f = await api(`/api/month?ym=${moYm}`); } catch { $('#month-card').hidden = true; return; }
  if (f.ym !== moYm) return;
  $('#month-card').hidden = false;
  const [y, m] = f.ym.split('-').map(Number);
  $('#mo-title').textContent = f.ym === base ? `이번 달 흐름 · ${m}월` : `${y}년 ${m}월 흐름`;
  $('#mo-prev').disabled = f.ym <= ymAdd(base, -1); $('#mo-next').disabled = f.ym >= ymAdd(base, 3);
  const dm = d => `${Number(d.slice(8))}일`;
  $('#mo-terms').replaceChildren(el('small', {}, `${y}년 ${m}월의 흐름`), ...f.terms.map((t, i) => el('p', { class: `mo-term${i ? ' later' : ''}` }, el('b', {}, t.changes ? `${dm(t.from)}부터는 ${t.word}의 달` : `${t.word}의 달`), el('span', {}, t.line))));
  const wd = d => WD[dowOf(d)];
  const chips = (box, days, onTap) => box.replaceChildren(...(days.length ? days.map(d => { const b = el('button', { type: 'button', class: `chip${d < f.today ? ' past' : ''}`, 'aria-label': `${m}월 ${dm(d)} ${wd(d)}요일` }, `${dm(d)}(${wd(d)})`); b.addEventListener('click', () => onTap(d)); return b; }) : [el('p', { class: 'muted small' }, '이 달에는 없어요.')]));
  const toCal = d => { cal.sel = d; go('cal'); };
  chips($('#mo-good'), f.good, toCal); chips($('#mo-caution'), f.caution, toCal);
  $('#mo-watch-box').hidden = !f.watch.length;
  $('#mo-watch').replaceChildren(...f.watch.map(e => { const b = el('button', { type: 'button', class: 'ev-btn' }, el('span', { class: 'ev-time' }, `${dm(e.date)}`, el('small', {}, `${wd(e.date)}요일`)), el('span', { class: 'ev-main' }, el('span', { class: 'ev-title' }, e.title)), el('span', { class: 'ev-end' }, '›')); b.addEventListener('click', () => openMeeting(e.id)); return el('li', {}, b); }));
  $('#mo-open-box').hidden = !f.open.length;
  if (f.open.length) chips($('#mo-open'), f.open, d => openNewEvent(d));
  // 요약 두 칸과 한 달 달력: 참고 날짜(색 동그라미)와 실제 내 일정(점)을 나눠 보여요.
  const short = days => days.length ? days.slice(0, 3).map(d => `${dm(d)} ${wd(d)}`).join(' · ') + (days.length > 3 ? ` 외 ${days.length - 3}일` : '') : '없어요';
  $('#mo-good-t').textContent = short(f.good); $('#mo-caution-t').textContent = short(f.caution);
  for (const b of ['#mo-good-box', '#mo-caution-box']) $(b).hidden = true;
  const good = new Set(f.good), caution = new Set(f.caution), evDays = new Set([...state.events.map(e => dateOf(e.start)), ...f.watch.map(e => e.date)]);
  const first = `${f.ym}-01`, n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(dowOf(first)).fill(null), ...Array.from({ length: n }, (_, i) => `${f.ym}-${String(i + 1).padStart(2, '0')}`)];
  $('#mo-grid').replaceChildren(...cells.map(d => {
    if (!d) return el('span', { class: 'mo-d empty' });
    const tag = good.has(d) ? 'good' : caution.has(d) ? 'caution' : '';
    const label = `${m}월 ${dm(d)} ${wd(d)}요일${d === f.today ? ', 오늘' : ''}${tag ? `, ${MARK_KO[tag]}` : ''}${evDays.has(d) ? ', 일정 있음' : ''}`;
    return el('button', { type: 'button', class: `mo-d${tag ? ` ${tag}` : ''}${d === f.today ? ' today' : ''}${d < f.today ? ' past' : ''}${dowOf(d) === 0 ? ' sun' : ''}`, 'aria-label': label, onclick: () => toCal(d) },
      el('span', {}, String(Number(d.slice(8)))), evDays.has(d) ? el('i', { 'aria-hidden': 'true' }) : null);
  }));
}
$('#mo-prev').addEventListener('click', () => { moYm = ymAdd(moYm, -1); renderMonth(); });
$('#mo-next').addEventListener('click', () => { moYm = ymAdd(moYm, 1); renderMonth(); });

// 날씨 지역(설정). 인증키가 없는 서버에서는 카드가 보이지 않아요.
function weatherSay(text, cls = '') { const st = $('#weather-status'); st.className = `status ${cls}`; st.textContent = text; }
// 기상청 격자(5km) 변환. 서버의 src/content/weather.js toGrid와 같은 식이에요. 정확한 좌표는 기기 밖으로 나가지 않아요.
function toGrid(lat, lon) {
  const RE = 6371.00877 / 5, D = Math.PI / 180, s1 = 30 * D, s2 = 60 * D;
  const sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(Math.tan(Math.PI / 4 + s2 / 2) / Math.tan(Math.PI / 4 + s1 / 2));
  const sf = Math.tan(Math.PI / 4 + s1 / 2) ** sn * Math.cos(s1) / sn;
  const ro = RE * sf / Math.tan(Math.PI / 4 + 38 * D / 2) ** sn, ra = RE * sf / Math.tan(Math.PI / 4 + lat * D / 2) ** sn;
  const th = (lon - 126) * D * sn;
  return { nx: Math.floor(ra * Math.sin(th) + 43 + 0.5), ny: Math.floor(ro - ra * Math.cos(th) + 136 + 0.5) };
}
function paintWeather(w) {
  $('#weather-card').hidden = !w?.enabled;
  if (!w?.enabled) return;
  $('#weather-sum').textContent = w.region?.label ?? '정하지 않음'; $('#weather-sum').classList.toggle('on', !!w.region);
  $('#weather-region').replaceChildren(el('option', { value: '' }, w.region && !w.region.id ? '내 위치' : '고르기'), ...w.regions.map(r => { const o = el('option', { value: r.id }, r.label); if (w.region?.id === r.id) o.selected = true; return o; }));
  $('#weather-off').hidden = !w.region;
}
async function renderWeather() { try { paintWeather(await api('/api/weather')); } catch { $('#weather-card').hidden = true; } }
async function saveWeather(body, done) {
  try { paintWeather(await api(body ? '/api/weather' : '/api/weather/clear', body ?? {})); weatherSay(done, 'good'); renderBriefing(); }
  catch (e) { weatherSay(e.message, 'bad'); }
}
$('#weather-region').addEventListener('change', e => { if (e.target.value) saveWeather({ region: e.target.value }, '날씨 지역을 정했어요.'); });
$('#weather-off').addEventListener('click', () => saveWeather(null, '날씨를 껐어요.'));
$('#weather-here').addEventListener('click', () => {
  if (!navigator.geolocation) { weatherSay('이 브라우저에서는 위치를 쓸 수 없어요. 지역을 골라 주세요.', 'bad'); return; }
  weatherSay('위치를 확인하는 중이에요…');
  navigator.geolocation.getCurrentPosition(
    p => saveWeather(toGrid(p.coords.latitude, p.coords.longitude), '현재 위치로 맞췄어요.'),
    () => weatherSay('위치를 받지 못했어요. 지역을 골라 주세요.', 'bad'),
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 3600e3 });
});
$('#brief-weather-go').addEventListener('click', () => goCard('weather-card'));

// 신년운세
async function renderFortune() {
  let f; try { f = await api('/api/fortune'); } catch { $('#fortune-card').hidden = true; return; }
  $('#fortune-card').hidden = false;
  $('#fy-eyebrow').textContent = `${f.year} ${f.pillar}(${f.hanja})년 신년운세`;
  $('#fy-theme').textContent = f.theme;
  $('#fy-relation').hidden = !f.relationLine; $('#fy-relation').textContent = f.relationLine ?? '';
  $('#fy-areas').replaceChildren(...f.areas.flatMap(a => [el('dt', {}, a.ko), el('dd', {}, a.line)]));
  const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  const good = new Set(f.goodMonths.map(g => g.name));
  $('#fy-months').replaceChildren(...f.months.map(m => el('li', { class: m.caution ? 'caution' : good.has(m.name) ? 'good' : '' },
    el('span', { class: 'fm-when' }, `${md(m.start)}~`), el('b', {}, m.hanja), el('span', {}, m.word), m.caution ? el('span', { class: 'fm-tag' }, '충 주의') : good.has(m.name) ? el('span', { class: 'fm-tag good' }, '미팅 좋음') : '')));
  $('#fy-ribbon').replaceChildren(...f.months.map(m => el('span', { class: m.caution ? 'caution' : good.has(m.name) ? 'good' : '', ...(state.today.date >= m.start && state.today.date <= (m.end ?? m.start) ? { 'data-now': '1' } : {}) }, el('b', {}, `${Number(m.start.slice(5, 7))}`))));
  $('#fy-good').textContent = f.goodMonths.length ? `미팅 잡기 좋은 달: ${f.goodMonths.map(g => `${md(g.start)}~${md(g.end)}`).join(', ')}` : '';
  $('#fy-why').textContent = `${f.why} ${f.note}`;
}

// 브리핑을 맨 위 카드에 합쳤을 때: 날씨와 빈 시간 한 줄만 오늘 일정 아래에.
let lastBrief = null;
function renderDayNotes() {
  const b = lastBrief, on = document.body.classList.contains('brief-merged') && b && !b.empty;
  const w = on ? b.weather : null;
  const text = on ? [w && `${w.line}${w.clothes ? ` ${w.clothes}` : ''}`, b.free.length && `빈 시간 ${b.free.map(f => `${f.from}~${f.to}`).join(', ')}${b.freeTip ? `. ${b.freeTip}` : ''}`].filter(Boolean).join(' · ') : '';
  $('#day-notes').hidden = !text; $('#day-notes').textContent = text;
  $('#briefing').hidden = on || (!b || (b.empty && !b.weather && !b.weatherSetup));
}
// 오늘 브리핑: 오늘 일정이 있을 때만 보여 줍니다.
async function renderBriefing() {
  let b; try { b = await api('/api/briefing'); } catch { return; }
  lastBrief = b;
  // 날씨 한 줄(기상청). 일정이 없는 날에도 날씨가 있으면 카드를 보여 줍니다.
  const w = b.weather;
  $('#brief-weather').hidden = !w; $('#brief-weather').textContent = w ? `${w.line}${w.clothes ? ` ${w.clothes}` : ''} (${w.source})` : '';
  $('#brief-weather-setup').hidden = !b.weatherSetup;
  $('#briefing').hidden = b.empty && !w && !b.weatherSetup;
  $('.brief-outfit').hidden = b.empty;
  if (b.empty) { $('#brief-alerts').replaceChildren(); $('#brief-free').textContent = ''; return; }
  const o = b.outfit;
  $('#brief-swatch').hidden = !o.accent; if (o.accent) $('#brief-swatch').style.background = o.accent.hex;
  $('#brief-outfit').textContent = o.line;
  $('#brief-alerts').replaceChildren(...b.alerts.map(a => el('li', {}, a.text)));
  $('#brief-free').textContent = b.free.length ? `빈 시간 ${b.free.map(f => `${f.from}~${f.to}`).join(', ')}${b.freeTip ? `. ${b.freeTip}` : ''}` : '';
  renderDayNotes();
}

// 미팅 카드(아래에서 올라오는 시트)
const KIND_KO = { first: '첫 만남', negotiation: '협상', presentation: '발표', internal: '내부 회의', meal: '식사' };
const DRESS_KO = { formal: '정장', smart: '비즈니스 캐주얼', casual: '캐주얼' };
let openId = null;
const kstParts = iso => { const d = new Date(Date.parse(iso) + 9 * 3600e3).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 16) }; };
/** 미팅 시트의 '일정 바꾸기'. 가져온 일정은 원래 캘린더에서 바꾸도록 안내만 */
const extraEv = new Map(); // 2주 밖의 일정(찾기·만난 기록에서 연 것)
const evById = id => state.events.find(x => x.id === id) ?? extraEv.get(id) ?? null;
const keepEv = e => { if (e && !state.events.some(x => x.id === e.id)) extraEv.set(e.id, e); else if (e) extraEv.delete(e.id); return e; };
const REMIND_OPTS = [['', '설정 따름'], ['0', '알림 없음'], ['10', '10분 전'], ['30', '30분 전'], ['60', '1시간 전'], ['120', '2시간 전']];
const fillRemind = (sel, e) => sel.replaceChildren(...REMIND_OPTS.map(([v, l]) => opt(v, l, Number.isInteger(e.remind) ? String(e.remind) : '')));
const remindOf = sel => (sel.value === '' ? null : Number(sel.value));
function fillEdit(id) {
  const e = evById(id);
  $('#mt-edit').open = false; $('#mt-edit-status').textContent = '';
  $('#mt-edit').hidden = !e; $('#mt-info').hidden = true;
  if (!e) return;
  const info = [e.location && ['장소', e.location], e.seriesId && REPEAT_KO[e.repeat?.freq] && ['반복', `${REPEAT_KO[e.repeat.freq]}${e.repeat.until ? `, ${Number(e.repeat.until.slice(5, 7))}월 ${Number(e.repeat.until.slice(8, 10))}일까지` : ''}`], e.memo && ['메모', e.memo]].filter(Boolean);
  $('#mt-info').hidden = !info.length; $('#mt-info').replaceChildren(...info.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
  const locked = !!e.source;
  $('#mt-edit-sum').textContent = locked ? '메모와 알림' : '일정 바꾸기';
  $('#mt-edit-locked').hidden = !locked; $('#mt-edit-form').hidden = locked; $('#mt-memo-form').hidden = !locked;
  $('#mt-memo-status').textContent = '';
  fillRemind($('#mt-e-remind'), e); fillRemind($('#mt-m-remind'), e);
  if (locked) { $('#mt-m-memo').value = e.memo ?? ''; $('#mt-edit-locked').textContent = `${e.source.name}에서 가져온 일정이라 시간과 제목은 그 캘린더에서 바꾸거나 지워 주세요. 메모와 알림은 여기에서 정할 수 있어요.`; return; }
  $('#mt-e-loc').value = e.location ?? ''; $('#mt-e-memo').value = e.memo ?? '';
  $('#mt-e-scope').hidden = !e.seriesId; $('#mt-e-scope').querySelector('[value=one]').checked = true;
  const { date, time } = kstParts(e.start);
  const len = Math.max(5, Math.round((Date.parse(e.end) - Date.parse(e.start)) / 60000));
  $('#mt-e-title').value = e.title; $('#mt-e-date').value = date; $('#mt-e-time').value = time;
  const lens = [...new Set([30, 45, 60, 90, 120, 180, len])].sort((a, b) => a - b);
  $('#mt-e-len').replaceChildren(...lens.map(m => { const o = el('option', { value: String(m) }, m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`); if (m === len) o.selected = true; return o; }));
}
$('#mt-edit-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  const st = $('#mt-edit-status');
  const date = $('#mt-e-date').value, time = $('#mt-e-time').value;
  if (!date || !time) { st.className = 'status bad'; st.textContent = '날짜와 시작 시각을 넣어 주세요.'; return; }
  try {
    const { event } = await api(`/api/events/${encodeURIComponent(openId)}/update`, { title: $('#mt-e-title').value, start: `${date}T${time}:00+09:00`, durationMinutes: Number($('#mt-e-len').value), location: $('#mt-e-loc').value, memo: $('#mt-e-memo').value, scope: mtScope() });
    const cur = evById(openId), rm = remindOf($('#mt-e-remind'));
    if ((Number.isInteger(cur?.remind) ? cur.remind : null) !== rm) await api(`/api/events/${encodeURIComponent(openId)}/notes`, { remind: rm, scope: mtScope() });
    await refresh(); keepEv((await api(`/api/events/${encodeURIComponent(openId)}/detail`)).event);
    fillMeeting(await api(`/api/events/${encodeURIComponent(openId)}/advice`)); fillEdit(openId); fillNotes(openId);
    st.className = 'status good'; st.textContent = `저장했어요. ${when(event.start)} 시작이에요.`; $('#mt-edit').open = true;
  } catch (err) { st.className = 'status bad'; st.textContent = err.message; }
});
const mtScope = () => (!$('#mt-e-scope').hidden && $('#mt-e-scope').querySelector('[value=following]').checked ? 'following' : 'one');
$('#mt-memo-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  const st = $('#mt-memo-status');
  try { keepEv((await api(`/api/events/${encodeURIComponent(openId)}/notes`, { memo: $('#mt-m-memo').value, remind: remindOf($('#mt-m-remind')) })).event); await refresh(); fillEdit(openId); $('#mt-edit').open = true; $('#mt-memo-status').className = 'status good'; $('#mt-memo-status').textContent = '저장했어요.'; }
  catch (err) { st.className = 'status bad'; st.textContent = err.message; }
});
let toastTimer = null;
function toast(text, undo) {
  $('#toast-text').textContent = text; $('#toast').hidden = false;
  $('#toast-undo').hidden = !undo; $('#toast-undo').onclick = async () => { $('#toast').hidden = true; try { await undo(); } catch (err) { alertBubble(err.message); } };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, undo ? 8000 : 2600);
}
$('#mt-delete').addEventListener('click', async () => {
  const id = openId;
  try {
    const { event, count } = await api(`/api/events/${encodeURIComponent(id)}/delete`, { scope: mtScope() });
    closeSheet($('#meeting')); await refresh();
    toast(count > 1 ? `'${event.title}' 일정 ${count}개를 지웠어요.` : `'${event.title}' 일정을 지웠어요.`, async () => { await api('/api/events/restore', { id }); await refresh(); toast(count > 1 ? `일정 ${count}개를 되살렸어요.` : '일정을 되살렸어요.'); });
  } catch (err) { $('#mt-edit-status').className = 'status bad'; $('#mt-edit-status').textContent = err.message; }
});

// 준비 체크리스트와 미팅 후 메모(개인 기록)
let lastPrep = '', lastUmbrella = false;
const saveNotes = async patch => { const { event } = await api(`/api/events/${encodeURIComponent(openId)}/notes`, patch); keepEv(event); const i = state.events.findIndex(x => x.id === event.id); if (i >= 0) state.events[i] = { ...state.events[i], ...event, todos: event.todos, after: event.after, afterSkip: event.afterSkip }; return event; };
function fillNotes(id) {
  const e = evById(id), box = $('#mt-todo-box'), ab = $('#mt-after-box');
  box.hidden = !e; ab.hidden = true; $('#mt-todo-status').textContent = ''; $('#mt-after-status').textContent = '';
  if (!e) return;
  const todos = e.todos ?? [];
  $('#mt-todo-count').textContent = todos.length ? `${todos.filter(t => t.done).length}/${todos.length}` : '';
  const put = async next => { try { await saveNotes({ todos: next }); fillNotes(id); renderToday(); if (current === 'cal') renderCal(false); } catch (err) { $('#mt-todo-status').className = 'status bad'; $('#mt-todo-status').textContent = err.message; } };
  $('#mt-todos').replaceChildren(...todos.map(t => el('li', { class: t.done ? 'done' : '' },
    el('label', { class: 'check' }, (() => { const c = el('input', { type: 'checkbox' }); c.checked = !!t.done; c.addEventListener('change', () => put(todos.map(x => (x.id === t.id ? { ...x, done: c.checked } : x)))); return c; })(), el('span', {}, t.text)),
    el('button', { type: 'button', class: 'todo-del', 'aria-label': `'${t.text}' 지우기`, onclick: () => put(todos.filter(x => x.id !== t.id)) }, '✕'))));
  $('#mt-todo-form').hidden = todos.length >= 10; $('#mt-todo-suggest').hidden = todos.length >= 10;
  $('#mt-todo-form').onsubmit = ev => { ev.preventDefault(); const v = $('#mt-todo-input').value.trim(); if (!v) return; $('#mt-todo-input').value = ''; put([...todos, { text: v }]); };
  $('#mt-todo-suggest').onclick = () => {
    const have = new Set(todos.map(t => t.text));
    const add = [lastPrep, lastUmbrella && '우산 챙기기', e.location && '가는 길과 이동 시간 확인하기', e.personId && '지난 만남 기록 다시 보기'].filter(Boolean).map(x => x.slice(0, 60)).filter(x => !have.has(x)).slice(0, 10 - todos.length);
    if (!add.length) { $('#mt-todo-status').className = 'status'; $('#mt-todo-status').textContent = '추천 항목이 이미 들어 있어요.'; return; }
    put([...todos, ...add.map(text => ({ text }))]);
  };
  // 끝난 미팅이면 '어땠나요?'
  const ended = Date.parse(e.end) <= Date.now() && !e.allDay;
  ab.hidden = !ended;
  if (ended) { $('#mt-after').value = e.after ?? ''; $('#mt-after-skip').hidden = !!e.after || !!e.afterSkip; }
  // 기록을 남긴 뒤: 같은 사람과 다음 만남 잡기
  const who = e.personId ? (state.people ?? []).find(p => p.id === e.personId) : null;
  const nb = $('#mt-next-box');
  nb.hidden = !(ended && e.after);
  $('#mt-next-status').textContent = '';
  $('#mt-next-lead').textContent = who ? `${who.name} 님과 다음 만남을 잡아 둘까요?` : '다음 만남을 잡아 둘까요?';
}
$('#mt-next').addEventListener('click', async () => {
  const e = evById(openId); if (!e) return;
  metric('next_click');
  const who = e.personId ? (state.people ?? []).find(p => p.id === e.personId) : null;
  const st = $('#mt-next-status'), btn = $('#mt-next');
  const dur = Math.max(15, Math.min(240, Math.round((Date.parse(e.end) - Date.parse(e.start)) / 60e3) || 60));
  // 내 생일과 상대 사주가 있으면 잘 맞는 시간 3개를 승인 대기에 올리고, 아니면 같은 사람으로 새 일정을 열어요.
  if (who?.hasBirth && state.profile) {
    btn.disabled = true;
    try {
      const r = await api(`/api/people/${encodeURIComponent(who.id)}/times`, { propose: true, title: `${who.name} 후속 미팅`, durationMinutes: dur, ...(e.kind ? { kind: e.kind } : {}) });
      if (r.proposal) {
        await refresh();
        st.className = 'status good'; st.replaceChildren(`${who.name} 님과 잘 맞는 시간 ${r.options.length}개를 골라 승인 대기에 올렸어요. `, el('button', { type: 'button', class: 'link-btn', onclick: () => { closeSheet($('#meeting')); go('chat'); } }, '골라서 넣기'));
        return;
      }
    } catch { /* 아래에서 직접 넣기로 */ } finally { btn.disabled = false; }
  }
  closeSheet($('#meeting'));
  setTimeout(() => {
    openNewEvent(addDays(dateOf(e.start), 7), timeOf(e.start));
    $('#ne-name').value = who ? `${who.name} 후속 미팅` : e.title;
    if (who) $('#ne-person').value = who.id;
    $('#ne-len').value = [30, 60, 90, 120, 180].includes(dur) ? String(dur) : '60';
    neConflict();
  }, 220);
});
$('#mt-after-form').addEventListener('submit', async ev => {
  ev.preventDefault(); const st = $('#mt-after-status');
  try { await saveNotes({ after: $('#mt-after').value }); fillNotes(openId); renderToday(); st.className = 'status good'; st.textContent = '저장했어요.'; } catch (err) { st.className = 'status bad'; st.textContent = err.message; }
});
$('#mt-after-skip').addEventListener('click', async () => { try { await saveNotes({ afterSkip: true }); renderToday(); closeSheet($('#meeting')); } catch (err) { alertBubble(err.message); } });
async function openMeeting(id) {
  openId = id;
  if (!state.events.some(x => x.id === id)) { try { keepEv((await api(`/api/events/${encodeURIComponent(id)}/detail`)).event); } catch (err) { alertBubble(err.message === '일정을 찾을 수 없어요.' ? '지워진 일정이에요.' : err.message); return; } }
  fillEdit(id); fillNotes(id); fillShare(id);
  $('#mt-tarot').hidden = true; $('#mt-tarot-btn').hidden = false;
  mtTab('prep', true); $('#mt-back-label').textContent = { cal: '일정', people: '사람', chat: '마침이', saju: '운세' }[current] ?? '오늘';
  try { fillMeeting(await api(`/api/events/${encodeURIComponent(id)}/advice`)); $('#meeting').showModal(); history.pushState({ view: current, sheet: true }, '', location.href); }
  catch (err) { alertBubble(err.message); }
}
function alertBubble(msg) { toast(msg); }
function pickRow(box, map, current, key) {
  box.replaceChildren(...Object.entries(map).map(([v, label]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(v === current), onclick: async () => {
    try { fillMeeting(await api(`/api/events/${encodeURIComponent(openId)}/meta`, { [key]: v })); refresh(); } catch (err) { alertBubble(err.message); }
  } }, label)));
}
function fillMeeting(c) {
  $('#mt-title').textContent = c.title;
  $('#mt-when').textContent = KIND_KO[c.kind] ?? '미팅';
  fillHero(c);
  $('#mt-img').src = c.outfit.accent ? `/assets/moods/machimi-${c.mood}-${c.outfit.accent.element}.webp` : '/assets/machimi.webp';
  pickRow($('#mt-kind'), KIND_KO, c.kind, 'kind');
  pickRow($('#mt-dress'), DRESS_KO, c.dress, 'dress');
  paintPin();
  $('#mt-swatch').hidden = !c.outfit.accent; if (c.outfit.accent) $('#mt-swatch').style.background = c.outfit.accent.hex;
  $('#mt-outfit').textContent = c.outfit.line;
  $('#mt-att-row').hidden = !c.attitude; $('#mt-attitude').textContent = c.attitude ?? '';
  $('#mt-prep').textContent = c.prep; lastPrep = typeof c.prep === 'string' ? c.prep : '';
  $('#mt-time-row').hidden = !c.timing; $('#mt-timing').textContent = c.timing ?? '';
  for (const k of ['outfit', 'attitude', 'timing']) { const n = $(`#mt-${k}-why`), t = c.reasons?.[k] ?? ''; n.hidden = !t; n.textContent = t; }
  const mw = c.weather ?? null; lastUmbrella = !!mw?.umbrella;
  $('#mt-weather-row').hidden = !mw; $('#mt-weather').textContent = mw ? `${mw.line}${mw.clothes ? ` ${mw.clothes}` : ''}` : ''; $('#mt-weather-src').textContent = mw ? `${mw.source} 예보` : '';
  $('#mt-cta').hidden = !c.needsProfile;
  const people = state?.people ?? [];
  $('#mt-person-box').hidden = !people.length;
  $('#mt-person').replaceChildren(el('option', { value: '' }, '선택 안 함'), ...people.map(p => { const o = el('option', { value: p.id }, p.name); if (c.person?.id === p.id) o.selected = true; return o; }));
  $('#mt-person-row').hidden = !c.person?.line && !c.person?.locked;
  if (c.person?.locked) $('#mt-person-line').replaceChildren(el('span', { class: 'muted' }, `${c.person.name}님과의 궁합은 유료 플랜에서 볼 수 있어요. `), planLink());
  else $('#mt-person-line').textContent = c.person?.line ?? '';
  // 지난 만남에 남긴 한 줄(나만 보는 기록)
  const lm = c.lastMeet ?? null;
  $('#mt-last-row').hidden = !lm;
  $('#mt-last').textContent = lm?.after ?? '';
  $('#mt-last-when').textContent = lm ? `${mdKo(lm.start)} ${lm.title}에서 남긴 기록이에요.` : '';
  const biz = c.person?.biz ?? [];
  $('#mt-biz-row').hidden = !biz.length; $('#mt-biz').replaceChildren(...biz.map(t => el('li', {}, t)));
  $('#mt-why-box').hidden = !c.why;
  if (c.why) {
    const w = c.why;
    $('#mt-why').replaceChildren(...[
      `미팅 날 일진은 ${w.dayPillar}(${w.dayHanja}), 내 일간에서 보면 ${w.tenGod}(${w.group})의 날이에요.`,
      `${KIND_KO[c.kind]} 자리와 ${w.group}의 날을 맞춰 대화 팁을 골랐어요.`,
      w.relation && `${w.relation}이에요.`,
      `${w.colorReason}.`,
      (c.kindInferred || c.dressInferred) && '자리 성격과 격식은 일정 제목으로 짐작했어요. 위에서 바꿀 수 있어요.'
    ].filter(Boolean).map(x => el('li', {}, x)));
  }
}
// 상대에게 보내는 미팅 안내 링크. 상대의 답은 나만 보고, 상대가 알려 준 생일은 나에게도 보이지 않아요.
const shareUrl = id => `/api/events/${encodeURIComponent(id)}/share`;
const mdKo = iso => { const d = new Date(Date.parse(iso) + 9 * 3600e3); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`; };
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
function showShareText(text) { $('#sh-text').value = text; $('#sh-ready').hidden = false; }
async function fillShare(id) {
  const e = evById(id), box = $('#mt-share-box');
  box.hidden = !e || e.allDay || Date.parse(e.end ?? e.start) <= Date.now();
  $('#sh-ready').hidden = true; $('#sh-status').textContent = ''; $('#mt-share-state').replaceChildren();
  if (box.hidden) return;
  const person = (state?.people ?? []).find(p => p.id === e.personId);
  const who = (e.counterpart || person?.name || '').replace(/\s*님$/, '');
  $('#sh-to').value = who ? `${who}님` : ''; $('#sh-from').value = lsGet('ttm-share-from') || state?.account?.name || '';
  $('#sh-info').value = ''; $('#sh-q').value = ''; $('#sh-title').checked = false; $('#sh-birth').checked = true; $('#sh-birth-note').hidden = false;
  $('#mt-share-form').hidden = false;
  let st; try { st = await api(shareUrl(id)); } catch { return; }
  if (openId !== id || st.none) return;
  if (st.expired) { $('#mt-share-state').replaceChildren(el('p', { class: 'small muted' }, '앞서 보낸 링크는 기한이 지났어요. 새로 만들 수 있어요.')); return; }
  const lines = [el('p', { class: 'small' }, `${st.to}에게 보낸 링크가 ${mdKo(st.expiresAt)}까지 열려 있어요.`)];
  lines.push(el('p', { class: 'small' + (st.savedAt ? ' good' : ' muted') }, st.savedAt ? `✓ ${st.to}${iga(st.to)} 자기 캘린더에 저장했어요(${mdKo(st.savedAt)} ${timeOf(st.savedAt)}).` : '아직 캘린더에 저장하지 않았어요.'));
  if (st.question !== false) lines.push(el('p', { class: 'small' }, st.answer ? `답변: ${st.answer}` : '아직 답변이 없어요.'));
  if (st.askBirthday) lines.push(el('p', { class: 'small muted' }, st.birthDone ? '사주 미팅 조언을 봤어요. 미팅 상대로 저장됐고, 사업 궁합은 사람 탭에서 볼 수 있어요(생년월일은 보이지 않아요).' : '사주 미팅 조언은 아직 보지 않았어요.'));
  const again = el('button', { type: 'button', class: 'link-btn', onclick: () => { if (st.text) showShareText(st.text); } }, '문구 다시 보기');
  const remake = el('button', { type: 'button', class: 'link-btn', onclick: () => { $('#mt-share-form').hidden = false; remake.hidden = true; } }, '새로 만들기');
  const close = el('button', { type: 'button', class: 'link-btn danger', onclick: async () => {
    if (close.dataset.confirm !== '1') { close.dataset.confirm = '1'; close.textContent = '한 번 더 누르면 닫아요'; return; }
    try { await api(shareUrl(id), { close: true }); toast('링크를 닫았어요. 상대는 더 열 수 없어요.'); fillShare(id); } catch (err) { alertBubble(err.message); }
  } }, '링크 닫기');
  lines.push(el('div', { class: 'sh-actions' }, st.text ? again : null, remake, close));
  $('#mt-share-state').replaceChildren(...lines);
  $('#mt-share-form').hidden = true;
}
$('#sh-birth').addEventListener('change', () => { $('#sh-birth-note').hidden = !$('#sh-birth').checked; });
$('#mt-share-form').addEventListener('submit', async ev => {
  ev.preventDefault(); const st = $('#sh-status'); st.className = 'status';
  const id = openId;
  try {
    const r = await api(shareUrl(id), { to: $('#sh-to').value, from: $('#sh-from').value, info: $('#sh-info').value, question: $('#sh-q').value, showTitle: $('#sh-title').checked, askBirthday: $('#sh-birth').checked });
    lsSet('ttm-share-from', $('#sh-from').value.trim());
    if (r.personId) await refresh();
    await fillShare(id); showShareText(r.text);
    toast('링크를 만들었어요. 문구를 확인하고 보내 주세요.'); $('#sh-ready').scrollIntoView?.({ block: 'nearest' });
  } catch (err) { st.className = 'status bad'; st.textContent = err.message; }
});
$('#sh-send').addEventListener('click', async () => {
  const text = $('#sh-text').value;
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (err) { if (err?.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('문구를 복사했어요. 카카오톡 대화창에 붙여 넣어 주세요.'); } catch { $('#sh-text').select(); toast('문구를 길게 눌러 복사해 주세요.'); }
});
$('#sh-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#sh-text').value); toast('복사했어요.'); } catch { $('#sh-text').select(); toast('문구를 길게 눌러 복사해 주세요.'); }
});
// 오늘의 자리 고정: 하루에 하나. 다른 일정을 고정하면 앞의 고정은 풀려요.
function paintPin() {
  const e = evById(openId), b = $('#mt-pin');
  b.hidden = !e || e.allDay || e.busy === false || Date.parse(e.end ?? e.start) <= Date.now();
  if (b.hidden) return;
  b.setAttribute('aria-pressed', String(!!e.pinned));
  b.textContent = e.pinned ? '★ 오늘의 자리로 고정함 · 풀기' : '☆ 이 일정을 그날의 자리로 고정';
}
$('#mt-pin').addEventListener('click', async () => {
  const e = evById(openId); if (!e) return;
  try { await api(`/api/events/${encodeURIComponent(openId)}/meta`, { pinned: !e.pinned }); await refresh(); paintPin(); toast(e.pinned ? '고정을 풀었어요.' : '그날의 자리로 고정했어요.'); }
  catch (err) { alertBubble(err.message); }
});
$('#mt-close').addEventListener('click', () => closeSheet($('#meeting')));
// 시트가 닫히면(닫기 버튼, Esc, 휴대폰 뒤로 가기 모두) 시트용 기록 한 칸을 걷어 내요.
$('#meeting').addEventListener('close', () => { if (history.state?.sheet) history.back(); });

// 자주 만나는 사람. 정보는 모두 내가 아는 만큼만 적어요(상대에게 묻지 않아요).
let peopleOpts = null;
const INFO_LABEL = { rel: '관계', role: '직급', style: '대화 성향' };
/** 관계·직급·성향·하는 일·메모 칸. 추가 폼과 사람 상세에서 같이 써요. */
function infoFields(prefix, info = {}) {
  const ref = {};
  const sel = k => {
    const s = el('select', { id: `${prefix}-${k}` }, el('option', { value: '' }, '모름'), ...Object.entries(peopleOpts?.[k] ?? {}).map(([v, l]) => { const o = el('option', { value: v }, l); if (info[k] === v) o.selected = true; return o; }));
    ref[k] = s; return el('div', { class: 'field' }, el('label', { for: s.id }, INFO_LABEL[k]), s);
  };
  ref.job = el('input', { id: `${prefix}-job`, maxlength: '20', autocomplete: 'off', placeholder: '예: 마케팅 팀장' }); ref.job.value = info.job ?? '';
  ref.memo = el('textarea', { id: `${prefix}-memo`, rows: '2', maxlength: '200', placeholder: '예: 등산 좋아함, 지난번에 납기 걱정' }); ref.memo.value = info.memo ?? '';
  return {
    nodes: [sel('rel'), sel('role'), sel('style'), el('div', { class: 'field' }, el('label', { for: ref.job.id }, '하는 일'), ref.job),
      el('div', { class: 'field wide' }, el('label', { for: ref.memo.id }, '메모 ', el('span', { class: 'muted' }, '나만 봐요. AI에는 보내지 않아요.')), ref.memo)],
    value: () => ({ rel: ref.rel.value, role: ref.role.value, style: ref.style.value, job: ref.job.value, memo: ref.memo.value })
  };
}
let ppInfo = null;
let peopleAll = [];
async function renderPeople() {
  let r; try { r = await api('/api/people'); } catch { return; }
  if (!peopleOpts || !ppInfo) { peopleOpts = r.options; ppInfo = infoFields('pp'); $('#pp-info').replaceChildren(...ppInfo.nodes); }
  peopleAll = r.people;
  $('#pp-count').textContent = r.people.length ? String(r.people.length) : '';
  // 오늘 만날 사람: 오늘 일정에 고른 사람 중 아직 끝나지 않은 첫 자리
  const now = Date.now();
  const todays = (state?.events ?? []).filter(e => e.personId && dateOf(e.start) === state.today.date && Date.parse(e.end) > now).sort((a, b) => a.start.localeCompare(b.start));
  const tp = todays.map(e => [e, r.people.find(p => p.id === e.personId)]).find(([, p]) => p);
  $('#pp-today').hidden = !tp;
  if (tp) {
    const [e, p] = tp;
    $('#pp-today').replaceChildren(el('button', { type: 'button', class: 'pp-today-btn', onclick: () => openPerson(p) },
      el('span', { class: 'ppt-txt' }, el('small', {}, svg('M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'ppt-ic'), '오늘 만날 사람'),
        el('b', {}, p.name, p.tags?.[0] ? el('em', {}, p.tags[0]) : null), el('span', {}, `${timeOf(e.start)} · ${e.title}`)),
      el('img', { class: 'ppt-obj', src: '/assets/objects/contacts.webp', alt: '', width: '104', height: '104', decoding: 'async' })));
  }
  paintPeople();
}
function paintPeople() {
  const list = $('#people-list'), q = ($('#pp-q').value ?? '').trim().toLowerCase();
  if (!peopleAll.length) { list.replaceChildren(el('li', { class: 'muted small people-empty' }, '아직 없어요. 자주 만나는 거래처나 동료를 넣어 보세요.')); $('#pp-none').hidden = true; return; }
  const hit = peopleAll.filter(p => !q || [p.name, ...(p.tags ?? []), p.summary].some(v => String(v ?? '').toLowerCase().includes(q)));
  $('#pp-none').hidden = !!hit.length;
  list.replaceChildren(...hit.map(p => {
    const [rel, ...rest] = p.tags ?? [];
    const sub = [rest.join(' · '), p.pillar && `${p.pillar} 일주`].filter(Boolean).join(' · ');
    return el('li', {}, el('button', { type: 'button', class: 'pp-row', onclick: () => openPerson(p) },
      el('span', { class: 'p-av', 'aria-hidden': 'true' }, [...p.name.trim()][0] ?? '?'),
      el('span', { class: 'p-name' }, p.name, sub ? el('small', { class: 'p-tags' }, sub) : null),
      rel ? el('span', { class: 'tag' }, rel) : el('span'), chev()));
  }));
}
$('#pp-q').addEventListener('input', paintPeople);
$('#pp-add-btn').addEventListener('click', () => { const d = $('#people-add'); d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); setTimeout(() => $('#pp-name').focus({ preventScroll: true }), 350); });
// 사람 상세 페이지
let psCur = null;
function openPerson(p) {
  psCur = p;
  $('#ps-av').textContent = [...p.name.trim()][0] ?? '?';
  $('#ps-name').textContent = p.name;
  const [rel, ...rest] = p.tags ?? [];
  $('#ps-sub').textContent = rest.join(' · ');
  $('#ps-tags').replaceChildren(...[rel, p.pillar && `${p.pillar} 일주`, p.fromThem && '생일 받음'].filter(Boolean).map(t => el('span', { class: 'tag' }, t)));
  const body = $('#ps-body'); body.replaceChildren(el('p', { class: 'muted small' }, '불러오는 중…'));
  $('#person').showModal(); history.pushState({ view: current, sheet: true }, '', location.href);
  fillPerson(body, p);
}
$('#ps-close').addEventListener('click', () => closeSheet($('#person')));
$('#person').addEventListener('close', () => { if (history.state?.sheet) history.back(); });
$('#ps-edit-btn').addEventListener('click', () => { const d = $('#ps-body .ps-edit'); if (d) { d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); } });
$('#person').addEventListener('click', e => { if (e.target.closest('[data-go],[data-card]')) closeSheet($('#person')); });
async function fillPerson(body, p) {
  let c; try { c = await api(`/api/people/${p.id}`); } catch (e) { body.replaceChildren(el('p', { class: 'status bad' }, e.message)); return; }
  const status = el('p', { class: 'small', role: 'status' });
  // 함께 만날 시간: 나와 상대 둘 다 생일이 있어야 해요.
  let finder = null;
  if (c.compat || c.compatLocked) {
    const kind = el('select', { 'aria-label': '자리 성격' }, ...Object.entries(KIND_KO).map(([v, l]) => el('option', { value: v }, l)));
    const dur = el('select', { 'aria-label': '길이' }, ...[[30, '30분'], [60, '1시간'], [90, '1시간 30분'], [120, '2시간']].map(([v, l]) => { const o = el('option', { value: String(v) }, l); if (v === 60) o.selected = true; return o; }));
    const find = el('button', { type: 'button', class: 'btn primary sm', onclick: async () => {
      find.disabled = true; status.textContent = '찾는 중…';
      try {
        const r = await api(`/api/people/${p.id}/times`, { kind: kind.value, durationMinutes: Number(dur.value), propose: true });
        if (!r.proposal) { status.textContent = r.message; return; }
        status.replaceChildren(`후보 ${r.options.length}개를 승인 카드로 올렸어요. `, el('button', { type: 'button', class: 'link-btn', 'data-go': 'chat' }, '대화에서 고르기'));
        await refresh();
      } catch (e) { status.replaceChildren(e.message, ...(e.upsell ? [' ', planLink()] : [])); } finally { find.disabled = false; }
    } }, '함께 만날 시간 찾기');
    finder = el('div', { class: 'p-actions' }, kind, dur, find);
    if (c.timesLeft === 0) { find.disabled = true; status.replaceChildren('이번 주 무료 1번을 썼어요. 다음 주 월요일에 다시 열려요. ', planLink()); }
    else if (c.timesLeft != null) status.textContent = `무료 플랜은 일주일에 1번 쓸 수 있어요. 이번 주 ${c.timesLeft}번 남았어요.`;
  }
  const del = el('button', { type: 'button', class: 'btn sm danger-ghost', onclick: async () => {
    if (del.dataset.confirm !== '1') { del.dataset.confirm = '1'; del.textContent = '한 번 더 누르면 지워요'; return; }
    try { await api(`/api/people/${p.id}/delete`, {}); closeSheet($('#person')); await refresh(); renderPeople(); } catch (e) { status.textContent = e.message; }
  } }, '지우기');
  let h = { upcoming: [], past: [] }; try { h = await api(`/api/people/${p.id}/history`); } catch {}
  const hrow = (e, tag) => el('li', { class: 'ev' }, el('button', { type: 'button', class: 'ev-btn', onclick: () => openMeeting(e.id) },
    el('span', { class: 'ev-time' }, `${Number(dateOf(e.start).slice(5, 7))}.${Number(dateOf(e.start).slice(8))}`, el('small', {}, tag)),
    el('span', { class: 'ev-main' }, el('span', { class: 'ev-title' }, e.title), el('span', { class: 'ev-tip' }, e.after ? e.after.split('\n')[0] : tag === '예정' ? timeOf(e.start) : '기록 없음')), el('span', { class: 'ev-end' }, chev())));
  const hist = [...h.upcoming.map(e => hrow(e, '예정')), ...h.past.map(e => hrow(e, '지남'))];
  // 궁합: 생일이 없으면 넣는 방법만 알려 줘요.
  let compat;
  if (c.compat?.roles) {
    const r = c.compat.roles;
    compat = [el('p', { class: 'cr-basis' }, r.basis),
      el('div', { class: 'cr-pair' }, el('span', { class: 'cr-p' }, el('b', {}, r.me.hanja), el('small', {}, r.me.label)), el('i', { 'aria-hidden': 'true' }, '×'), el('span', { class: 'cr-p' }, el('b', {}, r.other.hanja), el('small', {}, r.other.label))),
      el('p', { class: 'cr-head' }, r.headline),
      el('div', { class: 'cr-roles' },
        el('div', { class: 'cr-box', 'data-el': r.theyGive.element }, el('p', { class: 'cr-k' }, `${c.name}${/[가-힣]$/.test(c.name) && (c.name.charCodeAt(c.name.length - 1) - 0xac00) % 28 ? '이' : '가'} 잘 채워 줄 것`), el('p', {}, r.theyGive.text)),
        el('div', { class: 'cr-box', 'data-el': r.iGive.element }, el('p', { class: 'cr-k' }, '내가 채워 줄 것'), el('p', {}, r.iGive.text))),
      el('p', { class: 'cr-act' }, r.action),
      el('details', { class: 'why cr-why' }, el('summary', {}, `왜 그런가요 · ${r.why}`),
        el('ul', {}, ...c.compat.lines.map(l => el('li', {}, l))),
        el('p', { class: 'muted small' }, c.compat.why ? `${c.compat.why.me} · ${c.name} ${c.compat.why.other}. ${c.compat.note}` : c.compat.note))];
  } else if (c.compat) compat = [el('ul', {}, ...c.compat.lines.map(l => el('li', {}, l))),
    el('p', { class: 'muted small' }, c.compat.why ? `${c.compat.why.me} · ${c.name} ${c.compat.why.other}. ${c.compat.note}` : c.compat.note)];
  else if (c.compatLocked) compat = [el('p', { class: 'locked-line small' }, svg('M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z', 'fi'), `${c.name}님과의 사업 궁합은 유료 플랜에서 볼 수 있어요. `, planLink())];
  else if (c.needsProfile) compat = [el('p', { class: 'muted small' }, '내 생년월일을 넣으면 사업 궁합을 볼 수 있어요.')];
  else compat = [el('p', { class: 'muted small' }, '생일을 모르면 사업 궁합은 빼고, 위 정보로 고른 팁만 보여 드려요. 미팅 안내에 \'사주로 미팅 조언 듣기\'를 넣으면 상대가 직접 생일을 알려 줄 수 있어요.')];
  // 상대 정보로 고른 팁(사주 근거 아님). 자리 성격을 바꿔 가며 볼 수 있어요.
  const anyTips = Object.values(c.tips ?? {}).some(x => x.length);
  const tipList = el('ul', { class: 'biz-tips' });
  const tipKind = el('select', { 'aria-label': '자리 성격', onchange: () => tipList.replaceChildren(...(c.tips[tipKind.value] ?? []).map(t => el('li', {}, t))) }, ...Object.entries(KIND_KO).map(([v, l]) => el('option', { value: v }, l)));
  tipKind.dispatchEvent(new Event('change'));
  const tips = anyTips ? el('div', {}, el('div', { class: 'p-actions' }, tipKind), tipList) : el('p', { class: 'muted small' }, '관계나 성향을 고르면 미팅마다 맞는 팁을 골라 드려요.');
  // 정보 고치기
  const f = infoFields(`pi-${p.id}`, c.info);
  const name = el('input', { id: `pi-${p.id}-name`, maxlength: '20', autocomplete: 'off' }); name.value = c.name;
  const fst = el('p', { class: 'status', role: 'status' });
  const form = el('form', { class: 'form', novalidate: '', onsubmit: async ev => {
    ev.preventDefault();
    try { await api(`/api/people/${p.id}/info`, { name: name.value, ...f.value() }); fst.className = 'status good'; fst.textContent = '저장했어요.'; await refresh(); renderPeople(); }
    catch (e) { fst.className = 'status bad'; fst.textContent = e.message; }
  } }, el('div', { class: 'field' }, el('label', { for: name.id }, '별칭'), name), el('div', { class: 'info-grid' }, ...f.nodes), el('button', { type: 'submit', class: 'btn primary sm' }, '저장'), fst);
  const ic = (d, t) => el('h3', { class: 'ps-h' }, svg(d, 'fi'), t);
  const info = c.info ?? {};
  const facts = [['관계', peopleOpts?.rel?.[info.rel]], ['직급', peopleOpts?.role?.[info.role]], ['하는 일', info.job], ['대화 성향', peopleOpts?.style?.[info.style]]].filter(([, v]) => v);
  body.replaceChildren(
    el('section', { class: 'ps-card' }, ic('M4 7h16M4 7v12h16V7M4 7V5h16v2M8 3v4M16 3v4', '만난 기록'),
      hist.length ? el('ul', { class: 'events p-hist' }, ...hist) : el('p', { class: 'muted small' }, '아직 없어요. 일정에서 만나는 사람으로 고르면 여기에 모여요.')),
    el('section', { class: 'ps-card sage' }, ic('M4 5h16v11H8l-4 4V5z', '대화 준비'), tips,
      ...(facts.length ? [el('dl', { class: 'ps-facts' }, ...facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]))] : [])),
    ...(info.memo ? [el('section', { class: 'ps-card' }, ic('M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z', '나만의 메모'), el('p', { class: 'ps-memo' }, info.memo))] : []),
    el('section', { class: 'ps-card' }, ic('M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM16 20a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', '사업 궁합'), ...compat,
      ...(c.fromThem && !c.compat && !c.compatLocked ? [el('p', { class: 'small fromthem' }, `${c.name}님이 직접 알려 준 사주가 있어요. 내 생년월일을 넣으면 사업 궁합을 볼 수 있어요. 상대 생년월일은 나에게도 보이지 않아요.`)] : []),
      ...(finder ? [finder] : []), status),
    el('details', { class: 'why ps-edit' }, el('summary', {}, '정보 고치기'), form),
    el('div', { class: 'p-actions' }, del));
}
$('#people-form').addEventListener('submit', async e => {
  e.preventDefault();
  const st = $('#pp-status'); st.className = 'status';
  try {
    if (!$('#pp-name').value.trim()) throw new Error('별칭을 적어 주세요.');
    const v = $('#pp-birth').open ? ppBirth.value() : null;
    await api('/api/people', { name: $('#pp-name').value, ...(ppInfo?.value() ?? {}), ...(v ?? {}), consent: $('#pp-consent').checked });
    $('#people-form').reset(); ppBirth.reset(); $('#pp-birth').open = false; $('#people-add').open = false; st.textContent = '';
    ppInfo = null; await refresh(); renderPeople();
  } catch (err) { st.className = 'status bad'; st.replaceChildren(err.message, ...(err.upsell ? [' ', planLink()] : [])); }
});
$('#mt-person').addEventListener('change', async () => {
  const v = $('#mt-person').value || null;
  try { fillMeeting(await api(`/api/events/${encodeURIComponent(openId)}/meta`, { personId: v })); refresh(); } catch (err) { alertBubble(err.message); }
});
$('#meeting').addEventListener('click', e => { if (e.target.closest('[data-go],[data-card]')) $('#meeting').close(); });
// 시트 바깥(어두운 곳)을 누르면 닫혀요
for (const q of SHEETS) $(q).addEventListener('click', e => { if (e.target === e.currentTarget) closeSheet(e.currentTarget); });
for (const q of SHEETS) $(q).addEventListener('cancel', e => { e.preventDefault(); closeSheet(e.currentTarget); });

// ───── 일정 탭: 주·월 보기 ─────
// 날짜는 모두 한국 날짜 문자열(YYYY-MM-DD)로 다뤄요.
const calCache = new Map();
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dowOf = date => new Date(`${date}T00:00:00Z`).getUTCDay();
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const MARK_KO = { good: '사람과 잘 맞물리는 날', caution: '일정이 바뀌기 쉬운 날' };
const cal = { mode: 'week', sel: null };
// 사주 말투: 화면·알림 문장의 앞머리("협력의 날이라,")를 얼마나 말할지. 알림에도 쓰여 계정에 저장해요.
const VOICE_KO = { more: '많이', some: '조금', work: '실무만' };
function paintVoice(v) { $('#voice-sum').textContent = VOICE_KO[v] ?? ''; document.querySelectorAll('#voice-pick input').forEach(i => { i.checked = i.value === v; }); }
$('#voice-card').addEventListener('toggle', async () => { if (!$('#voice-card').open) return; try { paintVoice((await api('/api/prefs')).sajuVoice); } catch {} }, { once: true });
$('#voice-pick').addEventListener('change', async e => {
  try { paintVoice((await api('/api/prefs', { sajuVoice: e.target.value })).sajuVoice); renderStory(); } catch (err) { toast(err.message); }
});
try { const m = localStorage.getItem('ttemachim:cal-mode'); if (m === 'month' || m === 'day') cal.mode = m; } catch {}
const calRange = () => {
  if (cal.mode !== 'month') return { from: addDays(cal.sel, -dowOf(cal.sel)), days: 7 };
  const first = `${cal.sel.slice(0, 8)}01`;
  return { from: addDays(first, -dowOf(first)), days: 42 };
};
async function calData() {
  const { from, days } = calRange(), key = `${from}:${days}`;
  if (!calCache.has(key)) calCache.set(key, api(`/api/calendar?from=${from}&days=${days}`).catch(e => { calCache.delete(key); throw e; }));
  return calCache.get(key);
}
const eventsOn = (data, date) => data.events.filter(e => dateOf(e.start) <= date && dateOf(new Date(Date.parse(e.end) - 1).toISOString()) >= date);
const pendingOn = (data, date) => (data.pending ?? []).filter(p => p.action !== 'cancel' && p.options[0] && dateOf(p.options[0].start) === date);
let calSeq = 0;
async function renderCal(fresh) {
  cal.sel ??= state.today.date;
  const seq = ++calSeq, today = state.today.date;
  for (const m of ['week', 'month']) $('#cal-seg').classList.toggle(m, cal.mode === m);
  $('#cal-seg').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === cal.mode)));
  $('#cal-year').textContent = `${cal.sel.slice(0, 4)}년`;
  $('#cal-title').textContent = `${Number(cal.sel.slice(5, 7))}월 일정`;
  const md = d => `${Number(d.slice(5, 7))}. ${Number(d.slice(8))}.`;
  { const w0 = addDays(cal.sel, -dowOf(cal.sel)); $('#cal-range').textContent = cal.mode === 'week' ? `${md(w0)} – ${md(addDays(w0, 6))}` : cal.mode === 'day' ? `${Number(cal.sel.slice(5, 7))}월 ${Number(cal.sel.slice(8))}일 ${WD[dowOf(cal.sel)]}요일` : `${cal.sel.slice(0, 4)}년 ${Number(cal.sel.slice(5, 7))}월`; }
  $('#cal-today').hidden = cal.sel === today;
  let data; try { data = await calData(); } catch (e) { $('#cal-dayline').textContent = e.message; return; }
  if (seq !== calSeq) return;
  const byDate = new Map(data.days.map(d => [d.date, d]));
  const pick = date => { cal.sel = date; renderCal(true); };
  const week = $('#cal-week'), month = $('#cal-month');
  if (cal.mode !== 'month') {
    let pill = week.querySelector('.cal-pill');
    const cells = data.days.map(d => {
      const n = eventsOn(data, d.date).filter(e => !e.allDay).length + pendingOn(data, d.date).length;
      const dots = el('span', { class: 'dots', 'aria-hidden': 'true' }); if (d.mark) dots.append(el('i', { class: d.mark })); for (let i = 0; i < Math.min(n, 3); i++) dots.append(el('i'));
      return el('button', { type: 'button', role: 'option', class: `d${dowOf(d.date) === 0 ? ' sun' : ''}${d.holiday ? ' hol' : ''}${d.date === today ? ' is-today' : ''}`, 'aria-selected': String(d.date === cal.sel), 'aria-label': `${Number(d.date.slice(5, 7))}월 ${Number(d.date.slice(8))}일 ${WD[dowOf(d.date)]}요일${d.holiday ? `, ${d.holiday}` : ''}, 일정 ${n}개${d.mark ? `, ${MARK_KO[d.mark]}` : ''}`, onclick: () => pick(d.date) }, WD[dowOf(d.date)], el('b', {}, String(Number(d.date.slice(8)))), dots);
    });
    if (!pill) { pill = el('span', { class: 'cal-pill', 'aria-hidden': 'true' }); }
    week.replaceChildren(pill, ...cells);
    pill.style.transform = `translateX(${dowOf(cal.sel) * 100}%)`;
  } else {
    const m = cal.sel.slice(0, 7);
    month.replaceChildren(...WD.map(w => el('span', { class: 'mh', 'aria-hidden': 'true' }, w)), ...data.days.map(d => {
      const has = eventsOn(data, d.date).length + pendingOn(data, d.date).length > 0;
      const lu = d.lunar && (d.lunar.day === 1 || d.lunar.day === 15) ? `${d.lunar.month}.${d.lunar.day}` : '';
      return el('button', { type: 'button', class: `mc${dowOf(d.date) === 0 ? ' sun' : ''}${d.holiday ? ' hol' : ''}${d.date.slice(0, 7) !== m ? ' out' : ''}${d.mark ? ` ${d.mark}` : ''}${d.date === today ? ' is-today' : ''}`, 'aria-selected': String(d.date === cal.sel), 'aria-label': `${Number(d.date.slice(5, 7))}월 ${Number(d.date.slice(8))}일${d.holiday ? `, ${d.holiday}` : ''}${lu ? `, ${lunarKo(d.lunar)}` : ''}${has ? ', 일정 있음' : ''}${d.mark ? `, ${MARK_KO[d.mark]}` : ''}`, onclick: () => pick(d.date) }, String(Number(d.date.slice(8))), el('small', { 'aria-hidden': 'true' }, lu), has ? el('i') : null);
    }));
  }
  week.hidden = cal.mode === 'month'; month.hidden = cal.mode !== 'month';
  $('#cal-legend').hidden = !state.profile;
  const d = byDate.get(cal.sel);
  $('#cal-hol-note').hidden = !data.days.some(x => x.holiday);
  $('#cal-reason').hidden = !(d?.mark && d.reason); $('#cal-reason').textContent = d?.mark ? d.reason ?? '' : '';
  const nOn = eventsOn(data, cal.sel).length + pendingOn(data, cal.sel).length;
  // 스튜디오 03: 위쪽 날짜 큰 카드(데스크 캘린더 그림). 고른 날을 따라가요.
  $('#ch-ym').textContent = `${cal.sel.slice(0, 4)}년 ${Number(cal.sel.slice(5, 7))}월`; $('#ch-d').textContent = cal.sel.slice(8);
  $('#ch-wd').textContent = `${WD[dowOf(cal.sel)]}요일${cal.sel === today ? ' · 오늘' : ''}`; $('#ch-n').textContent = nOn ? `일정 ${nOn}개` : '일정 없음';
  $('#cal-dayline').replaceChildren(...(cal.sel === today ? [el('span', { class: 'tag ok' }, '오늘')] : []), el('b', {}, `${Number(cal.sel.slice(8))}일 ${WD[dowOf(cal.sel)]}요일`), ...(d?.holiday ? [el('span', { class: 'tag warn' }, d.holiday)] : []), el('span', { class: 'muted dl-n' }, nOn ? `일정 ${nOn}개` : ''));
  $('#cal-dayfoot').replaceChildren(el('span', {}, [d?.pillar && `일진 ${d.pillar}`, d?.theme && `${d.theme}의 날`, d?.mark && MARK_KO[d.mark]].filter(Boolean).join(' · ')), el('span', {}, d?.lunar ? lunarKo(d.lunar) : ''));
  const rows = [...eventsOn(data, cal.sel).map(e => { const li = evRow(e); if (li.querySelector('.ev-btn')) { li.classList.add('sw'); li.append(swipeActs(e)); } return li; }), ...pendingOn(data, cal.sel).map(propRow)];
  const list = $('#cal-list');
  list.hidden = cal.mode === 'day'; $('#cal-tt').hidden = cal.mode !== 'day';
  if (cal.mode === 'day') { renderTimetable(data, fresh); return; }
  list.classList.toggle('fresh', !!fresh);
  list.replaceChildren(...(rows.length ? rows : [el('li', { class: 'ev-empty' }, '이날은 일정이 없어요. ', el('button', { type: 'button', class: 'link-btn', onclick: () => openNewEvent(cal.sel) }, '일정 넣기'))]));
  if (cal.flash) { const n = list.querySelector(`[data-id="${cal.flash}"]`); if (n) { n.classList.add('ev-new'); cal.flash = null; } }
}
const lunarKo = l => `음력 ${l.leap ? '윤' : ''}${l.month}월 ${l.day}일`;
// 하루 시간표: 한 시간 52px. 겹치는 일정은 나란히, 빈 칸을 누르면 그 시각으로 새 일정.
const TT_H = 52;
function renderTimetable(data, fresh) {
  const date = cal.sel, day0 = Date.parse(`${date}T00:00:00+09:00`), box = $('#cal-tt');
  const evs = eventsOn(data, date);
  const all = el('div', { class: 'tt-all' }, ...evs.filter(e => e.allDay).map(e => el('span', { class: 'tag' }, e.title)));
  const axis = el('div', { class: 'tt-axis' }, ...Array.from({ length: 23 }, (_, i) => { const n = el('span', {}, `${i + 1}시`); n.style.top = `${(i + 1) * TT_H}px`; return n; }));
  const grid = el('div', { class: 'tt-grid' }, ...Array.from({ length: 24 }, (_, h) => el('button', { type: 'button', class: 'tt-slot', 'aria-label': `${h}시에 새 일정 넣기`, onclick: () => openNewEvent(date, `${String(h).padStart(2, '0')}:00`) })));
  const items = [...evs.filter(e => !e.allDay).map(e => ({ s: Date.parse(e.start), e: Date.parse(e.end), title: e.title, sub: e.location, cls: e.busy === false ? ' free' : '', id: e.id, open: e.busy === false ? null : () => openMeeting(e.id) })),
    ...pendingOn(data, date).map(p => ({ s: Date.parse(p.options[0].start), e: Date.parse(p.options[0].start) + p.durationMinutes * 60e3, title: p.title, sub: '승인 대기', cls: ' prop', open: () => go('chat') }))]
    .map(x => ({ ...x, a: Math.max(0, (x.s - day0) / 60e3), b: Math.min(1440, (x.e - day0) / 60e3) })).filter(x => x.b > x.a).sort((x, y) => x.a - y.a || y.b - x.b);
  // 겹치는 묶음마다 칸을 나눠요
  let group = [], end = -1; const flush = () => { const cols = []; for (const x of group) { let c = cols.findIndex(t => t <= x.a); if (c < 0) c = cols.length; cols[c] = x.b; x.col = c; } for (const x of group) x.cols = cols.length; group = []; };
  for (const x of items) { if (group.length && x.a >= end) flush(); group.push(x); end = Math.max(end, x.b); } flush();
  for (const x of items) {
    const h = Math.max(24, (x.b - x.a) / 60 * TT_H - 2);
    const n = el(x.open ? 'button' : 'div', { class: `tt-ev${x.cls}`, ...(x.open ? { type: 'button', onclick: x.open } : {}), ...(x.id ? { 'data-id': x.id } : {}), 'aria-label': `${timeOf(new Date(x.s).toISOString())} ${x.title}` }, el('b', {}, x.title), h >= 40 ? el('span', {}, [`${timeOf(new Date(x.s).toISOString())}`, x.sub].filter(Boolean).join(' · ')) : null);
    n.style.top = `${x.a / 60 * TT_H + 1}px`; n.style.height = `${h}px`;
    n.style.left = `calc(${x.col / x.cols * 100}% + 2px)`; n.style.width = `calc(${100 / x.cols}% - 4px)`;
    grid.append(n);
  }
  const nowMin = (Date.now() - day0) / 60e3;
  if (date === state.today.date && nowMin >= 0 && nowMin < 1440) { const n = el('div', { class: 'tt-now', 'aria-hidden': 'true' }); n.style.top = `${nowMin / 60 * TT_H}px`; grid.append(n); }
  box.replaceChildren(all, axis, grid);
  if (cal.flash) { const n = grid.querySelector(`[data-id="${cal.flash}"]`); if (n) { n.scrollIntoView({ block: 'center' }); cal.flash = null; return; } }
  if (fresh !== false || !box.dataset.seen) { box.dataset.seen = '1'; const focus = date === state.today.date ? nowMin - 60 : (items[0]?.a ?? 480) - 30; const top = box.getBoundingClientRect().top + window.scrollY; const max = top + Math.max(0, focus) / 60 * TT_H - 220; if (focus > 240) window.scrollTo({ top: max }); }
}
/** 주 ↔ 월: 달력 칸 높이가 부드럽게 늘었다 줄어요 */
async function setCalMode(mode) {
  if (mode === cal.mode) return;
  const box = $('#cal-box'), h0 = box.offsetHeight;
  cal.mode = mode; try { localStorage.setItem('ttemachim:cal-mode', mode); } catch {}
  box.style.height = `${h0}px`;
  await renderCal(false);
  const h1 = (mode === 'month' ? $('#cal-month') : $('#cal-week')).scrollHeight;
  requestAnimationFrame(() => { box.style.height = `${h1}px`; });
  setTimeout(() => { box.style.height = ''; }, 340);
}
$('#cal-seg').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setCalMode(b.dataset.mode); });
const calStep = dir => {
  if (cal.mode === 'day') cal.sel = addDays(cal.sel, dir);
  else if (cal.mode === 'week') cal.sel = addDays(cal.sel, 7 * dir);
  else { const [y, m] = cal.sel.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10); cal.sel = d.slice(0, 7) === state.today.date.slice(0, 7) ? state.today.date : d; }
  renderCal(true);
};
$('#cal-prev').addEventListener('click', () => calStep(-1));
$('#cal-next').addEventListener('click', () => calStep(1));
$('#cal-today').addEventListener('click', () => { cal.sel = state.today.date; renderCal(true); });
$('#cal-add-btn').addEventListener('click', () => openNewEvent(cal.sel));

// ───── 새 일정 시트: 사용자가 직접 넣어요. 사람을 고르면 마침이가 함께 좋은 시간을 골라 줘요. ─────
let neKind = null;
function paintNeKind() {
  $('#ne-kind').replaceChildren(...Object.entries(KIND_KO).map(([v, label]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(v === neKind), onclick: () => { neKind = v === neKind ? null : v; paintNeKind(); loadSlots(); } }, label)));
}
function openNewEvent(date, time) {
  const today = state.today.date, d = date && date >= today ? date : today;
  $('#ne-form').reset(); neKind = null; paintNeKind();
  $('#ne-status').textContent = ''; $('#ne-slots-box').hidden = true;
  $('#ne-date').value = d; $('#ne-date').min = addDays(today, -1);
  const h = Number(timeOf(new Date().toISOString()).slice(0, 2));
  $('#ne-time').value = time ?? (d === today && h < 22 ? `${String(h + 1).padStart(2, '0')}:00` : '10:00');
  $('#ne-until-box').hidden = true; neConflict();
  const people = state.people ?? [];
  $('#ne-person-box').hidden = !people.length;
  $('#ne-person').replaceChildren(el('option', { value: '' }, '선택 안 함'), ...people.map(p => el('option', { value: p.id }, p.name)));
  $('#new-event').showModal();
  history.pushState({ view: current, sheet: true }, '', location.href);
}
/** 넣기 전에 겹치는 일정을 미리 알려 줘요(막지는 않아요). 반복 일정은 첫 회만 봐요. */
function neConflict() {
  const date = $('#ne-date').value, time = $('#ne-time').value, box = $('#ne-conflict');
  const a = Date.parse(`${date}T${time}:00+09:00`), b = a + Number($('#ne-len').value) * 60e3;
  const hit = Number.isFinite(a) ? (state.events ?? []).filter(e => !e.allDay && e.busy !== false && Date.parse(e.start) < b && Date.parse(e.end) > a) : [];
  box.hidden = !hit.length;
  if (hit.length) box.textContent = `이 시간에 '${hit[0].title}'${hit.length > 1 ? ` 외 ${hit.length - 1}개` : ''} 일정이 있어요. 그대로 넣을 수도 있어요.`;
}
for (const q of ['#ne-date', '#ne-time', '#ne-len']) { $(q).addEventListener('change', neConflict); $(q).addEventListener('input', neConflict); }
const UNTIL_MAX = 366;
function neRepeat() {
  const on = !!$('#ne-repeat').value, date = $('#ne-date').value || state.today.date;
  $('#ne-until-box').hidden = !on;
  if (!on) return;
  const [y, m, dd] = date.split('-').map(Number);
  const def = new Date(Date.UTC(y, m - 1 + 3, dd)).toISOString().slice(0, 10);
  $('#ne-until').min = date; $('#ne-until').max = addDays(date, UNTIL_MAX - 1);
  if (!$('#ne-until').value || $('#ne-until').value < date || $('#ne-until').value > $('#ne-until').max) $('#ne-until').value = def;
}
$('#ne-repeat').addEventListener('change', neRepeat);
$('#ne-date').addEventListener('change', neRepeat);
let slotSeq = 0;
async function loadSlots() {
  const id = $('#ne-person').value, box = $('#ne-slots-box'), seq = ++slotSeq;
  if (!id || !state.profile) { box.hidden = true; return; }
  box.hidden = false; $('#ne-slots').replaceChildren(); $('#ne-slots-note').textContent = '함께 좋은 시간을 찾는 중이에요…';
  try {
    const r = await api(`/api/people/${id}/times`, { kind: neKind ?? 'first', durationMinutes: Number($('#ne-len').value) });
    if (seq !== slotSeq) return;
    const top = r.options.slice(0, 3);
    if (!top.length) { $('#ne-slots-note').textContent = '10일 안에 빈 시간이 없어요. 아래에서 직접 골라 주세요.'; return; }
    const use = (o, btn) => {
      $('#ne-date').value = dateOf(o.start); $('#ne-time').value = timeOf(o.start); neConflict(); neRepeat();
      $('#ne-slots').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b === btn)));
      $('#ne-slots-note').textContent = o.reason || '두 분 모두 무난한 시간이에요.';
    };
    const btns = top.map((o, i) => { const b = el('button', { type: 'button', class: 'slot-btn', role: 'radio', 'aria-checked': 'false', onclick: () => use(o, b) }, i === 0 ? '추천' : ' ', el('b', {}, KO.format(new Date(o.start))), KO_T.format(new Date(o.start))); return b; });
    $('#ne-slots').replaceChildren(...btns);
    use(top[0], btns[0]);
  } catch (e) { if (seq === slotSeq) $('#ne-slots-note').textContent = e.message; }
}
$('#ne-person').addEventListener('change', loadSlots);
$('#ne-len').addEventListener('change', loadSlots);
$('#ne-close').addEventListener('click', () => closeSheet($('#new-event')));
$('#new-event').addEventListener('close', () => { if (history.state?.sheet) history.back(); });
$('#ne-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  const st = $('#ne-status'), title = $('#ne-name').value.trim(), date = $('#ne-date').value, time = $('#ne-time').value;
  st.className = 'status bad';
  if (!title) { st.textContent = '무슨 일정인지 적어 주세요.'; $('#ne-name').focus(); return; }
  if (!date || !time) { st.textContent = '날짜와 시작 시각을 넣어 주세요.'; return; }
  const btn = ev.submitter ?? $('#ne-form button[type=submit]'); btn.disabled = true;
  try {
    const r = await api('/api/events', { title, start: `${date}T${time}:00+09:00`, durationMinutes: Number($('#ne-len').value), ...($('#ne-person').value ? { personId: $('#ne-person').value } : {}), ...(neKind ? { kind: neKind } : {}),
      location: $('#ne-loc').value, memo: $('#ne-memo').value, ...($('#ne-repeat').value ? { repeat: { freq: $('#ne-repeat').value, until: $('#ne-until').value } } : {}) });
    closeSheet($('#new-event'));
    cal.sel = dateOf(r.event.start); cal.flash = r.event.id;
    await refresh();
    if (current !== 'cal') go('cal'); else await renderCal(false);
    mascot.react('approved');
    toast(r.count > 1 ? `${REPEAT_KO[r.event.repeat?.freq] ?? '반복'} ${r.count}번 넣었어요.${r.conflictCount ? ` 그중 ${r.conflictCount}번은 다른 일정과 겹쳐요.` : ''}` : r.conflicts.length ? `넣었어요. '${r.conflicts[0]}' 일정과 시간이 겹쳐요.` : `${when(r.event.start)}에 넣었어요.`);
  } catch (err) { st.textContent = err.message; }
  finally { btn.disabled = false; }
});

// ───── 마침이 빠른 버튼: 상황에 맞게 최대 세 개(규칙으로 고름) ─────
function renderQuick() {
  // 무료(기본 마침이): 규칙으로 알아듣는 말만 버튼으로
  const basic = basicChat();
  $('#view-chat').classList.toggle('basic', basic);
  $('.chat-sub').textContent = basic ? '기본 마침이 · 일정 도우미' : '똑똑한 마침이 · 일정 비서';
  $('#chat-start .cs-h').textContent = basic ? '어떤 일정을 볼까요?' : '어떤 미팅을 준비할까요?';
  $('#chat-start .cs-sub').innerHTML = basic ? '일정 보기·넣기·옮기기·지우기를<br>말 한마디로 도와드려요.' : '빈 시간을 찾고, 만날 상대에 맞춰<br>미팅을 준비해 드려요.';
  $('#chat-start .cs-note').textContent = basic ? '바꾸는 일은 확인 카드를 누르셔야 들어가요.' : '마침이가 고른 시간은 승인하셔야 캘린더에 들어가요.';
  const intro = $('#log .bubble.intro'); if (intro) intro.textContent = introText();
  if (basic) {
    const list = [['오늘 일정', '오늘 일정'], ['이번 주 일정', '이번 주 일정'], ['다음 일정', '다음 일정'], ['일정 넣는 법', '마침이는 뭐 할 수 있어?']];
    $('#quick').replaceChildren(...list.slice(0, 3).map(([label, text]) => el('button', { type: 'button', class: 'chip', 'data-say': text }, label)));
    $('#cs-list').replaceChildren(...list.map(([label, text]) => el('li', {}, el('button', { type: 'button', class: 'cs-row', 'data-say': text },
      svg('M4 7h16M4 7v12h16V7M4 7V5h16v2M8 3v4M16 3v4', 'cs-ic'), el('span', {}, label), svg('M7 17 17 7M9 7h8v8', 'cs-go')))));
    return;
  }
  const now = Date.now(), today = state.today.date, hour = Number(timeOf(new Date(now).toISOString()).slice(0, 2));
  const mine = state.events.filter(e => !e.allDay && e.busy !== false);
  const todays = mine.filter(e => dateOf(e.start) === today);
  const out = [];
  if (state.pending.length) out.push(['승인 대기 보기', '승인 기다리는 제안 보여 줘']);
  if (mine.some(e => Date.parse(e.start) > now && Date.parse(e.start) - now <= 3 * 3600e3)) out.push(['다음 미팅 준비', '다음 미팅 준비 알려 줘']);
  if (todays.length && hour < 12) out.push(['오늘 브리핑', '오늘 브리핑']);
  if (todays.some(e => Date.parse(e.end) <= now)) out.push(['오늘 미팅 정리', '오늘 미팅 정리해 줘']);
  const who = state.people?.[state.people.length - 1];
  if (who) out.push([`${who.name} 미팅 잡기`, `다음 주에 ${who.name}님이랑 미팅 잡아 줘`]);
  out.push(['다음 주 미팅 잡기', '다음 주에 미팅 잡아 줘'], ['이번 주 일정 정리', '이번 주 일정 정리해 줘']);
  $('#quick').replaceChildren(...out.slice(0, 3).map(([label, text]) => el('button', { type: 'button', class: 'chip', 'data-say': text }, label)));
  // 대화를 시작하기 전: 큰 줄 목록으로(아이콘 + 할 일 + ↗)
  const icOf = l => /승인/.test(l) ? 'M5 12.5l4.5 4.5L19 7.5' : /정리|브리핑/.test(l) ? 'M4 6h10M4 12h16M4 18h12' : /준비/.test(l) ? 'M9 4h6v3H9zM6 6h12v14H6z' : who && l.startsWith(who.name) ? 'M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 19v-1a4 4 0 0 0-3-3.9M15 3.1a3.5 3.5 0 0 1 0 6.8' : 'M4 7h16M4 7v12h16V7M4 7V5h16v2M8 3v4M16 3v4';
  $('#cs-list').replaceChildren(...out.slice(0, 4).map(([label, text]) => el('li', {}, el('button', { type: 'button', class: 'cs-row', 'data-say': text },
    svg(icOf(label), 'cs-ic'), el('span', {}, who && label.startsWith(who.name) ? `${who.name} 님과 미팅 잡기` : label), svg('M7 17 17 7M9 7h8v8', 'cs-go')))));
}
// 대화가 비어 있으면(인사만 있으면) 시작 화면으로 보여요.
function chatMode() { $('#view-chat').classList.toggle('start', ![...$('#log').children].some(c => !c.classList.contains('intro'))); }
new MutationObserver(chatMode).observe($('#log'), { childList: true });
chatMode();
// ───── 말로 입력하기: 브라우저의 음성 인식을 쓰고, 글자로 바꿔 입력칸에만 넣어요(자동으로 보내지 않음) ─────
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SR) {
  const mic = $('#mic'), note = $('#mic-note'); mic.hidden = false;
  let rec = null, base = '';
  const say2 = t => { note.hidden = !t; note.textContent = t ?? ''; };
  // 음성 빛: 듣는 동안 입력창 아래에 빛이 흐르고, 말소리가 들리거나 글자가 바뀔 때 잠깐 밝아져요.
  // 마이크를 따로 열지 않고 음성 인식 이벤트만 써요(목소리를 이 앱이 따로 듣지 않음).
  const box = $('#composer'); let bumpT = 0;
  const glow = on => { box.classList.toggle('listening', on); if (!on) box.classList.remove('voiced'); };
  const bump = () => { box.classList.add('voiced'); clearTimeout(bumpT); bumpT = setTimeout(() => box.classList.remove('voiced'), 450); };
  const stop = () => { mic.setAttribute('aria-pressed', 'false'); rec = null; glow(false); };
  mic.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    let told = false; try { told = localStorage.getItem('ttemachim:mic-told') === '1'; } catch {}
    if (!told) { try { localStorage.setItem('ttemachim:mic-told', '1'); } catch {} say2('브라우저의 음성 인식을 써요. 브라우저에 따라 목소리가 브라우저 회사 서버로 보내져 글자로 바뀌고, 때마침에는 목소리가 저장되지 않아요. 한 번 더 누르면 시작해요.'); return; }
    try {
      rec = new SR(); rec.lang = 'ko-KR'; rec.interimResults = true; rec.continuous = false;
      base = $('#input').value.trim();
      rec.onsoundstart = bump; rec.onspeechstart = bump;
      rec.onresult = e => { bump(); const t = [...e.results].map(r => r[0].transcript).join(''); $('#input').value = [base, t.trim()].filter(Boolean).join(' ').slice(0, 2000); };
      rec.onerror = e => { say2(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '마이크 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 마이크를 허용해 주세요.' : e.error === 'no-speech' ? '말소리가 들리지 않았어요. 다시 눌러 주세요.' : '음성을 글자로 바꾸지 못했어요.'); };
      rec.onend = () => { stop(); if ($('#input').value.trim()) $('#input').focus(); };
      rec.start(); glow(true); mic.setAttribute('aria-pressed', 'true'); say2('듣고 있어요. 다 말했으면 버튼을 다시 눌러 주세요.');
      rec.addEventListener('end', () => { if (note.textContent.startsWith('듣고')) say2(null); });
    } catch { stop(); say2('음성 입력을 시작하지 못했어요.'); }
  });
}
// ───── 알림에서 바로 열기: /?event=<번호> 로 오거나, 열려 있는 창이 서비스 워커의 알림을 받으면 그 미팅 카드를 열어요 ─────
function openFromUrl(u) {
  const id = new URL(u, location.origin).searchParams.get('event');
  if (!id || !/^[\w-]{1,80}$/.test(id)) return false;
  history.replaceState(history.state, '', location.pathname + location.hash);
  for (const q of SHEETS) if ($(q).open) $(q).close();
  setTimeout(() => openMeeting(id), 50);
  return true;
}
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'open' && typeof e.data.url === 'string') openFromUrl(e.data.url); });
NATIVE?.push?.onOpen(u => openFromUrl(u));

// ───── 일정 찾기 ─────
let srSeq = 0, srTimer = null;
async function runSearch() {
  const q = $('#sr-q').value.trim(), seq = ++srSeq, list = $('#sr-list'), note = $('#sr-note');
  if (!q) { list.replaceChildren(); note.textContent = '지난 1년부터 앞으로 1년까지 찾아요.'; return; }
  try {
    const { events } = await api(`/api/events/search?q=${encodeURIComponent(q)}`);
    if (seq !== srSeq) return;
    note.textContent = events.length ? `${events.length}개를 찾았어요.` : `'${q}'${iga(q) === '이' ? '으로' : '로'} 찾은 일정이 없어요.`;
    const rows = []; let last = null;
    for (const e of events) {
      const d = dateOf(e.start);
      if (d !== last) { rows.push(el('li', { class: 'sr-date' }, `${d.slice(0, 4)}년 ${KO.format(new Date(e.start))}`)); last = d; }
      rows.push(el('li', { class: 'ev' }, el('button', { type: 'button', class: 'ev-btn', onclick: () => { closeSheet($('#search')); cal.sel = d; cal.flash = e.id; setTimeout(() => { if (current !== 'cal') go('cal'); else renderCal(true); }, 200); } },
        el('span', { class: 'ev-time' }, e.allDay ? '종일' : timeOf(e.start)),
        el('span', { class: 'ev-main' }, el('span', { class: 'ev-title' }, e.title), el('span', { class: 'ev-tip' }, [e.counterpart, e.location, e.source?.name].filter(Boolean).join(' · ') || ' ')),
        el('span', { class: 'ev-end' }, chev()))));
    }
    list.replaceChildren(...rows);
  } catch (err) { if (seq === srSeq) note.textContent = err.message; }
}
const openSearch = () => { $('#sr-q').value = ''; runSearch(); $('#search').showModal(); history.pushState({ view: current, sheet: true }, '', location.href); $('#sr-q').focus(); };
$('#cal-search-btn').addEventListener('click', openSearch);
document.querySelectorAll('[data-search]').forEach(b => b.addEventListener('click', openSearch));
$('#sr-q').addEventListener('input', () => { clearTimeout(srTimer); srTimer = setTimeout(runSearch, 250); });
$('#sr-close').addEventListener('click', () => closeSheet($('#search')));
$('#search').addEventListener('close', () => { if (history.state?.sheet) history.back(); });

document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go); const s = e.target.closest('[data-say]'); if (s) say(s.dataset.say); const c = e.target.closest('[data-card]'); if (c) goCard(c.dataset.card); });
$('#settings-back').addEventListener('click', () => go('today'));
$('#setup-later').addEventListener('click', () => { try { localStorage.setItem('ttemachim:setup-later', '1'); } catch {} $('#setup-card').hidden = true; });
// 휴대폰에서 글을 쓰는 동안만 하단 바를 접어 키보드 위 공간을 넓혀요.
$('#input').addEventListener('focus', () => { if (!finePointer()) document.body.classList.add('typing'); });
$('#input').addEventListener('blur', () => document.body.classList.remove('typing'));
$('#composer').addEventListener('submit', e => { e.preventDefault(); say($('#input').value); });
// 앱으로 돌아오면 장면(미팅 전·후·저녁)이 바뀌었을 수 있어 한 문장만 다시 받아요.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state) renderStory(); });
refresh().then(async () => {
  reveal();
  later(() => mascot.upgrade());
  // 연결한 캘린더가 1시간 넘게 지났으면 뒤에서 다시 가져와요.
  later(() => renderPush());
  later(() => renderExport());
  later(() => renderKakao());
  later(() => renderWeather());
  later(() => api('/api/calendars/sync-stale', {}).then(r => { if (r.synced) refresh(); }).catch(() => {}));
  let v = 'today'; try { v = localStorage.getItem('ttemachim:view') || v; } catch {}
  if (kakaoReturn()) v = 'settings';
  const h = location.hash.slice(1); if (VIEWS.includes(h)) v = h;
  startNav(v);
  openFromUrl(location.href);
  // 그날 처음 볼 때 한 번 손 인사
  try { if (localStorage.getItem('ttemachim:greeted') !== state.today.date) { localStorage.setItem('ttemachim:greeted', state.today.date); setTimeout(() => mascot.react('greet'), 600); } } catch {}
})
  .catch(() => { reveal(); $('#today-pillar').textContent = '서버에 연결하지 못했어요.'; });

// 놓는 순간의 속도: 마지막 100ms 사이 움직인 거리(px/ms). 이벤트가 몰려 와도 흔들리지 않게.
const flickV = (pts, now) => { const r = pts.filter(p => now - p.t <= 100); if (r.length < 2) return 0; const a = r[0], z = r[r.length - 1]; return (z.v - a.v) / Math.max(16, z.t - a.t); };
// 시트 끌어 닫기: 맨 위까지 올라가 있을 때 아래로 끌면 손가락을 따라 내려오고, 4분의 1을 넘기거나 살짝 튕기면(0.11px/ms) 닫혀요.
// 위로 끌면 조금만 따라오게 저항을 줘요. 입력칸 위에서는 시작하지 않아요.
for (const q of SHEETS) {
  const d = $(q); let g = null;
  const reset = () => { d.style.transition = ''; d.style.transform = ''; };
  const page = d.classList.contains('page');
  d.addEventListener('touchstart', e => {
    if (!d.open || d.classList.contains('closing') || e.touches.length !== 1) { g = null; return; }
    // 페이지는 화면 왼쪽 끝에서 오른쪽으로 밀어 뒤로 가요(휴대폰 뒤로 가기 몸짓과 같게).
    if (page && e.touches[0].clientX > 28) { g = null; return; }
    if (e.target.closest('input, textarea, select, [contenteditable], .no-drag')) { g = null; return; }
    const t = e.touches[0];
    g = { y: t.clientY, x: t.clientX, top: d.scrollTop <= 0, on: false, dy: 0, pts: [{ v: page ? t.clientX : t.clientY, t: performance.now() }] };
  }, { passive: true });
  d.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0], dy = t.clientY - g.y, dx = t.clientX - g.x;
    if (!g.on) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      // 맨 위에서 아래로 끄는 세로 움직임일 때만 시트를 잡아요. 나머지는 원래대로 스크롤.
      if (page ? (dx <= 0 || Math.abs(dy) > Math.abs(dx)) : (!g.top || dy <= 0 || Math.abs(dx) > Math.abs(dy))) { g = null; return; }
      g.on = true; g.y = t.clientY; g.x = t.clientX; d.style.transition = 'none';
    }
    e.preventDefault();
    const y = page ? t.clientX - g.x : t.clientY - g.y;
    g.dy = y > 0 ? y : y * 0.15;
    g.pts.push({ v: page ? t.clientX : t.clientY, t: performance.now() }); if (g.pts.length > 12) g.pts.shift();
    d.style.transform = page ? `translateX(${g.dy}px)` : `translateY(${g.dy}px)`;
  }, { passive: false });
  const end = () => {
    if (!g?.on) { g = null; return; }
    const dy = g.dy, v = flickV(g.pts, performance.now()); g = null;
    if (dy > (page ? d.offsetWidth / 3 : d.offsetHeight / 4) || (v > 0.11 && dy > 12)) { d.style.transition = ''; closeSheet(d); setTimeout(reset, 260); return; }
    d.style.transition = 'transform 300ms cubic-bezier(.32, .72, 0, 1)'; d.style.transform = '';
    setTimeout(() => { d.style.transition = ''; }, 320);
  };
  d.addEventListener('touchend', end);
  d.addEventListener('touchcancel', end);
}

// 일정 탭 목록: 줄을 왼쪽으로 밀면 '옮기기'와 '지우기'가 나와요. 끝까지 밀면 저항이 걸리고, 놓으면 열린 자리나 닫힌 자리로 붙어요.
// (오늘 화면 목록의 옆 밀기는 다른 날로 넘기기라서 여기서만 써요.)
const SWIPE_W = 148;
let swOpen = null, swAt = 0;
function closeSwipe(li, now) {
  const b = li?.querySelector('.ev-btn'); if (!b) return;
  b.style.transition = now ? 'none' : 'transform 260ms cubic-bezier(.23, 1, .32, 1)'; b.style.transform = '';
  li.classList.remove('sw-open'); if (swOpen === li) swOpen = null;
}
{
  const list = $('#cal-list'); let g = null;
  list.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    const li = e.target.closest('li.ev[data-id]'); if (!li || !li.querySelector('.ev-btn') || e.target.closest('.sw-acts')) return;
    if (swOpen && swOpen !== li) closeSwipe(swOpen);
    g = { li, b: li.querySelector('.ev-btn'), x: e.clientX, y: e.clientY, base: li.classList.contains('sw-open') ? -SWIPE_W : 0, on: false, dx: 0, pts: [{ v: e.clientX, t: performance.now() }] };
  });
  list.addEventListener('pointermove', e => {
    if (!g) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) { g = null; return; }
      g.on = true; g.b.style.transition = 'none'; g.li.classList.add('sw-moving');
      try { list.setPointerCapture(e.pointerId); } catch {}
    }
    let x = g.base + dx;
    if (x > 0) x = x * 0.15; else if (x < -SWIPE_W) x = -SWIPE_W + (x + SWIPE_W) * 0.25;
    g.dx = x;
    g.pts.push({ v: e.clientX, t: performance.now() }); if (g.pts.length > 12) g.pts.shift();
    g.b.style.transform = `translateX(${x}px)`;
  });
  const up = () => {
    if (!g) return; const s = g; g = null;
    s.li.classList.remove('sw-moving');
    if (!s.on) return;
    // 밀고 난 직후의 눌림은 일정 열기로 이어지지 않게
    swAt = Date.now();
    const v = flickV(s.pts, performance.now()), open = v < -0.11 || (v <= 0.11 && s.dx < -SWIPE_W / 2);
    s.b.style.transition = 'transform 260ms cubic-bezier(.23, 1, .32, 1)';
    if (open) { s.b.style.transform = `translateX(${-SWIPE_W}px)`; s.li.classList.add('sw-open'); swOpen = s.li; }
    else closeSwipe(s.li);
  };
  list.addEventListener('pointerup', up);
  list.addEventListener('pointercancel', up);
  list.addEventListener('click', ev => { if (Date.now() - swAt < 400) { ev.stopPropagation(); ev.preventDefault(); } }, true);
  document.addEventListener('pointerdown', e => { if (swOpen && !swOpen.contains(e.target)) closeSwipe(swOpen); }, true);
}
function swipeActs(e) {
  const move = el('button', { type: 'button', class: 'sw-move', tabindex: '-1', onclick: async () => { closeSwipe(swOpen, true); await openMeeting(e.id); $('#mt-edit-btn').click(); } }, '옮기기');
  const del = el('button', { type: 'button', class: 'sw-del', tabindex: '-1', onclick: async () => {
    const li = del.closest('li');
    try {
      const { event, count } = await api(`/api/events/${encodeURIComponent(e.id)}/delete`, { scope: 'one' });
      if (li && li.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) await li.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(-24px)' }], { duration: 180, easing: 'cubic-bezier(.23, 1, .32, 1)' }).finished.catch(() => {});
      swOpen = null; await refresh(); if (current === 'cal') renderCal(true);
      toast(count > 1 ? `'${event.title}' 일정 ${count}개를 지웠어요.` : `'${event.title}' 일정을 지웠어요.`, async () => { await api('/api/events/restore', { id: e.id }); await refresh(); if (current === 'cal') renderCal(true); toast('일정을 되살렸어요.'); });
    } catch (err) { alertBubble(err.message); }
  } }, '지우기');
  return el('span', { class: 'sw-acts', 'aria-hidden': 'true' }, move, del);
}


// 미팅 상세 페이지: 위에 날짜·시간·장소·상대를 한 장으로, 아래는 준비·정보·공유 세 칸.
function fillHero(c) {
  const e = state.events.find(x => x.id === openId) ?? c;
  const st = e.start ?? c.start, en = e.end;
  const d = new Date(Date.parse(st) + 9 * 3600e3);
  const meta = [e.location && [svg('M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', 'pin'), e.location], (e.counterpart || c.person?.name) && [svg('M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 19v-1a4 4 0 0 0-3-3.9M15 3.1a3.5 3.5 0 0 1 0 6.8', 'pin'), e.counterpart || c.person?.name]].filter(Boolean);
  // 스튜디오 03: 밝은 패널에 날짜·큰 시각, 오른쪽 서류가방 그림, 점선 아래 장소·상대.
  $('#mt-hero').replaceChildren(
    el('div', { class: 'mh-top' },
      el('span', { class: 'mh-when' }, el('small', {}, `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${WD[d.getUTCDay()]}요일`), el('b', {}, e.allDay ? '하루 종일' : timeOf(st)), ...(!e.allDay && en ? [el('small', {}, `${timeOf(en)}까지`)] : [])),
      el('img', { class: 'oh-obj', src: '/assets/objects/folio.webp', alt: '', width: '120', height: '120', decoding: 'async' }),
      el('span', { class: 'sr' }, when(st))),
    ...(meta.length ? [el('div', { class: 'mh-meta' }, ...meta.map(([ic, t]) => el('span', {}, ic, el('span', {}, t))))] : []));
  const ic = d => svg(d, 'fi');
  const facts = [
    ['M4 7h16M4 7v12h16V7M4 7V5h16v2M8 3v4M16 3v4', '날짜', `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${WD[d.getUTCDay()]}요일`],
    ['M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', '시간', e.allDay ? '하루 종일' : `${timeOf(st)}${en ? ` – ${timeOf(en)}` : ''}`],
    ['M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', '장소', e.location || '정하지 않음'],
    ...(e.counterpart ? [['M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', '상대', e.counterpart]] : [])
  ];
  $('#mt-facts').replaceChildren(...facts.flatMap(([p, k, v]) => [el('dt', {}, ic(p), k), el('dd', {}, v)]));
}
function mtTab(name, quiet) {
  const tabs = [...document.querySelectorAll('#meeting .pg-tabs [role=tab]')];
  for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.tab === name));
  for (const k of ['prep', 'info', 'share']) {
    const pane = $(`#mt-pane-${k}`), on = k === name;
    if (pane.hidden === !on) continue;
    pane.hidden = !on;
    if (on && !quiet && pane.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) pane.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.23, 1, .32, 1)' });
  }
  const on = tabs.find(t => t.dataset.tab === name), ind = $('#meeting .pg-tab-ind');
  if (on && ind) requestAnimationFrame(() => { ind.style.width = `${on.offsetWidth}px`; ind.style.transform = `translateX(${on.offsetLeft}px)`; ind.classList.toggle('still', !!quiet); });
}
for (const t of document.querySelectorAll('#meeting .pg-tabs [role=tab]')) t.addEventListener('click', () => mtTab(t.dataset.tab));
$('#meeting .pg-tabs').addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const tabs = [...e.currentTarget.querySelectorAll('[role=tab]:not([hidden])')], i = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
  const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); mtTab(n.dataset.tab);
});
$('#mt-edit-btn').addEventListener('click', () => { mtTab('info'); const ed = $('#mt-edit'); if (!ed.hidden) { ed.open = true; requestAnimationFrame(() => ed.scrollIntoView({ block: 'start', behavior: 'smooth' })); } });
// 공유할 수 없는 일정이면 '공유' 칸은 빈 안내만
new MutationObserver(() => { $('#mt-share-none').hidden = !$('#mt-share-box').hidden; }).observe($('#mt-share-box'), { attributes: true, attributeFilter: ['hidden'] });

// 오행 레이더: 다섯 기운을 오각형으로. 숫자는 옆 막대 목록에도 그대로 있어요(화면 판독기는 목록을 읽어요).
function radarSvg(els) {
  const K = ['wood', 'fire', 'earth', 'metal', 'water'], NS = 'http://www.w3.org/2000/svg';
  const W = 260, H = 236, cx = 130, cy = 122, R = 84, max = Math.max(4, ...K.map(k => els[k]));
  const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const mk = (t, a) => { const n = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); return n; };
  const g = mk('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true', class: 'radar-svg' });
  for (const f of [0.25, 0.5, 0.75, 1]) g.append(mk('polygon', { points: K.map((_, i) => pt(i, R * f).join(',')).join(' '), class: 'rg' }));
  K.forEach((_, i) => { const [x, y] = pt(i, R); g.append(mk('line', { x1: cx, y1: cy, x2: x, y2: y, class: 'rg' })); });
  const shape = mk('polygon', { points: K.map((k, i) => pt(i, R * els[k] / max).join(',')).join(' '), class: 'rs' });
  g.append(shape);
  K.forEach((k, i) => {
    const [x, y] = pt(i, R * els[k] / max); g.append(mk('circle', { cx: x, cy: y, r: 4.5, fill: EL_HEX[k], class: 'rd' }));
    const [lx, ly] = pt(i, R + 22), t = mk('text', { x: lx, y: ly + 4, 'text-anchor': 'middle', class: 'rl' });
    t.textContent = `${EL_KO[k]} ${els[k]}`; g.append(t);
  });
  return g;
}
// 운세 탭 세 칸: 이번 달 흐름 · 신년운세 · 내 명식
function fxTab(name) {
  for (const b of document.querySelectorAll('.fx-seg [role=tab]')) b.setAttribute('aria-selected', String(b.dataset.fx === name));
  for (const p of document.querySelectorAll('.fx-pane')) {
    const on = p.dataset.pane === name; if (p.hidden === !on) continue; p.hidden = !on;
    if (on && p.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.23, 1, .32, 1)' });
  }
}
for (const b of document.querySelectorAll('.fx-seg [role=tab]')) b.addEventListener('click', () => fxTab(b.dataset.fx));
$('#fx-me').addEventListener('click', () => $('#profile-edit').click());
new MutationObserver(() => { $('#fx-me').hidden = $('#chart-box').hidden; }).observe($('#chart-box'), { attributes: true, attributeFilter: ['hidden'] });

// 페이지(전체 화면) 뒤로 가기 글자: 연 곳 이름으로
const VIEW_KO = { today: '오늘', cal: '일정', people: '사람', chat: '마침이', saju: '운세', settings: '설정' };
for (const d of document.querySelectorAll('.sheet.page')) new MutationObserver(() => { if (d.open) { const l = d.querySelector('.pg-back-l'); if (l) l.textContent = VIEW_KO[current] ?? '뒤로'; } }).observe(d, { attributes: true, attributeFilter: ['open'] });
$('#ne-cancel').addEventListener('click', () => closeSheet($('#new-event')));
// 설정 줄 아이콘(줄 이름 왼쪽)
{
  const IC = { 'cal-card': 'M12 4v11M7 10l5 5 5-5M5 20h14', 'export-card': 'M12 20V9M7 13l5-5 5 5M5 4h14', 'kakao-card': 'M12 4c-4.4 0-8 2.7-8 6 0 2.1 1.5 4 3.7 5L7 19l4-2.2c.3 0 .7.1 1 .1 4.4 0 8-2.7 8-6s-3.6-6-8-6z',
    'push-card': 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0', 'ai-card': 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    'weather-card': 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    'voice-card': 'M4 5h16v11H8l-4 4V5z', 'plan-card': 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z', 'account-box': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1' };
  for (const [id, d] of Object.entries(IC)) { const t = document.querySelector(`#${id} > summary .sec-t`); if (t) t.before(el('span', { class: 'sec-ic', 'aria-hidden': 'true' }, svg(d))); }
}
