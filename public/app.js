// 때마침 화면. 서버 API만 부르고, 키나 캘린더 쓰기 권한은 화면에 두지 않습니다.
const $ = s => document.querySelector(s);
const api = async (path, body) => {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) });
  if (res.status === 401) { location.href = '/login'; throw new Error('로그인이 필요해요.'); }
  const data = await res.json().catch(() => ({ error: '응답을 읽지 못했어요.' }));
  if (!res.ok) throw Object.assign(new Error(data.error ?? '오류가 났어요.'), { data });
  return data;
};
const KO = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' });
const KO_T = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' });
const when = iso => `${KO.format(new Date(iso))} ${KO_T.format(new Date(iso))}`;
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); } for (const k of kids) n.append(k); return n; };

const COLOR_KO = { wood: '청록', fire: '다홍', earth: '황토', metal: '은백', water: '쪽빛' };
let state = null;
const shown = new Set();

function go(view) {
  for (const v of ['today', 'chat', 'settings']) $(`#view-${v}`).hidden = v !== view;
  document.querySelectorAll('.tabs button').forEach(b => { if (b.dataset.go === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  document.body.classList.toggle('chatting', view === 'chat');
  if (view === 'chat') { renderPendingInLog(); $('#input').focus({ preventScroll: true }); scrollLog(); }
  try { localStorage.setItem('ttemachim:view', view); } catch {}
}

function renderToday() {
  const t = state.today;
  $('#today-date').textContent = KO.format(new Date(`${t.date}T12:00:00+09:00`));
  $('#today-pillar').textContent = `일진 ${t.day}`;
  $('#today-element').textContent = `${t.hanja}\n오늘의 색 ${t.elementKo}(${COLOR_KO[t.element]})`;
  $('#tie').style.background = t.tie;
  const ev = $('#events'); ev.replaceChildren();
  if (!state.events.length) ev.append(el('li', {}, el('span', { class: 'muted' }, '앞으로 2주 동안 일정이 없어요.')));
  for (const e of state.events) ev.append(el('li', {}, el('time', { datetime: e.start }, when(e.start)), el('span', {}, e.title)));
  const n = state.pending.length;
  $('#pending-today').hidden = !n; $('#pending-count').textContent = `${n}건이 승인을 기다려요.`;
  $('#badge').hidden = !n; $('#badge').textContent = String(n);
  $('#provider-chip').textContent = state.provider.kind === 'demo' ? '체험 모드' : 'Claude Haiku';
}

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
  const add = el('button', { type: 'button', class: 'btn primary' }, '캘린더에 추가');
  const other = el('button', { type: 'button', class: 'btn' }, '다른 시간');
  const card = el('div', { class: 'card approval' },
    el('div', { class: 'card-head' }, el('p', { class: 'card-title' }, '일정 추가 승인'), el('span', { class: 'tag' }, '승인 필요')),
    el('p', { class: 'muted' }, `${p.title} · ${p.durationMinutes}분`), opts, el('div', { class: 'row' }, add, other),
    el('p', { class: 'muted small' }, '누르기 전에는 캘린더가 바뀌지 않아요.'), status);
  const done = (text, ok) => { card.querySelector('.tag').textContent = ok ? '추가됨' : '닫음'; card.querySelector('.tag').classList.toggle('ok', ok); opts.querySelectorAll('button').forEach(b => (b.disabled = true)); add.disabled = other.disabled = true; status.textContent = text; };
  add.addEventListener('click', async () => {
    add.disabled = other.disabled = true;
    try { const { event } = await api(`/api/proposals/${p.id}/approve`, { option: pick }); done(`${when(event.start)}에 넣었어요.`, true); await refresh(); }
    catch (err) { status.textContent = err.message; status.className = 'status bad'; add.disabled = other.disabled = false; }
  });
  other.addEventListener('click', async () => {
    add.disabled = other.disabled = true;
    try { await api(`/api/proposals/${p.id}/decline`, {}); done('이 후보는 닫았어요. 원하는 날짜나 시간대를 말씀해 주세요.', false); await refresh(); $('#input').focus(); }
    catch (err) { status.textContent = err.message; add.disabled = other.disabled = false; }
  });
  $('#log').append(card); scrollLog();
}

function renderPendingInLog() { for (const p of state?.pending ?? []) if (!shown.has(p.id)) approvalCard(p); }

async function say(text) {
  text = text.trim(); if (!text) return;
  bubble('me', text); $('#input').value = '';
  const wait = bubble('bot wait', '마침이가 생각하는 중이에요…');
  const send = $('#composer button'); send.disabled = true;
  try {
    const r = await api('/api/chat', { text });
    wait.remove();
    if (r.reply) bubble('bot', r.reply);
    for (const p of r.proposals) approvalCard(p);
    await refresh();
  } catch (err) { wait.remove(); bubble('err', err.message); }
  finally { send.disabled = false; }
}

// 연동할 앱. 연결 방법은 각 앱의 공식 문서 기준(2026-11-30 확인).
//  ChatGPT: help.openai.com/en/articles/12584461  ·  Claude: support.claude.com/en/articles/11175166
//  Cursor: cursor.com/docs/mcp/install-links  ·  VS Code: code.visualstudio.com/api/extension-guides/ai/mcp
const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const INTEGRATIONS = url => [
  { id: 'chatgpt', name: 'ChatGPT', href: 'https://chatgpt.com/plugins', cta: 'ChatGPT 플러그인 열기', copy: true,
    steps: '+ 버튼 > Add custom MCP server를 누르고, 이름은 때마침, 주소는 위 MCP 주소, 인증은 OAuth로 고른 뒤 Create as a plugin을 누르세요. 웹에서만 됩니다.' },
  { id: 'claude', name: 'Claude', href: 'https://claude.ai/customize/connectors', cta: 'Claude 커넥터 열기', copy: true,
    steps: '+ Add > 커스텀 커넥터를 고르고, 이름은 때마침, 주소는 위 MCP 주소를 넣은 뒤 Add를 누르세요. 무료 플랜은 커스텀 커넥터를 1개까지 쓸 수 있어요.' },
  { id: 'cursor', name: 'Cursor', href: `cursor://anysphere.cursor-deeplink/mcp/install?name=ttemachim&config=${encodeURIComponent(b64(JSON.stringify({ url })))}`, cta: 'Cursor에 설치',
    steps: 'Cursor가 설치된 컴퓨터에서 누르면 설치 화면이 열려요.' },
  { id: 'vscode', name: 'VS Code', href: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'ttemachim', type: 'http', url }))}`, cta: 'VS Code에 설치',
    steps: '누르면 VS Code가 열리고, 확인을 누르기 전에는 설치되지 않아요.' },
  { id: 'claude-code', name: 'Claude Code', command: `claude mcp add --transport http ttemachim ${url}`, cta: '명령 복사',
    steps: '터미널에 붙여 넣으세요.' },
  { id: 'pickle', name: '피클', pending: true, steps: '피클은 아직 바깥 MCP 서버 연결 방법을 공개하지 않았어요. 열리면 바로 버튼을 달게요.' },
  { id: 'instinct', name: 'Instinct', pending: true, steps: 'Instinct도 아직 MCP 연결 방법이 공개되지 않았어요.' }
];
const copy = async (text, st, ok) => {
  try { await navigator.clipboard.writeText(text); st.textContent = ok; }
  catch { st.textContent = '복사하지 못했어요. 길게 눌러 복사해 주세요.'; }
};
function renderMcp() {
  const url = state.mcp.url;
  $('#mcp-url').textContent = url;
  $('#mcp-help').textContent = state.mcp.oauth
    ? '아래 앱에 이 주소를 연결하면, 그 앱 안에서 때마침 일정과 일진을 보고 일정 후보를 올릴 수 있어요. 처음 연결할 때 때마침 비밀번호로 한 번 허용합니다.'
    : '지금은 내 컴퓨터 모드예요. Claude Code·Cursor·VS Code에서만 연결되고, ChatGPT·Claude 웹은 배포판 주소가 필요해요.';
  $('#logout-form').hidden = !state.login;
  const list = $('#integrations'); list.replaceChildren();
  for (const it of INTEGRATIONS(url)) {
    const st = el('p', { class: 'status', role: 'status' });
    const actions = el('div', { class: 'row' });
    if (it.href) actions.append(el('a', { class: 'btn primary linkbtn', href: it.href, ...(it.href.startsWith('https:') ? { target: '_blank', rel: 'noopener' } : {}), onclick: () => { if (it.copy) copy(url, st, 'MCP 주소를 복사해 뒀어요. 열린 화면에 붙여 넣으세요.'); } }, it.cta));
    if (it.command) actions.append(el('button', { type: 'button', class: 'btn primary', onclick: () => copy(it.command, st, '명령을 복사했어요.') }, it.cta));
    if (it.copy) actions.append(el('button', { type: 'button', class: 'btn', onclick: () => copy(url, st, '주소를 복사했어요.') }, '주소 복사'));
    list.append(el('li', { class: `card integ${it.pending ? ' pending' : ''}` },
      el('div', { class: 'card-head' }, el('p', { class: 'card-title' }, it.name), ...(it.pending ? [el('span', { class: 'tag' }, '준비 중')] : [])),
      el('p', { class: 'muted small' }, it.steps), ...(it.pending ? [] : [actions, st])));
  }
}
$('#mcp-copy').addEventListener('click', () => copy(state.mcp.url, $('#mcp-status'), '주소를 복사했어요.'));
async function refresh() { state = await api('/api/state'); renderToday(); renderMcp(); }

document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go); const s = e.target.closest('[data-say]'); if (s) say(s.dataset.say); });
$('#composer').addEventListener('submit', e => { e.preventDefault(); say($('#input').value); });
refresh().then(() => { let v = 'today'; try { v = localStorage.getItem('ttemachim:view') || v; } catch {} if (location.hash === '#settings') { v = 'settings'; history.replaceState(null, '', '/'); } go(v); })
  .catch(() => { $('#today-pillar').textContent = '서버에 연결하지 못했어요.'; });
