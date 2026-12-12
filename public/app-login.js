// 안드로이드 앱 로그인. 구글은 앱 안 웹뷰 로그인을 막으므로(403 disallowed_useragent) 시스템 브라우저로 로그인하고,
// 서버가 ttemachim://auth?code=… 로 돌려보낸 한 번용 코드를 여기서 앱 토큰으로 바꿉니다.
// 코드를 가로채도 쓸 수 없게, 시작할 때 만든 확인값(verifier)의 해시(challenge)만 서버에 보냅니다(PKCE와 같은 방식).
const N = window.ttmNative;
const $ = s => document.querySelector(s);
const LOGO = {
  google: '<svg class="sso-logo" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  kakao: '<svg class="sso-logo" viewBox="2 3 20 20" width="20" height="20" aria-hidden="true"><path fill="#000" d="M12 18.75c-.591 0-1.1697-.0413-1.7317-.1209-.5626.3965-3.813 2.6797-4.1198 2.7225 0 0-.1258.0489-.2328-.0141s-.0876-.2282-.0876-.2282c.0322-.2198.8426-3.0183.992-3.5333-2.7452-1.36-4.5701-3.7686-4.5701-6.5135C2.25 6.8168 6.6152 3.375 12 3.375s9.75 3.4418 9.75 7.6875c0 4.2457-4.3652 7.6875-9.75 7.6875z"/></svg>'
};
const LABEL = { google: 'Google로 로그인', kakao: '카카오 로그인' };
const VKEY = 'ttm:verifier';
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const say = msg => { const e = $('#login-error'); e.textContent = msg; e.hidden = !msg; };
const post = async (path, body) => {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? '로그인하지 못했어요. 다시 시도해 주세요.');
  return d;
};
const done = token => { N.setToken(token); localStorage.removeItem(VKEY); location.replace('/'); };

let kakaoTalk = false; // 서버가 켜 두었고(KAKAO_APP_ID) 기기에 카카오톡이 있으면 true

/** 카카오톡으로 로그인: 기기의 카카오톡 로그인으로 토큰을 받아 서버가 카카오에 확인한 뒤 열쇠를 줘요. 실패하면 브라우저 로그인으로. */
async function kakaoNative() {
  let accessToken;
  try { accessToken = await N.kakao.login(); }
  catch (e) {
    if (e?.code === 'CANCELLED') { say('로그인을 취소했어요.'); return true; }
    return false; // 카카오톡 쪽 문제 → 브라우저 카카오 로그인으로 이어서
  }
  $('#login-wait').hidden = false; $('#login-wait').textContent = '로그인하는 중이에요…';
  try { done((await post('/api/app/kakao', { accessToken })).token); return true; }
  catch (e) { $('#login-wait').hidden = true; say(e.message); return true; }
}

async function start(p) {
  say('');
  if (p === 'kakao' && kakaoTalk && await kakaoNative()) return;
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  localStorage.setItem(VKEY, verifier); // 앱이 잠시 내려가도 남도록
  await N.open(`/auth/${p}?app=${challenge}`);
}
async function back(u) {
  if (u.host !== 'auth') return;
  const code = u.searchParams.get('code'), verifier = localStorage.getItem(VKEY);
  if (!code || !verifier) { say('로그인이 만료됐어요. 다시 시도해 주세요.'); return; }
  $('#login-wait').hidden = false; $('#login-wait').textContent = '로그인하는 중이에요…';
  try { done((await post('/api/app/session', { code, verifier })).token); }
  catch (e) { say(e.message); $('#login-wait').hidden = true; }
}

if (!N) location.replace('/login'); // 웹 브라우저에서 열면 웹 로그인으로
else {
  if (N.hasToken()) location.replace('/');
  N.onAppUrl(back);
  try {
    const r = await (await fetch('/api/app/login-options')).json();
    kakaoTalk = !!(r.kakaoNative && N.kakao && await N.kakao.ready());
    for (const p of r.providers ?? []) {
      if (!LOGO[p]) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = `btn sso sso-${p}`; b.innerHTML = `${LOGO[p]}<span>${LABEL[p]}</span>`;
      b.addEventListener('click', () => start(p).catch(() => say('브라우저를 열지 못했어요.')));
      $('#sso-list').append(b);
    }
    $('#sso-note').hidden = !(r.providers ?? []).length;
    // 소셜 로그인이 있으면 운영자 로그인은 보이지 않게 합니다(제이크 12/9).
    // 구글 플레이 심사 기간(서버에 심사 전용 비밀번호가 있을 때)만 '심사용 로그인'으로 보여 줘요.
    const noSso = !(r.providers ?? []).length;
    $('#owner-login').hidden = !(r.password && (noSso || r.review));
    // 심사용 로그인은 로그인 카드와 떨어진 화면 왼쪽 아래 구석에 작은 글씨로 둡니다(제이크 12/9).
    if (!noSso && r.review) {
      const o = $('#owner-login');
      o.classList.add('owner-foot');
      o.querySelector('summary').textContent = '심사용 로그인';
      o.querySelector('label').textContent = '심사용 비밀번호';
      document.body.append(o);
    }
    if (!$('#owner-login').hidden && noSso) $('#owner-login').open = true;
    if (!r.password && !(r.providers ?? []).length) say('지금은 로그인을 준비하고 있어요. 잠시 뒤에 다시 열어 주세요.');
    $('#login-wait').hidden = true;
  } catch { say('인터넷에 연결되지 않았어요. 연결을 확인하고 앱을 다시 열어 주세요.'); $('#login-wait').hidden = true; }
  $('#pw-form').addEventListener('submit', async e => {
    e.preventDefault(); say('');
    try { done((await post('/api/app/password', { password: $('#pw').value })).token); } catch (err) { say(err.message); }
  });
}
