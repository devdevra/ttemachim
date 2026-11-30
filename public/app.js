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
let selectedKind = null;
let selectedEffort = null;
const EFFORT_KO = { low: '얕게', medium: '보통', high: '깊게', xhigh: '더 깊게', max: '최대' };
const KIND_NOTE = {
  claude: 'Anthropic은 다른 앱에서 Claude 계정으로 직접 로그인하는 걸 막아 두었어요. 대신 OpenRouter 계정으로 로그인하면 키를 복사하지 않고 같은 Claude Sonnet 5.5를 쓸 수 있어요. 요금은 OpenRouter 크레딧에서 나가요.',
  openai: 'ChatGPT 계정 로그인은 OpenAI 승인을 받은 앱만 쓸 수 있어요. 대신 OpenRouter 계정으로 로그인하면 키를 복사하지 않고 같은 GPT-6.1 Terra를 쓸 수 있어요. 요금은 OpenRouter 크레딧에서 나가요.',
  openrouter: 'OpenRouter 계정으로 로그인하면 키를 따로 복사하지 않아도 돼요. 요금은 내 OpenRouter 크레딧에서 나가고, 로그인 화면에서 사용 한도를 정할 수 있어요.'
};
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
  $('#provider-chip').textContent = state.provider.kind === 'demo' ? '체험 모드' : `${state.provider.label} 연결됨`;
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

function renderSettings() {
  const box = $('#kinds'); box.replaceChildren();
  selectedKind ??= state.provider.via ?? state.provider.kind;
  for (const k of state.kinds) {
    const on = state.provider.via ? state.provider.via === k.kind : state.provider.kind === k.kind;
    const how = state.provider.auth === 'oauth' ? (state.provider.via ? 'OpenRouter 계정 로그인' : '계정 로그인') : `키 ${state.provider.key}`;
    const sub = k.kind === 'demo' ? '키 없이 화면과 승인 흐름 체험'
      : on && state.provider.key ? `${state.provider.model ?? ''} · ${how}`
      : k.kind === 'claude' || k.kind === 'openai' ? '계정 로그인(OpenRouter) 또는 API 키'
      : k.auth.includes('oauth') ? '계정 로그인 또는 API 키'
      : k.kind === 'custom' ? 'OpenAI 호환 주소와 키' : `API 키로 연결${k.defaultModel ? ` · 기본 ${k.defaultModel}` : ''}`;
    box.append(el('button', { type: 'button', class: 'opt', role: 'radio', 'aria-checked': String(selectedKind === k.kind), onclick: () => { selectedKind = k.kind; selectedEffort = null; renderSettings(); } },
      el('b', {}, `${k.label}${on ? ' · 사용 중' : ''}`), el('span', {}, sub)));
  }
  const kind = state.kinds.find(k => k.kind === selectedKind);
  const isDemo = selectedKind === 'demo', sameAsNow = selectedKind === state.provider.kind;
  $('#oauth-box').hidden = !kind?.auth.includes('oauth');
  $('#oauth-help').textContent = KIND_NOTE[selectedKind] ?? '';
  const via = selectedKind === 'claude' || selectedKind === 'openai';
  $('#oauth-title').textContent = via ? `${kind.label} 계정 대신 OpenRouter로 로그인` : '계정으로 로그인';
  $('#oauth-btn').textContent = via ? `OpenRouter로 로그인하고 ${kind.label} 쓰기` : 'OpenRouter로 로그인';
  $('#oauth-btn').href = via ? `/oauth/openrouter/start?via=${selectedKind}` : '/oauth/openrouter/start';
  $('#oauth-sub').hidden = !via;
  $('#f-key').hidden = isDemo; $('#f-model').hidden = isDemo; $('#f-baseurl').hidden = selectedKind !== 'custom';
  $('#f-key label').textContent = kind?.auth.includes('oauth') ? 'API 키 (로그인 대신 쓸 때)' : 'API 키';
  $('#key-now').textContent = sameAsNow && state.provider.key ? (state.provider.auth === 'oauth' ? '지금은 계정 로그인으로 연결돼 있어요. 비워 두면 그대로 씁니다.' : `지금 키: ${state.provider.key} (비워 두면 그대로 씁니다)`) : '';
  const model = $('#model');
  if (!model.dataset.kind || model.dataset.kind !== selectedKind) { model.value = sameAsNow ? (state.provider.model ?? '') : (kind?.defaultModel ?? ''); model.dataset.kind = selectedKind; }
  model.placeholder = selectedKind === 'openrouter' ? '예: 공급자/모델 이름' : '사용할 모델 이름';
  // 생각 깊이
  $('#f-effort').hidden = !kind?.efforts;
  if (kind?.efforts) {
    selectedEffort ??= sameAsNow && state.provider.effort ? state.provider.effort : kind.defaultEffort;
    const seg = $('#effort'); seg.replaceChildren();
    for (const e of kind.efforts) seg.append(el('button', { type: 'button', role: 'radio', 'aria-checked': String(selectedEffort === e), onclick: () => { selectedEffort = e; renderSettings(); } }, EFFORT_KO[e] ?? e));
  }
  $('#kind-help').textContent = isDemo ? '체험 모드는 정해진 말만 알아듣습니다.' : kind?.auth.includes('oauth') ? '' : (KIND_NOTE[selectedKind] ?? '');
  const o = state.oauth;
  if (o && Date.now() - o.at < 60000 && !$('#oauth-status').dataset.shown) { $('#oauth-status').textContent = o.message; $('#oauth-status').className = `status ${o.ok ? 'good' : 'bad'}`; $('#oauth-status').dataset.shown = '1'; }
}

function renderMcp() {
  $('#mcp-url').textContent = state.mcp.url;
  $('#mcp-help').textContent = state.mcp.oauth
    ? 'Claude(설정 > 커넥터 > 커스텀 커넥터 추가)나 ChatGPT(개발자 모드 > 앱 만들기)에 아래 주소를 넣으세요. 연결할 때 때마침 비밀번호로 한 번 허용하면, 그 앱이 일정을 보고 후보를 올려요. 추가는 여기서 승인할 때만 됩니다.'
    : '내 컴퓨터의 Claude Code에서 claude mcp add --transport http ttemachim 뒤에 아래 주소를 붙여 연결하세요. claude.ai나 ChatGPT에서 쓰려면 배포판(비밀번호 로그인)이 필요해요.';
  $('#logout-form').hidden = !state.login;
  $('#key-note').textContent = state.keysStored
    ? '키는 암호화해서 보관하고, 화면에는 끝 4자리만 보여 드려요. 어떤 AI를 쓰든 일정은 승인한 뒤에만 바뀝니다.'
    : '키는 이 서버의 메모리에만 두고, 화면에는 끝 4자리만 보여 드려요. 서버를 다시 켜면 다시 넣어야 합니다. 어떤 AI를 쓰든 일정은 승인한 뒤에만 바뀝니다.';
}
$('#mcp-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.mcp.url); $('#mcp-status').textContent = '주소를 복사했어요.'; }
  catch { $('#mcp-status').textContent = '복사하지 못했어요. 주소를 길게 눌러 복사해 주세요.'; }
});
async function refresh() { state = await api('/api/state'); renderToday(); renderSettings(); renderMcp(); }

document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go); const s = e.target.closest('[data-say]'); if (s) say(s.dataset.say); });
$('#composer').addEventListener('submit', e => { e.preventDefault(); say($('#input').value); });
$('#provider-form').addEventListener('submit', async e => {
  e.preventDefault();
  const st = $('#settings-status'); st.className = 'status'; st.textContent = '연결하는 중…';
  try {
    await api('/api/settings/provider', { kind: selectedKind, apiKey: $('#apiKey').value, model: $('#model').value, baseUrl: $('#baseUrl').value, effort: selectedEffort });
    $('#apiKey').value = ''; await refresh(); st.className = 'status good'; st.textContent = `${state.provider.label}로 바꿨어요. 대화 기록은 새로 시작합니다.`;
  } catch (err) { st.className = 'status bad'; st.textContent = err.message; }
});

refresh().then(() => { let v = 'today'; try { v = localStorage.getItem('ttemachim:view') || v; } catch {} if (location.hash === '#settings') { v = 'settings'; history.replaceState(null, '', '/'); } go(v); })
  .catch(() => { $('#today-pillar').textContent = '서버에 연결하지 못했어요.'; });
